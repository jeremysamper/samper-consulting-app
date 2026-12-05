// Duplication atomique du planning (lot P0-B-22, Samper Atomic Planning
// Engine, 04.12.2026).
//
// Reproduction du défaut destructeur (section 5 de la revue de P0-B-23) : une
// duplication en mode Remplacer efface d'abord les horaires de la semaine
// cible, puis crée les copies ; si la création échoue, la remise des horaires
// effacés peut échouer aussi, et la semaine cible est perdue. Les cinq
// reproductions ont été commitées en rouge avant le moteur (1603b15e) ; elles
// passent sur planning_appliquer et planning_annuler
// (20261204_planning_operations_atomiques.sql).
//
// Puis le moteur : matrice des acteurs et des entrées manipulées (section 20),
// idempotence (12), concurrence (11), annulation (13), journal (14), règles
// métier par type (10), ancien chemin des bundles d'avant P0-B-22 (17) et
// migration (21, phase schéma).
//
// Base locale seulement. Données synthétiques isolées : des maisons d'essai
// créées et retirées par le test (MARQUE), de vrais comptes du serveur
// d'authentification local (@essai.test), une équipe de profils d'essai. Les
// plans sont ceux de l'écran (planningDuplication.js), les écritures celles de
// l'écran (ecrituresDuplication.js), sur un pont qui envoie les mêmes requêtes
// que bridge.db, avec le jeton du compte. Le contenu de la base est relu avant
// et après chaque geste.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clientAnonyme, clientService, configLocale, psql, psqlEnFond, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { planCopieVers, planDuplication, planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { annulerDuplicationEcrite, ecrireDuplication, propositionDe } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne, ligneDepuisHoraire } from '../../src/modules/planning/horairesLignes.js';

const MARQUE = `essai-p0b22-${Date.now().toString(36)}`;
const L = sqlTexte;
const MAISONS = ['partie', 'coupure', 'reponse', 'annulation', 'concurrence', 'matrice', 'autre', 'entrees', 'idem', 'duel', 'pendant',
  'verrous', 'verrous2', 'annul', 'types', 'passe', 'ancien', 'roles', 'direct', 'bornes', 'visible', 'empreinte'];
const H = Object.fromEntries(MAISONS.map((m) => [m, `${MARQUE}-${m}`]));
const TOUTES = Object.values(H);
const comptes = [];
const clients = [];
const equipe = []; // profils d'essai sans compte de connexion
const A = {}; // comptes d'essai par rôle
let service;
let patron;
let responsable;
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

async function compteEssai(libelle, role, maisons = TOUTES, perms = null) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${maisons.map(L).join(',')}]::text[], true);
${perms ? `insert into public.permissions_utilisateurs (user_id, perms) values (${L(uid)}, ${L(JSON.stringify(perms))}::jsonb);` : ''}`);
  const client = clientAnonyme();
  clients.push(client);
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, email, client, session: r.data.session };
}

function personne(maison, libelle) {
  const id = randomUUID();
  equipe.push(id);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(id)}, ${L(`${MARQUE}-${libelle}-${id.slice(0, 8)}@essai.test`)}, 'Essai', ${L(libelle)}, 'cuisinier', array[${L(maison)}]::text[], true);`);
  return id;
}

// Horaires posés en une requête : [maison, personne, jour, début, fin, note].
function poserLot(lignes) {
  if (!lignes.length) return [];
  const ids = lignes.map(() => nouvelId('h'));
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste, note) values
${lignes.map(([m, u, d, de, fi, note], i) => `(${L(ids[i])}, ${L(m)}, ${L(u)}, ${L(d)}, ${L(de)}, ${L(fi)}, 'cuisinier', ${L(note ?? null)})`).join(',\n')};`);
  return ids;
}
const poser = (maison, user, date, debut, fin, note = null) => poserLot([[maison, user, date, debut, fin, note]])[0];
const desactiver = (id) => psql(`update public.profiles set actif = false where id = ${L(id)};`);

// Contenu d'une semaine de la maison, ligne à ligne (id, personne, jour,
// heures, note), et son empreinte.
const lignesSemaine = (maison, debut) => psql(`select coalesce(string_agg(id || '|' || user_id || '|' || date || '|' || debut || '|' || fin || '|' || coalesce(note, ''), E'\\n' order by id), '')
  from public.shifts where etablissement_id = ${L(maison)} and date between ${L(debut)}::date and ${L(debut)}::date + 6;`);
const empreinteSemaine = (maison, debut) => psql(`select count(*) || ':' || coalesce(md5(string_agg(id || '|' || user_id || '|' || date || '|' || debut || '|' || fin || '|' || coalesce(note, ''), ',' order by id)), '')
  from public.shifts where etablissement_id = ${L(maison)} and date between ${L(debut)}::date and ${L(debut)}::date + 6;`);
// Cases (personne, jour, heures) d'une semaine, sans les ids : ce qu'une copie
// réussie doit avoir posé.
const casesSemaine = (maison, debut) => psql(`select coalesce(string_agg(user_id || '|' || date || '|' || debut || '|' || fin, ',' order by user_id, date, debut), '')
  from public.shifts where etablissement_id = ${L(maison)} and date between ${L(debut)}::date and ${L(debut)}::date + 6;`)
  .split(',').filter(Boolean).sort().join(',');
const casesDuPlan = (plan) => plan.aCreer.map((s) => `${s.userId}|${s.date}|${s.debut}:00|${s.fin}:00`).sort().join(',');
// Tout ce que la maison contient (horaires, avec suivi et pointages) : l'état
// qu'un refus doit laisser identique.
const etatMaison = (maison) => psql(`select count(*) || ':' || coalesce(md5(string_agg(to_jsonb(s)::text, ',' order by s.id)), '') from public.shifts s where s.etablissement_id = ${L(maison)};`);
const journalDe = (id) => psql(`select count(*) from public.planning_operations where id = ${L(id)};`);
// Les horaires d'une personne dans la semaine cible.
const lignesDe = (maison, p) => lignesSemaine(maison, CIBLE).split('\n').filter((l) => l.includes(p)).join('\n');
// Ids, personnes, jours et heures de toute la maison, sans les versions : ce
// qu'une annulation doit remettre.
const casesMaison = (maison) => psql(`select count(*) || ':' || coalesce(md5(string_agg(id || '|' || user_id || '|' || date || '|' || debut || '|' || fin, ',' order by id)), '')
  from public.shifts where etablissement_id = ${L(maison)};`);

// Une équipe posée en une requête (profils d'essai sans compte).
function equipeLot(maison, nb, libelle) {
  const ids = Array.from({ length: nb }, () => randomUUID());
  equipe.push(...ids);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values
${ids.map((id, i) => `(${L(id)}, ${L(`${MARQUE}-${libelle}${i}-${id.slice(0, 8)}@essai.test`)}, 'Essai', ${L(`${libelle}${i}`)}, 'cuisinier', array[${L(maison)}]::text[], true)`).join(',\n')};`);
  return ids;
}

// Un objet dont le texte jsonb (::text, tel que la fonction le mesure) fait
// exactement n caractères.
function rembourre(base, n) {
  const sans = Number(psql(`select length(${L(JSON.stringify({ ...base, x: '' }))}::jsonb::text);`));
  return { ...base, x: 'a'.repeat(n - sans) };
}

