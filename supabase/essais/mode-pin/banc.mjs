// Banc HTTP du mode PIN : la vraie base locale (GoTrue, PostgREST, pg_cron)
// et la fonction connexion-pin servie sous Node (servir-fonction.mjs).
//
// Jamais contre la production : le banc refuse une adresse qui n'est pas
// locale, une base qui n'est pas celle du banc à deux maisons (environnement
// des branches hi-*, devenv.identite), une maison de production et un mode
// PIN déjà posé. Il vérifie aussi le verrou de la base locale.
//
//   BANC_DEVENV=<dossier qui porte devenv/> node supabase/essais/mode-pin/banc.mjs
//   (ou BANC_API_URL, BANC_ANON_KEY, BANC_SERVICE_KEY et BANC_JWT_SECRET)
//
// Prouve sur HTTP les points 1 à 4 et 7 à 11 du § 7 de l'architecture du
// mode PIN ; les points 5 et 6 (purge du navigateur, files hors ligne)
// relèvent du front. Le TOTP est éteint sur le banc local : l'aal2 du
// consultant, et d'une session PIN qui tenterait d'y passer, vient d'un jeton
// signé avec le secret local, copie exacte d'une vraie session à laquelle
// s'ajoutent aal2 et la méthode totp, comme GoTrue les poserait (PostgREST le
// lit pareil). Un patron fait ses gestes sensibles dans sa session de mot de
// passe, en aal1 (décision du 11.12.2026).
//
// Applique la migration, puis le retour arrière en fin de course, même après
// un échec (BANC_GARDER=1 laisse la base en l'état pour l'inspecter). Le
// point 7 attend cinq minutes que la limite de GoTrue se vide quand GoTrue
// local en applique une (GOTRUE_RATE_LIMIT_HEADER posé) ; sans cet en-tête,
// GoTrue ne limite rien par adresse et le point ne fait que mesurer.

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { adresseLocale, servirFonction } from './servir-fonction.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '../../..');
const MIGRATION = path.join(RACINE, 'supabase/migrations/20261210b_mode_pin.sql');
const INVERSE = path.join(RACINE, 'supabase/migrations/20261210b_mode_pin.rollback.sql');
const CONTENEUR = process.env.BANC_CONTENEUR || 'supabase_db_samper-hi-local';
const MAILPIT = process.env.BANC_MAILPIT_URL || 'http://127.0.0.1:54324';
const MOT_DE_PASSE = 'local-test-2026';
const MAISONS_PRODUCTION = ['Woodland Village', "Le Rucher d'Evolène", 'Hôtel Panorama'];
const ORIGINE = 'https://jouanet.com';
const TACHE_ESSAI = 'mode-pin-purge-banc';
const INCONNU = 'ZZZZ-ZZZZ';

const COMPTES = {
  patronA: 'patron@alpha.test',
  consultant: 'consultant@samper.test',
  cuisA: 'cuisinier@alpha.test',
  cuisA2: 'cuisiniere.b@alpha.test',
  respA: 'resp.cuisine@alpha.test',
  serveurA: 'serveur@alpha.test',
  hoteA: 'hote@alpha.test',
  cuisB: 'cuisinier@beta.test',
};
const PIN = { cuisA: '3817', cuisA2: '7316', serveurA: '5063', serveurA2: '8591', respA: '4720', hoteA: '2741', cuisB: '4096', patronA: '6158' };
const FAUX = '9402';

// ── Contrôles et mesures ──
const passes = [];
const mesures = [];
function ok(condition, libelle, detail) {
  if (!condition) {
    const e = new Error(`ÉCHEC : ${libelle}${detail === undefined ? '' : ` : ${JSON.stringify(detail)}`}`);
    e.banc = true;
    throw e;
  }
  passes.push(libelle);
  console.log(`ok ${String(passes.length).padStart(3)} | ${libelle}`);
}
function mesure(libelle, valeur) {
  mesures.push({ libelle, valeur });
  console.log(`  mesure | ${libelle} : ${JSON.stringify(valeur)}`);
}
const section = (titre) => console.log(`\n== ${titre}`);
const pres = (a, b, ecart) => Math.abs(new Date(a).getTime() - b) < ecart;

