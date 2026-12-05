// Liste des personnes laissée sur un appareil partagé (B1-QA, D12, constat I-6).
//
// Rôles et accès (consultant seul : peutAdministrerCompte) gardait la liste des
// comptes qu'il voit dans le stockage de l'appareil (sc_utilisateurs). Le
// démarrage la relisait dans DEMO_DATA.utilisateurs avant la relecture de
// Supabase, et la déconnexion ne la retirait pas. Parcours sur la vraie
// génération V2 (dossier courant) servie en localpwa, un seul profil de
// navigateur, contre la base locale, sans aucune écriture en base :
//   1. le consultant ouvre Rôles et accès, puis se déconnecte : aucune personne
//      d'Alpha ne reste sur l'appareil ;
//   1b. cuisinier_beta se connecte aussitôt, sans rechargement (la déconnexion
//      ne recharge pas la page), relecture des profils coupée : sa session ne
//      garde pas la liste lue par le compte précédent ;
//   2. cuisinier_beta démarre l'application et se connecte : sa session ne lit
//      aucune personne d'Alpha, ni au démarrage ni après la relecture de
//      Supabase, et aucun nom d'Alpha ne s'affiche dans le Planning ;
//   3. même chose quand la relecture des profils échoue (réseau coupé pour
//      elle seule) : la session ne retombe pas sur une liste d'un autre compte ;
//   4. rechargement d'une session ouverte, relecture des profils retenue : rien
//      d'Alpha au démarrage de la session.
// Seuil de D12 (plan B1-QA, 3.1) : une donnée d'un compte d'Alpha qui s'affiche
// ou se lit dans la session de Bêta est une exposition. Le constat de chaque
// scénario (nombres et noms de champs seulement, jamais un nom ni une adresse)
// est écrit dans la sortie du parcours (constat-d12.json).
//
// Le plan prévoyait patron_alpha au scénario 1 : seul le consultant ouvre Rôles
// et accès, seul écrivain de la clé. Un compte d'une seule maison ne peut pas
// changer de maison : le scénario 4 recharge la session au lieu d'en changer.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql } from '../../devenv/tests/outils.mjs';
import { PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, etatSw } from './navigateur-pwa.mjs';


const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const CONSULTANT = persona('consultant');
const BETA = persona('cuisinier_beta');
const CLE = 'sc_utilisateurs';
const LECTURE_PROFILS = /\/rest\/v1\/profiles\?.*order=nom/;
const tentatives = [];
const constat = {};
let contexte = null;
let serveur = null;
let page = null;
let idsAlpha = [];
let nomsAlpha = [];

const lignes = (sql) => psql(sql).split('\n').map((l) => l.trim()).filter(Boolean);

/** Personnes rangées dans la clé de l'appareil : nombres et noms de champs seulement. */
const lireCle = () => page.evaluate(({ cle, ids }) => {
  const brut = localStorage.getItem(cle);
  if (!brut) return { presente: false, personnes: 0, alpha: 0, champs: [] };
  const liste = JSON.parse(brut);
  return { presente: true, personnes: liste.length, alpha: liste.filter((u) => ids.includes(u.id)).length, champs: Object.keys(liste[0] || {}).sort() };
}, { cle: CLE, ids: idsAlpha });

/** Personnes d'Alpha lues par la session dans DEMO_DATA.utilisateurs. */
const alphaEnMemoire = () => page.evaluate((ids) => (window.DEMO_DATA?.utilisateurs || []).filter((u) => ids.includes(u?.id)).length, idsAlpha);

/** Noms d'Alpha affichés dans la page (texte visible). */
const nomsAlphaAffiches = () => page.evaluate((noms) => {
  const texte = document.body.innerText;
  return noms.filter((n) => texte.includes(n)).length;
}, nomsAlpha);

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

