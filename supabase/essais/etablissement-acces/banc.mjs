// Banc HTTP du compte d'un établissement : la base locale (GoTrue, PostgREST)
// et la fonction connexion-pin servie sous Node (mode-pin/servir-fonction.mjs).
//
//   node supabase/essais/etablissement-acces/banc.mjs
//
// Jamais contre la production : tout vient des conteneurs Docker du poste, et
// le banc refuse une base qui n'est pas celle des maisons Alpha et Bêta. Il
// pose les deux migrations, joue le parcours de la page de connexion, puis
// joue les deux retours arrière, même après un échec.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { adresseLocale, servirFonction } from '../mode-pin/servir-fonction.mjs';

const MIGRATIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');
const CONTENEUR = process.env.BANC_CONTENEUR || 'supabase_db_samper-hi-local';
// BANC_API_URL : une autre adresse locale quand Windows réserve le port 54321.
const API = process.env.BANC_API_URL || 'http://127.0.0.1:54321';
const ORIGINE = 'https://jouanet.com';
const MOT_DE_PASSE = 'une-phrase-longue';

const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const sql = (requete) => docker(['exec', '-i', CONTENEUR, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-f', '-'], requete);
const jouer = (fichier) => sql(fs.readFileSync(path.join(MIGRATIONS, fichier), 'utf8'));
let n = 0;
function ok(condition, libelle, detail) {
  if (!condition) throw new Error(`ÉCHEC : ${libelle} : ${JSON.stringify(detail)}`);
  n += 1;
  console.log(`ok ${String(n).padStart(2)} | ${libelle}`);
}

if (!adresseLocale(API)) throw new Error(`adresse non locale : ${API}`);
if (sql(`select valeur from devenv.identite where cle = 'projet'`) !== 'samper-hi-local') throw new Error('base inattendue : banc refusé');
if (sql(`select to_regclass('public.postes_partages') is null and to_regclass('public.etablissement_acces') is null`) !== 't') {
  throw new Error("mode PIN ou identifiants déjà posés : jouer d'abord les retours arrière");
}
const secret = docker(['exec', CONTENEUR.replace('supabase_db_', 'supabase_auth_'), 'printenv', 'GOTRUE_JWT_SECRET']);
function jeton(claims) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const corps = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'banc', exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}`;
  return `${corps}.${crypto.createHmac('sha256', secret).update(corps).digest('base64url')}`;
}
const anon = jeton({ role: 'anon' });
const service = jeton({ role: 'service_role' });
async function rpc(acces, nom, args) {
  const r = await fetch(`${API}/rest/v1/rpc/${nom}`, {
    method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${acces}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  const t = await r.text();
  return { statut: r.status, json: t ? JSON.parse(t) : null };
}

let servie = null;
try {
  jouer('20261210b_mode_pin.sql');
  jouer('20261224_etablissement_acces.sql');
  sql(`notify pgrst, 'reload schema'`);
  Object.assign(process.env, { SUPABASE_URL: API, SUPABASE_SERVICE_ROLE_KEY: service, PIN_ACTIF: '1', PIN_POIVRE: crypto.randomBytes(32).toString('hex') });
  servie = await servirFonction();
  const appeler = async (corps, entetes = {}) => {
    const r = await fetch(servie.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGINE, ...entetes }, body: JSON.stringify(corps) });
    return { statut: r.status, json: await r.json() };
  };
  for (let i = 0; i < 60; i += 1) {
    if ((await rpc(service, 'etablissement_acces_ouvrir', { p_identifiant: 'attente', p_mot_de_passe: 'x', p_ip_empreinte: null, p_jeton_empreinte: '0'.repeat(64), p_nom: null })).statut === 200) break;
    await attendre(250);
  }

  const connexion = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'patron@alpha.test', password: 'local-test-2026' }),
  });
  const patron = (await connexion.json()).access_token;
  ok(Boolean(patron), 'le patron se connecte avec son mot de passe', connexion.status);

  const prive = await rpc(anon, 'etablissement_acces_ouvrir', { p_identifiant: 'alpha', p_mot_de_passe: 'x', p_ip_empreinte: null, p_jeton_empreinte: '0'.repeat(64), p_nom: null });
  ok(prive.statut === 401 || prive.statut === 403, 'la base refuse un appel direct sans compte', prive);
  const lecture = await fetch(`${API}/rest/v1/etablissement_acces?select=*`, { headers: { apikey: anon, Authorization: `Bearer ${patron}` } });
  ok(lecture.status === 403, 'la table ne se lit pas, même par un patron', lecture.status);

  const definir = await rpc(patron, 'etablissement_acces_definir', { p_etablissement_id: 'etab-alpha', p_identifiant: 'Alpha', p_mot_de_passe: MOT_DE_PASSE });
  ok(definir.statut === 200 && definir.json?.identifiant === 'alpha', "il définit l'identifiant de sa maison", definir);

  const faux = await appeler({ action: 'ouvrir', identifiant: 'alpha', mot_de_passe: 'faux-faux-faux' });
  const inconnu = await appeler({ action: 'ouvrir', identifiant: 'fantome', mot_de_passe: 'faux-faux-faux' });
  ok(faux.statut === 200 && faux.json.erreur === 'IDENTIFIANTS_FAUX' && JSON.stringify(faux) === JSON.stringify(inconnu), 'mot de passe faux et identifiant inconnu : même réponse', faux);
  for (const corps of [{}, { identifiant: 'alpha' }, { identifiant: ' ', mot_de_passe: 'x' }, { identifiant: 'alpha', mot_de_passe: 'x'.repeat(201) }]) {
    ok((await appeler({ action: 'ouvrir', ...corps })).statut === 400, `champ absent, vide ou trop long : 400 (${Object.keys(corps).join(', ') || 'rien'})`);
  }

  const durees = { connu: [], inconnu: [] };
  for (let i = 0; i < 6; i += 1) {
    for (const [cle, identifiant] of [['connu', 'alpha'], ['inconnu', 'fantome']]) {
      const t = performance.now();
      await appeler({ action: 'ouvrir', identifiant, mot_de_passe: 'faux-faux-faux' });
      durees[cle].push(performance.now() - t);
    }
  }
  const mediane = (l) => l.toSorted((a, b) => a - b)[Math.floor(l.length / 2)];
  console.log(`   mesure | refus en ${mediane(durees.connu).toFixed(0)} ms (identifiant connu) et ${mediane(durees.inconnu).toFixed(0)} ms (inconnu)`);

  const ouvert = await appeler({ action: 'ouvrir', identifiant: ' ALPHA ', mot_de_passe: MOT_DE_PASSE, nom: 'Cuisine' });
  ok(ouvert.json.ok && /^[0-9a-f]{64}$/.test(ouvert.json.jeton) && ouvert.json.poste.nom === 'Cuisine' && ouvert.json.poste.etablissement_id === 'etab-alpha', "bons identifiants : l'appareil reçoit son jeton", ouvert);
  ok(sql(`select count(*) from public.postes_partages where jeton_empreinte = '${ouvert.json.jeton}'`) === '0', "la base ne garde que l'empreinte du jeton");
  const personnes = await appeler({ action: 'personnes', jeton_poste: ouvert.json.jeton });
  ok(personnes.json.ok && Array.isArray(personnes.json.personnes), 'le jeton ouvre la liste des prénoms', personnes);

  const ip = { 'cf-connecting-ip': '203.0.113.7' };
  await Promise.all(Array.from({ length: 25 }, () => appeler({ action: 'ouvrir', identifiant: 'alpha', mot_de_passe: 'faux-faux-faux' }, ip)));
  const bloque = await appeler({ action: 'ouvrir', identifiant: 'alpha', mot_de_passe: MOT_DE_PASSE }, ip);
  ok(bloque.json.erreur === 'ACCES_BLOQUE' && Date.parse(bloque.json.jusqu_a) > Date.now(), "bloqué, avec l'heure de fin", bloque);
  ok((await appeler({ action: 'personnes', jeton_poste: ouvert.json.jeton })).json.ok, "l'appareil déjà ouvert continue");
  ok((await appeler({ action: 'ouvrir', identifiant: 'alpha', mot_de_passe: MOT_DE_PASSE }, { 'cf-connecting-ip': '203.0.113.8' })).json.ok, "l'établissement ouvre encore depuis une autre adresse");
  // Un identifiant différent à chaque essai : seul le plafond de l'adresse joue.
  await Promise.all(Array.from({ length: 60 }, (_, i) => appeler({ action: 'ouvrir', identifiant: `essai-${i}`, mot_de_passe: 'faux-faux-faux' }, { 'cf-connecting-ip': '203.0.113.9' })));
  // Une adresse IPv6 neuve à chaque essai, toujours dans le même réseau.
  await Promise.all(Array.from({ length: 25 }, (_, i) => appeler({ action: 'ouvrir', identifiant: 'reseau-v6', mot_de_passe: 'faux-faux-faux' }, { 'cf-connecting-ip': `2001:db8:1:2::${(i + 1).toString(16)}` })));
  // Lectures de la base en dernier : elles figent Node et couperaient les connexions gardées.
  ok(sql(`select count(*) from public.etablissement_acces_echecs where identifiant = 'alpha'`) === '10', '25 essais lancés ensemble : 10 comptés, le reste bloqué');
  ok(sql(`select count(*) from public.etablissement_acces_echecs where identifiant like 'essai-%'`) === '40', '60 essais lancés ensemble depuis une adresse : 40 comptés, le reste bloqué');
  ok(sql(`select count(*) from public.etablissement_acces_echecs where identifiant = 'reseau-v6'`) === '10', '25 adresses IPv6 du même réseau : comptées comme une seule');
  ok(sql(`select count(*) from public.etablissement_acces_echecs where ip_empreinte is not null and ip_empreinte !~ '^[0-9a-f]{64}$'`) === '0', "l'adresse réseau n'est gardée qu'en empreinte");
  console.log(`\n${n} contrôles passés`);
} finally {
  await servie?.fermer?.();
  jouer('20261224_etablissement_acces.rollback.sql');
  jouer('20261210b_mode_pin.rollback.sql');
  sql(`notify pgrst, 'reload schema'`);
  console.log('retours arrière joués :', sql(`select to_regclass('public.etablissement_acces') is null and to_regclass('public.postes_partages') is null`) === 't');
}
