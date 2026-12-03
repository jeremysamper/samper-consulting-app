// Garde de cible de Vite (lot P0-B1-E1, décision D04 de l'architecte) :
// devenv/vite-garde-cible.mjs, branchée en tête de vite.config.js.
//
// Ces tests résolvent la vraie configuration (vite.config.js), lancent vite.js
// directement comme le font certaines entrées de .claude/launch.json, et
// servent la démo et la base locale sur un port pris au hasard, sans écouter
// sur les ports de travail (5175, 5176, 4176). Aucune requête ne quitte la
// machine. Les variables VITE_ du terminal sont retirées pendant chaque test,
// puis remises.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer, resolveConfig, preview } from 'vite';
import {
  cibleDe, fautesVariables, contientProduction, verifierSortieDemo, RefusCible,
  MARQUEUR, ADRESSE_MORTE, PORT_DEMO, PORT_APERCU_DEMO, DOSSIER_DEMO, SW_AUTODESTRUCTION, politiqueDemo,
} from '../vite-garde-cible.mjs';
import { REF_PROD } from '../scripts/garde-local.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONFIG = path.join(RACINE, 'vite.config.js');
const VITE_BIN = path.join(RACINE, 'node_modules', 'vite', 'bin', 'vite.js');
const URL_PROD = `https://${REF_PROD}.supabase.co`;
const AUTRE_PROJET = 'https://autreprojetabcdefghij.supabase.co';
const jeton = (charge) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify(charge)).toString('base64url'), 'signature-factice'].join('.');

/** Exécute fn sans aucune variable VITE_ du terminal, avec seulement celles données, puis remet l'état. */
async function avecVariables(vars, fn) {
  const sauve = Object.fromEntries(Object.keys(process.env).filter((k) => k.startsWith('VITE_')).map((k) => [k, process.env[k]]));
  for (const k of Object.keys(sauve)) delete process.env[k];
  Object.assign(process.env, vars);
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(process.env)) if (k.startsWith('VITE_')) delete process.env[k];
    Object.assign(process.env, sauve);
  }
}

const envSansVite = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITE_')));
const resoudre = (mode, commande = 'serve', plus = {}, apercu = false) =>
  resolveConfig({ configFile: CONFIG, root: RACINE, logLevel: 'silent', ...(mode ? { mode } : {}), ...plus }, commande, 'development', 'development', apercu);

