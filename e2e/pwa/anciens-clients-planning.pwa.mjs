// Ancien client du Planning (lot P0-B-E3, E3-05, section 15) : le vrai build V0
// (1603b15e, avant le moteur atomique), son service worker installé, contre la
// base locale qui porte le moteur (P0-B-22), la garde des affectations
// (B-02A) et la fermeture de la suppression directe (a2, tranchée le
// 04.12.2026). Mode Remplacer, personne désactivée après l'aperçu.
//
// Le premier parcours est le témoin sans fermeture (retour arrière de a2 le
// temps du parcours) : V0 efface la semaine cible par DELETE direct,
// l'insertion est refusée, la semaine est perdue. Le second joue l'état
// livré : l'effacement de V0 est refusé, le refus s'affiche, rien n'est perdu.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const A = 'etab-alpha';
const S1 = '2027-04-05';
const S2 = '2027-04-12';
const FIN_PLAGE = '2027-04-30';
const jour = (lundi, n) => {
  const d = new Date(`${lundi}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const DUBOIS = persona('cuisiniere_b_alpha').id;
const VUILLE = persona('hote_alpha').id;
let debut = null;

function menage() {
  psql(`
    delete from public.planning_operations where etablissement_id = '${A}' and cree_le >= ${sqlTexte(debut)}::timestamptz;
    delete from public.shifts where etablissement_id = '${A}' and date between '${S1}' and '${FIN_PLAGE}';
    update public.profiles set actif = true where id = ${sqlTexte(VUILLE)};`);
}

function poser(lignes) {
  const valeurs = lignes.map(([id, user, date, de, a]) => `(${sqlTexte(id)}, '${A}', ${sqlTexte(user)}, '${date}', '${de}', '${a}', 0, 'simple', 'confirmé', null)`);
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut, pointage_debut) values ${valeurs.join(',\n')};`);
}

const idsSemaine = (lundi) => {
  const brut = psql(`select coalesce(string_agg(id, ',' order by id), '') from public.shifts where etablissement_id = '${A}' and date between '${lundi}' and '${jour(lundi, 6)}';`);
  return brut ? brut.split(',') : [];
};

test.beforeEach(() => {
  debut = psql('select now()::text;');
  menage();
});
test.afterEach(() => menage());

async function parcoursV0(page, V0) {
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await entreeDeLaPage(page), 'bundle V0').toBe(V0.entree);
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  await page.locator('input[type="email"]').fill(persona('patron_alpha').email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText('Maison Alpha').first()).toBeVisible();
  await page.evaluate(() => window.setPage('planning'));
  await page.getByRole('button', { name: /^Faire le planning/ }).click();
  await page.getByLabel('Semaine affichée').fill(S1);
  await expect(page.getByText(/^Semaine du /).first()).toBeVisible();
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Dupliquer des horaires' });
  await expect(fenetre).toBeVisible();
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByRole('radio', { name: /Toute la semaine/ }).check();
  await fenetre.getByRole('radio', { name: /Remplacer ses horaires de la semaine/ }).check();
  await expect(page.getByRole('button', { name: 'Dupliquer (2)' })).toBeEnabled();
  psql(`update public.profiles set actif = false where id = ${sqlTexte(VUILLE)};`);
  await page.getByRole('button', { name: 'Dupliquer (2)' }).click();
}

const DONNEES = [
  ['e2e-ac-1a', VUILLE, jour(S1, 0), '10:00', '15:00'],
  ['e2e-ac-1b', DUBOIS, jour(S1, 0), '09:00', '14:00'],
  ['e2e-ac-1x', VUILLE, jour(S2, 2), '10:00', '12:00'],
  ['e2e-ac-1y', DUBOIS, jour(S2, 1), '08:00', '10:00'],
];

// Droits de shifts, relus avant et après chaque parcours.
const DROITS_SHIFTS = 'select array_to_string(relacl, \',\') from pg_class where oid = \'public.shifts\'::regclass;';
const DROIT_DELETE = /authenticated=[a-zA-Z]*d[a-zA-Z]*\/postgres/;
const migration = (nom) => fs.readFileSync(new URL(`../../supabase/migrations/${nom}`, import.meta.url), 'utf8');
const FERMETURE = migration('20261204b_planning_fermeture_suppression.sql');
// Témoin : le droit DELETE rendu sans la procédure de retour arrière de a2,
// qui refuse tant que B-02A ou la garde de chevauchement sont posées (QALD-2).
const RENDRE_DELETE = 'grant delete on table public.shifts to authenticated;';

