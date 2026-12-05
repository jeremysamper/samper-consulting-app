// QA-L-d, constat de cause de QALC-16 (décision L-C-7 du Lead) : dans PV-19,
// le bouton « Mettre à jour » du second onglet est visible mais ne reçoit pas
// le clic en 15 secondes. Bouton couvert (par quel élément) ou bouton inerte ?
// Relevé seulement : aucun écran corrigé, aucune issue imposée.
//
//   node devenv/scripts/generations-pwa.mjs
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-bouton-mise-a-jour
//
// Vrai service worker, un seul onglet, base locale de la chaîne. Tour 1 :
// V1 installée, V2 publiée ; relevé des boutons qui portent « Mettre à jour »
// (point touché au centre de chacun), clic ordinaire sur le premier visible
// (celui que PV-19 visait), puis clic ordinaire sur le bouton de la fenêtre.
// Tour 2 : V1 republiée par-dessus V2 ; « Plus tard », puis clic ordinaire sur
// le bouton du bandeau, découvert. Seule la connexion écrit (session locale).
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir,
  entreeDeLaPage, entreeDuServeur, etatSw, chercherMiseAJour,
} from './navigateur-pwa.mjs';

const { V1, V2 } = lireGenerations();
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const NOM_BOUTON = /^Mettre à jour( maintenant)?$/;
const tentatives = [];
const constat = {};
let serveur = null;
let contexte = null;

async function changerDeServeur(generation) {
  if (serveur) await serveur.arreter();
  serveur = await servir(generation.racine);
  expect(await entreeDuServeur()).toBe(generation.entree);
}

async function connecter(page) {
  if (await page.locator('input[type="password"]').count()) {
    await page.locator('input[type="email"]').fill(PATRON.email);
    await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  }
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
}

// Pour chaque bouton dont le texte porte « Mettre à jour » : place, visibilité,
// élément touché au centre (elementFromPoint), et ce qui l'entoure.
const releverBoutons = (page) => page.evaluate((source) => {
  const motif = new RegExp(source);
  const decrire = (el) => {
    if (!el) return null;
    const st = getComputedStyle(el);
    return {
      balise: el.tagName.toLowerCase(),
      role: el.getAttribute('role'),
      aria_modal: el.getAttribute('aria-modal'),
      texte: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 70),
      position: st.position,
      z_index: st.zIndex,
      pointer_events: st.pointerEvents,
    };
  };
  const conteneur = (el) => {
    const c = el.closest('[role="alertdialog"], [role="status"], [role="dialog"]');
    return c ? `${c.getAttribute('role')}${c.getAttribute('aria-modal') ? ' aria-modal' : ''}` : 'aucun';
  };
  return [...document.querySelectorAll('button')]
    .filter((b) => motif.test((b.textContent || '').trim()))
    .map((b, rang) => {
      const r = b.getBoundingClientRect();
      const visible = r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden';
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const touche = visible ? document.elementFromPoint(cx, cy) : null;
      const couvert = visible ? !(touche === b || b.contains(touche)) : null;
      let ancetres = [];
      for (let el = touche; el && ancetres.length < 4; el = el.parentElement) ancetres.push(decrire(el));
      return {
        rang,
        texte: (b.textContent || '').trim(),
        dans: conteneur(b),
        desactive: b.disabled,
        visible,
        boite: visible ? { x: Math.round(r.left), y: Math.round(r.top), l: Math.round(r.width), h: Math.round(r.height) } : null,
        couvert,
        element_touche: couvert ? ancetres : null,
        touche_dans: couvert && touche ? conteneur(touche) : null,
      };
    });
}, NOM_BOUTON.source);

// Clic ordinaire de Playwright (attente d'actionnabilité) ; rend l'erreur
// entière, journal d'appel compris (« intercepts pointer events »).
async function cliquer(localisateur, delai) {
  return localisateur.click({ timeout: delai }).then(
    () => ({ issue: 'touché' }),
    (e) => ({ issue: 'refusé', erreur: String(e.message).slice(0, 1800) }),
  );
}

async function attendreEntree(page, entree, delai) {
  const fin = Date.now() + delai;
  while (Date.now() < fin) {
    if (await entreeDeLaPage(page).catch(() => null) === entree) return true;
    await page.waitForTimeout(500);
  }
  return false;
}

test.beforeAll(async () => {
  expect(V1.entree).not.toBe(V2.entree);
  contexte = await ouvrirNavigateur(nouveauProfil(`pv-qald-bouton-maj-${Date.now().toString(36)}`), tentatives);
});

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-qalc16.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('QALC-16, bouton « Mettre à jour » : couvert ou inerte', async () => {
  test.setTimeout(300_000);
  // Tour 1 : V1 installée, V2 publiée.
  await changerDeServeur(V1);
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await entreeDeLaPage(page)).toBe(V1.entree);
  await connecter(page);
  await changerDeServeur(V2);
  const t1 = { sw_apres_recherche: await chercherMiseAJour(page) };
  constat.tour1 = t1;
  await page.reload();
  await connecter(page);
  await page.waitForTimeout(3_000);
  t1.entree = await entreeDeLaPage(page) === V1.entree ? 'V1' : 'autre';
  t1.boutons = await releverBoutons(page);
  await page.screenshot({ path: test.info().outputPath('qalc16-tour1.png') }).catch(() => {});
  // Le clic de PV-19 : premier bouton visible dont le nom correspond.
  const premier = page.getByRole('button', { name: NOM_BOUTON }).filter({ visible: true }).first();
  t1.premier_visible = await premier.innerText().catch(() => null);
  t1.clic_premier_visible = await cliquer(premier, 8_000);
  t1.sw_apres_clic_premier = await etatSw(page).catch(() => null);
  // Le bouton de la fenêtre, au premier plan.
  const fenetre = page.getByRole('button', { name: 'Mettre à jour maintenant', exact: true });
  t1.clic_fenetre = await cliquer(fenetre, 15_000);
  t1.passe_sur_v2 = await attendreEntree(page, V2.entree, 30_000);
  t1.sw_apres = await etatSw(page).catch(() => null);
  test.info().annotations.push({ type: 'QALC-16 tour 1', description: JSON.stringify(t1) });

  // Tour 2 : V1 republiée par-dessus V2 ; « Plus tard », puis le bandeau.
  await connecter(page).catch(() => {});
  await changerDeServeur(V1);
  const t2 = { sw_apres_recherche: await chercherMiseAJour(page).catch(() => null) };
  constat.tour2 = t2;
  await page.reload();
  await connecter(page);
  await page.waitForTimeout(3_000);
  t2.entree = await entreeDeLaPage(page) === V2.entree ? 'V2' : 'autre';
  t2.boutons_avant = await releverBoutons(page);
  t2.clic_plus_tard = await cliquer(page.getByRole('button', { name: /^Plus tard/ }), 8_000);
  await page.waitForTimeout(500);
  t2.boutons_apres_plus_tard = await releverBoutons(page);
  await page.screenshot({ path: test.info().outputPath('qalc16-tour2.png') }).catch(() => {});
  const bandeau = page.getByRole('button', { name: 'Mettre à jour', exact: true }).filter({ visible: true }).first();
  t2.clic_bandeau = await cliquer(bandeau, 15_000);
  t2.passe_sur_v1 = await attendreEntree(page, V1.entree, 30_000);
  t2.sw_apres = await etatSw(page).catch(() => null);
  test.info().annotations.push({ type: 'QALC-16 tour 2', description: JSON.stringify(t2) });
  await page.close();
});
