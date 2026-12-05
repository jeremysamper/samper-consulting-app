// Étape 2 d'E3-05 (lot P0-B-E3) : la suppression directe d'horaires est
// fermée à authenticated par l'option a2, tranchée par le Lead sur délégation
// de Jérémy le 04.12.2026 (migration 20261204b_planning_fermeture_suppression,
// inscrite non appliquée en production) : le droit DELETE de authenticated sur
// shifts est retiré, un DELETE direct est refusé (42501), l'écran le voit.
// L'option a1 (retrait de la policy shifts_delete : un DELETE direct ne voit
// plus aucune ligne, réussit et n'efface rien, sans erreur) reste mesurée
// pour comparaison, comme l'état sans fermeture (retour arrière de a2).
// Chacun de ces deux états est posé le temps de ses mesures (les appels
// passent par l'API avec de vrais jetons), puis remis dans un finally et
// comparé à l'état livré, octet pour octet : policy telle que pg_policy la
// rend (commande, rôles, expression) et droits de la table (relacl). La
// policy est remise depuis sa définition effective, relue dans pg_policy
// avant le retrait : celle du schéma de référence est plus ancienne
// (20261127_roles_hotel_droits y ajoute gouvernante après lui).
//
// La garde de chevauchement (20261204c), posée par la synchronisation, ne
// s'applique qu'après a2 (sa migration refuse tant que authenticated garde le
// droit DELETE). a2 est donc mesurée avec elle (état livré) ; sans fermeture
// et a1 sont mesurés sans elle, dans l'état où ils avaient été comparés
// (8c3d8efc) : la garde est retirée par son retour arrière avant la variante,
// puis remise depuis la copie locale du manifeste après la remise de a2, et
// son état comparé (déclencheurs, empreinte de la fonction).
//
// Mesuré sous a2 (état livré), sans fermeture et sous a1, B-02A en place :
//   - V2 : planning_supprimer par suppressionHoraires.js ;
//   - V0 (1603b15e, écritures de la duplication extraites du commit, avec les
//     mêmes appels que son pont) : Remplacer avec une personne désactivée
//     après l'aperçu, Remplacer avec des personnes actives, suppression d'un
//     horaire (même requête que V0 et que l'application historique,
//     components/supabase.js) ;
//   - la suppression d'une maison, qui efface ses horaires en cascade. Depuis
//     l'étage P0 de P0-B-E3-B (20261205_etablissements_suppression_fermee),
//     le consultant ne supprime plus aucune maison (refus 42501, rien
//     d'effacé) : la maison d'essai est retirée par la clé de service, comme
//     une maintenance, et la cascade mesurée sur ce retrait.
// Et la migration elle-même : rejeu, retour arrière, reprise, refus sans
// planning_supprimer.
//
// Phase schéma seulement (DDL sur des objets partagés, un fichier à la
// fois). Base locale ; maisons, profils et comptes d'essai (MARQUE).
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { clientAnonyme, clientService, gardeChevauchement, psql, sqlTexte, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { supprimerHoraires } from '../../src/modules/planning/suppressionHoraires.js';
import { horaireDepuisLigne } from '../../src/modules/planning/horairesLignes.js';

const V0 = '1603b15e';
const MARQUE = `essai-e3f-${Date.now().toString(36)}`;
const L = sqlTexte;
const RACINE = fileURLToPath(new URL('../..', import.meta.url));

// État de la suppression directe : policy et droits de la table.
const ETAT_EXPR = `coalesce((select p.polname || '|' || p.polcmd::text || '|' || p.polpermissive::text || '|' || array_to_string(p.polroles::regrole[]::text[], ',') || '|' || pg_get_expr(p.polqual, p.polrelid)
    from pg_policy p where p.polrelid = 'public.shifts'::regclass and p.polname = 'shifts_delete'), 'policy absente')
  || '#' || (select array_to_string(relacl, ',') from pg_class where oid = 'public.shifts'::regclass)`;
const ETAT = `select ${ETAT_EXPR};`;
const DROIT_DELETE = /authenticated=[a-zA-Z]*d[a-zA-Z]*\/postgres/;
// Définition effective de la policy, relue avant le retrait.
const DEFINITION_POLICY = `select 'create policy shifts_delete on public.shifts as '
    || case when p.polpermissive then 'permissive' else 'restrictive' end
    || ' for delete to ' || array_to_string(array(select quote_ident(r::regrole::text) from unnest(p.polroles) r), ', ')
    || ' using (' || pg_get_expr(p.polqual, p.polrelid) || ');'
  from pg_policy p where p.polrelid = 'public.shifts'::regclass and p.polname = 'shifts_delete' and p.polcmd = 'd' and p.polwithcheck is null;`;
const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const texte = (f) => fs.readFileSync(f, 'utf8');
const sansTransaction = (f) => texte(f).split(/\r?\n/).filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
const FERMETURE = fichier('20261204b_planning_fermeture_suppression.sql');
const RETOUR_FERMETURE = fichier('20261204b_planning_fermeture_suppression.rollback.sql');
const RETOUR_GARDE = fichier('20261204c_planning_garde_chevauchement.rollback.sql');
const RETOUR_B02A = fichier('20261203_horaires_affectation_garde.rollback.sql');
// Le droit DELETE rendu, sans la procédure de retour arrière : les variantes
// mesurent l'état sans fermeture avec B-02A en place, que la garde du retour
// arrière (QALD-2) refuse justement de produire.
const RENDRE_DELETE = 'grant delete on table public.shifts to authenticated;';
// États mesurés à côté de l'état livré (a2) : posés le temps des mesures,
// remis par la migration elle-même.
const VARIANTES = {
  aucune: { poser: () => RENDRE_DELETE, remise: () => texte(FERMETURE) },
  a1: {
    poser: () => `${RENDRE_DELETE}\ndrop policy shifts_delete on public.shifts;`,
    remise: () => `${psql(DEFINITION_POLICY)}\n${texte(FERMETURE)}`,
  },
};

const comptes = [];
const clients = [];
const profils = [];
const maisons = [];
let service;
let consultant;
let ancien;
let n = 0;
const jour = (debut, i) => {
  const d = new Date(`${debut}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + i);
  return d.toISOString().slice(0, 10);
};
const codeDe = (e) => (e ? `${e.code || ''} ${e.details || ''}`.trim() : 'aucune');

// Extrait un module du commit et ses imports relatifs (modèle de
// contract-anciens-clients-rh.test.mjs).
function extraire(commit, depart, dossier) {
  const vus = new Set();
  const pile = [depart];
  while (pile.length) {
    const rel = pile.pop();
    if (vus.has(rel)) continue;
    vus.add(rel);
    const texte = execFileSync('git', ['show', `${commit}:${rel}`], { cwd: RACINE, encoding: 'utf8' });
    const cible = path.join(dossier, rel);
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.writeFileSync(cible, texte);
    for (const m of texte.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      pile.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
    }
  }
  return vus;
}

async function compteEssai(libelle, role, maisonsDe) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${maisonsDe.map(L).join(',')}]::text[], true);`);
  const client = clientAnonyme();
  clients.push(client);
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

// Une maison d'essai, deux personnes, deux semaines : source lundi et mardi
// 9 h à 14 h, cible lundi 10 h à 15 h et mardi 8 h à 12 h.
let CIBLE;
let SOURCE;
let JOUR;
function maison(nom, gerant) {
  const id = `${MARQUE}-${nom}`;
  maisons.push(id);
  psql(`insert into public.etablissements (id, nom) values (${L(id)}, ${L(`Maison ${id}`)});
update public.profiles set etablissement_ids = array_append(etablissement_ids, ${L(id)}) where id = ${L(gerant.id)};`);
  const equipe = [randomUUID(), randomUUID()];
  equipe.forEach((p, i) => {
    profils.push(p);
    psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
      values (${L(p)}, ${L(`${MARQUE}-${nom}-${i}@essai.test`)}, 'Essai', ${L(`${nom}-${i}`)}, 'cuisinier', array[${L(id)}]::text[], true);`);
  });
  const lignes = [];
  equipe.forEach((p) => {
    lignes.push([p, jour(SOURCE, 0), '09:00', '14:00'], [p, jour(SOURCE, 1), '09:00', '14:00'], [p, jour(CIBLE, 0), '10:00', '15:00'], [p, jour(CIBLE, 1), '08:00', '12:00']);
  });
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste) values
${lignes.map(([p, d, de, fi]) => `(${L(`${MARQUE}-h-${(n += 1)}`)}, ${L(id)}, ${L(p)}, ${L(d)}, ${L(de)}, ${L(fi)}, 'cuisinier')`).join(',\n')};`);
  return { id, equipe };
}
const lire = (m) => JSON.parse(psql(`select coalesce(json_agg(s order by s.date, s.debut, s.id), '[]') from public.shifts s where s.etablissement_id = ${L(m)};`)).map(horaireDepuisLigne);
const semaineCible = (m) => psql(`select coalesce(string_agg(id || '@' || date || ' ' || debut || '-' || fin, ',' order by id), '') from public.shifts where etablissement_id = ${L(m)} and date between ${L(CIBLE)} and ${L(jour(CIBLE, 6))};`);
const plage = (t) => `tsrange(${t}.date + ${t}.debut, ${t}.date + ${t}.fin + case when ${t}.fin < ${t}.debut then interval '1 day' else interval '0' end, '[)')`;
const chevauchements = (m) => Number(psql(`select count(*) from public.shifts a join public.shifts b on a.user_id = b.user_id and a.id < b.id and ${plage('a')} && ${plage('b')} where a.etablissement_id = ${L(m)};`));

// Le pont de V0, mêmes requêtes que legacySupabase.js de 1603b15e
// (deleteShifts, createShifts, deleteShift) ; lignes de V0 (horairesLignes.js
// extrait du commit).
const pontV0 = (client) => ({
  async deleteShifts(ids) {
    const list = (ids || []).filter(Boolean);
    if (list.length === 0) return;
    const { error } = await client.from('shifts').delete().in('id', list);
    if (error) throw error;
  },
  async deleteShift(id) {
    const { error } = await client.from('shifts').delete().eq('id', id);
    if (error) throw error;
  },
  async createShifts(shifts) {
    const list = shifts || [];
    if (list.length === 0) return [];
    const stamp = Date.now();
    const payload = list.map((s, i) => ancien.ligneDepuisHoraire(s, s.id || (`s${stamp}-${i}-${Math.floor(Math.random() * 1000)}`)));
    const { data, error } = await client.from('shifts').insert(payload).select();
    if (error) throw error;
    return data;
  },
  mapShiftFromDB: (r) => ancien.horaireDepuisLigne(r),
});
const pontV2 = (client) => ({
  async planningSupprimer({ etablissementId, horaires }) {
    const { data, error } = await client.rpc('planning_supprimer', { p_etablissement_id: etablissementId, p_horaires: horaires });
    if (error) throw error;
    return data;
  },
});

async function remplacerV0(patron, m, { desactiver = null } = {}) {
  const existants = lire(m.id);
  const plan = ancien.planSemaines({ debutSource: SOURCE, offsets: [7], existants, personneId: null, remplacer: true, estAbsent: null, etablissementId: m.id, aPartirDu: JOUR });
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  if (desactiver) psql(`update public.profiles set actif = false where id = ${L(desactiver)};`);
  try {
    await ancien.ecrireDuplication(pontV0(patron.client), { operation: null, plan, remplaces });
    return { err: null, plan };
  } catch (err) {
    return { err, plan };
  }
}

// Une colonne de la matrice : chaque geste sur une maison neuve.
async function mesurer(t, nom) {
  const patron = await compteEssai(`patron-${nom}`, 'patron', []);
  const r = {};

  const m1 = maison(`${nom}-desact`, patron);
  const avant1 = semaineCible(m1.id);
  const d1 = await remplacerV0(patron, m1, { desactiver: m1.equipe[0] });
  r.v0RemplacerDesactivee = { erreur: codeDe(d1.err), compensation: d1.err?.compensation || null, intacte: semaineCible(m1.id) === avant1, cible: semaineCible(m1.id) };

  const m2 = maison(`${nom}-actif`, patron);
  const avant2 = semaineCible(m2.id);
  const d2 = await remplacerV0(patron, m2);
  r.v0RemplacerActif = { erreur: codeDe(d2.err), compensation: d2.err?.compensation || null, inchangee: semaineCible(m2.id) === avant2, lignes: lire(m2.id).filter((s) => s.date >= CIBLE).length, chevauchements: chevauchements(m2.id) };

  const m3 = maison(`${nom}-un`, patron);
  const un = lire(m3.id)[0];
  let e3 = null;
  try { await pontV0(patron.client).deleteShift(un.id); } catch (err) { e3 = err; }
  r.v0SuppressionUnitaire = { erreur: codeDe(e3), toujoursLa: psql(`select count(*) from public.shifts where id = ${L(un.id)};`) === '1' };

  const v2 = lire(m3.id).filter((s) => s.id !== un.id).slice(0, 2);
  let e4 = null;
  let res4 = null;
  try { res4 = await supprimerHoraires(pontV2(patron.client), { etablissementId: m3.id, horaires: v2 }); } catch (err) { e4 = err; }
  r.v2PlanningSupprimer = { erreur: codeDe(e4), supprimes: res4?.supprimes?.length ?? 0, restants: Number(psql(`select count(*) from public.shifts where id in (${v2.map((s) => L(s.id)).join(',')});`)) };

  const m4 = maison(`${nom}-cascade`, consultant);
  const { error: e5c } = await consultant.client.from('etablissements').delete().eq('id', m4.id);
  const horairesApresRefus = Number(psql(`select count(*) from public.shifts where etablissement_id = ${L(m4.id)};`));
  const { error: e5 } = await service.from('etablissements').delete().eq('id', m4.id);
  r.cascadeMaison = {
    refusConsultant: codeDe(e5c), horairesApresRefus,
    erreur: codeDe(e5), horairesRestants: Number(psql(`select count(*) from public.shifts where etablissement_id = ${L(m4.id)};`)),
  };

  t.diagnostic(`${nom} : ${JSON.stringify(r)}`);
  return r;
}

async function avecVariante(nom, f) {
  const v = VARIANTES[nom];
  const avant = psql(ETAT);
  const gardeAvant = gardeChevauchement.etat();
  assert.match(gardeAvant, /^2\|[0-9a-f]{32}$/, `${nom} : garde de chevauchement posée au départ`);
  const remise = v.remise();
  assert.match(remise, /revoke delete on table public\.shifts from authenticated;/, `${nom} : remise prête avant le changement`);
  if (nom === 'a1') assert.match(remise, /^create policy shifts_delete/, 'a1 : définition de la policy relue avant le retrait');
  try {
    psql(gardeChevauchement.retrait());
    assert.equal(gardeChevauchement.etat(), '0|absente', `${nom} : garde de chevauchement retirée le temps de la variante`);
    psql(v.poser());
    return await f(psql(ETAT));
  } finally {
    psql(remise);
    assert.equal(psql(ETAT), avant, `${nom} remis à l'état livré octet pour octet (policy et droits de shifts)`);
    if (gardeChevauchement.etat() !== gardeAvant) psql(gardeChevauchement.pose());
    assert.equal(gardeChevauchement.etat(), gardeAvant, `${nom} : garde de chevauchement remise, même empreinte`);
  }
}

before(async () => {
  service = clientService();
  JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
  CIBLE = psql(`select date_trunc('week', (now() at time zone 'Europe/Zurich')::date + 14)::date::text;`);
  SOURCE = jour(CIBLE, -7);
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-v0-planning-'));
  extraire(V0, 'src/modules/planning/ecrituresDuplication.js', dossier);
  extraire(V0, 'src/modules/planning/planningDuplication.js', dossier);
  extraire(V0, 'src/modules/planning/horairesLignes.js', dossier);
  const mod = (rel) => import(pathToFileURL(path.join(dossier, rel)).href);
  ancien = {
    ...(await mod('src/modules/planning/ecrituresDuplication.js')),
    ...(await mod('src/modules/planning/planningDuplication.js')),
    ...(await mod('src/modules/planning/horairesLignes.js')),
  };
  consultant = await compteEssai('consultant', 'consultant', []);
});

after(async () => {
  for (const client of clients) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const ms = maisons.map(L).join(',') || `''`;
  psql(`delete from public.planning_operations where etablissement_id in (${ms});
delete from public.shifts where etablissement_id in (${ms});
delete from public.profiles where id in (${[...profils, ...comptes].map(L).join(',') || `''`});
delete from public.etablissements where id in (${ms});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
});

testSchema('E3-05 étape 2, a2 livrée (droit DELETE retiré) contre V0, V2, l\'application historique et la cascade d\'une maison ; sans fermeture et a1 (policy retirée) mesurés pour comparaison, chacun remis et comparé octet pour octet', async (t) => {
  const etatDepart = psql(ETAT);
  assert.ok(etatDepart.startsWith('shifts_delete|d|true|authenticated|'), 'policy de suppression en place, inerte');
  assert.doesNotMatch(etatDepart, DROIT_DELETE, 'a2 livrée : droit DELETE de authenticated retiré au départ');
  t.diagnostic(`état de départ : md5 ${psql(`select md5(${L(etatDepart)});`)}`);

  // a2, état livré (garde de chevauchement comprise) : refus visible, rien
  // n'est effacé, rien n'est ajouté.
  assert.match(gardeChevauchement.etat(), /^2\|[0-9a-f]{32}$/, 'garde de chevauchement posée pour a2');
  const a2 = await mesurer(t, 'a2');
  assert.equal(a2.v0RemplacerDesactivee.intacte, true, 'a2 : semaine intacte');
  assert.match(a2.v0RemplacerDesactivee.erreur, /^42501/, 'a2 : refus visible à l\'effacement');
  assert.equal(a2.v0RemplacerDesactivee.compensation, null, 'a2 : rien à remettre');
  assert.match(a2.v0RemplacerActif.erreur, /^42501/, 'a2 : Remplacer de V0 refusé aussi pour une personne active');
  assert.equal(a2.v0RemplacerActif.inchangee, true);
  assert.equal(a2.v0RemplacerActif.chevauchements, 0);
  assert.match(a2.v0SuppressionUnitaire.erreur, /^42501/, 'a2 : suppression d\'un horaire refusée, visible');
  assert.equal(a2.v0SuppressionUnitaire.toujoursLa, true);

  // Sans fermeture (retour arrière de a2, garde retirée) : le défaut
  // reproduit (semaine perdue sous B-02A).
  const aucune = await avecVariante('aucune', async (etat) => {
    assert.match(etat, DROIT_DELETE, 'sans fermeture : droit DELETE rendu');
    return mesurer(t, 'aucune');
  });
  assert.equal(aucune.v0RemplacerDesactivee.intacte, false, 'sans fermeture : V0 perd la semaine cible (défaut connu, 953217cf)');
  assert.equal(aucune.v0RemplacerActif.erreur, 'aucune');
  assert.equal(aucune.v0RemplacerActif.chevauchements, 0);
  assert.equal(aucune.v0SuppressionUnitaire.toujoursLa, false);

  const a1 = await avecVariante('a1', async (etat) => {
    assert.ok(etat.startsWith('policy absente#'));
    assert.match(etat, DROIT_DELETE);
    return mesurer(t, 'a1');
  });
  // a1 (garde retirée) : rien n'est effacé, mais rien n'est dit, et Remplacer
  // ajoute à côté.
  assert.equal(a1.v0RemplacerDesactivee.intacte, true, 'a1 : semaine intacte (le DELETE n\'a rien effacé)');
  assert.equal(a1.v0RemplacerDesactivee.compensation, 'echec', 'a1 : V0 croit avoir effacé et annonce une remise échouée');
  assert.equal(a1.v0RemplacerActif.erreur, 'aucune', 'a1 : V0 croit avoir remplacé');
  assert.ok(a1.v0RemplacerActif.chevauchements > 0, 'a1 : les copies s\'ajoutent aux anciens horaires, chevauchements');
  assert.equal(a1.v0SuppressionUnitaire.erreur, 'aucune', 'a1 : suppression muette');
  assert.equal(a1.v0SuppressionUnitaire.toujoursLa, true, 'a1 : l\'horaire reste en base');

  for (const [nom, r] of [['a2', a2], ['aucune', aucune], ['a1', a1]]) {
    assert.equal(r.v2PlanningSupprimer.erreur, 'aucune', `${nom} : V2 supprime par planning_supprimer`);
    assert.equal(r.v2PlanningSupprimer.supprimes, 2);
    assert.equal(r.v2PlanningSupprimer.restants, 0);
    assert.match(r.cascadeMaison.refusConsultant, /^42501/, `${nom} : le consultant ne supprime plus la maison (étage P0 de P0-B-E3-B)`);
    assert.ok(r.cascadeMaison.horairesApresRefus > 0, `${nom} : rien n'est effacé par le refus`);
    assert.equal(r.cascadeMaison.erreur, 'aucune', `${nom} : la suppression d'une maison par la clé de service (maintenance) passe`);
    assert.equal(r.cascadeMaison.horairesRestants, 0, `${nom} : ses horaires partent en cascade`);
  }
  assert.equal(psql(ETAT), etatDepart, 'état final identique à l\'état de départ');
});

const lignesSortie = (sortie) => Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_0-9]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const refus = (sql) => {
  try { psql(sql); } catch (e) { return String(e.stderr || e.message); }
  return null;
};

testSchema('migration 20261204b (a2) : rejeu idempotent, retour arrière (après ceux de la garde de chevauchement et de B-02A) qui rend le droit à l\'identique, retour rejouable, reprise identique, aucune donnée touchée ; refusée sans planning_supprimer, rien ne change', () => {
  const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, ',' order by s.id), '')) from public.shifts s)`;
  const r = lignesSortie(psql(`begin;
