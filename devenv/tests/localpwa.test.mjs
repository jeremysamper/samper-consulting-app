// Aperçu PWA local (lot P0-B-E3, E3-02) : garde du mode localpwa,
// devenv/vite-garde-localpwa.mjs, branchée dans vite.config.js.
//
// Les tests résolvent la vraie configuration et lancent le vrai build, sans
// réseau ni base : le build lit seulement .env.localdb (adresse locale).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveConfig } from 'vite';
import { cibleDe, RefusCible, MARQUEUR, fichiersAvecProduction } from '../vite-garde-cible.mjs';
import {
  DOSSIER_LOCALPWA, PORT_APERCU_LOCALPWA, PREFIXE_DISTANT, ETIQUETTE_NAVIGATION,
  equivalentsLocaux, motifsLocalpwa, variablesLocalpwa, verifierSortieLocalpwa, empreintesDuDossier,
} from '../vite-garde-localpwa.mjs';
import { REF_PROD } from '../scripts/garde-local.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONFIG = path.join(RACINE, 'vite.config.js');
const VITE_BIN = path.join(RACINE, 'node_modules', 'vite', 'bin', 'vite.js');
const API_LOCALE = 'http://127.0.0.1:54321';
const SORTIE = path.join(RACINE, DOSSIER_LOCALPWA);
const jeton = (charge) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify(charge)).toString('base64url'), 'signature-factice'].join('.');
const envSansVite = (plus = {}) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITE_') && k !== 'VERCEL')), ...plus });

async function avecVariables(vars, fn) {
  const sauve = Object.fromEntries(Object.keys(process.env).filter((k) => k.startsWith('VITE_') || k === 'VERCEL').map((k) => [k, process.env[k]]));
  for (const k of Object.keys(sauve)) delete process.env[k];
  Object.assign(process.env, vars);
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(process.env)) if (k.startsWith('VITE_') || k === 'VERCEL') delete process.env[k];
    Object.assign(process.env, sauve);
  }
}

const resoudre = (mode, commande, apercu = false, plus = {}) =>
  resolveConfig({ configFile: CONFIG, root: RACINE, logLevel: 'silent', mode, ...plus }, commande, 'production', 'production', apercu);

const ENTREES = [
  { urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/shifts\b/i, handler: 'NetworkFirst', options: { cacheName: 'sb-shifts', expiration: { maxAgeSeconds: 604800 } } },
  { urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/.*/i, handler: 'NetworkFirst', options: { cacheName: 'supabase-cache' } },
  { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i, handler: 'StaleWhileRevalidate', options: { cacheName: 'google-fonts-cache' } },
];

