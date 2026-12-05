// PV-05 et PV-10 (plan B1-QA ; constats de QA-L-b dans pv-ecrans-roles.pv.mjs,
// batterie depuis QA-L-c, décision L-B-7), sur le V2 installé (le dossier
// courant), base locale de la chaîne. Issues imposées.
//
//   npm run test:pwa (après node devenv/scripts/generations-pwa.mjs)
//
// PV-05 : écrans des achats rôle par rôle. Une facture d'essai posée par SQL,
// sans lecture IA. Le consultant et le patron d'Alpha règlent la facture par
// les boutons (tuile « Je règle les factures », « Marquer réglée », puis la
// fenêtre) et ouvrent la Comptabilité ; le responsable de cuisine voit les
// achats et la facture, sans la tuile ni « Marquer réglée », et la
// Comptabilité lui est refusée ; le cuisinier, le serveur, l'hôte et le
// praticien spa reçoivent l'écran d'accès refusé sur les deux pages.
// PV-10 : fenêtre « Supprimer l'établissement » de Paramètres (consultant) en
// English puis en Español, par le sélecteur de langue. Aucune de ses phrases
// n'est envoyée à ai-proxy (glossaires depuis ced84289) ; depuis QA-L-c
// (QALB-9), le reste de la page non plus : seuls le prénom et le nom du
// consultant, des données, peuvent partir.
//
// ai-proxy est intercepté (réponse 503) et compté : la vraie fonction n'est
// pas jouée. Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { persona, psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

// Pas de mode serial : un parcours en échec n'empêche pas les suivants (un seul
// travailleur, l'ordre reste celui du fichier).

const A = 'etab-alpha';
const L = sqlTexte;
const MARQUE = 'pwa-achats-roles';
const DOC = `${MARQUE}-facture`;
const NUMERO = 'PWA-ROLES-001';
const FOURNISSEUR = 'Fournisseur des écrans par rôle';
const REFUS = 'Vous n\'avez pas accès à ce module';
// Écran d'accès refusé visible : un module quitté peut rester monté, caché.
const refus = (page) => page.getByText(REFUS).filter({ visible: true });
// Issue imposée par rôle : achats ouverts, règlement offert, Comptabilité ouverte.
const ATTENDU_PV05 = {
  consultant: { achats: true, reglement: true, comptabilite: true },
  patron_alpha: { achats: true, reglement: true, comptabilite: true },
  resp_cuisine_alpha: { achats: true, reglement: false, comptabilite: false },
  cuisinier_alpha: { achats: false, reglement: false, comptabilite: false },
  serveur_alpha: { achats: false, reglement: false, comptabilite: false },
  hote_alpha: { achats: false, reglement: false, comptabilite: false },
  praticien_spa_alpha: { achats: false, reglement: false, comptabilite: false },
};
const PHRASES_FENETRE = [
  "Supprimer l'établissement", 'Nom, type, adresse, contact, couleur et modules actifs.',
  "Se fait en maintenance. Rien n'est effacé ici.", "La suppression d'un établissement ne se fait pas dans l'application.",
  'Elle effacerait toutes ses données', 'Pour supprimer', "adressez la demande à l'administrateur", "Rien n'a été effacé.",
];
const tentatives = [];
const constat = { pv05: {}, pv10: {} };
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
  const contexte = await ouvrirNavigateur(nouveauProfil(`pwa-roles-${cle}`), tentatives);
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
  const sortie = test.info().outputPath('constat-pv05-pv10.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify({ ...constat, appels_ia: appelsIa }, null, 2)}\n`);
});

