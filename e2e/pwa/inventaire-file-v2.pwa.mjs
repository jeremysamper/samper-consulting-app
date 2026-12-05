// P0-B-24-CORRECTIF, étape 4 (front) : la file hors ligne de l'Inventaire et
// l'import des documents d'achat sur le V2 installé (le dossier courant).
// Pendant de inventaire-file-r3.pwa.mjs (R3 reproduit sur V1) et du parcours 4
// de achats-inventaire-correctif.pwa.mjs (comptage refusé au retour du réseau
// sur V1, sans message).
//
// Un appareil : la tablette de cuisine, responsable de cuisine d'Alpha.
// Parcours :
//   1. comptage hors ligne à l'écran, inventaire validé entre-temps (écriture
//      de maintenance sur la base locale, sans session), retour du réseau : la
//      base refuse (inventaire_valide) ; l'écran le dit, relit l'inventaire,
//      la quantité quitte l'écran, le geste entre dans « À régulariser » ;
//   2. élément de file sans auteur : jamais envoyé, gardé et annoncé ;
//   3. quantité refusée dix fois par une erreur métier : annoncée et gardée ;
//   4. « Retirer de la liste » vide la carte ;
//   5. import d'une facture (lecture IA simulée par l'interception de
//      ai-proxy, la vraie fonction n'est pas jouée) dont la réponse de création
//      se perd après l'enregistrement : le document est relu, gardé avec sa
//      pièce ; le même numéro réimporté est averti (D-24-6), « Importer quand
//      même » l'enregistre ; un import que le serveur n'enregistre pas retire
//      sa pièce et le dit ;
//   6. « Vérifier la lecture » d'une facture réglée par la cuisine, qui n'a
//      pas « Régler les factures » : fournisseur, numéro, date et montants en
//      lecture, phrase de la facture figée ; « Enregistrer » passe sans refus
//      de la base et le document ne change pas.
// Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { jsPDF } from 'jspdf';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { clientService, psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  ANNONCES_SAISIE, CLE_REGULARISATION, MOTIFS,
} from '../../src/services/offline/inventaireRegularisation.js';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const RESP = PERSONAS.find((p) => p.cle === 'resp_cuisine_alpha');
const INV = 'e2e-v2-inv-1';
const PRODUIT = 'Farine V2 d\'essai';
const FOURNISSEUR = 'Fournisseur V2 d\'essai';
const NUMEROS = ['E2E-V2-001', 'E2E-V2-002', 'E2E-V2-003'];
const DOC_REGLE = 'e2e-v2-doc-regle';
const ATTENTE = 'Hors ligne : 1 quantité d\'inventaire en attente de synchronisation';
const L = sqlTexte;
const tentatives = [];
const erreursConsole = [];
const lectures = [];
let contexte = null;
let page = null;
let serveur = null;
let orphelinsAvant = null;
// Interception de la création d'un document : null, 'perdre' (le serveur
// enregistre, la réponse n'arrive pas) ou 'refuser' (le serveur n'est pas appelé).
let creation = null;
let lecture = null;

const journal = (ligne) => psql(`select coalesce(string_agg(applique || '|' || coalesce(raison, '-') || '|' || stock_reel, ',' order by created_at), '-')
  from public.inventaire_saisies_offline where inventaire_id = ${L(INV)} and ligne_id = ${L(ligne)};`);
const docs = (numero) => psql(`select coalesce(string_agg(id, ',' order by created_at), '-') from public.achats_documents
  where etablissement_id = ${L(A)} and numero = ${L(numero)};`);
const pieces = (docId) => psql(`select count(*) from storage.objects where bucket_id = 'documents' and name like ${L(`${A}/achats/${docId}/%`)};`);
// Pièces d'achat sans document : ce qu'un import manqué laisserait derrière lui.
const orphelins = () => psql(`select count(*) from storage.objects o where o.bucket_id = 'documents' and o.name like ${L(`${A}/achats/%`)}
  and not exists (select 1 from public.achats_documents d where d.id = split_part(o.name, '/', 3));`);

