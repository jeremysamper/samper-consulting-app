// PV-06 (plan B1-QA ; QA-L-b, puis batterie en QA-L-c, décision L-B-7) : export
// fiduciaire avant et après les étapes 1 à 3 de P0-B-24 (20261205b à
// 20261205d) et le correctif de P0-B-23 (20261205e), sur le V2 installé et la
// base locale de la chaîne, verrou réservé. Issues imposées.
//
//   npm run test:pwa (après node devenv/scripts/generations-pwa.mjs)
//
// Même jeu de données : trois factures d'Alpha du mois en cours, une de Bêta.
// Le patron d'Alpha exporte le CSV par les boutons (« Export fiduciaire »,
// « CSV ») avec les quatre migrations posées ; puis leurs retours arrière sont
// joués en local (e, d, c, b), la page est rechargée, l'export refait ; puis les
// migrations sont reposées (b, c, d, e). Les deux fichiers sont comparés ligne à
// ligne. Dans la batterie, la garde d'état relit R-02 à R-06 et R-18 avant
// chaque commande : l'empreinte de ces relevés est prise avant les retours
// arrière et doit être retrouvée après la repose, sans quoi le parcours échoue
// ici, au lieu d'arrêter la batterie plus loin (code 4).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import { releverLocal, empreinteEnsemble, GARDE_BATTERIE } from '../../devenv/scripts/releves.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIGRATIONS = ['20261205b_achats_documents_droits', '20261205c_achats_pieces_confidentialite', '20261205d_inventaire_droits_gestes', '20261205e_documents_fichiers_correctif'];
const A = 'etab-alpha';
const B = 'etab-beta';
const L = sqlTexte;
const MARQUE = 'pv-qalb-fid';
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const tentatives = [];
const constat = {};
let serveur = null;
let contexte = null;
let page = null;

const lireFichier = (nom) => fs.readFileSync(path.join(RACINE, 'supabase', 'migrations', nom), 'utf8');

function poser() {
  psql(`delete from public.achats_documents where id like ${L(`${MARQUE}%`)};
insert into public.achats_documents (id, etablissement_id, type_document, fournisseur_nom, numero, date_document, lignes, total_ht, total_ttc, tva_taux, regle_le, regle_mode)
values
  (${L(`${MARQUE}-1`)}, ${L(A)}, 'facture', 'Fournisseur QA-L-b un', 'PV-QALB-006-1', current_date, '[{"libelle":"Farine","montantLigne":100}]'::jsonb, 100, 108.1, 8.1, null, null),
  (${L(`${MARQUE}-2`)}, ${L(A)}, 'facture', 'Fournisseur QA-L-b deux', 'PV-QALB-006-2', current_date, '[{"libelle":"Lait","montantLigne":50}]'::jsonb, 50, 51.3, 2.6, current_date, 'virement'),
  (${L(`${MARQUE}-3`)}, ${L(A)}, 'facture', 'Fournisseur QA-L-b trois', 'PV-QALB-006-3', current_date, '[{"libelle":"Vin","montantLigne":200}]'::jsonb, 200, 216.2, 8.1, null, null),
  (${L(`${MARQUE}-4`)}, ${L(B)}, 'facture', 'Fournisseur QA-L-b Bêta', 'PV-QALB-006-4', current_date, '[{"libelle":"Bêta","montantLigne":10}]'::jsonb, 10, 10.81, 8.1, null, null);`);
}
function retirer() {
  psql(`delete from public.achats_documents where id like ${L(`${MARQUE}%`)};
delete from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)};`);
}
const restes = () => psql(`select (select count(*) from public.achats_documents where id like ${L(`${MARQUE}%`)})
  + (select count(*) from public.journal_activite where ligne_id like ${L(`${MARQUE}%`)});`);

