// File hors ligne de l'Inventaire (I-5), réserve R3 de la revue P0-B-24 :
// reproduction sur le vrai V1 installé (8070a382), avant tout changement de
// src/services/offline/inventaireSync.js. V1 et le dossier courant avaient le
// même code de file à cette date : ce que V1 montre ici est ce que l'appareil
// faisait jusqu'à l'étape 4, et ce que les anciens bundles font encore.
//
// Deux défauts lus dans le code (P0-B-24-07), à voir en vrai :
//   1. un élément de file sans identité (userId absent) est rejoué sous la
//      session présente, quelle qu'elle soit, et appliqué à son nom ;
//   2. une quantité qu'une erreur métier refuse dix fois de suite est retirée
//      de la file, sans message ; la base ne l'a jamais reçue.
// Les éléments sont posés dans la file IndexedDB de l'appareil (même forme que
// queueSaisie), le rejeu est déclenché par l'événement « online », comme au
// retour du réseau. Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const RESP = PERSONAS.find((p) => p.cle === 'resp_cuisine_alpha');
const INV = 'e2e-r3-inv-1';
const L = sqlTexte;
const tentatives = [];
const erreursConsole = [];
let contexte = null;
let page = null;
let serveur = null;

const journal = (ligne) => psql(`select coalesce(string_agg(user_id || '|' || applique || '|' || coalesce(raison, '-') || '|' || stock_reel, ',' order by created_at), '-')
  from public.inventaire_saisies_offline where inventaire_id = ${L(INV)} and ligne_id = ${L(ligne)};`);
const quantite = (ligne) => psql(`select coalesce((select l->>'stockReel' from public.inventaires i, jsonb_array_elements(i.lignes) l where i.id = ${L(INV)} and l->>'id' = ${L(ligne)}), '-');`);

function retirer() {
  psql(`delete from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};
delete from public.inventaire_modifs_offline where inventaire_id = ${L(INV)};
delete from public.inventaires where id = ${L(INV)};
delete from public.journal_activite where ligne_id = ${L(INV)};`);
}
const restes = () => psql(`select (select count(*) from public.inventaires where id = ${L(INV)})
  + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)})
  + (select count(*) from public.journal_activite where ligne_id = ${L(INV)});`);

/** Pose un élément dans la file de l'appareil (base samper-offline, magasin inventaire-queue). */
const deposer = (item) => page.evaluate((it) => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const db = r.result;
    const tx = db.transaction('inventaire-queue', 'readwrite');
    tx.objectStore('inventaire-queue').put(it);
    tx.oncomplete = () => { db.close(); ok(true); };
    tx.onerror = () => { db.close(); ko(tx.error); };
  };
}), item);

/** Relit la file de l'appareil. */
const lireFile = () => page.evaluate(() => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const db = r.result;
    const q = db.transaction('inventaire-queue', 'readonly').objectStore('inventaire-queue').getAll();
    q.onsuccess = () => { db.close(); ok(q.result || []); };
    q.onerror = () => { db.close(); ko(q.error); };
  };
}));
const tentativesDe = async (cle) => {
  const item = (await lireFile()).find((x) => x.cle === cle);
  return item ? item.attempts || 0 : null;
};
const declencherRejeu = () => page.evaluate(() => window.dispatchEvent(new Event('online')));

const element = (ligne, extra) => ({
  cle: `${INV}::${ligne}`, clientUuid: randomUUID(), inventaireId: INV, ligneId: ligne,
  produit: `Produit R3 ${ligne}`, unite: 'kg', stockReel: 4, compteLe: new Date().toISOString(),
  userId: RESP.id, etablissementId: A, createdAt: Date.now(), attempts: 0, ...extra,
});

test.beforeAll(async () => {
  retirer();
  psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
  values (${L(INV)}, ${L(A)}, current_date, 'Général', 'en cours', 0,
  ${L(JSON.stringify([
    { id: 'l1', produit: 'Produit R3 l1', unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: null, valeur: 0 },
    { id: 'l2', produit: 'Produit R3 l2', unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: null, valeur: 0 },
  ]))}::jsonb);`);
  const { V1 } = lireGenerations();
  serveur = await servir(V1.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('r3-cuisine-v1'), tentatives);
  page = await contexte.newPage();
  page.on('console', (m) => { if (m.type() === 'error') erreursConsole.push(m.text()); });
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V1').toBe(V1.entree);
  await page.locator('input[type="email"]').fill(RESP.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => !!window.SB?.client);
});

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
});

test('V1, R3 reproduit : une quantité en file sans identité est rejouée sous la session présente et appliquée à son nom', async () => {
  await deposer(element('l1', { userId: null }));
  await declencherRejeu();
  await expect.poll(() => journal('l1'), { timeout: 30_000 }).toBe(`${RESP.id}|true|-|4`);
  await expect.poll(async () => (await lireFile()).length, { timeout: 15_000 }).toBe(0);
  expect(quantite('l1'), 'la quantité est appliquée à l\'inventaire').toBe('4');
  test.info().annotations.push({ type: 'R3, élément sans identité (V1)', description: 'rejoué sous la session de la personne connectée, journalisé et appliqué à son nom ; l\'appareil ne sait pas qui a compté' });
});

test('V1, R3 reproduit : une quantité refusée par une erreur métier est retirée de la file au dixième refus, sans message ; ni l\'appareil ni la base ne la gardent', async () => {
  const item = element('l2', { stockReel: -1 });
  await deposer(item);
  let tours = 0;
  for (;;) {
    const avant = await tentativesDe(item.cle);
    if (avant === null || tours >= 15) break;
    await declencherRejeu();
    await expect.poll(() => tentativesDe(item.cle), { timeout: 15_000 }).not.toBe(avant);
    tours += 1;
  }
  expect(await tentativesDe(item.cle), 'l\'élément a quitté la file').toBe(null);
  expect(tours, 'dix rejeux au plus (le minuteur de reprise peut en jouer un)').toBeLessThanOrEqual(10);
  expect(journal('l2'), 'la base n\'a rien reçu (refus avant toute écriture)').toBe('-');
  expect(quantite('l2')).toBe('-');
  expect(erreursConsole.some((m) => /Saisie abandonnée après erreurs métier répétées/.test(m)), 'seule trace : la console').toBe(true);
  await expect(page.getByText(/abandonn|régularis|n'a pas pu être enregistrée/i)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('v1-r3-abandon-sans-message.png') });
  const constat = `retirée après ${tours} rejeux déclenchés, sans message ; trace seulement dans la console ; aucune ligne dans la base`;
  test.info().annotations.push({ type: 'R3, abandon après dix erreurs (V1)', description: constat });
  console.log(`[R3 V1] ${constat}`);
});
