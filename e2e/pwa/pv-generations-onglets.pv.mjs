// QA-L-c, PV-19 (plan B1-QA, section 2.1 ; P0-B-E3 sections 6 et 14.3, non
// exécutés en E3) : deux onglets de générations différentes pendant une
// écriture, mise à jour sans réseau, cache incomplet, réponse d'écriture
// perdue. Vrai service worker, même profil de navigateur, base locale de la
// chaîne, V1 (8070a382) et V2 (le dossier courant).
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-generations-onglets
//
// Écriture observée : une quantité comptée dans l'Inventaire (RPC
// inventaire_saisir_stock, identifiant client idempotent), par le patron
// d'Alpha. Relevés : bundle de chaque onglet, issue de l'écriture, état de la
// base. Imposé : la quantité écrite une seule fois, jamais perdue en silence.
// Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir,
  entreeDeLaPage, entreeDuServeur, etatSw, chercherMiseAJour, adressesPrecache,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const { V1, V2 } = lireGenerations();
const A = 'etab-alpha';
const L = sqlTexte;
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const INV = 'pv19-generations-inv';
const PRODUIT = 'Sucre des générations';
const tentatives = [];
const constat = {};
let serveur = null;
let contexte = null;

const etatInv = () => psql(`select coalesce((select statut || '|' || coalesce(lignes->0->>'stockReel', '-') || '|' || coalesce(lignes->1->>'stockReel', '-')
  from public.inventaires where id = ${L(INV)}), 'absent');`);
const saisies = () => psql(`select coalesce(string_agg(applique || '|' || coalesce(raison, '-') || '|' || stock_reel, ',' order by created_at), '-')
  from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};`);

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

async function changerDeServeur(generation) {
  if (serveur) await serveur.arreter();
  serveur = await servir(generation.racine);
  expect(await entreeDuServeur()).toBe(generation.entree);
}

async function connecter(page) {
  if (await page.locator('input[type="password"]').count()) {
    await page.locator('input[type="email"]').fill(PATRON.email);
    await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  }
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
}

async function ouvrirOnglet() {
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(String(e.message || e).slice(0, 200)));
  page.erreurs = erreurs;
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  return page;
}

async function ouvrirComptage(page) {
  await page.evaluate(() => window.setPage('inventaire'));
  const champ = page.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  const jeCompte = page.getByRole('button', { name: /Je compte/ }).first();
  await expect(champ.or(jeCompte)).toBeVisible({ timeout: 20_000 });
  if (!(await champ.isVisible())) await jeCompte.click({ timeout: 20_000 });
  await expect(champ).toBeVisible({ timeout: 20_000 });
  return champ;
}

