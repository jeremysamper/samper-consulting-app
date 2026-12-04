// Mesure de charge du moteur de planning (lot P0-B-22, section 18), sur la
// base locale seulement : une maison d'essai, un compte patron d'essai et
// 150 personnes d'essai sans compte, retirés à la fin. Pour 8, 20, 40, 80 et
// 150 personnes : cinq horaires par personne en semaine source, cinq en
// semaine cible, copie « Toute la semaine » vers la suivante en Remplacer
// (5N copies et 5N effacements en une écriture), puis annulation.
//
//   à froid    : une session psql neuve par appel (rôle authenticated et jeton
//                simulé, base locale), temps compté par le serveur (\timing) ;
//   à chaud    : le chemin de l'écran (ecrireDuplication, supabase-js avec un
//                vrai jeton) après un tour de chauffe, temps compté par le
//                client, réseau local compris ;
//   référence  : l'ancien chemin de l'écran (effacer puis créer, deux
//                requêtes REST), à chaud.
//
// Chaque tour vérifie l'issue (5N copies posées, puis la semaine cible
// remise à l'identique). Aucun seuil fixé d'avance : le script rapporte.
//
//   node devenv/scripts/mesurer-planning.mjs [--repetitions 3] [--sortie fichier.json]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clientAnonyme, clientService, configLocale, psql, sqlTexte as L } from '../tests/outils.mjs';
import { CONTENEUR_DB } from './garde-local.mjs';
import { MOT_DE_PASSE_LOCAL } from './generer-donnees.mjs';
import { planSemaines } from '../../src/modules/planning/planningDuplication.js';
import { annulerDuplicationEcrite, ecrireDuplication, propositionDe } from '../../src/modules/planning/ecrituresDuplication.js';
import { horaireDepuisLigne, ligneDepuisHoraire } from '../../src/modules/planning/horairesLignes.js';
import { toutesLesPages } from '../../src/utils/lirePages.js';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const TAILLES = [8, 20, 40, 80, 150];
const HORAIRES_PAR_PERSONNE = 5;
const args = process.argv.slice(2);
const option = (nom, defaut) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : defaut; };
const REPETITIONS = Math.max(3, Number(option('--repetitions', 3)) || 3);
const SORTIE = option('--sortie', null);

execFileSync(process.execPath, [path.join(ICI, 'verrou.mjs'), 'verifier'], { stdio: 'inherit' });

const MARQUE = `essai-charge-${Date.now().toString(36)}`;
const MAISON = `${MARQUE}-maison`;
const jour = (debut, i) => {
  const d = new Date(`${debut}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + i);
  return d.toISOString().slice(0, 10);
};
const JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
const CIBLE = psql(`select date_trunc('week', (now() at time zone 'Europe/Zurich')::date + 14)::date::text;`);
const SOURCE = jour(CIBLE, -7);
const PARAMS = { debutSource: SOURCE, offsets: [7], personneId: null, remplacer: true };

const service = clientService();
let compte = null;
let client = null;
const personnes = [];

function pont(c) {
  return {
    async planningAppliquer({ operationId, etablissementId, type, params, proposition }) {
      const { data, error } = await c.rpc('planning_appliquer', { p_operation_id: operationId, p_etablissement_id: etablissementId, p_type: type, p_params: params, p_proposition: proposition });
      if (error) throw error;
      return data;
    },
    async planningAnnuler({ operationId }) {
      const { data, error } = await c.rpc('planning_annuler', { p_operation_id: operationId });
      if (error) throw error;
      return data;
    },
    mapShiftFromDB: horaireDepuisLigne,
  };
}

async function lireMaison() {
  // Par pages, comme le pont de l'écran (listShifts) : PostgREST rend 1000 lignes au plus par requête.
  const { data, error } = await toutesLesPages((de, a) => client.from('shifts').select('*').eq('etablissement_id', MAISON).order('date').order('debut').order('id').range(de, a));
  if (error) throw error;
  return data.map(horaireDepuisLigne);
}

const empreinteCible = () => psql(`select count(*) || ':' || coalesce(md5(string_agg(id || '|' || user_id || '|' || date || '|' || debut || '|' || fin, ',' order by id)), '')
  from public.shifts where etablissement_id = ${L(MAISON)} and date between ${L(CIBLE)}::date and ${L(CIBLE)}::date + 6;`);
const casesCible = () => Number(psql(`select count(*) from public.shifts where etablissement_id = ${L(MAISON)} and date between ${L(CIBLE)}::date and ${L(CIBLE)}::date + 6;`));

// Les deux semaines de N personnes : source 9 h à 14 h, cible 15 h à 20 h,
// du lundi au vendredi.
function poserSemaines(n) {
  psql(`delete from public.planning_operations where etablissement_id = ${L(MAISON)};
delete from public.shifts where etablissement_id = ${L(MAISON)};`);
  const lignes = [];
  personnes.slice(0, n).forEach((p, k) => {
    for (let d = 0; d < HORAIRES_PAR_PERSONNE; d += 1) {
      lignes.push(`(${L(`${MARQUE}-s-${k}-${d}`)}, ${L(MAISON)}, ${L(p)}, ${L(jour(SOURCE, d))}, '09:00', '14:00', 'cuisinier')`);
      lignes.push(`(${L(`${MARQUE}-c-${k}-${d}`)}, ${L(MAISON)}, ${L(p)}, ${L(jour(CIBLE, d))}, '15:00', '20:00', 'cuisinier')`);
    }
  });
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, poste) values\n${lignes.join(',\n')};`);
}

