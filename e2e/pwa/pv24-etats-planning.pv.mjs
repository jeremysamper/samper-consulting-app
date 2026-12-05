// QA-L-d, PV-24 (plan B1-QA, section 4.4) : les gestes du Planning de l'ancien
// front contre chaque état intermédiaire de la séquence de production. Les
// parcours de test:pwa ne font jouer le Planning qu'à V0 (Remplacer) et à V2 :
// ce fichier fait jouer un ancien front et relit, pour R, ce que V2 a écrit.
// L'ancien front est V1 (8070a382, moteur sans E3), nommé « front actuel » par
// le plan, ou VL (origin/main local 6960e9b2, le front en ligne, sans moteur :
// node devenv/scripts/generation-g1g2.mjs --ref=6960e9b2 --nom=VL).
//
//   PV24_ETAT=S3 PV24_ANCIEN=VL npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv24-etats-planning
//
// L'état est relu dans la base, pas déduit de PV24_ETAT (simple étiquette du
// constat) : a2 (droit DELETE de authenticated retiré sur shifts), B-02A
// (déclencheur trg_shifts_verif_affectation), garde de chevauchement
// (trg_shifts_verif_chevauchement_ins), Contract (absences_motif_neutre()).
// Imposé : rien de perdu en silence (une écriture refusée laisse la base
// intacte et s'affiche ; une écriture acceptée est complète), et l'issue que
// l'état commande (refus quand la garde est posée, succès sinon). Les cas
// sans garde sont relevés comme témoins. Semaines de mai 2027, vides dans le
// jeu généré, posées et retirées par chaque parcours.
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
const S1 = '2027-05-03';
const S2 = '2027-05-10';
const FIN_PLAGE = '2027-05-23';
const jour = (lundi, n) => { const d = new Date(`${lundi}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DUBOIS = persona('cuisiniere_b_alpha').id;
const VUILLE = persona('hote_alpha').id;
const NOM_ANCIEN = process.env.PV24_ANCIEN || 'V1';
const ETIQUETTE = `${process.env.PV24_ETAT || 'non-nomme'}-${NOM_ANCIEN}`;
const generations = lireGenerations();
const { V2 } = generations;
const ANCIEN = generations[NOM_ANCIEN];
const tentatives = [];
const constat = { etiquette: ETIQUETTE };
let etat = null;
let serveur = null;
let contexte = null;
let page = null;
let debut = null;
// Écritures envoyées à la base (méthode, table ou fonction, statut) et erreurs de la page, par parcours.
let ecritures = [];
let erreursPage = [];
const releverJournal = () => { const r = { ecritures, erreurs_page: erreursPage }; ecritures = []; erreursPage = []; return r; };

const relireEtat = () => ({
  a2: !/authenticated=[a-zA-Z]*d[a-zA-Z]*\//.test(psql('select array_to_string(relacl, \',\') from pg_class where oid = \'public.shifts\'::regclass;')),
  b02a: psql('select count(*) from pg_trigger where tgname = \'trg_shifts_verif_affectation\' and not tgisinternal;') === '1',
  chevauchement: psql('select count(*) from pg_trigger where tgname = \'trg_shifts_verif_chevauchement_ins\' and not tgisinternal;') === '1',
  contract: psql('select coalesce(public.absences_motif_neutre(), \'null\');') === 'absence',
});

function menage() {
  psql(`delete from public.planning_operations where etablissement_id = '${A}' and cree_le >= ${sqlTexte(debut)}::timestamptz;
delete from public.shifts where etablissement_id = '${A}' and date between '${S1}' and '${FIN_PLAGE}';
update public.profiles set actif = true where id in (${sqlTexte(VUILLE)}, ${sqlTexte(DUBOIS)});`);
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
const ids = (de, a) => {
  const brut = psql(`select coalesce(string_agg(id, ',' order by id), '') from public.shifts where etablissement_id = '${A}' and date between '${de}' and '${a}';`);
  return brut ? brut.split(',') : [];
};
const operations = () => {
  const brut = psql(`select coalesce(string_agg(type || ':' || statut, ',' order by cree_le), '') from public.planning_operations where etablissement_id = '${A}' and cree_le >= ${sqlTexte(debut)}::timestamptz;`);
  return brut ? brut.split(',') : [];
};
const messages = async () => (await page.locator('[role="status"], [role="alert"]').allInnerTexts().catch(() => []))
  .map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && !/^Nouvelle version|^Mise à jour/.test(t));
const refusAffiche = (liste) => liste.some((t) => /impossible/i.test(t));
// Tous les messages vus pendant la durée donnée (relevé toutes les 250 ms), dans la page et dans les fenêtres ouvertes.
async function guetter(ms) {
  const vus = new Set();
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    for (const m of await messages()) vus.add(m);
    const textes = await page.locator('[role="dialog"]').allInnerTexts().catch(() => []);
    for (const tx of textes) for (const l of tx.split(/\r?\n/)) if (/impossible|refus|droit/i.test(l)) vus.add(`fenêtre : ${l.trim()}`);
    await page.waitForTimeout(250);
  }
  return [...vus];
}

async function ouvrirGeneration(generation, nom) {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  serveur = await servir(generation.racine);
  contexte = await ouvrirNavigateur(nouveauProfil(`pv-qald-pv24-${nom}-${Date.now().toString(36)}`), tentatives);
  page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => erreursPage.push(String(e.message || e).slice(0, 200)));
  page.on('response', (r) => {
    const req = r.request();
    const u = new URL(r.url());
    if (req.method() !== 'GET' && /\/(rest|storage)\/v1\//.test(u.pathname)) ecritures.push(`${req.method()} ${u.pathname.replace(/^.*\/v1\//, '')} ${r.status()}`);
  });
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), `bundle ${nom}`).toBe(generation.entree);
  await page.locator('input[type="email"]').fill(persona('patron_alpha').email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
}