test('localpwa : build et aperçu permis, aucun serveur de développement ; production, démo et localdb inchangés', () => {
  assert.equal(cibleDe({ command: 'build', mode: 'localpwa' }), 'localpwa');
  assert.equal(cibleDe({ command: 'serve', mode: 'localpwa', isPreview: true }), 'localpwa');
  assert.throws(() => cibleDe({ command: 'serve', mode: 'localpwa' }), /localpwa ne sert qu'un build/);
  assert.equal(cibleDe({ command: 'build', mode: 'production' }), null);
  assert.equal(cibleDe({ command: 'build', mode: 'demo' }), 'demo');
  for (const mode of ['production', 'localdb', 'development', undefined]) {
    assert.throws(() => cibleDe({ command: 'serve', mode, isPreview: true }), RefusCible, `aperçu en mode ${mode}`);
  }
});

test('localpwa : chaque cache d\'exécution Supabase reçoit son équivalent local, mêmes options ; les autres ne bougent pas', () => {
  const locaux = equivalentsLocaux(ENTREES, API_LOCALE);
  assert.equal(locaux.length, 2, 'les polices ne reçoivent pas d\'équivalent');
  assert.deepEqual(locaux.map((e) => e.options.cacheName), ['sb-shifts', 'supabase-cache']);
  assert.equal(locaux[0].options, ENTREES[0].options, 'options reprises telles quelles');
  assert.ok(locaux[0].urlPattern.test(`${API_LOCALE}/rest/v1/shifts?select=*`));
  assert.ok(!locaux[0].urlPattern.test(`https://${REF_PROD}.supabase.co/rest/v1/shifts`));
  assert.ok(!locaux[1].urlPattern.test('http://127.0.0.1:5432/rest/v1/x'), 'autre port local refusé');
  assert.equal(locaux[1].urlPattern.flags, 'i');
  assert.ok(ENTREES.every((e) => !e.urlPattern.source.startsWith('^http:')), 'entrées d\'origine intactes');
  assert.ok(ENTREES[0].urlPattern.source.startsWith(PREFIXE_DISTANT));
  assert.throws(() => equivalentsLocaux(ENTREES, `https://${REF_PROD}.supabase.co`), /locale|local/i, 'adresse distante refusée');
});

test('localpwa : le crochet du service worker est inerte hors du mode localpwa et ne laisse rien derrière lui', async () => {
  await avecVariables({}, async () => {
    const options = { workbox: { runtimeCaching: ENTREES } };
    motifsLocalpwa({ mode: 'production', root: RACINE }, options);
    assert.equal(options.workbox.runtimeCaching, ENTREES, 'production : même liste');
    motifsLocalpwa({ mode: 'localpwa', root: RACINE }, options);
    assert.equal(options.workbox.runtimeCaching.length, ENTREES.length + 2);
    motifsLocalpwa({ mode: 'production', root: RACINE }, options);
    assert.equal(options.workbox.runtimeCaching, ENTREES, 'production après localpwa : liste d\'origine');
    motifsLocalpwa({ mode: 'demo', root: RACINE }, options);
    assert.equal(options.workbox.runtimeCaching, ENTREES);
  });
});

test('localpwa : variables de production, de projet distant ou secrètes refusées ; .env.localdb exigé', async () => {
  for (const [nom, valeur] of [
    ['VITE_SUPABASE_URL', `https://${REF_PROD}.supabase.co`],
    ['VITE_AUTRE', 'https://autreprojetabcdefghij.supabase.co'],
    ['VITE_SUPABASE_ANON_KEY', jeton({ role: 'service_role' })],
    ['VITE_PUBLIC', 'https://jouanet.com'],
  ]) {
    await avecVariables({ [nom]: valeur }, async () => {
      assert.throws(() => variablesLocalpwa(RACINE), /Garde|garde/, `${nom} refusée`);
    });
  }
  await avecVariables({}, async () => {
    const v = variablesLocalpwa(RACINE);
    assert.equal(new URL(v.VITE_SUPABASE_URL).hostname, '127.0.0.1');
    const vide = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-localpwa-sans-env-'));
    try {
      assert.throws(() => variablesLocalpwa(vide), /VITE_SUPABASE_URL|adresse/);
    } finally {
      fs.rmSync(vide, { recursive: true, force: true });
    }
  });
  const r = spawnSync(process.execPath, [VITE_BIN, 'build', '--mode', 'localpwa'], { cwd: RACINE, env: envSansVite({ VERCEL: '1' }), encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 1, 'build localpwa sur Vercel');
  assert.match(r.stdout + r.stderr, /ne se construit pas sur Vercel/);
});

test('localpwa : aucun serveur de développement, sortie et adresse d\'aperçu imposées (résolution réelle)', async () => {
  await avecVariables({}, async () => {
    await assert.rejects(resoudre('localpwa', 'serve'), /localpwa ne sert qu'un build/);
    const build = await resoudre('localpwa', 'build', false, { build: { outDir: 'dist-vite' } });
    assert.equal(path.basename(build.build.outDir), DOSSIER_LOCALPWA, '--outDir dist-vite remplacé');
    assert.equal(build.define['import.meta.env.VITE_SUPABASE_URL'], JSON.stringify(variablesLocalpwa(RACINE).VITE_SUPABASE_URL));
    const prod = await resoudre('production', 'build');
    assert.equal(path.basename(prod.build.outDir), 'dist-vite');
    assert.equal(prod.define?.['import.meta.env.VITE_SUPABASE_URL'], undefined, 'production : aucune variable posée');
  });
});

test('localpwa : seul un build localpwa intact et sans adresse de production se sert', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'samper-localpwa-sortie-'));
  try {
    assert.throws(() => verifierSortieLocalpwa(path.join(RACINE, 'dist-vite'), RACINE), /dist-vite n'est pas un build localpwa/);
    assert.throws(() => verifierSortieLocalpwa(path.join(RACINE, 'dist-demo'), RACINE), /dist-demo n'est pas un build localpwa/);
    fs.writeFileSync(path.join(d, 'index.html'), '<html></html>');
    fs.mkdirSync(path.join(d, 'assets'));
    fs.writeFileSync(path.join(d, 'assets', 'a.js'), 'console.log(1)');
    assert.throws(() => verifierSortieLocalpwa(d, RACINE), /marqueur/);
    fs.writeFileSync(path.join(d, MARQUEUR), JSON.stringify({ cible: 'demo', fichiers: empreintesDuDossier(d) }));
    assert.throws(() => verifierSortieLocalpwa(d, RACINE), /marqueur/, 'marqueur de démo');
    fs.writeFileSync(path.join(d, MARQUEUR), JSON.stringify({ cible: 'localpwa', fichiers: empreintesDuDossier(d) }));
    assert.equal(verifierSortieLocalpwa(d, RACINE).cible, 'localpwa');
    fs.writeFileSync(path.join(d, 'assets', 'a.js'), 'console.log(2)');
    assert.throws(() => verifierSortieLocalpwa(d, RACINE), /a changé depuis sa construction.*assets\/a\.js/, 'fichier modifié');
    fs.writeFileSync(path.join(d, 'assets', 'a.js'), 'console.log(1)');
    fs.writeFileSync(path.join(d, 'assets', 'ajout.js'), 'x');
    assert.throws(() => verifierSortieLocalpwa(d, RACINE), /ajout\.js/, 'fichier ajouté');
    fs.rmSync(path.join(d, 'assets', 'ajout.js'));
    fs.rmSync(path.join(d, 'index.html'));
    assert.throws(() => verifierSortieLocalpwa(d, RACINE), /index\.html/, 'fichier retiré');
    fs.writeFileSync(path.join(d, 'index.html'), `<script>fetch('https://${REF_PROD}.supabase.co')</script>`);
    fs.writeFileSync(path.join(d, MARQUEUR), JSON.stringify({ cible: 'localpwa', fichiers: empreintesDuDossier(d) }));
    assert.throws(() => verifierSortieLocalpwa(d, RACINE), /adresse de production/, 'adresse de production, marqueur pourtant à jour');
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

test('localpwa : vrai build, vrai service worker, pile locale seulement, marqueur et manifeste du build', () => {
  const indexProd = path.join(RACINE, 'dist-vite', 'index.html');
  const empreinteProd = () => (fs.existsSync(indexProd) ? fs.readFileSync(indexProd, 'utf8') : 'absent');
  const avant = empreinteProd();
  const r = spawnSync(process.execPath, [VITE_BIN, 'build', '--mode', 'localpwa', '--logLevel', 'warn'], { cwd: RACINE, env: envSansVite(), encoding: 'utf8', timeout: 300_000 });
  assert.equal(r.status, 0, `build localpwa en échec : ${(r.stderr || '').slice(-800)}`);
  assert.doesNotMatch(r.stdout + r.stderr, /identifiant du projet de production reste/);
  assert.equal(empreinteProd(), avant, 'dist-vite modifié par le build localpwa');
  const m = verifierSortieLocalpwa(SORTIE, RACINE);
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: RACINE, encoding: 'utf8' }).stdout.trim();
  assert.equal(m.commit, head);
  assert.equal(m.api, API_LOCALE);
  assert.deepEqual(fichiersAvecProduction(SORTIE), []);
  const sw = fs.readFileSync(path.join(SORTIE, 'sw.js'), 'utf8');
  const routes = sw.match(/registerRoute\(/g) || [];
  const locales = sw.match(/registerRoute\(\/\^http:\\\/\\\/127\\\.0\\\.0\\\.1:54321\\\//g) || [];
  assert.equal(locales.length, 8, 'huit caches d\'exécution locaux');
  assert.equal(routes.length, 18, 'routes de la production (dix) et huit équivalents locaux');
  assert.match(sw, /SKIP_WAITING/, 'activation au geste (mode prompt) gardée');
  assert.doesNotMatch(sw, /clientsClaim/);
  assert.match(sw, /cleanupOutdatedCaches\(\)/);
  assert.match(sw, /importScripts\("\/push-sw\.js"\)/);
  const page = fs.readFileSync(path.join(SORTIE, 'vite-index.html'), 'utf8');
  assert.ok(page.includes(`[${ETIQUETTE_NAVIGATION}]`), 'script de navigation de la garde');
  assert.ok(fs.readFileSync(path.join(SORTIE, 'widget-table.js'), 'utf8').includes(`http://127.0.0.1:${PORT_APERCU_LOCALPWA}`), 'public/ réécrit vers l\'origine locale');
});

test('localpwa : l\'aperçu sert 127.0.0.1:4177 seulement, avec la politique locale sur chaque réponse, sw.js compris', async () => {
  verifierSortieLocalpwa(SORTIE, RACINE);
  const p = spawn(process.execPath, [VITE_BIN, 'preview', '--mode', 'localpwa', '--host', '0.0.0.0', '--port', '9999'], { cwd: RACINE, env: envSansVite(), stdio: ['ignore', 'pipe', 'pipe'] });
  let journal = '';
  p.stdout.on('data', (x) => { journal += x; });
  p.stderr.on('data', (x) => { journal += x; });
  const base = `http://127.0.0.1:${PORT_APERCU_LOCALPWA}`;
  try {
    const debut = Date.now();
    let pret = false;
    while (!pret && Date.now() - debut < 60_000) {
      try { pret = (await fetch(`${base}/`)).ok; } catch { await new Promise((ok) => { setTimeout(ok, 300); }); }
    }
    assert.ok(pret, `aperçu non démarré : ${journal.slice(-400)}`);
    const workbox = fs.readdirSync(SORTIE).find((f) => /^workbox-.*\.js$/.test(f));
    for (const chemin of ['/sw.js', '/vite-index.html', `/${workbox}`]) {
      const r = await fetch(base + chemin);
      assert.equal(r.status, 200, chemin);
      const csp = r.headers.get('content-security-policy') || '';
      assert.match(csp, /connect-src 'self' http:\/\/127\.0\.0\.1:54321 ws:\/\/127\.0\.0\.1:54321(;|$)/, `${chemin} : connect-src`);
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'(;|$)/);
      assert.doesNotMatch(csp, /supabase\.co|jouanet|https:/, `${chemin} : aucun hôte distant`);
    }
    assert.equal((await fetch(`${base}/${MARQUEUR}`)).status, 404, 'marqueur jamais servi');
    assert.doesNotMatch(journal, /Network:/, 'aucune écoute sur le réseau');
  } finally {
    p.kill();
  }
});
