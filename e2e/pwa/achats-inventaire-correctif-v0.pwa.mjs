// PV-08 (plan B1-QA ; QA-L-b, puis batterie en QA-L-c, décision L-B-7) : les
// scénarios de achats-inventaire-correctif.pwa.mjs rejoués sur la génération
// V0 (1603b15e, le bundle le plus ancien encore servi), contre la base qui
// porte les étapes 1 à 3 de P0-B-24. Fichier généré depuis ce parcours
// (génération V0, titres « V0 (PV-08) », profils « pv08- », identifiants
// « e2e-p24v0- » pour rester indépendant du parcours de V1). Constat en
// QA-L-b (assertions souples, aucune en échec) ; issues imposées depuis
// QA-L-c, assertions fermes.
//
//   npm run test:pwa (après node devenv/scripts/generations-pwa.mjs)
//
// Achats et Inventaire sous P0-B-24-CORRECTIF, étapes 1 à 3 (migrations
// 20261205b, 20261205c et 20261205d posées par la synchronisation), sur le
// vrai V1 installé (8070a382, ancien bundle encore servi).
//
// Deux appareils, chacun son profil de navigateur et sa session :
//   - la tablette de cuisine, responsable de cuisine d'Alpha (page Inventaire,
//     sans la Comptabilité) ;
//   - le poste du bureau, patron d'Alpha (Inventaire, Comptabilité, « Régler
//     les factures », journal d'activité).
// Parcours :
//   1. import d'une facture par la cuisine : les appels mêmes de l'écran
//      d'import de V1 (pièce d'abord, puis le document), joués dans sa page ;
//      la lecture IA (parse-facture, Edge Function) n'est pas jouée ;
//   2. correction de la facture par la cuisine tant qu'elle n'est pas réglée ;
//   3. rapprochement par le bureau : règlement « nouveau » puis liaison de la
//      ligne du relevé, appels de comptaService.rapprocher ; la cuisine ne
//      corrige plus le HT de la facture réglée (42501), le rattachement des
//      lignes reste ouvert ;
//   4. comptage hors ligne à l'écran par la cuisine, validation de
//      l'inventaire par le bureau, retour du réseau : la quantité part, la
//      base la refuse et la journalise (inventaire_valide), l'inventaire validé
//      ne bouge pas ;
//   5. relecture des journaux : journal d'activité des achats par le bureau,
//      journal hors ligne de la cuisine par elle-même.
// Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { clientService, psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const RESP = PERSONAS.find((p) => p.cle === 'resp_cuisine_alpha');
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const DOC = 'e2e-p24v0-achat-1';
const INV = 'e2e-p24v0-inv-1';
const RELEVE = 'e2e-p24v0-releve';
const LIGNE = 'e2e-p24v0-releve-ligne';
const NUMERO = 'E2E-P24V0-001';
const PRODUIT = 'Farine d\'essai P0-B-24';
const L = sqlTexte;
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const tentatives = [];
const appareils = {};
let serveur = null;

/** Colonnes qui partent en comptabilité, l'auteur et le règlement. */
const etatDoc = () => psql(`select coalesce((select exclu || '|' || type_document || '|' || coalesce(total_ht::text, '-') || '|' || coalesce(fournisseur_nom, '-') || '|' || coalesce(numero, '-')
  || '|' || coalesce(created_by, '-') || '|' || coalesce(regle_le::text, '-') || '|' || coalesce(lignes->0->>'libelle', '-') from public.achats_documents where id = ${L(DOC)}), 'absent');`);
const etatInv = () => psql(`select coalesce((select statut || '|' || coalesce(valide_par, '-') || '|' || coalesce(lignes->0->>'stockReel', '-')
  from public.inventaires where id = ${L(INV)}), 'absent');`);
const journalSaisies = () => psql(`select coalesce(string_agg(coalesce(etablissement_id, '-') || '|' || applique || '|' || coalesce(raison, '-') || '|' || stock_reel, ',' order by created_at), '-')
  from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};`);

