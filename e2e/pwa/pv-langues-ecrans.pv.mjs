// QA-L-c, PV-26 (plan B1-QA, section 2.1 ; P0-B-24-CORRECTIF étape 4, E3) :
// phrases de l'Inventaire et du Planning en English et en Español, sur le V2
// installé (le dossier courant), base locale de la chaîne, patron d'Alpha.
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-langues-ecrans
//
// Écrans touchés par la chaîne : accueil du Planning, « Faire le planning »,
// fenêtre « Dupliquer des horaires » (Autres copies), menu « Gérer » ;
// accueil de l'Inventaire, écran de comptage d'un inventaire posé, file hors
// ligne (« Hors ligne : 1 quantité… ») ; import d'une facture (« Facture
// reçue »). La langue est choisie par le sélecteur de la barre. ai-proxy est
// intercepté (réponse 503) et chaque texte envoyé est relevé, écran par écran.
// Attendu par le plan : aucune requête vers ai-proxy. Les textes envoyés sont
// classés : données (noms de personnes, de maisons, de produits posés) ou
// interface. Relevés seulement ; un texte d'interface envoyé est un constat.
// Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const L = sqlTexte;
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const INV = 'pv26-langues-inv';
const PRODUIT = 'Farine des langues';
const tentatives = [];
const constat = {};
let serveur = null;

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
/** Données connues : prénoms et noms des profils, noms des maisons, produits posés. */
function donneesConnues() {
  const mots = psql(`select string_agg(distinct x, '|') from (
    select prenom as x from public.profiles union select nom from public.profiles union select prenom || ' ' || nom from public.profiles
    union select nom from public.etablissements) t where x is not null;`).split('|');
  return new Set([...mots, PRODUIT, `${PRODUIT} l2`, 'Général']);
}

test.beforeAll(async () => {
  poserInventaire();
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
});

test.afterAll(async () => {
  if (serveur) await serveur.arreter();
  retirer();
  expect(psql(`select (select count(*) from public.inventaires where id = ${L(INV)}) + (select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)});`), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-pv26.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

for (const [langue, nom] of [['en', 'English'], ['es', 'Español']]) {
  test(`PV-26 : Planning et Inventaire en ${nom}, textes envoyés à ai-proxy relevés écran par écran`, async () => {
    test.setTimeout(300_000);
    const { V2 } = lireGenerations();
    const contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalc-langues-${langue}-${Date.now().toString(36)}`), tentatives);
    const envois = [];
    const etapesEnEchec = [];
    let ecranCourant = 'connexion';
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-region',
      'access-control-allow-methods': 'POST, OPTIONS',
    };
    await contexte.route('**/functions/v1/ai-proxy', async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' });
      try {
        const corps = JSON.parse(req.postData() || '{}');
        for (const t of corps.payload?.texts || corps.texts || []) envois.push({ ecran: ecranCourant, tache: corps.task || '?', texte: t });
      } catch { envois.push({ ecran: ecranCourant, tache: '?', texte: '(corps illisible)' }); }
      return route.fulfill({ status: 503, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: 'ai-proxy absent du banc' }) });
    });
    const page = await contexte.newPage();
    // Chaque geste a son délai : un libellé absent ne fige pas le parcours jusqu'au délai du test.
    page.setDefaultTimeout(15_000);
    page.on('dialog', (d) => d.dismiss());
    try {
      await page.goto(PAGE_APP);
      await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
      await page.reload();
      expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
      expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
      await page.locator('input[type="email"]').fill(PATRON.email);
      await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
      await page.locator('form button[type="submit"]').click();
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
      // Langue par le sélecteur de la barre (menu, puis le choix).
      ecranCourant = 'tableau de bord';
      await page.getByRole('button', { name: /^Langue d'affichage/ }).first().click();
      await page.getByRole('menuitemradio', { name: nom }).first().click();
      await page.waitForTimeout(2_000);
      const passer = async (ecran, geste) => {
        ecranCourant = ecran;
        await geste().catch((e) => etapesEnEchec.push(`${ecran} : ${String(e?.message || e).split(String.fromCharCode(10))[0]}`));
        await page.waitForTimeout(2_500);
        await page.screenshot({ path: test.info().outputPath(`pv26-${langue}-${ecran.replace(/[^a-z]+/gi, '-')}.png`) }).catch(() => {});
      };
      await passer('Planning, accueil', () => page.evaluate(() => window.setPage('planning')));
      await passer('Planning, Faire le planning', () => page.getByRole('button', { name: /^(Make the schedule|Hacer el horario|Faire le planning)/ }).first().click());
      await passer('Planning, Dupliquer', async () => {
        await page.locator('button', { hasText: /^(Duplicate|Duplicar|Dupliquer)$/ }).first().click();
        await page.getByRole('dialog').last().locator('button[aria-expanded]').first().click();
      });
      await page.keyboard.press('Escape').catch(() => {});
      await passer('Planning, Gérer', () => page.locator('button[aria-haspopup="dialog"]', { hasText: /^(Manage|Gestionar|Gérer)$/ }).first().click());
      await page.keyboard.press('Escape').catch(() => {});
      await passer('Inventaire, accueil', () => page.evaluate(() => window.setPage('inventaire')));
      await passer('Inventaire, comptage', async () => {
        const champ = page.locator('input[aria-label*="Farine des langues"]').first();
        if (!(await champ.isVisible().catch(() => false))) await page.locator('button', { hasText: /^(Count the stock|Contar el stock|Cuento|Je compte)/ }).first().click();
      });
      await passer('Inventaire, file hors ligne', async () => {
        const champ = page.locator('input[aria-label*="Farine des langues"]').first();
        await contexte.setOffline(true);
        await champ.fill("3");
        await champ.press("Enter");
      });
      await contexte.setOffline(false);
      await page.waitForTimeout(3_000);
      await passer('Achats, import', async () => {
        await page.evaluate(() => window.setPage('achats'));
        await page.waitForTimeout(1_500);
        await page.locator('button', { hasText: /(Invoice received|Factura recibida|Facture reçue)/ }).first().click();
      });
      const connues = donneesConnues();
      const parEcran = {};
      for (const e of envois) {
        const genre = connues.has(e.texte.trim()) ? 'donnees' : 'interface';
        parEcran[e.ecran] ??= { donnees: [], interface: [] };
        if (!parEcran[e.ecran][genre].includes(e.texte)) parEcran[e.ecran][genre].push(e.texte);
      }
      constat[langue] = { etapes_en_echec: etapesEnEchec, appels_textes: envois.length, par_ecran: parEcran, saisie_hors_ligne: psql(`select count(*) from public.inventaire_saisies_offline where inventaire_id = ${L(INV)};`) };
      test.info().annotations.push({ type: `PV-26 ${nom}`, description: JSON.stringify(constat[langue]) });
    } finally {
      await contexte.close().catch(() => {});
    }
  });
}
