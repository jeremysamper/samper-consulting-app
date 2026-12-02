// Garde de l'environnement local (lot P0-A).
//
// Tout script de devenv/ passe par ici avant d'agir. La garde échoue au lieu
// de retomber sur la production : adresse non locale, configuration absente,
// projet lié, option distante, secret ou adresse de production dans les
// fichiers du bootstrap. Avec --avant-destruction, elle vérifie en plus
// l'identité réelle de la base cible (marqueur posé par le semis) avant une
// remise à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REF_PROD = 'ppmtoiqgajwcdkbnrcll';
export const PROJET_LOCAL = 'samper-hi-local';
export const PORT_API = 54321;
export const PORT_DB = 54322;
export const HOTE_SIMULACRE = 'host.docker.internal';
export const PORT_SIMULACRE = 54399;
export const CONTENEUR_DB = `supabase_db_${PROJET_LOCAL}`;

const ICI = path.dirname(fileURLToPath(import.meta.url));
export const DOSSIER_DEVENV = path.resolve(ICI, '..');
const DOSSIER_SUPABASE = path.join(DOSSIER_DEVENV, 'supabase');

// Liste blanche : seuls ces hôtes sont permis aux scripts, aux tests et à la base locale.
const HOTES_LOCAUX = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', HOTE_SIMULACRE, 'kong']);

export class RefusGarde extends Error {
  constructor(message) {
    super(`Garde locale : ${message}`);
    this.name = 'RefusGarde';
  }
}

export function estHoteLocal(hote) {
  if (!hote) return false;
  const h = String(hote).toLowerCase().replace(/\.$/, '');
  return HOTES_LOCAUX.has(h) || h.endsWith('.localhost');
}

export function estAdresseLocale(adresse) {
  try {
    const u = new URL(adresse);
    return (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'ws:' || u.protocol === 'postgresql:' || u.protocol === 'postgres:') && estHoteLocal(u.hostname);
  } catch {
    return false;
  }
}

/** Hôtes des adresses http(s) du texte qui ne sont pas dans la liste blanche. */
export function hotesExternes(texte) {
  const hotes = new Set();
  for (const m of texte.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)) {
    if (!estHoteLocal(m[1])) hotes.add(m[1]);
  }
  return [...hotes].sort();
}

export function verifierAdresse(adresse, nom = 'adresse') {
  if (!adresse) throw new RefusGarde(`${nom} absente : configuration locale manquante.`);
  if (String(adresse).includes(REF_PROD) || /\.supabase\.(co|com|in)\b/i.test(adresse)) {
    throw new RefusGarde(`${nom} désigne un projet Supabase distant (${adresse}).`);
  }
  if (!estAdresseLocale(adresse)) throw new RefusGarde(`${nom} n'est pas locale (${adresse}).`);
}

/** Options qui viseraient une base distante : interdites à tous les scripts de devenv/. */
export function verifierArguments(args) {
  const interdits = ['--linked', '--remote', '--db-url', '--project-ref', 'link', 'deploy', 'push'];
  for (const a of args) {
    const nom = String(a).split('=')[0];
    if (interdits.includes(nom)) throw new RefusGarde(`option ou commande interdite en local : ${a}`);
  }
}

/** Variables d'environnement qui pourraient pointer ailleurs que sur la base locale. */
export function verifierEnvironnement(env = process.env) {
  for (const nom of ['SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_URL', 'VITE_SUPABASE_URL']) {
    if (env[nom]) verifierAdresse(env[nom], nom);
  }
  if (env.SUPABASE_PROJECT_ID && env.SUPABASE_PROJECT_ID !== PROJET_LOCAL) {
    throw new RefusGarde(`SUPABASE_PROJECT_ID vaut ${env.SUPABASE_PROJECT_ID}, attendu ${PROJET_LOCAL}.`);
  }
}