async function retirer() {
  const service = clientService();
  const { data } = await service.storage.from('documents').list(`${A}/achats/${DOC}`, { limit: 100 });
  const chemins = (data || []).filter((f) => f.id).map((f) => `${A}/achats/${DOC}/${f.name}`);
  if (chemins.length) await service.storage.from('documents').remove(chemins);
  psql(`delete from public.releve_lignes where id = ${L(LIGNE)};
delete from public.releves_bancaires where id = ${L(RELEVE)};
delete from public.achats_documents where id = ${L(DOC)};
delete from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};
delete from public.inventaire_modifs_offline where inventaire_id = ${L(INV)};
delete from public.inventaires where id = ${L(INV)};
delete from public.journal_activite where ligne_id in (${L(DOC)}, ${L(INV)});`);
}

const restes = () => psql(`select (select count(*) from public.achats_documents where id = ${L(DOC)})
  + (select count(*) from public.inventaires where id = ${L(INV)})
  + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)})
  + (select count(*) from public.releve_lignes where id = ${L(LIGNE)})
  + (select count(*) from public.releves_bancaires where id = ${L(RELEVE)})
  + (select count(*) from public.journal_activite where ligne_id in (${L(DOC)}, ${L(INV)}))
  + (select count(*) from storage.objects where bucket_id = 'documents' and name like ${L(`${A}/achats/${DOC}/%`)});`);

/** Ouvre un appareil sur la génération, connecte la personne. */
async function ouvrirAppareil(cle, generation, personne) {
  const contexte = await ouvrirNavigateur(nouveauProfil(`pv08-p24-${cle}`), tentatives);
  const page = await contexte.newPage();
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), `bundle ${generation.nom}`).toBe(generation.entree);
  await page.locator('input[type="email"]').fill(personne.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.SB?.db?.upsertAchatsDocument === 'function' && !!window.SB?.client);
  // Capteur d'essai : rend { ok, valeur } ou { ok: false, code, message } sans
  // perdre le code d'une erreur de la base (objet simple, pas une Error).
  await page.evaluate(() => {
    window.__capter = (travail) => Promise.resolve().then(travail)
      .then((valeur) => ({ ok: true, valeur }), (e) => ({ ok: false, code: e?.code || null, message: e?.message || String(e) }));
  });
  appareils[cle] = { contexte, page };
  return page;
}

/** Joue dans la page un travail passé au capteur (fonction écrite ici, sans chaîne évaluée). */
const dansLaPage = (page, fn, arg) => page.evaluate(fn, arg);

/** Le document tel que l'écran d'import de V1 le construit. */
const documentImporte = (extra = {}) => ({
  id: DOC, etablissementId: A, perimetre: 'Général', typeDocument: 'facture',
  fournisseurNom: 'Fournisseur d\'essai', fournisseurId: null, numero: NUMERO, dateDocument: aujourdhui(),
  totalHT: 100, totalTTC: 108.1, dateEcheance: null, tvaTaux: 8.1, montantTva: 8.1,
  lignes: [{ libelle: 'Farine T55', quantite: 25, montantLigne: 100, issues: [] }],
  exclu: false, source: 'pdf', nomFichier: 'facture-essai.pdf',
  createdBy: PATRON.id, // l'auteur envoyé par le client n'est pas cru : la base pose la session
  ...extra,
});

async function capturer(page, nom) {
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 5_000 }).toBe(0);
  await page.screenshot({ path: test.info().outputPath(nom) });
}