select 'depart=' || ${ETAT_EXPR};
select 'donnees=' || ${DONNEES};
${sansTransaction(FERMETURE)}
select 'rejeu=' || ${ETAT_EXPR};
${sansTransaction(RETOUR_GARDE)}
${sansTransaction(RETOUR_B02A)}
${sansTransaction(RETOUR_FERMETURE)}
select 'retour=' || ${ETAT_EXPR};
select 'donnees_retour=' || ${DONNEES};
${sansTransaction(RETOUR_FERMETURE)}
select 'retour_rejeu=' || ${ETAT_EXPR};
${sansTransaction(FERMETURE)}
select 'reprise=' || ${ETAT_EXPR};
select 'donnees_fin=' || ${DONNEES};
rollback;`));
  assert.doesNotMatch(r.depart, DROIT_DELETE, 'migration installée dans la base locale');
  assert.equal(r.rejeu, r.depart, 'rejeu idempotent');
  assert.match(r.retour, DROIT_DELETE, 'retour arrière : droit DELETE rendu');
  assert.equal(r.retour.split('#')[0], r.depart.split('#')[0], 'la policy ne bouge pas');
  assert.equal(r.retour_rejeu, r.retour, 'retour arrière rejouable');
  assert.equal(r.reprise, r.depart, 'reprise identique, octet pour octet');
  assert.equal(r.donnees_retour, r.donnees, 'aucun horaire touché');
  assert.equal(r.donnees_fin, r.donnees);

  const avant = psql(ETAT);
  const sansFonction = refus(`begin;