async function exporterCsv(nom) {
  await page.evaluate(() => window.setPage('dashboard'));
  await page.waitForTimeout(500);
  await page.evaluate(() => window.setPage('achats'));
  await page.waitForTimeout(1_500);
  const retour = page.getByRole('button', { name: 'Retour' });
  if (await retour.count()) await retour.first().click().catch(() => {});
  // « Export fiduciaire » est dans l'écran « Je règle les factures », ouvert par sa
  // tuile depuis l'accueil des achats (constat du premier lancement).
  await page.getByRole('button', { name: /^Je règle les factures/ }).first().click({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Export fiduciaire' }).first().click({ timeout: 20_000 });
  const fenetre = page.getByRole('dialog', { name: /Export fiduciaire/ });
  await expect(fenetre).toBeVisible();
  const mois = fenetre.getByText('Mois en cours', { exact: true });
  if (await mois.count()) await mois.first().click();
  const [telechargement] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    fenetre.getByRole('button', { name: 'CSV', exact: true }).click(),
  ]);
  const chemin = test.info().outputPath(`${nom}-${telechargement.suggestedFilename()}`);
  await telechargement.saveAs(chemin);
  await page.screenshot({ path: test.info().outputPath(`${nom}.png`) });
  await fenetre.getByRole('button', { name: /Fermer/ }).first().click().catch(() => page.keyboard.press('Escape'));
  return fs.readFileSync(chemin, 'utf8');
}

test.beforeAll(async () => {
  retirer();
  poser();
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('pv-qalb-fiduciaire'), tentatives);
  page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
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
});

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-pv06.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-06 : export fiduciaire CSV identique avec et sans 20261205b à 20261205e (retours arrière locaux, puis migrations reposées)', async () => {
  const apres = await exporterCsv('avec-b-c-d');
  const empreinte = () => empreinteEnsemble(releverLocal(GARDE_BATTERIE), GARDE_BATTERIE);
  const garde = empreinte();
  for (const m of [...MIGRATIONS].reverse()) psql(lireFichier(`${m}.rollback.sql`));
  constat.retours_joues = [...MIGRATIONS].reverse();
  let avant = null;
  try {
    await page.reload();
    await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
    avant = await exporterCsv('sans-b-c-d');
  } finally {
    for (const m of MIGRATIONS) psql(lireFichier(`${m}.sql`));
    constat.migrations_reposees = MIGRATIONS;
    constat.empreinte_garde_retrouvee = empreinte() === garde;
  }
  expect(constat.empreinte_garde_retrouvee, 'migrations reposées : empreinte de la garde de la batterie (R-02 à R-06, R-18) retrouvée').toBe(true);
  const la = apres.split(/\r?\n/);
  const lb = avant.split(/\r?\n/);
  const ecarts = [];
  for (let i = 0; i < Math.max(la.length, lb.length); i += 1) if (la[i] !== lb[i]) ecarts.push({ ligne: i + 1, avec: la[i] ?? null, sans: lb[i] ?? null });
  constat.lignes_avec = la.length;
  constat.lignes_sans = lb.length;
  constat.ecarts = ecarts;
  constat.facture_beta_absente = !apres.includes('PV-QALB-006-4') && !avant.includes('PV-QALB-006-4');
  constat.factures_alpha = ['1', '2', '3'].map((n) => ({ numero: `PV-QALB-006-${n}`, avec: apres.includes(`PV-QALB-006-${n}`), sans: avant.includes(`PV-QALB-006-${n}`) }));
  test.info().annotations.push({ type: 'PV-06', description: JSON.stringify({ lignes: [la.length, lb.length], ecarts: ecarts.length, beta_absente: constat.facture_beta_absente }) });
  expect(constat.facture_beta_absente, 'la facture de Bêta n\'entre jamais dans l\'export d\'Alpha').toBe(true);
  expect(ecarts, 'mêmes lignes avec et sans les étapes 1 à 3').toEqual([]);
  expect(la.length, "en-tête, trois factures d'Alpha, total et fin de fichier").toBe(6);
  for (const f of constat.factures_alpha) expect([f.avec, f.sans], `${f.numero} dans les deux exports`).toEqual([true, true]);
});