/** Ouvre la semaine de l'équipe du Planning et rend le nombre de noms d'Alpha affichés. */
async function nomsDansLePlanning() {
  await page.evaluate(() => window.setPage('planning'));
  await expect(page.getByRole('heading', { level: 1, name: /Planning/ })).toBeVisible();
  await page.getByRole('button', { name: /La semaine de l'équipe/ }).click();
  await page.waitForTimeout(1500);
  return nomsAlphaAffiches();
}

test.beforeAll(async () => {
  // Comptes d'Alpha seule, et leurs noms complets s'ils ne sont pas aussi ceux
  // d'une personne de Bêta (données synthétiques, tirées à chaque remise à zéro).
  idsAlpha = lignes("select id from public.profiles where etablissement_ids = array['etab-alpha']::text[] order by id;");
  const nomsBeta = new Set(lignes("select prenom || ' ' || nom from public.profiles where 'etab-beta' = any (etablissement_ids);"));
  nomsAlpha = lignes("select prenom || ' ' || nom from public.profiles where etablissement_ids = array['etab-alpha']::text[] and coalesce(prenom, '') <> '' and coalesce(nom, '') <> '';")
    .filter((n) => !nomsBeta.has(n));
  expect(idsAlpha.length, 'comptes d\'Alpha seule semés').toBeGreaterThan(3);
  expect(nomsAlpha.length).toBeGreaterThan(0);
  serveur = await servir(lireGenerations().V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('appareil-partage-utilisateurs'), tentatives);
  page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
});

test.afterAll(async () => {
  fs.writeFileSync(test.info().outputPath('constat-d12.json'), JSON.stringify(constat, null, 2));
  console.log(`Constat D12 : ${JSON.stringify(constat)}`);
  if (contexte) await contexte.close();
  if (serveur) await serveur.arreter();
  verifierTentatives(tentatives);
});

test('D12 : aucune personne d\'Alpha ne reste sur l\'appareil, ne se lit ni ne s\'affiche dans une session de Bêta', async () => {
  test.setTimeout(300_000);
  await test.step('1. le consultant ouvre Rôles et accès puis se déconnecte : aucune personne d\'Alpha ne reste sur l\'appareil', async () => {
    await connecter(CONSULTANT);
    await page.evaluate(() => window.setPage('roles'));
    await expect(page.getByLabel('Chercher une personne')).toBeVisible();
    await expect.poll(alphaEnMemoire, { message: 'Rôles a lu la liste des personnes' }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    constat.s1 = { cleApresRoles: await lireCle() };
    await deconnecter();
    constat.s1.cleApresDeconnexion = await lireCle();
    expect.soft(constat.s1.cleApresDeconnexion.alpha, 'personnes d\'Alpha laissées sur l\'appareil').toBe(0);
  });

  await test.step('1b. sans rechargement, relecture des profils en échec : la session de cuisinier_beta ne garde pas la liste du compte précédent', async () => {
    let coupees = 0;
    const couper = (route) => { coupees += 1; return route.abort('failed'); };
    await contexte.route(LECTURE_PROFILS, couper);
    await connecter(BETA);
    await expect.poll(() => coupees, { timeout: 30_000, message: 'relecture des profils coupée' }).toBeGreaterThan(0);
    await page.waitForTimeout(2000);
    constat.s1b = { relecturesCoupees: coupees, apresEchec: await alphaEnMemoire() };
    constat.s1b.nomsAffiches = await nomsDansLePlanning();
    await contexte.unroute(LECTURE_PROFILS, couper);
    await deconnecter();
    expect.soft(constat.s1b.apresEchec, 'personnes d\'Alpha lues après l\'échec de la relecture, sans rechargement').toBe(0);
    expect.soft(constat.s1b.nomsAffiches, 'noms d\'Alpha affichés').toBe(0);
  });

  await test.step('2. cuisinier_beta démarre puis se connecte : sa session ne lit aucune personne d\'Alpha, aucun nom d\'Alpha ne s\'affiche', async () => {
    await page.reload();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    constat.s2 = { demarrage: await alphaEnMemoire() };
    const reponse = page.waitForResponse(LECTURE_PROFILS);
    await connecter(BETA);
    const profils = await (await reponse).json();
    await expect.poll(() => page.evaluate(() => window.DEMO_DATA?.utilisateurs?.length), { message: 'relecture de Supabase faite' }).toBe(profils.length);
    constat.s2.profilsLus = profils.length;
    constat.s2.alphaDansLaRelecture = profils.filter((p) => idsAlpha.includes(p.id)).length;
    constat.s2.apresRelecture = await alphaEnMemoire();
    constat.s2.nomsAffiches = await nomsDansLePlanning();
    constat.s2.cle = await lireCle();
    expect.soft(constat.s2.alphaDansLaRelecture, 'la base ne rend aucune personne d\'Alpha à cuisinier_beta').toBe(0);
    expect.soft(constat.s2.demarrage, 'personnes d\'Alpha lues au démarrage').toBe(0);
    expect.soft(constat.s2.apresRelecture, 'personnes d\'Alpha lues après la relecture').toBe(0);
    expect.soft(constat.s2.nomsAffiches, 'noms d\'Alpha affichés').toBe(0);
    expect.soft(constat.s2.cle.alpha, 'personnes d\'Alpha sur l\'appareil').toBe(0);
  });

  await test.step('3. relecture des profils en échec : la session de cuisinier_beta ne retombe pas sur une liste d\'un autre compte', async () => {
    await deconnecter();
    // Interception au niveau du contexte : elle voit aussi une requête passée
    // par le service worker. Le compteur dit si la relecture a bien échoué.
    let coupees = 0;
    const couper = (route) => { coupees += 1; return route.abort('failed'); };
    await contexte.route(LECTURE_PROFILS, couper);
    await page.reload();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await connecter(BETA);
    await expect.poll(() => coupees, { timeout: 30_000, message: 'relecture des profils coupée' }).toBeGreaterThan(0);
    await page.waitForTimeout(2000);
    constat.s3 = { relecturesCoupees: coupees, apresEchec: await alphaEnMemoire() };
    constat.s3.nomsAffiches = await nomsDansLePlanning();
    constat.s3.cle = await lireCle();
    await contexte.unroute(LECTURE_PROFILS, couper);
    expect.soft(constat.s3.apresEchec, 'personnes d\'Alpha lues après l\'échec de la relecture').toBe(0);
    expect.soft(constat.s3.nomsAffiches, 'noms d\'Alpha affichés').toBe(0);
    expect.soft(constat.s3.cle.alpha, 'personnes d\'Alpha sur l\'appareil').toBe(0);
  });

  await test.step('4. rechargement d\'une session ouverte, relecture retenue : rien d\'Alpha au démarrage de la session', async () => {
    let liberer = null;
    let retenues = 0;
    const retenue = new Promise((ok) => { liberer = ok; });
    const retenir = async (route) => { retenues += 1; await retenue; await route.continue(); };
    await contexte.route(LECTURE_PROFILS, retenir);
    await page.reload();
    await expect.poll(() => retenues, { timeout: 30_000, message: 'relecture des profils retenue' }).toBeGreaterThan(0);
    constat.s4 = { relecturesRetenues: retenues, demarrageSession: await alphaEnMemoire() };
    liberer();
    await expect(page.locator('button[title="Mon compte"]').first()).toBeVisible();
    await expect.poll(alphaEnMemoire, { timeout: 15_000 }).toBe(0);
    constat.s4.cle = await lireCle();
    await contexte.unroute(LECTURE_PROFILS, retenir);
    expect.soft(constat.s4.demarrageSession, 'personnes d\'Alpha lues au démarrage de la session').toBe(0);
    expect.soft(constat.s4.cle.alpha, 'personnes d\'Alpha sur l\'appareil').toBe(0);
  });
});
