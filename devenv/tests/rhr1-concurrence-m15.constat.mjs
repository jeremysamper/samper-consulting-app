// QA-L-d, L-B-6 : S5 de concurrence entre remplacement_valider (RH-R1, lot de
// origin/main 6960e9b2, migration 20261205_rh_remplacement) et la garde de
// chevauchement (M15, 20261204c), constat QALB-7 de QA-L-b.
//
//   node --import ./devenv/scripts/reseau-local.mjs --test devenv/tests/rhr1-concurrence-m15.constat.mjs
//
// Hors batterie (suffixe .constat.mjs) : RH-R1 n'est pas dans la chaîne. Il
// suppose RH-R1 posée sur la base locale de la chaîne (M10 à M15 comprises) et
// s'arrête sinon. Base locale seulement, verrou réservé.
//
// Les deux gestes, sur la même maison, le même jour et le même horaire X :
//   A, le chef valide le remplacement : remplacement_valider verrouille la
//      demande, puis la ligne X (for update), puis la mise à jour de X fait
//      prendre au déclencheur de M15 le verrou consultatif de la maison et du
//      jour ;
//   B, un second chef remplace la semaine de la personne absente (Plan de
//      l'écran, planning_appliquer, mode Remplacer) : verrou consultatif de la
//      maison et du jour d'abord, puis les lignes, X comprise.
// Tour forcé : une session de fond tient X ; A puis B attendent X ; la session
// de fond rend X ; A prend X et attend le verrou consultatif que B tient, B
// attend X : verrou mortel attendu. Tour forcé inverse : B attend d'abord une
// autre ligne R, A prend X et attend B, puis R est rendue (l'autre geste perd).
// Tours libres : A et B partent ensemble,
// sans aide. Les issues sont relevées, aucune n'est imposée ; seul est
// imposé que rien ne soit écrit à moitié (une écriture annulée ne laisse
// rien, une écriture passée est entière).
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { clientAnonyme, clientService, psql, psqlEnFond, sqlTexte } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { ecrireDuplication } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne } from '../../src/modules/planning/horairesLignes.js';
import { messageEcriturePlanning } from '../../src/modules/planning/messageEcriture.js';

