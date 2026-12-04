// Refus du Planning à l'écran, front V2 installé (lot P0-B-24-PRE, couverture
// complémentaire d'E3, remarque 6 et ligne 40P01 du Product Architect).
//
// Vrai build localpwa V2 (dossier courant), son service worker installé,
// contre la base locale qui porte la garde de chevauchement (20261204c).
// Ajout d'un horaire par « Ajouter », « Un horaire » :
//   - 23P01 réel : l'horaire recoupe un horaire de la même personne le même
//     jour ; la garde refuse, le message de la base s'affiche, rien n'est écrit ;
//   - 40P01 par erreur contrôlée : la réponse de l'ajout est remplacée par un
//     refus de verrou mortel (interception de la seule requête POST sur
//     shifts) ; le message dit de relire puis de réessayer, rien n'est écrit.
//     Aucun verrou mortel réel n'est provoqué.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const A = 'etab-alpha';
const LUNDI = '2027-05-03';
const DUBOIS = persona('cuisiniere_b_alpha');
const TEMOIN = 'e2e-refus-ecran-1';
const MESSAGE_23P01 = 'Cet horaire chevauche un autre horaire de la même personne.';
const MESSAGE_40P01 = 'Une autre modification du planning était en cours au même moment : rien n\'a été enregistré. Relisez le planning puis réessayez.';
const tentatives = [];
let contexte = null;
let serveur = null;
let page = null;

const horairesDuJour = () => psql(`select coalesce(string_agg(debut::text || '-' || fin::text, ',' order by debut), '') from public.shifts
  where etablissement_id = '${A}' and user_id = ${sqlTexte(DUBOIS.id)} and date = '${LUNDI}';`);

// Capture une fois les mouvements finis : un message qui entre part d'une
// opacité nulle (chantier mouvement), une capture trop tôt le manquerait.
async function capturer(nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0);
  await page.screenshot({ path: test.info().outputPath(nom) });
}

/** Ajout d'un horaire de 12:00 à 14:00 pour Dubois, par le formulaire complet. */
async function ajouterHoraire() {
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await page.getByRole('button', { name: /^Un horaire/ }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Nouvel horaire' });
  await expect(fenetre).toBeVisible();
  await fenetre.locator('select').first().selectOption(DUBOIS.id);
  await fenetre.locator('input[type="date"]').fill(LUNDI);
  await fenetre.locator('input[type="time"]').nth(0).fill('12:00');
  await fenetre.locator('input[type="time"]').nth(1).fill('14:00');
  await fenetre.getByRole('button', { name: 'Créer', exact: true }).click();
  // Contrôle CCNT éventuel : l'équipe peut enregistrer quand même.
  const ccnt = page.getByRole('button', { name: 'Enregistrer quand même' });
  if (await ccnt.isVisible({ timeout: 2_000 }).catch(() => false)) await ccnt.click();
}

test.beforeAll(async () => {
  const { V2 } = lireGenerations();
  psql(`delete from public.shifts where id = ${sqlTexte(TEMOIN)};
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut)
  values (${sqlTexte(TEMOIN)}, '${A}', ${sqlTexte(DUBOIS.id)}, '${LUNDI}', '10:00', '15:00', 0, 'simple', 'confirmé');`);
  serveur = await servir(V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('planning-refus-ecran'), tentatives);
  page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  test.info().annotations.push({ type: 'generation', description: `V2 ${await entreeDeLaPage(page)}` });
  await page.locator('input[type="email"]').fill(persona('patron_alpha').email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText('Maison Alpha').first()).toBeVisible();
  await page.evaluate(() => window.setPage('planning'));
  await page.getByRole('button', { name: /^Faire le planning/ }).click();
  await page.getByLabel('Semaine affichée').fill(LUNDI);
  await expect(page.getByText(/^Semaine du /).first()).toBeVisible();
});

test.afterAll(async () => {
  if (contexte) await contexte.close();
  if (serveur) await serveur.arreter();
  psql(`delete from public.shifts where etablissement_id = '${A}' and user_id = ${sqlTexte(DUBOIS.id)} and date = '${LUNDI}';`);
  verifierTentatives(tentatives);
});

test('V2 installé : un ajout qui recoupe un horaire de la même personne est refusé par la garde (23P01), le message s\'affiche, rien n\'est écrit', async () => {
  expect(horairesDuJour()).toBe('10:00:00-15:00:00');
  const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/rest/v1/shifts'));
  await ajouterHoraire();
  const r = await reponse;
  const corps = await r.json().catch(() => ({}));
  expect(corps.code, 'refus de la garde de chevauchement').toBe('23P01');
  expect(corps.details).toBe('HORAIRE_CHEVAUCHEMENT');
  await expect(page.getByText(`Enregistrement impossible. ${MESSAGE_23P01}`).first()).toBeVisible();
  await capturer('v2-refus-23p01.png');
  expect(horairesDuJour(), 'aucun horaire ajouté').toBe('10:00:00-15:00:00');
});

test('V2 installé : un ajout qui perd un verrou mortel (40P01, erreur contrôlée par interception) affiche « relisez puis réessayez », rien n\'est écrit', async () => {
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Nouvel horaire' });
  if (await fenetre.isVisible().catch(() => false)) await fenetre.getByRole('button', { name: 'Annuler', exact: true }).click();
  let interceptees = 0;
  await page.route('**/rest/v1/shifts*', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    interceptees += 1;
    return route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ code: '40P01', details: 'Process 1 waits for ShareLock on transaction 2; blocked by process 3.', hint: 'See server log for query details.', message: 'deadlock detected' }),
    });
  });
  try {
    await ajouterHoraire();
    await expect(page.getByText(`Enregistrement impossible. ${MESSAGE_40P01}`).first()).toBeVisible();
    await capturer('v2-refus-40p01.png');
  } finally {
    await page.unroute('**/rest/v1/shifts*');
  }
  expect(interceptees, 'une seule requête d\'ajout, aucune relance automatique').toBe(1);
  expect(horairesDuJour(), 'aucun horaire ajouté').toBe('10:00:00-15:00:00');
});
