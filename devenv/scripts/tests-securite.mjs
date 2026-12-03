// Banc des tests de la base locale en trois phases (lot P0-B-04-PRE).
//
//   node devenv/scripts/tests-securite.mjs        (appelé par npm run test:rls)
//
// 1. Comportement : tous les fichiers devenv/tests/*.test.mjs en parallèle,
//    sans aucun test qui change le schéma partagé (SAMPER_PHASE_TESTS=comportement).
//    Les tests de concurrence métier voulue (deux sessions sur les mêmes lignes)
//    restent ici : ils écrivent des données, pas le schéma. Les fonctions de
//    session (pg_temp) aussi : elles ne verrouillent aucun objet partagé.
// 2. Schéma : les fichiers qui déclarent des tests par testSchema (rejeu,
//    application et retour arrière de migrations, objets créés puis retirés,
//    DDL refusé), un fichier à la fois (--test-concurrency=1), sans aucun test
//    comportemental en même temps (SAMPER_PHASE_TESTS=schema).
// 3. Intégrité : le schéma final de la base locale est comparé au snapshot et
//    au manifeste (comparer-schema.mjs). Un test qui aurait laissé un objet, un
//    droit ou une migration à moitié rejouée fait échouer la commande.
//
// Aucun test n'est relancé. Les verrous mortels sont comptés dans le journal du
// conteneur Postgres depuis le début de la commande et dans la sortie des
// tests : un seul fait échouer la commande, même si le test qui l'a reçu l'a
// traité comme un refus attendu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONTENEUR_DB } from './garde-local.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOSSIER_TESTS = path.join(RACINE, 'devenv', 'tests');
const VERROU_MORTEL = /deadlock detected/gi;
const OPTIONS_NODE = [
  '--import', './devenv/scripts/reseau-local.mjs', '--test',
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=./devenv/tests/bilan-rapporteur.mjs', '--test-reporter-destination=stdout',
];

const secondes = (ms) => `${(ms / 1000).toFixed(1)} s`;
const compter = (texte) => (texte.match(VERROU_MORTEL) || []).length;

function lancer(args, env = {}) {
  return new Promise((resolve) => {
    const debut = Date.now();
    const enfant = spawn(process.execPath, args, { cwd: RACINE, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let sortie = '';
    enfant.stdout.on('data', (b) => { process.stdout.write(b); sortie += b; });
    enfant.stderr.on('data', (b) => { process.stderr.write(b); sortie += b; });
    enfant.on('close', (code) => resolve({ code, sortie, dureeMs: Date.now() - debut }));
  });
}

async function phaseTests(nom, fichiers, extra) {
  const fichierBilan = path.join(os.tmpdir(), `samper-bilan-${process.pid}-${nom}.json`);
  fs.rmSync(fichierBilan, { force: true });
  console.log(`\n=== Phase ${nom} : ${fichiers.length} fichier(s)${extra.length ? ', un à la fois' : ', en parallèle'} ===\n`);
  const r = await lancer([...OPTIONS_NODE, ...extra, ...fichiers], { SAMPER_PHASE_TESTS: nom, SAMPER_BILAN_FICHIER: fichierBilan });
  let bilan = null;
  try { bilan = JSON.parse(fs.readFileSync(fichierBilan, 'utf8')); } catch { /* bilan absent : la phase a échoué avant la fin */ }
  fs.rmSync(fichierBilan, { force: true });
  return { nom, fichiers: fichiers.length, ...r, bilan, verrous: compter(r.sortie) };
}

function verrousServeur(depuis) {
  const r = spawnSync('docker', ['logs', '--since', depuis, CONTENEUR_DB], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`journal du conteneur ${CONTENEUR_DB} illisible : ${(r.stderr || '').trim()}`);
  return compter(`${r.stdout}\n${r.stderr}`);
}

const debut = Date.now();
// Une seconde de marge contre l'écart d'horloge avec la machine de Docker :
// compter un verrou de trop fait échouer, en oublier un ne le ferait pas.
const depuis = new Date(debut - 1000).toISOString();
const tous = fs.readdirSync(DOSSIER_TESTS).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `devenv/tests/${f}`);
const avecSchema = tous.filter((f) => fs.readFileSync(path.join(RACINE, f), 'utf8').includes('testSchema('));

const comportement = await phaseTests('comportement', tous, []);
const schema = await phaseTests('schema', avecSchema, ['--test-concurrency=1']);
console.log('\n=== Phase intégrité : schéma final contre snapshot et manifeste ===\n');
const integrite = await lancer([path.join('devenv', 'scripts', 'comparer-schema.mjs')]);
const serveur = verrousServeur(depuis);

const phases = [comportement, schema];
const somme = (cle) => phases.reduce((n, p) => n + (p.bilan ? (Array.isArray(p.bilan[cle]) ? p.bilan[cle].length : p.bilan[cle]) : 0), 0);
const total = { reussis: somme('reussis'), echoues: somme('echoues'), ignores: somme('ignores'), todo: somme('todo'), todoInattendus: somme('todoInattendus') };
const verrousSortie = phases.reduce((n, p) => n + p.verrous, 0) + compter(integrite.sortie);
const ligne = (p) => `  ${p.nom.padEnd(12)} ${String(p.fichiers).padStart(2)} fichier(s), ${secondes(p.dureeMs).padStart(7)}, ${p.bilan ? `réussis ${p.bilan.reussis}, échoués ${p.bilan.echoues}, ignorés ${p.bilan.ignores.length}, todo ${p.bilan.todo.length}` : 'bilan absent'}, code ${p.code}`;
const echecs = [
  ...phases.filter((p) => p.code !== 0 || !p.bilan).map((p) => `phase ${p.nom} en échec`),
  ...(total.echoues ? [`${total.echoues} test(s) échoué(s)`] : []),
  ...(total.ignores ? [`${total.ignores} test(s) ignoré(s)`] : []),
  ...(total.todoInattendus ? [`${total.todoInattendus} todo hors P0-B`] : []),
  ...(serveur || verrousSortie ? [`verrous mortels : ${serveur} au journal du serveur, ${verrousSortie} dans la sortie`] : []),
  ...(integrite.code !== 0 ? ['schéma final non conforme au snapshot et au manifeste'] : []),
];
console.log([
  '',
  'Bilan du banc (P0-B-04-PRE) :',
  ...phases.map(ligne),
  `  intégrité    schéma final ${integrite.code === 0 ? 'conforme' : 'NON CONFORME'}, ${secondes(integrite.dureeMs)}`,
  `  total        réussis ${total.reussis}, échoués ${total.echoues}, ignorés ${total.ignores}, todo ${total.todo}${total.todoInattendus ? `, todo hors P0-B ${total.todoInattendus}` : ''}`,
  `  verrous mortels : ${serveur} au journal du serveur, ${verrousSortie} dans la sortie des tests`,
  `  durée totale ${secondes(Date.now() - debut)}`,
  echecs.length ? `  ÉCHEC : ${echecs.join(' ; ')}.` : '  Réussite : aucune relance, aucun verrou mortel, schéma final conforme.',
  '',
].join('\n'));
process.exit(echecs.length ? 1 : 0);