${sansTransaction(RETOUR_GARDE)}
${sansTransaction(RETOUR_B02A)}
${sansTransaction(RETOUR_FERMETURE)}
drop function public.planning_supprimer(text, jsonb);
${sansTransaction(FERMETURE)}
rollback;`);
  assert.match(String(sansFonction), /PLANNING_FERMETURE_SANS_SUPPRIMER/, 'refus nommé sans planning_supprimer');
  assert.equal(psql(ETAT), avant, 'refus : rien n\'a changé');
  assert.equal(psql(`select to_regprocedure('public.planning_supprimer(text, jsonb)') is not null;`), 't', 'planning_supprimer toujours là');
});

// QALD-2 (OPT-RETOUR-A2, décisions D-QA-9 et L-D-2) : le retour arrière de a2
// refuse tant que la garde de chevauchement ou B-02A sont posées, en nommant
// ce qui reste ; il passe une fois les deux retirées. Témoin : sans sa garde,
// le même fichier rendait DELETE avec les deux en place.
const REFUS_RETOUR = /ERROR:\s+PLANNING_FERMETURE_RETOUR_REFUSE : le droit DELETE sur public\.shifts ne revient pas tant que restent posées : ([^.]*)\. Jouer d'abord, dans cet ordre : ([^;]*) ; rien n'est fait\.[\s\S]*DETAIL:\s+PLANNING_FERMETURE_RETOUR_REFUSE[\s\S]*HINT:\s+Ordre des retours arrière : 20261204c_planning_garde_chevauchement, puis 20261203_horaires_affectation_garde, puis ce fichier/;

testSchema('QALD-2, retour arrière de a2 dans les deux sens : refusé avec la garde de chevauchement et B-02A, avec B-02A seule, avec la garde seule (chaque fois ce qui reste est nommé, rien ne change) ; permis une fois les deux retirées (DELETE rendu) ; témoin sans la garde', () => {
  const avant = psql(ETAT);
  const cas = [
    ['', 'la garde de chevauchement et B-02A', '20261204c_planning_garde_chevauchement.rollback.sql, puis 20261203_horaires_affectation_garde.rollback.sql'],
    [sansTransaction(RETOUR_GARDE), 'B-02A', '20261203_horaires_affectation_garde.rollback.sql'],
    [sansTransaction(RETOUR_B02A), 'la garde de chevauchement', '20261204c_planning_garde_chevauchement.rollback.sql'],
    ['alter table public.shifts disable trigger trg_shifts_verif_affectation;\nalter table public.shifts disable trigger trg_shifts_verif_chevauchement_ins;\nalter table public.shifts disable trigger trg_shifts_verif_chevauchement_maj;', 'la garde de chevauchement et B-02A', '20261204c_planning_garde_chevauchement.rollback.sql, puis 20261203_horaires_affectation_garde.rollback.sql'],
  ];
  for (const [preparation, restent, retours] of cas) {
    const sortie = refus(`begin;
