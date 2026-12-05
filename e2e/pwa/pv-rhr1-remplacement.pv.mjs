// QA-L-d, L-B-6 : parcours de remplacement sur le Planning de la chaîne, RH-R1
// allumé pour une maison (Alpha), QALB-8 compris. RH-R1 (20261205_rh_remplacement,
// origin/main 6960e9b2) posée à part sur la base locale de la chaîne ; l'écran
// est celui du front en ligne, VL (origin/main local 6960e9b2), seul à porter
// « Remplacer un absent » :
//   node devenv/scripts/generation-g1g2.mjs --ref=6960e9b2 --nom=VL
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-rhr1-remplacement
//
// Parcours 1 : le chef ouvre un horaire à venir de l'absente, touche
// « Remplacer », coche une personne, envoie ; la personne accepte depuis son
// Planning ; le chef valide : l'horaire passe au remplaçant.
// Parcours 2 (QALB-8) : même demande acceptée, puis l'horaire est effacé par
// planning_supprimer (M11, l'appel de l'écran V2, jeton du patron) ; le chef
// tente de valider, puis annule. Relevé : la demande, ses propositions, les
// messages. Imposé : l'horaire ne change de main qu'à la validation, et une
// validation refusée n'écrit rien. Alpha retrouve ses modules_actifs de départ
// (NULL sur le jeu de base) ; tout ce qui est posé est retiré, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte, connecter as connecterApi } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const L = sqlTexte;
const A = 'etab-alpha';
const LUNDI = '2027-05-31';
const FIN = '2027-06-06';
const DUBOIS = persona('cuisiniere_b_alpha').id;
const CANDIDAT = persona('cuisinier_alpha');
const CHEF = persona('patron_alpha');
const { VL } = lireGenerations();
const tentatives = [];
const constat = {};
let serveur = null;
let debut = null;
let modulesAvant = null;
const ouverts = [];

const nomDe = (id) => psql(`select prenom || ' ' || nom from public.profiles where id = ${L(id)};`);
const demande = (x) => psql(`select coalesce((select statut || '|X|' || coalesce(remplacant_id, '-') from public.remplacement_demandes where shift_id = ${L(x)} order by created_at desc limit 1), 'aucune');`);
const propositions = (demandeId) => psql(`select coalesce(string_agg(statut, ',' order by created_at), '-') from public.remplacement_propositions where demande_id = ${L(demandeId)};`);
const messagesRecus = (id) => psql(`select coalesce(string_agg(left(message, 90), ' / ' order by created_at), '-') from public.private_messages where recipient_id = ${L(id)} and created_at >= ${L(debut)}::timestamptz;`);
const titulaire = (x) => psql(`select coalesce((select case when user_id = ${L(DUBOIS)} then 'absente' when user_id = ${L(CANDIDAT.id)} then 'remplaçant' else 'autre' end from public.shifts where id = ${L(x)}), 'effacé');`);

async function ouvrirSession(cle) {
  const contexte = await ouvrirNavigateur(nouveauProfil(`pv-qald-rhr1-${cle}-${Date.now().toString(36)}`), tentatives);
  ouverts.push(contexte);
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle VL').toBe(VL.entree);
  await page.locator('input[type="email"]').fill(persona(cle).email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
  return page;
}
async function guetter(page, ms) {
  const vus = new Set();
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    for (const t of await page.locator('[role="status"], [role="alert"]').allInnerTexts().catch(() => [])) {
      const m = t.replace(/\s+/g, ' ').trim();
      if (m && !/^Nouvelle version|^Mise à jour/.test(m)) vus.add(m);
    }
    await page.waitForTimeout(250);
  }
  return [...vus];
}
async function accueilPlanning(page) {
  await page.reload();
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
  await page.evaluate(() => window.setPage('planning'));
  await page.waitForTimeout(1_500);
}
// Le chef ouvre l'horaire de l'absente et propose le service à la personne choisie.
async function proposer(chef, heures) {
  await accueilPlanning(chef);
  await chef.getByRole('button', { name: /^Faire le planning/ }).click();
  await chef.getByLabel('Semaine affichée').fill(LUNDI);
  await expect(chef.getByText(/^Semaine du /).first()).toBeVisible();
  const tous = chef.getByRole('tab', { name: 'Tous', exact: true });
  if (await tous.count()) await tous.click();
  await chef.getByRole('button', { name: `Modifier l'horaire de ${heures}` }).click();
  await chef.getByRole('button', { name: 'Remplacer', exact: true }).click();
  const fenetre = chef.getByRole('dialog').filter({ hasText: 'Remplacer un absent' });
  await expect(fenetre).toBeVisible();
  const cocher = fenetre.getByRole('checkbox', { name: nomDe(CANDIDAT.id), exact: true });
  await expect(cocher).toBeVisible({ timeout: 20_000 });
  const lignes = (await fenetre.innerText()).replace(/\s+/g, ' ').trim().slice(0, 500);
  await cocher.check();
  await fenetre.getByRole('button', { name: /^Envoyer/ }).click();
  return { fenetre: lignes, messages: await guetter(chef, 4_000) };
}
async function accepter(candidat) {
  await accueilPlanning(candidat);
  const carte = candidat.getByText(/Pouvez-vous remplacer/).first();
  await expect(carte).toBeVisible({ timeout: 20_000 });
  const texte = (await carte.innerText()).replace(/\s+/g, ' ').trim();
  await candidat.getByRole('button', { name: 'Accepter', exact: true }).first().click();
  return { carte: texte, messages: await guetter(candidat, 4_000) };
}
async function validerDepuisLaCarte(chef) {
  await accueilPlanning(chef);
  const bouton = chef.getByRole('button', { name: 'Valider', exact: true }).first();
  await expect(bouton).toBeVisible({ timeout: 20_000 });
  await bouton.click();
  return { messages: await guetter(chef, 5_000) };
}

