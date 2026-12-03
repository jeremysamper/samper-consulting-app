// Démo isolée (lot P0-B1-E1, décision D04) : le serveur Vite en mode demo, celui
// de `npm run dev:demo` et `npm run dev:vite`. Toutes les routes restent sur la
// machine (garde-reseau) ; les entrées de l'application réelle et de l'ancienne
// app renvoient vers la démo ; la politique de contenu et le script de
// navigation sont posés.
import { test, expect } from './garde-reseau.mjs';
import { ADRESSE_DEMO } from './playwright.config.mjs';
import { politiqueDemo } from '../devenv/vite-garde-cible.mjs';

test('démo isolée : l\'application réelle renvoie vers la démo, qui démarre sans quitter la machine', async ({ page }) => {
  await page.goto(`${ADRESSE_DEMO}/vite-index.html?role=serveur`);
  await expect(page).toHaveURL(`${ADRESSE_DEMO}/demo.html?role=serveur`);
  await expect(page.locator('#root')).not.toBeEmpty();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  const reponse = await page.request.get(`${ADRESSE_DEMO}/demo.html`);
  expect(reponse.headers()['content-security-policy']).toBe(politiqueDemo());
  const avant = page.url();
  await page.evaluate(() => { const a = document.createElement('a'); a.href = 'http://destination-factice.invalid/'; document.body.appendChild(a); a.click(); });
  await page.evaluate(() => window.open('http://destination-factice.invalid/fenetre'));
  await page.waitForTimeout(500);
  expect(page.url()).toBe(avant);
  const refusees = await page.evaluate(() => window.__navigationsRefusees || []);
  expect(refusees.length).toBeGreaterThanOrEqual(2);
});

test('démo isolée : l\'ancienne application et la racine renvoient vers la démo', async ({ page }) => {
  for (const chemin of ['/index.html', '/']) {
    await page.goto(`${ADRESSE_DEMO}${chemin}`);
    await expect(page).toHaveURL(`${ADRESSE_DEMO}/demo.html`);
  }
});