// ── Base locale par docker exec (lecture, préparation, retour arrière) ──
const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
// GoTrue n'applique ses limites par adresse que si un en-tête les porte
// (GOTRUE_RATE_LIMIT_HEADER) : sans lui, aucune limite de vérification.
function enTeteLimite() {
  const auth = process.env.BANC_CONTENEUR_AUTH || CONTENEUR.replace('supabase_db_', 'supabase_auth_');
  try {
    return execFileSync('docker', ['exec', auth, 'printenv', 'GOTRUE_RATE_LIMIT_HEADER'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() || null;
  } catch (e) {
    if (e.status === 1 && !String(e.stderr ?? '').trim()) return null;
    throw e;
  }
}

function sql(requete) {
  return execFileSync('docker', ['exec', '-i', CONTENEUR, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-f', '-'],
    { input: requete, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}
const sqlJson = (requete) => { const s = sql(requete); return s ? JSON.parse(s) : null; };

function cles() {
  if (process.env.BANC_API_URL) {
    return { api: process.env.BANC_API_URL, anon: process.env.BANC_ANON_KEY, service: process.env.BANC_SERVICE_KEY, secret: process.env.BANC_JWT_SECRET };
  }
  const dossier = process.env.BANC_DEVENV;
  if (!dossier) throw new Error('BANC_DEVENV (dossier qui porte devenv/) ou BANC_API_URL et les clés sont requis.');
  const win = process.platform === 'win32';
  const sortie = execFileSync(win ? 'npx.cmd' : 'npx', ['-y', 'supabase@3.5.0', 'status', '-o', 'json', '--workdir', 'devenv'],
    { cwd: dossier, encoding: 'utf8', shell: win, stdio: ['ignore', 'pipe', 'ignore'] });
  const j = JSON.parse(sortie);
  return { api: j.API_URL, anon: j.ANON_KEY, service: j.SERVICE_ROLE_KEY, secret: j.JWT_SECRET };
}

function gardes(c) {
  if (!adresseLocale(c.api)) throw new Error(`adresse non locale : ${c.api}`);
  if (!c.anon || !c.service || !c.secret) throw new Error('clés locales incomplètes');
  const projet = sql(`select valeur from devenv.identite where cle = 'projet'`);
  if (projet !== 'samper-hi-local') throw new Error(`base inattendue : ${projet}`);
  if (sql(`select count(*) from public.etablissements where nom in (${MAISONS_PRODUCTION.map(lit).join(', ')})`) !== '0') {
    throw new Error('maison de production présente : banc refusé');
  }
  if (sql(`select string_agg(id, ',' order by id) from public.etablissements where id in ('etab-alpha', 'etab-beta')`) !== 'etab-alpha,etab-beta') {
    throw new Error('maisons du banc absentes');
  }
  if (sql(`select to_regclass('public.postes_partages') is null`) !== 't') {
    throw new Error("mode PIN déjà posé : jouer d'abord le retour arrière");
  }
  if (process.env.BANC_DEVENV) {
    execFileSync('node', ['devenv/scripts/verrou.mjs', 'verifier'], { cwd: process.env.BANC_DEVENV, stdio: 'inherit' });
  }
}

const c = cles();
let FN = null;
let fermer = null;
let migrationPosee = false;
let t0 = null;
let liens = 0;
const verifications = [];

const charge = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
async function corps(r) {
  const t = await r.text();
  try { return t ? JSON.parse(t) : null; } catch { return t; }
}

// ── La tablette : la fonction connexion-pin ──
async function appeler(contenu, { jeton, origine = ORIGINE, brut, methode = 'POST' } = {}) {
  const r = await fetch(FN, {
    method: methode,
    headers: {
      'Content-Type': 'application/json',
      ...(origine ? { Origin: origine } : {}),
      ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}),
    },
    body: methode === 'GET' ? undefined : (brut ?? JSON.stringify(contenu)),
  });
  return { statut: r.status, json: await corps(r), entetes: r.headers };
}
const personnes = async (jeton) => (await appeler({ action: 'personnes', jeton_poste: jeton })).json;
async function entrer(jeton, userId, pin) {
  const r = (await appeler({ action: 'entrer', jeton_poste: jeton, user_id: userId, pin })).json;
  if (r?.ok) liens += 1;
  return r;
}
async function inscrire(jeton, code, pin) {
  const r = (await appeler({ action: 'inscrire', jeton_poste: jeton, code, pin })).json;
  if (r?.ok) liens += 1;
  return r;
}
const confirmer = async (jeton, acces) => (await appeler({ action: 'confirmer', jeton_poste: jeton }, { jeton: acces })).json;
const changerPin = async (acces, pin) => (await appeler({ action: 'changer_pin', nouveau_pin: pin }, { jeton: acces })).json;

// ── GoTrue et PostgREST, comme le front ──
async function ouvrir(tokenHash, type = 'magiclink') {
  const client = createClient(c.api, c.anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const t = Date.now();
  const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
  verifications.push({ t, statut: error ? (error.status ?? 0) : 200 });
  if (error) return { erreur: { statut: error.status, code: error.code ?? null, message: error.message } };
  return { session: data.session, id: charge(data.session.access_token).session_id };
}
async function entree(jeton, userId, pin, { confirme = true } = {}) {
  const e = await entrer(jeton, userId, pin);
  if (!e?.ok) return { refus: e };
  const o = await ouvrir(e.token_hash);
  if (o.erreur) return { refusOtp: o.erreur, token_hash: e.token_hash };
  if (!confirme) return { ...o, token_hash: e.token_hash };
  return { ...o, confirmation: await confirmer(jeton, o.session.access_token), token_hash: e.token_hash };
}
async function motDePasse(email) {
  const r = await fetch(`${c.api}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: c.anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: MOT_DE_PASSE }),
  });
  const j = await corps(r);
  if (!r.ok) throw new Error(`connexion de ${email} : ${r.status} ${JSON.stringify(j)}`);
  return j;
}
async function rafraichir(refreshToken) {
  const r = await fetch(`${c.api}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST', headers: { apikey: c.anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  const j = await corps(r);
  return { statut: r.status, code: j?.error_code ?? j?.code ?? null, message: j?.msg ?? j?.message ?? null, session: r.ok ? j : null };
}
async function utilisateur(acces) {
  const r = await fetch(`${c.api}/auth/v1/user`, { headers: { apikey: c.anon, Authorization: `Bearer ${acces}` } });
  const j = await corps(r);
  return { statut: r.status, code: j?.error_code ?? j?.code ?? null };
}
// Envoie le mot de passe actuel : rien ne change, et GoTrue ne répond « même
// mot de passe » qu'une fois ses gardes de session passées.
async function changerMotDePasse(acces) {
  const r = await fetch(`${c.api}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: c.anon, Authorization: `Bearer ${acces}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: MOT_DE_PASSE }),
  });
  const j = await corps(r);
  return { statut: r.status, code: j?.error_code ?? j?.code ?? null };
}
async function lireProfil(acces, uid) {
  const r = await fetch(`${c.api}/rest/v1/profiles?select=id&id=eq.${encodeURIComponent(uid)}`, {
    headers: { apikey: c.anon, Authorization: `Bearer ${acces}` },
  });
  const j = await corps(r);
  return { statut: r.status, lignes: Array.isArray(j) ? j.length : null };
}
async function sortir(acces) {
  const r = await fetch(`${c.api}/auth/v1/logout?scope=local`, {
    method: 'POST', headers: { apikey: c.anon, Authorization: `Bearer ${acces}` },
  });
  return r.status;
}
async function rpc(jeton, nom, args = {}) {
  const r = await fetch(`${c.api}/rest/v1/rpc/${nom}`, {
    method: 'POST', headers: { apikey: c.anon, Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  return { statut: r.status, ok: r.ok, json: await corps(r) };
}
const refus = (r, code, message) => !r.ok && r.json?.code === code && r.json?.message === message;
// Les quatre gestes sensibles de la direction, dans l'ordre : verrouiller,
// renouveler, révoquer, inviter.
async function gestesSensibles(jeton, posteId, cibleId) {
  return [
    await rpc(jeton, 'poste_verrouiller', { p_etablissement_id: 'etab-alpha', p_nom: 'x' }),
    await rpc(jeton, 'poste_renouveler', { p_poste_id: posteId }),
    await rpc(jeton, 'poste_revoquer', { p_poste_id: posteId }),
    await rpc(jeton, 'pin_inviter', { p_user_id: cibleId, p_etablissement_id: 'etab-alpha' }),
  ];
}
async function courriels() {
  const r = await fetch(`${MAILPIT}/api/v1/messages?limit=1`);
  return (await r.json()).total;
}
const vivante = (sessionId) => sql(`select count(*) from auth.sessions where id = ${lit(sessionId)}`) === '1';

// Jeton aal2 : la vraie session, plus aal2 et la méthode totp.
function aal2(acces) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const p = charge(acces);
  const tete = b64({ alg: 'HS256', typ: 'JWT' });
  const contenu = b64({ ...p, aal: 'aal2', amr: [...(p.amr ?? []), { method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] });
  return `${tete}.${contenu}.${crypto.createHmac('sha256', c.secret).update(`${tete}.${contenu}`).digest('base64url')}`;
}

async function main() {
  gardes(c);
  t0 = sql('select now()::text');
  const mail0 = await courriels();
  const ids = sqlJson(`select json_object_agg(email, id) from auth.users where email in (${Object.values(COMPTES).map(lit).join(', ')})`);
  const id = Object.fromEntries(Object.entries(COMPTES).map(([k, email]) => [k, ids?.[email]]));
  ok(Object.values(id).every(Boolean), 'personas du banc présentes', id);

  migrationPosee = true;
  sql(fs.readFileSync(MIGRATION, 'utf8'));
  sql(`notify pgrst, 'reload schema'`);
  let pret = false;
  for (let i = 0; i < 60 && !pret; i += 1) {
    pret = (await rpc(c.service, 'mode_pin_personnes', { p_jeton_empreinte: '0'.repeat(64) })).ok;
    if (!pret) await attendre(250);
  }
  ok(pret, 'migration appliquée, fonctions vues par PostgREST');

  Object.assign(process.env, {
    SUPABASE_URL: c.api, SUPABASE_SERVICE_ROLE_KEY: c.service, PIN_ACTIF: '1',
    PIN_POIVRE: crypto.randomBytes(32).toString('hex'),
  });
  const servie = await servirFonction();
  FN = servie.url;
  fermer = servie.fermer;
  const JETON_INCONNU = '0'.repeat(64);

  section('Fonction : CORS, formats, interrupteur');
  {
    const pre = await fetch(FN, { method: 'OPTIONS', headers: { Origin: ORIGINE, 'Access-Control-Request-Method': 'POST' } });
    ok(pre.status === 204 && pre.headers.get('access-control-allow-origin') === ORIGINE
       && /POST/.test(pre.headers.get('access-control-allow-methods') ?? ''), 'CORS : jouanet.com admise au préalable', pre.status);
    const ancienne = await appeler({ action: 'personnes', jeton_poste: JETON_INCONNU }, { origine: 'https://samperconsulting-app.com' });
    ok(ancienne.entetes.get('access-control-allow-origin') === 'https://samperconsulting-app.com', "CORS : l'ancienne adresse admise");
    ok(ancienne.statut === 200 && ancienne.json?.ok === false && ancienne.json?.erreur === 'POSTE_INCONNU', 'jeton inconnu : POSTE_INCONNU, statut 200', ancienne.json);
    const autre = await appeler({ action: 'personnes', jeton_poste: JETON_INCONNU }, { origine: 'https://exemple.test' });
    ok(autre.entetes.get('access-control-allow-origin') === null, 'CORS : une autre origine ne reçoit aucune autorisation');
    const get = await appeler(null, { methode: 'GET' });
    ok(get.statut === 405 && get.json?.erreur === 'REQUETE_INVALIDE', 'GET : 405', get.statut);
    const mauvais = [
      ['{', 'JSON cassé'],
      ['[]', 'tableau au lieu d\'un objet'],
      [JSON.stringify({ action: 'voler' }), 'action inconnue'],
      [JSON.stringify({ action: 'personnes', jeton_poste: 'abc' }), 'jeton de poste mal formé'],
      [JSON.stringify({ action: 'entrer', jeton_poste: JETON_INCONNU, user_id: "x' or 1=1", pin: '3817' }), 'identifiant mal formé'],
      [JSON.stringify({ action: 'entrer', jeton_poste: JETON_INCONNU, user_id: 'a', pin: '38170' }), 'PIN de cinq chiffres'],
      [JSON.stringify({ action: 'personnes', jeton_poste: JETON_INCONNU, bourre: 'x'.repeat(5000) }), 'corps de plus de 4 Ko'],
    ];
    for (const [brut, libelle] of mauvais) {
      const r = await appeler(null, { brut });
      ok(r.statut === 400 && r.json?.erreur === 'REQUETE_INVALIDE', `${libelle} : 400 REQUETE_INVALIDE`, r.json);
    }
    process.env.PIN_ACTIF = '0';
    const eteint = await appeler({ action: 'personnes', jeton_poste: JETON_INCONNU });
    process.env.PIN_ACTIF = '1';
    const poivre = process.env.PIN_POIVRE;
    process.env.PIN_POIVRE = 'court';
    const sansPoivre = await appeler({ action: 'personnes', jeton_poste: JETON_INCONNU });
    process.env.PIN_POIVRE = poivre;
    ok(eteint.statut === 200 && eteint.json?.erreur === 'PIN_ETEINT' && sansPoivre.json?.erreur === 'PIN_ETEINT',
      'interrupteur éteint ou poivre trop court : PIN_ETEINT');
  }

  section('Point 1 : association, invitation, inscription, entrée, changement de personne');
  const sPatronA = await motDePasse(COMPTES.patronA);
  const sConsultant = await motDePasse(COMPTES.consultant);
  const sCuisA = await motDePasse(COMPTES.cuisA);
  const A1 = sPatronA.access_token;
  const A2 = aal2(A1);
  const C2 = aal2(sConsultant.access_token);
  const personnelle = charge(sCuisA.access_token).session_id;
  {
    const r1 = await rpc(sConsultant.access_token, 'poste_verrouiller', { p_etablissement_id: 'etab-alpha', p_nom: 'Tablette du passe' });
    ok(refus(r1, '42501', 'AAL2_REQUIS'), 'verrouiller : consultant sans second facteur refusé (AAL2_REQUIS)', r1.json);
    const r2 = await rpc(sCuisA.access_token, 'poste_verrouiller', { p_etablissement_id: 'etab-alpha', p_nom: 'x' });
    ok(refus(r2, '42501', 'DROIT_REFUSE'), 'verrouiller : cuisinier refusé (DROIT_REFUSE)', r2.json);
    const r3 = await rpc(A2, 'poste_verrouiller', { p_etablissement_id: 'etab-beta', p_nom: 'x' });
    ok(refus(r3, '42501', 'DROIT_REFUSE'), "verrouiller : patron d'une autre maison refusé", r3.json);
  }
  const v1 = await rpc(A1, 'poste_verrouiller', { p_etablissement_id: 'etab-alpha', p_nom: 'Tablette du passe' });
  ok(v1.ok && /^[0-9a-f]{64}$/.test(v1.json?.jeton ?? '') && pres(v1.json.expire_le, Date.now() + 30 * 864e5, 120e3),
    'verrouiller (patron par mot de passe, aal1) : jeton de 256 bits, 30 jours', v1.json);
  const P1 = { id: v1.json.poste_id, jeton: v1.json.jeton };
  ok(sql(`select count(*) from public.postes_partages where id = ${lit(P1.id)} and jeton_empreinte = encode(extensions.digest(${lit(P1.jeton)}, 'sha256'), 'hex')`) === '1',
    "la base ne garde que l'empreinte du jeton");
  {
    const p = await personnes(P1.jeton);
    ok(p?.ok && p.poste.id === P1.id && p.poste.nom === 'Tablette du passe' && p.poste.etablissement_id === 'etab-alpha'
       && pres(p.poste.expire_le, Date.now() + 30 * 864e5, 120e3) && p.personnes.length === 0,
    'personnes : poste décrit, personne encore sans PIN', p);
  }
  const invCuis = await rpc(A1, 'pin_inviter', { p_user_id: id.cuisA, p_etablissement_id: 'etab-alpha' });
  ok(invCuis.ok && /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/.test(invCuis.json?.code ?? '') && pres(invCuis.json.expire_le, Date.now(), 7 * 864e5),
    'pin_inviter (patron, aal1) : code de 8 caractères', invCuis.json);
  {
    const r = await rpc(sConsultant.access_token, 'pin_inviter', { p_user_id: id.cuisA, p_etablissement_id: 'etab-alpha' });
    ok(refus(r, '42501', 'AAL2_REQUIS'), 'pin_inviter : consultant sans second facteur refusé', r.json);
    const m = await rpc(A1, 'pin_personnes_maison', { p_etablissement_id: 'etab-alpha' });
    const ligne = Array.isArray(m.json) ? m.json.find((l) => l.user_id === id.cuisA) : null;
    ok(m.ok && ligne?.a_un_pin === false && Boolean(ligne?.invitation_expire_le) && ligne?.peut_inviter === true,
      'pin_personnes_maison (aal1) : invitation en cours, pas encore de PIN, code permis', m.json);
  }
  const code = invCuis.json.code;
  const codeTape = ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4).toLowerCase()} `;
  ok((await inscrire(P1.jeton, codeTape, '1234'))?.erreur === 'PIN_REFUSE', 'inscrire : PIN évident refusé (liste noire), code gardé');
  const insc = await inscrire(P1.jeton, codeTape, PIN.cuisA);
  ok(insc?.ok && /^[0-9a-f]{40,64}$/.test(insc.token_hash ?? ''), 'inscrire : code tapé en minuscules avec un tiret, token_hash rendu', insc);
  const s1 = await ouvrir(insc.token_hash, 'email');
  ok(s1.session && charge(s1.session.access_token).aal === 'aal1', 'verifyOtp (type email) côté client : session ouverte, aal1', s1.erreur);
  mesure("méthodes du jeton d'une session ouverte par lien", charge(s1.session.access_token).amr.map((m) => m.method));
  const amr1 = sql(`select string_agg(authentication_method, ',') from auth.mfa_amr_claims where session_id = ${lit(s1.id)}`);
  mesure('méthode lue dans auth.mfa_amr_claims', amr1);
  ok(amr1 === 'otp', 'auth.mfa_amr_claims : méthode otp, la seule');
  const c1 = await confirmer(P1.jeton, s1.session.access_token);
  const fin = sqlJson('select to_json(public.mode_pin_fin_de_journee(now()))');
  ok(c1?.ok && new Date(c1.expire_le).getTime() === new Date(fin).getTime(), 'confirmer : fin à 4 h, heure de Zurich', { c1, fin });
  const notAfter = sqlJson(`select to_json(not_after) from auth.sessions where id = ${lit(s1.id)}`);
  ok(new Date(notAfter).getTime() === new Date(fin).getTime(), 'confirmer : not_after posé sur la session', notAfter);
  const c1b = await confirmer(P1.jeton, s1.session.access_token);
  ok(c1b?.ok && c1b.expire_le === c1.expire_le, 'confirmer deux fois : même réponse');
  ok((await lireProfil(s1.session.access_token, id.cuisA)).lignes === 1, 'la session PIN lit la base');
  ok((await sortir(s1.session.access_token)) === 204 && !vivante(s1.id), 'changement de personne : signOut efface la session');
  {
    const r = await rafraichir(s1.session.refresh_token);
    ok(r.statut >= 400, 'après signOut : rafraîchissement refusé', r);
    const p = await personnes(P1.jeton);
    ok(p?.ok && p.personnes.length === 1 && p.personnes[0].id === id.cuisA && p.personnes[0].prenom === 'Sacha'
       && p.personnes[0].initiale === 'N' && Object.keys(p.personnes[0]).sort().join() === 'id,initiale,prenom',
    "personnes : id, prénom et initiale, jamais l'e-mail", p);
  }
  const s2 = await entree(P1.jeton, id.cuisA, PIN.cuisA);
  ok(s2.confirmation?.ok, 'entrer, verifyOtp, confirmer : session PIN', s2);
  await sortir(s2.session.access_token);
  const s3 = await entree(P1.jeton, id.cuisA, PIN.cuisA);
  ok(s3.confirmation?.ok, 'même personne, seconde entrée dans la minute : nouveau lien accepté', s3);
  await sortir(s3.session.access_token);

  section('Point 2 : compteurs, liste noire, codes échus et déjà utilisés');
  ok((await inscrire(P1.jeton, code, '4815'))?.erreur === 'CODE_INVALIDE', 'code déjà utilisé : CODE_INVALIDE');
  const inv2 = await rpc(A2, 'pin_inviter', { p_user_id: id.serveurA, p_etablissement_id: 'etab-alpha' });
  sql(`update public.pin_invitations set expire_le = now() - interval '1 second' where user_id = ${lit(id.serveurA)} and utilise_le is null`);
  ok((await inscrire(P1.jeton, inv2.json.code, PIN.serveurA))?.erreur === 'CODE_ECHU', 'code échu : CODE_ECHU');
  const inv3 = await rpc(A2, 'pin_inviter', { p_user_id: id.serveurA, p_etablissement_id: 'etab-alpha' });
  ok((await inscrire(P1.jeton, inv3.json.code, PIN.serveurA))?.ok, 'nouveau code : inscription du serveur');
  const invResp = await rpc(A2, 'pin_inviter', { p_user_id: id.respA, p_etablissement_id: 'etab-alpha' });
  ok((await inscrire(P1.jeton, invResp.json.code, PIN.respA))?.ok, 'inscription de la responsable de cuisine');
  {
    const reponses = await Promise.all(Array.from({ length: 25 }, () => entrer(P1.jeton, id.serveurA, FAUX)));
    const faux = reponses.filter((r) => r?.erreur === 'PIN_FAUX').map((r) => r.essais_restants).sort();
    const bloques = reponses.filter((r) => r?.erreur === 'PIN_BLOQUE');
    const etat = sqlJson(`select json_build_object('echecs', pi.echecs, 'lignes', (select count(*) from public.pin_echecs e where e.user_id = pi.user_id and e.motif = 'pin'))
                            from public.pins pi where pi.user_id = ${lit(id.serveurA)}`);
    ok(JSON.stringify(faux) === '[1,2,3,4]' && bloques.length === 21 && etat?.echecs === 5 && etat?.lignes === 5
       && pres(bloques[0].jusqu_a, Date.now() + 15 * 60e3, 60e3),
    '25 PIN faux en parallèle : exactement 5 comptés, puis 15 minutes de blocage', { faux, bloques: bloques.length, etat });
  }
  ok((await entrer(P1.jeton, id.serveurA, PIN.serveurA))?.erreur === 'PIN_BLOQUE', 'PIN juste pendant les 15 minutes : PIN_BLOQUE');
  sql(`update public.pins set bloque_jusqu_a = now() - interval '1 second' where user_id = ${lit(id.serveurA)}`);
  {
    const suite = [];
    for (let i = 0; i < 5; i += 1) suite.push(await entrer(P1.jeton, id.serveurA, FAUX));
    ok(JSON.stringify(suite.slice(0, 4).map((r) => r?.essais_restants)) === '[4,3,2,1]' && suite[4]?.erreur === 'PIN_BLOQUE' && suite[4]?.jusqu_a === null,
      "après l'attente, cinq faux de plus : bloqué jusqu'à un nouveau code", suite);
  }
  ok((await entrer(P1.jeton, id.serveurA, PIN.serveurA))?.erreur === 'PIN_BLOQUE', 'PIN juste après le 10e échec : toujours bloqué');
  const inv4 = await rpc(A2, 'pin_inviter', { p_user_id: id.serveurA, p_etablissement_id: 'etab-alpha' });
  ok(inv4.ok && sql(`select count(*) from public.pins where user_id = ${lit(id.serveurA)}`) === '0', 'nouveau code : le PIN bloqué est effacé');
  ok((await inscrire(P1.jeton, inv4.json.code, PIN.serveurA2))?.ok && (await entrer(P1.jeton, id.serveurA, PIN.serveurA2))?.ok,
    'nouveau PIN posé par le code : entrée rendue');
  {
    const deja = Number(sql(`select count(*) from public.pin_echecs where poste_id = ${lit(P1.id)} and le > now() - interval '1 hour'`));
    const avant = [];
    for (let i = deja; i < 20; i += 1) avant.push(await inscrire(P1.jeton, INCONNU, '4815'));
    ok(avant.every((r) => r?.erreur === 'CODE_INVALIDE'), `codes inconnus jusqu'au 20e échec du poste (${deja} déjà comptés) : CODE_INVALIDE`);
    const bloque = await inscrire(P1.jeton, INCONNU, '4815');
    const parPin = await entrer(P1.jeton, id.cuisA, PIN.cuisA);
    ok(bloque?.erreur === 'POSTE_BLOQUE' && parPin?.erreur === 'POSTE_BLOQUE' && pres(bloque.jusqu_a, Date.now() + 3600e3, 120e3),
      "20 échecs du poste dans l'heure : poste bloqué une heure, pour tous", { bloque, parPin });
    sql(`update public.pin_echecs set le = le - interval '61 minutes' where etablissement_id = 'etab-alpha'`);
  }
  const v3 = await rpc(A2, 'poste_verrouiller', { p_etablissement_id: 'etab-alpha', p_nom: 'Tablette 3' });
  const v4 = await rpc(A2, 'poste_verrouiller', { p_etablissement_id: 'etab-alpha', p_nom: 'Tablette 4' });
  {
    const reponses = [];
    for (const [jeton, n] of [[P1.jeton, 19], [v3.json.jeton, 19], [v4.json.jeton, 12]]) {
      for (let i = 0; i < n; i += 1) reponses.push(await inscrire(jeton, INCONNU, '4815'));
    }
    const maison = await inscrire(v4.json.jeton, INCONNU, '4815');
    ok(reponses.every((r) => r?.erreur === 'CODE_INVALIDE') && maison?.erreur === 'POSTE_BLOQUE' && (await personnes(v4.json.jeton))?.ok,
      "50 échecs de la maison dans l'heure (19, 19 et 12 sur trois postes) : poste bloqué, la liste reste lisible", maison);
    sql(`update public.pin_echecs set le = le - interval '61 minutes' where etablissement_id = 'etab-alpha'`);
  }

  section('Deux maisons');
  const vB = await rpc(C2, 'poste_verrouiller', { p_etablissement_id: 'etab-beta', p_nom: 'Tablette réception' });
  ok(vB.ok, 'consultant (aal2) : poste verrouillé sur Bêta', vB.json);
  const PB = { id: vB.json.poste_id, jeton: vB.json.jeton };
  const invHote = await rpc(A2, 'pin_inviter', { p_user_id: id.hoteA, p_etablissement_id: 'etab-alpha' });
  const invB = await rpc(C2, 'pin_inviter', { p_user_id: id.cuisB, p_etablissement_id: 'etab-beta' });
  ok(invHote.ok && invB.ok, "codes créés pour l'hôte d'Alpha et la cuisinière de Bêta");
  const codeHoteIntact = () => sql(`select count(*) from public.pin_invitations where user_id = ${lit(id.hoteA)} and utilise_le is null`) === '1';
  ok((await inscrire(PB.jeton, invHote.json.code, PIN.hoteA))?.erreur === 'CODE_INVALIDE' && codeHoteIntact(),
    "code d'Alpha sur la tablette de Bêta : CODE_INVALIDE, code intact");
  ok((await inscrire(PB.jeton, invB.json.code, PIN.cuisB))?.ok, 'inscription de la cuisinière de Bêta');
  {
    const pB = await personnes(PB.jeton);
    ok(pB?.ok && pB.personnes.length === 1 && pB.personnes[0].id === id.cuisB, 'personnes de Bêta : la seule personne de Bêta', pB);
    ok((await entrer(P1.jeton, id.cuisB, PIN.cuisB))?.erreur === 'PERSONNE_REFUSEE', "personne de Bêta sur la tablette d'Alpha : PERSONNE_REFUSEE");
  }

  section('Point 11 : comptes affichés');
  ok((await rpc(A1, 'poste_comptes_definir', { p_poste_id: P1.id, p_user_ids: [id.cuisA] })).ok, 'poste_comptes_definir (aal1) accepté');
  {
    const p = await personnes(P1.jeton);
    ok(p.personnes.length === 1 && p.personnes[0].id === id.cuisA, 'personnes : seulement le compte choisi', p);
  }
  ok((await entrer(P1.jeton, id.respA, PIN.respA))?.erreur === 'PERSONNE_REFUSEE', 'entrer pour un compte non choisi : PERSONNE_REFUSEE');
  ok((await inscrire(P1.jeton, invHote.json.code, PIN.hoteA))?.erreur === 'PERSONNE_REFUSEE' && codeHoteIntact(),
    'inscrire pour un compte non choisi : PERSONNE_REFUSEE, code intact');
  ok((await rpc(A1, 'poste_comptes_definir', { p_poste_id: P1.id, p_user_ids: null })).ok, '« Tout le monde » remis');
  {
    const ren = await rpc(A1, 'poste_renommer', { p_poste_id: P1.id, p_nom: '  Passe chaud  ' });
    const nom = (await personnes(P1.jeton))?.poste?.nom;
    const retour = await rpc(A1, 'poste_renommer', { p_poste_id: P1.id, p_nom: 'Tablette du passe' });
    ok(ren.ok && nom === 'Passe chaud' && retour.ok && (await personnes(P1.jeton))?.poste?.nom === 'Tablette du passe',
      'poste_renommer (aal1) : la tablette affiche le nouveau nom', { ren: ren.json, nom });
  }
  ok((await inscrire(P1.jeton, invHote.json.code, PIN.hoteA))?.ok, 'le même code sert ensuite');
  {
    const p = await personnes(P1.jeton);
    const vus = p.personnes.map((x) => x.id).sort().join();
    const attendus = [id.cuisA, id.respA, id.serveurA, id.hoteA].sort().join();
    ok(vus === attendus, '« Tout le monde » : toutes les personnes de la maison qui ont un PIN', p);
  }

  section('Point 10 : changer_pin');
  {
    const s7 = await entree(P1.jeton, id.cuisA, PIN.cuisA);
    ok(s7.confirmation?.ok && (await changerPin(s7.session.access_token, PIN.cuisA2))?.erreur === 'SESSION_PIN',
      'changer_pin depuis une session PIN confirmée : SESSION_PIN');
    // § 2 : « à vérifier ».
    mesure('mot de passe changé depuis une session PIN (même mot de passe envoyé, rien de changé)',
      await changerMotDePasse(s7.session.access_token));
    await sortir(s7.session.access_token);
    const s8 = await entree(P1.jeton, id.cuisA, PIN.cuisA, { confirme: false });
    ok(s8.session && (await changerPin(s8.session.access_token, PIN.cuisA2))?.erreur === 'SESSION_PIN',
      'changer_pin depuis une session de lien jamais confirmée : SESSION_PIN');
    await sortir(s8.session.access_token);
  }
  ok((await changerPin(sCuisA.access_token, '1111'))?.erreur === 'PIN_REFUSE', 'compte personnel, PIN évident : PIN_REFUSE');
  ok((await changerPin(sCuisA.access_token, PIN.cuisA2))?.ok === true, 'compte personnel ouvert par mot de passe : changer_pin accepté');
  ok((await entrer(P1.jeton, id.cuisA, PIN.cuisA))?.erreur === 'PIN_FAUX' && (await entrer(P1.jeton, id.cuisA, PIN.cuisA2))?.ok,
    'ancien PIN refusé, nouveau PIN accepté');
  {
    const sSansPin = await motDePasse(COMPTES.cuisA2);
    ok((await changerPin(sSansPin.access_token, PIN.cuisA2))?.erreur === 'PIN_REFUSE', 'personne sans PIN : PIN_REFUSE (le premier PIN passe par un code)');
    ok((await changerPin(sConsultant.access_token, PIN.cuisA2))?.erreur === 'PIN_REFUSE', 'consultant : PIN_REFUSE');
    ok((await appeler({ action: 'changer_pin', nouveau_pin: PIN.cuisA2 })).json?.erreur === 'SESSION_INCONNUE', 'sans session : SESSION_INCONNUE');
    ok((await appeler({ action: 'changer_pin', nouveau_pin: PIN.cuisA2 }, { jeton: 'a.b.c' })).json?.erreur === 'SESSION_INCONNUE',
      'jeton faux : SESSION_INCONNUE');
    ok((await appeler({ action: 'confirmer', jeton_poste: P1.jeton }, { jeton: sCuisA.access_token })).json?.erreur === 'SESSION_INCONNUE',
      'confirmer avec une session de mot de passe : SESSION_INCONNUE');
  }

  section('Point 9 : verrouillage échu au 31e jour');
  {
    const enCours = await entrer(P1.jeton, id.cuisA, PIN.cuisA2);
    sql(`update public.postes_partages set expire_le = now() - interval '1 second' where id = ${lit(P1.id)}`);
    const r = [await personnes(P1.jeton), await entrer(P1.jeton, id.cuisA, PIN.cuisA2), await inscrire(P1.jeton, INCONNU, '4815')];
    ok(r.every((x) => x?.erreur === 'POSTE_ECHU'), 'poste échu : personnes, entrer et inscrire rendent POSTE_ECHU', r);
    const tardive = await ouvrir(enCours.token_hash);
    const c9 = await confirmer(P1.jeton, tardive.session.access_token);
    ok(c9?.erreur === 'POSTE_ECHU' && !vivante(tardive.id), "lien remis avant l'échéance, ouvert après : confirmer refuse et coupe la session", c9);
    const ren = await rpc(A1, 'poste_renouveler', { p_poste_id: P1.id });
    ok(ren.ok && pres(ren.json.expire_le, Date.now() + 30 * 864e5, 120e3) && (await personnes(P1.jeton))?.ok,
      'renouveler (patron, aal1) : 30 jours de plus, la liste revient', ren.json);
  }

  section('Point 3 : not_after au rafraîchissement');
  {
    const s4 = await entree(P1.jeton, id.cuisA, PIN.cuisA2);
    ok(s4.confirmation?.ok, 'session PIN confirmée');
    const avant = await rafraichir(s4.session.refresh_token);
    ok(avant.statut === 200 && charge(avant.session.access_token).session_id === s4.id, "avant l'heure : rafraîchissement accepté, même session", avant.statut);
    sql(`update auth.sessions set not_after = now() + interval '3 seconds' where id = ${lit(s4.id)}`);
    await attendre(4500);
    const apres = await rafraichir(avant.session.refresh_token);
    mesure('rafraîchissement après not_after', { statut: apres.statut, code: apres.code, message: apres.message });
    mesure("GET /auth/v1/user après not_after, jeton d'accès encore valide", await utilisateur(avant.session.access_token));
    mesure("lecture PostgREST après not_after, jeton d'accès encore valide", await lireProfil(avant.session.access_token, id.cuisA));
    ok(apres.statut >= 400 && !apres.session, 'après not_after : rafraîchissement refusé par GoTrue', apres);
  }

  section('Point 3 (suite) : purge de 4 h 05 jouée par pg_cron');
  {
    const s5 = await entree(P1.jeton, id.cuisA, PIN.cuisA2);
    const s6 = await entree(P1.jeton, id.respA, PIN.respA, { confirme: false });
    ok(s5.confirmation?.ok && s6.session, 'une session PIN confirmée, une session de lien jamais confirmée');
    sql(`update public.pin_sessions set expire_le = public.mode_pin_debut_de_journee(now()) where session_id = ${lit(s5.id)};
         update public.pin_sessions set cree_le = public.mode_pin_debut_de_journee(now()) - interval '10 minutes'
          where id = (select ps.id from public.pin_sessions ps where ps.user_id = ${lit(id.respA)} and ps.poste_id = ${lit(P1.id)}
                         and ps.session_id is null order by ps.cree_le desc limit 1);
         update auth.sessions set created_at = public.mode_pin_debut_de_journee(now()) - interval '9 minutes' where id = ${lit(s6.id)};`);
    const commande = sql(`select command from cron.job where jobname = 'mode-pin-purge-4h05'`);
    ok(commande === 'select public.mode_pin_purger()', 'tâche de 4 h 05 en place', commande);
    const tache = sql(`select cron.schedule(${lit(TACHE_ESSAI)}, '2 seconds', ${lit(commande)})`);
    let tour = null;
    for (let i = 0; i < 40 && !(tour && ['succeeded', 'failed'].includes(tour.status)); i += 1) {
      await attendre(1000);
      tour = sqlJson(`select to_json(d) from (select status, return_message from cron.job_run_details
                       where jobid = ${Number(tache)} order by start_time limit 1) d`);
    }
    sql(`select cron.unschedule(${lit(TACHE_ESSAI)})`);
    mesure('commande de la purge jouée par pg_cron', tour);
    ok(tour?.status === 'succeeded', 'pg_cron joue la commande de la purge sans erreur', tour);
    ok(!vivante(s5.id) && !vivante(s6.id), 'purge : la session PIN échue et la session jamais confirmée sont coupées');
    ok(vivante(personnelle), 'purge : la session du compte personnel reste');
    const r5 = await rafraichir(s5.session.refresh_token);
    ok(r5.statut >= 400, 'après la purge : rafraîchissement refusé', r5);
    mesure("GET /auth/v1/user après la coupure, jeton d'accès encore valide", await utilisateur(s5.session.access_token));
    mesure("lecture PostgREST après la coupure, jeton d'accès encore valide", await lireProfil(s5.session.access_token, id.cuisA));
  }

  section("Point 4 : révocation d'un poste");
  {
    const v2 = await rpc(A2, 'poste_verrouiller', { p_etablissement_id: 'etab-alpha', p_nom: 'Tablette du bar' });
    const P2 = { id: v2.json.poste_id, jeton: v2.json.jeton };
    const r1 = await entree(P2.jeton, id.cuisA, PIN.cuisA2);
    const r2 = await entree(P2.jeton, id.respA, PIN.respA, { confirme: false });
    ok(r1.confirmation?.ok && r2.session, 'tablette du bar : une session confirmée, une session jamais confirmée');
    ok(refus(await rpc(sConsultant.access_token, 'poste_revoquer', { p_poste_id: P2.id }), '42501', 'AAL2_REQUIS'), 'révoquer : consultant sans second facteur refusé');
    ok(refus(await rpc(sCuisA.access_token, 'poste_revoquer', { p_poste_id: P2.id }), '42501', 'DROIT_REFUSE'), 'révoquer : cuisinier refusé');
    const rev = await rpc(A1, 'poste_revoquer', { p_poste_id: P2.id });
    ok(rev.ok, 'révoquer (patron, aal1) accepté', rev.json);
    ok(!vivante(r1.id) && !vivante(r2.id) && vivante(personnelle), 'révocation : sessions du poste coupées, compte personnel intact');
    const rr = await rafraichir(r1.session.refresh_token);
    ok(rr.statut >= 400, 'après la révocation : rafraîchissement refusé', rr);
    mesure('GET /auth/v1/user après la révocation', await utilisateur(r1.session.access_token));
    const apres = [await personnes(P2.jeton), await entrer(P2.jeton, id.cuisA, PIN.cuisA2), await inscrire(P2.jeton, INCONNU, '4815')];
    ok(apres.every((x) => x?.erreur === 'POSTE_REVOQUE'), 'poste révoqué : personnes, entrer et inscrire rendent POSTE_REVOQUE', apres);
    const liste = await rpc(A1, 'postes_lister', { p_etablissement_id: 'etab-alpha' });
    const ligne = Array.isArray(liste.json) ? liste.json.find((p) => p.id === P2.id) : null;
    ok(liste.ok && Boolean(ligne?.revoque_le) && !('jeton_empreinte' in ligne), "postes_lister (aal1) : révocation datée, jamais l'empreinte", liste.json);
    ok(refus(await rpc(A2, 'poste_renouveler', { p_poste_id: P2.id }), '22023', 'POSTE_REVOQUE'), 'renouveler un poste révoqué : refusé');
  }

  section('Point 4 bis : balayage de 5 minutes');
  {
    // Compte désactivé pendant sa session PIN : le balayage la coupe, et
    // GoTrue refuse alors de changer le mot de passe. La commande est jouée
    // ici ; la vraie tâche passe toutes les 5 minutes et peut la devancer,
    // d'où des contrôles sur l'état seul.
    const b1 = await entree(P1.jeton, id.respA, PIN.respA);
    const b2 = await entree(P1.jeton, id.cuisA, PIN.cuisA2);
    ok(b1.confirmation?.ok && b2.confirmation?.ok, 'balayage : deux sessions PIN confirmées sur la tablette du passe', { b1: b1.refus, b2: b2.refus });
    const actif = sql(`select coalesce(actif::text, 'null') from public.profiles where id = ${lit(id.respA)}`);
    sql(`update public.profiles set actif = false where id = ${lit(id.respA)}`);
    try {
      sql('select public.mode_pin_balayer()');
      ok(!vivante(b1.id) && vivante(b2.id), "balayage : la session du compte désactivé est coupée, l'autre reste");
      const mdp = await changerMotDePasse(b1.session.access_token);
      ok(mdp.statut === 403 && mdp.code === 'session_not_found',
        'après le balayage : GoTrue refuse de changer le mot de passe (session_not_found)', mdp);
      const rr = await rafraichir(b1.session.refresh_token);
      ok(rr.statut >= 400, 'après le balayage : rafraîchissement refusé', rr);
    } finally {
      sql(`update public.profiles set actif = ${actif} where id = ${lit(id.respA)}`);
    }
    await sortir(b2.session.access_token);
  }

  section('Point 4 ter : un patron entre par code, sans facteur ; ses gestes sensibles jamais depuis une session PIN (décisions du 11.12.2026)');
  {
    const facteurs = sql(`select count(*) from auth.mfa_factors where user_id::text = ${lit(id.patronA)}`);
    ok(facteurs === '0', 'patron du banc : aucun facteur, comme les patrons en production', facteurs);
    const inv = await rpc(A1, 'pin_inviter', { p_user_id: id.patronA, p_etablissement_id: 'etab-alpha' });
    ok(inv.ok && /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/.test(inv.json?.code ?? ''), 'pin_inviter : le patron crée son propre code (mot de passe, aal1)', inv.json);
    const insc = await inscrire(P1.jeton, inv.json?.code, PIN.patronA);
    const s = insc?.ok ? await ouvrir(insc.token_hash, 'email') : { erreur: insc };
    const conf = s.session ? await confirmer(P1.jeton, s.session.access_token) : null;
    ok(conf?.ok && charge(s.session.access_token).aal === 'aal1',
      'inscrire, verifyOtp, confirmer : session PIN du patron, aal1', { insc, erreur: s.erreur, conf });
    if (s.session) {
      const r = await gestesSensibles(s.session.access_token, P1.id, id.cuisA);
      ok(r.every((x) => refus(x, '42501', 'SESSION_PIN')),
        'session PIN confirmée du patron : verrouiller, renouveler, révoquer et inviter refusés (SESSION_PIN)', r.map((x) => x.json));
      const r2 = await gestesSensibles(aal2(s.session.access_token), P1.id, id.cuisA);
      ok(r2.every((x) => refus(x, '42501', 'SESSION_PIN')),
        'la même session PIN passée en aal2 : les quatre gestes refusés (SESSION_PIN)', r2.map((x) => x.json));
      const liste = await rpc(s.session.access_token, 'postes_lister', { p_etablissement_id: 'etab-alpha' });
      ok(liste.ok && Array.isArray(liste.json), 'session PIN du patron : lister les tablettes reste ouvert (garde sans session)', liste.json);
      sql('select public.mode_pin_balayer()');
      ok(vivante(s.id), 'balayage : la session PIN du patron sans facteur reste');
      mesure('risque accepté : la session PIN du patron demande à GoTrue de changer le mot de passe',
        await changerMotDePasse(s.session.access_token));
      await sortir(s.session.access_token);
    }
    const p = await personnes(P1.jeton);
    const n = await entree(P1.jeton, id.patronA, PIN.patronA, { confirme: false });
    const r3 = n.session ? await gestesSensibles(n.session.access_token, P1.id, id.cuisA) : [];
    ok(r3.length === 4 && r3.every((x) => refus(x, '42501', 'SESSION_PIN')),
      'session PIN jamais confirmée du patron : les quatre gestes refusés (SESSION_PIN)', n.session ? r3.map((x) => x.json) : n);
    if (n.session) await sortir(n.session.access_token);
    const e = await entree(P1.jeton, id.patronA, PIN.patronA);
    ok(p?.personnes?.some((x) => x.id === id.patronA) && e.confirmation?.ok,
      'le patron figure sur la tablette et revient par son PIN', e.refus ?? e.refusOtp ?? e.confirmation);
    if (e.session) await sortir(e.session.access_token);
    const v = await rpc(A1, 'poste_renouveler', { p_poste_id: P1.id });
    ok(v.ok, 'après ses sessions PIN, la session par mot de passe du patron renouvelle toujours (aal1)', v.json);
    sql(`delete from public.pins where user_id = ${lit(id.patronA)}`);
  }

  section('Point 8 : aucun e-mail');
  ok((await courriels()) === mail0, `aucun e-mail envoyé pour ${liens} liens émis`);

  section('Point 7 : limite de débit de verifyOtp');
  {
    const entete = enTeteLimite();
    mesure('en-tête de limite de GoTrue local (GOTRUE_RATE_LIMIT_HEADER)', entete ?? "absent : GoTrue local n'applique aucune limite par adresse");
    if (entete) {
      const derniere = Math.max(...verifications.map((v) => v.t));
      const attente = Math.max(0, derniere + 305e3 - Date.now());
      console.log(`  attente de ${Math.round(attente / 1000)} s : GoTrue compte les vérifications sur cinq minutes`);
      await attendre(attente);
    }
    const debut = Date.now();
    let reussis = 0;
    let premierRefus = null;
    for (let i = 0; i < (entete ? 60 : 25) && !premierRefus; i += 1) {
      const [qui, pin] = i % 2 === 0 ? [id.cuisA, PIN.cuisA2] : [id.respA, PIN.respA];
      const e = await entrer(P1.jeton, qui, pin);
      if (!e?.ok) ok(false, `entrer ${i + 1} pendant la mesure`, e);
      const o = await ouvrir(e.token_hash);
      if (o.erreur) {
        premierRefus = { ...o.erreur, rang: i + 1, token_hash: e.token_hash };
        break;
      }
      const conf = await confirmer(P1.jeton, o.session.access_token);
      if (!conf?.ok) ok(false, 'confirmer pendant la mesure', conf);
      await sortir(o.session.access_token);
      reussis += 1;
    }
    mesure("changements de personne réussis d'affilée depuis une même adresse", { reussis, secondes: Math.round((Date.now() - debut) / 1000) });
    mesure('premier refus de verifyOtp', premierRefus && { statut: premierRefus.statut, code: premierRefus.code, message: premierRefus.message, rang: premierRefus.rang });
    ok(reussis >= 20, 'vingt changements de personne en cinq minutes depuis une même adresse', reussis);
    if (premierRefus) {
      await attendre(11e3);
      const reprise = await ouvrir(premierRefus.token_hash);
      mesure('verifyOtp rejoué 11 s après le refus, même token_hash', reprise.erreur ?? 'session ouverte');
      if (reprise.session) {
        mesure('confirmer après la reprise', await confirmer(P1.jeton, reprise.session.access_token));
        await sortir(reprise.session.access_token);
      }
    }
  }
  ok((await courriels()) === mail0, `aucun e-mail envoyé sur tout le banc (${liens} liens émis)`);
}

async function nettoyer() {
  try { sql(`select cron.unschedule(j.jobid) from cron.job j where j.jobname = ${lit(TACHE_ESSAI)}`); } catch { /* rien à retirer */ }
  if (fermer) await fermer();
  if (!migrationPosee) return;
  if (process.env.BANC_GARDER === '1') {
    console.log("\nBANC_GARDER=1 : base laissée en l'état ; jouer le retour arrière à la main.");
    return;
  }
  sql(fs.readFileSync(INVERSE, 'utf8'));
  const emails = Object.values(COMPTES).map(lit).join(', ');
  sql(`delete from auth.one_time_tokens o using auth.users u where o.user_id = u.id and u.email in (${emails}) and o.created_at >= ${lit(t0)}::timestamptz;
       delete from auth.sessions s using auth.users u where s.user_id = u.id and u.email in (${emails}) and s.created_at >= ${lit(t0)}::timestamptz;
       notify pgrst, 'reload schema';`);
  const noms = [...new Set([...fs.readFileSync(MIGRATION, 'utf8').matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]))];
  const reste = sqlJson(`select json_build_object(
      'tables', (select count(*) from pg_class k join pg_namespace n on n.oid = k.relnamespace
                  where n.nspname = 'public' and k.relname in ('postes_partages', 'pins', 'pin_invitations', 'pin_sessions', 'pin_echecs')),
      'fonctions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname = 'public' and p.proname in (${noms.map(lit).join(', ')})),
      'taches', (select count(*) from cron.job where jobname like 'mode-pin%'),
      'sessions_du_banc', (select count(*) from auth.sessions s join auth.users u on u.id = s.user_id
                            where u.email in (${emails}) and s.created_at >= ${lit(t0)}::timestamptz))`);
  console.log(`\nretour arrière (${noms.length} fonctions) : ${JSON.stringify(reste)}`);
  if (reste.tables || reste.fonctions || reste.taches || reste.sessions_du_banc) throw new Error('retour arrière incomplet');
}

let echec = null;
try {
  await main();
} catch (e) {
  echec = e;
  console.error(`\n${e.banc ? e.message : `ERREUR : ${e.stack ?? e.message}`}`);
} finally {
  try {
    await nettoyer();
  } catch (e) {
    echec ??= e;
    console.error(`nettoyage : ${e.message}`);
  }
}
console.log(`\nMode PIN, banc HTTP : ${passes.length} contrôles passés${echec ? ', ÉCHEC' : ''}.`);
for (const m of mesures) console.log(`- ${m.libelle} : ${JSON.stringify(m.valeur)}`);
process.exitCode = echec ? 1 : 0;