function lireConfig(dossier = DOSSIER_SUPABASE) {
  const p = path.join(dossier, 'config.jsonc');
  if (!fs.existsSync(p)) throw new RefusGarde(`configuration locale manquante (${p}).`);
  const brut = fs.readFileSync(p, 'utf8');
  const projet = brut.match(/"project_id"\s*:\s*"([^"]+)"/)?.[1];
  const portApi = Number(brut.match(/"api"\s*:\s*\{[^}]*?"port"\s*:\s*(\d+)/s)?.[1]);
  const portDb = Number(brut.match(/"db"\s*:\s*\{[^}]*?"port"\s*:\s*(\d+)/s)?.[1]);
  return { projet, portApi, portDb };
}

export function verifierConfiguration(dossier = DOSSIER_SUPABASE) {
  const c = lireConfig(dossier);
  if (c.projet !== PROJET_LOCAL) throw new RefusGarde(`project_id vaut « ${c.projet} », attendu « ${PROJET_LOCAL} ».`);
  if (c.portApi !== PORT_API || c.portDb !== PORT_DB) throw new RefusGarde(`ports inattendus (API ${c.portApi}, base ${c.portDb}).`);
  for (const lien of ['project-ref', 'pooler-url', 'linked-project.json']) {
    if (fs.existsSync(path.join(dossier, '.temp', lien))) {
      throw new RefusGarde(`devenv/ est lié à un projet distant (.temp/${lien}). Supprimer ce lien avant toute commande.`);
    }
  }
  return c;
}

/** Aucun fichier du bootstrap ne contient d'adresse de production, de jeton ni d'hôte externe. */
export function verifierFichiersBootstrap(dossier = DOSSIER_SUPABASE) {
  const fichiers = [];
  for (const sous of ['migrations', 'seed']) {
    const d = path.join(dossier, sous);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) if (f.endsWith('.sql')) fichiers.push(path.join(d, f));
  }
  const fautes = [];
  for (const f of fichiers) {
    const t = fs.readFileSync(f, 'utf8');
    const nom = path.relative(DOSSIER_DEVENV, f);
    if (t.includes(REF_PROD)) fautes.push(`${nom} : identifiant du projet de production`);
    if (/eyJ[A-Za-z0-9_-]{20,}/.test(t)) fautes.push(`${nom} : jeton JWT`);
    if (/\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]/.test(t) || /sb_(publishable|secret)_[A-Za-z0-9_-]{10,}/.test(t)) fautes.push(`${nom} : clé de service`);
    const ext = hotesExternes(t);
    if (ext.length) fautes.push(`${nom} : hôtes externes ${ext.join(', ')}`);
  }
  if (fautes.length) throw new RefusGarde('fichiers du bootstrap refusés :\n  - ' + fautes.join('\n  - '));
  return fichiers.length;
}

/** Identité réelle de la base : le marqueur posé par le semis, lu dans le conteneur local. */
export function lireIdentiteBase() {
  try {
    const sortie = execFileSync('docker', ['exec', CONTENEUR_DB, 'psql', '-U', 'postgres', '-tAc',
      "select valeur from devenv.identite where cle = 'projet'"], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return sortie.trim() || null;
  } catch {
    return null;
  }
}

export function verifierAvantDestruction() {
  const identite = lireIdentiteBase();
  if (identite !== PROJET_LOCAL) {
    throw new RefusGarde(`identité de la base cible non confirmée (marqueur : ${identite ?? 'absent'}). Lancer d'abord « npm run db:local ».`);
  }
}

export function verifierTout({ args = [], avantDestruction = false } = {}) {
  verifierArguments(args);
  verifierEnvironnement();
  verifierConfiguration();
  const n = verifierFichiersBootstrap();
  if (avantDestruction) verifierAvantDestruction();
  return n;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const avantDestruction = process.argv.includes('--avant-destruction');
    const n = verifierTout({ args: process.argv.slice(2).filter((a) => a !== '--avant-destruction'), avantDestruction });
    console.log(`Garde locale : configuration ${PROJET_LOCAL}, ${n} fichiers du bootstrap relus${avantDestruction ? ', identité de la base confirmée' : ''}.`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
