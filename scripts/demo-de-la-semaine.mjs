// ─────────────────────────────────────────────────────────────────────────────
// La démo publique (/demo) change une fois par semaine (demande de Jérémy,
// 26.12.2026). Avant, elle suivait chaque mise en ligne : 47 le 24 décembre.
//
// Ce script suit `vite build` pendant une mise en ligne de production
// (vercel.json, buildCommand). Il reprend la version de main du lundi à 4 h,
// heure suisse, la construit à part, puis remplace la démo du jour :
//   dist-vite/demo.html       la page de la semaine
//   dist-vite/demo-semaine/   ses fichiers, sans mélange avec ceux de l'app
//
// L'application n'est jamais concernée : au moindre échec, la démo du jour
// reste en place et la mise en ligne continue. Le résultat est gardé dans
// node_modules/.cache, que Vercel conserve d'une construction à l'autre.
//
// Pour avancer la démo sans attendre lundi : mettre l'heure voulue dans
// `auPlusTot` (demo-de-la-semaine.json).
//
// Ailleurs (poste local, aperçu d'une branche) il ne fait rien : la démo montre
// le travail en cours. `--essai` le joue quand même.
// ─────────────────────────────────────────────────────────────────────────────

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPOT = 'https://github.com/jeremysamper/samper-consulting-app.git';
const TRAVAIL = path.join(RACINE, '.demo-semaine');
const CACHE = path.join(RACINE, 'node_modules', '.cache', 'demo-semaine');
const DOSSIER = 'demo-semaine';
const HEURE = 4;

// L'heure de Zurich d'un instant : jour de la semaine (lundi = 1) et date.
function aZurich(instant) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Zurich', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(instant).map((x) => [x.type, x.value]));
  return {
    rang: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1,
    a: Number(p.year), m: Number(p.month), j: Number(p.day), h: Number(p.hour), min: Number(p.minute),
  };
}

// Le dernier lundi à 4 h, heure suisse, déjà passé.
export function dernierLundi(maintenant = new Date()) {
  const z = aZurich(maintenant);
  const recul = (z.rang - 1) + (z.rang === 1 && z.h < HEURE ? 7 : 0);
  const minuit = Date.UTC(z.a, z.m - 1, z.j - recul, HEURE);
  // Décalage suisse ce jour-là : une ou deux heures d'avance.
  for (const avance of [1, 2]) {
    const essai = new Date(minuit - avance * 3600000);
    if (aZurich(essai).h === HEURE) return essai;
  }
  return new Date(minuit - 3600000);
}

// La démo montre la version du lundi, ou une plus récente demandée à la main.
// Une date demandée dans le futur attend son heure.
export function momentDeLaDemo(maintenant, auPlusTot) {
  const lundi = dernierLundi(maintenant);
  const demande = new Date(auPlusTot || NaN);
  return demande > lundi && demande <= maintenant ? demande : lundi;
}

export function doitTourner(env, args) {
  return args.includes('--essai') || env.VERCEL_ENV === 'production';
}