test.beforeAll(async () => {
  await retirer();
  psql(`insert into public.releves_bancaires (id, etablissement_id, format) values (${L(RELEVE)}, ${L(A)}, 'camt053');
insert into public.releve_lignes (id, etablissement_id, releve_id, cle, date_operation, montant)
  values (${L(LIGNE)}, ${L(A)}, ${L(RELEVE)}, ${L(LIGNE)}, current_date, -108.10);
insert into public.inventaires (id, etablissement_id, date, nom, statut, valeur_totale, lignes)
  values (${L(INV)}, ${L(A)}, current_date, 'Général', 'en cours', 0,
  ${L(JSON.stringify([{ id: 'l1', produit: PRODUIT, unite: 'kg', stockTheo: 10, prixUnit: 2, stockReel: null, valeur: 0 }]))}::jsonb);`);
  expect(etatInv()).toBe('en cours|-|-');
  const { V0 } = lireGenerations();
  serveur = await servir(V0.racine);
  await ouvrirAppareil('cuisine', V0, RESP);
  await ouvrirAppareil('bureau', V0, PATRON);
});

test.afterAll(async () => {
  for (const { contexte } of Object.values(appareils)) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  await retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
});

test('V0 (PV-08), import par un responsable de cuisine : la pièce entre dans un dossier vide, puis le document ; l\'auteur est posé par la base ; le bureau lit la pièce', async () => {
  const { page } = appareils.cuisine;
  const piece = await dansLaPage(page, ({ etab, doc }) => window.__capter(async () => {
    const file = new File(['%PDF-1.4\n% pièce d\'essai P0-B-24, aucun contenu réel\n%%EOF\n'], 'facture-essai.pdf', { type: 'application/pdf' });
    return window.SB.db.uploadAchatsPieces(etab, doc, [{ file, contentType: 'application/pdf' }]);
  }), { etab: A, doc: DOC });
  expect(piece, 'dépôt de la pièce avant le document').toEqual({ ok: true, valeur: [`${A}/achats/${DOC}/1-facture-essai.pdf`] });
  const cree = await dansLaPage(page, (doc) => window.__capter(() => window.SB.db.upsertAchatsDocument(doc, { creation: true })), documentImporte());
  expect(cree.ok, cree.message).toBe(true);
  expect(etatDoc()).toBe(`false|facture|100|Fournisseur d'essai|${NUMERO}|${RESP.id}|-|Farine T55`);
  const lues = await dansLaPage(appareils.bureau.page, ({ etab, doc }) => window.__capter(() => window.SB.db.listAchatsPieces(etab, doc).then((l) => l.map((p) => `${p.nom}:${!!p.url}`))), { etab: A, doc: DOC });
  expect(lues).toEqual({ ok: true, valeur: ['facture-essai.pdf:true'] });
});

test('V0 (PV-08), correction d\'une facture non réglée par la cuisine (HT et lignes) : elle passe', async () => {
  const { page } = appareils.cuisine;
  const r = await dansLaPage(page, (doc) => window.__capter(() => window.SB.db.upsertAchatsDocument(doc)), documentImporte({ totalHT: 90, lignes: [{ libelle: 'Farine T55 corrigée', quantite: 25, montantLigne: 90 }] }));
  expect(r.ok, r.message).toBe(true);
  expect(etatDoc()).toBe(`false|facture|90|Fournisseur d'essai|${NUMERO}|${RESP.id}|-|Farine T55 corrigée`);
});

