// QA-L-b, PV-01, PV-09 et PV-04 (plan B1-QA, section 2.1), sur le V2 installé
// (le dossier courant), base locale de la chaîne.
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-deux-appareils
//
// Trois appareils, chacun son profil de navigateur et sa session :
//   - la tablette de cuisine, responsable de cuisine d'Alpha ;
//   - le poste du bureau, patron d'Alpha, temps réel coupé pour PV-01
//     (routeWebSocket sans serveur : aucun événement en direct ne lui arrive) ;
//   - le téléphone du patron de deux maisons (patron_multi), pour PV-04.
//
// PV-01 (H-1) : perte de mise à jour entre deux appareils. Achats : le bureau
// garde une copie lue avant le rattachement fait par la cuisine, puis
// enregistre sa correction (upsertAchatsDocument réécrit la ligne entière).
// Inventaire : la cuisine compte à l'écran, le bureau, sans le temps réel,
// touche « Terminer le comptage » depuis son écran resté ouvert.
// PV-09 : la cuisine reste sur son écran de comptage, le bureau valide ;
// relecture de l'écran de la cuisine attendue 15 s au plus, les deux issues
// relevées, aucune imposée (observation 0531).
// PV-04 : changement de maison pendant un import ouvert (lecture IA retenue),
// puis pendant un comptage en file hors ligne.
//
// La lecture IA est simulée par l'interception d'ai-proxy (la vraie fonction
// n'est pas jouée). Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { jsPDF } from 'jspdf';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { clientService, psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const B = 'etab-beta';
const RESP = PERSONAS.find((p) => p.cle === 'resp_cuisine_alpha');
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const MULTI = PERSONAS.find((p) => p.cle === 'patron_multi');
const MARQUE = 'pv-qalb-2app';
const INV = `${MARQUE}-inv`;
const DOC = `${MARQUE}-doc`;
const PRODUIT = 'Farine QA-L-b d\'essai';
const FOURNISSEUR = 'Fournisseur QA-L-b d\'essai';
const NUMERO_IMPORT = 'PV-QALB-004';
const L = sqlTexte;
const tentatives = [];
const appareils = {};
const constat = {};
let serveur = null;
let lecture = null;
let libererLecture = null;

const etatInv = () => psql(`select coalesce((select statut || '|' || coalesce(lignes->0->>'stockReel', '-') || '|' || coalesce(lignes->1->>'stockReel', '-')
  from public.inventaires where id = ${L(INV)}), 'absent');`);
const etatDoc = () => psql(`select coalesce((select coalesce(numero, '-') || '|' || coalesce(lignes->0->>'produitId', '-') || '|' || coalesce(lignes->0->>'libelle', '-')
  from public.achats_documents where id = ${L(DOC)}), 'absent');`);
const saisies = () => psql(`select coalesce(string_agg(coalesce(etablissement_id, '-') || '|' || applique || '|' || coalesce(raison, '-') || '|' || stock_reel, ',' order by created_at), '-')
  from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};`);
const docsImport = () => psql(`select coalesce(string_agg(id || '|' || etablissement_id, ',' order by created_at), '-') from public.achats_documents where numero = ${L(NUMERO_IMPORT)};`);
const piecesImport = () => psql(`select coalesce(string_agg(split_part(o.name, '/', 1), ',' order by o.name), '-') from storage.objects o
  where o.bucket_id = 'documents' and split_part(o.name, '/', 2) = 'achats'
    and split_part(o.name, '/', 3) in (select id from public.achats_documents where numero = ${L(NUMERO_IMPORT)});`);
const nomMaison = (id) => psql(`select nom from public.etablissements where id = ${L(id)};`);

function poserInventaire() {
  psql(`delete from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};
delete from public.inventaires where id = ${L(INV)};
insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
  values (${L(INV)}, ${L(A)}, current_date, 'Général', 'en cours', 0,
  ${L(JSON.stringify(['l1', 'l2'].map((id) => ({ id, produit: id === 'l1' ? PRODUIT : `${PRODUIT} ${id}`, unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: null, valeur: 0 }))))}::jsonb);`);
}

