// Rapporteur de bilan des tests node:test (lot P0-A.1, ticket 05).
//
//   node --test --test-reporter=spec --test-reporter-destination=stdout \
//               --test-reporter=./devenv/tests/bilan-rapporteur.mjs --test-reporter-destination=stdout ...
//
// Affiche à part les tests réussis, échoués, ignorés et « todo ». Un test
// ignoré n'est jamais une réussite : il fait échouer la commande. Un « todo »
// n'est admis que s'il porte le préfixe « P0-B : » (défaut connu, gardé
// visible pour le lot P0-B) ; tout autre « todo » fait échouer la commande.
//
// SAMPER_BILAN_FICHIER (posé par devenv/scripts/tests-securite.mjs) : le bilan
// y est aussi écrit en JSON, pour l'agréger entre les phases du banc.
// SAMPER_BATTERIE_TRACE (posé par devenv/scripts/batterie.mjs) : trace des tests
// de premier niveau par fichier, phase SAMPER_PHASE_TESTS (trace-rapporteur.mjs).
import fs from 'node:fs';
import { cheminRelatif, premierNiveau, statutNode, tracer } from './trace-rapporteur.mjs';

export default async function* bilan(source) {
  const compte = { reussis: 0, echoues: 0, ignores: [], todo: [], todoInattendus: [] };
  const trace = [];
  for await (const ev of source) {
    if (ev.type !== 'test:pass' && ev.type !== 'test:fail') continue;
    const d = ev.data;
    if (premierNiveau(ev)) trace.push({ phase: process.env.SAMPER_PHASE_TESTS || 'toutes', fichier: cheminRelatif(d.file), nom: d.name, statut: statutNode(ev) });
    if (d.details?.type === 'suite' || d.nesting > 0) continue;
    if (d.skip !== undefined) compte.ignores.push(d.name);
    else if (d.todo !== undefined) (String(d.name).startsWith('P0-B : ') ? compte.todo : compte.todoInattendus).push(d.name);
    else if (ev.type === 'test:pass') compte.reussis += 1;
    else compte.echoues += 1;
  }
  const lignes = [
    '',
    'Bilan (P0-A.1) :',
    `  réussis  ${compte.reussis}`,
    `  échoués  ${compte.echoues}`,
    `  ignorés  ${compte.ignores.length}${compte.ignores.length ? ' : ' + compte.ignores.join(' | ') : ''}`,
    `  todo     ${compte.todo.length}${compte.todo.length ? ' (défauts connus pour P0-B)' : ''}`,
  ];
  if (compte.todoInattendus.length) lignes.push(`  todo hors P0-B ${compte.todoInattendus.length} : ${compte.todoInattendus.join(' | ')}`);
  if (compte.ignores.length || compte.todoInattendus.length) {
    lignes.push('  ÉCHEC : un test ignoré ou un todo hors P0-B ne compte pas comme réussi.');
    process.exitCode = 1;
  }
  if (process.env.SAMPER_BILAN_FICHIER) fs.writeFileSync(process.env.SAMPER_BILAN_FICHIER, JSON.stringify(compte));
  tracer(trace);
  yield lignes.join('\n') + '\n';
}