async function retirer() {
  const ids = psql(`select coalesce(string_agg(id, ','), '') from public.achats_documents where etablissement_id = ${L(A)} and numero in (${NUMEROS.map(L).join(', ')});`)
    .split(',').filter(Boolean);
  const service = clientService();
  for (const id of ids) {
    const { data } = await service.storage.from('documents').list(`${A}/achats/${id}`, { limit: 100 });
    const chemins = (data || []).filter((f) => f.id).map((f) => `${A}/achats/${id}/${f.name}`);
    if (chemins.length) await service.storage.from('documents').remove(chemins);
  }
  psql(`delete from public.achats_documents where etablissement_id = ${L(A)} and numero in (${NUMEROS.map(L).join(', ')});
delete from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};
delete from public.inventaire_modifs_offline where inventaire_id = ${L(INV)};
delete from public.inventaires where id = ${L(INV)};
delete from public.journal_activite where ligne_id in (${[INV, ...ids].map(L).join(', ')});`);
}
const restes = () => psql(`select (select count(*) from public.inventaires where id = ${L(INV)})
  + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)})
  + (select count(*) from public.achats_documents where etablissement_id = ${L(A)} and numero in (${NUMEROS.map(L).join(', ')}))
  + (select count(*) from public.journal_activite where ligne_id = ${L(INV)});`);

/** File de l'appareil (base samper-offline, magasin inventaire-queue). */
const deposer = (item) => page.evaluate((it) => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const db = r.result;
    const tx = db.transaction('inventaire-queue', 'readwrite');
    tx.objectStore('inventaire-queue').put(it);
    tx.oncomplete = () => { db.close(); ok(true); };
    tx.onerror = () => { db.close(); ko(tx.error); };
  };
}), item);
const lireFile = () => page.evaluate(() => new Promise((ok, ko) => {
  const r = indexedDB.open('samper-offline');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => {
    const db = r.result;
    const q = db.transaction('inventaire-queue', 'readonly').objectStore('inventaire-queue').getAll();
    q.onsuccess = () => { db.close(); ok(q.result || []); };
    q.onerror = () => { db.close(); ko(q.error); };
  };
}));
const tentativesDe = async (cle) => {
  const item = (await lireFile()).find((x) => x.cle === cle);
  return item ? item.attempts || 0 : null;
};
const declencherRejeu = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
const regularisation = () => page.evaluate((cle) => JSON.parse(localStorage.getItem(cle) || '[]'), CLE_REGULARISATION);
const element = (ligne, extra) => ({
  cle: `${INV}::${ligne}`, clientUuid: randomUUID(), inventaireId: INV, ligneId: ligne,
  produit: `${PRODUIT} ${ligne}`, unite: 'kg', stockReel: 4, compteLe: new Date().toISOString(),
  userId: RESP.id, etablissementId: A, createdAt: Date.now(), attempts: 0, ...extra,
});

async function capturer(nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0);
  await page.screenshot({ path: test.info().outputPath(nom) });
}

/** Facture PDF à couche texte (lue par son texte, sans vision). */
function facturePdf() {
  const pdf = new jsPDF();
  pdf.text(`${FOURNISSEUR}, facture d'essai P0-B-24 étape 4, farine de blé T55, sac de 25 kg, total 100 francs hors taxe.`, 10, 20);
  return Buffer.from(pdf.output('arraybuffer'));
}
const lectureFacture = (numero) => ({
  fournisseur: FOURNISSEUR, numeroFacture: numero, dateFacture: new Date().toISOString().slice(0, 10),
  totalHT: 100, totalTTC: 108.1, tauxTva: 8.1, lisibilite: 'bonne',
  lignes: [{ libelle: 'Farine T55', quantite: 1, conditionnement: '25 kg', quantiteTotale: 25000, uniteTotale: 'g', montantLigne: 100, brut: 'Farine T55 25 kg 100.00', confidence: 95 }],
});

