// Fenêtre de mise à jour aux niveaux 2 et 3 du registre de compatibilité (lot
// P0-B-24-PRE, couverture complémentaire d'E3 ; jamais vue en P0-B-E3).
//
// Vrai build localpwa V2 (dossier courant), service worker installé, contre la
// base locale. Le registre (public.compatibilite_capacites, écrit en local
// seulement) demande une capacité d'essai que V2 n'a pas ; une autre
// génération servie (V1) rend une mise à jour prête. La fenêtre et le bandeau
// suivent le niveau ; rien n'est appliqué sans le geste ; « Plus tard » reste.
// La capacité d'essai est retirée à la fin, le registre revient à son état.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir,
  entreeDeLaPage, entreeDuServeur, etatSw, chercherMiseAJour,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const CAPACITE = 'essai.capacite_absente';
const MESSAGE = 'Essai local : la saisie des horaires attend la nouvelle version.';
const REGISTRE = 'select count(*) || \':\' || coalesce(md5(string_agg(capacite || niveau || module || array_to_string(operations, \',\') || message, \';\' order by capacite)), \'\') from public.compatibilite_capacites;';
const tentatives = [];
let contexte = null;
let serveur = null;
let page = null;
let registreAvant = null;

const fenetre = () => page.getByRole('alertdialog');
const relireRegistre = () => page.evaluate(() => window.dispatchEvent(new Event('online')));

// Capture une fois les mouvements finis : un message qui entre part d'une
// opacité nulle (chantier mouvement), une capture trop tôt le manquerait.
async function capturer(nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0);
  await page.screenshot({ path: test.info().outputPath(nom) });
}

async function changerDeServeur(generation) {
  if (serveur) await serveur.arreter();
  serveur = await servir(generation.racine);
}

function poserNiveau(niveau) {
  psql(`insert into public.compatibilite_capacites (capacite, niveau, module, operations, message)
  values (${sqlTexte(CAPACITE)}, ${niveau}, 'planning', '{planning.saisie}', ${sqlTexte(MESSAGE)})
  on conflict (capacite) do update set niveau = excluded.niveau, maj_le = now();`);
}

test.beforeAll(async () => {
  registreAvant = psql(REGISTRE);
  psql(`delete from public.compatibilite_capacites where capacite = ${sqlTexte(CAPACITE)};`);
  contexte = await ouvrirNavigateur(nouveauProfil('registre-niveaux'), tentatives);
});

test.afterAll(async () => {
  if (contexte) await contexte.close();
  if (serveur) await serveur.arreter();
  psql(`delete from public.compatibilite_capacites where capacite = ${sqlTexte(CAPACITE)};`);
  expect(psql(REGISTRE), 'registre remis à son état de départ').toBe(registreAvant);
  verifierTentatives(tentatives);
});

test('niveau 2 (requise) : V2 sans la capacité, mise à jour prête : fenêtre « Mise à jour nécessaire », phrase du registre, « Plus tard (5 min) », rien appliqué sans le geste', async () => {
  const { V1, V2 } = lireGenerations();
  await changerDeServeur(V2);
  const entreeV2 = await entreeDuServeur();
  page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page)).toBe(entreeV2);
  poserNiveau(2);
  await page.locator('input[type="email"]').fill(PERSONAS.find((p) => p.cle === 'patron_alpha').email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await relireRegistre();
  await changerDeServeur(V1);
  expect(await chercherMiseAJour(page)).toMatchObject({ attente: 'installed' });
  await expect(fenetre()).toBeVisible({ timeout: 15_000 });
  await expect(fenetre().getByRole('heading', { name: 'Mise à jour nécessaire' })).toBeVisible();
  await expect(fenetre().getByText('Certaines actions sont suspendues sur cette version.', { exact: false })).toBeVisible();
  await expect(fenetre().getByText(MESSAGE)).toBeVisible();
  await expect(fenetre().getByRole('button', { name: 'Plus tard (5 min)' })).toBeVisible();
  await expect(page.getByRole('status').getByRole('button', { name: 'Mettre à jour' }).first(), 'le bandeau garde son bouton').toBeVisible();
  await capturer('registre-niveau-2.png');
  expect(await entreeDeLaPage(page), 'rien n\'est appliqué sans le geste').toBe(entreeV2);
  expect(await etatSw(page)).toMatchObject({ attente: 'installed' });
});

test('niveau 3 (critique) : même client, registre relu : fenêtre « Mise à jour urgente », « Plus tard » reste et la referme, rien appliqué', async () => {
  const entreeV2 = await entreeDeLaPage(page);
  poserNiveau(3);
  await relireRegistre();
  await expect(fenetre().getByRole('heading', { name: 'Mise à jour urgente' })).toBeVisible({ timeout: 15_000 });
  await expect(fenetre().getByText('Cette version n\'est plus compatible : certaines actions sont refusées.', { exact: false })).toBeVisible();
  await expect(fenetre().getByText(MESSAGE)).toBeVisible();
  await capturer('registre-niveau-3.png');
  await fenetre().getByRole('button', { name: 'Plus tard (5 min)' }).click();
  await expect(fenetre()).toHaveCount(0);
  expect(await entreeDeLaPage(page), 'jamais de mise à jour forcée').toBe(entreeV2);
  expect(await etatSw(page)).toMatchObject({ attente: 'installed' });
});
