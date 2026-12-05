// QA-L-c, PV-27 (plan B1-QA, section 2.1 ; lint:demo ; OUT-DEMO-ISOLEE) :
// la démo publique construite (dist-demo, `npx vite build --mode demo`) avec
// les écrans changés par la chaîne, servie par `vite preview --mode demo` sur
// un port à part (5188), sans base ni serveur de fonctions.
//
//   npx vite build --mode demo
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-demo-ecrans
//
// Chaque rôle de la démo ouvre les écrans touchés par la chaîne qu'il voit
// (Planning et « Faire le planning », Absences, Inventaire, Achats, Documents,
// Rôles). La garde réseau coupe et consigne toute requête hors de la machine.
// Imposé : aucune erreur non rattrapée dans la page, aucun module tombé dans
// SafeModule, aucune requête hors de la machine. Relevés tels quels, sans
// relance : messages d'erreur de la console, requêtes en échec (ERR_ABORTED
// compris, avec leur adresse), réponses 4xx et 5xx, écran d'accès refusé.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../garde-reseau.mjs';

test.describe.configure({ mode: 'serial' });

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 5188;
const ADRESSE = `http://127.0.0.1:${PORT}`;
const TOMBE = "Ce module n'a pas pu s'afficher";
const REFUS = "Vous n'avez pas accès à ce module";
const ECRANS = ['planning', 'absences', 'inventaire', 'achats', 'documents', 'roles'];
const ROLES = ['patron', 'resp_cuisine', 'cuisinier', 'serveur', 'hote', 'praticien_spa'];
const constat = { build: null, roles: {} };
let serveur = null;

async function attendreServeur() {
  const fin = Date.now() + 60_000;
  while (Date.now() < fin) {
    try { const r = await fetch(`${ADRESSE}/demo.html`); if (r.ok) return; } catch { /* pas encore prêt */ }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  throw new Error(`vite preview --mode demo ne répond pas sur ${PORT}`);
}

test.beforeAll(async () => {
  const cible = path.join(RACINE, 'dist-demo', '.samper-cible.json');
  expect(fs.existsSync(path.join(RACINE, 'dist-demo', 'demo.html')), 'dist-demo construit (npx vite build --mode demo)').toBe(true);
  constat.build = { cible: JSON.parse(fs.readFileSync(cible, 'utf8')), construit_le: fs.statSync(path.join(RACINE, 'dist-demo', 'demo.html')).mtime.toISOString() };
  serveur = spawn(process.execPath, [path.join(RACINE, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--mode', 'demo', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: RACINE, stdio: 'ignore' });
  await attendreServeur();
});

test.afterAll(async () => {
  if (serveur) serveur.kill();
  const sortie = test.info().outputPath('constat-pv27.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

for (const role of ROLES) {
  test(`PV-27, démo construite, rôle ${role} : écrans changés par la chaîne, erreurs et requêtes en échec relevées telles quelles`, async ({ page }) => {
    test.setTimeout(180_000);
    const c = { console: [], erreurs_page: [], requetes_en_echec: [], reponses_en_erreur: [], ecrans: {} };
    page.on('console', (m) => { if (m.type() === 'error') c.console.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => c.erreurs_page.push(String(e?.message || e).slice(0, 300)));
    page.on('requestfailed', (r) => c.requetes_en_echec.push(`${r.failure()?.errorText || 'échec'} ${r.method()} ${r.url()}`));
    page.on('response', (r) => { if (r.status() >= 400) c.reponses_en_erreur.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
    await page.goto(`${ADRESSE}/demo.html?role=${role}`);
    await expect(page.locator('#root')).not.toBeEmpty();
    await page.waitForFunction(() => typeof window.setPage === 'function', null, { timeout: 30_000 });
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    for (const ecran of ECRANS) {
      await page.evaluate((p) => window.setPage(p), ecran);
      await page.waitForTimeout(2_000);
      const e = {
        page: await page.evaluate(() => { const v = localStorage.getItem('sc_page'); try { return JSON.parse(v); } catch { return v; } }),
        refuse: await page.getByText(REFUS).filter({ visible: true }).count() > 0,
        tombe: await page.getByText(TOMBE).filter({ visible: true }).count() > 0,
      };
      // Planning : l'écran « Faire le planning » et la fenêtre « Dupliquer des horaires ».
      if (ecran === 'planning' && !e.refuse) {
        const faire = page.getByRole('button', { name: /^Faire le planning/ });
        if (await faire.count()) {
          await faire.first().click({ timeout: 15_000 });
          await page.waitForTimeout(1_500);
          e.faire_le_planning_tombe = await page.getByText(TOMBE).filter({ visible: true }).count() > 0;
          const dupliquer = page.getByRole('button', { name: 'Dupliquer', exact: true });
          if (await dupliquer.count()) {
            await dupliquer.first().click({ timeout: 15_000 });
            e.fenetre_dupliquer = await page.getByRole('dialog').filter({ hasText: 'Dupliquer des horaires' }).isVisible().catch(() => false);
            await page.keyboard.press('Escape');
          }
        }
      }
      await page.screenshot({ path: test.info().outputPath(`pv27-${role}-${ecran}.png`) }).catch(() => {});
      c.ecrans[ecran] = e;
    }
    constat.roles[role] = c;
    test.info().annotations.push({ type: `PV-27 ${role}`, description: JSON.stringify(c) });
    expect(c.erreurs_page, 'aucune erreur non rattrapée dans la page').toEqual([]);
    const tombes = Object.entries(c.ecrans).filter(([, e]) => e.tombe || e.faire_le_planning_tombe).map(([n]) => n);
    expect(tombes, 'aucun module tombé dans SafeModule').toEqual([]);
  });
}
