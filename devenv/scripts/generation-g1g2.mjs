// Génération VP : le front de production actuel (origin/main local, 6dcc042a), construit en
// localpwa pour l'état S0 de G1 et G2 (M1 à M5 posées, aucun front de la chaîne).
//
//   node devenv/scripts/generation-g1g2.mjs
//   node devenv/scripts/generation-g1g2.mjs --ref=6960e9b2 --nom=VL   (QA-L-d, PV-24 : front en ligne)
//
// --ref et --nom (QA-L-d) : un autre commit de origin/main local, rangé sous un autre nom ;
// sans eux, VP et 6dcc042a comme en QA-L-a. Tout autre argument est refusé avant tout geste.
//
// Même montage que les générations V0 et V1 (generations-pwa.mjs) : worktree détaché, aucune
// branche créée, surcouche locale de V2 (vite.config.js et gardes devenv) posée par-dessus,
// node_modules du dossier courant en lien. package-lock.json diffère de 6dcc042a : le lien n'est
// accepté que si l'écart n'est fait que de lignes ajoutées (outillage de test, @playwright/test),
// et si les dépendances de package.json sont identiques. Rien n'est téléchargé. L'entrée VP est
// ajoutée à generations.json (dossier temporaire, non versionné).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DOSSIER_GENERATIONS } from './generations-pwa.mjs';
import { DOSSIER_LOCALPWA, verifierSortieLocalpwa } from '../vite-garde-localpwa.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ARGS = process.argv.slice(2);
const inconnus = ARGS.filter((a) => !/^--(ref|nom)=[A-Za-z0-9]+$/.test(a));
if (inconnus.length) { console.error(`argument refusé : ${inconnus.join(' ')}`); process.exit(2); }
const option = (cle) => ARGS.find((a) => a.startsWith(`--${cle}=`))?.slice(cle.length + 3);
const REF = option('ref') || '6dcc042a';
const NOM = option('nom') || 'VP';
const NL = String.fromCharCode(10);
const SURCOUCHE = [
  'vite.config.js',
  'devenv/vite-garde-cible.mjs',
  'devenv/vite-garde-localdb.mjs',
  'devenv/vite-garde-localpwa.mjs',
  'devenv/scripts/garde-local.mjs',
  '.env.localdb',
];

const git = (args) => execFileSync('git', args, { cwd: RACINE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim();
const envSansVite = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITE_') && k !== 'VERCEL'));

function verifierDependances(commit) {
  const ecart = git(['diff', '--unified=0', commit, 'HEAD', '--', 'package-lock.json']).split(NL)
    .filter((l) => (l.startsWith('-') || l.startsWith('+')) && !l.startsWith('---') && !l.startsWith('+++'));
  const retirees = ecart.filter((l) => l.startsWith('-'));
  if (retirees.length) throw new Error(`package-lock.json : ${retirees.length} ligne(s) retirée(s) depuis ${REF} ; node_modules ne peut pas être partagé.`);
  if (!ecart.some((l) => l.includes('node_modules/@playwright/test'))) throw new Error('package-lock.json : écart inattendu (attendu : @playwright/test seul).');
  const avant = JSON.parse(git(['show', `${commit}:package.json`]));
  const apres = JSON.parse(fs.readFileSync(path.join(RACINE, 'package.json'), 'utf8'));
  if (JSON.stringify(avant.dependencies) !== JSON.stringify(apres.dependencies)) throw new Error(`package.json : dépendances différentes de celles de ${REF}.`);
  const devAvant = { ...avant.devDependencies };
  const devApres = { ...apres.devDependencies };
  delete devApres['@playwright/test'];
  if (JSON.stringify(devAvant) !== JSON.stringify(devApres)) throw new Error(`package.json : dépendances de développement différentes de celles de ${REF} (hors @playwright/test).`);
  return ecart.length;
}

function retirerWorktree(dossier) {
  const lien = path.join(dossier, 'node_modules');
  let st = null;
  try { st = fs.lstatSync(lien); } catch { /* absent */ }
  if (st) {
    if (!st.isSymbolicLink()) throw new Error(`${lien} n'est pas un lien : retrait refusé, à examiner à la main.`);
    fs.unlinkSync(lien);
  }
  git(['worktree', 'remove', '--force', dossier]);
}

function principal() {
  const commit = git(['rev-parse', `${REF}^{commit}`]);
  const lignes = verifierDependances(commit);
  const dossier = path.join(DOSSIER_GENERATIONS, NOM);
  if (fs.existsSync(dossier)) retirerWorktree(dossier);
  fs.mkdirSync(DOSSIER_GENERATIONS, { recursive: true });
  git(['worktree', 'add', '--detach', dossier, commit]);
  for (const rel of SURCOUCHE) {
    const source = path.join(RACINE, rel);
    if (!fs.existsSync(source)) throw new Error(`surcouche absente : ${rel}`);
    fs.mkdirSync(path.dirname(path.join(dossier, rel)), { recursive: true });
    fs.copyFileSync(source, path.join(dossier, rel));
  }
  fs.symlinkSync(path.join(RACINE, 'node_modules'), path.join(dossier, 'node_modules'), 'junction');
  const r = spawnSync(process.execPath, [path.join(dossier, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'localpwa', '--logLevel', 'warn'], {
    cwd: dossier, env: envSansVite(), encoding: 'utf8', timeout: 600_000,
  });
  if (r.status !== 0) throw new Error(`build localpwa en échec :${NL}${(r.stderr || r.stdout || '').slice(-1500)}`);
  const m = verifierSortieLocalpwa(path.join(dossier, DOSSIER_LOCALPWA), dossier);
  const page = fs.readFileSync(path.join(dossier, DOSSIER_LOCALPWA, 'vite-index.html'), 'utf8');
  const entree = page.match(/<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/)?.[1];
  if (!entree) throw new Error(`entrée introuvable dans le build ${NOM}`);
  const fichier = path.join(DOSSIER_GENERATIONS, 'generations.json');
  const resume = fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, 'utf8')) : {};
  resume[NOM] = { commit, role: NOM === 'VP' ? 'front de production actuel (origin/main local), état S0 de G1 et G2' : `origin/main local ${REF} (${NOM})`, racine: dossier, entree, fichiers: Object.keys(m.fichiers).length };
  fs.writeFileSync(fichier, JSON.stringify(resume, null, 2) + NL);
  console.log(`${NOM} ${commit.slice(0, 8)} construit (${resume[NOM].fichiers} fichiers, entrée ${entree}) ; package-lock : ${lignes} ligne(s) ajoutée(s), aucune retirée.`);
}

try {
  principal();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
