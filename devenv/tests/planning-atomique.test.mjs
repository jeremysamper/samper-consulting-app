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
  'verrous', 'verrous2', 'annul', 'types', 'passe', 'ancien'];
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
    ['horaire d\'une autre maison à effacer', operation(maison), { ...base, supprimer: [...base.supprimer, { id: ailleurs, maj: majAilleurs }] }, 'PLANNING_NON_AUTORISE'],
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

test('concurrence : les verrous consultatifs sont par maison et par jour, ils ne bloquent ni une autre maison ni les écritures directes (limite documentée, relève de E3)', async (t) => {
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
  // Écriture directe dans la maison 1, lundi : rien ne l'arrête.
  const direct = await chrono(async () => {
    const { error } = await responsable.client.from('shifts').insert(ligneDepuisHoraire({ etablissementId: m1, userId: p1, date: lundi, debut: '16:00', fin: '18:00', poste: 'cuisinier' }, nouvelId('direct')));
    return { err: error };
  });
  // Une autre maison, mêmes jours : rien ne l'arrête non plus.
  const autre = await chrono(() => appliquer(patron, operation(m2), plan2.plan, plan2.remplaces));
  // La maison 1, lundi : l'opération attend le verrou.
  const meme = await chrono(() => appliquer(patron, operation(m1), plan1.plan, plan1.remplaces));
  await fond.fin;
  t.diagnostic(`écriture directe : ${direct.ms} ms (${codeDe(direct.err)}) ; autre maison : ${autre.ms} ms (${codeDe(autre.err)}) ; même maison et même jour : ${meme.ms} ms (${codeDe(meme.err)})`);
  assert.equal(direct.err, null);
  assert.ok(direct.ms < 1500, 'l\'écriture directe ne voit pas le verrou consultatif');
  assert.equal(autre.err, null);
  assert.ok(autre.ms < 1500, 'aucun verrou global : une autre maison passe sans attendre');
  assert.ok(meme.ms >= 1000, 'même maison, même jour : l\'opération attend');
  // Après l'attente, l'opération relit tout : l'horaire posé en direct ne
  // chevauche pas les copies (16 h à 18 h), elle passe donc et le garde.
  assert.equal(meme.err, null, codeDe(meme.err));
  assert.equal(psql(`select count(*) from public.shifts where etablissement_id = ${L(m1)} and date = ${L(lundi)} and debut = '16:00';`), '1');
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

test('témoin, ancien chemin : un bundle d\'avant P0-B-22 qui efface puis crée reste destructeur avec B-02A ; seul E3 le fermera', async (t) => {
  const maison = H.ancien;
  const team = ['e1', 'e2'].map((x) => personne(maison, x));
  const partie = personne(maison, 'partie');
  semaines(maison, team);
  poser(maison, partie, jour(SOURCE, 2), '09:00', '14:00');
  desactiver(partie);
  const { plan } = await planDe(maison);
  const avant = empreinteSemaine(maison, CIBLE);
  const db = pont(patron.client);
  // L'ancien geste : effacer, puis créer (ecrituresDuplication.js de 1603b15e).
  await db.deleteShifts(plan.aSupprimer);
  const creation = await tenter(() => db.createShifts(plan.aCreer));
  t.diagnostic(`ancien chemin : ${JSON.stringify(db.journal)} ; semaine cible avant ${avant}, après ${empreinteSemaine(maison, CIBLE)}`);
  assert.equal(creation.err?.code, '23514', 'B-02A refuse la copie de la personne partie');
  assert.notEqual(empreinteSemaine(maison, CIBLE), avant, 'témoin : l\'ancien chemin a effacé sans recréer ; les écritures directes restent ouvertes jusqu\'à E3');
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
  const EMPREINTE = `(select md5(string_agg(pg_get_functiondef(p.oid), ',' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('planning_appliquer', 'planning_annuler', 'planning_verifier_acteur', 'planning_resultat', 'planning_refus'))`;
  const DROITS = `(select string_agg(r || '=' || has_function_privilege(r, 'public.planning_appliquer(uuid, text, text, jsonb, jsonb)', 'execute') || '/' || has_function_privilege(r, 'public.planning_annuler(uuid)', 'execute') || '/' || has_table_privilege(r, 'public.planning_operations', 'select'), ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)
    || ':' || (select relrowsecurity from pg_class where oid = 'public.planning_operations'::regclass)
    || ':' || (select count(*) from pg_policies where tablename = 'planning_operations')
    || ':' || (select string_agg(proname || '=' || prosecdef || '/' || coalesce(array_to_string(proconfig, ';'), ''), ',' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('planning_appliquer', 'planning_annuler'))`;
  const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, ',' order by s.id), '')) from public.shifts s)`;
  const r = lignesSortie(psql(`begin;
select 'depart=' || ${ETAT};
select 'empreinte_depart=' || ${EMPREINTE};
select 'droits=' || ${DROITS};
select 'donnees=' || ${DONNEES};
${sansTransaction(MIGRATION)}
select 'rejeu=' || ${ETAT};
select 'empreinte_rejeu=' || ${EMPREINTE};
${sansTransaction(RETOUR)}
select 'retour=' || ${ETAT};
select 'donnees_retour=' || ${DONNEES};
${sansTransaction(RETOUR)}
select 'retour_rejeu=' || ${ETAT};
${sansTransaction(MIGRATION)}
select 'reprise=' || ${ETAT};
select 'empreinte_reprise=' || ${EMPREINTE};
select 'droits_reprise=' || ${DROITS};
select 'donnees_fin=' || ${DONNEES};
rollback;`));
  assert.equal(r.depart, '5:true', 'migration installée dans la base locale');
  assert.equal(r.rejeu, '5:true');
  assert.equal(r.empreinte_rejeu, r.empreinte_depart, 'rejeu idempotent');
  assert.equal(r.retour, '0:false', 'retour arrière complet');
  assert.equal(r.donnees_retour, r.donnees, 'le retour arrière ne touche aucun horaire');
  assert.equal(r.retour_rejeu, '0:false', 'retour arrière rejouable');
  assert.equal(r.reprise, '5:true');
  assert.equal(r.empreinte_reprise, r.empreinte_depart, 'reprise identique');
  assert.equal(r.droits_reprise, r.droits);
  assert.equal(r.droits, 'anon=false/false/false,authenticated=true/true/false,service_role=false/false/true:true:0:planning_annuler=true/search_path="",planning_appliquer=true/search_path=""',
    'exécution pour authenticated seulement, journal sous RLS sans policy, SECURITY DEFINER et search_path vide');
  assert.equal(r.donnees_fin, r.donnees);
  assert.equal(psql(`select ${ETAT};`), '5:true', 'état d\'origine après l\'annulation de la transaction');
});