test('V0 (PV-08), rapprochement par le bureau (règlement « nouveau » puis liaison de la ligne) ; la cuisine ne corrige plus le HT de la facture réglée (42501, message de la base), le rattachement des lignes reste ouvert', async () => {
  const bureau = appareils.bureau.page;
  const regle = await dansLaPage(bureau, ({ doc, jour }) => window.__capter(() => window.SB.db.reglerFacturesAchat([doc], { regleLe: jour, regleMode: 'virement', regleNote: 'Relevé bancaire' }, { nouveau: true }).then((l) => l.length)), { doc: DOC, jour: aujourdhui() });
  expect(regle).toEqual({ ok: true, valeur: 1 });
  const lie = await dansLaPage(bureau, ({ ligne, doc, moi }) => window.__capter(async () => {
    const { error } = await window.SB.client.from('releve_lignes').update({ document_id: doc, rapprochement: 'manuel', rapproche_le: new Date().toISOString(), rapproche_par: moi }).eq('id', ligne);
    if (error) throw error;
    return true;
  }), { ligne: LIGNE, doc: DOC, moi: PATRON.id });
  expect(lie.ok, lie.message).toBe(true);
  expect(psql(`select document_id || '|' || rapprochement from public.releve_lignes where id = ${L(LIGNE)};`)).toBe(`${DOC}|manuel`);
  expect(etatDoc()).toBe(`false|facture|90|Fournisseur d'essai|${NUMERO}|${RESP.id}|${aujourdhui()}|Farine T55 corrigée`);

  const cuisine = appareils.cuisine.page;
  const refus = await dansLaPage(cuisine, (doc) => window.__capter(() => window.SB.db.upsertAchatsDocument(doc)), documentImporte({ totalHT: 80, lignes: [{ libelle: 'Farine T55 corrigée', quantite: 25, montantLigne: 80 }] }));
  expect(refus.ok).toBe(false);
  expect(refus.code).toBe('42501');
  expect(refus.message).toBe('Cette facture est réglée. Seule une personne autorisée à régler les factures peut changer ce qui part en comptabilité.');
  test.info().annotations.push({ type: 'message rendu par le pont de V0', description: refus.message });
  const rattache = await dansLaPage(cuisine, (doc) => window.__capter(() => window.SB.db.upsertAchatsDocument(doc)), documentImporte({ totalHT: 90, lignes: [{ libelle: 'Farine T55 rattachée', quantite: 25, montantLigne: 90, produitId: 'p-farine' }] }));
  expect(rattache.ok, rattache.message).toBe(true);
  expect(etatDoc()).toBe(`false|facture|90|Fournisseur d'essai|${NUMERO}|${RESP.id}|${aujourdhui()}|Farine T55 rattachée`);
});

test('V0 (PV-08), comptage hors ligne à l\'écran par la cuisine, validation par le bureau, retour du réseau : la quantité part, la base la refuse et la journalise (inventaire_valide), l\'inventaire validé ne bouge pas, la file se vide', async () => {
  const { page, contexte } = appareils.cuisine;
  await page.evaluate(() => window.setPage('inventaire'));
  await page.getByRole('button', { name: /Je compte/ }).click();
  const champ = page.getByLabel(`Quantité comptée - ${PRODUIT} (kg)`);
  await expect(champ).toBeVisible({ timeout: 15_000 });
  await contexte.setOffline(true);
  await champ.fill('7');
  await champ.press('Enter');
  await expect(page.getByText('Hors ligne : 1 quantité d\'inventaire en attente de synchronisation')).toBeVisible({ timeout: 15_000 });
  await capturer(page, 'v1-comptage-hors-ligne.png');
  expect(journalSaisies(), 'rien n\'est parti').toBe('-');

  const bureau = appareils.bureau.page;
  const valide = await dansLaPage(bureau, (inv) => window.__capter(async () => {
    const { data, error } = await window.SB.client.from('inventaires').select('*').eq('id', inv).single();
    if (error) throw error;
    const enregistre = await window.SB.db.upsertInventaire({
      id: data.id, etablissementId: data.etablissement_id, date: data.date, nom: data.nom,
      statut: 'validé', validePar: 'quelqu-un-d-autre', valeurTotale: data.valeur_totale, lignes: data.lignes,
    });
    return enregistre.statut;
  }), INV);
  expect(valide).toEqual({ ok: true, valeur: 'validé' });
  expect(etatInv(), 'validé par le bureau, validateur posé par la base').toBe(`validé|${PATRON.id}|-`);

  await contexte.setOffline(false);
  await expect.poll(journalSaisies, { timeout: 30_000 }).toBe(`${A}|false|inventaire_valide|7`);
  await expect(page.getByText('Hors ligne : 1 quantité d\'inventaire en attente de synchronisation')).toHaveCount(0, { timeout: 15_000 });
  expect(etatInv(), 'l\'inventaire validé ne bouge pas').toBe(`validé|${PATRON.id}|-`);
  await capturer(page, 'v1-comptage-refuse-au-retour.png');
  // Constat pour l'étape 4 (front) : V1 ne dit rien. Son écran ne se corrige
  // que si l'événement en direct de la validation lui parvient (abonnement
  // realtime de l'Inventaire, subscribeReload('inventaires')) : selon le
  // moment, il garde « en cours » et la quantité 7, ou relit l'inventaire
  // validé. Les deux issues ont été vues (essai seul, puis batterie du
  // 04.12.2026) ; seul le silence est constant, et lui seul est imposé.
  await expect(page.getByText(/non enregistrée/)).toHaveCount(0);
  // Lecture sans attente, comme dans achats-inventaire-correctif.pwa.mjs :
  // l'écran peut relire l'inventaire validé entre un count() et un
  // inputValue(), le champ disparaît et inputValue() attendait jusqu'au délai.
  const quantite = await champ.evaluateAll((champs) => (champs.length ? champs[0].value : null));
  const enCours = await page.getByText(/^Inventaire du \d{2}\.\d{2}\.\d{4}, en cours$/).count();
  const ecran = quantite === '7' && enCours
    ? 'garde « en cours » et la quantité 7 « compté » : il montre une quantité qui n\'existe nulle part'
    : `relit l'inventaire (${enCours ? 'en cours' : 'validé'}, quantité ${quantite === '7' ? '7 encore affichée' : 'retirée'}) : l'événement en direct de la validation lui est parvenu`;
  test.info().annotations.push({ type: 'écran de V0 au retour du réseau', description: `la file se vide ; sans message, l'écran ${ecran} (constat R3, étape 4)` });
});

