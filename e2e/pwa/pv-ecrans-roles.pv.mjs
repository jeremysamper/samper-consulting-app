// QA-L-b, PV-12 (plan B1-QA, section 2.1), sur le V2 installé (le dossier
// courant), base locale de la chaîne. PV-05 et PV-10, joués ici en QA-L-b, sont
// dans la batterie depuis QA-L-c (décision L-B-7, achats-parametres-roles.pwa.mjs,
// issues imposées).
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-ecrans-roles
//
// PV-12 : écran Documents et import de l'Inventaire avec un patron, un
// responsable de cuisine et un cuisinier ; boutons relevés, rien n'est déposé.
//
// Constat : les boutons et pages relevés ne sont pas imposés.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

// Pas de mode serial : un parcours en échec n'empêche pas les suivants (un seul
// travailleur, l'ordre reste celui du fichier).

const ROLES_PV12 = ['patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha'];
const tentatives = [];
const constat = { pv12: {} };
let serveur = null;
let appelsIa = [];

const personne = (cle) => PERSONAS.find((p) => p.cle === cle);
/** Un appareil neuf sur V2, la personne connectée. ai-proxy intercepté et compté. */
async function ouvrir(cle) {
  const { V2 } = lireGenerations();
  const contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalb-ecr-${cle}`), tentatives);
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-region',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  await contexte.route('**/functions/v1/ai-proxy', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' });
    let tache = '?';
    let textes = [];
    try {
      const corps = JSON.parse(req.postData() || '{}');
      tache = corps.task || '?';
      textes = corps.payload?.texts || corps.texts || [];
    } catch { /* corps illisible */ }
    appelsIa.push({ cle, tache, textes });
    return route.fulfill({ status: 503, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: 'ai-proxy absent du banc' }) });
  });
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(personne(cle).email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
  return { contexte, page };
}

async function capturer(page, nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0).catch(() => {});
  await page.screenshot({ path: test.info().outputPath(nom), fullPage: false });
}

/** Boutons visibles hors de la coque (menu, barre du haut). */
const boutonsVisibles = (page) => page.evaluate(() => {
  const vus = new Set();
  for (const b of document.querySelectorAll('button, [role="button"], [role="tab"]')) {
    if (b.closest('nav, aside, header, [role="navigation"], [data-coque], [data-no-releve]')) continue;
    const r = b.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(b).visibility === 'hidden') continue;
    const t = (b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').trim();
    if (t) vus.add(t.slice(0, 60));
  }
  return [...vus];
});

/** Va sur une page par setPage, comme le menu ; rend la page retenue (après normalisation). */
async function aller(page, id) {
  await page.evaluate((p) => window.setPage(p), id);
  await page.waitForTimeout(1_500);
  // sc_page est écrit par scWrite, encodé en JSON.
  return page.evaluate(() => { const v = localStorage.getItem('sc_page'); try { return JSON.parse(v); } catch { return v; } });
}

test.beforeAll(async () => {
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
});

test.afterAll(async () => {
  if (serveur) await serveur.arreter();
  verifierTentatives(tentatives);
  // Un fichier fixe, complété par chaque travailleur : après un échec, Playwright
  // relance un travailleur neuf et l'objet constat repart de zéro.
  const sortie = path.join(process.cwd(), 'devenv', '.resultats-e2e', 'pv-constats', 'constat-pv05-pv10-pv12.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  const avant = fs.existsSync(sortie) ? JSON.parse(fs.readFileSync(sortie, 'utf8')) : {};
  const fusion = { ...avant, pv12: { ...avant.pv12, ...constat.pv12 }, appels_ia: [...(avant.appels_ia || []), ...appelsIa] };
  fs.writeFileSync(sortie, `${JSON.stringify(fusion, null, 2)}\n`);
});

for (const cle of ROLES_PV12) {
  test(`PV-12 : écran Documents et import de l'Inventaire pour ${cle}, boutons relevés, rien n'est déposé`, async () => {
    const { contexte, page } = await ouvrir(cle);
    const c = {};
    try {
      c.page_documents = await aller(page, 'documents');
      c.boutons_documents = await boutonsVisibles(page);
      await capturer(page, `pv12-${cle}-documents.png`);
      c.page_inventaire = await aller(page, 'inventaire');
      c.boutons_inventaire = await boutonsVisibles(page);
      c.import_offert = c.boutons_inventaire.some((b) => /Importer|Facture reçue|classeur/i.test(b));
      await capturer(page, `pv12-${cle}-inventaire.png`);
    } finally {
      constat.pv12[cle] = c;
      test.info().annotations.push({ type: `PV-12 ${cle}`, description: JSON.stringify({ documents: c.page_documents, inventaire: c.page_inventaire, import: c.import_offert }) });
      await contexte.close().catch(() => {});
    }
  });
}
