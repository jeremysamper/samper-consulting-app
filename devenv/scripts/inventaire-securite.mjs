// Inventaire des fonctions SECURITY DEFINER de la base locale (lot P0-B1-E2, ticket E2-06).
//
//   node devenv/scripts/inventaire-securite.mjs [--json chemin.json] [--avant inventaire-avant.json]
//
// Lecture seule, base locale seulement (psql dans le conteneur, après contrôle
// de l'identité de la base). Relève :
// - les fonctions SECURITY DEFINER du schéma public, avec le droit d'exécution
//   effectif de anon et de authenticated (has_function_privilege : droit direct,
//   par PUBLIC ou par héritage), leur search_path et si ce sont des déclencheurs ;
// - les fonctions du schéma net (pg_net) exécutables par anon ou authenticated,
//   et la version de l'extension (écart connu avec la production, P0-B-18).
// Avec --avant, compare à un inventaire précédent et liste ce qui a été ajouté,
// retiré ou ouvert autrement. Aucune permission n'est corrigée ici.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { psql } from '../tests/outils.mjs';

const REQUETE = `
select json_build_object(
  'public', (select coalesce(json_agg(json_build_object(
      'fonction', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
      'anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
      'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      'declencheur', p.prorettype = 'trigger'::regtype,
      'search_path', coalesce((select c from unnest(p.proconfig) c where c like 'search_path=%'), '')
    ) order by p.proname, pg_get_function_identity_arguments(p.oid)), '[]')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef),
  'net', (select coalesce(json_agg(json_build_object(
      'fonction', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
      'security_definer', p.prosecdef,
      'anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
      'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE')
    ) order by p.proname, pg_get_function_identity_arguments(p.oid)), '[]')
    from pg_proc p where p.pronamespace = (select oid from pg_namespace where nspname = 'net')
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  'pg_net', (select extversion from pg_extension where extname = 'pg_net')
);`;

export function relever() {
  return JSON.parse(psql(REQUETE));
}

/** Comptes de l'inventaire : déclencheurs à part (ils ne s'appellent pas par l'API). */
export function compter(inv) {
  const f = inv.public;
  const appelables = f.filter((x) => !x.declencheur);
  return {
    securityDefiner: f.length,
    anon: f.filter((x) => x.anon).length,
    authenticated: f.filter((x) => x.authenticated).length,
    anonHorsDeclencheurs: appelables.filter((x) => x.anon).length,
    authenticatedHorsDeclencheurs: appelables.filter((x) => x.authenticated).length,
    sansSearchPath: f.filter((x) => !x.search_path).length,
    netOuvertes: inv.net.length,
    pgNet: inv.pg_net,
  };
}

const droits = (x) => `${x.anon ? 'anon' : '-'}/${x.authenticated ? 'authenticated' : '-'}`;

/** Différences entre deux inventaires, fonction par fonction. */
export function comparer(avant, apres) {
  const a = new Map(avant.public.map((x) => [x.fonction, x]));
  const b = new Map(apres.public.map((x) => [x.fonction, x]));
  const ajoutees = [...b.values()].filter((x) => !a.has(x.fonction));
  const retirees = [...a.values()].filter((x) => !b.has(x.fonction));
  const changees = [...b.values()].filter((x) => a.has(x.fonction) && droits(a.get(x.fonction)) !== droits(x))
    .map((x) => ({ fonction: x.fonction, avant: droits(a.get(x.fonction)), apres: droits(x) }));
  const netAvant = new Set(avant.net.map((x) => `${x.fonction} ${droits(x)}`));
  const netApres = new Set(apres.net.map((x) => `${x.fonction} ${droits(x)}`));
  return {
    ajoutees, retirees, changees,
    net: { ajoutees: [...netApres].filter((l) => !netAvant.has(l)), retirees: [...netAvant].filter((l) => !netApres.has(l)) },
    pgNet: avant.pg_net === apres.pg_net ? null : { avant: avant.pg_net, apres: apres.pg_net },
  };
}

function option(nom) {
  const i = process.argv.indexOf(`--${nom}`);
  return i > 0 ? process.argv[i + 1] : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const inv = relever();
    const c = compter(inv);
    const sortie = option('json');
    if (sortie) fs.writeFileSync(sortie, JSON.stringify(inv, null, 2) + '\n');
    console.log(`SECURITY DEFINER (public) : ${c.securityDefiner} fonctions, dont ${c.anon} exécutables par anon et ${c.authenticated} par authenticated.`);
    console.log(`Hors déclencheurs : ${c.anonHorsDeclencheurs} par anon, ${c.authenticatedHorsDeclencheurs} par authenticated. Sans search_path fixé : ${c.sansSearchPath}.`);
    console.log(`pg_net ${c.pgNet} : ${c.netOuvertes} fonctions du schéma net exécutables par anon ou authenticated.`);
    for (const x of inv.public.filter((f) => f.anon)) console.log(`  anon > ${x.fonction}${x.declencheur ? ' (déclencheur)' : ''}`);
    const avant = option('avant');
    if (avant) {
      const d = comparer(JSON.parse(fs.readFileSync(avant, 'utf8')), inv);
      console.log(`Depuis ${path.basename(avant)} : ${d.ajoutees.length} ajoutées, ${d.retirees.length} retirées, ${d.changees.length} aux droits changés.`);
      for (const x of d.ajoutees) console.log(`  + ${x.fonction} ${droits(x)}${x.declencheur ? ' (déclencheur)' : ''}`);
      for (const x of d.retirees) console.log(`  - ${x.fonction} ${droits(x)}`);
      for (const x of d.changees) console.log(`  ~ ${x.fonction} ${x.avant} > ${x.apres}`);
      for (const l of d.net.ajoutees) console.log(`  + net ${l}`);
      for (const l of d.net.retirees) console.log(`  - net ${l}`);
      if (d.pgNet) console.log(`  pg_net ${d.pgNet.avant} > ${d.pgNet.apres}`);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
