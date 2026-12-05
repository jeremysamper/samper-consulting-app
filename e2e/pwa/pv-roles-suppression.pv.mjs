// QA-L-c, PV-13 (plan B1-QA, section 2.1 ; P0-B-01 section 7) : écran Rôles,
// suppression d'un compte qui a un historique (horaires), sur le V2 installé
// (le dossier courant), base locale de la chaîne.
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-roles-suppression
//
// Un compte d'essai (connexion locale créée par le rôle de service, profil
// cuisinier d'Alpha) porte deux horaires passés. Le patron d'Alpha ouvre
// l'écran Rôles : ce qu'il voit est relevé (le plan lui prête le geste ; le
// code le réserve au consultant, canEdit). Le consultant supprime le compte
// par les boutons (« Gérer le compte », « Supprimer le compte », confirmation).
// Le serveur de fonctions ne tourne pas en local (kong rend 503 sur
// /functions/v1/delete-user) : le front prend son repli, la suppression
// directe du profil. Imposé : rien n'est effacé (profil, horaires, compte de
// connexion). Relevés : le message affiché, la liste après le geste. Le
// chemin par la fonction delete-user est décrit par lecture de code.
// Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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
const MARQUE = `pv13-${Date.now().toString(36)}`;
const EMAIL = `${MARQUE}@essai.test`;
const NOM = 'Historique';
const PRENOM = 'Essai PV-13';
const PERSONNE = new RegExp(`^EH ${PRENOM} ${NOM}`);
const tentatives = [];
const constat = {};
let serveur = null;
let compte = null;

const personne = (cle) => PERSONAS.find((p) => p.cle === cle);
const etat = () => psql(`select (select count(*) from public.profiles where id = ${L(compte)}) || '|' || (select count(*) from public.shifts where user_id = ${L(compte)})
  || '|' || (select count(*) from auth.users where id = ${L(compte)}::uuid);`);

async function ouvrir(cle, appels) {
  const { V2 } = lireGenerations();
  const contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalc-roles-${cle}`), tentatives);
  const page = await contexte.newPage();
  page.on('dialog', (d) => { appels.push({ type: d.type(), message: d.message() }); d.accept(); });
  page.on('response', (r) => { if (r.url().includes('/functions/v1/delete-user')) appels.push({ type: 'delete-user', statut: r.status() }); });
  page.on('requestfailed', (r) => { if (r.url().includes('/functions/v1/delete-user')) appels.push({ type: 'delete-user', echec: r.failure()?.errorText || 'échec' }); });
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

async function aller(page, id) {
  await page.evaluate((p) => window.setPage(p), id);
  await page.waitForTimeout(2_000);
  return page.evaluate(() => { const v = localStorage.getItem('sc_page'); try { return JSON.parse(v); } catch { return v; } });
}

test.beforeAll(async () => {
  const { data, error } = await clientService().auth.admin.createUser({ email: EMAIL, password: crypto.randomUUID(), email_confirm: true });
  if (error) throw new Error(`compte d'essai : ${error.message}`);
  compte = data.user.id;
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values (${L(compte)}, ${L(EMAIL)}, ${L(PRENOM)}, ${L(NOM)}, 'cuisinier', array[${L(A)}]::text[], true);
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values
  (${L(`${MARQUE}-s1`)}, ${L(A)}, ${L(compte)}, current_date - 9, '09:00', '14:00'),
  (${L(`${MARQUE}-s2`)}, ${L(A)}, ${L(compte)}, current_date - 8, '09:00', '14:00');`);
  expect(etat()).toBe('1|2|1');
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
});

test.afterAll(async () => {
  if (serveur) await serveur.arreter();
  if (compte) {
    psql(`set session_replication_role = replica;
delete from public.shifts where user_id = ${L(compte)};
delete from public.journal_activite where ligne_id = ${L(compte)} or ligne_id like ${L(`${MARQUE}%`)};
delete from public.profiles where id = ${L(compte)};
set session_replication_role = origin;`);
    await clientService().auth.admin.deleteUser(compte);
    expect(etat(), 'tout est retiré').toBe('0|0|0');
  }
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-pv13.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-13 : le patron d\'Alpha sur l\'écran Rôles ; ce qu\'il voit du compte qui a des horaires est relevé', async () => {
  const appels = [];
  const { contexte, page } = await ouvrir('patron_alpha', appels);
  try {
    const c = {};
    c.page = await aller(page, 'roles');
    c.acces_refuse = await page.getByText('Vous n\'avez pas accès à ce module').count() > 0;
    c.compte_liste = await page.getByRole('button', { name: PERSONNE }).count() > 0;
    c.gerer_le_compte = await page.getByRole('button', { name: 'Gérer le compte' }).count();
    await page.screenshot({ path: test.info().outputPath('pv13-patron-roles.png') });
    constat.patron = c;
    test.info().annotations.push({ type: 'PV-13 patron', description: JSON.stringify(c) });
    expect(etat(), 'rien n\'est effacé').toBe('1|2|1');
  } finally {
    await contexte.close().catch(() => {});
  }
});

test('PV-13 : le consultant supprime par les boutons le compte qui a des horaires ; le refus s\'affiche, rien n\'est effacé', async () => {
  const appels = [];
  const { contexte, page } = await ouvrir('consultant', appels);
  try {
    const c = {};
    c.page = await aller(page, 'roles');
    expect(c.page).toBe('roles');
    // La liste montre une personne par bouton ; la fiche choisie porte « Gérer le compte ».
    await page.getByRole('button', { name: PERSONNE }).click({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Gérer le compte' }).click();
    const fenetre = page.getByRole('dialog').last();
    await expect(fenetre).toBeVisible();
    await fenetre.getByText('Supprimer le compte', { exact: true }).click();
    // Issue du geste : refus, repli ou succès, chacun par son message.
    const message = page.locator('[role="status"], [role="alert"]').filter({ hasText: /Suppression impossible|n'a pas été supprimé|Profil retiré/ });
    c.message_attendu_vu = await message.first().waitFor({ state: 'visible', timeout: 45_000 }).then(() => true, () => false);
    await page.waitForTimeout(1_500);
    c.messages = (await page.locator('[role="status"], [role="alert"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    c.dialogues = appels.filter((a) => a.type !== 'delete-user');
    c.fonction_delete_user = appels.filter((a) => a.type === 'delete-user');
    c.compte_encore_liste = await page.getByRole('button', { name: PERSONNE }).count() > 0;
    c.etat_base = etat();
    await page.screenshot({ path: test.info().outputPath('pv13-consultant-apres.png') });
    await page.reload();
    await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
    await aller(page, 'roles');
    c.compte_liste_apres_rechargement = await page.getByRole('button', { name: PERSONNE }).count() > 0;
    constat.consultant = c;
    test.info().annotations.push({ type: 'PV-13 consultant', description: JSON.stringify(c) });
    expect(c.dialogues.some((d) => d.type === 'confirm'), 'confirmation demandée').toBe(true);
    expect(etat(), 'profil, horaires et compte de connexion intacts').toBe('1|2|1');
    expect(c.compte_liste_apres_rechargement, 'le compte reste dans la liste après rechargement').toBe(true);
  } finally {
    await contexte.close().catch(() => {});
  }
});
