// Parcours PV-01 à PV-12 de QA-L-b (plan B1-QA, section 2.1) : à part des
// parcours PWA de la batterie.
//
//   node devenv/scripts/generations-pwa.mjs          construit V0, V1 et V2
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs [fichier]
//
// Le suffixe .pv.mjs tient ces parcours hors de la batterie et de npm run
// test:pwa : ce sont des constats, dont l'issue n'est pas toujours imposée
// (observation 0531). Base locale de la chaîne seulement, verrou réservé.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Un dossier par lancement : Playwright vide outputDir au début de chaque
// lancement, ce qui effaçait les constats et les captures du parcours joué
// avant. L'horodatage est posé une fois par le processus principal ; les
// travailleurs héritent de la variable et lisent le même dossier.
process.env.PV_LANCEMENT ??= new Date().toISOString().replace(/[:.]/g, '-');

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.pv\.mjs$/,
  outputDir: path.join(RACINE, 'devenv', '.resultats-e2e', 'pv', process.env.PV_LANCEMENT),
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