function lancer(commande, args, { cwd, secondes, env }) {
  const r = spawnSync(commande, args, { cwd, env: env || process.env, timeout: secondes * 1000, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${path.basename(commande)} ${args[0]} : ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' ')}`);
  return r.stdout.trim();
}

const effacer = (chemin) => fs.rmSync(chemin, { recursive: true, force: true, maxRetries: 3 });

// La construction de la version de la semaine, dans son propre dossier : ses
// sources, sa configuration, les dépendances du dossier parent.
async function construire(source) {
  const { build, loadConfigFromFile } = await import('vite');
  const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' }, path.join(source, 'vite.config.js'), source);
  await build({
    ...config,
    configFile: false,
    root: source,
    publicDir: false,
    logLevel: 'warn',
    build: {
      ...config.build,
      outDir: path.join(source, 'dist-vite'),
      assetsDir: DOSSIER,
      rollupOptions: { ...config.build.rollupOptions, input: { demo: path.join(source, 'demo.html') } },
    },
  });
}

function preparer(moment) {
  effacer(TRAVAIL);
  // Historique seul (quelques Mo), puis les seuls fichiers dont la démo a besoin.
  lancer('git', ['clone', '-q', '--filter=blob:none', '--no-checkout', '--single-branch', '--branch', 'main', DEPOT, TRAVAIL], { cwd: RACINE, secondes: 60 });
  const version = lancer('git', ['rev-list', '-1', '--first-parent', `--before=${moment.toISOString()}`, 'HEAD'], { cwd: TRAVAIL, secondes: 20 });
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error('aucune version avant cette date');
  return version;
}

function rangement(version) {
  const verrou = fs.readFileSync(path.join(RACINE, 'package-lock.json'));
  const outil = fs.readFileSync(fileURLToPath(import.meta.url));
  return path.join(CACHE, `${version.slice(0, 12)}-${crypto.createHash('sha256').update(verrou).update(outil).digest('hex').slice(0, 12)}`);
}

function fabriquer(version, moment, garde) {
  lancer('git', ['sparse-checkout', 'set', '--no-cone', '/*.html', '/*.js', '/*.json', '/src/', '/supabase/functions/'], { cwd: TRAVAIL, secondes: 20 });
  lancer('git', ['checkout', '-q', '--detach', version], { cwd: TRAVAIL, secondes: 90 });
  lancer(process.execPath, [fileURLToPath(import.meta.url), '--construire', TRAVAIL], {
    cwd: TRAVAIL, secondes: 240, env: { ...process.env, NODE_ENV: 'production' },
  });
  const sortie = path.join(TRAVAIL, 'dist-vite');
  const page = fs.readFileSync(path.join(sortie, 'demo.html'), 'utf8');
  if (!page.includes(`/${DOSSIER}/`)) throw new Error('la page construite ne lit pas ses fichiers');
  const marquee = page.replace('</head>', `  <meta name="demo-version" content="${version.slice(0, 8)} ${moment.toISOString().slice(0, 10)}" />\n  </head>`);
  effacer(CACHE);
  fs.mkdirSync(garde, { recursive: true });
  fs.cpSync(path.join(sortie, DOSSIER), path.join(garde, DOSSIER), { recursive: true });
  // En dernier : sa présence dit que le rangement est complet.
  fs.writeFileSync(path.join(garde, 'demo.html'), marquee);
}

function poser(garde, dist) {
  effacer(path.join(dist, DOSSIER));
  fs.cpSync(path.join(garde, DOSSIER), path.join(dist, DOSSIER), { recursive: true });
  fs.copyFileSync(path.join(garde, 'demo.html'), path.join(dist, 'demo.html'));
}

function principal() {
  const dist = path.join(RACINE, 'dist-vite');
  if (!doitTourner(process.env, process.argv)) { console.log('Démo de la semaine : rien à faire hors de la production.'); return; }
  try {
    const { auPlusTot } = JSON.parse(fs.readFileSync(path.join(RACINE, 'scripts', 'demo-de-la-semaine.json'), 'utf8'));
    const moment = momentDeLaDemo(new Date(), auPlusTot);
    const version = preparer(moment);
    const garde = rangement(version);
    const deja = fs.existsSync(path.join(garde, 'demo.html'));
    if (!deja) fabriquer(version, moment, garde);
    poser(garde, dist);
    console.log(`Démo de la semaine : version ${version.slice(0, 8)} du ${moment.toISOString()}${deja ? ', déjà construite' : ''}.`);
  } catch (err) {
    console.warn(`Démo de la semaine : gardée à la version du jour. ${err.message}`);
  } finally {
    try { effacer(TRAVAIL); } catch { /* le dossier est ignoré par git */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--construire') await construire(process.argv[3]);
  else principal();
}