async function ouvrirSemaine(lundi) {
  await page.reload();
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
  await page.evaluate(() => window.setPage('planning'));
  await page.getByRole('button', { name: /^Faire le planning/ }).click();
  await page.getByLabel('Semaine affichée').fill(lundi);
  await expect(page.getByText(/^Semaine du /).first()).toBeVisible();
  const tous = page.getByRole('tab', { name: 'Tous', exact: true });
  if (await tous.count()) await tous.click();
  await page.waitForTimeout(1_000);
}

// Second horaire du jour pour la seule personne qui a un horaire dans la semaine affichée.
async function ajouterSecondHoraire(de, a) {
  await page.getByRole('button', { name: 'Ajouter un second horaire' }).click();
  await page.getByRole('button', { name: /^Autre horaire/ }).click();
  const fenetre = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Créer', exact: true }) });
  await expect(fenetre).toBeVisible();
  const heures = fenetre.locator('input[type="time"]');
  await heures.nth(0).fill(de);
  await heures.nth(1).fill(a);
  return fenetre;
}
async function confirmerSiCcnt() {
  const quandMeme = page.getByRole('button', { name: /^Enregistrer quand même/ });
  if (await quandMeme.isVisible().catch(() => false)) await quandMeme.click();
}

test.beforeAll(async () => {
  expect(ANCIEN, `génération ${NOM_ANCIEN} construite`).toBeTruthy();
  expect(ANCIEN.entree).not.toBe(V2.entree);
  debut = psql('select now()::text;');
  etat = relireEtat();
  constat.etat_relu = etat;
  expect(horaires(S1, FIN_PLAGE).length, 'semaines de mai 2027 vides au départ').toBe(0);
  await ouvrirGeneration(ANCIEN, NOM_ANCIEN);
});

