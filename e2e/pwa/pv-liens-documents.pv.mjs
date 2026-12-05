// P0-B-23, décision L-C-3 du Lead : durée des liens signés que l'app demande
// pour le bucket documents, relevée dans le vrai front (V2, dossier courant)
// sur la base locale de la chaîne, verrou réservé.
//
//   node devenv/scripts/generations-pwa.mjs
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-liens-documents
//
// Le patron d'Alpha ouvre un PDF dans Documents (aperçu), puis le télécharge
// depuis l'aperçu. Les demandes de signature (POST /storage/v1/object/sign/
// documents/...) sont lues au réseau : l'aperçu demande 3600 s, le
// téléchargement 60 s, et le lien de 60 s donne bien le fichier. Tout ce qui
// est posé porte MARQUE et est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { clientService, psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const L = sqlTexte;
const MARQUE = `pv-liens-${Date.now().toString(36)}`;
const NOM = `${MARQUE}.pdf`;
const CHEMIN = `${A}/${MARQUE}.pdf`;
const PDF = Buffer.from('%PDF-1.4\n% fichier d\'essai L-C-3, aucun contenu réel\n%%EOF\n');
const PATRON = PERSONAS.find((p) => p.cle === 'patron_alpha');
const tentatives = [];
const signatures = [];
const constat = {};
let serveur = null;
let contexte = null;
let page = null;

async function retirer() {
  await clientService().storage.from('documents').remove([CHEMIN]);
  psql(`delete from public.documents where id like ${L(`${MARQUE}%`)};
delete from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)};`);
}
const restes = () => psql(`select (select count(*) from storage.objects where name like ${L(`%${MARQUE}%`)})
  + (select count(*) from public.documents where id like ${L(`${MARQUE}%`)})
  + (select count(*) from public.documents_fichiers_retires where storage_path like ${L(`%${MARQUE}%`)});`);

test.beforeAll(async () => {
  const r = await clientService().storage.from('documents').upload(CHEMIN, PDF, { contentType: 'application/pdf' });
  expect(r.error, `dépôt d'essai : ${r.error?.message}`).toBeNull();
  psql(`insert into public.documents (id, etablissement_id, parent_id, type, nom, storage_path, mime_type)
values (${L(`${MARQUE}-doc`)}, ${L(A)}, null, 'file', ${L(NOM)}, ${L(CHEMIN)}, 'application/pdf');`);
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil('pv-liens-documents'), tentatives);
  contexte.on('request', (req) => {
    if (req.method() === 'POST' && req.url().includes('/storage/v1/object/sign/documents/')) {
      signatures.push({ chemin: decodeURIComponent(req.url().split('/object/sign/documents/')[1] || ''), corps: req.postData() });
    }
  });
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
  await retirer();
  expect(restes(), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-liens-documents.json');
  fs.mkdirSync(test.info().outputDir, { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('L-C-3 : aperçu d\'un PDF par un lien de 3600 s, téléchargement par un lien de 60 s qui donne le fichier', async () => {
  await page.evaluate(() => window.setPage('documents'));
  const ligne = page.getByRole('button', { name: `Ouvrir ${NOM}` }).first();
  await ligne.click({ timeout: 30_000 });
  const apercu = page.getByRole('dialog', { name: NOM });
  await expect(apercu).toBeVisible();
  await expect.poll(() => signatures.length).toBeGreaterThanOrEqual(1);
  const [telechargement] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    apercu.getByRole('button', { name: 'Télécharger', exact: true }).click(),
  ]);
  const chemin = test.info().outputPath(`telecharge-${telechargement.suggestedFilename()}`);
  await telechargement.saveAs(chemin);
  await page.screenshot({ path: test.info().outputPath('apercu.png') });
  constat.signatures = signatures.map((s) => ({ chemin: s.chemin.replace(MARQUE, '<marque>'), corps: s.corps }));
  constat.nom_telecharge = telechargement.suggestedFilename().replace(MARQUE, '<marque>');
  constat.contenu_identique = fs.readFileSync(chemin).equals(PDF);
  test.info().annotations.push({ type: 'L-C-3', description: JSON.stringify(constat) });
  const durees = signatures.filter((s) => s.chemin === CHEMIN).map((s) => JSON.parse(s.corps || '{}').expiresIn);
  expect(durees, 'aperçu puis téléchargement').toEqual([3600, 60]);
  expect(constat.contenu_identique, 'le lien de 60 s donne le fichier').toBe(true);
});
