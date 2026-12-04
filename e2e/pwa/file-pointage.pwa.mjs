// File des pointages hors ligne sur un appareil partagé (lot P0-B-E3, E3-04,
// sections 13, 14 et 20) : le vrai build V1 (8070a382), son service worker et
// sa vraie file IndexedDB (samper-offline, punch-queue), contre la base locale.
//
// L'élément en file est posé tel que queuePunch l'écrit (punchSync.js) : le
// geste hors ligne lui-même n'est pas rejoué à l'écran, la synchronisation
// l'est, avec son vrai code et le jeton de la session ouverte. Le rejeu est
// déclenché par l'événement « online », celui que le navigateur émet au retour
// du réseau.
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import { PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir } from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const A = persona('cuisiniere_b_alpha');
const B = persona('patron_alpha');
const SHIFT = 'e2e-pq-1';
const uuids = [];
let contexte = null;
let serveur = null;
let page = null;
const tentatives = [];

const aujourdhui = () => psql(`select (now() at time zone 'Europe/Zurich')::date::text;`);
const pointages = () => psql(`select coalesce(pointage_debut::text, '-') || '|' || coalesce(pointage_fin::text, '-') from public.shifts where id = ${sqlTexte(SHIFT)};`);
const journal = (uuid) => psql(`select coalesce((select user_id || '|' || applied from public.pointages_offline where client_uuid = ${sqlTexte(uuid)}), 'aucun');`);

async function poserEnFile({ userId, type, shiftId = SHIFT, minutes = 2 }) {
  const clientUuid = randomUUID();
  uuids.push(clientUuid);
  const item = {
    clientUuid, shiftId, type, horsPlanning: false, userId, etablissementId: 'etab-alpha',
    eventAt: new Date(Date.now() - minutes * 60_000).toISOString(), createdAt: Date.now(), attempts: 0,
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
const file = () => page.evaluate(() => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const q = r.result.transaction('punch-queue', 'readonly').objectStore('punch-queue').getAll();
    q.onsuccess = () => { r.result.close(); ok(q.result.map((i) => `${i.clientUuid}|${i.userId}|${i.attempts}`)); };
    q.onerror = () => ko(q.error);
  };
}));
const enFile = async (uuid) => (await file()).some((l) => l.startsWith(`${uuid}|`));
const retourDuReseau = () => page.evaluate(() => window.dispatchEvent(new Event('online')));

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

