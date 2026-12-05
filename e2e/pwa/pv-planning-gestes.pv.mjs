// QA-L-c, PV-20 (plan B1-QA, section 2.1 ; P0-B-22 section 20, backlog
// P0-B-22-H) : les gestes de duplication du Planning non joués dans le
// navigateur en P0-B-22, sur le V2 installé (le dossier courant), base locale
// de la chaîne, patron d'Alpha :
//   - « Une journée » de la fenêtre Dupliquer (Autres copies) ;
//   - « Dupliquer vers… » depuis le mode sélection ;
//   - la saisie groupée (« Plusieurs personnes ou plusieurs jours ») ;
//   - la confirmation CCNT avant une duplication (« Copier cette semaine sur
//     la suivante » d'une semaine de 72 heures) : « Revenir sans enregistrer »,
//     puis « Enregistrer quand même ».
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-planning-gestes
//
// Données isolées, comme planning-atomique.e2e.mjs : semaines de mars 2027,
// vides dans le jeu généré, posées et retirées par chaque parcours. Imposé :
// le nombre d'horaires écrits par geste, une seule opération par geste
// (planning_appliquer) quand le geste passe par le moteur, rien d'écrit après
// « Revenir sans enregistrer ». Le reste est relevé.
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

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const A = 'etab-alpha';
const S1 = '2027-03-01';
const S2 = '2027-03-08';
const FIN_PLAGE = '2027-03-31';
const jour = (lundi, n) => { const d = new Date(`${lundi}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DUBOIS = persona('cuisiniere_b_alpha').id;
const CARRON = persona('serveur_alpha').id;
const tentatives = [];
const constat = {};
let serveur = null;
let contexte = null;
let page = null;
let debut = null;
const groupesAffiches = [];

function menage() {
  psql(`delete from public.planning_operations where etablissement_id = '${A}' and cree_le >= ${sqlTexte(debut)}::timestamptz;
delete from public.shifts where etablissement_id = '${A}' and date between '${S1}' and '${FIN_PLAGE}';`);
}
function poser(lignes) {
  const valeurs = lignes.map(([id, user, date, de, a]) => `(${sqlTexte(id)}, '${A}', ${sqlTexte(user)}, '${date}', '${de}', '${a}', 0, 'simple', 'confirmé', null)`);
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut, pointage_debut) values ${valeurs.join(',\n')};`);
}
const horaires = (de, a) => {
  const brut = psql(`select coalesce(string_agg(user_id || '|' || date || '|' || to_char(debut, 'HH24:MI') || '|' || to_char(fin, 'HH24:MI'), ',' order by date, user_id, debut), '')
    from public.shifts where etablissement_id = '${A}' and date between '${de}' and '${a}';`);
  return brut ? brut.split(',') : [];
};
const operations = () => {
  const brut = psql(`select coalesce(string_agg(statut, ',' order by cree_le), '') from public.planning_operations where etablissement_id = '${A}' and cree_le >= ${sqlTexte(debut)}::timestamptz;`);
  return brut ? brut.split(',') : [];
};

