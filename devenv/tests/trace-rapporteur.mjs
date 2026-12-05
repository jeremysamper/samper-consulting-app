// Trace des tests pour la batterie (B1-QA, QA-B10).
//
// SAMPER_BATTERIE_TRACE (posé par devenv/scripts/batterie.mjs) : chaque test de
// premier niveau y ajoute une ligne JSON { phase, fichier, nom, statut }, à la fin
// de la commande. Sans cette variable, rien n'est écrit et rien n'est affiché.
//
// - Rapporteur node:test pour test:unit, ajouté par la batterie seulement
//   (NODE_OPTIONS de cette commande) : phase « unit ».
// - tracer() sert aussi aux rapporteurs de bilan existants : devenv/tests/bilan-rapporteur.mjs
//   (phases « comportement » et « schema » de test:rls) et e2e/bilan-rapporteur.mjs
//   (phases « e2e » et « pwa »).
//
// statut : reussi, echoue, ignore ou todo. Un fichier attendu sans aucun test
// exécuté dans sa phase fait échouer la batterie, même si la commande a réussi.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NL = String.fromCharCode(10);

/** Chemin du fichier de test relatif à la racine du dépôt, en barres obliques. */
export function cheminRelatif(fichier) {
  if (!fichier) return '(inconnu)';
  const absolu = String(fichier).startsWith('file:') ? fileURLToPath(fichier) : String(fichier);
  return path.relative(RACINE, absolu).split(path.sep).join('/');
}

/** Ajoute les lignes de trace, si la batterie l'a demandé. */
export function tracer(lignes) {
  const cible = process.env.SAMPER_BATTERIE_TRACE;
  if (!cible || !lignes.length) return;
  fs.appendFileSync(cible, lignes.map((l) => JSON.stringify(l)).join(NL) + NL);
}

/**
 * Statut d'un événement node:test de premier niveau (test:pass ou test:fail).
 * Un fichier qui ne déclare aucun test dans la phase est rapporté par node:test
 * comme un élément au nom du fichier : « fichier » s'il réussit (aucun test
 * exécuté), « echoue » s'il échoue (fichier qui ne se charge pas).
 */
export function statutNode(ev) {
  const d = ev.data;
  if (String(d.name).split('\\').join('/') === cheminRelatif(d.file)) return ev.type === 'test:pass' ? 'fichier' : 'echoue';
  if (d.skip !== undefined) return 'ignore';
  if (d.todo !== undefined) return 'todo';
  return ev.type === 'test:pass' ? 'reussi' : 'echoue';
}

/**
 * Vrai pour un élément de premier niveau : un test, ou une suite comptée comme un
 * seul élément (un fichier écrit tout en describe compte donc aussi).
 */
export function premierNiveau(ev) {
  return (ev.type === 'test:pass' || ev.type === 'test:fail') && ev.data.nesting === 0;
}

export default async function* trace(source) {
  const lignes = [];
  for await (const ev of source) {
    if (!premierNiveau(ev)) continue;
    lignes.push({ phase: 'unit', fichier: cheminRelatif(ev.data.file), nom: ev.data.name, statut: statutNode(ev) });
  }
  tracer(lignes);
  yield '';
}