${preparation}
${sansTransaction(RETOUR_FERMETURE)}
rollback;`);
    const m = REFUS_RETOUR.exec(String(sortie));
    assert.ok(m, `refus nommé attendu : ${sortie}`);
    assert.equal(m[1], restent, 'ce qui reste posé est nommé');
    assert.equal(m[2], retours, 'les retours à jouer d\'abord, dans l\'ordre');
    assert.equal(psql(ETAT), avant, 'refus : rien n\'a changé');
  }
  const r = lignesSortie(psql(`begin;
${sansTransaction(RETOUR_GARDE)}
${sansTransaction(RETOUR_B02A)}
${sansTransaction(RETOUR_FERMETURE)}
select 'permis=' || ${ETAT_EXPR};
rollback;`));
  assert.match(r.permis, DROIT_DELETE, 'les deux retirées : DELETE rendu');
  const sansGarde = sansTransaction(RETOUR_FERMETURE).replace(/do \$garde\$[\s\S]*?\$garde\$;/, '');
  assert.doesNotMatch(sansGarde, /\$garde\$|raise exception/, 'témoin : bloc de garde retiré du texte');
  const t = lignesSortie(psql(`begin;
${sansGarde}
select 'temoin=' || ${ETAT_EXPR};
rollback;`));
  assert.match(t.temoin, DROIT_DELETE, 'témoin : sans la garde, DELETE revenait avec la garde de chevauchement et B-02A posées');
  assert.equal(psql(ETAT), avant);
});