test('V0 (PV-08), relecture des journaux : le bureau lit le journal d\'activité des achats (import, correction, règlement, rattachement) ; la cuisine relit sa saisie refusée et sa raison', async () => {
  const bureau = appareils.bureau.page;
  const lu = await dansLaPage(bureau, (doc) => window.__capter(async () => {
    const { data, error } = await window.SB.client.from('journal_activite').select('operation, acteur_id, colonnes_modifiees, created_at').eq('module', 'achats_documents').eq('ligne_id', doc).order('created_at');
    if (error) throw error;
    return data.map((e) => `${e.operation}:${e.acteur_id}:${(e.colonnes_modifiees || []).join(',') || '-'}`);
  }), DOC);
  expect(lu.ok, lu.message).toBe(true);
  expect(lu.valeur[0]).toBe(`INSERT:${RESP.id}:-`);
  expect(lu.valeur).toContain(`UPDATE:${PATRON.id}:regle_le,regle_mode,regle_note`);
  const cuisineEcrit = lu.valeur.filter((e) => e.startsWith(`UPDATE:${RESP.id}:`));
  expect(cuisineEcrit.length, 'correction et rattachement de la cuisine ; la correction refusée n\'écrit rien').toBe(2);
  expect(cuisineEcrit[0], 'la correction acceptée porte le HT').toMatch(/total_ht/);
  test.info().annotations.push({ type: 'journal d\'activité relu par le bureau', description: lu.valeur.join(' ; ') });

  const cuisine = appareils.cuisine.page;
  const propre = await dansLaPage(cuisine, (inv) => window.__capter(async () => {
    const { data, error } = await window.SB.client.from('inventaire_saisies_offline').select('applique, raison, stock_reel').eq('inventaire_id', inv);
    if (error) throw error;
    return data.map((e) => `${e.applique}|${e.raison}|${e.stock_reel}`);
  }), INV);
  expect(propre).toEqual({ ok: true, valeur: ['false|inventaire_valide|7'] });
  const lectureCuisineAchats = await dansLaPage(cuisine, (doc) => window.__capter(async () => {
    const { data, error } = await window.SB.client.from('journal_activite').select('id').eq('ligne_id', doc);
    if (error) throw error;
    return data.length;
  }), DOC);
  test.info().annotations.push({ type: 'journal d\'activité lu par la cuisine', description: JSON.stringify(lectureCuisineAchats) });
});