// Un client qui ne porte que ce jeton, avec un fetch choisi.
function clientJeton(session, fetchChoisi = fetch) {
  const { url, cle } = configLocale();
  return createClient(url, cle, {
    global: { fetch: fetchChoisi, headers: { Authorization: `Bearer ${session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const estEcriture = (input, init) => {
  const methode = (init?.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
  return methode !== 'GET' && methode !== 'HEAD' && String(input?.url || input).includes('/rest/v1/');
};

// Réseau coupé juste après la première écriture : elle passe, avec sa
// réponse, les suivantes n'arrivent jamais au serveur.
function fetchCoupe() {
  let passees = 0;
  return async (input, init) => {
    if (estEcriture(input, init)) {
      passees += 1;
      if (passees > 1) throw new TypeError('Failed to fetch');
    }
    return fetch(input, init);
  };
}

// Réponse perdue : la première écriture arrive au serveur, sa réponse se perd ;
// le réseau revient ensuite.
function fetchReponsePerdue() {
  let passees = 0;
  return async (input, init) => {
    if (estEcriture(input, init)) {
      passees += 1;
      if (passees === 1) {
        await fetch(input, init);
        throw new TypeError('Failed to fetch');
      }
    }
    return fetch(input, init);
  };
}

// Réseau absent : aucune écriture n'arrive au serveur.
const fetchSansReseau = () => async (input, init) => {
  if (estEcriture(input, init)) throw new TypeError('Failed to fetch');
  return fetch(input, init);
};

// Erreur d'un appel, sans pile : code, détail du serveur, message.
const texteErreur = (e) => [e.code, e.code ? e.details : null, e.message].filter(Boolean).join(' ');
const codeDe = (e) => (e ? `${e.code || ''} ${e.details || ''}`.trim() : 'aucune');

// Le pont de l'écran (bridge.db), mêmes requêtes que legacySupabase.js, avec
// un journal des appels. createShifts et deleteShifts sont l'ancien chemin
// (bundles d'avant P0-B-22) ; planningAppliquer et planningAnnuler le nouveau.
function pont(client, journal = []) {
  return {
    journal,
    async createShifts(liste) {
      if (!liste.length) return [];
      const stamp = Date.now();
      const charge = liste.map((s, i) => ligneDepuisHoraire(s, s.id || `${MARQUE}-c${stamp}-${i}`));
      const { data, error } = await client.from('shifts').insert(charge).select();
      journal.push({ geste: 'creer', n: charge.length, erreur: error ? texteErreur(error) : null });
      if (error) throw error;
      return data;
    },
    async deleteShifts(ids) {
      const liste = (ids || []).filter(Boolean);
      if (!liste.length) return;
      const { error } = await client.from('shifts').delete().in('id', liste);
      journal.push({ geste: 'effacer', n: liste.length, erreur: error ? texteErreur(error) : null });
      if (error) throw error;
    },
    async planningAppliquer({ operationId, etablissementId, type, params, proposition }) {
      const { data, error } = await client.rpc('planning_appliquer', { p_operation_id: operationId, p_etablissement_id: etablissementId, p_type: type, p_params: params, p_proposition: proposition });
      journal.push({ geste: 'appliquer', n: (proposition.creer?.length || 0) + (proposition.supprimer?.length || 0), erreur: error ? texteErreur(error) : null });
      if (error) throw error;
      return data;
    },
    async planningAnnuler({ operationId }) {
      const { data, error } = await client.rpc('planning_annuler', { p_operation_id: operationId });
      journal.push({ geste: 'annuler', erreur: error ? texteErreur(error) : null });
      if (error) throw error;
      return data;
    },
    mapShiftFromDB: horaireDepuisLigne,
  };
}

async function tenter(f) {
  try {
    return { res: await f(), err: null };
  } catch (err) {
    return { res: null, err };
  }
}
const clientDe = (acteur) => acteur.client || acteur;
const appliquer = (acteur, op, plan, remplaces = []) => tenter(() => ecrireDuplication(pont(clientDe(acteur)), { operation: op, plan, remplaces }));
const annuler = (acteur, op) => tenter(() => annulerDuplicationEcrite(pont(clientDe(acteur)), { operation: op }));
// Appel direct de la fonction, sans l'écran : proposition écrite à la main.
const appelDirect = (client, op, proposition) => client.rpc('planning_appliquer', {
  p_operation_id: op.id, p_etablissement_id: op.etablissementId, p_type: op.type, p_params: op.params, p_proposition: proposition,
});

// Les horaires de la maison tels que l'écran les lit.
async function lireMaison(client, maison) {
  const { data, error } = await client.from('shifts').select('*').eq('etablissement_id', maison).order('date').order('debut').order('id');
  if (error) throw error;
  return data.map(horaireDepuisLigne);
}

// Semaine source : deux horaires par personne (lundi et mardi matin) ;
// semaine cible : deux horaires par personne qui chevauchent les copies
// (lundi 10 h à 15 h, mardi 8 h à 12 h), à remplacer.
function semaines(maison, personnes) {
  const lignes = [];
  personnes.forEach((p) => {
    lignes.push([maison, p, jour(SOURCE, 0), '09:00', '14:00'], [maison, p, jour(SOURCE, 1), '09:00', '14:00']);
    lignes.push([maison, p, jour(CIBLE, 0), '10:00', '15:00', 'cible'], [maison, p, jour(CIBLE, 1), '08:00', '12:00', 'cible']);
  });
  return poserLot(lignes).filter((_, i) => i % 4 >= 2);
}

const operation = (maison, extra = {}) => ({ id: randomUUID(), etablissementId: maison, type: 'semaines', params: { debutSource: SOURCE, offsets: [7], personneId: null, remplacer: true }, ...extra });
const operationPersonne = (maison, personneId) => operation(maison, { params: { debutSource: SOURCE, offsets: [7], personneId, remplacer: true } });

// Une équipe, ses deux semaines, et le plan de l'écran (Remplacer, semaine
// suivante), lu avec le jeton de `lecteur`.
async function preparer(maison, nb, { lecteur = patron, personneId = null } = {}) {
  const team = Array.from({ length: nb }, (_, i) => personne(maison, `p${i}`));
  const cibles = semaines(maison, team);
  return { team, cibles, ...(await planDe(maison, { lecteur, personneId })) };
}
async function planDe(maison, { lecteur = patron, personneId = null, debutSource = SOURCE, aPartirDu = JOUR } = {}) {
  const existants = await lireMaison(clientDe(lecteur), maison);
  const plan = planSemaines({ debutSource, offsets: [7], existants, personneId, remplacer: true, estAbsent: null, etablissementId: maison, aPartirDu });
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  return { existants, plan, remplaces, attendues: casesDuPlan(plan) };
}

// Une session psql de fond qui garde sa transaction ouverte `secondes`
// secondes après `sql`. Rendue quand la session dort (pg_stat_activity),
// dans un objet : une fonction async qui rendrait la promesse de la session
// attendrait sa fin.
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
async function chrono(f) {
  const t0 = Date.now();
  const r = await f();
  return { ...r, ms: Date.now() - t0 };
}

before(async () => {
  service = clientService();
  JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
  CIBLE = psql(`select date_trunc('week', (now() at time zone 'Europe/Zurich')::date + 14)::date::text;`);
  SOURCE = jour(CIBLE, -7);
  psql(`insert into public.etablissements (id, nom) values ${TOUTES.map((h) => `(${L(h)}, ${L(`Maison ${h}`)})`).join(', ')};`);
  patron = await compteEssai('patron', 'patron');
  responsable = await compteEssai('responsable', 'resp_cuisine');
  A.gouvernante = await compteEssai('gouvernante', 'gouvernante');
  A.consultant = await compteEssai('consultant', 'consultant', [H.matrice, H.autre]);
  A.patronAutre = await compteEssai('patron-autre', 'patron', [H.autre]);
  A.sansMaison = await compteEssai('sans-maison', 'patron', []);
  A.cuisinier = await compteEssai('cuisinier', 'cuisinier');
  A.cuisinierDroit = await compteEssai('cuisinier-droit', 'cuisinier', TOUTES, { 'manage:planning': true });
  A.patronRetire = await compteEssai('patron-retire', 'patron', TOUTES, { 'manage:planning': false });
  A.desactive = await compteEssai('desactive', 'patron');
  A.idem = await compteEssai('idem', 'patron');
  A.pendantMaison = await compteEssai('pendant-maison', 'patron');
  A.pendantDroit = await compteEssai('pendant-droit', 'resp_cuisine', TOUTES, { 'manage:planning': true });
  // Rôles par défaut du planning, avec la case personnelle donnée ou retirée
  // (sans case : patron, responsable, gouvernante, cuisinier ci-dessus).
  A.consultantRoles = await compteEssai('consultant-roles', 'consultant');
  A.consultantVrai = await compteEssai('consultant-vrai', 'consultant', TOUTES, { 'manage:planning': true });
  A.consultantFaux = await compteEssai('consultant-faux', 'consultant', TOUTES, { 'manage:planning': false });
  A.patronVrai = await compteEssai('patron-vrai', 'patron', TOUTES, { 'manage:planning': true });
  A.respVrai = await compteEssai('resp-vrai', 'resp_cuisine', TOUTES, { 'manage:planning': true });
  A.respFaux = await compteEssai('resp-faux', 'resp_cuisine', TOUTES, { 'manage:planning': false });
  A.gouvVrai = await compteEssai('gouv-vrai', 'gouvernante', TOUTES, { 'manage:planning': true });
  A.gouvFaux = await compteEssai('gouv-faux', 'gouvernante', TOUTES, { 'manage:planning': false });
  A.cuisinierFaux = await compteEssai('cuisinier-faux', 'cuisinier', TOUTES, { 'manage:planning': false });
  A.patronVisible = await compteEssai('patron-visible', 'patron', [H.visible]);
  desactiver(A.desactive.id); // garde son ancien jeton
});

after(async () => {
  for (const client of clients) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const maisons = TOUTES.map(L).join(',');
  const personnes = [...equipe, ...comptes].map(L).join(',') || `''`;
  psql(`delete from public.planning_operations where etablissement_id in (${maisons});
delete from public.pointages_offline where etablissement_id in (${maisons});
delete from public.absences where etablissement_id in (${maisons});
delete from public.echanges_horaires where etablissement_id in (${maisons});
delete from public.shifts where etablissement_id in (${maisons});
delete from public.permissions_utilisateurs where user_id in (${personnes});
delete from public.profiles where id in (${personnes});
delete from public.etablissements where id in (${maisons});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
});

// ---------------------------------------------------------------------------
// Section 5 : reproduction (commitée en rouge avant le moteur)
// ---------------------------------------------------------------------------

test('reproduction 1 : Remplacer avec l\'horaire d\'une personne partie dans la semaine source ne perd pas les horaires de la semaine cible', async (t) => {
  const maison = H.partie;
  const team = ['e1', 'e2', 'e3'].map((x) => personne(maison, x));
  const partie = personne(maison, 'partie');
  semaines(maison, team);
  poser(maison, partie, jour(SOURCE, 2), '09:00', '14:00');
  poser(maison, partie, jour(CIBLE, 4), '09:00', '14:00', 'cible de la personne partie');
  desactiver(partie);
  const avant = lignesSemaine(maison, CIBLE);
  const empreinteAvant = empreinteSemaine(maison, CIBLE);

  // Le plan de l'écran : « Autres copies », toute la semaine vers la suivante, Remplacer.
  const existants = await lireMaison(patron.client, maison);
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, remplacer: true, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  t.diagnostic(`plan : ${plan.aCreer.length} copies (dont ${plan.aCreer.filter((s) => s.userId === partie).length} pour la personne partie), ${plan.aSupprimer.length} horaires cibles à remplacer`);

  const db = pont(patron.client);
  let erreur = null;
  try {
    await ecrireDuplication(db, { operation: operation(maison), plan, remplaces });
  } catch (e) {
    erreur = e;
  }
  t.diagnostic(`appels : ${JSON.stringify(db.journal)}`);
  t.diagnostic(`erreur : ${codeDe(erreur)}`);
  t.diagnostic(`semaine cible avant : ${empreinteAvant}, après : ${empreinteSemaine(maison, CIBLE)}`);
  assert.ok(erreur, 'la copie de l\'horaire d\'une personne partie est refusée');
  assert.equal(erreur.details, 'PLANNING_PERSONNE_ECARTEE');
  assert.equal(lignesSemaine(maison, CIBLE), avant, 'refus entier : la semaine cible est intacte, aucun horaire n\'est perdu');
});

test('reproduction 2 : un échec de création sans lien avec la personne (réseau coupé après l\'effacement) ne perd pas la semaine cible', async (t) => {
  const maison = H.coupure;
  const team = ['e1', 'e2', 'e3'].map((x) => personne(maison, x));
  semaines(maison, team);
  const avant = lignesSemaine(maison, CIBLE);
  const existants = await lireMaison(patron.client, maison);
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, remplacer: true, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  const attendues = casesDuPlan(plan);

  const db = pont(clientJeton(patron.session, fetchCoupe()));
  let erreur = null;
  try {
    await ecrireDuplication(db, { operation: operation(maison), plan, remplaces });
  } catch (e) {
    erreur = e;
  }
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${codeDe(erreur)}`);
  t.diagnostic(`semaine cible après : ${empreinteSemaine(maison, CIBLE)}`);
  const apres = lignesSemaine(maison, CIBLE);
  assert.ok(apres === avant || casesSemaine(maison, CIBLE) === attendues,
    `la semaine cible est soit intacte, soit entièrement copiée ; trouvé :\n${apres || '(vide)'}`);
});

test('reproduction 3 : une réponse perdue après la première écriture ne laisse pas la semaine cible à moitié faite, et la reprise ne double rien', async (t) => {
  const maison = H.reponse;
  const team = ['e1', 'e2', 'e3'].map((x) => personne(maison, x));
  semaines(maison, team);
  const avant = lignesSemaine(maison, CIBLE);
  const existants = await lireMaison(patron.client, maison);
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, remplacer: true, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  const attendues = casesDuPlan(plan);
  const op = operation(maison);

  const db = pont(clientJeton(patron.session, fetchReponsePerdue()));
  let erreur = null;
  try {
    await ecrireDuplication(db, { operation: op, plan, remplaces });
  } catch (e) {
    erreur = e;
  }
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${codeDe(erreur)}`);
  const apres = lignesSemaine(maison, CIBLE);
  t.diagnostic(`semaine cible après la réponse perdue : ${empreinteSemaine(maison, CIBLE)}`);
  assert.ok(apres === avant || casesSemaine(maison, CIBLE) === attendues,
    `après la réponse perdue, la semaine cible est soit intacte, soit entièrement copiée ; trouvé :\n${apres || '(vide)'}`);

  // La personne valide de nouveau le même geste, avec la même opération.
  await ecrireDuplication(pont(patron.client), { operation: op, plan, remplaces });
  assert.equal(casesSemaine(maison, CIBLE), attendues, 'la reprise donne la semaine copiée, sans doublon');
});

test('reproduction 4 : annuler une duplication après la désactivation d\'une personne ne perd pas la semaine cible', async (t) => {
  const maison = H.annulation;
  const team = ['e1', 'e2', 'e3'].map((x) => personne(maison, x));
  const p = personne(maison, 'desactivee-ensuite');
  semaines(maison, [...team, p]);
  const existants = await lireMaison(patron.client, maison);
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, remplacer: true, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  const op = operation(maison);
  const { crees } = await ecrireDuplication(pont(patron.client), { operation: op, plan, remplaces });
  assert.equal(crees.length, plan.aCreer.length, 'la duplication passe : toute l\'équipe est active');
  const apresDuplication = lignesSemaine(maison, CIBLE);

  desactiver(p);
  const db = pont(patron.client);
  let erreur = null;
  try {
    await annulerDuplicationEcrite(db, { operation: op });
  } catch (e) {
    erreur = e;
  }
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${codeDe(erreur)} raisons=${erreur?.hint ?? ''}`);
  t.diagnostic(`semaine cible après l'annulation : ${empreinteSemaine(maison, CIBLE)}`);
  assert.ok(erreur, 'remettre l\'horaire d\'une personne désactivée est refusé : l\'annulation entière est refusée');
  assert.equal(erreur.details, 'PLANNING_ANNULATION_CONFLIT');
  assert.match(erreur.hint, /personne/);
  assert.equal(lignesSemaine(maison, CIBLE), apresDuplication, 'refus entier : la semaine reste celle de la duplication, rien n\'est perdu');
});

test('reproduction 5 : un horaire cible modifié par une autre personne après l\'aperçu n\'est pas effacé sans le dire', async (t) => {
  const maison = H.concurrence;
  const team = ['e1', 'e2'].map((x) => personne(maison, x));
  const cibles = semaines(maison, team);
  const x = cibles[0];
  const existants = await lireMaison(patron.client, maison);
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, remplacer: true, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  assert.ok(plan.aSupprimer.includes(x), 'l\'aperçu remplace l\'horaire X');

  // Pendant que le patron relit l'aperçu, la responsable corrige X.
  const modif = await responsable.client.from('shifts').update({ fin: '16:00', note: 'corrigé par la responsable' }).eq('id', x).select('id');
  assert.equal(modif.error, null, JSON.stringify(modif.error));

  const db = pont(patron.client);
  let erreur = null;
  try {
    await ecrireDuplication(db, { operation: operation(maison), plan, remplaces });
  } catch (e) {
    erreur = e;
  }
  const xApres = psql(`select coalesce((select fin || '|' || note from public.shifts where id = ${L(x)}), 'effacé');`);
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${codeDe(erreur)} ; X après : ${xApres}`);
  assert.ok(erreur, 'la duplication est refusée : X a changé depuis l\'aperçu');
  assert.equal(erreur.details, 'PLANNING_APERCU_PERIME');
  assert.equal(xApres, '16:00:00|corrigé par la responsable', 'la correction de la responsable est gardée');
});

// ---------------------------------------------------------------------------
// Section 20 : matrice des acteurs
// ---------------------------------------------------------------------------

test('matrice des acteurs : seuls les comptes actifs qui gèrent le planning de la maison écrivent ; un refus ne change rien et ne laisse aucun journal', async (t) => {
  const maison = H.matrice;
  const cas = [
    ['anonyme', clientAnonyme(), '42501'],
    ['rôle de service', service, '42501'],
    ['compte désactivé avec son ancien jeton', clientJeton(A.desactive.session), '42501 PLANNING_NON_AUTORISE'],
    ['compte sans maison', A.sansMaison.client, '42501 PLANNING_NON_AUTORISE'],
    ['patron d\'une autre maison', A.patronAutre.client, '42501 PLANNING_NON_AUTORISE'],
    ['cuisinier sans droit', A.cuisinier.client, '42501 PLANNING_NON_AUTORISE'],
    ['patron dont le droit personnel est retiré', A.patronRetire.client, '42501 PLANNING_NON_AUTORISE'],
    ['patron', patron.client, 'ok'],
    ['responsable de cuisine', responsable.client, 'ok'],
    ['gouvernante', A.gouvernante.client, 'ok'],
    ['consultant multisite', A.consultant.client, 'ok'],
    ['cuisinier à qui le droit est donné', A.cuisinierDroit.client, 'ok'],
  ];
  const team = cas.map((_, i) => personne(maison, `m${i}`));
  semaines(maison, team);
  for (const [i, [nom, client, attendu]] of cas.entries()) {
    const { plan, remplaces, attendues } = await planDe(maison, { personneId: team[i] });
    const op = operationPersonne(maison, team[i]);
    const avant = etatMaison(maison);
    const { error } = await appelDirect(client, op, propositionDe(plan, remplaces));
    const obtenu = error ? `${error.code} ${error.details || ''}`.trim() : 'ok';
    t.diagnostic(`${nom} : ${obtenu}`);
    if (attendu === 'ok') {
      assert.equal(error, null, `${nom} : ${JSON.stringify(error)}`);
      assert.equal(casesSemaine(maison, CIBLE).split(',').filter((c) => c.startsWith(team[i])).join(','), attendues, `${nom} : copie complète`);
      assert.equal(journalDe(op.id), '1');
    } else {
      assert.ok(error, `${nom} est refusé`);
      assert.equal(error.code, '42501', `${nom} : ${JSON.stringify(error)}`);
      if (attendu.includes(' ')) assert.equal(error.details, attendu.split(' ')[1], `${nom} : ${JSON.stringify(error)}`);
      assert.equal(etatMaison(maison), avant, `${nom} : rien n'a changé`);
      assert.equal(journalDe(op.id), '0', `${nom} : aucun journal`);
    }
  }
  // Le consultant n'est pas élargi : une maison qui n'est pas la sienne lui est refusée.
  const p = personne(H.entrees, 'consultant-hors');
  semaines(H.entrees, [p]);
  const { plan, remplaces } = await planDe(H.entrees, { personneId: p });
  const { error } = await appelDirect(A.consultant.client, operationPersonne(H.entrees, p), propositionDe(plan, remplaces));
  assert.equal(error?.details, 'PLANNING_NON_AUTORISE', 'consultant hors de ses maisons');
  // L'annulation suit les mêmes droits : un compte désactivé ne défait rien.
  const { err } = await annuler(clientJeton(A.desactive.session), { id: randomUUID() });
  assert.equal(err?.code, '42501');
});

