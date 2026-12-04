// Duplication atomique du planning (lot P0-B-22, Samper Atomic Planning
// Engine, 04.12.2026).
//
// Reproduction du défaut destructeur (section 5 de la revue de P0-B-23) : une
// duplication en mode Remplacer efface d'abord les horaires de la semaine
// cible, puis crée les copies ; si la création échoue, la remise des horaires
// effacés peut échouer aussi, et la semaine cible est perdue.
//
// Base locale seulement. Données synthétiques isolées : des maisons d'essai
// créées et retirées par le test (MARQUE), un vrai compte patron et un vrai
// compte de responsable du serveur d'authentification local (@essai.test),
// une équipe de profils d'essai. Le plan est celui de l'écran
// (planningDuplication.js), les écritures celles de l'écran
// (ecrituresDuplication.js), sur un pont qui envoie les mêmes requêtes que
// bridge.db, avec le jeton du patron. Le contenu de la base est relu avant et
// après chaque geste.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clientAnonyme, clientService, configLocale, psql, sqlTexte, testComportement as test } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { annulerDuplicationEcrite, ecrireDuplication } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne, ligneDepuisHoraire } from '../../src/modules/planning/horairesLignes.js';

const MARQUE = `essai-p0b22-${Date.now().toString(36)}`;
const L = sqlTexte;
const MAISONS = ['partie', 'coupure', 'reponse', 'annulation', 'concurrence'];
const H = Object.fromEntries(MAISONS.map((m) => [m, `${MARQUE}-${m}`]));
const comptes = [];
const clients = [];
const equipe = []; // profils d'essai sans compte de connexion
let service;
let patron;
let responsable;
let JOUR;
let SOURCE;
let CIBLE;
let n = 0;
const nouvelId = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const jour = (debut, i) => psql(`select (${L(debut)}::date + ${i})::text;`);

async function compteEssai(libelle, role) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${Object.values(H).map(L).join(',')}]::text[], true);`);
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

const poser = (maison, user, date, debut, fin, note = null) => {
  const id = nouvelId('h');
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste, note)
    values (${L(id)}, ${L(maison)}, ${L(user)}, ${L(date)}, ${L(debut)}, ${L(fin)}, 'cuisinier', ${L(note)});`);
  return id;
};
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
  from public.shifts where etablissement_id = ${L(maison)} and date between ${L(debut)}::date and ${L(debut)}::date + 6;`);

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

// Erreur d'un appel, sans pile : code, détail du serveur, message.
const texteErreur = (e) => [e.code, e.code ? e.details : null, e.message].filter(Boolean).join(' ');

// Le pont de l'écran (bridge.db), mêmes requêtes que legacySupabase.js, avec
// un journal des appels.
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
    mapShiftFromDB: horaireDepuisLigne,
  };
}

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
  const cibles = [];
  personnes.forEach((p) => {
    poser(maison, p, jour(SOURCE, 0), '09:00', '14:00');
    poser(maison, p, jour(SOURCE, 1), '09:00', '14:00');
    cibles.push(poser(maison, p, jour(CIBLE, 0), '10:00', '15:00', 'cible'));
    cibles.push(poser(maison, p, jour(CIBLE, 1), '08:00', '12:00', 'cible'));
  });
  return cibles;
}

const operation = (maison, extra = {}) => ({ id: randomUUID(), etablissementId: maison, type: 'semaines', params: { debutSource: SOURCE, offsets: [7], personneId: null, remplacer: true }, ...extra });

before(async () => {
  service = clientService();
  JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
  CIBLE = psql(`select date_trunc('week', (now() at time zone 'Europe/Zurich')::date + 14)::date::text;`);
  SOURCE = jour(CIBLE, -7);
  psql(`insert into public.etablissements (id, nom) values ${Object.values(H).map((h) => `(${L(h)}, ${L(`Maison ${h}`)})`).join(', ')};`);
  patron = await compteEssai('patron', 'patron');
  responsable = await compteEssai('responsable', 'resp_cuisine');
});

after(async () => {
  for (const client of clients) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const maisons = Object.values(H).map(L).join(',');
  psql(`delete from public.shifts where etablissement_id in (${maisons});
delete from public.profiles where id in (${[...equipe, ...comptes].map(L).join(',') || `''`});
delete from public.etablissements where id in (${maisons});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
});

// ---------------------------------------------------------------------------
// Section 5 : reproduction, avant tout correctif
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
  t.diagnostic(`erreur : ${erreur ? `${erreur.code || ''} ${erreur.details || ''} compensation=${erreur.compensation ?? 'aucune'}` : 'aucune'}`);
  t.diagnostic(`semaine cible avant : ${empreinteAvant}, après : ${empreinteSemaine(maison, CIBLE)}`);
  assert.ok(erreur, 'la copie de l\'horaire d\'une personne partie est refusée');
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
  const attendues = plan.aCreer.map((s) => `${s.userId}|${s.date}|${s.debut}:00|${s.fin}:00`).sort().join(',');

  const db = pont(clientJeton(patron.session, fetchCoupe()));
  let erreur = null;
  try {
    await ecrireDuplication(db, { operation: operation(maison), plan, remplaces });
  } catch (e) {
    erreur = e;
  }
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${erreur ? `${erreur.message} compensation=${erreur.compensation ?? 'aucune'}` : 'aucune'}`);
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
  const attendues = plan.aCreer.map((s) => `${s.userId}|${s.date}|${s.debut}:00|${s.fin}:00`).sort().join(',');
  const op = operation(maison);

  const db = pont(clientJeton(patron.session, fetchReponsePerdue()));
  let erreur = null;
  try {
    await ecrireDuplication(db, { operation: op, plan, remplaces });
  } catch (e) {
    erreur = e;
  }
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${erreur ? `${erreur.message} compensation=${erreur.compensation ?? 'aucune'}` : 'aucune'}`);
  const apres = lignesSemaine(maison, CIBLE);
  t.diagnostic(`semaine cible après la réponse perdue : ${empreinteSemaine(maison, CIBLE)}`);
  assert.ok(apres === avant || casesSemaine(maison, CIBLE) === attendues,
    `après la réponse perdue, la semaine cible est soit intacte, soit entièrement copiée ; trouvé :\n${apres || '(vide)'}`);

  // L'écran n'a rien changé (l'écriture a échoué) : la personne valide de
  // nouveau le même geste, avec la même opération.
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
    await annulerDuplicationEcrite(db, { operation: op, crees, remplaces, existants: await lireMaison(patron.client, maison) });
  } catch (e) {
    erreur = e;
  }
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${erreur ? `${erreur.code || ''} ${erreur.details || ''} étape=${erreur.etape ?? '?'}` : 'aucune'}`);
  t.diagnostic(`semaine cible après l'annulation : ${empreinteSemaine(maison, CIBLE)}`);
  assert.ok(erreur, 'remettre l\'horaire d\'une personne désactivée est refusé : l\'annulation entière est refusée');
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
  t.diagnostic(`appels : ${JSON.stringify(db.journal)} ; erreur : ${erreur ? `${erreur.code || ''} ${erreur.details || ''}` : 'aucune'} ; X après : ${xApres}`);
  assert.ok(erreur, 'la duplication est refusée : X a changé depuis l\'aperçu');
  assert.equal(xApres, '16:00:00|corrigé par la responsable', 'la correction de la responsable est gardée');
});