function retirer() {
  psql(`delete from public.remplacement_demandes where etablissement_id = ${L(A)} and jour between ${L(LUNDI)} and ${L(FIN)};
delete from public.private_messages where created_at >= ${L(debut)}::timestamptz and (sender_id in (${L(CHEF.id)}, ${L(CANDIDAT.id)}, ${L(DUBOIS)}) or recipient_id in (${L(CHEF.id)}, ${L(CANDIDAT.id)}, ${L(DUBOIS)}));
delete from public.planning_operations where etablissement_id = ${L(A)} and cree_le >= ${L(debut)}::timestamptz;
delete from public.shifts where etablissement_id = ${L(A)} and date between ${L(LUNDI)} and ${L(FIN)};`);
}

test.beforeAll(async () => {
  expect(VL, 'génération VL construite').toBeTruthy();
  expect(psql('select to_regclass(\'public.remplacement_demandes\') is not null;'), 'RH-R1 posée').toBe('t');
  debut = psql('select now()::text;');
  expect(psql(`select count(*) from public.shifts where etablissement_id = ${L(A)} and date between ${L(LUNDI)} and ${L(FIN)};`), 'semaine vide au départ').toBe('0');
  modulesAvant = psql(`select coalesce(array_to_string(modules_actifs, ','), 'NULL') from public.etablissements where id = ${L(A)};`);
  // Allumer RH-R1 comme la case de Paramètres : les modules standard de VL, plus « remplacements ».
  const { defaultEtabModuleKeys } = await import(pathToFileURL(path.join(VL.racine, 'src', 'modules', 'moduleConfig.js')).href);
  const cles = [...defaultEtabModuleKeys, 'remplacements'];
  psql(`update public.etablissements set modules_actifs = array[${cles.map(L).join(',')}]::text[] where id = ${L(A)};`);
  constat.modules_avant = modulesAvant;
  constat.modules_allumes = cles;
  serveur = await servir(VL.racine);
});