async function retirer() {
  const ids = [DOC, ...psql(`select coalesce(string_agg(id, ','), '') from public.achats_documents where numero = ${L(NUMERO_IMPORT)};`).split(',').filter(Boolean)];
  const service = clientService();
  for (const etab of [A, B]) {
    for (const id of ids) {
      const { data } = await service.storage.from('documents').list(`${etab}/achats/${id}`, { limit: 100 });
      const chemins = (data || []).filter((f) => f.id).map((f) => `${etab}/achats/${id}/${f.name}`);
      if (chemins.length) await service.storage.from('documents').remove(chemins);
    }
  }
  psql(`delete from public.achats_documents where id = ${L(DOC)} or numero = ${L(NUMERO_IMPORT)};
delete from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};
delete from public.inventaire_modifs_offline where inventaire_id = ${L(INV)};
delete from public.inventaires where id = ${L(INV)};
delete from public.journal_activite where ligne_id in (${ids.concat(INV).map(L).join(', ')});`);
}
const restes = () => psql(`select (select count(*) from public.inventaires where id = ${L(INV)})
  + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)})
  + (select count(*) from public.achats_documents where id = ${L(DOC)} or numero = ${L(NUMERO_IMPORT)})
  + (select count(*) from public.journal_activite where ligne_id in (${L(DOC)}, ${L(INV)}));`);

function facturePdf() {
  const pdf = new jsPDF();
  pdf.text(`${FOURNISSEUR}, facture d'essai QA-L-b, farine de blé T55, sac de 25 kg, total 100 francs hors taxe.`, 10, 20);
  return Buffer.from(pdf.output('arraybuffer'));
}
const lectureFacture = (numero) => ({
  fournisseur: FOURNISSEUR, numeroFacture: numero, dateFacture: new Date().toISOString().slice(0, 10),
  totalHT: 100, totalTTC: 108.1, tauxTva: 8.1, lisibilite: 'bonne',
  lignes: [{ libelle: 'Farine T55', quantite: 1, conditionnement: '25 kg', quantiteTotale: 25000, uniteTotale: 'g', montantLigne: 100, brut: 'Farine T55 25 kg 100.00', confidence: 95 }],
});

/** Ouvre un appareil sur V2 et connecte la personne. `sansDirect` : aucune connexion temps réel. */
async function ouvrirAppareil(cle, personne, { sansDirect = false } = {}) {
  const { V2 } = lireGenerations();
  const contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalb-${cle}`), tentatives);
  if (sansDirect) await contexte.routeWebSocket(/realtime\/v1/, () => {});
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-region',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  await contexte.route('**/functions/v1/ai-proxy', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' });
    if (libererLecture) await libererLecture.promesse;
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ result: lecture }) });
  });
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(personne.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.SB?.db?.upsertAchatsDocument === 'function' && !!window.SB?.client);
  await page.evaluate(() => {
    window.__capter = (travail) => Promise.resolve().then(travail)
      .then((valeur) => ({ ok: true, valeur }), (e) => ({ ok: false, code: e?.code || null, message: e?.message || String(e) }));
  });
  appareils[cle] = { contexte, page };
  return page;
}

async function capturer(page, nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0);
  await page.screenshot({ path: test.info().outputPath(nom) });
}

/** Écran de comptage de l'inventaire posé, depuis l'accueil de l'Inventaire.
 *  La page est rechargée : le module remonte et relit la base (le poste sans
 *  temps réel n'a pas d'autre moyen de voir un inventaire reposé). Un passage
 *  par le tableau de bord ne suffit pas pour la cuisine (premier essai : écran
 *  de comptage resté monté, « Je compte » absent pendant 4 min). */
async function ouvrirComptage(page) {
  await page.reload();
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
  await page.evaluate(() => window.setPage('inventaire'));
  const champ = page.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  const jeCompte = page.getByRole('button', { name: /Je compte/ }).first();
  // Après un rechargement, l'Inventaire peut rouvrir directement l'écran de
  // comptage de l'inventaire en cours (constat du 05.12.2026) : « Je compte »
  // n'est alors pas proposé.
  await expect(champ.or(jeCompte)).toBeVisible({ timeout: 20_000 }).catch(() => {});
  try {
    if (!(await champ.isVisible())) await jeCompte.click({ timeout: 20_000 });
  } catch (e) {
    // Diagnostic : ce que l'écran montre à la place.
    const nom = `diag-je-compte-${Date.now()}`;
    await page.screenshot({ path: test.info().outputPath(`${nom}.png`) }).catch(() => {});
    const vu = await page.evaluate(() => ({
      page: localStorage.getItem('sc_page'),
      etab: localStorage.getItem('sc_current_etab'),
      boutons: [...document.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => (b.getAttribute('aria-label') || b.innerText).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 60),
      texte: document.body.innerText.replace(/\s+/g, ' ').slice(0, 1500),
    })).catch(() => null);
    constat.diagnostics = [...(constat.diagnostics || []), { nom, vu, etat_inventaire: etatInv() }];
    throw e;
  }
  await expect(page.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`)).toBeVisible({ timeout: 20_000 });
}