/** Serveur Vite (dev) servi par un serveur http sur un port pris au hasard. */
async function servir(mode) {
  const vite = await createServer({ configFile: CONFIG, root: RACINE, mode, logLevel: 'silent', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, watch: null } });
  const serveur = http.createServer(vite.middlewares);
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${serveur.address().port}`;
  return { base, fermer: async () => { await new Promise((ok) => serveur.close(ok)); await vite.close(); } };
}

const lire = async (base, chemin) => {
  const r = await fetch(base + chemin, { redirect: 'manual' });
  return { statut: r.status, entetes: r.headers, corps: await r.text() };
};

function dossierTemporaire(nom) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `samper-cible-${nom}-`));
}

test('cible : seuls les modes localdb et demo démarrent un serveur ; aperçu en demo seulement ; build hors demo inchangé', () => {
  assert.equal(cibleDe({ command: 'serve', mode: 'localdb' }), 'localdb');
  assert.equal(cibleDe({ command: 'serve', mode: 'demo' }), 'demo');
  assert.equal(cibleDe({ command: 'serve', mode: 'demo', isPreview: true }), 'demo');
  for (const mode of ['development', 'production', 'staging', 'prod', 'diagnostic', '', undefined]) {
    assert.throws(() => cibleDe({ command: 'serve', mode }), RefusCible, `serveur en mode ${mode}`);
  }
  for (const mode of ['production', 'localdb', 'development']) assert.throws(() => cibleDe({ command: 'serve', mode, isPreview: true }), RefusCible, `aperçu en mode ${mode}`);
  assert.equal(cibleDe({ command: 'build', mode: 'production' }), null, 'build de production : la garde ne fait rien');
  assert.equal(cibleDe({ command: 'build', mode: 'demo' }), 'demo');
});

test('cible : Vite en développement ne démarre pas sans cible explicite (résolution réelle de vite.config.js)', async () => {
  await avecVariables({}, async () => {
    for (const mode of [undefined, 'development', 'production', 'staging']) {
      await assert.rejects(resoudre(mode), /Garde de cible : aucune cible explicite/, `serveur en mode ${mode}`);
    }
    await assert.rejects(resoudre('production', 'serve', {}, true), /vite preview.*refusé/, 'aperçu du build de production');
    await assert.rejects(resoudre('localdb', 'serve', {}, true), /vite preview.*refusé/, 'aperçu en mode localdb');
  });
});

test('cible : lancements directs de vite.js refusés (sans mode, production, aperçu), sans démarrer de serveur', () => {
  for (const args of [[], ['--mode', 'production'], ['--mode', 'development'], ['preview'], ['preview', '--mode', 'localdb']]) {
    const r = spawnSync(process.execPath, [VITE_BIN, ...args, '--host', '127.0.0.1'], { cwd: RACINE, env: envSansVite(), encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 1, `vite.js ${args.join(' ')} : code ${r.status}${r.error ? ` (${r.error.message})` : ''}`);
    assert.match(r.stdout + r.stderr, /Garde de cible/, `vite.js ${args.join(' ')}`);
  }
});

test('cible : base locale sans configuration (ni .env.localdb ni variable) refusée, lancée hors du dépôt', () => {
  const vide = dossierTemporaire('sans-config');
  try {
    const r = spawnSync(process.execPath, [VITE_BIN, '--config', CONFIG, '--mode', 'localdb', '--host', '127.0.0.1'], { cwd: vide, env: envSansVite(), encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 1);
    assert.match(r.stdout + r.stderr, /Garde locale : VITE_SUPABASE_URL.*absente/);
  } finally {
    fs.rmSync(vide, { recursive: true, force: true });
  }
});

test('cible : variables héritées du terminal refusées en démo (production, autre projet, clé secrète), adresse locale admise', async () => {
  for (const [vars, attendu] of [
    [{ VITE_SUPABASE_URL: URL_PROD }, /VITE_SUPABASE_URL désigne un projet Supabase distant/],
    [{ VITE_SUPABASE_URL: AUTRE_PROJET }, /VITE_SUPABASE_URL désigne un projet Supabase distant/],
    [{ VITE_SUPABASE_URL: 'https://api.exemple.invalid' }, /VITE_SUPABASE_URL n'est pas une adresse locale/],
    [{ VITE_SUPABASE_ANON_KEY: jeton({ ref: REF_PROD, role: 'service_role' }) }, /VITE_SUPABASE_ANON_KEY porte une clé secrète/],
    [{ VITE_AUTRE: 'sb_secret_cle-factice' }, /VITE_AUTRE porte une clé secrète/],
    [{ VITE_LIEN: 'https://jouanet.com/carte' }, /VITE_LIEN désigne/],
  ]) {
    await avecVariables(vars, async () => {
      const refus = await resoudre('demo').then(() => null, (e) => e);
      assert.ok(refus, `démo acceptée avec ${Object.keys(vars).join(', ')}`);
      assert.match(refus.message, attendu);
      assert.ok(!Object.values(vars).some((v) => refus.message.includes(v)), 'le message ne recopie jamais une valeur');
    });
  }
  await avecVariables({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321' }, async () => {
    const c = await resoudre('demo');
    assert.equal(c.server.port, PORT_DEMO);
    assert.equal(c.server.strictPort, false);
    assert.equal(path.basename(c.build.outDir), DOSSIER_DEMO);
  });
  assert.deepEqual(fautesVariables({ VITE_SUPABASE_URL: 'http://localhost:54321', AUTRE: URL_PROD }), [], 'seules les variables VITE_ comptent');
});

test('cible : variables héritées d\'un fichier .env refusées en démo', async () => {
  const racine = dossierTemporaire('env');
  try {
    fs.writeFileSync(path.join(racine, '.env'), `VITE_SUPABASE_URL=${URL_PROD}\n`);
    await avecVariables({}, async () => {
      await assert.rejects(
        resolveConfig({ configFile: CONFIG, root: racine, mode: 'demo', logLevel: 'silent' }, 'serve'),
        /VITE_SUPABASE_URL désigne un projet Supabase distant/,
      );
    });
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test('cible : base locale, variable héritée vers la production refusée (garde du mode localdb)', async () => {
  await avecVariables({ VITE_SUPABASE_URL: URL_PROD }, async () => {
    await assert.rejects(resoudre('localdb'), /Garde locale : VITE_SUPABASE_URL.*distant/);
  });
});

test('cible : build de production inchangé (configuration résolue identique avec et sans la garde, crochets inertes)', async () => {
  await avecVariables({}, async () => {
    const avec = await resolveConfig({ configFile: CONFIG, root: RACINE, logLevel: 'silent' }, 'build', 'production', 'production');
    const { default: brut } = await import(pathToFileURL(CONFIG).href);
    const sansGarde = brut.plugins.flat(Infinity).filter((p) => p && p.name !== 'samper-garde-cible');
    const sans = await resolveConfig({ ...brut, plugins: sansGarde, configFile: false, root: RACINE, logLevel: 'silent' }, 'build', 'production', 'production');
    assert.equal(avec.mode, 'production');
    for (const cle of ['mode', 'base', 'publicDir', 'envPrefix', 'define', 'build', 'server', 'preview', 'resolve']) {
      assert.equal(JSON.stringify(avec[cle]), JSON.stringify(sans[cle]), `configuration « ${cle} » différente`);
    }
    assert.equal(path.basename(avec.build.outDir), 'dist-vite');
    assert.deepEqual(avec.plugins.map((p) => p.name).filter((n) => n !== 'samper-garde-cible'), sans.plugins.map((p) => p.name));
    const garde = avec.plugins.find((p) => p.name === 'samper-garde-cible');
    assert.ok(garde, 'garde branchée');
    const contexte = { warn() { throw new Error('avertissement inattendu'); } };
    assert.equal(garde.transform.call(contexte, `const u = '${URL_PROD}';`, path.join(RACINE, 'src', 'x.js')), null, 'code de production réécrit');
    assert.equal(garde.transformIndexHtml(), undefined, 'page de production modifiée');
    const marqueur = path.join(avec.build.outDir, MARQUEUR);
    const existait = fs.existsSync(marqueur);
    garde.closeBundle.handler();
    assert.equal(fs.existsSync(marqueur), existait, 'marqueur de démo écrit dans le build de production');
  });
});

test('démo : serveur de développement, toutes les routes isolées (application, ancienne app, public/, service worker, src/)', async () => {
  await avecVariables({}, async () => {
    const s = await servir('demo');
    try {
      for (const [chemin, cible] of [['/', '/demo.html'], ['/index.html', '/demo.html'], ['/vite-index.html?role=serveur', '/demo.html?role=serveur']]) {
        const r = await lire(s.base, chemin);
        assert.equal(r.statut, 302, chemin);
        assert.equal(r.entetes.get('location'), cible, chemin);
      }
      const inconnue = await lire(s.base, '/une-adresse-inconnue');
      assert.equal(inconnue.statut, 302, 'repli de Vite : ancienne app servie hors de la démo');
      assert.equal(inconnue.entetes.get('location'), '/demo.html');
      const demo = await lire(s.base, '/demo.html');
      assert.equal(demo.statut, 200);
      assert.equal(demo.entetes.get('content-security-policy'), politiqueDemo());
      assert.match(demo.corps, /navigation vers un hôte non local refusée/, 'script de navigation absent de la page');
      const config = await lire(s.base, '/components/config.js');
      assert.ok(config.corps.includes(ADRESSE_MORTE) && !contientProduction(config.corps), 'configuration de l\'ancienne app');
      const ancien = await lire(s.base, '/components/auth.jsx');
      assert.equal(ancien.statut, 200);
      assert.ok(!contientProduction(ancien.corps));
      for (const widget of ['/widget-table.js', '/widget-spa.js']) {
        const w = await lire(s.base, widget);
        assert.equal(w.statut, 200, widget);
        assert.ok(w.corps.includes(ADRESSE_MORTE) && !contientProduction(w.corps), `${widget} réécrit`);
      }
      assert.equal((await lire(s.base, '/sw.js')).corps, SW_AUTODESTRUCTION);
      assert.equal((await lire(s.base, '/dist-vite/vite-index.html')).statut, 403, 'un build se servirait');
      const code = await lire(s.base, '/src/services/supabase.js');
      assert.equal(code.statut, 200);
      assert.ok(!contientProduction(code.corps) && code.corps.includes(ADRESSE_MORTE), 'repli de production dans le code servi');
      const carte = await lire(s.base, '/carte/une-adresse');
      assert.equal(carte.statut, 200);
      assert.equal(carte.entetes.get('content-security-policy'), politiqueDemo(), 'page publique sans politique');
    } finally {
      await s.fermer();
    }
  });
});

test('base locale : serveur de développement, ancienne app et public/ réécrits vers la pile locale, service worker retiré', async () => {
  await avecVariables({}, async () => {
    const s = await servir('localdb');
    try {
      const app = await lire(s.base, '/vite-index.html');
      assert.equal(app.statut, 200, 'l\'application réelle reste servie sur la base locale');
      assert.match(app.entetes.get('content-security-policy') || '', /connect-src 'self' http:\/\/127\.0\.0\.1:54321/);
      const config = await lire(s.base, '/components/config.js');
      assert.match(config.corps, /127\.0\.0\.1:54321/);
      for (const widget of ['/widget-table.js', '/widget-spa.js']) {
        const w = await lire(s.base, widget);
        assert.ok(!contientProduction(w.corps), `${widget} garde une adresse de production`);
      }
      assert.equal((await lire(s.base, '/sw.js')).corps, SW_AUTODESTRUCTION);
      assert.equal((await lire(s.base, '/dist-vite/index.html')).statut, 403);
    } finally {
      await s.fermer();
    }
  });
});

test('aperçu : seul un build de démo vérifié se sert (jamais dist-vite, marqueur exigé, aucune adresse de production)', async () => {
  const propre = dossierTemporaire('apercu');
  const sale = dossierTemporaire('apercu-sale');
  const sansMarqueur = dossierTemporaire('apercu-sans-marqueur');
  try {
    for (const d of [propre, sale, sansMarqueur]) fs.writeFileSync(path.join(d, 'demo.html'), '<!doctype html><title>demo</title>');
    fs.writeFileSync(path.join(propre, 'index.html'), '<!doctype html><title>app</title>');
    for (const d of [propre, sale]) fs.writeFileSync(path.join(d, MARQUEUR), JSON.stringify({ cible: 'demo' }));
    fs.mkdirSync(path.join(sale, 'assets'));
    fs.writeFileSync(path.join(sale, 'assets', 'app.js'), `fetch('${URL_PROD}/rest/v1/profiles')`);
    assert.throws(() => verifierSortieDemo(path.join(RACINE, 'dist-vite'), RACINE), /build de production/);
    assert.throws(() => verifierSortieDemo(sansMarqueur, RACINE), /marqueur/);
    assert.throws(() => verifierSortieDemo(sale, RACINE), /adresse de production : assets/);
    verifierSortieDemo(propre, RACINE);
    await avecVariables({}, async () => {
      await assert.rejects(resoudre('demo', 'serve', { build: { outDir: sansMarqueur } }, true), /marqueur/);
      await assert.rejects(resoudre('demo', 'serve', { build: { outDir: sale } }, true), /adresse de production/);
      const c = await resoudre('demo', 'serve', { build: { outDir: propre } }, true);
      assert.equal(c.preview.port, PORT_APERCU_DEMO);
      // Dossier par défaut : dist-demo, jamais dist-vite. Sans build de démo préalable, refus faute de marqueur.
      const parDefaut = path.join(RACINE, DOSSIER_DEMO);
      const pret = fs.existsSync(path.join(parDefaut, MARQUEUR));
      const r = await resoudre('demo', 'serve', {}, true).then((x) => x, (e) => e);
      if (pret) assert.equal(path.resolve(r.build.outDir), parDefaut);
      else assert.match(r.message, /dist-demo n'est pas un build de démo vérifié/);
    });
    await avecVariables({}, async () => {
      const serveur = await preview({ configFile: CONFIG, root: RACINE, mode: 'demo', logLevel: 'silent', build: { outDir: propre }, preview: { host: '127.0.0.1', port: 0 } });
      try {
        const base = `http://127.0.0.1:${serveur.httpServer.address().port}`;
        const racine = await lire(base, '/vite-index.html');
        assert.equal(racine.statut, 302);
        assert.equal(racine.entetes.get('location'), '/demo.html');
        const inconnue = await lire(base, '/une-adresse-inconnue');
        assert.equal(inconnue.statut, 302, 'repli de l\'aperçu : application servie hors de la démo');
        assert.equal(inconnue.entetes.get('location'), '/demo.html');
        const demo = await lire(base, '/demo.html');
        assert.equal(demo.statut, 200);
        assert.equal(demo.entetes.get('content-security-policy'), politiqueDemo(), 'en-têtes absents en mode vite preview');
        assert.equal((await lire(base, '/sw.js')).corps, SW_AUTODESTRUCTION);
      } finally {
        await new Promise((ok) => serveur.httpServer.close(ok));
      }
    });
  } finally {
    for (const d of [propre, sale, sansMarqueur]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('démo : le build de démo ne garde aucune adresse de production, pose son marqueur et ne touche pas dist-vite', () => {
  const sortie = dossierTemporaire('build-demo');
  const indexProd = path.join(RACINE, 'dist-vite', 'index.html');
  const empreinte = () => (fs.existsSync(indexProd) ? crypto.createHash('sha256').update(fs.readFileSync(indexProd)).digest('hex') : 'absent');
  const avant = empreinte();
  try {
    const r = spawnSync(process.execPath, [VITE_BIN, 'build', '--mode', 'demo', '--outDir', sortie, '--emptyOutDir', '--logLevel', 'warn'], { cwd: RACINE, env: envSansVite(), encoding: 'utf8', timeout: 240_000 });
    assert.equal(r.status, 0, `build de démo en échec : ${(r.stderr || '').slice(-800)}`);
    assert.doesNotMatch(r.stdout + r.stderr, /adresse de production reste/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(sortie, MARQUEUR), 'utf8')).cible, 'demo');
    verifierSortieDemo(sortie, RACINE);
    assert.ok(fs.readFileSync(path.join(sortie, 'widget-table.js'), 'utf8').includes(ADRESSE_MORTE), 'fichier de public/ non réécrit');
    assert.equal(empreinte(), avant, 'dist-vite modifié par le build de démo');
  } finally {
    fs.rmSync(sortie, { recursive: true, force: true });
  }
});