// Chaque rôle par défaut du planning (policies de shifts : consultant, patron,
// resp_cuisine, gouvernante) et un témoin hors de la liste (cuisinier), sans
// case personnelle, avec la case donnée, avec la case retirée. Pour chaque
// compte, la policy (écriture directe par l'API, avec son jeton) et la
// fonction répondent pareil.
test('matrice des rôles par défaut : trois lignes par rôle (sans case, case donnée, case retirée) ; la fonction et la policy de shifts donnent la même réponse à chaque compte', async (t) => {
  const maison = H.roles;
  const cas = [
    ['consultant', 'sans case', A.consultantRoles, true],
    ['consultant', 'case donnée', A.consultantVrai, true],
    ['consultant', 'case retirée', A.consultantFaux, true],
    ['patron', 'sans case', patron, true],
    ['patron', 'case donnée', A.patronVrai, true],
    ['patron', 'case retirée', A.patronRetire, false],
    ['resp_cuisine', 'sans case', responsable, true],
    ['resp_cuisine', 'case donnée', A.respVrai, true],
    ['resp_cuisine', 'case retirée', A.respFaux, false],
    ['gouvernante', 'sans case', A.gouvernante, true],
    ['gouvernante', 'case donnée', A.gouvVrai, true],
    ['gouvernante', 'case retirée', A.gouvFaux, false],
    ['cuisinier (témoin)', 'sans case', A.cuisinier, false],
    ['cuisinier (témoin)', 'case donnée', A.cuisinierDroit, true],
    ['cuisinier (témoin)', 'case retirée', A.cuisinierFaux, false],
  ];
  const team = equipeLot(maison, cas.length, 'r');
  semaines(maison, team);
  for (const [i, [role, casePerso, acteur, attendu]] of cas.entries()) {
    const idDirect = nouvelId('policy');
    const { error: refusPolicy } = await acteur.client.from('shifts')
      .insert(ligneDepuisHoraire({ etablissementId: maison, userId: team[i], date: jour(CIBLE, 6), debut: '20:00', fin: '22:00', poste: 'cuisinier' }, idDirect));
    psql(`delete from public.shifts where id = ${L(idDirect)};`);
    const { plan, remplaces, attendues } = await planDe(maison, { personneId: team[i] });
    const op = operationPersonne(maison, team[i]);
    const avant = etatMaison(maison);
    const { error } = await appelDirect(acteur.client, op, propositionDe(plan, remplaces));
    t.diagnostic(`${role}, ${casePerso} : policy ${refusPolicy ? `refuse (${refusPolicy.code})` : 'écrit'} ; fonction ${error ? `refuse (${error.code} ${error.details})` : 'écrit'}`);
    assert.equal(!refusPolicy, attendu, `${role}, ${casePerso} : policy ${JSON.stringify(refusPolicy)}`);
    assert.equal(!error, !refusPolicy, `${role}, ${casePerso} : la fonction répond comme la policy (${JSON.stringify(error)})`);
    if (error) {
      assert.equal(error.details, 'PLANNING_NON_AUTORISE');
      assert.equal(etatMaison(maison), avant, `${role}, ${casePerso} : rien n'a changé`);
      assert.equal(journalDe(op.id), '0');
    } else {
      assert.equal(casesSemaine(maison, CIBLE).split(',').filter((c) => c.startsWith(team[i])).join(','), attendues, `${role}, ${casePerso} : copie complète`);
    }
  }
});

test('journal : illisible pour anonyme et authenticated, même pour le compte qui a fait l\'opération', async () => {
  for (const client of [clientAnonyme(), patron.client, A.consultant.client]) {
    const { data, error } = await client.from('planning_operations').select('*').limit(1);
    assert.ok(error, `lecture refusée : ${JSON.stringify(data)}`);
    assert.equal(error.code, '42501');
  }
  for (const client of [clientAnonyme(), patron.client]) {
    const { error } = await client.from('planning_operations').insert({ id: randomUUID(), etablissement_id: H.matrice, acteur_id: patron.id, type: 'semaines', empreinte: 'x' });
    assert.equal(error?.code, '42501', 'écriture directe refusée');
  }
});

// ---------------------------------------------------------------------------
// Section 20 : entrées manipulées, et section 10 : règles métier
// ---------------------------------------------------------------------------

test('entrées manipulées : horaire d\'une autre maison, personne externe, pointé, date illisible, copie qui ne recopie pas sa source, effacement non justifié, chevauchement, charge trop grande ; tout est refusé sans rien écrire', async (t) => {
  const maison = H.entrees;
  const [a, b] = ['a', 'b'].map((x) => personne(maison, x));
  const externe = personne(H.autre, 'externe');
  const cibles = semaines(maison, [a, b]);
  const ailleurs = poser(H.autre, externe, jour(CIBLE, 2), '09:00', '14:00', 'autre maison');
  const { plan, remplaces } = await planDe(maison);
  const base = propositionDe(plan, remplaces);
  const majAilleurs = psql(`select to_jsonb(updated_at) #>> '{}' from public.shifts where id = ${L(ailleurs)};`);
  const essais = [
    // Refusé comme un horaire absent : rien ne dit qu'il existe ailleurs.
    ['horaire d\'une autre maison à effacer', operation(maison), { ...base, supprimer: [...base.supprimer, { id: ailleurs, maj: majAilleurs }] }, 'PLANNING_APERCU_PERIME'],
    ['personne externe à la maison', operation(maison, { type: 'saisie', params: { userIds: [externe], dates: [jour(CIBLE, 3)], segments: [{ debut: '09:00', fin: '12:00', pause: 0, typeShift: 'simple' }], poste: '', remplacer: false } }),
      { creer: [{ source: null, userId: externe, date: jour(CIBLE, 3), debut: '09:00', fin: '12:00', pause: 0, poste: null, typeShift: 'simple', note: null }], supprimer: [] }, 'PLANNING_PERSONNE_ECARTEE'],
    ['date illisible', operation(maison, { type: 'saisie', params: { userIds: [a], dates: ['2026-02-30'], segments: [{ debut: '09:00', fin: '12:00' }], poste: '', remplacer: false } }),
      { creer: [{ userId: a, date: '2026-02-30', debut: '09:00', fin: '12:00' }], supprimer: [] }, 'PLANNING_PARAMETRES_INVALIDES'],
    ['copie dont les heures ne sont pas celles de la source', operation(maison), { ...base, creer: base.creer.map((c, i) => (i === 0 ? { ...c, fin: '23:00' } : c)) }, 'PLANNING_APERCU_PERIME'],
    ['copie hors de la semaine cible', operation(maison), { ...base, creer: base.creer.map((c, i) => (i === 0 ? { ...c, date: jour(CIBLE, 9) } : c)) }, 'PLANNING_CREATION_NON_JUSTIFIEE'],
    ['effacement en mode Compléter', operation(maison, { params: { debutSource: SOURCE, offsets: [7], personneId: null, remplacer: false } }), base, 'PLANNING_SUPPRESSION_NON_JUSTIFIEE'],
    ['effacement d\'une personne qui n\'est pas copiée', operationPersonne(maison, a), {
      creer: base.creer.filter((c) => c.userId === a), supprimer: base.supprimer,
    }, 'PLANNING_SUPPRESSION_NON_JUSTIFIEE'],
    ['deux copies qui se chevauchent', operation(maison), { ...base, creer: [...base.creer, base.creer[0]] }, 'PLANNING_PROPOSITION_INCOHERENTE'],
    ['version d\'horaire absente', operation(maison), { ...base, supprimer: base.supprimer.map((d) => ({ id: d.id, maj: null })) }, 'PLANNING_APERCU_PERIME'],
    ['type inconnu', operation(maison, { type: 'tout' }), base, 'PLANNING_PARAMETRES_INVALIDES'],
    ['décalage qui n\'est pas une semaine', operation(maison, { params: { debutSource: SOURCE, offsets: [3], personneId: null, remplacer: true } }), base, 'PLANNING_PARAMETRES_INVALIDES'],
    ['charge trop grande', operation(maison), { creer: Array.from({ length: 4001 }, () => base.creer[0]), supprimer: [] }, 'PLANNING_PROPOSITION_TROP_GRANDE'],
  ];
  const avant = etatMaison(maison);
  const avantAilleurs = etatMaison(H.autre);
  for (const [nom, op, proposition, attendu] of essais) {
    const { error } = await appelDirect(patron.client, op, proposition);
    t.diagnostic(`${nom} : ${error ? `${error.code} ${error.details}` : 'accepté'}`);
    assert.equal(error?.details, attendu, `${nom} : ${JSON.stringify(error)}`);
    assert.equal(journalDe(op.id), '0', `${nom} : aucun journal`);
  }
  assert.equal(etatMaison(maison), avant, 'la maison est intacte');
  assert.equal(etatMaison(H.autre), avantAilleurs, 'l\'autre maison est intacte');

  // Un horaire pointé n'est jamais effacé, même proposé à la main ; un
  // pointage hors ligne en attente le protège aussi.
  psql(`update public.shifts set pointage_debut = '10:02' where id = ${L(cibles[0])};`);
  const relu = await planDe(maison);
  assert.ok(!relu.plan.aSupprimer.includes(cibles[0]), 'l\'aperçu garde le pointé');
  const forcee = propositionDe({ ...relu.plan, aSupprimer: [...relu.plan.aSupprimer, cibles[0]] }, relu.existants);
  const p1 = await appelDirect(patron.client, operation(maison), forcee);
  assert.equal(p1.error?.details, 'PLANNING_HORAIRE_POINTE');
  psql(`insert into public.pointages_offline (client_uuid, shift_id, user_id, etablissement_id, type_pointage, event_at, applied)
    values (gen_random_uuid(), ${L(cibles[2])}, ${L(b)}, ${L(maison)}, 'arrivee', now(), false);`);
  const relu2 = await planDe(maison);
  const p2 = await appelDirect(patron.client, operation(maison), propositionDe(relu2.plan, relu2.remplaces));
  assert.equal(p2.error?.details, 'PLANNING_POINTAGE_EN_ATTENTE');
  assert.equal(psql(`select count(*) from public.shifts where id in (${L(cibles[0])}, ${L(cibles[2])});`), '2', 'les deux horaires sont en place');
});