/** Maison active : sc_current_etab est une chaîne encodée en JSON ("\"etab-alpha\""). */
const MAISON_ACTIVE = () => { const v = localStorage.getItem('sc_current_etab'); try { return JSON.parse(v); } catch { return v; } };

/** Choisit une maison par le sélecteur du titre, comme une personne. Rend le constat du geste. */
async function choisirMaison(page, etab) {
  const nom = nomMaison(etab);
  try {
    // Le bouton porte title="Changer d'établissement", mais son nom accessible est son
    // texte (titre de la page et maison) : on le prend par sa classe, visible.
    await page.locator('button.sc-title-switch:visible').first().click({ timeout: 5_000 });
    await page.getByRole('menuitemradio', { name: nom }).click({ timeout: 5_000 });
    await expect.poll(() => page.evaluate(MAISON_ACTIVE), { timeout: 10_000 }).toBe(etab);
    return 'changée';
  } catch (e) {
    return `impossible (${String(e.message || e).split('\n')[0].slice(0, 160)})`;
  }
}

test.beforeAll(async () => {
  await retirer();
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
});

test.afterAll(async () => {
  for (const { contexte } of Object.values(appareils)) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  await retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-pv01-pv09-pv04.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-01, H-1 achats : le bureau enregistre une copie lue avant le rattachement fait par la cuisine', async () => {
  psql(`insert into public.achats_documents (id, etablissement_id, type_document, fournisseur_nom, numero, lignes, total_ht, total_ttc, tva_taux)
    values (${L(DOC)}, ${L(A)}, 'facture', ${L(FOURNISSEUR)}, 'PV-QALB-001', '[{"libelle":"Farine T55","quantite":25,"montantLigne":100}]'::jsonb, 100, 108.1, 8.1);`);
  const cuisine = await ouvrirAppareil('cuisine', RESP);
  const bureau = await ouvrirAppareil('bureau', PATRON, { sansDirect: true });
  const copie = await bureau.evaluate((id) => window.__capter(() => window.SB.db.getAchatsDocument(id)), DOC);
  expect(copie.ok, copie.message).toBe(true);
  const rattache = await cuisine.evaluate((id) => window.__capter(async () => {
    const d = await window.SB.db.getAchatsDocument(id);
    return window.SB.db.upsertAchatsDocument({ ...d, lignes: d.lignes.map((l) => ({ ...l, produitId: 'p-farine-qalb' })) });
  }), DOC);
  constat.pv01_achats = { rattachement_par_la_cuisine: rattache.ok ? 'accepté' : `refusé (${rattache.code} ${rattache.message})`, document_apres_rattachement: etatDoc() };
  if (!rattache.ok) {
    test.info().annotations.push({ type: 'PV-01 achats', description: JSON.stringify(constat.pv01_achats) });
    return;
  }
  expect(etatDoc()).toBe('PV-QALB-001|p-farine-qalb|Farine T55');
  const corrige = await bureau.evaluate((d) => window.__capter(() => window.SB.db.upsertAchatsDocument({ ...d, numero: 'PV-QALB-001-B' })), copie.valeur);
  constat.pv01_achats = {
    ...constat.pv01_achats,
    correction_du_bureau: corrige.ok ? 'acceptée' : `refusée (${corrige.code} ${corrige.message})`,
    document_apres: etatDoc(),
    rattachement_perdu: etatDoc().split('|')[1] === '-',
  };
  test.info().annotations.push({ type: 'PV-01 achats', description: JSON.stringify(constat.pv01_achats) });
});

