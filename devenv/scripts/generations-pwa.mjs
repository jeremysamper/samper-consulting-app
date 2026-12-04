// Générations de clients PWA construites en local (lot P0-B-E3, section 9).
//
//   node devenv/scripts/generations-pwa.mjs              construit V0, V1 et V2
//   node devenv/scripts/generations-pwa.mjs --nettoyer   retire les worktrees
//
// V0 = 1603b15e (avant le moteur de planning atomique), V1 = 8070a382 (moteur,
// sans E3), V2 = le dossier courant. V0 et V1 sont leurs vrais sources, dans un
// worktree détaché (aucune branche créée), construits avec la cible locale de
// V2 posée par-dessus : vite.config.js et les gardes devenv/vite-garde-*.mjs.
// Rien n'est téléchargé : node_modules est celui du dossier courant (lien),
// seulement si package-lock.json est identique au commit construit.
// Chaque build passe par la garde localpwa : marqueur, manifeste sha256, aucune
// adresse de production. Le résumé est écrit dans generations.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DOSSIER_LOCALPWA, verifierSortieLocalpwa } from '../vite-garde-localpwa.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DOSSIER_GENERATIONS = process.env.SAMPER_GENERATIONS_PWA || path.join(os.tmpdir(), 'samper-generations-pwa');
export const GENERATIONS = [
  { nom: 'V0', commit: '1603b15e', role: 'avant le moteur de planning atomique' },
  { nom: 'V1', commit: '8070a382', role: 'moteur de planning atomique, sans E3' },
];
const SURCOUCHE = [
  'vite.config.js',
  'devenv/vite-garde-cible.mjs',
  'devenv/vite-garde-localdb.mjs',
  'devenv/vite-garde-localpwa.mjs',
  'devenv/scripts/garde-local.mjs',
  '.env.localdb',
];

const git = (args, cwd = RACINE) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const envSansVite = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITE_') && k !== 'VERCEL'));

function construire(racine) {
  const r = spawnSync(process.execPath, [path.join(racine, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'localpwa', '--logLevel', 'warn'], {
    cwd: racine, env: envSansVite(), encoding: 'utf8', timeout: 600_000,
  });
  if (r.status !== 0) throw new Error(`build localpwa en échec dans ${racine} :\n${(r.stderr || r.stdout || '').slice(-1500)}`);
  return verifierSortieLocalpwa(path.join(racine, DOSSIER_LOCALPWA), racine);
}

function entree(racine) {
  const page = fs.readFileSync(path.join(racine, DOSSIER_LOCALPWA, 'vite-index.html'), 'utf8');
  const m = page.match(/<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/);
  if (!m) throw new Error(`entrée introuvable dans ${racine}`);
  return m[1];
}

// Retire le lien node_modules du worktree avant tout retrait : rien ne doit
// suivre la jonction jusqu'au node_modules du dossier courant.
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

function preparer({ nom, commit }) {
  const complet = git(['rev-parse', `${commit}^{commit}`]);
  if (git(['diff', '--name-only', complet, 'HEAD', '--', 'package-lock.json'])) {
    throw new Error(`${nom} : package-lock.json diffère de ${commit} ; node_modules ne peut pas être partagé. Construire ce commit à part (npm ci).`);
  }
  const dossier = path.join(DOSSIER_GENERATIONS, nom);
  if (fs.existsSync(dossier)) {
    retirerWorktree(dossier);
  }
  fs.mkdirSync(DOSSIER_GENERATIONS, { recursive: true });
  git(['worktree', 'add', '--detach', dossier, complet]);
  for (const rel of SURCOUCHE) {
    const source = path.join(RACINE, rel);
    if (!fs.existsSync(source)) throw new Error(`surcouche absente : ${rel}`);
    fs.mkdirSync(path.dirname(path.join(dossier, rel)), { recursive: true });
    fs.copyFileSync(source, path.join(dossier, rel));
  }
  fs.symlinkSync(path.join(RACINE, 'node_modules'), path.join(dossier, 'node_modules'), 'junction');
  return { dossier, complet };
}

export function lireGenerations() {
  const f = path.join(DOSSIER_GENERATIONS, 'generations.json');
  if (!fs.existsSync(f)) throw new Error(`générations absentes (${f}) : lancer « node devenv/scripts/generations-pwa.mjs ».`);
  const g = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const v of Object.values(g)) verifierSortieLocalpwa(path.join(v.racine, DOSSIER_LOCALPWA), v.racine);
  return g;
}

function nettoyer() {
  for (const { nom } of GENERATIONS) {
    const dossier = path.join(DOSSIER_GENERATIONS, nom);
    if (fs.existsSync(dossier)) retirerWorktree(dossier);
  }
  git(['worktree', 'prune']);
  fs.rmSync(path.join(DOSSIER_GENERATIONS, 'generations.json'), { force: true });
  console.log('worktrees des générations retirés');
}

function principal() {
  if (process.argv.includes('--nettoyer')) return nettoyer();
  const resume = {};
  for (const g of GENERATIONS) {
    const { dossier, complet } = preparer(g);
    const m = construire(dossier);
    resume[g.nom] = { commit: complet, role: g.role, racine: dossier, entree: entree(dossier), fichiers: Object.keys(m.fichiers).length };
    console.log(`${g.nom} ${complet.slice(0, 8)} construit (${resume[g.nom].fichiers} fichiers, entrée ${resume[g.nom].entree})`);
  }
  const m2 = construire(RACINE);
  resume.V2 = { commit: git(['rev-parse', 'HEAD']), role: 'dossier courant (E3)', sale: m2.sale, racine: RACINE, entree: entree(RACINE), fichiers: Object.keys(m2.fichiers).length };
  console.log(`V2 ${resume.V2.commit.slice(0, 8)} construit (${resume.V2.fichiers} fichiers, entrée ${resume.V2.entree})`);
  const entrees = new Set(Object.values(resume).map((v) => v.entree));
  if (entrees.size !== Object.keys(resume).length) console.warn('attention : deux générations ont la même entrée');
  fs.writeFileSync(path.join(DOSSIER_GENERATIONS, 'generations.json'), JSON.stringify(resume, null, 2) + '\n');
  return undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    principal();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
