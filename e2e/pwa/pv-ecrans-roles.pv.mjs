// QA-L-b, PV-05, PV-10 et PV-12 (plan B1-QA, section 2.1), sur le V2 installé
// (le dossier courant), base locale de la chaîne.
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-ecrans-roles
//
// PV-05 : écrans des achats rôle par rôle (Factures & achats, règlement,
// Comptabilité). Un passage par persona ; une facture d'essai posée par SQL,
// sans lecture IA. Boutons visibles relevés ; le règlement est joué par les
// boutons (« Marquer réglée », puis la fenêtre) par chaque rôle qui le voit.
// PV-10 : fenêtre « Supprimer l'établissement » de Paramètres (consultant) en
// English puis en Español, par le sélecteur de langue ; aucune de ses phrases
// envoyée à ai-proxy (glossaires depuis ced84289), le reste de la page relevé.
// PV-12 : écran Documents et import de l'Inventaire avec un patron, un
// responsable de cuisine et un cuisinier ; boutons relevés, rien n'est déposé.
//
// Constats : les boutons et pages relevés ne sont pas imposés, sauf la règle
// de PV-10 (aucune phrase de la fenêtre envoyée à l'IA) et le rangement de fin
// (contrôle à zéro).
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

// Pas de mode serial : un parcours en échec n'empêche pas les suivants (un seul
// travailleur, l'ordre reste celui du fichier).