test('règles métier par type : absences (copies seulement), jours passés, personne partie jamais effacée, saisie groupée, Dupliquer vers, copie d\'un jour', async (t) => {
  const maison = H.types;
  // Copie sur un jour d'absence acceptée : refusée ; la saisie groupée garde sa règle (aucune).
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => personne(maison, x));
  semaines(maison, [a]);
  psql(`insert into public.absences (etablissement_id, user_id, motif, date_debut, date_fin, statut)
    values (${L(maison)}, ${L(a)}, 'conge', ${L(jour(CIBLE, 0))}, ${L(jour(CIBLE, 0))}, 'acceptee');`);
  const copie = await planDe(maison, { personneId: a });
  const r1 = await appliquer(patron, operationPersonne(maison, a), copie.plan, copie.remplaces);
  assert.equal(r1.err?.details, 'PLANNING_PERSONNE_ABSENTE', codeDe(r1.err));
  const saisie = {
    aCreer: [{ userId: a, date: jour(CIBLE, 0), debut: '18:00', fin: '22:00', pause: 0, poste: '', typeShift: 'simple' }],
    aSupprimer: [],
  };
  const opSaisie = operation(maison, { type: 'saisie', params: { userIds: [a], dates: [jour(CIBLE, 0)], segments: [{ debut: '18:00', fin: '22:00', pause: 0, typeShift: 'simple' }], poste: '', remplacer: false } });
  const r2 = await appliquer(patron, opSaisie, saisie);
  assert.equal(r2.err, null, `saisie groupée sur un jour d'absence : comme avant, acceptée (${codeDe(r2.err)})`);

  // Saisie groupée en Remplacer : le conflit part, la création arrive, ensemble.
  const conflit = poser(maison, b, jour(CIBLE, 2), '10:00', '13:00', 'conflit');
  const existants = await lireMaison(patron.client, maison);
  const remplacement = {
    aCreer: [{ userId: b, date: jour(CIBLE, 2), debut: '09:00', fin: '15:00', pause: 30, poste: 'cuisinier', typeShift: 'simple' }],
    aSupprimer: [conflit],
  };
  const r3 = await appliquer(patron, operation(maison, { type: 'saisie', params: { userIds: [b], dates: [jour(CIBLE, 2)], segments: [{ debut: '09:00', fin: '15:00', pause: 30, typeShift: 'simple' }], poste: 'cuisinier', remplacer: true } }),
    remplacement, existants.filter((s) => s.id === conflit));
  assert.equal(r3.err, null, codeDe(r3.err));
  assert.deepEqual(r3.res.supprimes, [conflit]);
  assert.equal(psql(`select count(*) || ':' || min(debut) from public.shifts where user_id = ${L(b)} and date = ${L(jour(CIBLE, 2))};`), '1:09:00:00');

  // « Dupliquer vers… » : un horaire de c recopié chez d deux jours ; celui qui chevauche part.
  const src = poser(maison, c, jour(CIBLE, 3), '07:00', '11:00', 'source');
  const vieux = poser(maison, d, jour(CIBLE, 4), '08:00', '09:00', 'remplacé');
  const ex2 = await lireMaison(patron.client, maison);
  const planVers = planCopieVers({ sources: ex2.filter((s) => s.id === src), userIds: [d], dates: [jour(CIBLE, 4), jour(CIBLE, 5)], existants: ex2, estAbsent: null, etablissementId: maison });
  const r4 = await appliquer(patron, operation(maison, { type: 'selection', params: { sourceIds: [src], userIds: [d], dates: [jour(CIBLE, 4), jour(CIBLE, 5)] } }),
    planVers, ex2.filter((s) => planVers.aSupprimer.includes(s.id)));
  assert.equal(r4.err, null, codeDe(r4.err));
  assert.equal(r4.res.crees.length, 2);
  assert.equal(psql(`select count(*) from public.shifts where id = ${L(vieux)};`), '0');

  // Copie d'un jour : le lundi de c vers mardi et mercredi (Compléter).
  const lundi = poser(maison, c, jour(CIBLE, 7), '12:00', '16:00');
  const ex3 = await lireMaison(patron.client, maison);
  const cibles = [jour(CIBLE, 8), jour(CIBLE, 9)];
  const planJour = planDuplication({ sources: ex3.filter((s) => s.id === lundi), cibles: () => cibles, existants: ex3, remplacer: false, estAbsent: null, etablissementId: maison, aPartirDu: JOUR });
  const r5 = await appliquer(patron, operation(maison, { type: 'jour', params: { jourSource: jour(CIBLE, 7), joursCibles: cibles, remplacer: false } }), planJour);
  assert.equal(r5.err, null, codeDe(r5.err));
  assert.equal(r5.res.crees.length, 2);
  t.diagnostic(`absence : ${codeDe(r1.err)} ; saisie sur absence : acceptée ; Remplacer : 1 conflit remplacé ; Dupliquer vers : 2 copies ; jour : 2 copies`);
});

test('jours passés : une copie vers une semaine passée est refusée en entier', async () => {
  const maison = H.passe;
  const p = personne(maison, 'passe');
  const debut = psql(`select (date_trunc('week', (now() at time zone 'Europe/Zurich')::date) - interval '14 days')::date::text;`);
  poserLot([[maison, p, jour(debut, 0), '09:00', '14:00'], [maison, p, jour(debut, 1), '09:00', '14:00']]);
  const { plan, remplaces } = await planDe(maison, { debutSource: debut, aPartirDu: null });
  assert.equal(plan.aCreer.length, 2, 'sans la règle de l\'écran, le plan vise la semaine passée');
  const avant = etatMaison(maison);
  const r = await appliquer(patron, operation(maison, { params: { debutSource: debut, offsets: [7], personneId: null, remplacer: true } }), plan, remplaces);
  assert.equal(r.err?.details, 'PLANNING_JOUR_PASSE');
  assert.equal(etatMaison(maison), avant);
});

// Section 20 : bornes de taille. Deux fonctions publiques : planning_appliquer
// (les quatre types, dont la saisie groupée) et planning_annuler, bornée par
// l'opération qu'elle défait. Chaque borne est essayée à sa valeur (acceptée)
// puis juste au-dessus (refusée, rien n'est écrit).
test('bornes de taille : chaque borne à sa valeur puis juste au-dessus ; l\'opération la plus grande (4000 créations et 4000 effacements) passe et s\'annule', async (t) => {
  const maison = H.bornes;
  const team = equipeLot(maison, 200, 'b');
  const dates = Array.from({ length: 20 }, (_, i) => jour(CIBLE, i));
  const seg = (debut, fin) => ({ debut, fin, pause: 0, typeShift: 'simple' });
  const saisie = (segment, remplacer) => ({ id: randomUUID(), etablissementId: maison, type: 'saisie', params: { userIds: team, dates, segments: [segment], poste: '', remplacer } });
  const lignes = (segment) => team.flatMap((u) => dates.map((d) => ({ source: null, userId: u, date: d, debut: segment.debut, fin: segment.fin, pause: 0, poste: null, typeShift: 'simple', note: null })));
  const rpc = async (nom, args) => {
    const t0 = Date.now();
    const { data, error } = await patron.client.rpc(nom, args);
    return { data, err: error, ms: Date.now() - t0 };
  };
  const appel = (op, proposition) => rpc('planning_appliquer', { p_operation_id: op.id, p_etablissement_id: op.etablissementId, p_type: op.type, p_params: op.params, p_proposition: proposition });

  // 4000 créations (borne des créations), puis 4000 créations et 4000
  // effacements en Remplacer (les deux bornes ensemble), puis l'annulation.
  const op1 = saisie(seg('09:00', '14:00'), false);
  const a1 = await appel(op1, { creer: lignes(seg('09:00', '14:00')), supprimer: [] });
  assert.equal(a1.err, null, codeDe(a1.err));
  assert.equal(a1.data.crees.length, 4000);
  const apres1 = casesMaison(maison);
  const op2 = saisie(seg('10:00', '15:00'), true);
  const a2 = await appel(op2, { creer: lignes(seg('10:00', '15:00')), supprimer: a1.data.crees.map((s) => ({ id: s.id, maj: s.updated_at })) });
  assert.equal(a2.err, null, codeDe(a2.err));
  assert.equal(a2.data.crees.length, 4000);
  assert.equal(a2.data.supprimes.length, 4000);
  const a3 = await rpc('planning_annuler', { p_operation_id: op2.id });
  assert.equal(a3.err, null, codeDe(a3.err));
  assert.equal(a3.data.retires.length, 4000);
  assert.equal(a3.data.remis.length, 4000);
  assert.equal(casesMaison(maison), apres1, 'l\'annulation remet exactement les 4000 horaires remplacés');
  t.diagnostic(`4000 créations : ${a1.ms} ms ; 4000 créations et 4000 effacements : ${a2.ms} ms ; annulation de cette opération : ${a3.ms} ms`);

  const avant = etatMaison(maison);
  const op = (type, params) => ({ id: randomUUID(), etablissementId: maison, type, params });
  const vide = { creer: [], supprimer: [] };
  const faux = (n, s) => Array.from({ length: n }, (_, i) => `${MARQUE}-${s}-${i}`);
  const jours = (n, depart = 0) => Array.from({ length: n }, (_, i) => jour(CIBLE, depart + i));
  const decalages = (n) => Array.from({ length: n }, (_, i) => 7 * (i + 1));
  const semainesDe = (offsets) => op('semaines', { debutSource: SOURCE, offsets, personneId: null, remplacer: false });
  const jourDe = (n) => op('jour', { jourSource: jour(CIBLE, 60), joursCibles: jours(n), remplacer: false });
  const selectionDe = (s, u, d) => op('selection', { sourceIds: faux(s, 's'), userIds: faux(u, 'u'), dates: jours(d) });
  const saisieDe = (u, d, g) => op('saisie', { userIds: faux(u, 'u'), dates: jours(d), segments: Array.from({ length: g }, (_, i) => seg(`${String(8 + i).padStart(2, '0')}:00`, `${String(9 + i).padStart(2, '0')}:00`)), poste: '', remplacer: false });
  const paramsDe = (n) => op('saisie', rembourre({ userIds: [team[0]], dates: [jour(CIBLE, 30)], segments: [seg('09:00', '10:00')], poste: '', remplacer: false }, n));
  const unCree = lignes(seg('09:00', '14:00'))[0];
  const TROP = 'PLANNING_PROPOSITION_TROP_GRANDE';
  const INVALIDE = 'PLANNING_PARAMETRES_INVALIDES';
  const bornes = [
    ['horaires créés (4000, jouée plus haut)', null, [op1, { creer: Array.from({ length: 4001 }, () => unCree), supprimer: [] }], TROP],
    ['horaires effacés (4000, jouée plus haut)', null, [op1, { creer: [], supprimer: faux(4001, 'e').map((id) => ({ id, maj: null })) }], TROP],
    ['paramètres : 200 000 caractères', [paramsDe(200000), vide], [paramsDe(200001), vide], TROP],
    ['proposition : 4 000 000 caractères', [saisieDe(1, 1, 1), rembourre(vide, 4000000)], [saisieDe(1, 1, 1), rembourre(vide, 4000001)], TROP],
    ['semaines : 12 décalages', [semainesDe(decalages(12)), vide], [semainesDe(decalages(13)), vide], INVALIDE],
    ['semaines : décalage de 364 jours', [semainesDe([364]), vide], [semainesDe([371]), vide], INVALIDE],
    ['jour : 31 jours cibles', [jourDe(31), vide], [jourDe(32), vide], INVALIDE],
    ['selection : 500 sources', [selectionDe(500, 1, 1), vide], [selectionDe(501, 1, 1), vide], INVALIDE],
    ['selection : 200 personnes', [selectionDe(1, 200, 1), vide], [selectionDe(1, 201, 1), vide], INVALIDE],
    ['selection : 31 jours', [selectionDe(1, 1, 31), vide], [selectionDe(1, 1, 32), vide], INVALIDE],
    ['saisie : 200 personnes', [saisieDe(200, 1, 1), vide], [saisieDe(201, 1, 1), vide], INVALIDE],
    ['saisie : 366 jours', [saisieDe(1, 366, 1), vide], [saisieDe(1, 367, 1), vide], INVALIDE],
    ['saisie : 4 segments', [saisieDe(1, 1, 4), vide], [saisieDe(1, 1, 5), vide], INVALIDE],
    ['saisie : au moins 1 segment', [saisieDe(1, 1, 1), vide], [saisieDe(1, 1, 0), vide], INVALIDE],
  ];
  for (const [nom, aLaBorne, auDessus, attendu] of bornes) {
    if (aLaBorne) {
      const [o, p] = aLaBorne;
      const r = await appel(o, p);
      assert.equal(r.err, null, `${nom}, à la borne : ${codeDe(r.err)}`);
      assert.equal(journalDe(o.id), '1');
    }
    const [o, p] = auDessus;
    const essai = { ...o, id: randomUUID() };
    const r = await appel(essai, p);
    t.diagnostic(`${nom} : à la borne ${aLaBorne ? 'acceptée' : 'acceptée plus haut'}, au-dessus ${codeDe(r.err)}`);
    assert.equal(r.err?.details, attendu, `${nom}, au-dessus : ${codeDe(r.err)}`);
    assert.equal(journalDe(essai.id), '0', `${nom} : le refus n'écrit aucun journal`);
  }
  assert.equal(etatMaison(maison), avant, 'aucun horaire n\'a changé');

  // planning_annuler ne prend qu'un identifiant d'opération (uuid) : rien
  // d'autre n'entre.
  const autre = await rpc('planning_annuler', { p_operation_id: 'pas-un-identifiant' });
  assert.equal(autre.err?.code, '22P02', codeDe(autre.err));
});

