// Parcours de bout en bout sur la base locale (lot P0-A).
//
//   npm run test:e2e
//
// Le serveur Vite part en mode localdb (port 5175, garde du mode localdb, base
// locale seulement) après la garde générale. Le navigateur bloque toute
// requête hors de la machine : voir garde-reseau.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADRESSE = 'http://127.0.0.1:5175';

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.e2e\.mjs$/,
  outputDir: path.join(RACINE, 'devenv', '.resultats-e2e'),
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Bilan à part (réussis, échoués, ignorés, todo) : un parcours ignoré fait échouer la commande.
  reporter: [['list'], ['./bilan-rapporteur.mjs']],
  use: {
    baseURL: ADRESSE,
    locale: 'fr-CH',
    timezoneId: 'Europe/Zurich',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'node devenv/scripts/garde-local.mjs && npx vite --mode localdb --host 127.0.0.1 --port 5175 --strictPort',
    cwd: RACINE,
    url: `${ADRESSE}/vite-index.html`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