test('PV-01, H-1 Inventaire : la cuisine compte à l\'écran ; le bureau, sans le temps réel, touche « Terminer le comptage » sur son écran resté ouvert', async () => {
  poserInventaire();
  const { cuisine: { page: cuisine }, bureau: { page: bureau } } = appareils;
  await ouvrirComptage(bureau);
  await ouvrirComptage(cuisine);
  const champ = cuisine.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  await champ.fill('7');
  await champ.press('Enter');
  await expect.poll(etatInv, { timeout: 20_000 }).toBe('en cours|7|-');
  const ecranBureau = await bureau.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`).inputValue();
  await bureau.getByRole('button', { name: /Terminer le comptage/ }).click();
  let validee = true;
  try {
    await expect.poll(() => etatInv().split('|')[0], { timeout: 20_000 }).toBe('validé');
  } catch { validee = false; }
  const apres = etatInv();
  const messages = await bureau.locator('[role="status"], [role="alert"], .toast, [data-toast]').allInnerTexts().catch(() => []);
  constat.pv01_inventaire = {
    quantite_lue_par_le_bureau_avant_validation: ecranBureau || '(vide)',
    validation_du_bureau: validee ? 'acceptée' : 'non écrite en 20 s',
    inventaire_apres: apres,
    quantite_de_la_cuisine_perdue: apres.split('|')[1] !== '7',
    messages_du_bureau: messages.map((m) => m.trim()).filter(Boolean),
  };
  await capturer(bureau, 'pv01-bureau-apres-validation.png');
  test.info().annotations.push({ type: 'PV-01 Inventaire', description: JSON.stringify(constat.pv01_inventaire) });
});

test('PV-09 : la cuisine reste sur son écran de comptage, le bureau valide ; relecture de l\'écran de la cuisine attendue 15 s au plus', async () => {
  poserInventaire();
  const { cuisine: { page: cuisine }, bureau: { page: bureau } } = appareils;
  await ouvrirComptage(cuisine);
  await ouvrirComptage(bureau);
  await bureau.getByRole('button', { name: /Terminer le comptage/ }).click();
  await expect.poll(() => etatInv().split('|')[0], { timeout: 20_000 }).toBe('validé');
  const debut = Date.now();
  let relu = false;
  try {
    await expect(cuisine.getByText(/, validé/)).toBeVisible({ timeout: 15_000 });
    relu = true;
  } catch { /* issue relevée, pas imposée */ }
  const delai = relu ? Date.now() - debut : null;
  // Si l'écran n'a pas relu, la cuisine compte encore : ce que la base en fait.
  let saisieApres = 'non tentée (écran relu)';
  if (!relu) {
    const champ = cuisine.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
    if (await champ.count()) {
      await champ.fill('3');
      await champ.press('Enter');
      await cuisine.waitForTimeout(3_000);
      saisieApres = `inventaire ${etatInv()} ; journal ${saisies()}`;
    }
  }
  await capturer(cuisine, 'pv09-cuisine-apres-validation.png');
  constat.pv09 = { ecran_cuisine_relu: relu, delai_ms: delai, saisie_apres: saisieApres, inventaire: etatInv() };
  test.info().annotations.push({ type: 'PV-09', description: JSON.stringify(constat.pv09) });
  expect(etatInv().split('|')[0], 'la validation tient').toBe('validé');
});

test('PV-04 : le patron de deux maisons change de maison pendant un import ouvert (lecture IA retenue), puis pendant un comptage en file hors ligne', async () => {
  const multi = await ouvrirAppareil('multi', MULTI);
  constat.pv04 = {};
  constat.pv04.vers_alpha = await choisirMaison(multi, A);
  if (constat.pv04.vers_alpha.startsWith('impossible')) {
    // Déjà sur Alpha : le menu ne propose pas la maison active.
    constat.pv04.vers_alpha = `déjà active (${await multi.evaluate(MAISON_ACTIVE)})`;
  }

  // 1. Import ouvert : le fichier est déposé, la lecture IA retenue.
  lecture = lectureFacture(NUMERO_IMPORT);
  let liberer;
  libererLecture = { promesse: new Promise((ok) => { liberer = ok; }) };
  await multi.evaluate(() => window.setPage('achats'));
  const retour = multi.getByRole('button', { name: 'Retour' });
  if (await retour.count()) await retour.first().click();
  await multi.getByRole('button', { name: /Facture reçue/ }).first().click();
  await expect(multi.locator('[data-tuile-import="fichier"]')).toBeVisible({ timeout: 15_000 });
  await multi.locator('input[type="file"][multiple]').setInputFiles({ name: 'facture-pv04.pdf', mimeType: 'application/pdf', buffer: facturePdf() });
  await multi.waitForTimeout(1_500);
  await capturer(multi, 'pv04-import-en-lecture.png');
  constat.pv04.changement_pendant_import = await choisirMaison(multi, B);
  constat.pv04.maison_apres_geste = await multi.evaluate(MAISON_ACTIVE);
  liberer();
  libererLecture = null;
  await multi.waitForTimeout(5_000);
  const valider = multi.getByRole('button', { name: /^(Enregistrer|Importer|Valider)/ });
  constat.pv04.bouton_apres_lecture = await valider.count();
  await capturer(multi, 'pv04-apres-lecture.png');
  constat.pv04.documents_importes = docsImport();
  constat.pv04.pieces_par_maison = piecesImport();

  // 2. Comptage en file hors ligne, puis changement de maison, puis retour du réseau.
  await multi.keyboard.press('Escape').catch(() => {});
  constat.pv04.retour_alpha = await choisirMaison(multi, A);
  poserInventaire();
  await ouvrirComptage(multi);
  const { contexte } = appareils.multi;
  await contexte.setOffline(true);
  const champ = multi.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  await champ.fill('5');
  await champ.press('Enter');
  await expect(multi.getByText('Hors ligne : 1 quantité d\'inventaire en attente de synchronisation')).toBeVisible({ timeout: 15_000 });
  constat.pv04.changement_hors_ligne = await choisirMaison(multi, B);
  await contexte.setOffline(false);
  let partie = true;
  try { await expect.poll(saisies, { timeout: 30_000 }).not.toBe('-'); } catch { partie = false; }
  constat.pv04.quantite_partie_sous_beta = partie;
  if (!partie) {
    // Constat : la file attend-elle la maison de l'inventaire ? Retour sur Alpha, attente bornée.
    constat.pv04.retour_alpha_pour_la_file = await choisirMaison(multi, A);
    try { await expect.poll(saisies, { timeout: 30_000 }).not.toBe('-'); constat.pv04.quantite_partie_apres_retour_alpha = true; } catch { constat.pv04.quantite_partie_apres_retour_alpha = false; }
    constat.pv04.file_de_l_appareil = await multi.getByText(/Hors ligne : \d+ quantit/).allInnerTexts().catch(() => []);
  }
  constat.pv04.journal_de_la_saisie = saisies();
  constat.pv04.inventaire_alpha = etatInv();
  constat.pv04.maison_de_l_ecran = await multi.evaluate(MAISON_ACTIVE);
  constat.pv04.produit_alpha_visible_en_beta = await multi.getByText(PRODUIT).count();
  await capturer(multi, 'pv04-beta-apres-rejeu.png');
  test.info().annotations.push({ type: 'PV-04', description: JSON.stringify(constat.pv04) });
  if (constat.pv04.journal_de_la_saisie !== '-') {
    expect(constat.pv04.journal_de_la_saisie.startsWith(`${A}|`), 'une quantité envoyée part vers la maison de l\'inventaire').toBe(true);
  }
});
