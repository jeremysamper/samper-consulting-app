// PV-04, partie file hors ligne (plan B1-QA ; constat de QA-L-b dans
// pv-deux-appareils.pv.mjs, batterie depuis QA-L-c, décision L-B-7), sur le V2
// installé (le dossier courant), base locale de la chaîne. Issues imposées.
//
//   npm run test:pwa (après node devenv/scripts/generations-pwa.mjs)
//
// Le patron de deux maisons (patron_multi) compte hors ligne une quantité de
// l'inventaire en cours d'Alpha, passe sur Bêta par le sélecteur du titre,
// puis le réseau revient. Imposé : la quantité part vers l'inventaire d'Alpha
// (journal hors ligne « etab-alpha, envoyée, 5 »), l'inventaire d'Alpha la
// porte, l'écran reste sur Bêta et n'y montre rien d'Alpha, la file se vide.
// La partie « import ouvert pendant le changement de maison » reste un constat
// (QALB-5 et QALB-6, en B2) dans pv-deux-appareils.pv.mjs.
// Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const MULTI = PERSONAS.find((p) => p.cle === 'patron_multi');
const INV = 'pwa-file-maison-inv';
const PRODUIT = 'Farine de la file entre deux maisons';
const L = sqlTexte;
const tentatives = [];
let serveur = null;
let contexte = null;

const etatInv = () => psql(`select coalesce((select statut || '|' || coalesce(lignes->0->>'stockReel', '-') || '|' || coalesce(lignes->1->>'stockReel', '-')
  from public.inventaires where id = ${L(INV)}), 'absent');`);
const saisies = () => psql(`select coalesce(string_agg(coalesce(etablissement_id, '-') || '|' || applique || '|' || coalesce(raison, '-') || '|' || stock_reel, ',' order by created_at), '-')
  from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};`);
const nomMaison = (id) => psql(`select nom from public.etablissements where id = ${L(id)};`);

function poserInventaire() {
  retirer();
  psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
  values (${L(INV)}, ${L(A)}, current_date, 'Général', 'en cours', 0,
  ${L(JSON.stringify(['l1', 'l2'].map((id) => ({ id, produit: id === 'l1' ? PRODUIT : `${PRODUIT} ${id}`, unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: null, valeur: 0 }))))}::jsonb);`);
}
function retirer() {
  psql(`delete from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};
delete from public.inventaire_modifs_offline where inventaire_id = ${L(INV)};
delete from public.inventaires where id = ${L(INV)};
delete from public.journal_activite where ligne_id = ${L(INV)};`);
}
const restes = () => psql(`select (select count(*) from public.inventaires where id = ${L(INV)})
  + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)})
  + (select count(*) from public.inventaire_modifs_offline where inventaire_id = ${L(INV)})
  + (select count(*) from public.journal_activite where ligne_id = ${L(INV)});`);

/** Maison active : sc_current_etab est une chaîne encodée en JSON ("\"etab-alpha\""). */
const MAISON_ACTIVE = () => { const v = localStorage.getItem('sc_current_etab'); try { return JSON.parse(v); } catch { return v; } };

/** Choisit une maison par le sélecteur du titre, comme une personne. Sans effet si elle est déjà active. */
async function choisirMaison(page, etab) {
  if (await page.evaluate(MAISON_ACTIVE) === etab) return;
  // Le bouton porte title="Changer d'établissement", mais son nom accessible est son
  // texte (titre de la page et maison) : on le prend par sa classe, visible.
  await page.locator('button.sc-title-switch:visible').first().click();
  await page.getByRole('menuitemradio', { name: nomMaison(etab) }).click();
  await expect.poll(() => page.evaluate(MAISON_ACTIVE), { timeout: 10_000 }).toBe(etab);
}

/** Écran de comptage de l'inventaire posé ; la page est rechargée pour relire la base.
 *  Après un rechargement, l'Inventaire peut rouvrir directement l'écran de comptage
 *  de l'inventaire en cours (constat du 05.12.2026) : « Je compte » n'est alors pas proposé. */
async function ouvrirComptage(page) {
  await page.reload();
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
  await page.evaluate(() => window.setPage('inventaire'));
  const champ = page.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  const jeCompte = page.getByRole('button', { name: /Je compte/ }).first();
  await expect(champ.or(jeCompte)).toBeVisible({ timeout: 20_000 });
  if (!(await champ.isVisible())) await jeCompte.click({ timeout: 20_000 });
  await expect(champ).toBeVisible({ timeout: 20_000 });
}

test.beforeAll(async () => {
  retirer();
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
});

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
});

test('PV-04 : quantité comptée hors ligne dans Alpha, passage sur Bêta, retour du réseau : la quantité part vers l\'inventaire d\'Alpha, rien d\'Alpha ne s\'affiche dans Bêta, la file se vide', async () => {
  const { V2 } = lireGenerations();
  contexte = await ouvrirNavigateur(nouveauProfil('pwa-file-maison-multi'), tentatives);
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(MULTI.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);

  await choisirMaison(page, A);
  poserInventaire();
  await ouvrirComptage(page);
  await contexte.setOffline(true);
  const champ = page.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  await champ.fill('5');
  await champ.press('Enter');
  const file = page.getByText('Hors ligne : 1 quantité d\'inventaire en attente de synchronisation');
  await expect(file).toBeVisible({ timeout: 15_000 });
  expect(saisies(), 'rien n\'est parti hors ligne').toBe('-');
  await choisirMaison(page, B);
  await contexte.setOffline(false);
  await expect.poll(saisies, { timeout: 30_000 }).toBe(`${A}|true|-|5`);
  expect(etatInv(), 'l\'inventaire d\'Alpha porte la quantité').toBe('en cours|5|-');
  expect(await page.evaluate(MAISON_ACTIVE), 'l\'écran reste sur Bêta').toBe(B);
  await expect(page.getByText(PRODUIT)).toHaveCount(0);
  await expect(page.getByText(/Hors ligne : \d+ quantit/)).toHaveCount(0, { timeout: 15_000 });
  await page.screenshot({ path: test.info().outputPath('pv04-beta-apres-rejeu.png') });
});