const A = 'etab-alpha';
const L = sqlTexte;
const MARQUE = 'pv-qalb-ecr';
const DOC = `${MARQUE}-facture`;
const NUMERO = 'PV-QALB-005';
const FOURNISSEUR = 'Fournisseur QA-L-b écrans';
const ROLES_PV05 = ['consultant', 'patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'hote_alpha', 'praticien_spa_alpha'];
const ROLES_PV12 = ['patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha'];
const PHRASES_FENETRE = [
  "Supprimer l'établissement", 'Nom, type, adresse, contact, couleur et modules actifs.',
  "Se fait en maintenance. Rien n'est effacé ici.", "La suppression d'un établissement ne se fait pas dans l'application.",
  'Elle effacerait toutes ses données', 'Pour supprimer', "adressez la demande à l'administrateur", "Rien n'a été effacé.",
];
const tentatives = [];
const constat = { pv05: {}, pv10: {}, pv12: {} };
let serveur = null;
let appelsIa = [];

const personne = (cle) => PERSONAS.find((p) => p.cle === cle);
const etatDoc = () => psql(`select coalesce((select coalesce(regle_le::text, '-') || '|' || coalesce(regle_mode, '-') from public.achats_documents where id = ${L(DOC)}), 'absent');`);

function poserFacture() {
  psql(`delete from public.achats_documents where id = ${L(DOC)};
insert into public.achats_documents (id, etablissement_id, type_document, fournisseur_nom, numero, date_document, lignes, total_ht, total_ttc, tva_taux)
  values (${L(DOC)}, ${L(A)}, 'facture', ${L(FOURNISSEUR)}, ${L(NUMERO)}, current_date, '[{"libelle":"Article d''essai","montantLigne":100}]'::jsonb, 100, 108.1, 8.1);`);
}
function retirer() {
  psql(`delete from public.achats_documents where id = ${L(DOC)};
delete from public.journal_activite where ligne_id = ${L(DOC)};`);
}
const restes = () => psql(`select (select count(*) from public.achats_documents where id = ${L(DOC)})
  + (select count(*) from public.journal_activite where ligne_id = ${L(DOC)});`);

/** Un appareil neuf sur V2, la personne connectée. ai-proxy intercepté et compté. */
async function ouvrir(cle) {
  const { V2 } = lireGenerations();
  const contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalb-ecr-${cle}`), tentatives);
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-region',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  await contexte.route('**/functions/v1/ai-proxy', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' });
    let tache = '?';
    let textes = [];
    try {
      const corps = JSON.parse(req.postData() || '{}');
      tache = corps.task || '?';
      textes = corps.payload?.texts || corps.texts || [];
    } catch { /* corps illisible */ }
    appelsIa.push({ cle, tache, textes });
    return route.fulfill({ status: 503, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: 'ai-proxy absent du banc' }) });
  });
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(personne(cle).email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
  return { contexte, page };
}

async function capturer(page, nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0).catch(() => {});
  await page.screenshot({ path: test.info().outputPath(nom), fullPage: false });
}

/** Boutons visibles hors de la coque (menu, barre du haut). */
const boutonsVisibles = (page) => page.evaluate(() => {
  const vus = new Set();
  for (const b of document.querySelectorAll('button, [role="button"], [role="tab"]')) {
    if (b.closest('nav, aside, header, [role="navigation"], [data-coque], [data-no-releve]')) continue;
    const r = b.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(b).visibility === 'hidden') continue;
    const t = (b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').trim();
    if (t) vus.add(t.slice(0, 60));
  }
  return [...vus];
});

/** Paramètres : « Gérer » de la première maison (fenêtre BoutonActions, titre = son nom),
 *  puis « Supprimer l'établissement ». Libellés du français, de l'anglais et de l'espagnol. */
async function ouvrirSuppression(page) {
  await page.getByRole('button', { name: /^(Gérer|Manage|Gestionar)$/ }).first().click();
  const actions = page.getByRole('dialog').last();
  await expect(actions).toBeVisible();
  const maison = (await actions.innerText()).split('\n')[0].trim();
  await actions.getByText(/^(Supprimer l.établissement|Delete the establishment|Eliminar el establecimiento)$/).first().click();
  return maison;
}

/** Va sur une page par setPage, comme le menu ; rend la page retenue (après normalisation). */
async function aller(page, id) {
  await page.evaluate((p) => window.setPage(p), id);
  await page.waitForTimeout(1_500);
  // sc_page est écrit par scWrite, encodé en JSON.
  return page.evaluate(() => { const v = localStorage.getItem('sc_page'); try { return JSON.parse(v); } catch { return v; } });
}

test.beforeAll(async () => {
  retirer();
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
});

test.afterAll(async () => {
  if (serveur) await serveur.arreter();
  retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
  // Un fichier fixe, complété par chaque travailleur : après un échec, Playwright
  // relance un travailleur neuf et l'objet constat repart de zéro.
  const sortie = path.join(process.cwd(), 'devenv', '.resultats-e2e', 'pv-constats', 'constat-pv05-pv10-pv12.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  const avant = fs.existsSync(sortie) ? JSON.parse(fs.readFileSync(sortie, 'utf8')) : { pv05: {}, pv10: {}, pv12: {}, appels_ia: [] };
  const fusion = {
    pv05: { ...avant.pv05, ...constat.pv05 }, pv10: { ...avant.pv10, ...constat.pv10 }, pv12: { ...avant.pv12, ...constat.pv12 },
    appels_ia: [...(avant.appels_ia || []), ...appelsIa],
  };
  fs.writeFileSync(sortie, `${JSON.stringify(fusion, null, 2)}\n`);
});

test('PV-10 : fenêtre « Supprimer l\'établissement » de Paramètres en English puis en Español, sans envoyer ses phrases à ai-proxy', async () => {
  appelsIa = [];
  const { contexte, page } = await ouvrir('consultant');
  try {
    constat.pv10.page = await aller(page, 'parametres');
    constat.pv10.maison = await ouvrirSuppression(page);
    const fenetre = page.getByRole('dialog', { name: 'Supprimer l\'établissement' });
    await expect(fenetre).toBeVisible();
    constat.pv10.original = (await fenetre.innerText()).replace(/\s+/g, ' ').trim();
    for (const [langue, nom, attendu] of [
      ['en', 'English', ['An establishment cannot be deleted in the app.', 'Nothing has been deleted.', 'To delete']],
      ['es', 'Español', ['Un establecimiento no se elimina desde la aplicación.', 'No se ha borrado nada.', 'Para eliminar']],
    ]) {
      // Le sélecteur de la barre du haut reste derrière le voile de la fenêtre : la
      // fenêtre est fermée, la langue choisie, puis la fenêtre rouverte.
      await page.getByRole('dialog').getByRole('button', { name: /^(Compris|Got it|Entendido)$/ }).first().click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const choix = page.getByRole('button', { name: nom, exact: true });
      if (await choix.count()) await choix.first().click();
      else { await page.evaluate((l) => localStorage.setItem('sc_lang', l), langue); await page.reload(); await page.waitForFunction(() => typeof window.setPage === 'function'); await aller(page, 'parametres'); }
      await page.waitForTimeout(1_500);
      await ouvrirSuppression(page);
      const ouverte = page.getByRole('dialog');
      await expect(ouverte).toBeVisible();
      await page.waitForTimeout(1_000);
      const texte = (await ouverte.innerText()).replace(/\s+/g, ' ').trim();
      constat.pv10[langue] = { texte, phrases_attendues: Object.fromEntries(attendu.map((a) => [a, texte.includes(a)])) };
      await capturer(page, `pv10-${langue}.png`);
    }
    // Règle de PV-10 : aucune phrase de la fenêtre ne part à ai-proxy (elles sont aux
    // glossaires depuis ced84289). Le reste de la page Paramètres est relevé, pas imposé.
    const envoyes = [...new Set(appelsIa.flatMap((a) => a.textes))];
    const fenetreEnvoyee = envoyes.filter((s) => PHRASES_FENETRE.some((p) => s.includes(p) || (s.length > 12 && p.includes(s))));
    constat.pv10.appels_ia = appelsIa.length;
    constat.pv10.textes_envoyes = envoyes;
    constat.pv10.phrases_de_la_fenetre_envoyees = fenetreEnvoyee;
    test.info().annotations.push({ type: 'PV-10', description: JSON.stringify({ appels_ia: appelsIa.length, textes_envoyes: envoyes.length, fenetre_envoyee: fenetreEnvoyee, en: constat.pv10.en?.phrases_attendues, es: constat.pv10.es?.phrases_attendues }) });
    expect(fenetreEnvoyee, 'aucune phrase de la fenêtre envoyée à ai-proxy').toEqual([]);
    for (const l of ['en', 'es']) for (const [phrase, vue] of Object.entries(constat.pv10[l].phrases_attendues)) expect(vue, `${l} : ${phrase}`).toBe(true);
  } finally {
    await contexte.close().catch(() => {});
  }
});

for (const cle of ROLES_PV05) {
  test(`PV-05 : écrans des achats pour ${cle}, boutons relevés, règlement joué par les boutons s'il est offert`, async () => {
    poserFacture();
    const { contexte, page } = await ouvrir(cle);
    const c = { };
    try {
      c.page_achats = await aller(page, 'achats');
      const retour = page.getByRole('button', { name: 'Retour' });
      if (await retour.count()) await retour.first().click().catch(() => {});
      c.boutons_achats = await boutonsVisibles(page);
      // Onglet des factures, quand l'écran en propose un.
      const onglet = page.getByRole('button', { name: /^(Factures|À régler)/ }).or(page.getByRole('tab', { name: /^(Factures|À régler)/ }));
      if (await onglet.count()) { await onglet.first().click().catch(() => {}); await page.waitForTimeout(1_000); }
      c.facture_visible = await page.getByText(NUMERO).count() > 0 || await page.getByText(FOURNISSEUR).count() > 0;
      c.boutons_factures = await boutonsVisibles(page);
      await capturer(page, `pv05-${cle}-achats.png`);
      // Règlement par les boutons : tuile « Je règle les factures » de l'accueil des
      // achats (visible pour canRegler), puis « Marquer réglée » sur la ligne, puis
      // le bouton d'envoi de la fenêtre de règlement.
      const tuile = page.getByRole('button', { name: /^Je règle les factures/ });
      c.tuile_reglement_offerte = await tuile.count() > 0;
      if (c.tuile_reglement_offerte) {
        await tuile.first().click();
        await page.waitForTimeout(1_000);
        c.boutons_reglement = await boutonsVisibles(page);
        await capturer(page, `pv05-${cle}-reglement.png`);
      }
      const regler = page.getByRole('button', { name: 'Marquer réglée', exact: true });
      c.marquer_reglee_offert = await regler.count() > 0;
      if (c.marquer_reglee_offert) {
        await regler.first().click();
        const envoi = page.locator('form button[type="submit"]', { hasText: 'Marquer réglée' });
        await expect(envoi).toBeVisible();
        await envoi.click();
        await expect.poll(etatDoc, { timeout: 15_000 }).not.toMatch(/^-\|/).catch(() => {});
        c.message_apres_reglement = await page.locator('[role="status"], [role="alert"]').allInnerTexts().catch(() => []);
      }
      c.facture_apres = etatDoc();
      c.page_comptabilite = await aller(page, 'comptabilite');
      c.boutons_comptabilite = await boutonsVisibles(page);
      await capturer(page, `pv05-${cle}-comptabilite.png`);
    } finally {
      constat.pv05[cle] = c;
      test.info().annotations.push({ type: `PV-05 ${cle}`, description: JSON.stringify({ achats: c.page_achats, facture_visible: c.facture_visible, tuile_reglement: c.tuile_reglement_offerte, marquer_reglee: c.marquer_reglee_offert, apres: c.facture_apres, comptabilite: c.page_comptabilite }) });
      await contexte.close().catch(() => {});
    }
  });
}

for (const cle of ROLES_PV12) {
  test(`PV-12 : écran Documents et import de l'Inventaire pour ${cle}, boutons relevés, rien n'est déposé`, async () => {
    const { contexte, page } = await ouvrir(cle);
    const c = {};
    try {
      c.page_documents = await aller(page, 'documents');
      c.boutons_documents = await boutonsVisibles(page);
      await capturer(page, `pv12-${cle}-documents.png`);
      c.page_inventaire = await aller(page, 'inventaire');
      c.boutons_inventaire = await boutonsVisibles(page);
      c.import_offert = c.boutons_inventaire.some((b) => /Importer|Facture reçue|classeur/i.test(b));
      await capturer(page, `pv12-${cle}-inventaire.png`);
    } finally {
      constat.pv12[cle] = c;
      test.info().annotations.push({ type: `PV-12 ${cle}`, description: JSON.stringify({ documents: c.page_documents, inventaire: c.page_inventaire, import: c.import_offert }) });
      await contexte.close().catch(() => {});
    }
  });
}