test.afterAll(async () => {
  for (const c of ouverts) await c.close().catch(() => {});
  if (serveur) await serveur.arreter();
  retirer();
  psql(`update public.etablissements set modules_actifs = ${modulesAvant === 'NULL' ? 'null' : `string_to_array(${L(modulesAvant)}, ',')`} where id = ${L(A)};`);
  expect(psql(`select coalesce(array_to_string(modules_actifs, ','), 'NULL') from public.etablissements where id = ${L(A)};`), 'Alpha rendue').toBe(modulesAvant);
  expect(psql(`select (select count(*) from public.remplacement_demandes where etablissement_id = ${L(A)} and jour between ${L(LUNDI)} and ${L(FIN)}) + (select count(*) from public.shifts where etablissement_id = ${L(A)} and date between ${L(LUNDI)} and ${L(FIN)});`), 'tout est retiré').toBe('0');
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-rhr1.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('L-B-6, parcours 1 : Remplacer, la personne accepte depuis son Planning, le chef valide, l\'horaire passe au remplaçant', async () => {
  test.setTimeout(240_000);
  const x = 'pvrh-x1';
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut, pointage_debut)
    values (${L(x)}, ${L(A)}, ${L(DUBOIS)}, '2027-06-02', '09:00', '14:00', 0, 'simple', 'confirmé', null);`);
  const c = {};
  constat.parcours1 = c;
  const chef = await ouvrirSession('patron_alpha');
  c.proposition = await proposer(chef, '09:00-14:00');
  c.apres_proposition = { demande: demande(x), titulaire: titulaire(x) };
  expect(c.apres_proposition.demande).toMatch(/^ouverte\|X\|/);
  const candidat = await ouvrirSession('cuisinier_alpha');
  c.reponse = await accepter(candidat);
  c.apres_reponse = { demande: demande(x), titulaire: titulaire(x) };
  expect(c.apres_reponse.demande, 'acceptée par la personne').toBe(`acceptee|X|${CANDIDAT.id}`);
  expect(c.apres_reponse.titulaire, 'rien ne change avant la validation').toBe('absente');
  c.validation = await validerDepuisLaCarte(chef);
  c.apres_validation = { demande: demande(x), titulaire: titulaire(x), messages_remplacant: messagesRecus(CANDIDAT.id), messages_absente: messagesRecus(DUBOIS) };
  await chef.screenshot({ path: test.info().outputPath('rhr1-parcours1-chef.png') }).catch(() => {});
  test.info().annotations.push({ type: 'L-B-6 parcours 1', description: JSON.stringify(c) });
  expect(c.apres_validation.demande).toBe(`validee|X|${CANDIDAT.id}`);
  expect(c.apres_validation.titulaire, 'l\'horaire passe au remplaçant').toBe('remplaçant');
});

test('L-B-6, parcours 2 (QALB-8) : demande acceptée, horaire effacé par planning_supprimer, validation tentée puis annulation', async () => {
  test.setTimeout(240_000);
  const x = 'pvrh-x2';
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut, pointage_debut)
    values (${L(x)}, ${L(A)}, ${L(DUBOIS)}, '2027-06-03', '16:00', '21:00', 0, 'simple', 'confirmé', null);`);
  const c = {};
  constat.parcours2 = c;
  const chef = await ouvrirSession('patron_alpha');
  c.proposition = await proposer(chef, '16:00-21:00');
  const candidat = await ouvrirSession('cuisinier_alpha');
  c.reponse = await accepter(candidat);
  const demandeId = psql(`select id from public.remplacement_demandes where shift_id = ${L(x)};`);
  expect(psql(`select statut from public.remplacement_demandes where id = ${L(demandeId)};`)).toBe('acceptee');
  // L'écran V2 efface l'horaire : planning_supprimer, avec la version lue (updated_at).
  const api = await connecterApi('patron_alpha');
  const maj = psql(`select updated_at::text from public.shifts where id = ${L(x)};`);
  const sup = await api.rpc('planning_supprimer', { p_etablissement_id: A, p_horaires: [{ id: x, maj }] });
  c.suppression = { erreur: sup.error ? `${sup.error.code} ${sup.error.message}` : null, rendu: sup.data };
  c.apres_suppression = { titulaire: titulaire(x), demande: psql(`select statut || '|' || coalesce(shift_id, 'null') from public.remplacement_demandes where id = ${L(demandeId)};`), propositions: propositions(demandeId) };
  c.validation = await validerDepuisLaCarte(chef);
  c.apres_validation = { demande: psql(`select statut || '|' || coalesce(shift_id, 'null') from public.remplacement_demandes where id = ${L(demandeId)};`), propositions: propositions(demandeId) };
  await chef.screenshot({ path: test.info().outputPath('rhr1-qalb8-validation.png') }).catch(() => {});
  // Annulation par le chef, depuis la carte.
  const annuler = chef.getByRole('button', { name: 'Annuler', exact: true }).first();
  c.annulation_proposee = await annuler.isVisible().catch(() => false);
  if (c.annulation_proposee) {
    await annuler.click();
    c.annulation = { messages: await guetter(chef, 4_000) };
  }
  c.apres_annulation = {
    demande: psql(`select statut || '|' || coalesce(shift_id, 'null') from public.remplacement_demandes where id = ${L(demandeId)};`),
    propositions: propositions(demandeId),
    messages_remplacant: messagesRecus(CANDIDAT.id),
  };
  test.info().annotations.push({ type: 'L-B-6 parcours 2 QALB-8', description: JSON.stringify(c) });
  expect(c.suppression.erreur, 'planning_supprimer passe').toBe(null);
  expect(c.apres_suppression.titulaire).toBe('effacé');
  expect(c.apres_validation.demande, 'validation refusée : la demande n\'est pas validée').not.toMatch(/^validee/);
});
