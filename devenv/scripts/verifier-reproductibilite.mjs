// Reproductibilité de la base locale (lots P0-A et P0-A.1).
//
//   node devenv/scripts/verifier-reproductibilite.mjs
//
// Remet la base locale à zéro deux fois de suite avec les mêmes paramètres
// explicites (PARAMETRES_TESTS : référence, graine, taille, jamais la date du
// jour) et compare après chaque passage l'empreinte de la structure, celle des
// données semées, celle du stockage (buckets et policies) et les paramètres
// inscrits dans la base. Les deux passages doivent donner exactement le même
// résultat, et ce résultat ne dépend pas du jour où la commande est lancée.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { DOSSIER_DEVENV } from './garde-local.mjs';
import { PARAMETRES_TESTS } from './parametres-tests.mjs';
import { inventaire, psql } from '../tests/outils.mjs';
import { avecVerrou } from './verrou.mjs';

const DONNEES = `
select string_agg(t || '=' || n || ':' || h, ' ' order by t) from (
  select 'profiles' t, count(*) n, md5(string_agg(id || role || coalesce(array_to_string(etablissement_ids, ','), ''), ',' order by id)) h from public.profiles
  union all select 'auth.users', count(*), md5(string_agg(id::text || email, ',' order by id)) from auth.users
  union all select 'shifts', count(*), md5(string_agg(id || user_id || date || debut || fin || coalesce(pointage_debut::text, '') || coalesce(pointage_fin::text, ''), ',' order by id)) from public.shifts
  union all select 'contrats_travail', count(*), md5(string_agg(profile_id || debut, ',' order by profile_id, debut)) from public.contrats_travail
  union all select 'absences', count(*), md5(string_agg(user_id || date_debut || date_fin || motif || statut, ',' order by user_id, date_debut)) from public.absences
) x;`;

const STOCKAGE = `
select md5(coalesce((select string_agg(id || public::text || coalesce(file_size_limit::text, '') || coalesce(array_to_string(allowed_mime_types, ','), ''), ';' order by id) from storage.buckets), '')
  || '|' || coalesce((select string_agg(policyname || cmd || coalesce(qual, '') || coalesce(with_check, ''), ';' order by policyname) from pg_policies where schemaname = 'storage'), ''));`;

const PARAMETRES = "select string_agg(cle || '=' || valeur, ' ' order by cle) from devenv.identite where cle in ('reference', 'graine', 'taille');";

function reinitialiser() {
  const r = spawnSync(process.execPath, [path.join(DOSSIER_DEVENV, 'scripts', 'supabase-local.mjs'), 'reinitialiser-tests'], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('remise à zéro échouée.');
  return { structure: inventaire(), donnees: psql(DONNEES), stockage: psql(STOCKAGE), parametres: psql(PARAMETRES) };
}

try {
  const attendus = `graine=${PARAMETRES_TESTS.graine} reference=${PARAMETRES_TESTS.reference} taille=${PARAMETRES_TESTS.taille}`;
  // Le verrou est tenu pendant les deux passages (lot P0-B1-E1) : aucune autre session ne remet la base à zéro entre les deux.
  const [a, b] = avecVerrou('La vérification de reproductibilité', () => [reinitialiser(), reinitialiser()]);
  for (const [n, p] of [[1, a], [2, b]]) {
    console.log(`Passage ${n} : paramètres ${p.parametres}\n  structure ${p.structure}\n  données ${p.donnees}\n  stockage ${p.stockage}`);
  }
  const ecarts = ['structure', 'donnees', 'stockage', 'parametres'].filter((k) => a[k] !== b[k]);
  if (a.parametres !== attendus) ecarts.push(`paramètres inscrits « ${a.parametres} » au lieu de « ${attendus} »`);
  if (ecarts.length) {
    console.error(`Reproductibilité : ÉCHEC (${ecarts.join(', ')}).`);
    process.exit(1);
  }
  console.log(`Reproductibilité : deux remises à zéro avec ${attendus} donnent la même base.`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
