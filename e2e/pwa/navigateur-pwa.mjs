// Outils des parcours PWA (lot P0-B-E3) : navigateur à profil persistant sous
// garde réseau, et service d'une génération localpwa sur 127.0.0.1:4177.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';
import { REF_PROD, estHoteLocal } from '../../devenv/scripts/garde-local.mjs';
import { ORIGINE_LOCALPWA, DOSSIER_LOCALPWA, verifierSortieLocalpwa } from '../../devenv/vite-garde-localpwa.mjs';

export { ORIGINE_LOCALPWA };
export const PAGE_APP = `${ORIGINE_LOCALPWA}/vite-index.html`;
// Aucun nom ne se résout hors de la machine (première couche de la garde).
export const REGLES_RESOLUTION = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1';

function local(url) {
  try {
    const u = new URL(url);
    if (['data:', 'blob:', 'about:', 'chrome-extension:'].includes(u.protocol)) return true;
    return estHoteLocal(u.hostname);
  } catch {
    return false;
  }
}

export function nouveauProfil(nom) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `samper-pwa-${nom}-`));
}

/**
 * Navigateur Chromium à profil persistant, service workers permis. Toute
 * requête (page ou service worker) et tout WebSocket hors de la machine est
 * coupé et consigné dans `tentatives`.
 */
export async function ouvrirNavigateur(profil, tentatives) {
  const contexte = await chromium.launchPersistentContext(profil, {
    serviceWorkers: 'allow',
    locale: 'fr-CH',
    timezoneId: 'Europe/Zurich',
    args: [REGLES_RESOLUTION],
  });
  await contexte.route('**/*', (route) => {
    const url = route.request().url();
    if (local(url)) return route.continue();
    tentatives.push(url);
    return route.abort('blockedbyclient');
  });
  await contexte.routeWebSocket(/.*/, (ws) => {
    if (local(ws.url())) return ws.connectToServer();
    tentatives.push(ws.url());
    return ws.close();
  });
  return contexte;
}

export function verifierTentatives(tentatives) {
  const versProd = tentatives.filter((u) => u.includes(REF_PROD) || /\.supabase\.(co|com|in)\b/.test(u));
  expect(versProd, 'aucune requête vers Supabase distant ni vers la production').toEqual([]);
  expect(tentatives, 'aucune requête hors de la machine').toEqual([]);
}

const pret = async () => {
  try { return (await fetch(`${ORIGINE_LOCALPWA}/`, { cache: 'no-store' })).ok; } catch { return false; }
};

/** Sert la génération construite dans `racine` (vite preview --mode localpwa). */
export async function servir(racine) {
  verifierSortieLocalpwa(path.join(racine, DOSSIER_LOCALPWA), racine);
  if (await pret()) throw new Error(`${ORIGINE_LOCALPWA} est déjà servi : arrêter l'autre aperçu avant le parcours.`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITE_')));
  const p = spawn(process.execPath, [path.join(racine, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--mode', 'localpwa'], { cwd: racine, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let journal = '';
  p.stdout.on('data', (x) => { journal += x; });
  p.stderr.on('data', (x) => { journal += x; });
  const debut = Date.now();
  while (!(await pret())) {
    if (p.exitCode !== null || Date.now() - debut > 60_000) {
      p.kill();
      throw new Error(`aperçu non démarré (${racine}) : ${journal.slice(-600)}`);
    }
    await new Promise((ok) => { setTimeout(ok, 250); });
  }
  return {
    async arreter() {
      p.kill();
      const fin = Date.now();
      while (await pret()) {
        if (Date.now() - fin > 15_000) throw new Error('aperçu toujours servi après arrêt');
        await new Promise((ok) => { setTimeout(ok, 200); });
      }
    },
  };
}

/** Entrée du bundle chargé par la page (identifie la génération). */
export const entreeDeLaPage = (page) => page.evaluate(() => {
  const s = document.querySelector('script[type="module"][src*="/assets/"]');
  return s ? new URL(s.src).pathname : null;
});

/** Entrée servie par le serveur, sans passer par le service worker. */
export async function entreeDuServeur() {
  const html = await (await fetch(`${ORIGINE_LOCALPWA}/vite-index.html`, { cache: 'no-store' })).text();
  return (html.match(/<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/) || [])[1] || null;
}

/** État de l'enregistrement du service worker vu par la page. */
export const etatSw = (page) => page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return {
    controle: Boolean(navigator.serviceWorker.controller),
    actif: reg?.active?.state || null,
    attente: reg?.waiting?.state || null,
    installation: reg?.installing?.state || null,
  };
});

/** Demande au navigateur de relire sw.js ; rend l'état une fois l'installation finie. */
export async function chercherMiseAJour(page) {
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/');
    await reg.update();
    const nouveau = reg.installing || reg.waiting;
    if (nouveau && nouveau.state === 'installing') {
      await new Promise((ok) => {
        nouveau.addEventListener('statechange', () => { if (nouveau.state !== 'installing') ok(); });
        setTimeout(ok, 30_000);
      });
    }
  });
  return etatSw(page);
}

/** Adresses rangées dans le précache workbox. */
export const adressesPrecache = (page) => page.evaluate(async () => {
  const noms = (await caches.keys()).filter((n) => n.startsWith('workbox-precache'));
  const urls = [];
  for (const n of noms) for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname);
  return { noms, urls };
});