test('PV-10 : fenêtre « Supprimer l\'établissement » de Paramètres en English puis en Español ; aucun texte de la page envoyé à ai-proxy, hors du prénom et du nom du consultant', async () => {
  appelsIa = [];
  const donnees = psql(`select prenom || '|' || nom from public.profiles where id = ${L(persona('consultant').id)};`).split('|');
  const { contexte, page } = await ouvrir('consultant');
  try {
    constat.pv10.page = await aller(page, 'parametres');
    expect(constat.pv10.page).toBe('parametres');
    constat.pv10.maison = await ouvrirSuppression(page);
    const fenetre = page.getByRole('dialog', { name: 'Supprimer l\'établissement' });
    await expect(fenetre).toBeVisible();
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
    const envoyes = [...new Set(appelsIa.flatMap((a) => a.textes))];
    const fenetreEnvoyee = envoyes.filter((s) => PHRASES_FENETRE.some((p) => s.includes(p) || (s.length > 12 && p.includes(s))));
    const pageEnvoyee = envoyes.filter((s) => !donnees.includes(s.trim()));
    constat.pv10.appels_ia = appelsIa.length;
    constat.pv10.textes_envoyes = envoyes;
    test.info().annotations.push({ type: 'PV-10', description: JSON.stringify({ appels_ia: appelsIa.length, textes_envoyes: envoyes, en: constat.pv10.en?.phrases_attendues, es: constat.pv10.es?.phrases_attendues }) });
    for (const l of ['en', 'es']) for (const [phrase, vue] of Object.entries(constat.pv10[l].phrases_attendues)) expect(vue, `${l} : ${phrase}`).toBe(true);
    expect(fenetreEnvoyee, 'aucune phrase de la fenêtre envoyée à ai-proxy').toEqual([]);
    expect(pageEnvoyee, 'aucun texte de la page Paramètres envoyé à ai-proxy (QALB-9), hors des données du compte').toEqual([]);
  } finally {
    await contexte.close().catch(() => {});
  }
});

for (const [cle, attendu] of Object.entries(ATTENDU_PV05)) {
  test(`PV-05 : écrans des achats pour ${cle} (achats ${attendu.achats ? 'ouverts' : 'refusés'}, règlement ${attendu.reglement ? 'joué par les boutons' : 'absent'}, Comptabilité ${attendu.comptabilite ? 'ouverte' : 'refusée'})`, async () => {
    poserFacture();
    const { contexte, page } = await ouvrir(cle);
    const c = {};
    try {
      c.page_achats = await aller(page, 'achats');
      expect(c.page_achats).toBe('achats');
      const retour = page.getByRole('button', { name: 'Retour' });
      if (await retour.count()) await retour.first().click().catch(() => {});
      if (!attendu.achats) {
        await expect(refus(page).first()).toBeVisible();
        c.facture_visible = await page.getByText(NUMERO).count() > 0 || await page.getByText(FOURNISSEUR).count() > 0;
        expect(c.facture_visible, 'facture invisible').toBe(false);
      } else {
        await expect(refus(page)).toHaveCount(0);
        const onglet = page.getByRole('button', { name: /^(Factures|À régler)/ }).or(page.getByRole('tab', { name: /^(Factures|À régler)/ }));
        if (await onglet.count()) { await onglet.first().click().catch(() => {}); await page.waitForTimeout(1_000); }
        await expect(page.getByText(NUMERO).or(page.getByText(FOURNISSEUR)).first(), 'facture visible').toBeVisible();
      }
      await capturer(page, `pv05-${cle}-achats.png`);
      const tuile = page.getByRole('button', { name: /^Je règle les factures/ });
      c.tuile_reglement_offerte = await tuile.count() > 0;
      expect(c.tuile_reglement_offerte, 'tuile « Je règle les factures »').toBe(attendu.reglement);
      if (attendu.reglement) {
        await tuile.first().click();
        const regler = page.getByRole('button', { name: 'Marquer réglée', exact: true });
        await expect(regler.first()).toBeVisible();
        await regler.first().click();
        const envoi = page.locator('form button[type="submit"]', { hasText: 'Marquer réglée' });
        await expect(envoi).toBeVisible();
        await envoi.click();
        await expect(page.getByText('Facture marquée réglée.')).toBeVisible();
        await expect.poll(etatDoc, { timeout: 15_000 }).toMatch(/^\d{4}-\d{2}-\d{2}\|virement$/);
      } else {
        await expect(page.getByRole('button', { name: 'Marquer réglée', exact: true })).toHaveCount(0);
        expect(etatDoc(), 'facture non réglée').toBe('-|-');
      }
      c.facture_apres = etatDoc();
      c.page_comptabilite = await aller(page, 'comptabilite');
      expect(c.page_comptabilite).toBe('comptabilite');
      if (attendu.comptabilite) await expect(refus(page)).toHaveCount(0);
      else await expect(refus(page).first()).toBeVisible();
      await capturer(page, `pv05-${cle}-comptabilite.png`);
    } finally {
      constat.pv05[cle] = c;
      test.info().annotations.push({ type: `PV-05 ${cle}`, description: JSON.stringify(c) });
      await contexte.close().catch(() => {});
    }
  });
}
