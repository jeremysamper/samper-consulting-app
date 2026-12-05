// État S0 de G1 et G2 (dossier B1-PROD-G1G2) : à part des parcours PWA de la batterie.
//
//   node devenv/scripts/base-g1g2.mjs construire, puis appliquer M1 à M5
//   node devenv/scripts/generation-g1g2.mjs
//   npx playwright test -c e2e/pwa/playwright.s0.config.mjs
//
// Le fichier s0-g1g2.etat.mjs ne porte pas le suffixe .pwa.mjs : la batterie et
// npm run test:pwa ne le jouent jamais sur la base de la chaîne.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export default defineConfig({
  testDir: '.',
  testMatch: /s0-g1g2\.etat\.mjs$/,
  outputDir: path.join(RACINE, 'devenv', '.resultats-e2e', 's0'),
  timeout: 900_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
