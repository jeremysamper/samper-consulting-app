// Concurrence des écritures du planning (lot P0-B-E3, E3-06, section 16) :
// mesures pour l'ADR docs/human-intelligence/P0-B-E3-ADR-CONCURRENCE-PLANNING-2026-12-04.md.
//
// Le cas résiduel de P0-B-22 (un ajout direct dont la transaction court
// pendant les contrôles de planning_appliquer, validé après) est traité par
// planning-atomique.test.mjs (section 11, cas 5). Ce fichier ajoute l'ordre
// inverse et les cas métier que la protection doit tenir : horaire de nuit,
// chevauchement sur deux dates, même personne dans deux maisons, service
// coupé aux bornes jointives. Chaque test affirme l'état d'aujourd'hui : la
// garde de chevauchement (20261204c, par instruction, portée maison, tranchée
// par le Lead sur délégation de Jérémy le 04.12.2026) est posée par la
// synchronisation. L'ordre inverse est fermé ; la même personne dans deux
// maisons reste une limite (portée maison, à revoir en B3). La règle de nuit
// (E3-C1, feu vert du superviseur le 04.12.2026) est livrée à l'écran et dans
// le moteur : son test vérifie qu'elle tient.
//
// Base locale seulement. Maisons d'essai créées et retirées par le test
// (MARQUE), comptes du serveur d'authentification local (@essai.test), profils
// d'essai sans compte. Plans et écritures de l'écran (planningDuplication.js,
// ecrituresDuplication.js), avec le jeton du compte.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { clientAnonyme, clientService, psql, psqlEnFond, sqlTexte, testComportement as test } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { ecrireDuplication, propositionDe } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne, ligneDepuisHoraire } from '../../src/modules/planning/horairesLignes.js';
import { chevauche } from '../../src/modules/planning/planningModeles.js';
import { dureeMinutes } from '../../src/modules/planning/dureeHoraire.js';

const MARQUE = `essai-e3c-${Date.now().toString(36)}`;
const L = sqlTexte;
const MAISONS = ['ordre', 'nuit', 'multi1', 'multi2', 'coupe'];
const H = Object.fromEntries(MAISONS.map((m) => [m, `${MARQUE}-${m}`]));
const TOUTES = Object.values(H);
const comptes = [];
const clients = [];
const equipe = [];
let service;
let patron;
let responsable;
let patronSeul;
let JOUR;
let SOURCE;
let CIBLE;
let n = 0;
const nouvelId = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const jour = (debut, i) => {
  const d = new Date(`${debut}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + i);
  return d.toISOString().slice(0, 10);
};
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const codeDe = (e) => (e ? `${e.code || ''} ${e.details || ''}`.trim() : 'aucune');

async function compteEssai(libelle, role, maisons = TOUTES) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${maisons.map(L).join(',')}]::text[], true);`);
  const client = clientAnonyme();
  clients.push(client);
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

function personne(maisons, libelle) {
  const id = randomUUID();
  equipe.push(id);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(id)}, ${L(`${MARQUE}-${libelle}-${id.slice(0, 8)}@essai.test`)}, 'Essai', ${L(libelle)}, 'cuisinier', array[${maisons.map(L).join(',')}]::text[], true);`);
  return id;
}

function poser(maison, user, date, debut, fin) {
  const id = nouvelId('h');
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste) values (${L(id)}, ${L(maison)}, ${L(user)}, ${L(date)}, ${L(debut)}, ${L(fin)}, 'cuisinier');`);
  return id;
}

async function lireMaison(client, maison) {
  const { data, error } = await client.from('shifts').select('*').eq('etablissement_id', maison).order('date').order('debut').order('id');
  if (error) throw error;
  return data.map(horaireDepuisLigne);
}