test.beforeAll(async () => {
  expect(V1.entree).not.toBe(V2.entree);
  retirer();
  contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalc-generations-${Date.now().toString(36)}`), tentatives);
});

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  retirer();
  expect(psql(`select (select count(*) from public.inventaires where id = ${L(INV)}) + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)});`), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-pv19.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-19, deux onglets de générations différentes : le premier reste sur V1 et compte pendant que le second accepte V2', async () => {
  test.setTimeout(400_000);
  const c = { etapes: [] };
  constat.deux_onglets = c;
  const etape = (nom) => { c.etapes.push(`${new Date().toISOString().slice(11, 19)} ${nom}`); };
  etape('V1 servie');
  await changerDeServeur(V1);
  const t1 = await ouvrirOnglet();
  await t1.reload();
  expect(await entreeDeLaPage(t1)).toBe(V1.entree);
  await connecter(t1);
  etape('onglet 1 connecté sur V1');
  poserInventaire();
  await t1.reload();
  await connecter(t1);
  const champ = await ouvrirComptage(t1);
  etape('onglet 1 sur le comptage');
  await changerDeServeur(V2);
  const t2 = await ouvrirOnglet();
  await connecter(t2);
  etape('onglet 2 connecté');
  c.t2_avant = { entree: await entreeDeLaPage(t2) === V2.entree ? 'V2' : 'V1', sw: await chercherMiseAJour(t2) };
  // Consentement à la mise à jour dans le second onglet : bouton de l'application
  // s'il est montré, sinon le message que ce bouton envoie au service worker en attente.
  // Bouton de la fenêtre « Nouvelle version disponible » (QA-L-d, QALC-16) : celui
  // du bandeau est couvert par le voile de cette fenêtre tant qu'elle est ouverte.
  const bouton = t2.getByRole('button', { name: 'Mettre à jour maintenant', exact: true });
  await t2.reload();
  await connecter(t2);
  etape('onglet 2 rechargé');
  await t2.waitForTimeout(3_000);
  // Seul un bouton visible compte : le relevé du premier lancement a trouvé un bouton caché.
  const visible = bouton.filter({ visible: true });
  let touche = false;
  if (await visible.count()) {
    touche = await visible.first().click({ timeout: 15_000 }).then(() => true, (e) => { c.consentement_bouton = String(e.message).split(String.fromCharCode(10))[0]; return false; });
  }
  c.consentement = touche ? 'bouton' : `message SKIP_WAITING (${(await bouton.count()) ? 'bouton présent mais pas touché' : 'aucun bouton montré'})`;
  if (!touche) await t2.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration('/'); reg.waiting?.postMessage({ type: 'SKIP_WAITING' }); });
  await t2.waitForTimeout(5_000);
  // Le service worker neuf a pris la main : un rechargement de l'onglet sert V2.
  if (await entreeDeLaPage(t2).catch(() => null) !== V2.entree) await t2.reload().catch(() => {});
  etape(`consentement : ${c.consentement}`);
  await t2.waitForTimeout(5_000);
  await connecter(t2).catch(() => {});
  etape('onglet 2 après consentement');
  c.t2_apres = { entree: await entreeDeLaPage(t2).catch(() => null) === V2.entree ? 'V2' : 'V1 ou illisible', sw: await etatSw(t2).catch(() => null) };
  c.t1_pendant = { entree: await entreeDeLaPage(t1).catch(() => null) === V1.entree ? 'V1' : 'autre ou rechargé' };
  // Le premier onglet compte, s'il est encore sur son écran de comptage.
  let compte = false;
  if (await champ.isVisible().catch(() => false)) {
    await champ.fill('6', { timeout: 15_000 });
    await champ.press('Enter', { timeout: 15_000 });
    compte = true;
  } else {
    const champ2 = await ouvrirComptage(t1);
    await champ2.fill('6', { timeout: 15_000 });
    await champ2.press('Enter', { timeout: 15_000 });
    compte = 'après rechargement du premier onglet';
  }
  c.t1_comptage = compte;
  etape('onglet 1 a compté');
  await expect.poll(etatInv, { timeout: 20_000 }).toBe('en cours|6|-');
  c.base = { inventaire: etatInv(), journal_hors_ligne: saisies() };
  // Le premier onglet ouvre un module qu'il n'a pas encore chargé (morceau V1 peut-être retiré du précache).
  await t1.evaluate(() => window.setPage('haccp')).catch(() => {});
  await t1.waitForTimeout(5_000);
  c.t1_module_neuf = {
    entree: await entreeDeLaPage(t1).catch(() => null) === V2.entree ? 'V2 (rechargé)' : (await entreeDeLaPage(t1).catch(() => null) === V1.entree ? 'V1' : 'illisible'),
    page: await t1.evaluate(() => localStorage.getItem('sc_page')).catch(() => null),
    erreurs: t1.erreurs.slice(0, 5),
    ecran_erreur: await t1.getByText(/n'a pas pu (démarrer|se charger)|Rechargez la page/).count().catch(() => null),
  };
  const { urls } = await adressesPrecache(t2);
  c.precache = { v1: urls.includes(V1.entree), v2: urls.includes(V2.entree) };
  await t1.screenshot({ path: test.info().outputPath('pv19-onglet-v1.png') }).catch(() => {});
  await t2.screenshot({ path: test.info().outputPath('pv19-onglet-v2.png') }).catch(() => {});
  etape('fin');
  test.info().annotations.push({ type: 'PV-19 deux onglets', description: JSON.stringify(c) });
  await t1.close();
  await t2.close();
  expect(etatInv(), 'quantité écrite une fois').toBe('en cours|6|-');
  expect(c.t2_apres.entree, 'le second onglet est passé sur V2').toBe('V2');
});

test('PV-19, mise à jour sans réseau : V1 installée, réseau coupé, V2 publiée ; recherche refusée sans casse, page servie par le précache ; au retour du réseau, V2 attend', async () => {
  const c = {};
  // Retour à V1 installée seule : le serveur sert V1, la mise à jour vers V1 est acceptée.
  await changerDeServeur(V1);
  const page = await ouvrirOnglet();
  c.depart = { entree: await entreeDeLaPage(page) === V1.entree ? 'V1' : 'V2', sw: await chercherMiseAJour(page) };
  await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration('/'); reg.waiting?.postMessage({ type: 'SKIP_WAITING' }); });
  await page.waitForTimeout(3_000);
  await page.close();
  const p = await ouvrirOnglet();
  await p.reload();
  c.installee = await entreeDeLaPage(p) === V1.entree ? 'V1' : 'V2';
  await contexte.setOffline(true);
  await changerDeServeur(V2);
  c.recherche_hors_ligne = await chercherMiseAJour(p).then((e) => e, (e) => `refus : ${String(e.message || e).split('\n')[0].slice(0, 120)}`);
  await p.reload().catch(() => {});
  c.page_hors_ligne = { entree: await entreeDeLaPage(p).catch(() => null) === V1.entree ? 'V1 (précache)' : 'autre', sw: await etatSw(p).catch(() => null) };
  await contexte.setOffline(false);
  c.recherche_reseau_revenu = await chercherMiseAJour(p);
  c.page_apres = await entreeDeLaPage(p) === V1.entree ? 'V1 (mise à jour en attente du consentement)' : 'V2';
  constat.mise_a_jour_sans_reseau = c;
  test.info().annotations.push({ type: 'PV-19 mise à jour sans réseau', description: JSON.stringify(c) });
  await p.close();
  expect(c.installee).toBe('V1');
});

test('PV-19, cache incomplet : un morceau du précache retiré, réseau coupé, le module qui en dépend est ouvert ; ce que l\'écran montre', async () => {
  const c = {};
  const page = await ouvrirOnglet();
  await connecter(page);
  const { noms, urls } = await adressesPrecache(page);
  // Morceau du module HACCP du bundle servi (nom de fichier qui porte « haccp » ou « Haccp »).
  const cible = urls.find((u) => /\/assets\/.*haccp.*\.js$/i.test(u));
  c.morceau_retire = cible || 'aucun morceau nommé haccp dans le précache';
  if (cible) {
    await page.evaluate(async ([n, u]) => { for (const nom of n) { const cache = await caches.open(nom); for (const r of await cache.keys()) if (new URL(r.url).pathname === u) await cache.delete(r); } }, [noms, cible]);
  }
  await contexte.setOffline(true);
  await page.evaluate(() => window.setPage('haccp')).catch(() => {});
  await page.waitForTimeout(5_000);
  c.ecran = {
    page: await page.evaluate(() => localStorage.getItem('sc_page')).catch(() => null),
    texte: await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400)).catch(() => null),
    erreurs: page.erreurs.slice(0, 5),
  };
  await page.screenshot({ path: test.info().outputPath('pv19-cache-incomplet.png') }).catch(() => {});
  await contexte.setOffline(false);
  await page.reload().catch(() => {});
  await page.waitForTimeout(3_000);
  c.reseau_revenu = { texte: await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)).catch(() => null) };
  constat.cache_incomplet = c;
  test.info().annotations.push({ type: 'PV-19 cache incomplet', description: JSON.stringify(c) });
  await page.close();
});

test('PV-19, réponse d\'écriture perdue : la quantité arrive à la base, la réponse est coupée ; la file rejoue sans doublon ni perte', async () => {
  const c = {};
  const page = await ouvrirOnglet();
  await connecter(page);
  poserInventaire();
  await page.reload();
  await connecter(page);
  let coupees = 0;
  await contexte.route('**/rest/v1/rpc/inventaire_saisir_stock', async (route) => {
    if (coupees === 0) {
      coupees += 1;
      await route.fetch().catch(() => null); // la base reçoit et applique la saisie
      return route.abort('connectionreset'); // la réponse ne revient pas
    }
    return route.continue();
  });
  const champ = await ouvrirComptage(page);
  await champ.fill('4', { timeout: 15_000 });
  await champ.press('Enter', { timeout: 15_000 });
  await page.waitForTimeout(3_000);
  c.apres_coupure = {
    inventaire: etatInv(),
    file_affichee: await page.getByText(/Hors ligne : \d+ quantit|en attente de synchronisation/).allInnerTexts().catch(() => []),
    messages: (await page.locator('[role="status"], [role="alert"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean),
  };
  await expect.poll(() => page.getByText(/Hors ligne : \d+ quantit/).count(), { timeout: 60_000 }).toBe(0).catch(() => {});
  await page.waitForTimeout(2_000);
  c.apres_rejeu = { inventaire: etatInv(), journal_hors_ligne: saisies(), file_affichee: await page.getByText(/Hors ligne : \d+ quantit/).allInnerTexts().catch(() => []) };
  await contexte.unroute('**/rest/v1/rpc/inventaire_saisir_stock');
  constat.reponse_perdue = c;
  test.info().annotations.push({ type: 'PV-19 réponse perdue', description: JSON.stringify(c) });
  await page.close();
  expect(coupees, 'une réponse coupée').toBe(1);
  expect(etatInv(), 'la quantité est dans la base, une fois').toBe('en cours|4|-');
});