// Témoin sans fermeture : le droit DELETE de a2 est rendu le temps du
// parcours, la migration le retire de nouveau dans un finally, et
// les droits sont comparés octet pour octet (relacl). V0 efface la semaine
// cible par DELETE direct, l'insertion est refusée, la semaine est perdue :
// le défaut que la fermeture corrige.
test('témoin sans fermeture (retour arrière de a2) : V0 installé, Remplacer, personne désactivée après l\'aperçu : la semaine cible est perdue', async () => {
  const { V0 } = lireGenerations();
  const tentatives = [];
  const avant = psql(DROITS_SHIFTS);
  expect(avant, 'a2 livrée : droit DELETE de authenticated retiré au départ').not.toMatch(DROIT_DELETE);
  const serveur = await servir(V0.racine);
  const contexte = await ouvrirNavigateur(nouveauProfil('v0-planning-sans-fermeture'), tentatives);
  try {
    poser(DONNEES);
    expect(idsSemaine(S2)).toEqual(['e2e-ac-1x', 'e2e-ac-1y']);
    psql(RENDRE_DELETE);
    expect(psql(DROITS_SHIFTS)).toMatch(DROIT_DELETE);
    const page = await contexte.newPage();
    await parcoursV0(page, V0);
    // V0 efface d'abord la cible (DELETE direct), puis l'insertion des copies
    // est refusée (personne désactivée) et la remise aussi.
    await expect.poll(() => idsSemaine(S2), { timeout: 20_000 }).not.toContain('e2e-ac-1y');
    const restants = idsSemaine(S2);
    test.info().annotations.push({ type: 'constat', description: `semaine cible après le geste V0, sans fermeture : [${restants.join(', ')}]` });
    expect(restants, 'horaire de Dubois en semaine cible effacé sans remplacement').not.toContain('e2e-ac-1y');
    expect(psql(`select count(*) from public.shifts where etablissement_id = '${A}' and user_id = ${sqlTexte(DUBOIS)} and date between '${S2}' and '${jour(S2, 6)}';`), 'aucune copie de Dubois écrite').toBe('0');
    expect(psql(`select count(*) from public.planning_operations where etablissement_id = '${A}' and cree_le >= ${sqlTexte(debut)}::timestamptz;`), 'V0 ne passe pas par le moteur').toBe('0');
    expect(await entreeDeLaPage(page)).toBe(V0.entree);
  } finally {
    psql(FERMETURE);
    await contexte.close();
    await serveur.arreter();
  }
  expect(psql(DROITS_SHIFTS), 'droits de shifts remis octet pour octet').toBe(avant);
  verifierTentatives(tentatives);
});

// Option a2 d'E3-05, tranchée par le Lead sur délégation de Jérémy le
// 04.12.2026 (migration 20261204b_planning_fermeture_suppression, appliquée à
// la base locale par la synchronisation) : le droit DELETE de authenticated
// sur shifts est retiré. Le vrai V0 fait son geste : son effacement est
// refusé, il s'arrête avant de créer, le refus s'affiche. La variante a1
// (policy retirée) reste mesurée à part (devenv/tests/planning-fermeture-
// suppression.test.mjs) : effacement muet, Remplacer qui ajoute à côté.
test('P0-B, a2 livrée : V0 installé, Remplacer, personne désactivée après l\'aperçu : la semaine cible reste intacte et le refus s\'affiche', async () => {
  const { V0 } = lireGenerations();
  const tentatives = [];
  const avant = psql(DROITS_SHIFTS);
  expect(avant, 'a2 livrée : droit DELETE de authenticated retiré').not.toMatch(DROIT_DELETE);
  const serveur = await servir(V0.racine);
  const contexte = await ouvrirNavigateur(nouveauProfil('v0-planning-a2'), tentatives);
  try {
    poser(DONNEES);
    const page = await contexte.newPage();
    await parcoursV0(page, V0);
    await expect(page.getByText(/Duplication impossible\. Vous n'avez pas le droit de faire cette action\./).first()).toBeVisible();
    expect(idsSemaine(S2), 'semaine cible intacte').toEqual(['e2e-ac-1x', 'e2e-ac-1y']);
    expect(idsSemaine(S1), 'semaine source intacte').toEqual(['e2e-ac-1a', 'e2e-ac-1b']);
    expect(psql(`select count(*) from public.shifts where etablissement_id = '${A}' and date between '${S2}' and '${jour(S2, 6)}';`), 'aucune copie écrite').toBe('2');
    expect(psql(`select count(*) from public.planning_operations where etablissement_id = '${A}' and cree_le >= ${sqlTexte(debut)}::timestamptz;`), 'V0 ne passe pas par le moteur').toBe('0');
    expect(await entreeDeLaPage(page)).toBe(V0.entree);
  } finally {
    await contexte.close();
    await serveur.arreter();
  }
  expect(psql(DROITS_SHIFTS), 'droits de shifts inchangés').toBe(avant);
  verifierTentatives(tentatives);
});