// Le plan de l'écran, lu avec le jeton du patron d'essai.
async function preparer(n) {
  const existants = await lireMaison();
  const plan = planSemaines({ debutSource: SOURCE, offsets: [7], existants, personneId: null, remplacer: true, estAbsent: null, etablissementId: MAISON, aPartirDu: JOUR });
  const attendu = n * HORAIRES_PAR_PERSONNE;
  if (plan.aCreer.length !== attendu || plan.aSupprimer.length !== attendu) {
    throw new Error(`plan inattendu pour ${n} personnes : ${plan.aCreer.length} copies, ${plan.aSupprimer.length} effacements`);
  }
  const remplaces = existants.filter((s) => plan.aSupprimer.includes(s.id));
  const operation = { id: randomUUID(), etablissementId: MAISON, type: 'semaines', params: PARAMS };
  return { plan, remplaces, operation };
}

// Une session psql neuve, en rôle authenticated avec le jeton du patron
// d'essai (base locale) ; rend le temps compté par le serveur pour la
// dernière requête.
function psqlFroid(requete) {
  const script = `\\set ON_ERROR_STOP 1
set role authenticated;
select set_config('request.jwt.claims', ${L(JSON.stringify({ sub: compte.id, role: 'authenticated' }))}, false);
\\timing on
${requete}
`;
  const sortie = execFileSync('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-qtA'], { input: script, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  const temps = [...sortie.matchAll(/Time: ([\d.,]+) ms/g)].map((m) => Number(m[1].replace(',', '.')));
  if (!temps.length) throw new Error(`temps absent de la sortie psql : ${sortie.slice(0, 300)}`);
  return temps[temps.length - 1];
}

const chrono = async (f) => {
  const t0 = performance.now();
  await f();
  return performance.now() - t0;
};

function verifierCopies(n, etape) {
  const nb = casesCible();
  // Remplacer : les 5N horaires de la cible sont remplacés par 5N copies.
  if (nb !== n * HORAIRES_PAR_PERSONNE) throw new Error(`${etape} : ${nb} horaires dans la cible au lieu de ${n * HORAIRES_PAR_PERSONNE}`);
  const copies = Number(psql(`select count(*) from public.shifts where etablissement_id = ${L(MAISON)} and date between ${L(CIBLE)}::date and ${L(CIBLE)}::date + 6 and debut = '09:00';`));
  if (copies !== n * HORAIRES_PAR_PERSONNE) throw new Error(`${etape} : ${copies} copies au lieu de ${n * HORAIRES_PAR_PERSONNE}`);
}
function verifierRemise(avant, etape) {
  const apres = empreinteCible();
  if (apres !== avant) throw new Error(`${etape} : la semaine cible n'est pas remise à l'identique (${avant} puis ${apres})`);
}

async function tourChaud(n, avant) {
  const { plan, remplaces, operation } = await preparer(n);
  const appliquer = await chrono(() => ecrireDuplication(pont(client), { operation, plan, remplaces }));
  verifierCopies(n, 'à chaud');
  const annuler = await chrono(() => annulerDuplicationEcrite(pont(client), { operation }));
  verifierRemise(avant, 'annulation à chaud');
  return { appliquer, annuler, octets: Buffer.byteLength(JSON.stringify(propositionDe(plan, remplaces))) };
}

async function tourFroid(n, avant) {
  const { plan, remplaces, operation } = await preparer(n);
  const proposition = JSON.stringify(propositionDe(plan, remplaces));
  const appliquer = psqlFroid(`select (public.planning_appliquer(${L(operation.id)}::uuid, ${L(MAISON)}, 'semaines', ${L(JSON.stringify(PARAMS))}::jsonb, ${L(proposition)}::jsonb)) is not null;`);
  verifierCopies(n, 'à froid');
  const annuler = psqlFroid(`select (public.planning_annuler(${L(operation.id)}::uuid)) is not null;`);
  verifierRemise(avant, 'annulation à froid');
  return { appliquer, annuler };
}

// Ancien chemin (avant P0-B-22) : effacer les horaires remplacés puis créer
// les copies, deux requêtes ; la cible est remise par psql après la mesure.
async function tourAncien(n, avant) {
  const { plan } = await preparer(n);
  let erreur = null;
  const effacer = await chrono(async () => {
    const { error } = await client.from('shifts').delete().in('id', plan.aSupprimer);
    if (error) erreur = `effacer : ${error.message || error.code}`;
  });
  let creer = null;
  if (!erreur) {
    creer = await chrono(async () => {
      const charge = plan.aCreer.map((s, i) => ligneDepuisHoraire(s, `${MARQUE}-a-${Date.now()}-${i}`));
      const { error } = await client.from('shifts').insert(charge).select();
      if (error) erreur = `créer : ${error.message || error.code}`;
    });
  }
  poserSemaines(n);
  verifierRemise(avant, 'remise après l\'ancien chemin');
  return { effacer, creer, total: creer === null ? null : effacer + creer, erreur };
}

const mediane = (v) => {
  const t = v.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  if (!t.length) return null;
  const m = Math.floor(t.length / 2);
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
};
const arrondi = (x) => (x === null ? null : Math.round(x * 10) / 10);
const resume = (v) => ({ mediane: arrondi(mediane(v)), min: arrondi(Math.min(...v)), max: arrondi(Math.max(...v)), valeurs: v.map(arrondi) });

async function preparerMaison() {
  psql(`insert into public.etablissements (id, nom) values (${L(MAISON)}, ${L(`Maison ${MARQUE}`)});`);
  const email = `${MARQUE}-patron@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai : ${error.message}`);
  compte = { id: data.user.id, email };
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(compte.id)}, ${L(email)}, 'Essai', 'patron charge', 'patron', array[${L(MAISON)}]::text[], true);`);
  const anonyme = clientAnonyme();
  const r = await anonyme.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai : ${r.error.message}`);
  const { url, cle } = configLocale();
  client = createClient(url, cle, {
    global: { headers: { Authorization: `Bearer ${r.data.session.access_token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const valeurs = [];
  for (let k = 0; k < Math.max(...TAILLES); k += 1) {
    const id = randomUUID();
    personnes.push(id);
    valeurs.push(`(${L(id)}, ${L(`${MARQUE}-p${k}@essai.test`)}, 'Essai', ${L(`p${k}`)}, 'cuisinier', array[${L(MAISON)}]::text[], true)`);
  }
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values\n${valeurs.join(',\n')};`);
}

function menage() {
  const ids = [...personnes, ...(compte ? [compte.id] : [])].map(L).join(',') || `''`;
  psql(`delete from public.planning_operations where etablissement_id = ${L(MAISON)};
delete from public.shifts where etablissement_id = ${L(MAISON)};
delete from public.profiles where id in (${ids});
delete from public.etablissements where id = ${L(MAISON)};`);
}

const resultats = { lot: 'P0-B-22', date: new Date().toISOString(), repetitions: REPETITIONS, horairesParPersonne: HORAIRES_PAR_PERSONNE, source: SOURCE, cible: CIBLE, tailles: [] };
try {
  await preparerMaison();
  for (const n of TAILLES) {
    poserSemaines(n);
    const avant = empreinteCible();
    await tourChaud(n, avant); // chauffe, non comptée
    const froids = [];
    for (let r = 0; r < REPETITIONS; r += 1) froids.push(await tourFroid(n, avant));
    const chauds = [];
    for (let r = 0; r < REPETITIONS; r += 1) chauds.push(await tourChaud(n, avant));
    const anciens = [];
    for (let r = 0; r < REPETITIONS; r += 1) anciens.push(await tourAncien(n, avant));
    const ligne = {
      personnes: n,
      copies: n * HORAIRES_PAR_PERSONNE,
      effacements: n * HORAIRES_PAR_PERSONNE,
      octetsProposition: chauds[0].octets,
      froidAppliquerServeurMs: resume(froids.map((f) => f.appliquer)),
      froidAnnulerServeurMs: resume(froids.map((f) => f.annuler)),
      chaudAppliquerClientMs: resume(chauds.map((c) => c.appliquer)),
      chaudAnnulerClientMs: resume(chauds.map((c) => c.annuler)),
      ancienCheminClientMs: anciens.some((a) => a.erreur) ? { erreur: anciens.find((a) => a.erreur).erreur } : resume(anciens.map((a) => a.total)),
    };
    resultats.tailles.push(ligne);
    console.log(JSON.stringify(ligne));
  }
} finally {
  menage();
  if (compte) await service.auth.admin.deleteUser(compte.id);
}

const cellule = (r) => (r?.erreur ? `refus : ${r.erreur}` : `${r.mediane} (${r.min} à ${r.max})`);
console.log('\n| Personnes | Copies et effacements | Proposition (octets) | Appliquer à froid, serveur (ms) | Annuler à froid, serveur (ms) | Appliquer à chaud, client (ms) | Annuler à chaud, client (ms) | Ancien chemin à chaud, client (ms) |');
console.log('|---|---|---|---|---|---|---|---|');
for (const l of resultats.tailles) {
  console.log(`| ${l.personnes} | ${l.copies} + ${l.effacements} | ${l.octetsProposition} | ${cellule(l.froidAppliquerServeurMs)} | ${cellule(l.froidAnnulerServeurMs)} | ${cellule(l.chaudAppliquerClientMs)} | ${cellule(l.chaudAnnulerClientMs)} | ${cellule(l.ancienCheminClientMs)} |`);
}
if (SORTIE) fs.writeFileSync(SORTIE, `${JSON.stringify(resultats, null, 2)}\n`);
process.exit(0);
