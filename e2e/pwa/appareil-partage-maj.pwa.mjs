// Proposition de mise à jour sur un appareil partagé (lot P0-B-E3, constat I-8,
// tranché le 04.12.2026) : un pointage laissé en file par un autre compte ne
// bloque plus la mise à jour. Vrais builds V1 (8070a382, avant le changement)
// et V2 (dossier courant), même profil de navigateur, vraie file IndexedDB
// (samper-offline, version 7 dans les deux), contre la base locale.
//
// Ordre : client V1, élément de A en file, session de B, une autre génération
// servie : V1 ne propose pas la mise à jour (constat d'avant, X). Passage à V2
// par le message du bandeau (SKIP_WAITING) : la file survit au changement de
// version. Client V2, même file, même session : l'élément de A est annoncé à
// part et la mise à jour est proposée. Enfin A se connecte : son pointage part
// sous son identité. Aucun élément de file n'est retiré par le parcours.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { DOSSIER_LOCALPWA } from '../../devenv/vite-garde-localpwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir,
  entreeDeLaPage, entreeDuServeur, etatSw, chercherMiseAJour,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const A = persona('cuisiniere_b_alpha');
const B = persona('patron_alpha');
const SHIFT = 'e2e-i8-1';
const generations = lireGenerations();
const V1 = generations.V1;
// V2 est reconstruit par build:localpwa à chaque batterie : son entrée se lit
// dans le build servi, pas dans generations.json.
const entreeConstruite = (g) => (fs.readFileSync(path.join(g.racine, DOSSIER_LOCALPWA, 'vite-index.html'), 'utf8')
  .match(/<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/) || [])[1] || null;
const V2 = { ...generations.V2, entree: entreeConstruite(generations.V2) };
const tentatives = [];
let contexte = null;
let serveur = null;
let page = null;
let uuid = null;

const PHRASE_AUTRE = '1 pointage d\'un autre compte attend sa prochaine connexion sur cet appareil.';
const PHRASE_ANCIENNE = '1 pointage en attente de synchronisation';

const aujourdhui = () => psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
const journal = (u) => psql(`select coalesce((select user_id || '|' || applied from public.pointages_offline where client_uuid = ${sqlTexte(u)}), 'aucun');`);

async function changerDeServeur(generation) {
  if (serveur) await serveur.arreter();
  serveur = await servir(generation.racine);
  expect(await entreeDuServeur()).toBe(generation.entree);
}

const file = () => page.evaluate(() => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const version = r.result.version;
    const q = r.result.transaction('punch-queue', 'readonly').objectStore('punch-queue').getAll();
    q.onsuccess = () => { r.result.close(); ok({ version, elements: q.result.map((i) => `${i.clientUuid}|${i.userId}`) }); };
    q.onerror = () => ko(q.error);
  };
}));

async function poserEnFile(userId) {
  const clientUuid = randomUUID();
  const item = {
    clientUuid, shiftId: SHIFT, type: 'arrivee', horsPlanning: false, userId, etablissementId: 'etab-alpha',
    eventAt: new Date(Date.now() - 2 * 60_000).toISOString(), createdAt: Date.now(), attempts: 0,
  };
  await page.evaluate((x) => new Promise((ok, ko) => {
    const r = indexedDB.open('samper-offline');
    r.onerror = () => ko(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('punch-queue', 'readwrite');
      tx.objectStore('punch-queue').put(x);
      tx.oncomplete = () => { r.result.close(); ok(); };
      tx.onerror = () => ko(tx.error);
    };
  }), item);
  return clientUuid;
}

async function connecter(p) {
  await page.locator('input[type="email"]').fill(p.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.locator('button[title="Mon compte"]').first()).toBeVisible();
}
async function deconnecter() {
  await page.locator('button[title="Mon compte"]').first().click();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.locator('input[type="password"]')).toBeVisible();
}
const retourDuReseau = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
const boutonMiseAJour = () => page.getByRole('status').getByRole('button', { name: 'Mettre à jour' });
const fenetreMiseAJour = () => page.getByRole('alertdialog', { name: 'Nouvelle version disponible' });