async function ouvrirPlanning(lundi) {
  await page.reload();
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
  await page.evaluate(() => window.setPage('planning'));
  await page.getByRole('button', { name: /^Faire le planning/ }).click();
  await page.getByLabel('Semaine affichée').fill(lundi);
  await expect(page.getByText(/^Semaine du /).first()).toBeVisible();
  // Le groupe affiché est retenu d'une visite à l'autre : relevé, puis « Tous ».
  const onglet = page.getByRole('tab', { selected: true }).first();
  groupesAffiches.push(await onglet.innerText().catch(() => '?'));
  await page.getByRole('tab', { name: 'Tous', exact: true }).click();
  await page.waitForTimeout(1_000);
}
async function ouvrirDupliquer() {
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Dupliquer des horaires' });
  await expect(fenetre).toBeVisible();
  return fenetre;
}
const messages = async () => (await page.locator('[role="status"], [role="alert"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);

test.beforeAll(async () => {
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalc-planning-${Date.now().toString(36)}`), tentatives);
  page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(persona('patron_alpha').email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
});

test.beforeEach(() => {
  debut = psql('select now()::text;');
  menage();
});
test.afterEach(() => menage());

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  debut = '2000-01-01';
  psql(`delete from public.shifts where etablissement_id = '${A}' and date between '${S1}' and '${FIN_PLAGE}';`);
  expect(horaires(S1, FIN_PLAGE).length, 'tout est retiré').toBe(0);
  verifierTentatives(tentatives);
  constat.groupes_affiches_a_l_ouverture = groupesAffiches;
  const sortie = test.info().outputPath('constat-pv20.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-20, « Une journée » : le lundi de l\'équipe recopié vers le mercredi et le jeudi, une seule opération', async () => {
  poser([
    ['pv20-j-1', DUBOIS, jour(S1, 0), '09:00', '14:00'],
    ['pv20-j-2', CARRON, jour(S1, 0), '17:00', '22:00'],
    ['pv20-j-3', DUBOIS, jour(S1, 1), '09:00', '14:00'],
  ]);
  await ouvrirPlanning(S1);
  const fenetre = await ouvrirDupliquer();
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByText('Une journée', { exact: true }).click();
  await fenetre.locator('#dupliquer-jour').selectOption(jour(S1, 0));
  const cibles = fenetre.locator('button[aria-pressed]');
  const n = await cibles.count();
  const libelles = await cibles.allInnerTexts();
  // Mercredi et jeudi : les jours proposés suivent le lundi source, dans l'ordre.
  const mer = libelles.findIndex((t) => /^mer/i.test(t.trim()));
  const jeu = libelles.findIndex((t) => /^jeu/i.test(t.trim()));
  await cibles.nth(mer).click();
  await cibles.nth(jeu).click();
  const apercu = (await fenetre.locator('[aria-live="polite"]').innerText()).replace(/\s+/g, ' ').trim();
  await fenetre.getByRole('button', { name: /^Dupliquer \(\d+\)$/ }).click();
  await expect.poll(() => horaires(jour(S1, 2), jour(S1, 3)).length, { timeout: 20_000 }).toBe(4);
  const c = { jours_proposes: n, libelles, apercu, ecrits: horaires(jour(S1, 2), jour(S1, 3)), operations: operations(), messages: await messages() };
  await page.screenshot({ path: test.info().outputPath('pv20-journee.png') });
  constat.journee = c;
  test.info().annotations.push({ type: 'PV-20 journée', description: JSON.stringify(c) });
  expect([...c.ecrits].sort()).toEqual([
    `${DUBOIS}|${jour(S1, 2)}|09:00|14:00`, `${CARRON}|${jour(S1, 2)}|17:00|22:00`,
    `${DUBOIS}|${jour(S1, 3)}|09:00|14:00`, `${CARRON}|${jour(S1, 3)}|17:00|22:00`,
  ].sort());
  expect(c.operations).toEqual(['appliquee']);
});

test('PV-20, « Dupliquer vers… » : un horaire coché recopié chez une autre personne sur deux jours', async () => {
  poser([['pv20-v-1', DUBOIS, jour(S1, 0), '09:00', '14:00']]);
  await ouvrirPlanning(S1);
  await page.getByRole('button', { name: 'Gérer', exact: true }).click();
  await page.getByRole('dialog').last().getByText('Sélectionner plusieurs horaires', { exact: true }).click();
  const cases = page.getByRole('checkbox', { name: 'Sélectionner cet horaire' });
  await expect(cases.first()).toBeVisible();
  const nCases = await cases.count();
  await cases.first().check();
  await page.getByRole('button', { name: 'Dupliquer vers…' }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Dupliquer vers…' });
  await expect(fenetre).toBeVisible();
  const jours = fenetre.locator('label').filter({ has: page.locator('input[type="checkbox"]') });
  const libellesJours = await jours.allInnerTexts();
  // Jours : mardi et mercredi ; personne : Carron (serveur d'Alpha).
  const nomCarron = psql(`select prenom || ' ' || nom from public.profiles where id = ${sqlTexte(CARRON)};`);
  for (const re of [/^mar/i, /^mer/i]) {
    const i = libellesJours.findIndex((t) => re.test(t.trim()));
    await jours.nth(i).locator('input[type="checkbox"]').check();
  }
  // La personne d'origine est pré-cochée (DupliquerVersModal) : relevée, puis décochée.
  const nomDubois = psql(`select prenom || ' ' || nom from public.profiles where id = ${sqlTexte(DUBOIS)};`);
  const caseDubois = fenetre.locator('label').filter({ hasText: nomDubois }).locator('input[type="checkbox"]').first();
  const origineCochee = await caseDubois.isChecked();
  if (origineCochee) await caseDubois.uncheck();
  await fenetre.locator('label').filter({ hasText: nomCarron }).locator('input[type="checkbox"]').first().check();
  await fenetre.getByRole('button', { name: /^Dupliquer \(\d+\)$/ }).click();
  await expect.poll(() => horaires(jour(S1, 1), jour(S1, 2)).length, { timeout: 20_000 }).toBe(2);
  const c = { cases: nCases, jours: libellesJours, origine_pre_cochee: origineCochee, personne: nomCarron, ecrits: horaires(jour(S1, 1), jour(S1, 2)), operations: operations(), messages: await messages() };
  await page.screenshot({ path: test.info().outputPath('pv20-dupliquer-vers.png') });
  constat.dupliquer_vers = c;
  test.info().annotations.push({ type: 'PV-20 Dupliquer vers', description: JSON.stringify(c) });
  expect(c.ecrits).toEqual([`${CARRON}|${jour(S1, 1)}|09:00|14:00`, `${CARRON}|${jour(S1, 2)}|09:00|14:00`]);
});

test('PV-20, saisie groupée : deux personnes, du lundi au mercredi de la semaine suivante, 09:00 à 14:00', async () => {
  await ouvrirPlanning(S2);
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await page.getByRole('dialog').last().getByText('Plusieurs personnes ou plusieurs jours', { exact: true }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Saisie groupée d\'horaires' });
  await expect(fenetre).toBeVisible();
  for (const id of [DUBOIS, CARRON]) {
    const nom = psql(`select prenom || ' ' || nom from public.profiles where id = ${sqlTexte(id)};`);
    await fenetre.locator('label').filter({ hasText: nom }).locator('input[type="checkbox"]').first().check();
  }
  const dates = fenetre.locator('input[type="date"]');
  await dates.nth(0).fill(jour(S2, 0));
  await dates.nth(1).fill(jour(S2, 2));
  const heures = fenetre.locator('input[type="time"]');
  if (await heures.count()) {
    await heures.nth(0).fill('09:00');
    await heures.nth(1).fill('14:00');
  }
  const creer = fenetre.getByRole('button', { name: /^Créer \(\d+\)$/ });
  const libelle = await creer.innerText();
  await creer.click();
  await expect.poll(() => horaires(jour(S2, 0), jour(S2, 6)).length, { timeout: 20_000 }).toBe(6);
  const c = { bouton: libelle, ecrits: horaires(jour(S2, 0), jour(S2, 6)), operations: operations(), messages: await messages() };
  await page.screenshot({ path: test.info().outputPath('pv20-saisie-groupee.png') });
  constat.saisie_groupee = c;
  test.info().annotations.push({ type: 'PV-20 saisie groupée', description: JSON.stringify(c) });
  expect(c.ecrits.every((h) => h.endsWith('|09:00|14:00'))).toBe(true);
});

test('PV-20, confirmation CCNT avant une duplication : semaine de 72 heures copiée sur la suivante ; « Revenir sans enregistrer » n\'écrit rien, « Enregistrer quand même » écrit une fois', async () => {
  poser([0, 1, 2, 3, 4, 5].map((n) => [`pv20-c-${n}`, DUBOIS, jour(S1, n), '08:00', '20:00']));
  await ouvrirPlanning(S1);
  let fenetre = await ouvrirDupliquer();
  await fenetre.getByRole('button', { name: /Copier cette semaine sur la suivante/ }).click();
  const ccnt = page.getByRole('dialog').filter({ hasText: 'Règles de la CCNT' });
  await expect(ccnt).toBeVisible();
  const c = { regles: (await ccnt.innerText()).replace(/\s+/g, ' ').trim().slice(0, 600) };
  await page.screenshot({ path: test.info().outputPath('pv20-ccnt.png') });
  await ccnt.getByRole('button', { name: 'Revenir sans enregistrer' }).click();
  await page.waitForTimeout(2_000);
  c.apres_revenir = { ecrits: horaires(S2, jour(S2, 6)).length, operations: operations(), fenetre_dupliquer_ouverte: await page.getByRole('dialog').filter({ hasText: 'Dupliquer des horaires' }).count() };
  expect(c.apres_revenir.ecrits, 'rien d\'écrit').toBe(0);
  expect(c.apres_revenir.operations).toEqual([]);
  if (!c.apres_revenir.fenetre_dupliquer_ouverte) fenetre = await ouvrirDupliquer();
  await fenetre.getByRole('button', { name: /Copier cette semaine sur la suivante/ }).click();
  await expect(ccnt).toBeVisible();
  await ccnt.getByRole('button', { name: 'Enregistrer quand même' }).click();
  await expect.poll(() => horaires(S2, jour(S2, 6)).length, { timeout: 20_000 }).toBe(6);
  c.apres_enregistrer = { ecrits: horaires(S2, jour(S2, 6)).length, operations: operations(), messages: await messages() };
  constat.ccnt = c;
  test.info().annotations.push({ type: 'PV-20 CCNT', description: JSON.stringify(c) });
  expect(c.apres_enregistrer.operations).toEqual(['appliquee']);
});