const MARQUE = `essai-qald-rhr1-${Date.now().toString(36)}`;
const L = sqlTexte;
const TOURS_LIBRES = Number(process.env.QALD_TOURS || 12);
const MAISONS = ['force', 'inverse', ...Array.from({ length: TOURS_LIBRES }, (_, i) => `libre${i + 1}`)];
const H = Object.fromEntries(MAISONS.map((m) => [m, `${MARQUE}-${m}`]));
const TOUTES = Object.values(H);
const comptes = [];
const clients = [];
const constat = { tours: [] };
let service;
let chefA;
let chefB;
let absent;
let remplacant;
let SOURCE;
let CIBLE;
let JOUR;
let n = 0;
const nouvelId = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const jour = (debut, i) => { const d = new Date(`${debut}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); };
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function compteEssai(libelle, role) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${TOUTES.map(L).join(',')}]::text[], true);`);
  const client = clientAnonyme();
  clients.push(client);
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

function poser(maison, user, date, debut, fin, id = nouvelId('h')) {
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut, pointage_debut)
    values (${L(id)}, ${L(maison)}, ${L(user)}, ${L(date)}, ${L(debut)}, ${L(fin)}, 0, 'simple', 'confirmé', null);`);
  return id;
}
const appel = async (f) => {
  const t0 = Date.now();
  try {
    const r = await f();
    if (r?.error) throw r.error;
    return { ok: true, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, code: e?.code || null, message: String(e?.message || e).slice(0, 200), details: e?.details || null };
  }
};
// Le pont de l'écran réduit au moteur (legacySupabase.js), comme planning-concurrence-e3.test.mjs.
const pont = (client) => ({
  async planningAppliquer({ operationId, etablissementId, type, params, proposition }) {
    const { data, error } = await client.rpc('planning_appliquer', { p_operation_id: operationId, p_etablissement_id: etablissementId, p_type: type, p_params: params, p_proposition: proposition });
    if (error) throw error;
    return data;
  },
  mapShiftFromDB: horaireDepuisLigne,
});

// Une maison prête : X (horaire de l'absente, semaine cible), sa copie source,
// demande acceptée par le remplaçant, plan de l'écran de B calculé avant les gestes.
// avecR : un second horaire de l'absente dans la semaine cible, R, dont l'id
// passe avant celui de X (« 0 » avant « h ») : planning_appliquer verrouille R
// avant X (lignes par id, après les verrous consultatifs des jours).
async function preparer(maison, { avecR = false } = {}) {
  const source = poser(maison, absent.id, jour(SOURCE, 2), '09:00', '14:00');
  const r = avecR ? poser(maison, absent.id, jour(CIBLE, 4), '09:00', '12:00', `${MARQUE}-0r-${(n += 1)}`) : null;
  const x = poser(maison, absent.id, jour(CIBLE, 2), '10:00', '15:00');
  const prop = await chefA.client.rpc('remplacement_proposer', { p_shift_id: x, p_candidats: [remplacant.id], p_message: null });
  assert.equal(prop.error, null, `proposition : ${prop.error?.message}`);
  const propositionId = psql(`select p.id from public.remplacement_propositions p join public.remplacement_demandes d on d.id = p.demande_id where d.shift_id = ${L(x)} and p.candidat_id = ${L(remplacant.id)};`);
  const rep = await remplacant.client.rpc('remplacement_repondre', { p_proposition_id: propositionId, p_accepter: true });
  assert.equal(rep.error, null, `réponse : ${rep.error?.message}`);
  const demandeId = psql(`select id from public.remplacement_demandes where shift_id = ${L(x)};`);
  assert.equal(psql(`select statut from public.remplacement_demandes where id = ${L(demandeId)};`), 'acceptee');
  const { data, error } = await chefB.client.from('shifts').select('*').eq('etablissement_id', maison).order('date').order('debut').order('id');
  if (error) throw error;
  const existants = data.map(horaireDepuisLigne);
  const params = { debutSource: SOURCE, offsets: [7], personneId: absent.id, remplacer: true };
  const plan = planSemaines({ ...params, existants, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  assert.ok(plan.aSupprimer.includes(x), 'le plan de B remplace X');
  if (r) assert.ok(plan.aSupprimer.includes(r), 'le plan de B remplace R');
  const operation = { id: randomUUID(), etablissementId: maison, type: 'semaines', params };
  return { maison, source, r, x, demandeId, operation, plan, remplaces: existants.filter((s) => plan.aSupprimer.includes(s.id)) };
}

function etatApres(p) {
  return {
    x: psql(`select coalesce((select case when user_id = ${L(absent.id)} then 'absente' when user_id = ${L(remplacant.id)} then 'remplaçant' else 'autre' end from public.shifts where id = ${L(p.x)}), 'effacé');`),
    copies: Number(psql(`select count(*) from public.shifts where etablissement_id = ${L(p.maison)} and date = ${L(jour(CIBLE, 2))} and id <> ${L(p.x)};`)),
    demande: psql(`select statut || '|' || coalesce(shift_id, 'null') from public.remplacement_demandes where id = ${L(p.demandeId)};`).replace(p.x, 'X'),
    propositions: psql(`select coalesce(string_agg(statut, ',' order by created_at), '-') from public.remplacement_propositions where demande_id = ${L(p.demandeId)};`),
    operation: psql(`select coalesce((select statut from public.planning_operations where id = ${L(p.operation.id)}), 'aucune');`),
  };
}

// Rien d'écrit à moitié : chaque geste passé est entier, chaque geste refusé ne laisse rien.
function verifierEntier(t) {
  const { a, b, apres } = t;
  if (a.ok) assert.match(apres.demande, /^validee\|/, 'A passé : demande validée');
  else assert.doesNotMatch(apres.demande, /^validee/, 'A refusé : demande non validée');
  if (b.ok) {
    assert.equal(apres.operation, 'appliquee', 'B passé : opération appliquée');
    assert.equal(apres.x, 'effacé', 'B passé : X remplacé');
    assert.equal(apres.copies, 1, 'B passé : la copie écrite');
  } else {
    assert.notEqual(apres.operation, 'appliquee', 'B refusé : aucune opération appliquée');
    assert.equal(apres.copies, 0, 'B refusé : aucune copie');
  }
  if (a.ok && !b.ok) assert.equal(apres.x, 'remplaçant', 'A seul : X au remplaçant');
}
const issue = (r) => (r.ok ? 'passé' : `refusé ${r.code}`);
// Une maison relevée est vidée avant la suivante : le remplaçant, qui a reçu X
// à la même heure, ne serait plus disponible (remplacement_evaluer, 22023).
function vider(maison) {
  psql(`delete from public.remplacement_demandes where etablissement_id = ${L(maison)};
delete from public.planning_operations where etablissement_id = ${L(maison)};
delete from public.shifts where etablissement_id = ${L(maison)};`);
}
const messages = (t) => ({
  // B est l'écran V2 du Planning (messageEcriture.js) ; A est l'écran RH-R1 du front en ligne
  // (messageRemplacement, remplacementsService.js de 6960e9b2, lu dans le code : 40P01 n'y est pas
  // dans CODES_LISIBLES et rend « La demande n'a pas pu être enregistrée. Réessayez. »).
  b: t.b.ok ? null : messageEcriturePlanning({ code: t.b.code, message: t.b.message, details: t.b.details }),
  a: t.a.ok ? null : (['42501', '22023', 'P0002'].includes(String(t.a.code)) ? t.a.message : (String(t.a.code) === '23505' ? 'Une demande est déjà ouverte pour cet horaire.' : 'La demande n\'a pas pu être enregistrée. Réessayez.')),
});

async function attendreAttente(motif, delai = 10_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < delai) {
    if (psql(`select count(*) from pg_stat_activity where wait_event_type = 'Lock' and query ilike ${L(`%${motif}%`)};`) !== '0') return Date.now() - t0;
    await pause(50);
  }
  return null;
}

before(async () => {
  assert.equal(psql('select to_regclass(\'public.remplacement_demandes\') is not null;'), 't', 'RH-R1 posée sur la base locale');
  assert.equal(psql('select count(*) from pg_trigger where tgname = \'trg_shifts_verif_chevauchement_maj\' and not tgisinternal;'), '1', 'M15 posée');
  constat.deadlock_timeout = psql('show deadlock_timeout;');
  service = clientService();
  JOUR = psql('select (now() at time zone \'Europe/Zurich\')::date::text;');
  CIBLE = psql('select date_trunc(\'week\', (now() at time zone \'Europe/Zurich\')::date + 21)::date::text;');
  SOURCE = jour(CIBLE, -7);
  psql(`insert into public.etablissements (id, nom, modules_actifs) values ${TOUTES.map((h) => `(${L(h)}, ${L(`Maison ${h}`)}, array['planning', 'remplacements']::text[])`).join(', ')};`);
  chefA = await compteEssai('chef-a', 'patron');
  chefB = await compteEssai('chef-b', 'patron');
  absent = await compteEssai('absente', 'cuisinier');
  remplacant = await compteEssai('remplacant', 'cuisinier');
});

after(async () => {
  for (const client of clients) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const maisons = TOUTES.map(L).join(',');
  const personnes = comptes.map(L).join(',') || '\'\'';
  psql(`delete from public.remplacement_demandes where etablissement_id in (${maisons});
delete from public.private_messages where sender_id in (${personnes}) or recipient_id in (${personnes});
delete from public.planning_operations where etablissement_id in (${maisons});
delete from public.shifts where etablissement_id in (${maisons});
delete from public.profiles where id in (${personnes});
delete from public.etablissements where id in (${maisons});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  assert.equal(psql(`select count(*) from public.etablissements where id like ${L(`${MARQUE}%`)};`), '0', 'tout est retiré');
  const sortie = path.join('devenv', '.resultats-e2e', 'qald', `constat-rhr1-m15-${MARQUE}.json`);
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('S5 de concurrence, tour forcé : X tenue par une session de fond, A (remplacement_valider) puis B (planning_appliquer, Remplacer) attendent X', async (t) => {
  const p = await preparer(H.force);
  const nom = `${MARQUE}-tenir-x`.slice(0, 60);
  const fond = psqlEnFond(`set application_name = ${L(nom)};
begin;
select 1 from public.shifts where id = ${L(p.x)} for update;
select pg_sleep(4);
commit;`);
  while (psql(`select count(*) from pg_stat_activity where application_name = ${L(nom)} and wait_event = 'PgSleep';`) !== '1') await pause(50);
  const pa = appel(() => chefA.client.rpc('remplacement_valider', { p_demande_id: p.demandeId }));
  const attenteA = await attendreAttente('remplacement_valider');
  const pb = appel(() => ecrireDuplication(pont(chefB.client), { operation: p.operation, plan: p.plan, remplaces: p.remplaces }));
  const attenteB = await attendreAttente('planning_appliquer');
  await fond;
  const [a, b] = await Promise.all([pa, pb]);
  const tour = { nom: 'forcé', ordre_obtenu: attenteA !== null && attenteB !== null, attente_a_ms: attenteA, attente_b_ms: attenteB, a, b, apres: etatApres(p) };
  tour.messages = messages(tour);
  constat.tours.push(tour);
  t.diagnostic(`tour forcé : A ${issue(a)} en ${a.ms} ms, B ${issue(b)} en ${b.ms} ms ; après : ${JSON.stringify(tour.apres)} ; messages : ${JSON.stringify(tour.messages)}`);
  verifierEntier(tour);
  vider(p.maison);
});

// Second tour forcé, l'ordre inverse des attentes : B prend les verrous
// consultatifs et attend R, tenue par une session de fond ; A prend X et attend
// le verrou consultatif de B ; la session de fond est alors interrompue : B
// prend R puis attend X. A attend depuis plus longtemps : son délai de
// détection (deadlock_timeout) échoit le premier, le cycle est en place.
test('S5 de concurrence, tour forcé inverse : B attend R (session de fond), A prend X et attend B, puis R est rendue', async (t) => {
  const p = await preparer(H.inverse, { avecR: true });
  const nom = `${MARQUE}-tenir-r`.slice(0, 60);
  const fond = psqlEnFond(`set application_name = ${L(nom)};
begin;
select 1 from public.shifts where id = ${L(p.r)} for update;
select pg_sleep(30);
commit;`).then(() => 'fini', (e) => `interrompu : ${String(e.message).split('\n')[0].slice(0, 120)}`);
  while (psql(`select count(*) from pg_stat_activity where application_name = ${L(nom)} and wait_event = 'PgSleep';`) !== '1') await pause(50);
  const pb = appel(() => ecrireDuplication(pont(chefB.client), { operation: p.operation, plan: p.plan, remplaces: p.remplaces }));
  const attenteB = await attendreAttente('planning_appliquer');
  const pa = appel(() => chefA.client.rpc('remplacement_valider', { p_demande_id: p.demandeId }));
  const attenteA = await attendreAttente('remplacement_valider');
  psql(`select pg_cancel_backend(pid) from pg_stat_activity where application_name = ${L(nom)};`);
  const fin = await fond;
  const [a, b] = await Promise.all([pa, pb]);
  const tour = { nom: 'forcé inverse', ordre_obtenu: attenteA !== null && attenteB !== null, attente_b_ms: attenteB, attente_a_ms: attenteA, fond: fin, a, b, apres: etatApres(p) };
  tour.apres.r = psql(`select coalesce((select 'présent' from public.shifts where id = ${L(p.r)}), 'effacé');`);
  tour.messages = messages(tour);
  constat.tours.push(tour);
  t.diagnostic(`tour forcé inverse : A ${issue(a)} en ${a.ms} ms, B ${issue(b)} en ${b.ms} ms ; après : ${JSON.stringify(tour.apres)} ; messages : ${JSON.stringify(tour.messages)}`);
  verifierEntier(tour);
  if (b.ok) assert.equal(tour.apres.r, 'effacé', 'B passé : R remplacée');
  else assert.equal(tour.apres.r, 'présent', 'B refusé : R intacte');
  vider(p.maison);
});

test(`S5 de concurrence, ${TOURS_LIBRES} tours libres : A et B partent ensemble, sans aide`, async (t) => {
  const bilan = {};
  for (let i = 1; i <= TOURS_LIBRES; i += 1) {
    const p = await preparer(H[`libre${i}`]);
    const [a, b] = await Promise.all([
      appel(() => chefA.client.rpc('remplacement_valider', { p_demande_id: p.demandeId })),
      appel(() => ecrireDuplication(pont(chefB.client), { operation: p.operation, plan: p.plan, remplaces: p.remplaces })),
    ]);
    const tour = { nom: `libre ${i}`, a, b, apres: etatApres(p) };
    tour.messages = messages(tour);
    constat.tours.push(tour);
    const cle = `A ${issue(a)}, B ${issue(b)}`;
    bilan[cle] = (bilan[cle] || 0) + 1;
    verifierEntier(tour);
    vider(p.maison);
  }
  constat.bilan_libres = bilan;
  t.diagnostic(`tours libres : ${JSON.stringify(bilan)}`);
});