// Section 20 : rien d'une autre maison. Un horaire, une source ou une personne
// d'une autre maison se refuse exactement comme s'il n'existait pas (même
// erreur), sans attendre un verrou tenu là-bas (aucun verrou posé sur eux) ;
// une réponse ne rend que des lignes de la maison, que le compte lit déjà.
test('visibilité : un refus ne dit rien d\'une autre maison (même erreur qu\'une absence, aucun verrou) ; une réponse ne rend que des lignes de la maison lisibles par le compte', async (t) => {
  const maison = H.visible;
  const acteur = A.patronVisible; // une seule maison
  const [a] = equipeLot(maison, 1, 'v');
  semaines(maison, [a]);
  const externe = personne(H.autre, 'externe-visible');
  const ailleurs = poser(H.autre, externe, jour(CIBLE, 2), '09:00', '14:00', 'note-de-l-autre-maison');
  const majAilleurs = psql(`select to_jsonb(updated_at) #>> '{}' from public.shifts where id = ${L(ailleurs)};`);
  const absent = `${MARQUE}-absent`;
  const personneAbsente = randomUUID();
  const secrets = [ailleurs, externe, H.autre, 'externe-visible', 'note-de-l-autre-maison'];
  const avant = etatMaison(maison);
  const { plan, remplaces } = await planDe(maison, { lecteur: acteur });
  const base = propositionDe(plan, remplaces);
  const essais = [
    ['horaire à effacer', `update public.shifts set note = 'tenu' where id = ${L(ailleurs)};`,
      (id) => [operation(maison), { ...base, supprimer: [...base.supprimer, { id, maj: majAilleurs }] }], ailleurs, absent],
    ['source d\'une copie', `update public.shifts set note = 'tenu' where id = ${L(ailleurs)};`,
      (id) => [operation(maison, { type: 'selection', params: { sourceIds: [id], userIds: [a], dates: [jour(CIBLE, 5)] } }),
        { creer: [{ source: id, userId: a, date: jour(CIBLE, 5), debut: '09:00', fin: '14:00', pause: 0, poste: 'cuisinier', typeShift: 'simple', note: 'note-de-l-autre-maison' }], supprimer: [] }],
      ailleurs, absent],
    ['personne', `update public.profiles set prenom = 'tenu' where id = ${L(externe)};`,
      (id) => [operation(maison, { type: 'saisie', params: { userIds: [id], dates: [jour(CIBLE, 5)], segments: [{ debut: '09:00', fin: '12:00', pause: 0, typeShift: 'simple' }], poste: '', remplacer: false } }),
        { creer: [{ source: null, userId: id, date: jour(CIBLE, 5), debut: '09:00', fin: '12:00', pause: 0, poste: null, typeShift: 'simple', note: null }], supprimer: [] }],
      externe, personneAbsente],
  ];
  const forme = (e) => JSON.stringify({ code: e?.code, details: e?.details, hint: e?.hint, message: e?.message });
  for (const [nom, tenir, demande, etranger, inconnu] of essais) {
    const fond = await enFond(`visible-${nom.slice(0, 8)}`, tenir);
    const [opE, propE] = demande(etranger);
    const e = await chrono(async () => ({ err: (await appelDirect(acteur.client, opE, propE)).error }));
    await fond.fin;
    const [opI, propI] = demande(inconnu);
    const i = await chrono(async () => ({ err: (await appelDirect(acteur.client, opI, propI)).error }));
    t.diagnostic(`${nom} d'une autre maison : ${codeDe(e.err)} ${e.err?.hint || ''} en ${e.ms} ms ; absent : ${codeDe(i.err)} ${i.err?.hint || ''}`);
    assert.ok(e.err, `${nom} : refusé`);
    assert.equal(forme(e.err), forme(i.err), `${nom} : même erreur qu'une absence`);
    for (const s of secrets) assert.ok(!JSON.stringify(e.err).includes(s), `${nom} : le refus ne contient rien de l'autre maison`);
    assert.ok(e.ms < 1500, `${nom} : aucun verrou attendu dans l'autre maison (${e.ms} ms)`);
    assert.equal(journalDe(opE.id), '0');
  }
  assert.equal(etatMaison(maison), avant);

  // Réponse d'une opération réussie, puis de son annulation. L'état de
  // l'autre maison est pris ici, après les sessions de fond du test (qui y
  // écrivent elles-mêmes pour tenir la ligne).
  const avantAutre = etatMaison(H.autre);
  const op = operation(maison);
  const { data: res, error } = await appelDirect(acteur.client, op, base);
  assert.equal(error, null, codeDe(error));
  assert.deepEqual(Object.keys(res).sort(), ['crees', 'operation_id', 'rejoue', 'resume', 'statut', 'supprimes']);
  const parId = (x, y) => (x.id < y.id ? -1 : Number(x.id > y.id));
  const lus = async (ids) => {
    const { data, error: e } = await acteur.client.from('shifts').select('*').in('id', ids);
    assert.equal(e, null);
    return data.sort(parId);
  };
  assert.ok(res.crees.length > 0 && res.crees.every((s) => s.etablissement_id === maison), 'copies de la maison seulement');
  assert.deepEqual([...res.crees].sort(parId), await lus(res.crees.map((s) => s.id)), 'chaque copie rendue est lisible telle quelle par le compte');
  assert.deepEqual([...res.supprimes].sort(), remplaces.map((s) => s.id).sort(), 'effacés : les ids que le compte lisait dans l\'aperçu');
  const { data: ann, error: errAnn } = await acteur.client.rpc('planning_annuler', { p_operation_id: op.id });
  assert.equal(errAnn, null, codeDe(errAnn));
  assert.deepEqual(Object.keys(ann).sort(), ['operation_id', 'rejoue', 'remis', 'retires', 'statut']);
  assert.ok(ann.remis.every((s) => s.etablissement_id === maison));
  assert.deepEqual([...ann.remis].sort(parId), await lus(ann.remis.map((s) => s.id)), 'chaque horaire remis est lisible tel quel par le compte');
  assert.deepEqual([...ann.retires].sort(), res.crees.map((s) => s.id).sort());
  assert.equal(etatMaison(H.autre), avantAutre, 'l\'autre maison est intacte');
});

// ---------------------------------------------------------------------------
// Section 12 : idempotence
// ---------------------------------------------------------------------------

test('idempotence : double validation simultanée, rejeu, réseau absent, même id avec un autre contenu, un autre acteur, une autre maison, compte désactivé', async (t) => {
  const maison = H.idem;
  const { plan, remplaces, attendues } = await preparer(maison, 3, { lecteur: A.idem });
  const op = operation(maison);

  // Réseau absent deux fois de suite : rien n'arrive, rien n'est écrit.
  const avant = etatMaison(maison);
  const coupe = await tenter(() => ecrireDuplication(pont(clientJeton(A.idem.session, fetchSansReseau())), { operation: op, plan, remplaces }));
  assert.match(String(coupe.err?.message), /fetch/i);
  assert.equal(etatMaison(maison), avant);
  assert.equal(journalDe(op.id), '0');

  // Double validation : deux appels du même id en même temps.
  const [x, y] = await Promise.all([appliquer(A.idem, op, plan, remplaces), appliquer(A.idem, op, plan, remplaces)]);
  t.diagnostic(`double validation : ${codeDe(x.err)} rejoue=${x.res?.rejoue} / ${codeDe(y.err)} rejoue=${y.res?.rejoue}`);
  assert.equal(x.err, null);
  assert.equal(y.err, null);
  assert.equal([x.res.rejoue, y.res.rejoue].filter(Boolean).length, 1, 'un seul appel écrit');
  assert.deepEqual(x.res.crees.map((s) => s.id).sort(), y.res.crees.map((s) => s.id).sort(), 'les deux rendent les mêmes copies');
  assert.equal(casesSemaine(maison, CIBLE), attendues);
  const apres = etatMaison(maison);

  // Rejeu après succès : même résultat, rien de plus.
  const z = await appliquer(A.idem, op, plan, remplaces);
  assert.equal(z.res?.rejoue, true);
  assert.equal(etatMaison(maison), apres);

  // Même id, autre contenu / autre acteur / autre maison : refusés.
  const autrePlan = { ...plan, aCreer: plan.aCreer.slice(1) };
  const c1 = await appliquer(A.idem, op, autrePlan, remplaces);
  const c2 = await appliquer(patron, op, plan, remplaces);
  const c3 = await appliquer(A.idem, { ...op, etablissementId: H.duel }, plan, remplaces);
  t.diagnostic(`autre contenu : ${codeDe(c1.err)} ; autre acteur : ${codeDe(c2.err)} ; autre maison : ${codeDe(c3.err)}`);
  for (const c of [c1, c2, c3]) assert.equal(c.err?.details, 'PLANNING_OPERATION_ID_REUTILISE');
  assert.equal(etatMaison(maison), apres);

  // Compte désactivé : son rejeu ne rend rien.
  desactiver(A.idem.id);
  const d = await appliquer(A.idem, op, plan, remplaces);
  assert.equal(d.err?.details, 'PLANNING_NON_AUTORISE');
  assert.equal(psql(`select count(*) from public.planning_operations where etablissement_id = ${L(maison)};`), '1');
});