test.beforeAll(async () => {
  const { V1 } = lireGenerations();
  // Horaire témoin du jour, de 00:00 à 06:30 : pointer_offline ne regarde que
  // la date du geste (veille, jour ou lendemain de l'horaire), jamais l'heure.
  // La garde de chevauchement (20261204c) refuse un horaire qui recoupe ceux
  // du jeu d'essai (A travaille de 09:00 à 14:30 et de 17:30 à 22:30, aucun
  // horaire semé ne commence avant 07:00) ; l'ancien 00:00 à 23:30 les
  // recouvrait.
  psql(`delete from public.shifts where id = ${sqlTexte(SHIFT)};
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut)
  values (${sqlTexte(SHIFT)}, 'etab-alpha', ${sqlTexte(A.id)}, ${sqlTexte(aujourdhui())}, '00:00', '06:30', 0, 'simple', 'confirmé');`);
  serveur = await servir(V1.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('file-pointage'), tentatives);
  page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

test.afterAll(async () => {
  if (contexte) await contexte.close();
  if (serveur) await serveur.arreter();
  psql(`delete from public.pointages_offline where client_uuid in (${uuids.map((u) => `${sqlTexte(u)}::uuid`).join(',') || 'null'});
delete from public.shifts where id = ${sqlTexte(SHIFT)};
update public.profiles set actif = true where id = ${sqlTexte(A.id)};`);
  verifierTentatives(tentatives);
});

test('appareil partagé : l\'arrivée de A, restée en file, n\'est pas rejouée sous la session de B, qui pourrait pointer pour elle ; elle part à la session suivante de A, sous son identité', async () => {
  const uuid = await poserEnFile({ userId: A.id, type: 'arrivee' });
  await connecter(B);
  expect(psql(`with jeton as materialized (select set_config('request.jwt.claims', ${sqlTexte(JSON.stringify({ sub: B.id, role: 'authenticated' }))}, false)) select public.peut_pointer_pour(${sqlTexte(A.id)}, 'etab-alpha') from jeton;`), 'B peut pointer pour A : un rejeu sous B serait accepté').toBe('t');
  await retourDuReseau();
  await page.waitForTimeout(4000);
  expect(pointages(), 'rien n\'est appliqué sous B').toBe('-|-');
  expect(journal(uuid), 'rien n\'arrive au serveur').toBe('aucun');
  expect(await enFile(uuid), 'l\'élément de A reste en file').toBe(true);
  // Caches de données du service worker (offlineCaches.js) : remplis pendant
  // la session de B, vidés à sa déconnexion ; la file, elle, reste.
  const cachesDeDonnees = () => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith('sb-') || n === 'supabase-cache').sort());
  await expect.poll(cachesDeDonnees, { timeout: 10_000, message: 'la session de B a rempli au moins un cache de données' }).not.toEqual([]);
  const pendantB = await cachesDeDonnees();
  await deconnecter();
  await expect.poll(cachesDeDonnees, { timeout: 10_000, message: 'caches de données vidés à la déconnexion' }).toEqual([]);
  test.info().annotations.push({ type: 'mesure', description: `caches de données pendant la session de B : ${pendantB.join(', ')} ; après sa déconnexion : aucun` });
  expect(await enFile(uuid), 'la déconnexion ne purge pas la file').toBe(true);
  await connecter(A);
  await retourDuReseau();
  await expect.poll(() => journal(uuid), { timeout: 15_000 }).toBe(`${A.id}|true`);
  expect(pointages()).toMatch(/^\d\d:\d\d:00\|-$/);
  await expect.poll(() => enFile(uuid), { timeout: 10_000 }).toBe(false);
});

test('rejeu refusé (horaire disparu) : le serveur garde le geste dans son journal (applied faux), l\'appareil retire l\'élément sans rien dire à la personne', async () => {
  const uuid = await poserEnFile({ userId: A.id, type: 'depart', shiftId: 'e2e-pq-absent' });
  await retourDuReseau();
  await expect.poll(() => journal(uuid), { timeout: 15_000 }).toBe(`${A.id}|false`);
  await expect.poll(() => enFile(uuid), { timeout: 10_000 }).toBe(false);
  test.info().annotations.push({ type: 'constat', description: 'not_applied : élément retiré de la file sans avis ; seule trace, la ligne de pointages_offline (applied = false), qu\'aucun écran ne montre (inventaire, I-2 corrigé).' });
});

test('compte désactivé pendant que son départ attend : au rechargement, l\'écran « Accès suspendu » s\'affiche, la file part sous son jeton encore valide, le serveur garde le geste au journal sans l\'appliquer (régularisation) et l\'appareil retire l\'élément', async () => {
  const uuid = await poserEnFile({ userId: A.id, type: 'depart', minutes: 1 });
  psql(`update public.profiles set actif = false where id = ${sqlTexte(A.id)};`);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Accès suspendu' }), 'écran du compte désactivé').toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  const trace = journal(uuid);
  const etat = pointages();
  const reste = await enFile(uuid);
  test.info().annotations.push({ type: 'mesure', description: `journal ${trace} ; pointages ${etat} ; encore en file : ${reste}` });
  expect(trace, 'le rejeu a eu lieu sous le jeton de A, désactivée ; le geste est au journal, non appliqué').toBe(`${A.id}|false`);
  expect(etat, 'le départ d\'un compte désactivé n\'est jamais appliqué automatiquement (20261203_comptes_desactives)').toMatch(/^\d\d:\d\d:00\|-$/);
  expect(reste, 'l\'appareil retire l\'élément sans avis').toBe(false);
});
