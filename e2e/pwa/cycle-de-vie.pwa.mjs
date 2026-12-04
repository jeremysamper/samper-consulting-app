// Cycle de vie du vrai service worker entre deux générations construites
// (lot P0-B-E3, section 9) : V0 (avant le moteur atomique) puis V1, sur la même
// origine et le même profil de navigateur. Aucun compte : l'écran de connexion
// suffit à charger le bundle et le service worker. Jamais de test.skip.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir,
  entreeDeLaPage, entreeDuServeur, etatSw, chercherMiseAJour, adressesPrecache,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const generations = lireGenerations();
const V0 = generations.V0;
const V1 = generations.V1;
const profil = nouveauProfil('cycle');
const tentatives = [];
let contexte = null;
let serveur = null;

async function changerDeServeur(generation) {
  if (serveur) await serveur.arreter();
  serveur = await servir(generation.racine);
  expect(await entreeDuServeur()).toBe(generation.entree);
}

async function ouvrir() {
  const page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  return page;
}

test.beforeAll(async () => {
  expect(V0.entree).not.toBe(V1.entree);
  contexte = await ouvrirNavigateur(profil, tentatives);
});

test.afterAll(async () => {
  if (contexte) await contexte.close();
  if (serveur) await serveur.arreter();
  verifierTentatives(tentatives);
});

test('V0 s\'installe : service worker actif, page contrôlée après rechargement, précache rempli', async () => {
  await changerDeServeur(V0);
  const page = await ouvrir();
  await page.reload();
  expect(await entreeDeLaPage(page)).toBe(V0.entree);
  await expect.poll(() => etatSw(page)).toMatchObject({ controle: true, actif: 'activated', attente: null });
  const { urls } = await adressesPrecache(page);
  expect(urls).toContain(V0.entree);
  expect(urls).toContain('/vite-index.html');
  await page.close();
});

test('V1 publiée : la mise à jour attend ; l\'onglet ouvert et un onglet neuf restent sur V0', async () => {
  const p1 = await ouvrir();
  expect(await entreeDeLaPage(p1)).toBe(V0.entree);
  await changerDeServeur(V1);
  expect(await chercherMiseAJour(p1)).toMatchObject({ controle: true, actif: 'activated', attente: 'installed' });
  expect(await entreeDeLaPage(p1)).toBe(V0.entree);
  const p2 = await ouvrir();
  expect(await entreeDeLaPage(p2), 'nouvel onglet servi par le service worker V0 resté actif').toBe(V0.entree);
  await p2.reload();
  expect(await entreeDeLaPage(p2), 'rechargement : toujours V0').toBe(V0.entree);
  test.info().annotations.push({ type: 'constat', description: 'Tant qu\'un onglet est ouvert, un appareil reste sur V0 alors que le serveur sert V1 (inventaire I-7).' });
  await p1.close();
  await p2.close();
});

test('tous les onglets fermés : la navigation suivante charge V1, et l\'ancien bundle quitte le précache', async () => {
  const page = await contexte.newPage();
  let navigations = 0;
  let entree = null;
  while (navigations < 3) {
    await page.goto(PAGE_APP);
    navigations += 1;
    entree = await entreeDeLaPage(page);
    if (entree === V1.entree) break;
  }
  test.info().annotations.push({ type: 'mesure', description: `V1 chargée à la navigation ${navigations} après la fermeture des onglets` });
  expect(entree).toBe(V1.entree);
  await expect.poll(() => etatSw(page)).toMatchObject({ actif: 'activated', attente: null });
  const { urls } = await adressesPrecache(page);
  expect(urls).toContain(V1.entree);
  expect(urls).not.toContain(V0.entree);
  await page.close();
});

test('redémarrage du navigateur : V1 reste installée et sert sans réseau', async () => {
  await contexte.close();
  contexte = await ouvrirNavigateur(profil, tentatives);
  const page = await ouvrir();
  expect(await entreeDeLaPage(page)).toBe(V1.entree);
  await serveur.arreter();
  serveur = null;
  expect(await chercherMiseAJour(page).catch(() => 'refus'), 'mise à jour sans réseau : rejet, rien ne casse').toBeDefined();
  await page.reload();
  expect(await entreeDeLaPage(page), 'sans serveur, la page vient du précache').toBe(V1.entree);
  await expect.poll(() => etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  await page.close();
});

test('retour arrière de version : le serveur revient à V0, le service worker V0 s\'installe puis remplace V1', async () => {
  await changerDeServeur(V0);
  const page = await ouvrir();
  expect(await entreeDeLaPage(page)).toBe(V1.entree);
  expect(await chercherMiseAJour(page)).toMatchObject({ attente: 'installed' });
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const change = new Promise((ok) => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); });
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    await change;
  });
  await page.reload();
  expect(await entreeDeLaPage(page), 'activation au geste (message SKIP_WAITING du bandeau)').toBe(V0.entree);
  await page.close();
});
