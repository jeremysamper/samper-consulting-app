// Suppression d'un établissement fermée (lot P0-B-E3-B-CORRECTIF, étage P0,
// 20261205_etablissements_suppression_fermee posée par la synchronisation).
//
// Une maison d'essai, Gamma, rattachée à personne d'autre qu'une personne
// d'essai, porte un horaire et ses groupes du planning. Le consultant du semis
// (rattaché à Alpha et Bêta, pas à Gamma) ouvre Paramètres, qui liste toutes
// les maisons :
//   - vrai V1 installé (8070a382, ancien bundle encore servi) : « Supprimer
//     l'établissement », puis « Supprimer » dans la confirmation ; la base
//     refuse (42501), l'écran affiche le refus, rien n'est effacé ;
//   - V2 (dossier courant) : « Supprimer l'établissement » ouvre la phrase de
//     maintenance ; aucune requête de suppression ne part, rien n'est effacé.
// Chaque génération a son propre profil de navigateur. Gamma est retirée à la
// fin, contrôle à zéro.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const CONSULTANT = PERSONAS.find((p) => p.cle === 'consultant');
const GAMMA = 'e2e-e3b-gamma';
const NOM = 'Maison Gamma (essai PWA)';
const MEMBRE = '00000000-0000-4000-8000-0000000e3b21';
const HORAIRE = 'e2e-e3b-gamma-horaire';
const REFUS = 'Suppression impossible. Vous n\'avez pas le droit de faire cette action.';
const tentatives = [];
let contexte = null;
let serveur = null;
let page = null;
let suppressions = [];

/** Fiche, horaires et groupes du planning de Gamma. */
const etatGamma = () => psql(`select (select count(*) from public.etablissements where id = '${GAMMA}')
  || ',' || (select count(*) from public.shifts where etablissement_id = '${GAMMA}')
  || ',' || (select count(*) from public.planning_groupes where etablissement_id = '${GAMMA}');`);

function retirer() {
  psql(`delete from public.etablissements where id = '${GAMMA}';
delete from public.profiles where id = ${sqlTexte(MEMBRE)};`);
}

async function capturer(nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0);
  await page.screenshot({ path: test.info().outputPath(nom) });
}

/** Installe la génération, connecte le consultant et ouvre « Gérer » de Gamma dans Paramètres. */
async function ouvrirGamma(generation, nomProfil) {
  if (serveur) await serveur.arreter();
  serveur = await servir(generation.racine);
  contexte = await ouvrirNavigateur(nouveauProfil(nomProfil), tentatives);
  page = await contexte.newPage();
  suppressions = [];
  page.on('response', (r) => {
    if (r.request().method() === 'DELETE' && r.url().includes('/rest/v1/etablissements')) suppressions.push(r.status());
  });
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && r.url().includes('/rest/v1/etablissements')) suppressions.push('envoyée');
  });
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), `bundle ${generation.nom}`).toBe(generation.entree);
  await page.locator('input[type="email"]').fill(CONSULTANT.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.evaluate(() => window.setPage('parametres'));
  const nom = page.getByText(NOM, { exact: true });
  await expect(nom).toBeVisible({ timeout: 15_000 });
  const ligne = page.locator('div').filter({ has: nom }).filter({ has: page.getByRole('button', { name: 'Gérer' }) }).last();
  await ligne.getByRole('button', { name: 'Gérer' }).click();
  const menu = page.getByRole('dialog').filter({ hasText: 'Supprimer l\'établissement' });
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: /Supprimer l'établissement/ }).click();
}

async function fermer() {
  if (contexte) await contexte.close();
  contexte = null;
}

test.beforeAll(() => {
  retirer();
  psql(`begin;
insert into public.etablissements (id, nom) values ('${GAMMA}', ${sqlTexte(NOM)});
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values (${sqlTexte(MEMBRE)}, 'membre.gamma.e3b@essai.test', 'Essai', 'Membre Gamma', 'cuisinier', array['${GAMMA}'], true);
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut)
  values ('${HORAIRE}', '${GAMMA}', ${sqlTexte(MEMBRE)}, '2027-06-07', '09:00', '14:00', 0, 'simple', 'confirmé');
commit;`);
  const [maison, horaires, groupes] = etatGamma().split(',');
  expect(maison).toBe('1');
  expect(horaires).toBe('1');
  expect(Number(groupes)).toBeGreaterThan(0);
  expect(psql(`select count(*) from public.profiles where id = ${sqlTexte(CONSULTANT.id)} and '${GAMMA}' = any(etablissement_ids);`), 'Gamma hors des maisons du consultant').toBe('0');
});

test.afterAll(async () => {
  await fermer();
  if (serveur) await serveur.arreter();
  retirer();
  expect(psql(`select (select count(*) from public.etablissements where id = '${GAMMA}') + (select count(*) from public.profiles where id = ${sqlTexte(MEMBRE)}) + (select count(*) from public.shifts where id = '${HORAIRE}');`), 'Gamma retirée').toBe('0');
  verifierTentatives(tentatives);
});

test('ancien bundle V1 installé : « Supprimer » dans la confirmation, la base refuse (42501), le refus s\'affiche, Gamma, son horaire et ses groupes restent', async () => {
  const { V1 } = lireGenerations();
  const avant = etatGamma();
  await ouvrirGamma(V1, 'e3b-v1');
  await expect(page.getByText('Confirmer la suppression')).toBeVisible();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.getByText(REFUS)).toBeVisible({ timeout: 15_000 });
  await capturer('v1-suppression-refusee.png');
  expect(suppressions, 'une requête de suppression, refusée par la base').toEqual(['envoyée', 403]);
  await expect(page.getByText('Confirmer la suppression'), 'la confirmation reste ouverte').toBeVisible();
  expect(etatGamma(), 'rien n\'est effacé').toBe(avant);
  await fermer();
});

test('V2 (dossier courant) : « Supprimer l\'établissement » ouvre la phrase de maintenance, aucune requête de suppression, rien n\'est effacé', async () => {
  const { V2 } = lireGenerations();
  const avant = etatGamma();
  await ouvrirGamma(V2, 'e3b-v2');
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Rien n\'a été effacé.' });
  await expect(fenetre).toBeVisible();
  await expect(fenetre.getByText('La suppression d\'un établissement ne se fait pas dans l\'application.')).toBeVisible();
  await expect(fenetre.getByText(NOM, { exact: true })).toBeVisible();
  await expect(fenetre.getByRole('button', { name: 'Supprimer', exact: true })).toHaveCount(0);
  await capturer('v2-suppression-maintenance.png');
  await fenetre.getByRole('button', { name: 'Compris' }).click();
  await expect(fenetre).toHaveCount(0);
  expect(suppressions, 'aucune requête de suppression').toEqual([]);
  expect(etatGamma(), 'rien n\'est effacé').toBe(avant);
  await fermer();
});
