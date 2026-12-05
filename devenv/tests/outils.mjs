// Outils communs des tests de la base locale (lot P0-A).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { test as testNode } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { verifierAdresse, CONTENEUR_DB, verifierAvantDestruction } from '../scripts/garde-local.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));

/** Adresse et clé de la pile locale, lues dans .env.localdb puis contrôlées par la garde. */
export function configLocale() {
  const fichier = path.join(ICI, '..', '..', '.env.localdb');
  if (!fs.existsSync(fichier)) throw new Error('Garde locale : .env.localdb absent. Lancer « npm run db:local ».');
  const env = Object.fromEntries(fs.readFileSync(fichier, 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  verifierAdresse(env.VITE_SUPABASE_URL, 'VITE_SUPABASE_URL (.env.localdb)');
  return { url: env.VITE_SUPABASE_URL, cle: env.VITE_SUPABASE_ANON_KEY };
}

export function clientAnonyme() {
  const { url, cle } = configLocale();
  return createClient(url, cle, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const persona = (cle) => {
  const p = PERSONAS.find((x) => x.cle === cle);
  if (!p) throw new Error(`persona inconnu : ${cle}`);
  return p;
};

/** Client connecté avec un vrai jeton du serveur d'authentification local. */
export async function connecter(cle) {
  const client = clientAnonyme();
  const { error } = await client.auth.signInWithPassword({ email: persona(cle).email, password: MOT_DE_PASSE_LOCAL });
  if (error) throw new Error(`connexion de ${cle} refusée : ${error.message}`);
  return client;
}

/**
 * Empreinte de la structure du schéma public : tables (RLS et droits), colonnes,
 * policies, fonctions (corps et droits d'exécution), déclencheurs, index.
 * Deux bases de même structure donnent la même empreinte.
 */
export const REQUETE_INVENTAIRE = `
select count(*) || ' ' || md5(string_agg(x, E'\\n' order by x)) from (
  select 'table:' || c.relname || ':' || c.relkind::text || ':' || c.relrowsecurity::text || ':' || coalesce(array_to_string(c.relacl, ','), '')
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  union all select 'col:' || table_name || ':' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '')
    from information_schema.columns where table_schema = 'public'
  union all select 'policy:' || tablename || ':' || policyname || ':' || cmd || ':' || array_to_string(roles, ',') || ':' || coalesce(qual, '') || ':' || coalesce(with_check, '')
    from pg_policies where schemaname = 'public'
  union all select 'fn:' || p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proacl, ','), '')
    from pg_proc p where p.pronamespace = 'public'::regnamespace
  union all select 'trg:' || t.tgrelid::regclass::text || ':' || t.tgname
    from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
  union all select 'idx:' || indexname || ':' || indexdef from pg_indexes where schemaname = 'public'
) t(x);`;

export function inventaire() {
  return psql(REQUETE_INVENTAIRE);
}

/**
 * Client du rôle de service de la pile locale (lot P0-A.1), pour poser et
 * retirer les fichiers des tests du stockage. La clé est lue dans le conteneur
 * Storage local, gardée en mémoire seulement, et refusée si elle n'est pas un
 * jeton service_role. C'est la clé de démonstration du CLI, commune à toutes
 * les piles locales : elle n'ouvre aucune base distante.
 */
export function clientService() {
  verifierAvantDestruction();
  const env = execFileSync('docker', ['inspect', `supabase_storage_${CONTENEUR_DB.replace(/^supabase_db_/, '')}`, '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' });
  const cle = env.split(/\r?\n/).find((l) => l.startsWith('SERVICE_KEY='))?.slice('SERVICE_KEY='.length);
  const charge = cle ? JSON.parse(Buffer.from(cle.split('.')[1] || '', 'base64url').toString('utf8') || '{}') : {};
  if (charge.role !== 'service_role') throw new Error('Garde locale : clé de service locale introuvable dans le conteneur Storage.');
  const { url } = configLocale();
  return createClient(url, cle, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Littéral SQL. */
export const sqlTexte = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

/** SQL dans le conteneur local, après confirmation de l'identité de la base. */
export function psql(requete) {
  verifierAvantDestruction();
  return execFileSync('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'], { input: requete, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

/** psql sans attendre la fin : une session qui garde sa transaction ouverte pendant un autre essai. */
export function psqlEnFond(requete) {
  verifierAvantDestruction();
  return new Promise((resolve, reject) => {
    const p = spawn('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let sortie = '';
    let erreur = '';
    p.stdout.on('data', (d) => { sortie += d; });
    p.stderr.on('data', (d) => { erreur += d; });
    p.on('close', (code) => (code === 0 ? resolve(sortie.trim()) : reject(new Error(erreur || `psql ${code}`))));
    p.stdin.end(requete);
  });
}

// Phases du banc (P0-B-04-PRE). Un test qui exécute du DDL sur des objets partagés
// (rejeu, application ou retour arrière d'une migration, table, politique ou
// déclencheur créés puis retirés) se déclare par testSchema : il passe dans une
// phase à part, un fichier à la fois, après les tests comportementaux. Les tests
// comportementaux (testComportement) tournent en parallèle sans DDL concurrent.
// SAMPER_PHASE_TESTS choisit la phase : « comportement », « schema », ou rien
// (les deux à la suite, pour un fichier lancé seul). Aucune relance sur 40P01.
export const PHASES_TESTS = ['toutes', 'comportement', 'schema'];
const PHASE = process.env.SAMPER_PHASE_TESTS || 'toutes';
if (!PHASES_TESTS.includes(PHASE)) throw new Error(`SAMPER_PHASE_TESTS inconnu : ${PHASE} (attendu : ${PHASES_TESTS.join(', ')})`);
// La fonction de node:test elle-même, pas une enveloppe : node:test situe un test
// à l'endroit qui l'appelle. Le fichier de test reste ainsi celui que rapportent
// les événements (trace de la batterie, devenv/tests/trace-rapporteur.mjs).
const ignorer = () => undefined;
export const testComportement = PHASE === 'schema' ? ignorer : testNode;
export const testSchema = PHASE === 'comportement' ? ignorer : testNode;

// Garde de chevauchement des horaires (20261204c, lot P0-B-E3), posée par la
// synchronisation depuis la copie locale du manifeste. Un test qui la retire le
// temps d'une mesure (phase schéma seulement) la remet depuis la même copie,
// mêmes octets que la synchronisation, puis compare son état : deux
// déclencheurs actifs et l'empreinte du corps de sa fonction, sans ses CR,
// comme les relevés et les gardes des migrations (L-QAP0-9) : une copie de
// travail en CRLF (core.autocrlf) installe des corps avec CR.
const ID_GARDE_CHEVAUCHEMENT = '20261204c_planning_garde_chevauchement';
export const gardeChevauchement = {
  pose() {
    const manifeste = JSON.parse(fs.readFileSync(path.join(ICI, '..', 'supabase', 'manifeste-reference.json'), 'utf8'));
    const entree = manifeste.migrations.find((e) => e.id === ID_GARDE_CHEVAUCHEMENT);
    if (!entree) throw new Error(`${ID_GARDE_CHEVAUCHEMENT} absente du manifeste`);
    return fs.readFileSync(path.join(ICI, '..', 'supabase', 'migrations', entree.fichierLocal), 'utf8');
  },
  retrait: () => fs.readFileSync(path.join(ICI, '..', '..', 'supabase', 'migrations', `${ID_GARDE_CHEVAUCHEMENT}.rollback.sql`), 'utf8'),
  etat: () => psql(`select count(*) || '|' || coalesce((select md5(replace(pg_get_functiondef(oid), chr(13), '')) from pg_proc where oid = to_regprocedure('public.shifts_verif_chevauchement()')), 'absente')
    from pg_trigger where tgrelid = 'public.shifts'::regclass and tgname like 'trg\_shifts\_verif\_chevauchement%' and tgenabled = 'O';`),
};