test.beforeEach(() => {
  debut = psql('select now()::text;');
  menage();
  releverJournal();
});
test.afterEach(() => menage());

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  debut = '2000-01-01';
  menage();
  expect(horaires(S1, FIN_PLAGE).length, 'tout est retiré').toBe(0);
  expect(psql(`select count(*) from public.profiles where id in (${sqlTexte(VUILLE)}, ${sqlTexte(DUBOIS)}) and actif is not true;`), 'personnes réactivées').toBe('0');
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath(`constat-pv24-${ETIQUETTE}.json`);
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-24, ancien front « Remplacer ses horaires de la semaine » : semaine remplacée en entier, ou intacte avec le refus affiché', async () => {
  poser([
    ['pv24-r-1a', VUILLE, jour(S1, 0), '10:00', '15:00'],
    ['pv24-r-1b', DUBOIS, jour(S1, 0), '09:00', '14:00'],
    ['pv24-r-2x', VUILLE, jour(S2, 2), '10:00', '12:00'],
    ['pv24-r-2y', DUBOIS, jour(S2, 1), '08:00', '10:00'],
  ]);
  await ouvrirSemaine(S1);
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Dupliquer des horaires' });
  await expect(fenetre).toBeVisible();
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByRole('radio', { name: /Toute la semaine/ }).check();
  await fenetre.getByRole('radio', { name: /Remplacer ses horaires de la semaine/ }).check();
  await fenetre.getByRole('button', { name: /^Dupliquer \(\d+\)$/ }).click();
  const vus = await guetter(6_000);
  const c = { cible: horaires(S2, jour(S2, 6)), source: horaires(S1, jour(S1, 6)), ids_cible: ids(S2, jour(S2, 6)), operations: operations(), messages: vus, ...releverJournal() };
  // Une fenêtre restée ouverte peut porter le refus dans son propre texte.
  if (await fenetre.isVisible().catch(() => false)) {
    c.fenetre_ouverte = (await fenetre.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 600);
    c.messages = [...c.messages, ...(await fenetre.locator('[role="alert"], [role="status"], [aria-live]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => /impossible/i.test(t))];
  }
  constat.remplacer = c;
  await page.screenshot({ path: test.info().outputPath(`pv24-${ETIQUETTE}-remplacer.png`) }).catch(() => {});
  test.info().annotations.push({ type: `PV-24 ${ETIQUETTE} Remplacer`, description: JSON.stringify(c) });
  const remplacee = [`${VUILLE}|${jour(S2, 0)}|10:00|15:00`, `${DUBOIS}|${jour(S2, 0)}|09:00|14:00`].sort();
  const intacte = ['pv24-r-2x', 'pv24-r-2y'];
  const complet = JSON.stringify([...c.cible].sort()) === JSON.stringify(remplacee);
  const inchange = JSON.stringify(c.ids_cible) === JSON.stringify(intacte) && refusAffiche(c.messages);
  expect(complet || inchange, 'rien de perdu : semaine remplacée en entier, ou intacte avec le refus affiché').toBe(true);
  expect(c.source.length, 'semaine source intacte').toBe(2);
  // Par le moteur (planning_appliquer), a2 ne touche pas le geste ; par les écritures directes, l'effacement est refusé.
  const moteur = c.operations.some((o) => o.startsWith('semaines:'));
  c.voie = moteur ? 'moteur (planning_appliquer)' : 'écritures directes';
  if (moteur) expect(complet, 'par le moteur : semaine remplacée, a2 ou non').toBe(true);
  else if (etat.a2) expect(inchange, 'écritures directes et a2 posée : effacement refusé, refus affiché').toBe(true);
  else expect(complet, 'écritures directes sans a2 : semaine remplacée').toBe(true);
});

test('PV-24, ancien front, suppression d\'un horaire : effacé sans a2, refus affiché et horaire gardé avec a2', async () => {
  poser([['pv24-s-1', DUBOIS, jour(S1, 2), '09:00', '14:00']]);
  await ouvrirSemaine(S1);
  await page.getByRole('button', { name: 'Modifier l\'horaire de 09:00-14:00' }).click();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  const vus = await guetter(6_000);
  const c = { ...releverJournal(), restant: ids(S1, jour(S1, 6)), messages: vus, case_affichee: await page.getByRole('button', { name: 'Modifier l\'horaire de 09:00-14:00' }).count() };
  constat.suppression = c;
  await page.screenshot({ path: test.info().outputPath(`pv24-${ETIQUETTE}-suppression.png`) }).catch(() => {});
  test.info().annotations.push({ type: `PV-24 ${ETIQUETTE} suppression`, description: JSON.stringify(c) });
  const efface = c.restant.length === 0;
  const garde = c.restant.length === 1 && refusAffiche(c.messages);
  expect(efface || garde, 'rien de perdu en silence : effacé, ou gardé avec le refus affiché').toBe(true);
  if (etat.a2) {
    expect(garde, 'a2 posée : suppression refusée, refus affiché').toBe(true);
    // Relevé : l'écran garde-t-il la case après le refus (pas d'effacement optimiste) ?
    c.ecran_coherent = c.case_affichee === 1;
  } else expect(efface, 'sans a2 : horaire effacé').toBe(true);
});

test('PV-24, ancien front, horaire pour une personne partie après l\'ouverture de la saisie : refusé avec B-02A, écrit sinon (témoin)', async () => {
  poser([['pv24-a-1', VUILLE, jour(S1, 2), '08:00', '10:00']]);
  await ouvrirSemaine(S1);
  const fenetre = await ajouterSecondHoraire('16:00', '18:00');
  psql(`update public.profiles set actif = false where id = ${sqlTexte(VUILLE)};`);
  await fenetre.getByRole('button', { name: 'Créer', exact: true }).click();
  await confirmerSiCcnt();
  const vus = await guetter(6_000);
  const c = { ...releverJournal(), horaires: horaires(S1, jour(S1, 6)), messages: vus, fenetre_ouverte: await fenetre.isVisible().catch(() => false) };
  constat.affectation = c;
  await page.screenshot({ path: test.info().outputPath(`pv24-${ETIQUETTE}-affectation.png`) }).catch(() => {});
  test.info().annotations.push({ type: `PV-24 ${ETIQUETTE} affectation`, description: JSON.stringify(c) });
  const ecrit = c.horaires.includes(`${VUILLE}|${jour(S1, 2)}|16:00|18:00`);
  if (etat.b02a) {
    expect(ecrit, 'B-02A posée : rien d\'écrit pour une personne partie').toBe(false);
    expect(refusAffiche(c.messages), 'B-02A posée : refus affiché').toBe(true);
  } else c.temoin = ecrit ? 'écrit pour une personne partie (défaut que B-02A corrige)' : 'non écrit';
  expect(c.horaires, 'horaire d\'origine gardé').toContain(`${VUILLE}|${jour(S1, 2)}|08:00|10:00`);
});

test('PV-24, ancien front, horaire qui chevauche un autre de la même personne : refusé avec la garde de chevauchement, écrit sinon (témoin)', async () => {
  poser([['pv24-c-1', DUBOIS, jour(S1, 2), '09:00', '14:00']]);
  await ouvrirSemaine(S1);
  const fenetre = await ajouterSecondHoraire('12:00', '16:00');
  await fenetre.getByRole('button', { name: 'Créer', exact: true }).click();
  await confirmerSiCcnt();
  const vus = await guetter(6_000);
  const c = { ...releverJournal(), horaires: horaires(S1, jour(S1, 6)), messages: vus, fenetre_ouverte: await fenetre.isVisible().catch(() => false) };
  constat.chevauchement = c;
  await page.screenshot({ path: test.info().outputPath(`pv24-${ETIQUETTE}-chevauchement.png`) }).catch(() => {});
  test.info().annotations.push({ type: `PV-24 ${ETIQUETTE} chevauchement`, description: JSON.stringify(c) });
  const ecrit = c.horaires.includes(`${DUBOIS}|${jour(S1, 2)}|12:00|16:00`);
  if (etat.chevauchement) {
    expect(ecrit, 'garde posée : chevauchement non écrit').toBe(false);
    expect(refusAffiche(c.messages), 'garde posée : refus affiché').toBe(true);
  } else c.temoin = ecrit ? 'chevauchement écrit (défaut que la garde corrige)' : 'non écrit (refusé avant la base)';
  expect(c.horaires, 'horaire d\'origine gardé').toContain(`${DUBOIS}|${jour(S1, 2)}|09:00|14:00`);
});

test('PV-24, R : V2 duplique une semaine par le moteur, puis l\'ancien front (Instant Rollback) la relit, la modifie et en efface une copie', async () => {
  test.setTimeout(240_000);
  poser([
    ['pv24-rb-1a', VUILLE, jour(S1, 0), '10:00', '15:00'],
    ['pv24-rb-1b', DUBOIS, jour(S1, 1), '09:00', '14:00'],
  ]);
  const c = {};
  constat.r = c;
  await ouvrirGeneration(V2, 'V2');
  await ouvrirSemaine(S1);
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Dupliquer des horaires' });
  await expect(fenetre).toBeVisible();
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByRole('radio', { name: /Toute la semaine/ }).check();
  await fenetre.getByRole('button', { name: /^Dupliquer \(\d+\)$/ }).click();
  await expect.poll(() => horaires(S2, jour(S2, 6)).length, { timeout: 20_000 }).toBe(2);
  c.v2 = { copies: horaires(S2, jour(S2, 6)), operations: operations(), messages: await messages(), ...releverJournal() };
  // Instant Rollback : le front revient à l'ancien, sur la même base.
  await ouvrirGeneration(ANCIEN, `${NOM_ANCIEN}-retour`);
  await ouvrirSemaine(S2);
  c.v1_lit = {
    vuille: await page.getByRole('button', { name: 'Modifier l\'horaire de 10:00-15:00' }).count(),
    dubois: await page.getByRole('button', { name: 'Modifier l\'horaire de 09:00-14:00' }).count(),
  };
  // L'ancien front modifie une copie (fin à 16:00), puis efface l'autre.
  await page.getByRole('button', { name: 'Modifier l\'horaire de 10:00-15:00' }).click();
  const edition = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Enregistrer', exact: true }) });
  await expect(edition).toBeVisible();
  await edition.locator('input[type="time"]').nth(1).fill('16:00');
  await edition.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await confirmerSiCcnt();
  await page.waitForTimeout(2_000);
  await page.getByRole('button', { name: 'Modifier l\'horaire de 09:00-14:00' }).click();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  const vus = await guetter(6_000);
  c.v1_apres = { horaires: horaires(S2, jour(S2, 6)), messages: vus, ...releverJournal() };
  await page.screenshot({ path: test.info().outputPath(`pv24-${ETIQUETTE}-r.png`) }).catch(() => {});
  test.info().annotations.push({ type: `PV-24 ${ETIQUETTE} R`, description: JSON.stringify(c) });
  expect(c.v2.operations.some((o) => /appliquee$/.test(o)), 'V2 écrit par le moteur').toBe(true);
  expect(c.v1_lit, 'ancien front : relit les deux copies de V2').toEqual({ vuille: 1, dubois: 1 });
  if (etat.a2) {
    expect(c.v1_apres.horaires, 'a2 posée : la modification passe, la suppression est refusée').toEqual([`${VUILLE}|${jour(S2, 0)}|10:00|16:00`, `${DUBOIS}|${jour(S2, 1)}|09:00|14:00`]);
    expect(refusAffiche(c.v1_apres.messages), 'refus affiché').toBe(true);
  } else {
    expect(c.v1_apres.horaires, 'ancien front : modifie et efface les copies écrites par V2').toEqual([`${VUILLE}|${jour(S2, 0)}|10:00|16:00`]);
  }
});
