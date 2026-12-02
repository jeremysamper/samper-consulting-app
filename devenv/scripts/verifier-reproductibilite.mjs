// Reproductibilité de la base locale (lot P0-A).
//
//   node devenv/scripts/verifier-reproductibilite.mjs
//
// Remet la base locale à zéro deux fois de suite (même jour, même graine) et
// compare après chaque passage l'empreinte de la structure et celle des
// données semées. Les deux passages doivent donner exactement le même résultat.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { DOSSIER_DEVENV } from './garde-local.mjs';
import { inventaire, psql } from '../tests/outils.mjs';

const DONNEES = `
select string_agg(t || '=' || n || ':' || h, ' ' order by t) from (
  select 'profiles' t, count(*) n, md5(string_agg(id || role || coalesce(array_to_string(etablissement_ids, ','), ''), ',' order by id)) h from public.profiles
  union all select 'auth.users', count(*), md5(string_agg(id::text || email, ',' order by id)) from auth.users
  union all select 'shifts', count(*), md5(string_agg(id || user_id || date || debut || fin, ',' order by id)) from public.shifts
  union all select 'contrats_travail', count(*), md5(string_agg(profile_id || debut, ',' order by profile_id, debut)) from public.contrats_travail
  union all select 'absences', count(*), md5(string_agg(user_id || date_debut || statut, ',' order by user_id, date_debut)) from public.absences
) x;`;

function reinitialiser() {
  const r = spawnSync(process.execPath, [path.join(DOSSIER_DEVENV, 'scripts', 'supabase-local.mjs'), 'reinitialiser'], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('remise à zéro échouée.');
  return { structure: inventaire(), donnees: psql(DONNEES) };
}

try {
  const a = reinitialiser();
  const b = reinitialiser();
  console.log(`Passage 1 : structure ${a.structure}\n  données ${a.donnees}`);
  console.log(`Passage 2 : structure ${b.structure}\n  données ${b.donnees}`);
  if (a.structure !== b.structure || a.donnees !== b.donnees) {
    console.error('Reproductibilité : ÉCHEC, les deux passages diffèrent.');
    process.exit(1);
  }
  console.log('Reproductibilité : deux remises à zéro donnent la même base.');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