// Suites de P0-B-22 (revue du 04.12.2026, section 4) : ce que couvre
// l'empreinte d'idempotence, et un rejeu brut de planning_appliquer après
// l'annulation, sans la garde du front.
test('idempotence, empreinte et rejeu après annulation : md5 de la maison, du type, des paramètres, des créations et des effacements, sans l\'acteur, comparé à part ; un autre paramètre sous le même id est refusé ; un rejeu brut après l\'annulation n\'écrit rien et rend le statut annulé', async (t) => {
  const maison = H.empreinte;
  const { plan, remplaces } = await preparer(maison, 2);
  const op = operation(maison);
  const r = await appliquer(patron, op, plan, remplaces);
  assert.equal(r.err, null, codeDe(r.err));
  const proposition = propositionDe(plan, remplaces);

  // 1. Empreinte enregistrée = md5 des cinq éléments, recalculé sans l'acteur.
  const prop = `${L(JSON.stringify(proposition))}::jsonb`;
  const attendue = psql(`select md5(${L(maison)} || '|' || 'semaines' || '|' || ${L(JSON.stringify(op.params))}::jsonb::text || '|' || coalesce(${prop} -> 'creer', '[]'::jsonb)::text || '|' || coalesce(${prop} -> 'supprimer', '[]'::jsonb)::text);`);
  const [empreinte, acteur] = psql(`select empreinte || '|' || acteur_id from public.planning_operations where id = ${L(op.id)};`).split('|');
  assert.equal(empreinte, attendue, 'l\'empreinte couvre la maison, le type, les paramètres, les créations et les effacements, et rien d\'autre');
  assert.equal(acteur, patron.id, 'l\'acteur est gardé à part, sur la ligne du journal');
  const avecActeur = psql(`select md5(${L(patron.id)} || '|' || ${L(maison)} || '|' || 'semaines' || '|' || ${L(JSON.stringify(op.params))}::jsonb::text || '|' || coalesce(${prop} -> 'creer', '[]'::jsonb)::text || '|' || coalesce(${prop} -> 'supprimer', '[]'::jsonb)::text);`);
  assert.notEqual(empreinte, avecActeur, 'l\'acteur n\'entre pas dans le md5');

  // 2. L'acteur est comparé à part, avant tout résultat : même id, même
  // contenu, autre compte, refusé sans rien écrire.
  const avant = etatMaison(maison);
  const autre = await appliquer(responsable, op, plan, remplaces);
  assert.equal(autre.err?.details, 'PLANNING_OPERATION_ID_REUTILISE', 'autre compte, même id et même contenu');
  // 3. Paramètres métier couverts : même id, même proposition, un seul
  // paramètre change.
  const p1 = await appliquer(patron, { ...op, params: { ...op.params, remplacer: false } }, plan, remplaces);
  const p2 = await appliquer(patron, { ...op, params: { ...op.params, offsets: [14] } }, plan, remplaces);
  t.diagnostic(`autre compte : ${codeDe(autre.err)} ; remplacer changé : ${codeDe(p1.err)} ; décalage changé : ${codeDe(p2.err)}`);
  for (const c of [p1, p2]) assert.equal(c.err?.details, 'PLANNING_OPERATION_ID_REUTILISE');
  assert.equal(etatMaison(maison), avant);
  assert.equal(psql(`select count(*) from public.planning_operations where etablissement_id = ${L(maison)};`), '1');

  // 4. Annulation, puis rejeu brut du même appel (sans ecrireDuplication).
  const a = await annuler(patron, op);
  assert.equal(a.err, null, codeDe(a.err));
  const apres = etatMaison(maison);
  const journal = () => psql(`select statut || '|' || coalesce(annulee_le::text, '') || '|' || coalesce(annulee_par, '') || '|' || md5(crees::text || supprimes::text) from public.planning_operations where id = ${L(op.id)};`);
  const journalAvant = journal();
  assert.match(journalAvant, /^annulee\|/);
  const { data, error } = await clientDe(patron).rpc('planning_appliquer', { p_operation_id: op.id, p_etablissement_id: maison, p_type: 'semaines', p_params: op.params, p_proposition: proposition });
  t.diagnostic(`rejeu brut après annulation : erreur ${error ? texteErreur(error) : 'aucune'} ; statut ${data?.statut} ; rejoue ${data?.rejoue} ; créés ${data?.crees?.length} ; supprimés listés ${data?.supprimes?.length}`);
  assert.equal(error, null);
  assert.equal(data.statut, 'annulee', 'le serveur rend le statut enregistré, pas un succès');
  assert.equal(data.rejoue, true);
  assert.deepEqual(data.crees, [], 'aucune copie rendue : elles ont été retirées par l\'annulation');
  assert.equal(etatMaison(maison), apres, 'rien n\'est réécrit');
  assert.equal(journal(), journalAvant, 'le journal ne change pas');
  // 5. Par l'écran : le statut annulé est un refus.
  const f = await appliquer(patron, op, plan, remplaces);
  assert.equal(f.err?.details, 'PLANNING_OPERATION_ID_REUTILISE');
  assert.equal(etatMaison(maison), apres);
});

// ---------------------------------------------------------------------------
// Section 11 : concurrence
// ---------------------------------------------------------------------------

test('concurrence : deux duplications de la même semaine en même temps, une seule passe, l\'autre est refusée en entier', async (t) => {
  const maison = H.duel;
  const { plan, remplaces, attendues } = await preparer(maison, 4);
  const [x, y] = await Promise.all([appliquer(patron, operation(maison), plan, remplaces), appliquer(responsable, operation(maison), plan, remplaces)]);
  t.diagnostic(`première : ${codeDe(x.err)} ; seconde : ${codeDe(y.err)}`);
  assert.equal([x.err, y.err].filter(Boolean).length, 1, 'une seule passe');
  assert.equal((x.err || y.err).details, 'PLANNING_APERCU_PERIME');
  assert.equal(casesSemaine(maison, CIBLE), attendues, 'la semaine est copiée une fois, sans doublon');
  assert.equal(psql(`select count(*) from public.planning_operations where etablissement_id = ${L(maison)};`), '1');
});

test('concurrence : modification, pointage, désactivation, retrait de maison et retrait de droit pendant la publication ; l\'opération attend puis refuse en entier', async (t) => {
  const maison = H.pendant;
  const scenario = async (nom, sql, acteur, attendu, verifier) => {
    const p = personne(maison, nom);
    const [cibleLundi] = semaines(maison, [p]);
    const { plan, remplaces } = await planDe(maison, { personneId: p });
    const avant = lignesSemaine(maison, CIBLE).split('\n').filter((l) => l.includes(p)).join('\n');
    const fond = await enFond(nom, sql({ p, cibleLundi }));
    const r = await chrono(() => appliquer(acteur, operationPersonne(maison, p), plan, remplaces));
    await fond.fin;
    t.diagnostic(`${nom} : ${codeDe(r.err)} après ${r.ms} ms d'attente`);
    assert.ok(r.ms >= 1000, `${nom} : l'opération a attendu la fin de l'autre écriture (${r.ms} ms)`);
    assert.equal(r.err?.details, attendu, `${nom} : ${codeDe(r.err)}`);
    verifier({ p, cibleLundi, avant });
  };
  const semaineDe = (p) => lignesSemaine(maison, CIBLE).split('\n').filter((l) => l.includes(p)).join('\n');
  await scenario('modification', ({ cibleLundi }) => `update public.shifts set note = 'modifié pendant' where id = ${L(cibleLundi)};`, patron, 'PLANNING_APERCU_PERIME',
    ({ cibleLundi }) => assert.equal(psql(`select note from public.shifts where id = ${L(cibleLundi)};`), 'modifié pendant'));
  await scenario('pointage', ({ cibleLundi }) => `update public.shifts set pointage_debut = '10:01' where id = ${L(cibleLundi)};`, patron, 'PLANNING_APERCU_PERIME',
    ({ cibleLundi }) => assert.equal(psql(`select pointage_debut from public.shifts where id = ${L(cibleLundi)};`), '10:01:00'));
  await scenario('desactivation', ({ p }) => `update public.profiles set actif = false where id = ${L(p)};`, patron, 'PLANNING_PERSONNE_ECARTEE',
    ({ p, avant }) => assert.equal(semaineDe(p), avant));
  await scenario('retrait-maison', () => `update public.profiles set etablissement_ids = array[${L(H.autre)}] where id = ${L(A.pendantMaison.id)};`, A.pendantMaison, 'PLANNING_NON_AUTORISE',
    ({ p, avant }) => assert.equal(semaineDe(p), avant));
  await scenario('retrait-droit', () => `update public.permissions_utilisateurs set perms = '{"manage:planning": false}'::jsonb where user_id = ${L(A.pendantDroit.id)};`, A.pendantDroit, 'PLANNING_NON_AUTORISE',
    ({ p, avant }) => assert.equal(semaineDe(p), avant));
});

// Avant la garde de chevauchement (mesuré jusqu'à 9a97b668) : l'écriture
// directe ne voyait pas le verrou consultatif et passait sans attendre. La
// garde (20261204c) prend les mêmes clés que le moteur, la veille, le jour et
// le lendemain de chaque ligne ajoutée : l'ajout direct attend son tour.
test('concurrence : les verrous consultatifs sont par maison et par jour ; ils ne bloquent pas une autre maison ; depuis la garde de chevauchement (20261204c), un ajout direct de la même maison et du même jour attend son tour comme l\'opération', async (t) => {
  const [m1, m2] = [H.verrous, H.verrous2];
  const p1 = personne(m1, 'v1');
  const p2 = personne(m2, 'v2');
  semaines(m1, [p1]);
  semaines(m2, [p2]);
  const plan1 = await planDe(m1);
  const plan2 = await planDe(m2);
  const lundi = jour(CIBLE, 0);
  // Une opération en cours sur la maison 1, lundi : son verrou consultatif est pris.
  const fond = await enFond('verrou', `select pg_advisory_xact_lock(hashtextextended('planning|' || ${L(m1)} || '|' || ${L(lundi)}, 0));`, 3);
  // Écriture directe dans la maison 1, lundi : la garde la fait attendre.
  const direct = chrono(async () => {
    const { error } = await responsable.client.from('shifts').insert(ligneDepuisHoraire({ etablissementId: m1, userId: p1, date: lundi, debut: '16:00', fin: '18:00', poste: 'cuisinier' }, nouvelId('direct')));
    return { err: error };
  });
  // Une autre maison, mêmes jours : rien ne l'arrête.
  const autre = await chrono(() => appliquer(patron, operation(m2), plan2.plan, plan2.remplaces));
  // La maison 1, lundi : l'opération attend le verrou.
  const meme = chrono(() => appliquer(patron, operation(m1), plan1.plan, plan1.remplaces));
  const [d, m] = await Promise.all([direct, meme]);
  await fond.fin;
  t.diagnostic(`écriture directe : ${d.ms} ms (${codeDe(d.err)}) ; autre maison : ${autre.ms} ms (${codeDe(autre.err)}) ; même maison et même jour : ${m.ms} ms (${codeDe(m.err)})`);
  assert.equal(d.err, null);
  assert.ok(d.ms >= 1000, `même maison, même jour : l'ajout direct attend son tour (${d.ms} ms)`);
  assert.equal(autre.err, null);
  assert.ok(autre.ms < 1500, 'aucun verrou global : une autre maison passe sans attendre');
  assert.ok(m.ms >= 1000, 'même maison, même jour : l\'opération attend');
  // Les deux relisent tout sous leurs clés : l'horaire posé en direct ne
  // chevauche pas les copies (16 h à 18 h), les deux passent.
  assert.equal(m.err, null, codeDe(m.err));
  assert.equal(psql(`select count(*) from public.shifts where etablissement_id = ${L(m1)} and date = ${L(lundi)} and debut = '16:00';`), '1');
});

// L'opération attend son tour : le verrou consultatif du jour est tenu par
// une session de fond (une autre opération du même jour). Rendu quand elle
// attend vraiment (pg_locks, clé bigint : moitié haute dans classid, basse
// dans objid).
async function attendreTour(maison, date) {
  const cle = `hashtextextended('planning|' || ${L(maison)} || '|' || ${L(date)}, 0)`;
  const t0 = Date.now();
  while (psql(`select count(*) from pg_locks l where l.locktype = 'advisory' and not l.granted and l.objsubid = 1
      and l.classid::bigint = ((${cle} >> 32) & 4294967295) and l.objid::bigint = (${cle} & 4294967295);`) === '0') {
    if (Date.now() - t0 > 10000) throw new Error(`l'opération n'attend pas son tour (${maison}, ${date})`);
    await pause(50);
  }
}
// Une écriture authenticated dans une session de fond (RLS de shifts, avec
// le jeton du compte), transaction ouverte quelques secondes.
const commeCompte = (acteur, sql) => `set local role authenticated;
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: acteur.id, role: 'authenticated' }))}, true);
${sql}`;