test.beforeAll(async () => {
  expect(V1.entree).not.toBe(V2.entree);
  // Horaire témoin de 00:00 à 06:30, hors des horaires semés de A : la garde
  // de chevauchement (20261204c) refusait l'ancien 00:00 à 23:30, et
  // pointer_offline ne regarde que la date du geste (file-pointage.pwa.mjs).
  psql(`delete from public.shifts where id = ${sqlTexte(SHIFT)};
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut)
  values (${sqlTexte(SHIFT)}, 'etab-alpha', ${sqlTexte(A.id)}, ${sqlTexte(aujourdhui())}, '00:00', '06:30', 0, 'simple', 'confirmé');`);
  contexte = await ouvrirNavigateur(nouveauProfil('appareil-partage-maj'), tentatives);
});

test.afterAll(async () => {
  if (contexte) await contexte.close();
  if (serveur) await serveur.arreter();
  psql(`delete from public.pointages_offline where client_uuid = ${uuid ? `${sqlTexte(uuid)}::uuid` : 'null'};
delete from public.shifts where id = ${sqlTexte(SHIFT)};`);
  verifierTentatives(tentatives);
});

test('V1 (avant) : le pointage de A en file sous la session de B empêche la proposition de mise à jour', async () => {
  await changerDeServeur(V1);
  page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await entreeDeLaPage(page)).toBe(V1.entree);
  await expect(page.locator('input[type="password"]')).toBeVisible();
  uuid = await poserEnFile(A.id);
  await connecter(B);
  await retourDuReseau();
  await expect(page.getByText(PHRASE_ANCIENNE).first(), 'V1 compte l\'élément de A comme une attente de B').toBeVisible();
  await changerDeServeur(V2);
  expect(await chercherMiseAJour(page)).toMatchObject({ attente: 'installed' });
  await page.waitForTimeout(3000);
  await expect(boutonMiseAJour(), 'V1 : mise à jour prête, jamais proposée').toHaveCount(0);
  await expect(fenetreMiseAJour()).toHaveCount(0);
  expect((await file()).elements).toEqual([`${uuid}|${A.id}`]);
  expect(journal(uuid), 'rien n\'est parti sous B').toBe('aucun');
});

test('passage à V2 : la file survit au changement de version, format inchangé', async () => {
  // V1 se recharge seule au changement de service worker : la page est
  // relue jusqu'à porter le bundle V2, sans rechargement de plus.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const change = new Promise((ok) => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); });
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    await change;
  }).catch(() => { /* contexte détruit par le rechargement de V1 */ });
  await expect.poll(() => entreeDeLaPage(page).catch(() => null), { timeout: 20_000 }).toBe(V2.entree);
  await page.waitForLoadState('load');
  await expect.poll(() => etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await file()).toEqual({ version: 7, elements: [`${uuid}|${A.id}`] });
  await expect(page.locator('button[title="Mon compte"]').first(), 'la session de B est gardée').toBeVisible();
});

test('V2 : l\'élément de A est annoncé à part et la mise à jour est proposée à B ; il part ensuite sous la session de A', async () => {
  await retourDuReseau();
  await expect(page.getByText(PHRASE_AUTRE).first()).toBeVisible();
  await expect(page.getByText(PHRASE_ANCIENNE), 'plus compté comme une attente de B').toHaveCount(0);
  await changerDeServeur(V1);
  expect(await chercherMiseAJour(page)).toMatchObject({ attente: 'installed' });
  await expect(boutonMiseAJour().first(), 'mise à jour proposée malgré l\'élément de A').toBeVisible();
  await expect(fenetreMiseAJour(), 'fenêtre de mise à jour ouverte').toBeVisible();
  await page.screenshot({ path: test.info().outputPath('v2-mise-a-jour-proposee.png') });
  expect((await file()).elements, 'l\'élément de A reste en file').toEqual([`${uuid}|${A.id}`]);
  expect(journal(uuid)).toBe('aucun');
  await fenetreMiseAJour().getByRole('button', { name: /Plus tard/ }).click();
  expect(await entreeDeLaPage(page), 'rien n\'est appliqué sans le geste').toBe(V2.entree);
  await deconnecter();
  await connecter(A);
  await retourDuReseau();
  await expect.poll(() => journal(uuid), { timeout: 15_000 }).toBe(`${A.id}|true`);
  await expect.poll(async () => (await file()).elements, { timeout: 10_000 }).toEqual([]);
});