// Plan de l'écran pour la semaine suivante, Remplacer ou Ajouter.
async function planDe(acteur, maison, { remplacer, personneId = null }) {
  const existants = await lireMaison(acteur.client, maison);
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, personneId, remplacer, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  return { plan, remplaces: existants.filter((s) => plan.aSupprimer.includes(s.id)) };
}
const operation = (maison, { remplacer, personneId = null }) => ({ id: randomUUID(), etablissementId: maison, type: 'semaines', params: { debutSource: SOURCE, offsets: [7], personneId, remplacer } });

async function tenter(f) {
  try {
    return { res: await f(), err: null };
  } catch (err) {
    return { res: null, err };
  }
}
// Le pont de l'écran réduit au nouveau chemin (legacySupabase.js).
const pont = (client) => ({
  async planningAppliquer({ operationId, etablissementId, type, params, proposition }) {
    const { data, error } = await client.rpc('planning_appliquer', { p_operation_id: operationId, p_etablissement_id: etablissementId, p_type: type, p_params: params, p_proposition: proposition });
    if (error) throw error;
    return data;
  },
  mapShiftFromDB: horaireDepuisLigne,
});
const appliquer = (acteur, op, plan, remplaces) => tenter(() => ecrireDuplication(pont(acteur.client), { operation: op, plan, remplaces }));

// Chevauchements réels d'une personne, toutes maisons et toutes dates : une
// fin avant le début tombe le lendemain (dureeHoraire.js), bornes jointives
// permises. Et ceux que voit la règle du moteur et de l'écran (même jour,
// heures comparées telles quelles).
const plage = (t) => `tsrange(${t}.date + ${t}.debut, ${t}.date + ${t}.fin + case when ${t}.fin < ${t}.debut then interval '1 day' else interval '0' end, '[)')`;
const chevauchementsReels = (p) => psql(`select count(*) from public.shifts a join public.shifts b on a.user_id = b.user_id and a.id < b.id
  and ${plage('a')} && ${plage('b')} where a.user_id = ${L(p)};`);
const chevauchementsVusParLaRegle = (p) => psql(`select count(*) from public.shifts a join public.shifts b on a.user_id = b.user_id and a.id < b.id
  and a.etablissement_id = b.etablissement_id and a.date = b.date and a.debut < b.fin and b.debut < a.fin where a.user_id = ${L(p)};`);

// Une session psql de fond qui garde sa transaction ouverte `secondes`
// secondes après `sql` (modèle de planning-atomique.test.mjs).
async function enFond(etiquette, sql, secondes = 3) {
  const nom = `${MARQUE}-${etiquette}`.slice(0, 60);
  const fin = psqlEnFond(`set application_name = ${L(nom)};
begin;
${sql}
select pg_sleep(${secondes});
commit;`);
  const t0 = Date.now();
  while (psql(`select count(*) from pg_stat_activity where application_name = ${L(nom)} and wait_event = 'PgSleep';`) !== '1') {
    if (Date.now() - t0 > 20000) throw new Error(`session de fond ${etiquette} absente`);
    await pause(100);
  }
  return { fin };
}
const commeCompte = (acteur, sql) => `set local role authenticated;
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: acteur.id, role: 'authenticated' }))}, true);
${sql}`;

before(async () => {
  service = clientService();
  JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
  CIBLE = psql(`select date_trunc('week', (now() at time zone 'Europe/Zurich')::date + 14)::date::text;`);
  SOURCE = jour(CIBLE, -7);
  psql(`insert into public.etablissements (id, nom) values ${TOUTES.map((h) => `(${L(h)}, ${L(`Maison ${h}`)})`).join(', ')};`);
  patron = await compteEssai('patron', 'patron');
  responsable = await compteEssai('responsable', 'resp_cuisine');
  patronSeul = await compteEssai('patron-seul', 'patron', [H.multi1]);
});