test.beforeAll(async () => {
  await retirer();
  psql(`insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
  values (${L(INV)}, ${L(A)}, current_date, 'Général', 'en cours', 0,
  ${L(JSON.stringify(['l1', 'l2', 'l3'].map((id) => ({ id, produit: id === 'l1' ? PRODUIT : `${PRODUIT} ${id}`, unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: null, valeur: 0 }))))}::jsonb);`);
  orphelinsAvant = orphelins();
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('v2-file-inventaire'), tentatives);
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-region',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  // Lecture IA simulée : la fonction ai-proxy n'est pas jouée.
  await contexte.route('**/functions/v1/ai-proxy', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' });
    lectures.push(req.postDataJSON()?.task);
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ result: lecture }) });
  });
  await contexte.route('**/rest/v1/achats_documents*', async (route) => {
    const req = route.request();
    if (req.method() !== 'POST' || !creation) return route.fallback();
    if (creation === 'perdre') {
      await route.fetch();
      return route.abort('connectionreset');
    }
    return route.fulfill({
      status: 500, headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'XX000', message: 'Erreur simulée du serveur.' }),
    });
  });
  page = await contexte.newPage();
  page.on('console', (m) => { if (m.type() === 'error') erreursConsole.push(m.text()); });
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(RESP.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => !!window.SB?.client);
});

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  await retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  expect(orphelins(), 'aucune pièce d\'achat orpheline laissée par le parcours').toBe(orphelinsAvant);
  verifierTentatives(tentatives);
});

test('V2, comptage hors ligne, inventaire validé entre-temps, retour du réseau : la base refuse, l\'écran le dit, relit l\'inventaire (la quantité quitte l\'écran) et garde le geste dans « À régulariser »', async () => {
  await page.evaluate(() => window.setPage('inventaire'));
  await page.getByRole('button', { name: /Je compte/ }).click();
  const champ = page.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  await expect(champ).toBeVisible({ timeout: 15_000 });
  await contexte.setOffline(true);
  await champ.fill('7');
  await champ.press('Enter');
  await expect(page.getByText(ATTENTE)).toBeVisible({ timeout: 15_000 });
  expect(journal('l1'), 'rien n\'est parti').toBe('-');
  psql(`update public.inventaires set statut = 'validé' where id = ${L(INV)};`);

  await contexte.setOffline(false);
  await expect.poll(() => journal('l1'), { timeout: 30_000 }).toBe('false|inventaire_valide|7');
  await expect(page.getByText(ANNONCES_SAISIE.inventaire_valide)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(ATTENTE)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText(/^Inventaire du \d{2}\.\d{2}\.\d{4}, validé$/)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.locator('input').evaluateAll((els) => els.some((e) => e.value === '7')), { timeout: 15_000 })
    .toBe(false);
  const carte = page.locator('[data-regularisation]');
  await expect(carte).toBeVisible();
  await expect(carte.getByText(PRODUIT, { exact: true })).toBeVisible();
  await expect(carte.getByText(MOTIFS.inventaire_valide)).toBeVisible();
  expect((await regularisation()).map((e) => `${e.motif}|${e.stockReel}|${e.userId === RESP.id}`)).toEqual(['inventaire_valide|7|true']);
  await capturer('v2-comptage-refuse-au-retour.png');
  test.info().annotations.push({ type: 'écran de V2 au retour du réseau', description: 'message du motif, inventaire relu (validé), quantité 7 retirée de l\'écran, geste dans « À régulariser » ; la base l\'a journalisé (inventaire_valide)' });
});

test('V2, élément de file sans auteur : jamais envoyé sous la session présente, retiré de la file, annoncé et gardé dans « À régulariser »', async () => {
  await deposer(element('l2', { userId: null }));
  await declencherRejeu();
  await expect.poll(async () => (await lireFile()).length, { timeout: 15_000 }).toBe(0);
  await expect(page.getByText(ANNONCES_SAISIE.sans_identite)).toBeVisible({ timeout: 15_000 });
  expect(journal('l2'), 'rien n\'est envoyé à la base').toBe('-');
  const gardes = await regularisation();
  expect(gardes.find((e) => e.ligneId === 'l2')).toMatchObject({ motif: 'sans_identite', userId: null, stockReel: 4 });
  await expect(page.locator('[data-regularisation]').getByText(MOTIFS.sans_identite)).toBeVisible();
  test.info().annotations.push({ type: 'R3 corrigé (V2), élément sans auteur', description: 'retiré de la file sans envoi, annoncé, gardé dans la liste à régulariser ; V1 le rejouait sous la session présente' });
});

