// Comparaison structurelle de la base locale avec le schéma de référence (lot P0-A).
//
//   node devenv/scripts/comparer-schema.mjs [--rapport chemin.json]
//
// Exporte le schéma de la base locale avec le même outil (supabase db dump,
// cible locale) puis compare les deux fichiers ligne à ligne, sans tenir
// compte de l'ordre ni des commentaires. Le schéma « devenv » (marqueur de la
// base locale) est écarté. Toute autre différence est listée et fait échouer
// la commande : c'est un écart à documenter ou à corriger.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DOSSIER_DEVENV, verifierTout } from './garde-local.mjs';
import { VERSION_CLI } from './supabase-local.mjs';

const REFERENCE = path.join(DOSSIER_DEVENV, 'supabase', 'migrations', '20261202000000_schema_reference.sql');

// Écarts de forme seulement, comptés à part et rendus dans le rapport :
// - PostgreSQL réécrit une contrainte CHECK au rechargement en aplatissant les
//   AND imbriqués : la comparaison se fait sans parenthèses pour ces lignes ;
// - SET/RESET SESSION AUTHORIZATION dépend du rôle qui a créé l'objet en production ;
// - le bloc du schéma devenv est le marqueur propre à la base locale.
function lignes(texte, formes = { check: 0, session: 0, devenv: 0 }) {
  const compte = new Map();
  let dansDevenv = false;
  let dollar = null;
  for (const brute of texte.split(/\r?\n/)) {
    let l = brute.trimEnd();
    // Une instruction qui nomme le schéma devenv est écartée jusqu'à son point-virgule
    // (bloc CREATE TABLE, ou ALTER TABLE suivi de sa contrainte sur la ligne d'après).
    // Un corps de fonction entre dollars ($_$ ... $_$;) est écarté jusqu'à sa fermeture :
    // ses points-virgules intérieurs ne terminent pas l'instruction (liste blanche pg_net, P0-A.1).
    if (!dansDevenv && /"devenv"|\bdevenv\./.test(l)) dansDevenv = true;
    if (dansDevenv) {
      formes.devenv += 1;
      for (const m of l.matchAll(/\$[A-Za-z_]*\$/g)) {
        if (dollar === null) dollar = m[0];
        else if (m[0] === dollar) dollar = null;
      }
      if (dollar === null && /;\s*$/.test(l)) dansDevenv = false;
      continue;
    }
    if (!l.trim() || l.startsWith('--')) continue;
    if (/^(SET|RESET) SESSION AUTHORIZATION/.test(l)) { formes.session += 1; continue; }
    if (/^\s+CONSTRAINT "[^"]+" CHECK /.test(l)) { l = l.replace(/[()\s]/g, ''); formes.check += 1; }
    compte.set(l, (compte.get(l) || 0) + 1);
  }
  return compte;
}

function difference(a, b) {
  const seulement = [];
  for (const [l, n] of a) {
    const m = b.get(l) || 0;
    for (let i = m; i < n; i++) seulement.push(l);
  }
  return seulement;
}

export function comparer() {
  verifierTout({ args: ['db', 'dump'] });
  const sortie = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'schema-local-')), 'local.sql');
  const r = spawnSync('npx', ['-y', `supabase@${VERSION_CLI}`, 'db', 'dump', '-f', sortie, '--workdir', DOSSIER_DEVENV], { encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`export du schéma local échoué : ${r.stderr}`);
  const formesReference = { check: 0, session: 0, devenv: 0 };
  const formesLocal = { check: 0, session: 0, devenv: 0 };
  const ref = lignes(fs.readFileSync(REFERENCE, 'utf8'), formesReference);
  const loc = lignes(fs.readFileSync(sortie, 'utf8'), formesLocal);
  return { seulementReference: difference(ref, loc), seulementLocal: difference(loc, ref), lignesReference: [...ref.values()].reduce((s, n) => s + n, 0), formesReference, formesLocal };
}

// Stockage (lot P0-A.1) : l'export du schéma ne contient ni les buckets ni les
// policies de storage.objects. Ils sont comparés à part au relevé de production
// fait en lecture seule (devenv/supabase/stockage-production-<date>.json).
export const RELEVE_STOCKAGE = path.join(DOSSIER_DEVENV, 'supabase', 'stockage-production-2026-12-03.json');

const REQUETE_STOCKAGE = `select json_build_object(
  'buckets', (select coalesce(json_agg(json_build_object('id', id, 'public', public, 'file_size_limit', file_size_limit, 'allowed_mime_types', allowed_mime_types) order by id), '[]') from storage.buckets),
  'policies', (select coalesce(json_agg(json_build_object('nom', policyname, 'cmd', cmd, 'roles', array_to_string(roles, ','), 'using', coalesce(qual, ''), 'with_check', coalesce(with_check, '')) order by policyname), '[]') from pg_policies where schemaname = 'storage')
);`;

const espaces = (t) => String(t).replace(/\s+/g, ' ').trim();

function cleStockage(genre, o) {
  if (genre === 'bucket') return `bucket ${o.id} public=${o.public} plafond=${o.file_size_limit} types=${[...(o.allowed_mime_types || [])].sort().join(',')}`;
  return `policy ${o.nom} ${o.cmd} ${o.roles} using=${espaces(o.using)} check=${espaces(o.with_check)}`;
}

export function comparerStockage(psqlLocal) {
  const releve = JSON.parse(fs.readFileSync(RELEVE_STOCKAGE, 'utf8'));
  const local = JSON.parse(psqlLocal(REQUETE_STOCKAGE));
  const lister = (s) => [...s.buckets.map((b) => cleStockage('bucket', b)), ...s.policies.map((p) => cleStockage('policy', p))];
  const ref = new Set(lister(releve));
  const loc = new Set(lister(local));
  return {
    elements: ref.size,
    seulementProduction: [...ref].filter((l) => !loc.has(l)),
    seulementLocal: [...loc].filter((l) => !ref.has(l)),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const d = comparer();
    const { psql } = await import('../tests/outils.mjs');
    const s = comparerStockage(psql);
    const i = process.argv.indexOf('--rapport');
    if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify({ ...d, stockage: s }, null, 2));
    console.log(`Lignes comparées : ${d.lignesReference}. Seulement dans la référence : ${d.seulementReference.length}. Seulement en local : ${d.seulementLocal.length}.`);
    console.log(`Écarts de forme écartés (référence/local) : CHECK normalisés ${d.formesReference.check}/${d.formesLocal.check}, SESSION AUTHORIZATION ${d.formesReference.session}/${d.formesLocal.session}, lignes devenv ${d.formesReference.devenv}/${d.formesLocal.devenv}.`);
    for (const l of d.seulementReference.slice(0, 15)) console.log('  référence > ' + l.slice(0, 160));
    for (const l of d.seulementLocal.slice(0, 15)) console.log('  local     > ' + l.slice(0, 160));
    console.log(`Stockage (buckets et policies) comparé au relevé de production : ${s.elements} éléments. Seulement en production : ${s.seulementProduction.length}. Seulement en local : ${s.seulementLocal.length}.`);
    for (const l of s.seulementProduction) console.log('  production > ' + l.slice(0, 200));
    for (const l of s.seulementLocal) console.log('  local      > ' + l.slice(0, 200));
    if (d.seulementReference.length || d.seulementLocal.length || s.seulementProduction.length || s.seulementLocal.length) process.exit(1);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