after(async () => {
  for (const client of clients) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const maisons = TOUTES.map(L).join(',');
  const personnes = [...equipe, ...comptes].map(L).join(',') || `''`;
  psql(`delete from public.planning_operations where etablissement_id in (${maisons});
delete from public.shifts where etablissement_id in (${maisons});
delete from public.profiles where id in (${personnes});
delete from public.etablissements where id in (${maisons});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
});

// Avant la garde (mesuré à 0c27a3a1) : l'ajout direct passait sans attendre
// et la personne gardait deux horaires qui se chevauchent. Avec la garde,
// l'ajout prend les clés du jour que l'opération tient encore, attend sa
// validation, voit la copie et est refusé.
test('ordre inverse, fermé par la garde de chevauchement (20261204c) : planning_appliquer fini mais pas encore validé ; l\'écran ne voit pas la copie, l\'ajout direct attend la fin de l\'opération, la voit et est refusé ; aucun chevauchement', async (t) => {
  const maison = H.ordre;
  const p = personne([maison], 'ordre');
  const lundi = jour(CIBLE, 0);
  poser(maison, p, jour(SOURCE, 0), '09:00', '14:00');
  poser(maison, p, lundi, '10:00', '15:00');
  const op = operation(maison, { remplacer: true, personneId: p });
  const { plan, remplaces } = await planDe(patron, maison, { remplacer: true, personneId: p });
  assert.equal(plan.aCreer.length, 1);
  const proposition = propositionDe(plan, remplaces);
  const fond = await enFond('ordre', commeCompte(patron, `select public.planning_appliquer(${L(op.id)}::uuid, ${L(maison)}, 'semaines', ${L(JSON.stringify(op.params))}::jsonb, ${L(JSON.stringify(proposition))}::jsonb);`));
  // L'opération a tout écrit dans sa transaction, encore ouverte. Un écran
  // relit la journée avant d'ajouter : il voit l'ancien horaire, pas la copie.
  const vue = (await lireMaison(responsable.client, maison)).filter((s) => s.userId === p && s.date === lundi);
  const ajout = { debut: '07:00', fin: '09:30' };
  const conflitVu = vue.some((s) => chevauche(s.debut, s.fin, ajout.debut, ajout.fin));
  const t0 = Date.now();
  const { error } = await responsable.client.from('shifts').insert(ligneDepuisHoraire({ etablissementId: maison, userId: p, date: lundi, ...ajout, poste: 'cuisinier' }, nouvelId('direct')));
  const ms = Date.now() - t0;
  await fond.fin;
  t.diagnostic(`relu par l'écran : ${vue.map((s) => `${s.debut}-${s.fin}`).join(', ')} ; conflit vu : ${conflitVu} ; ajout direct : ${codeDe(error)} en ${ms} ms ; chevauchements après coup : ${chevauchementsReels(p)}`);
  assert.equal(conflitVu, false, 'la copie non validée est invisible au contrôle de l\'écran');
  assert.equal(error?.code, '23P01', `l'ajout direct est refusé par la garde : ${codeDe(error)}`);
  assert.equal(error?.details, 'HORAIRE_CHEVAUCHEMENT');
  assert.ok(ms >= 1000, `l'ajout direct attend la fin de l'opération (${ms} ms)`);
  assert.equal(psql(`select count(*) from public.planning_operations where id = ${L(op.id)};`), '1', 'l\'opération est validée');
  assert.equal(chevauchementsReels(p), '0', 'la copie 09:00-14:00 seule, 07:00-09:30 refusé');
});

test('règle de nuit (E3-C1) : l\'écran saute la copie qui recoupe une nuit, le même jour ou la veille ; le moteur refuse en entier la proposition de l\'ancienne règle', async (t) => {
  const maison = H.nuit;
  const pNuit = personne([maison], 'nuit');
  const pDeux = personne([maison], 'deux-dates');
  const lundi = jour(CIBLE, 0);
  const mardi = jour(CIBLE, 1);
  poser(maison, pNuit, jour(SOURCE, 0), '20:00', '23:00');
  const nuit = poser(maison, pNuit, lundi, '18:00', '01:30');
  poser(maison, pDeux, jour(SOURCE, 1), '01:00', '05:00');
  const nuitLundi = poser(maison, pDeux, lundi, '22:00', '03:00');
  assert.equal(dureeMinutes('18:00', '01:30', 0), 450, 'dureeHoraire : 18:00 à 01:30 finit le lendemain');
  assert.equal(chevauche('18:00', '01:30', '20:00', '23:00'), true, 'la règle de l\'écran suit la durée');

  // Écran : les deux copies sont sautées et comptées comme déjà présentes ; l'opération passe sans elles.
  const op = operation(maison, { remplacer: false });
  const { plan, remplaces } = await planDe(patron, maison, { remplacer: false });
  const r = await appliquer(patron, op, plan, remplaces);
  t.diagnostic(`écran : ${codeDe(r.err)} ; copies ${plan.aCreer.map((s) => `${s.date} ${s.debut}-${s.fin}`).join(', ') || 'aucune'} ; déjà présents ${plan.dejaPresents}`);
  assert.equal(r.err, null, codeDe(r.err));
  assert.equal(plan.aCreer.length, 0);
  assert.equal(plan.dejaPresents, 2);
  assert.equal(chevauchementsReels(pNuit), '0');
  assert.equal(chevauchementsReels(pDeux), '0');

  // Ancien client (règle d'avant : même jour, heures telles quelles) : son plan
  // ne voit pas les nuits et propose les deux copies. Le moteur relit la base
  // sous verrou et refuse tout (créneau occupé), rien n'est écrit.
  const existants = (await lireMaison(patron.client, maison)).filter((s) => s.id !== nuit && s.id !== nuitLundi);
  const ancien = planSemaines({ debutSource: SOURCE, offsets: [7], existants, remplacer: false, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  assert.ok(ancien.aCreer.some((s) => s.userId === pNuit && s.date === lundi && s.debut === '20:00'));
  assert.ok(ancien.aCreer.some((s) => s.userId === pDeux && s.date === mardi && s.debut === '01:00'));
  for (const [nom, aCreer] of [['nuit du même jour', ancien.aCreer.filter((s) => s.userId === pNuit)], ['nuit de la veille', ancien.aCreer.filter((s) => s.userId === pDeux)]]) {
    const o = operation(maison, { remplacer: false });
    const { error } = await patron.client.rpc('planning_appliquer', { p_operation_id: o.id, p_etablissement_id: maison, p_type: 'semaines', p_params: o.params, p_proposition: propositionDe({ aCreer, aSupprimer: [] }, []) });
    t.diagnostic(`${nom} : ${error ? `${error.code} ${error.details} ${error.hint}` : 'accepté'}`);
    assert.equal(error?.code, '40001', nom);
    assert.equal(error?.details, 'PLANNING_APERCU_PERIME', nom);
    assert.equal(error?.hint, 'occupe', nom);
    assert.equal(psql(`select count(*) from public.planning_operations where id = ${L(o.id)};`), '0', `${nom} : rien n'est écrit`);
  }
  assert.equal(chevauchementsReels(pNuit), '0');
  assert.equal(chevauchementsReels(pDeux), '0');

  // Saisie groupée de deux horaires qui se recoupent d'un jour sur l'autre :
  // refus entier aussi (étape 10, entre copies).
  const jeudi = jour(CIBLE, 3);
  const vendredi = jour(CIBLE, 4);
  const segments = [{ debut: '22:00', fin: '03:00', pause: 0, typeShift: 'simple' }, { debut: '01:00', fin: '05:00', pause: 0, typeShift: 'simple' }];
  const deuxCopies = [{ userId: pDeux, date: jeudi, debut: '22:00', fin: '03:00' }, { userId: pDeux, date: vendredi, debut: '01:00', fin: '05:00' }]
    .map((c) => ({ ...c, pause: 0, poste: null, typeShift: 'simple', source: null, note: null }));
  const opSaisie = { id: randomUUID(), params: { userIds: [pDeux], dates: [jeudi, vendredi], segments, poste: '', remplacer: false } };
  const { error: e2 } = await patron.client.rpc('planning_appliquer', { p_operation_id: opSaisie.id, p_etablissement_id: maison, p_type: 'saisie', p_params: opSaisie.params, p_proposition: { creer: deuxCopies, supprimer: [] } });
  t.diagnostic(`deux horaires d'un jour sur l'autre : ${e2 ? `${e2.code} ${e2.details}` : 'acceptés'}`);
  assert.equal(e2?.code, '22023');
  assert.equal(e2?.details, 'PLANNING_PROPOSITION_INCOHERENTE');
  // Un seul des deux passe : la saisie est juste, la règle ne refuse que le recoupement.
  const { error: e3 } = await patron.client.rpc('planning_appliquer', { p_operation_id: randomUUID(), p_etablissement_id: maison, p_type: 'saisie', p_params: opSaisie.params, p_proposition: { creer: deuxCopies.slice(0, 1), supprimer: [] } });
  assert.equal(e3, null, codeDe(e3));
  // Une contrainte naïve sur tsrange(date + debut, date + fin) refuserait tout
  // horaire de nuit : la borne basse dépasse la borne haute.
  assert.throws(() => psql(`select tsrange(${L(lundi)}::date + '22:00'::time, ${L(lundi)}::date + '03:00'::time);`), /range lower bound must be less than or equal to range upper bound/);
});

test('limite, même personne dans deux maisons : le moteur ne cherche le chevauchement que dans la maison de l\'opération, et le patron d\'une seule maison ne voit pas l\'autre', async (t) => {
  const pm = personne([H.multi1, H.multi2], 'multi');
  const lundi = jour(CIBLE, 0);
  poser(H.multi1, pm, jour(SOURCE, 0), '09:00', '14:00');
  poser(H.multi2, pm, lundi, '10:00', '15:00');
  const vueAutre = await lireMaison(patronSeul.client, H.multi2);
  const op = operation(H.multi1, { remplacer: false });
  const { plan, remplaces } = await planDe(patronSeul, H.multi1, { remplacer: false });
  const r = await appliquer(patronSeul, op, plan, remplaces);
  const deuxMaisons = psql(`select count(*) from public.shifts a join public.shifts b on a.user_id = b.user_id and a.date = b.date and a.etablissement_id <> b.etablissement_id
    and a.etablissement_id < b.etablissement_id and a.debut < b.fin and b.debut < a.fin where a.user_id = ${L(pm)};`);
  t.diagnostic(`horaires de l'autre maison lus par le patron d'une seule maison : ${vueAutre.length} ; opération : ${codeDe(r.err)} ; chevauchements entre maisons : ${deuxMaisons}`);
  assert.equal(vueAutre.length, 0, 'l\'autre maison est invisible à ce patron (RLS)');
  assert.equal(r.err, null, codeDe(r.err));
  assert.equal(deuxMaisons, '1', 'limite : 09:00-14:00 dans une maison, 10:00-15:00 dans l\'autre, le même jour');
});

test('à garder : service coupé aux bornes jointives, deux horaires le même jour qui se touchent sans se chevaucher', async (t) => {
  const maison = H.coupe;
  const p = personne([maison], 'coupe');
  const lundi = jour(CIBLE, 0);
  poser(maison, p, jour(SOURCE, 0), '10:00', '14:00');
  poser(maison, p, jour(SOURCE, 0), '18:00', '22:00');
  poser(maison, p, lundi, '14:00', '18:00');
  const op = operation(maison, { remplacer: false });
  const { plan, remplaces } = await planDe(patron, maison, { remplacer: false });
  const r = await appliquer(patron, op, plan, remplaces);
  const journee = psql(`select string_agg(debut || '-' || fin, ',' order by debut) from public.shifts where user_id = ${L(p)} and date = ${L(lundi)};`);
  t.diagnostic(`opération : ${codeDe(r.err)} ; lundi : ${journee}`);
  assert.equal(r.err, null, codeDe(r.err));
  assert.equal(journee, '10:00:00-14:00:00,14:00:00-18:00:00,18:00:00-22:00:00');
  assert.equal(chevauchementsReels(p), '0', 'bornes jointives : aucun chevauchement, une protection doit les laisser passer');
});
