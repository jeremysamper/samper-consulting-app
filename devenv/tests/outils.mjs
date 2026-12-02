// Outils communs des tests de la base locale (lot P0-A).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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

/** SQL dans le conteneur local, après confirmation de l'identité de la base. */
export function psql(requete) {
  verifierAvantDestruction();
  return execFileSync('docker', ['exec', '-i', CONTENEUR_DB, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'], { input: requete, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}
