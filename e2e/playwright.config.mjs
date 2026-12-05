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
export const PORT_DEMO_E2E = 5186;
export const ADRESSE_DEMO = `http://127.0.0.1:${PORT_DEMO_E2E}`;

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.e2e\.mjs$/,
  // Sous-dossier à lui (QA-L-c, QALC-15) : Playwright vide outputDir au début de
  // chaque lancement ; à la racine, il effaçait aussi pwa/, pv/ et s0/.
  outputDir: path.join(RACINE, 'devenv', '.resultats-e2e', 'e2e'),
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
  webServer: [
    {
      command: 'node devenv/scripts/garde-local.mjs && npx vite --mode localdb --host 127.0.0.1 --port 5175 --strictPort',
      cwd: RACINE,
      url: `${ADRESSE}/vite-index.html`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      // Démo isolée (lot P0-B1-E1, garde de cible) : un port à part des ports de travail (5176), pour ne pas
      // gêner une démo déjà ouverte par une session. Parcours : e2e/demo-isolee.e2e.mjs.
      command: `npx vite --mode demo --host 127.0.0.1 --port ${PORT_DEMO_E2E} --strictPort`,
      cwd: RACINE,
      url: `${ADRESSE_DEMO}/demo.html`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