test('V2, quantité refusée dix fois par une erreur métier : retirée de la file au dixième refus, annoncée et gardée dans « À régulariser »', async () => {
  const item = element('l3', { stockReel: -1 });
  await deposer(item);
  let tours = 0;
  for (;;) {
    const avant = await tentativesDe(item.cle);
    if (avant === null || tours >= 15) break;
    await declencherRejeu();
    await expect.poll(() => tentativesDe(item.cle), { timeout: 15_000 }).not.toBe(avant);
    tours += 1;
  }
  expect(await tentativesDe(item.cle), 'l\'élément a quitté la file').toBe(null);
  expect(tours, 'dix rejeux au plus (le minuteur de reprise peut en jouer un)').toBeLessThanOrEqual(10);
  expect(journal('l3'), 'refus levé avant tout jugement : rien dans la base').toBe('-');
  await expect(page.getByText(ANNONCES_SAISIE.abandon)).toBeVisible({ timeout: 15_000 });
  expect((await regularisation()).find((e) => e.ligneId === 'l3')).toMatchObject({ motif: 'abandon', stockReel: -1 });
  await expect(page.locator('[data-regularisation-ligne="abandon"]')).toBeVisible();
  await capturer('v2-a-regulariser.png');
  test.info().annotations.push({ type: 'R3 corrigé (V2), abandon après dix erreurs', description: `retirée après ${tours} rejeux, annoncée, gardée dans la liste à régulariser ; V1 l'effaçait sans message` });
});

test('V2, « Retirer de la liste » vide la carte et la liste de l\'appareil', async () => {
  const carte = page.locator('[data-regularisation]');
  for (let n = 3; n > 0; n -= 1) {
    await expect(carte.getByRole('button', { name: 'Retirer de la liste' })).toHaveCount(n);
    await carte.getByRole('button', { name: 'Retirer de la liste' }).first().click();
  }
  await expect(carte).toHaveCount(0);
  expect(await regularisation()).toEqual([]);
});