// Un ancien bundle écrit sur shifts par l'API. Une modification qui ne change
// aucune clé (note) ne prend pas les verrous consultatifs : c'est la relecture
// sous verrou qui protège l'opération (version, updated_at). Depuis E3-05 a2
// (20261204b_planning_fermeture_suppression), la suppression directe est
// refusée sur-le-champ (42501). Depuis la garde de chevauchement (20261204c),
// un ajout direct prend les clés du jour comme le moteur : il attend son
// tour, et celui qui recoupe une copie est refusé (23P01) ; un ajout validé
// pendant les contrôles de l'opération la fait attendre, elle le voit et
// refuse. Avant la garde (jusqu'à 9a97b668) : l'ajout passait sans attendre
// et l'opération refusait ensuite (occupe) ; un ajout ouvert pendant les
// contrôles, validé après, laissait un chevauchement.
test('concurrence : modification et ajout directs par l\'API (ancien bundle) pendant planning_appliquer ; le contrôle de version voit la modification ; la suppression directe est refusée depuis E3-05 a2 ; depuis la garde de chevauchement (20261204c), l\'ajout direct attend son tour et celui qui recoupe est refusé, l\'ajout ouvert pendant les contrôles fait attendre l\'opération, qui le voit ; aucun chevauchement', async (t) => {
  const maison = H.direct;
  const lundi = jour(CIBLE, 0);
  const tour = `select pg_advisory_xact_lock(hashtextextended('planning|' || ${L(maison)} || '|' || ${L(lundi)}, 0));`;
  const preparerPersonne = async (nom) => {
    const [p] = equipeLot(maison, 1, nom);
    const [cibleLundi] = semaines(maison, [p]);
    const { plan, remplaces } = await planDe(maison, { personneId: p });
    return { p, cibleLundi, op: operationPersonne(maison, p), proposition: propositionDe(plan, remplaces) };
  };
  const lancer = (op, proposition) => chrono(async () => ({ err: (await appelDirect(patron.client, op, proposition)).error }));

  // 2 : une écriture directe qui ne change aucune clé passe pendant que
  // l'opération attend son tour.
  const pendantLeTour = async (nom, ecrire, indice) => {
    const { p, cibleLundi, op, proposition } = await preparerPersonne(nom);
    const fond = await enFond(`direct-${nom}`, tour);
    const appel = lancer(op, proposition);
    await attendreTour(maison, lundi);
    const direct = await chrono(async () => ({ err: (await ecrire({ p, cibleLundi })).error }));
    const apresDirect = lignesDe(maison, p);
    const r = await appel;
    await fond.fin;
    t.diagnostic(`${nom} direct : ${codeDe(direct.err)} en ${direct.ms} ms ; opération : ${codeDe(r.err)} ${r.err?.hint || ''} après ${r.ms} ms`);
    assert.equal(direct.err, null, `${nom} : l'écriture directe passe`);
    assert.ok(direct.ms < 1000, `${nom} : l'écriture directe ne fait pas la queue (${direct.ms} ms)`);
    assert.ok(r.ms >= 1000, `${nom} : l'opération attendait son tour (${r.ms} ms)`);
    assert.equal(r.err?.details, 'PLANNING_APERCU_PERIME', `${nom} : ${codeDe(r.err)}`);
    assert.equal(r.err?.hint, indice, `${nom} : refus par le contrôle (${indice})`);
    assert.equal(lignesDe(maison, p), apresDirect, `${nom} : seule l'écriture directe a eu lieu`);
    assert.equal(journalDe(op.id), '0');
  };
  // 1, depuis E3-05 a2 : la suppression directe pendant que l'opération
  // attend son tour est refusée sur-le-champ ; l'opération passe ensuite,
  // rien n'a changé sous elle.
  {
    const { cibleLundi, op, proposition } = await preparerPersonne('suppression');
    const fond = await enFond('direct-suppression', tour);
    const appel = lancer(op, proposition);
    await attendreTour(maison, lundi);
    const direct = await chrono(async () => ({ err: (await responsable.client.from('shifts').delete().eq('id', cibleLundi)).error }));
    const r = await appel;
    await fond.fin;
    t.diagnostic(`suppression directe : ${codeDe(direct.err)} en ${direct.ms} ms ; opération : ${codeDe(r.err)} après ${r.ms} ms`);
    assert.equal(direct.err?.code, '42501', 'suppression directe refusée (a2)');
    assert.ok(direct.ms < 1000, `refus immédiat (${direct.ms} ms)`);
    assert.equal(r.err, null, 'l\'opération passe ensuite');
    assert.equal(journalDe(op.id), '1');
  }
  await pendantLeTour('modification', ({ cibleLundi }) => responsable.client.from('shifts').update({ note: 'modifié par l\'API' }).eq('id', cibleLundi), 'modifie');

  // 3, depuis la garde de chevauchement : l'ajout direct qui recoupe une
  // copie, lancé pendant que l'opération attend son tour, attend à son tour ;
  // l'opération passe, l'ajout est refusé, rien ne se chevauche. Le lundi
  // cible porte 10:00-15:00, la copie 09:00-14:00 : 07:00-09:30 ne recoupe
  // que la copie.
  {
    const { p, op, proposition } = await preparerPersonne('ajout');
    const fond = await enFond('direct-ajout', tour);
    const appel = lancer(op, proposition);
    await attendreTour(maison, lundi);
    const direct = await chrono(async () => ({ err: (await responsable.client.from('shifts')
      .insert(ligneDepuisHoraire({ etablissementId: maison, userId: p, date: lundi, debut: '07:00', fin: '09:30', poste: 'cuisinier' }, nouvelId('direct')))).error }));
    const r = await appel;
    await fond.fin;
    const chevauchements = psql(`select count(*) from public.shifts a join public.shifts b on a.user_id = b.user_id and a.date = b.date and a.id < b.id
      and a.debut < b.fin and b.debut < a.fin where a.etablissement_id = ${L(maison)} and a.user_id = ${L(p)};`);
    t.diagnostic(`ajout direct : ${codeDe(direct.err)} en ${direct.ms} ms ; opération : ${codeDe(r.err)} après ${r.ms} ms ; chevauchements ${chevauchements}`);
    assert.equal(direct.err?.code, '23P01', `ajout direct refusé par la garde : ${codeDe(direct.err)}`);
    assert.equal(direct.err?.details, 'HORAIRE_CHEVAUCHEMENT');
    assert.ok(direct.ms >= 1000, `l'ajout direct attend son tour (${direct.ms} ms)`);
    assert.equal(r.err, null, `l'opération passe : ${codeDe(r.err)}`);
    assert.ok(r.ms >= 1000, `l'opération attendait son tour (${r.ms} ms)`);
    assert.equal(journalDe(op.id), '1');
    assert.equal(chevauchements, '0', 'aucun chevauchement');
  }

  // 4, depuis E3-05 a2 : une suppression directe ne tient plus de transaction
  // ouverte pendant l'opération ; elle est refusée dès sa première instruction
  // (avant a2 : l'opération attendait le verrou de ligne, puis refusait,
  // PLANNING_APERCU_PERIME).
  {
    const { cibleLundi } = await preparerPersonne('suppression-ouverte');
    let refus4 = null;
    try {
      psql(`begin;
${commeCompte(responsable, `delete from public.shifts where id = ${L(cibleLundi)};`)}
rollback;`);
    } catch (e) { refus4 = String(e.stderr || e.message); }
    t.diagnostic(`suppression ouverte : ${String(refus4).split('\n')[0]}`);
    assert.match(String(refus4), /permission denied for table shifts/, 'refus dès la première instruction');
    assert.equal(psql(`select count(*) from public.shifts where id = ${L(cibleLundi)};`), '1', 'horaire intact');
  }

  // 5, fermé par la garde de chevauchement : un ajout direct dont la
  // transaction court pendant les contrôles tient les clés du jour (la garde
  // les prend à la fin de son instruction) ; l'opération attend sa validation,
  // le voit et refuse en entier. Avant la garde : l'opération ne le voyait pas,
  // et validé après, il chevauchait une copie. 07:00-09:30 ne recoupe rien à
  // l'ajout (lundi cible 10:00-15:00), seulement la copie (09:00-14:00).
  {
    const { p, op, proposition } = await preparerPersonne('ajout-ouvert');
    const id = nouvelId('direct-ouvert');
    const fond = await enFond('direct-ajout-ouvert', commeCompte(responsable, `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste)
      values (${L(id)}, ${L(maison)}, ${L(p)}, ${L(lundi)}, '07:00', '09:30', 'cuisinier');`));
    const r = await lancer(op, proposition);
    await fond.fin;
    const chevauchements = psql(`select count(*) from public.shifts a join public.shifts b on a.user_id = b.user_id and a.date = b.date and a.id < b.id
      and a.debut < b.fin and b.debut < a.fin where a.etablissement_id = ${L(maison)} and a.user_id = ${L(p)};`);
    t.diagnostic(`ajout ouvert pendant l'opération : opération ${codeDe(r.err)} ${r.err?.hint || ''} en ${r.ms} ms ; chevauchements après coup : ${chevauchements}`);
    assert.ok(r.ms >= 1000, `l'opération attend la validation de l'ajout (${r.ms} ms)`);
    assert.equal(r.err?.details, 'PLANNING_APERCU_PERIME', `l'opération voit l'ajout et refuse en entier : ${codeDe(r.err)}`);
    assert.equal(r.err?.hint, 'occupe');
    assert.equal(journalDe(op.id), '0');
    assert.equal(psql(`select count(*) from public.shifts where id = ${L(id)};`), '1', 'l\'ajout direct est validé');
    assert.equal(chevauchements, '0', 'aucun chevauchement');
  }
});

// ---------------------------------------------------------------------------
// Section 13 : annulation par la trace du serveur
// ---------------------------------------------------------------------------

test('annulation : refus entier sur conflit (copie modifiée, pointée, supprimée, créneau repris), refusée à un autre compte ; sinon remise exacte avec suivi des points et échanges, rejouable', async (t) => {
  const maison = H.annul;
  const faire = async (nom) => {
    const p = personne(maison, nom);
    const cibles = semaines(maison, [p]);
    const { plan, remplaces } = await planDe(maison, { personneId: p });
    const op = operationPersonne(maison, p);
    const r = await appliquer(patron, op, plan, remplaces);
    assert.equal(r.err, null, `${nom} : ${codeDe(r.err)}`);
    return { p, cibles, op, crees: r.res.crees };
  };
  const conflits = [
    ['modifie', ({ crees }) => `update public.shifts set note = 'retouché' where id = ${L(crees[0].id)};`],
    ['pointe', ({ crees }) => `update public.shifts set pointage_debut = '09:03' where id = ${L(crees[0].id)};`],
    ['supprime', ({ crees }) => `delete from public.shifts where id = ${L(crees[0].id)};`],
    ['occupe', ({ p }) => `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values (${L(nouvelId('occupe'))}, ${L(maison)}, ${L(p)}, ${L(jour(CIBLE, 1))}, '07:00', '09:00');`],
  ];
  for (const [raison, sql] of conflits) {
    const o = await faire(raison);
    psql(sql(o));
    const avant = etatMaison(maison);
    const r = await annuler(patron, o.op);
    t.diagnostic(`${raison} : ${codeDe(r.err)} raisons=${r.err?.hint}`);
    assert.equal(r.err?.details, 'PLANNING_ANNULATION_CONFLIT');
    assert.ok(r.err.hint.split(',').includes(raison), `raison ${raison} dans ${r.err.hint}`);
    assert.equal(etatMaison(maison), avant, `${raison} : rien n'a bougé`);
  }

  // Remise exacte : un échange ouvert et le suivi des points reviennent avec l'horaire.
  const p = personne(maison, 'remise');
  const cibles = semaines(maison, [p]);
  psql(`insert into public.echanges_horaires (etablissement_id, shift_id, demandeur, statut, message) values (${L(maison)}, ${L(cibles[0])}, ${L(p)}, 'propose', 'échange ouvert');
insert into public.points_shifts_suivi (shift_id, planifie_le, retouche_par_soi_le) select id, now() - interval '3 days', null from public.shifts where id in (${cibles.map(L).join(',')});`);
  const photo = () => psql(`select coalesce(string_agg(x, E'\\n' order by x), '') from (
      select 's|' || (to_jsonb(s) - 'updated_at')::text as x from public.shifts s where s.id in (${cibles.map(L).join(',')})
      union all select 'e|' || (to_jsonb(e) - 'updated_at')::text from public.echanges_horaires e where e.shift_id in (${cibles.map(L).join(',')})
      union all select 'p|' || to_jsonb(su)::text from public.points_shifts_suivi su where su.shift_id in (${cibles.map(L).join(',')})) t;`);
  const avant = photo();
  assert.match(avant, /^e\|/m, 'l\'échange est en place');
  assert.match(avant, /^p\|/m, 'le suivi des points est en place');
  const { plan, remplaces } = await planDe(maison, { personneId: p });
  const op = operationPersonne(maison, p);
  const r = await appliquer(patron, op, plan, remplaces);
  assert.equal(r.err, null, codeDe(r.err));
  assert.equal(photo(), '', 'Remplacer a retiré les horaires, leur échange et leur suivi');

  const autrui = await annuler(responsable, op);
  assert.equal(autrui.err?.details, 'PLANNING_ANNULATION_REFUSEE', 'l\'annulation d\'autrui est refusée');
  const ok = await annuler(patron, op);
  assert.equal(ok.err, null, codeDe(ok.err));
  assert.deepEqual(ok.res.retires.sort(), r.res.crees.map((s) => s.id).sort());
  assert.deepEqual(ok.res.remis.map((s) => s.id).sort(), [...cibles].sort());
  assert.equal(photo(), avant, 'horaires, échange et suivi des points reviennent à l\'identique (ids, champs, création)');
  assert.equal(psql(`select count(*) from public.shifts where id in (${r.res.crees.map((s) => L(s.id)).join(',')});`), '0');
  const rejeu = await annuler(patron, op);
  assert.equal(rejeu.res?.rejoue, true);
  assert.equal(photo(), avant);
  // Le même geste revalidé après l'annulation n'écrit rien.
  const revalide = await appliquer(patron, op, plan, remplaces);
  assert.equal(revalide.err?.details, 'PLANNING_OPERATION_ID_REUTILISE');
  assert.equal(photo(), avant);
});

