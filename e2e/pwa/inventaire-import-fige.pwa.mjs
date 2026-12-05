// Import d'un classeur dans un inventaire validé (B1-QA, I-9, plan 3.2).
//
// Avant le correctif, « Importer un classeur XLSX » ouvrait le sélecteur de
// fichier, et le refus « est validé : il est figé » n'arrivait qu'après le
// choix du fichier. Parcours sur la vraie génération V2 (dossier courant)
// servie en localpwa, patron_alpha, Réglages, section Inventaire :
//   1. inventaire validé : l'entrée ouvre la fenêtre « Inventaire validé »,
//      aucun sélecteur de fichier ne s'ouvre ;
//   2. « Importer un classeur Samper » (feuilles Sec, Positif et Négatif, qui
//      créent un inventaire neuf) ouvre le sélecteur ;
//   3. « Créer un inventaire neuf » ouvre la fenêtre « Nouvel inventaire » ;
//   4. « Rouvrir l'inventaire » le repasse en cours, sans seconde question ;
//   5. inventaire en cours : l'entrée ouvre le sélecteur directement.
// Les deux inventaires d'essai sont posés en base locale, puis retirés à la
// fin, contrôle à zéro. Aucun fichier n'est choisi : rien n'est importé.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import { PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw } from './navigateur-pwa.mjs';

const A = 'etab-alpha';
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const VALIDE = { id: 'e2e-i9-inv-valide', perimetre: 'Essai I-9 validé' };
const EN_COURS = { id: 'e2e-i9-inv-en-cours', perimetre: 'Essai I-9 en cours' };
const L = sqlTexte;
const IDS = `${L(VALIDE.id)}, ${L(EN_COURS.id)}`;
const LIGNES = JSON.stringify([{ id: 'l1', produit: 'Farine d\'essai I-9', unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: 8, valeur: 16 }]);
const tentatives = [];
let contexte = null;
let serveur = null;
let page = null;
let selecteurs = 0;

const retirer = () => psql(`delete from public.inventaires where id in (${IDS});
delete from public.journal_activite where ligne_id in (${IDS});`);
const restes = () => psql(`select (select count(*) from public.inventaires where id in (${IDS}))
  + (select count(*) from public.journal_activite where ligne_id in (${IDS}));`);
const statut = (id) => psql(`select coalesce((select statut || '|' || coalesce(valide_par, '-') from public.inventaires where id = ${L(id)}), 'absent');`);

const entreeImport = () => page.getByRole('button', { name: /Importer un classeur XLSX/ });
const fenetre = () => page.getByRole('dialog', { name: 'Inventaire validé' });

async function choisirPerimetre(nom) {
  await page.getByLabel('Périmètre').selectOption(nom);
  await expect(page.locator('[data-inventaire-gerer]')).toContainText(nom);
}

/** Aucun sélecteur de fichier ouvert pendant un court délai d'observation. */
async function aucunSelecteur(avant) {
  await page.waitForTimeout(1500);
  expect(selecteurs - avant, 'sélecteur de fichier ouvert').toBe(0);
}

test.beforeAll(async () => {
  retirer();
  psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valide_par, valeur_totale, lignes)
  values (${L(VALIDE.id)}, ${L(A)}, current_date, ${L(VALIDE.perimetre)}, 'validé', ${L(PATRON.id)}, 16, ${L(LIGNES)}::jsonb),
         (${L(EN_COURS.id)}, ${L(A)}, current_date, ${L(EN_COURS.perimetre)}, 'en cours', null, 16, ${L(LIGNES)}::jsonb);`);
  expect(statut(VALIDE.id)).toBe(`validé|${PATRON.id}`);
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('inventaire-import-fige'), tentatives);
  page = await contexte.newPage();
  page.on('filechooser', () => { selecteurs += 1; });
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(PATRON.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.locator('button[title="Mon compte"]').first()).toBeVisible();
  // Réglages, section Inventaire (ouvrirCompte('inventaire_gerer') des modules).
  await page.evaluate(() => { localStorage.setItem('sc_compte_tab', 'inventaire_gerer'); window.setPage('compte'); });
  await expect(page.locator('[data-inventaire-gerer]')).toBeVisible();
});

test.afterAll(async () => {
  if (contexte) await contexte.close();
  if (serveur) await serveur.arreter();
  retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
});

test('I-9 : sur un inventaire validé, l\'import d\'un classeur dit l\'état avant le choix du fichier ; le classeur Samper reste permis ; en cours, le sélecteur s\'ouvre directement', async () => {
  test.setTimeout(240_000);
  await test.step('1. inventaire validé : la fenêtre « Inventaire validé » s\'ouvre, aucun sélecteur de fichier', async () => {
    await choisirPerimetre(VALIDE.perimetre);
    const avant = selecteurs;
    await entreeImport().click();
    await expect(fenetre()).toBeVisible();
    await expect(fenetre()).toContainText('Cet inventaire est validé : il est figé.');
    await expect(fenetre()).toContainText('Pour y importer des produits, rouvrez-le d\'abord, ou créez un inventaire neuf.');
    await expect(fenetre().getByRole('button', { name: 'Rouvrir l\'inventaire' })).toBeVisible();
    await expect(fenetre().getByRole('button', { name: 'Créer un inventaire neuf' })).toBeVisible();
    await aucunSelecteur(avant);
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0);
    await page.screenshot({ path: test.info().outputPath('i9-inventaire-valide.png') });
  });

  await test.step('2. « Importer un classeur Samper » ouvre le sélecteur', async () => {
    const choix = page.waitForEvent('filechooser');
    await fenetre().getByRole('button', { name: 'Importer un classeur Samper' }).click();
    await choix;
    await expect(fenetre()).toHaveCount(0);
  });

  await test.step('3. « Créer un inventaire neuf » ouvre la fenêtre « Nouvel inventaire »', async () => {
    const avant = selecteurs;
    await entreeImport().click();
    await fenetre().getByRole('button', { name: 'Créer un inventaire neuf' }).click();
    await expect(fenetre()).toHaveCount(0);
    const nouvel = page.getByRole('dialog', { name: 'Nouvel inventaire' });
    await expect(nouvel).toBeVisible();
    await nouvel.getByRole('button', { name: 'Annuler' }).click();
    await expect(nouvel).toHaveCount(0);
    await aucunSelecteur(avant);
  });

  await test.step('4. « Rouvrir l\'inventaire » le repasse en cours, sans seconde question', async () => {
    const avant = selecteurs;
    let questions = 0;
    const surQuestion = (d) => { questions += 1; d.dismiss(); };
    page.on('dialog', surQuestion);
    await entreeImport().click();
    await fenetre().getByRole('button', { name: 'Rouvrir l\'inventaire' }).click();
    await expect(fenetre()).toHaveCount(0);
    await expect.poll(() => statut(VALIDE.id), { timeout: 15_000 }).toBe('en cours|-');
    page.off('dialog', surQuestion);
    expect(questions, 'question du navigateur après le choix fait dans la fenêtre').toBe(0);
    await aucunSelecteur(avant);
  });

  await test.step('5. inventaire en cours : l\'entrée ouvre le sélecteur directement', async () => {
    await choisirPerimetre(EN_COURS.perimetre);
    const choix = page.waitForEvent('filechooser');
    await entreeImport().click();
    await choix;
    await expect(fenetre()).toHaveCount(0);
  });
});