test('V2, import d\'une facture dont la réponse de création se perd : document relu et gardé avec sa pièce ; même numéro réimporté averti, « Importer quand même » l\'enregistre ; import non enregistré : pièce retirée et annoncée', async () => {
  const ouvrirImport = async () => {
    await page.evaluate(() => window.setPage('achats'));
    const retour = page.getByRole('button', { name: 'Retour' });
    if (await retour.count()) await retour.first().click();
    await page.getByRole('button', { name: /Facture reçue/ }).first().click();
    await expect(page.locator('[data-tuile-import="fichier"]')).toBeVisible({ timeout: 15_000 });
  };
  const deposerPdf = (nom) => page.locator('input[type="file"][multiple]').setInputFiles({ name: nom, mimeType: 'application/pdf', buffer: facturePdf() });

  // 1. Réponse perdue après l'enregistrement.
  await ouvrirImport();
  lecture = lectureFacture(NUMEROS[0]);
  creation = 'perdre';
  await deposerPdf('facture-v2-1.pdf');
  await expect.poll(() => docs(NUMEROS[0]), { timeout: 30_000 }).not.toBe('-');
  const [doc1] = docs(NUMEROS[0]).split(',');
  await expect(page.getByText('Document enregistré. La réponse du serveur s\'était perdue : le document a été relu.')).toHaveCount(1, { timeout: 15_000 });
  expect(Number(pieces(doc1)), 'la pièce du document enregistré est gardée').toBeGreaterThan(0);
  expect(lectures.filter((t) => t === 'parse-facture').length).toBe(1);
  creation = null;

  // 2. Même fournisseur, même numéro : avertissement calculé sur la base.
  await ouvrirImport();
  await deposerPdf('facture-v2-1-bis.pdf');
  await expect(page.getByText(`Déjà importé (${FOURNISSEUR} n° ${NUMEROS[0]})`)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Un document de ce fournisseur porte déjà ce numéro. Vérifiez qu\'il ne s\'agit pas d\'un doublon avant de l\'importer quand même.')).toBeVisible();
  expect(docs(NUMEROS[0]).split(',').length, 'rien n\'est enregistré avant la décision').toBe(1);
  await capturer('v2-import-doublon-averti.png');
  await page.getByRole('button', { name: 'Importer quand même' }).click();
  await expect.poll(() => docs(NUMEROS[0]).split(',').length, { timeout: 30_000 }).toBe(2);
  expect(lectures.filter((t) => t === 'parse-facture').length, '« Importer quand même » ne relit pas le document').toBe(2);

  // 3. Le serveur n'enregistre pas : la pièce déposée est retirée, et c'est dit.
  await ouvrirImport();
  lecture = lectureFacture(NUMEROS[1]);
  creation = 'refuser';
  await deposerPdf('facture-v2-2.pdf');
  await expect(page.getByText('La photo ou le PDF déposé a été retiré.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^Document non enregistré\./)).toBeVisible();
  expect(docs(NUMEROS[1]), 'aucun document').toBe('-');
  expect(orphelins(), 'aucune pièce orpheline').toBe(orphelinsAvant);
  creation = null;
  await capturer('v2-import-non-enregistre.png');
  test.info().annotations.push({ type: 'import V2', description: 'réponse perdue : document relu, pièce gardée ; doublon averti sur la base puis importé à la demande ; échec réel : pièce retirée et annoncée' });
});

test('V2, « Vérifier la lecture » d\'une facture réglée par la cuisine sans « Régler les factures » : champs figés en lecture, phrase de la facture figée, enregistrement accepté par la base, document inchangé', async () => {
  // Facture réglée, datée de plus d'un an avant son enregistrement : la bande
  // « Vérifier ces dates » l'ouvre. Écriture de maintenance sur la base locale.
  psql(`insert into public.achats_documents (id, etablissement_id, perimetre, type_document, fournisseur_nom, numero, date_document, total_ht, total_ttc, tva_taux, montant_tva, regle_le, regle_mode, source)
values (${L(DOC_REGLE)}, ${L(A)}, 'Général', 'facture', ${L(FOURNISSEUR)}, ${L(NUMEROS[2])}, '2024-03-01', 100, 108.10, 8.1, 8.10, current_date, 'virement', 'e2e');`);
  const etat = () => psql(`select fournisseur_nom || '|' || numero || '|' || date_document || '|' || total_ht::float8 || '|' || total_ttc::float8 || '|' || montant_tva::float8 || '|' || regle_le from public.achats_documents where id = ${L(DOC_REGLE)};`);
  const avant = etat();
  await page.evaluate(() => window.setPage('dashboard'));
  await page.evaluate(() => window.setPage('achats'));
  // Le module reprend son dernier écran (l'import) : attendre qu'il soit rendu.
  const bande = page.getByRole('button', { name: 'Vérifier ces dates' });
  const retour = page.getByRole('button', { name: 'Retour' });
  await expect(bande.or(retour).first()).toBeVisible({ timeout: 15_000 });
  if (!(await bande.isVisible())) await retour.first().click();
  await bande.click();
  await expect(page.getByText("Facture réglée : fournisseur, numéro, date et montants ne se modifient plus qu'avec le droit de régler les factures.")).toBeVisible({ timeout: 15_000 });
  for (const libelle of ['Fournisseur', 'Date du document', 'Numéro', 'Total HT', 'Total TTC']) {
    expect(await page.locator('label').filter({ hasText: libelle }).locator('input').count(), `${libelle} : aucun champ de saisie`).toBe(0);
  }
  await expect(page.getByText(NUMEROS[2], { exact: true })).toBeVisible();
  await expect(page.getByText('01.03.2024', { exact: true })).toBeVisible();
  await capturer('v2-facture-reglee-figee.png');
  // L'écran d'import du parcours 5 garde sa ligne « Document non enregistré » :
  // seul ce qui naît de l'enregistrement compte.
  const echecs = page.getByText(/Document non enregistré/);
  const echecsAvant = await echecs.count();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('button', { name: 'Terminer' }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Cette facture est réglée/)).toHaveCount(0);
  expect(await echecs.count(), 'aucun échec annoncé par l\'enregistrement').toBe(echecsAvant);
  expect(etat(), 'la facture réglée ne change pas').toBe(avant);
  test.info().annotations.push({ type: 'facture réglée V2', description: `champs en lecture, enregistrement accepté, état ${avant} inchangé` });
});