// ---------------------------------------------------------------------------
// Section 17 : ancien chemin (bundles d'avant P0-B-22), témoin
// ---------------------------------------------------------------------------

// Avant E3-05 a2, ce chemin effaçait la semaine cible sans la recréer (B-02A
// refusait la copie de la personne partie) ; le témoin sans fermeture est
// mesuré dans planning-fermeture-suppression.test.mjs.
test('ancien chemin : un bundle d\'avant P0-B-22 qui efface puis crée est arrêté dès l\'effacement depuis E3-05 a2 (42501) ; la semaine cible reste intacte', async (t) => {
  const maison = H.ancien;
  const team = ['e1', 'e2'].map((x) => personne(maison, x));
  const partie = personne(maison, 'partie');
  semaines(maison, team);
  poser(maison, partie, jour(SOURCE, 2), '09:00', '14:00');
  desactiver(partie);
  const { plan } = await planDe(maison);
  const avant = empreinteSemaine(maison, CIBLE);
  const db = pont(patron.client);
  // L'ancien geste : effacer, puis créer (ecrituresDuplication.js de 1603b15e),
  // qui s'arrête au premier refus.
  const effacement = await tenter(() => db.deleteShifts(plan.aSupprimer));
  t.diagnostic(`ancien chemin : ${JSON.stringify(db.journal)} ; semaine cible avant ${avant}, après ${empreinteSemaine(maison, CIBLE)}`);
  assert.equal(effacement.err?.code, '42501', 'effacement direct refusé (a2)');
  assert.equal(empreinteSemaine(maison, CIBLE), avant, 'semaine cible intacte');
});

// ---------------------------------------------------------------------------
// Section 21 : migration (phase schéma)
// ---------------------------------------------------------------------------

const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const sansTransaction = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
const MIGRATION = fichier('20261204_planning_operations_atomiques.sql');
const RETOUR = fichier('20261204_planning_operations_atomiques.rollback.sql');
const lignesSortie = (sortie) => Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_0-9]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));

testSchema('migration : rejeu idempotent, retour arrière (horaires intacts, rejeu du retour), reprise identique ; droits d\'exécution et RLS du journal', () => {
  const ETAT = `(select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('planning_appliquer', 'planning_annuler', 'planning_verifier_acteur', 'planning_resultat', 'planning_refus'))
    || ':' || (to_regclass('public.planning_operations') is not null)`;
  // Corps comparés sans leurs CR, comme dans les relevés : sansTransaction
  // rejoue en LF, une copie de travail en CRLF (core.autocrlf) installe des
  // corps avec CR (étape 0 de QA-P).
  const EMPREINTE = `(select md5(string_agg(replace(pg_get_functiondef(p.oid), chr(13), ''), ',' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('planning_appliquer', 'planning_annuler', 'planning_verifier_acteur', 'planning_resultat', 'planning_refus'))`;
  const DROITS = `(select string_agg(r || '=' || has_function_privilege(r, 'public.planning_appliquer(uuid, text, text, jsonb, jsonb)', 'execute') || '/' || has_function_privilege(r, 'public.planning_annuler(uuid)', 'execute') || '/' || has_table_privilege(r, 'public.planning_operations', 'select'), ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)
    || ':' || (select relrowsecurity from pg_class where oid = 'public.planning_operations'::regclass)
    || ':' || (select count(*) from pg_policies where tablename = 'planning_operations')
    || ':' || (select string_agg(proname || '=' || prosecdef || '/' || coalesce(array_to_string(proconfig, ';'), ''), ',' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('planning_appliquer', 'planning_annuler'))`;
  const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, ',' order by s.id), '')) from public.shifts s)`;
  const JOURNAL = `(select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(o)::text, ',' order by o.id), '')) from public.planning_operations o)`;
  // Une ligne de journal posée dans la transaction : le retour arrière
  // ordinaire doit la garder (D2), la reprise la retrouver intacte.
  const r = lignesSortie(psql(`begin;
insert into public.planning_operations (id, etablissement_id, acteur_id, type, empreinte, crees, supprimes)
  values (gen_random_uuid(), (select id from public.etablissements order by id limit 1), 'temoin-d2', 'semaines', 'temoin', '[{"id":"x"}]'::jsonb, '[{"id":"y","note":"remplacé"}]'::jsonb);
select 'depart=' || ${ETAT};
select 'empreinte_depart=' || ${EMPREINTE};
select 'droits=' || ${DROITS};
select 'donnees=' || ${DONNEES};
select 'journal=' || ${JOURNAL};
${sansTransaction(MIGRATION)}
select 'rejeu=' || ${ETAT};
select 'empreinte_rejeu=' || ${EMPREINTE};
${sansTransaction(RETOUR)}
select 'retour=' || ${ETAT};
select 'donnees_retour=' || ${DONNEES};
select 'journal_retour=' || ${JOURNAL};
select 'acces_retour=' || has_table_privilege('authenticated', 'public.planning_operations', 'select') || '/' || has_table_privilege('anon', 'public.planning_operations', 'select') || '/' || (select relrowsecurity from pg_class where oid = 'public.planning_operations'::regclass);
${sansTransaction(RETOUR)}
select 'retour_rejeu=' || ${ETAT};
${sansTransaction(MIGRATION)}
select 'reprise=' || ${ETAT};
select 'empreinte_reprise=' || ${EMPREINTE};
select 'droits_reprise=' || ${DROITS};
select 'donnees_fin=' || ${DONNEES};
select 'journal_fin=' || ${JOURNAL};
rollback;`));
  assert.equal(r.depart, '5:true', 'migration installée dans la base locale');
  assert.equal(r.rejeu, '5:true');
  assert.equal(r.empreinte_rejeu, r.empreinte_depart, 'rejeu idempotent');
  assert.equal(r.retour, '0:true', 'retour arrière ordinaire : fonctions retirées, journal gardé (D2)');
  assert.equal(r.donnees_retour, r.donnees, 'le retour arrière ne touche aucun horaire');
  assert.equal(r.journal_retour, r.journal, 'le journal et ses lignes restent intacts');
  assert.equal(r.acces_retour, 'false/false/true', 'journal gardé illisible : ni authenticated ni anon, RLS active');
  assert.equal(r.retour_rejeu, '0:true', 'retour arrière rejouable');
  assert.equal(r.reprise, '5:true');
  assert.equal(r.journal_fin, r.journal, 'la reprise retrouve le journal intact');
  assert.equal(r.empreinte_reprise, r.empreinte_depart, 'reprise identique');
  assert.equal(r.droits_reprise, r.droits);
  assert.equal(r.droits, 'anon=false/false/false,authenticated=true/true/false,service_role=false/false/true:true:0:planning_annuler=true/search_path="",planning_appliquer=true/search_path=""',
    'exécution pour authenticated seulement, journal sous RLS sans policy, SECURITY DEFINER et search_path vide');
  assert.equal(r.donnees_fin, r.donnees);
  assert.equal(psql(`select ${ETAT};`), '5:true', 'état d\'origine après l\'annulation de la transaction');
});

// D2 (04.12.2026, lot P0-B-E3) : retirer le journal est une procédure
// distincte, refusée tant que les fonctions sont là ou sans confirmation.
const DEMANTELEMENT = fichier('20261204_planning_operations_atomiques.rollback-demantelement.sql');
testSchema('démantèlement du journal : procédure distincte, refusée avec les fonctions installées ou sans confirmation (rien ne change), puis table retirée et migration rejouable ; horaires intacts', () => {
  const ETAT = `(select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('planning_appliquer', 'planning_annuler', 'planning_verifier_acteur', 'planning_resultat', 'planning_refus'))
    || ':' || (to_regclass('public.planning_operations') is not null)`;
  const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, ',' order by s.id), '')) from public.shifts s)`;
  const refus = (sql) => {
    try { psql(sql); } catch (e) { return String(e.stderr || e.message); }
    return null;
  };
  const avant = psql(`select ${ETAT} || '|' || ${DONNEES};`);

  // Fonctions encore installées : refus, même confirmé.
  const r1 = refus(`begin;
set local samper.planning_demantelement = 'confirme';
${sansTransaction(DEMANTELEMENT)}
rollback;`);
  assert.match(String(r1), /PLANNING_DEMANTELEMENT_REFUSE/, 'refus nommé');
  assert.match(String(r1), /fonctions du moteur sont encore installées/);
  // Retour arrière ordinaire joué, mais sans confirmation : refus.
  const r2 = refus(`begin;
${sansTransaction(RETOUR)}
${sansTransaction(DEMANTELEMENT)}
rollback;`);
  assert.match(String(r2), /PLANNING_DEMANTELEMENT_REFUSE/);
  assert.match(String(r2), /confirmation absente/);
  assert.equal(psql(`select ${ETAT} || '|' || ${DONNEES};`), avant, 'deux refus : rien n\'a changé');

  // Ordre complet, confirmé : table retirée, rejouable, puis migration rejouée.
  const r = lignesSortie(psql(`begin;
select 'donnees=' || ${DONNEES};
${sansTransaction(RETOUR)}
set local samper.planning_demantelement = 'confirme';
${sansTransaction(DEMANTELEMENT)}
select 'demantele=' || ${ETAT};
select 'donnees_demantele=' || ${DONNEES};
${sansTransaction(DEMANTELEMENT)}
select 'demantele_rejeu=' || ${ETAT};
${sansTransaction(MIGRATION)}
select 'reprise=' || ${ETAT};
rollback;`));
  assert.equal(r.demantele, '0:false', 'fonctions et journal retirés');
  assert.equal(r.donnees_demantele, r.donnees, 'aucun horaire touché');
  assert.equal(r.demantele_rejeu, '0:false', 'sans la table, le démantèlement ne fait rien');
  assert.equal(r.reprise, '5:true', 'la migration se rejoue sur une base démantelée');
  assert.equal(psql(`select ${ETAT} || '|' || ${DONNEES};`), avant, 'état d\'origine après l\'annulation de la transaction');
});

// Les fonctions SECURITY DEFINER passent outre la RLS de shifts : elles
// reprennent l'expression effective des policies d'écriture, lue ici dans
// pg_policy de la base synchronisée, jamais dans une ancienne migration.
testSchema('droits : planning_verifier_acteur reprend l\'expression effective des policies d\'écriture de shifts lue dans pg_policy (mêmes rôles par défaut, même accès à la maison)', (t) => {
  const policies = psql(`select polname || '|' || polcmd::text || '|' || polpermissive::text || '|' || coalesce(pg_get_expr(polqual, polrelid), '') || '|' || coalesce(pg_get_expr(polwithcheck, polrelid), '')
    from pg_policy where polrelid = 'public.shifts'::regclass order by polname;`).split(/\r?\n/).map((l) => l.split('|'));
  const fonction = psql(`select pg_get_functiondef('public.planning_verifier_acteur(text)'::regprocedure);`);
  const roles = (texte) => [...texte.matchAll(/user_peut_gerer\('planning'(?:::text)?,\s*array\[([^\]]*)\]\)/gi)]
    .map((m) => m[1].split(',').map((r) => r.trim().replace(/::text$/, '').replace(/^'|'$/g, '')).sort().join(','));
  assert.deepEqual(policies.map(([nom, cmd, permissive]) => `${nom}|${cmd}|${permissive}`),
    ['shifts_delete|d|true', 'shifts_insert|a|true', 'shifts_select|r|true', 'shifts_update|w|true'], 'une policy par commande, aucune autre écriture permise');
  const ecriture = policies.filter(([, cmd]) => cmd !== 'r').flatMap(([nom, cmd, , qual, check]) => [
    ...(cmd === 'a' ? [] : [[`${nom} (using)`, qual]]),
    ...(cmd === 'd' ? [] : [[`${nom} (with check)`, check]]),
  ]);
  const attendus = 'consultant,gouvernante,patron,resp_cuisine';
  for (const [nom, expr] of ecriture) {
    t.diagnostic(`${nom} : ${expr}`);
    assert.deepEqual(roles(expr), [attendus], `${nom} : un seul user_peut_gerer('planning', ...) et ses rôles par défaut`);
    assert.match(expr, /user_can_access_etab\(etablissement_id\)/, `${nom} : accès à la maison`);
  }
  assert.deepEqual(roles(fonction), [attendus], 'la fonction : mêmes rôles par défaut que les policies');
  assert.match(fonction, /user_can_access_etab\(p_etablissement_id\)/, 'la fonction : même accès à la maison');
  assert.match(fonction, /actif is not false/, 'la fonction : compte actif (plus strict que la policy, jamais plus large)');
  assert.equal(policies.find(([nom]) => nom === 'shifts_select')[3], 'user_can_access_etab(etablissement_id)', 'lecture : tout compte de la maison lit ses horaires (base des réponses des fonctions)');
});
