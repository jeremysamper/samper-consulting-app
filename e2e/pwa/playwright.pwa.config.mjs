// Parcours PWA sur vrais builds localpwa (lot P0-B-E3, sections 9 et 20).
//
//   node devenv/scripts/generations-pwa.mjs   construit V0, V1 et V2
//   npm run test:pwa                           joue les parcours
//
// À la différence des parcours e2e (serviceWorkers: 'block'), le vrai service
// worker tourne ici. Chaque parcours ouvre son propre navigateur à profil
// persistant (navigateur-pwa.mjs) et sert lui-même la génération voulue sur
// http://127.0.0.1:4177. Réseau : la résolution des noms est coupée hors de la
// machine, la politique de contenu de l'aperçu part avec sw.js, et la garde des
// parcours voit aussi les requêtes du service worker.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// Requêtes du service worker visibles par context.route (Chromium).
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.pwa\.mjs$/,
  outputDir: path.join(RACINE, 'devenv', '.resultats-e2e', 'pwa'),
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], [path.join(RACINE, 'e2e', 'bilan-rapporteur.mjs')]],
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
