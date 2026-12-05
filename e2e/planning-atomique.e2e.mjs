// Duplication du Planning dans le navigateur (lot P0-B-22, section 19) : vrais
// comptes locaux, vraie base locale, vraie fenêtre « Dupliquer des horaires ».
// Chaque geste n'écrit qu'une fois (planning_appliquer), s'annule par la trace
// du serveur (planning_annuler), et un refus ne laisse rien en base ni à
// l'écran. Données isolées : des semaines de mars 2027, vides dans le jeu
// généré, posées et retirées par chaque parcours. Jamais de test.skip.
import { test, expect } from './garde-reseau.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../devenv/scripts/generer-donnees.mjs';
import { psql, sqlTexte } from '../devenv/tests/outils.mjs';
import { estHoteLocal } from '../devenv/scripts/garde-local.mjs';

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const A = 'etab-alpha';
const B = 'etab-beta';
// Semaines de travail (lundis), loin du jeu généré (23.11 au 20.12.2026).
const S1 = '2027-03-01';
const S2 = '2027-03-08';
const jour = (lundi, n) => {
  const d = new Date(`${lundi}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const FIN_PLAGE = '2027-03-31';

// Personnes planifiées (comptes actifs, hors direction).
const DUBOIS = persona('cuisiniere_b_alpha').id;
const CARRON = persona('serveur_alpha').id;
const VUILLE = persona('hote_alpha').id;
const INES = persona('cuisinier_beta').id;
const THEO = persona('femme_de_chambre_beta').id;

let debut = null;

function menage() {
  psql(`
    delete from public.planning_operations where etablissement_id in ('${A}', '${B}') and cree_le >= ${sqlTexte(debut)}::timestamptz;
    delete from public.shifts where etablissement_id in ('${A}', '${B}') and date between '${S1}' and '${FIN_PLAGE}';
    update public.profiles set actif = true where id = ${sqlTexte(VUILLE)};`);
}

test.beforeEach(() => {
  debut = psql('select now()::text;');
  menage();
});
test.afterEach(() => menage());

// Lignes posées en base : [id, etab, personne, date, debut, fin, pointageDebut?].
function poser(lignes) {
  const valeurs = lignes.map(([id, etab, user, date, de, a, pointe]) => `(${sqlTexte(id)}, '${etab}', ${sqlTexte(user)}, '${date}', '${de}', '${a}', 0, 'simple', 'confirmé', ${pointe ? sqlTexte(pointe) : 'null'})`);
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, type_shift, statut, pointage_debut) values ${valeurs.join(',\n')};`);
}

// Horaires d'une semaine : « personne|date|debut|fin » triés, et leurs ids.
function semaine(etab, lundi) {
  const brut = psql(`select coalesce(string_agg(id || '#' || user_id || '|' || date || '|' || to_char(debut, 'HH24:MI') || '|' || to_char(fin, 'HH24:MI'), ',' order by user_id, date, debut, id), '')
    from public.shifts where etablissement_id = '${etab}' and date between '${lundi}' and '${jour(lundi, 6)}';`);
  const lignes = brut ? brut.split(',') : [];
  return { ids: lignes.map((l) => l.split('#')[0]), horaires: lignes.map((l) => l.split('#')[1]) };
}
const operations = (etab) => {
  const brut = psql(`select coalesce(string_agg(statut, ',' order by cree_le), '') from public.planning_operations
    where etablissement_id = '${etab}' and cree_le >= ${sqlTexte(debut)}::timestamptz;`);
  return brut ? brut.split(',') : [];
};

async function seConnecter(page, cle, maison = 'Maison Alpha') {
  await page.goto('/vite-index.html');
  await page.locator('input[type="email"]').fill(persona(cle).email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText(maison).first()).toBeVisible();
}

// Écran « Faire le planning » sur la semaine du lundi donné.
async function ouvrirPlanning(page, lundi) {
  await page.evaluate(() => window.setPage('planning'));
  await page.getByRole('button', { name: /^Faire le planning/ }).click();
  const champ = page.getByLabel('Semaine affichée');
  await champ.fill(lundi);
  await expect(page.getByText(/^Semaine du /).first()).toBeVisible();
}

async function ouvrirDupliquer(page) {
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  const fenetre = page.getByRole('dialog').filter({ hasText: 'Dupliquer des horaires' });
  await expect(fenetre).toBeVisible();
  return fenetre;
}

const bandeau = (page, n) => page.getByText(`${n} horaires copiés.`);

test('patron : Copier sur la suivante, touché deux fois, écrit une seule fois, puis Annuler défait tout', async ({ page }, testInfo) => {
  poser([
    ['e2e-pa-1a', A, DUBOIS, jour(S1, 0), '09:00', '14:00'],
    ['e2e-pa-1b', A, DUBOIS, jour(S1, 1), '09:00', '14:00'],
    ['e2e-pa-1c', A, DUBOIS, jour(S1, 2), '09:00', '14:00'],
    ['e2e-pa-1d', A, CARRON, jour(S1, 0), '17:00', '22:00'],
    ['e2e-pa-1e', A, CARRON, jour(S1, 1), '17:00', '22:00'],
    ['e2e-pa-1f', A, CARRON, jour(S1, 3), '17:00', '22:00'],
  ]);
  const source = semaine(A, S1);
  await seConnecter(page, 'patron_alpha');
  await ouvrirPlanning(page, S1);
  const fenetre = await ouvrirDupliquer(page);
  await fenetre.getByRole('button', { name: /Copier cette semaine sur la suivante/ }).dblclick();

  await expect(bandeau(page, 6)).toBeVisible();
  const copies = semaine(A, S2);
  expect(copies.horaires).toEqual(source.horaires.map((h) => {
    const [u, d, de, a] = h.split('|');
    return [u, jour(d, 7), de, a].join('|');
  }));
  expect(operations(A), 'une seule opération malgré le double toucher').toEqual(['appliquee']);
  await testInfo.attach('copie-sur-la-suivante', { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });

  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect.poll(() => semaine(A, S2).ids.length).toBe(0);
  expect(operations(A)).toEqual(['annulee']);
  expect(semaine(A, S1)).toEqual(source);
});

test('responsable de cuisine : Reprendre la semaine d\'avant sur la semaine affichée', async ({ page }) => {
  poser([
    ['e2e-pa-2a', A, DUBOIS, jour(S1, 0), '08:00', '13:00'],
    ['e2e-pa-2b', A, DUBOIS, jour(S1, 4), '08:00', '13:00'],
    ['e2e-pa-2c', A, CARRON, jour(S1, 2), '11:00', '15:00'],
    ['e2e-pa-2d', A, CARRON, jour(S1, 5), '11:00', '15:00'],
  ]);
  await seConnecter(page, 'resp_cuisine_alpha');
  await ouvrirPlanning(page, S2);
  const fenetre = await ouvrirDupliquer(page);
  await fenetre.getByRole('button', { name: /Reprendre la semaine du/ }).click();

  await expect(bandeau(page, 4)).toBeVisible();
  expect(semaine(A, S2).horaires).toEqual([
    `${DUBOIS}|${jour(S2, 0)}|08:00|13:00`,
    `${DUBOIS}|${jour(S2, 4)}|08:00|13:00`,
    `${CARRON}|${jour(S2, 2)}|11:00|15:00`,
    `${CARRON}|${jour(S2, 5)}|11:00|15:00`,
  ].sort());
  expect(operations(A)).toEqual(['appliquee']);
});

test('patron de Bêta : Remplacer garde les horaires pointés, Annuler remet les horaires remplacés', async ({ page }, testInfo) => {
  poser([
    ['e2e-pa-3a', B, THEO, jour(S1, 0), '07:00', '12:00'],
    ['e2e-pa-3b', B, THEO, jour(S1, 1), '07:00', '12:00'],
    ['e2e-pa-3c', B, INES, jour(S1, 0), '09:00', '14:00'],
    // Semaine cible : deux horaires à remplacer, un horaire pointé à garder.
    ['e2e-pa-3x', B, THEO, jour(S2, 0), '15:00', '20:00'],
    ['e2e-pa-3y', B, INES, jour(S2, 1), '08:00', '10:00'],
    ['e2e-pa-3p', B, THEO, jour(S2, 2), '10:00', '12:00', '10:02'],
  ]);
  const avant = semaine(B, S2);
  await seConnecter(page, 'patron_beta', 'Maison Bêta');
  await ouvrirPlanning(page, S1);
  const fenetre = await ouvrirDupliquer(page);
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByRole('radio', { name: /Toute la semaine/ }).check();
  await fenetre.getByRole('radio', { name: /Remplacer ses horaires de la semaine/ }).check();
  await page.getByRole('button', { name: 'Dupliquer (3)' }).click();

  await expect(bandeau(page, 3)).toBeVisible();
  const apres = semaine(B, S2);
  expect(apres.ids).toContain('e2e-pa-3p');
  expect(apres.ids).not.toContain('e2e-pa-3x');
  expect(apres.ids).not.toContain('e2e-pa-3y');
  expect(apres.horaires).toEqual([
    `${THEO}|${jour(S2, 0)}|07:00|12:00`,
    `${THEO}|${jour(S2, 1)}|07:00|12:00`,
    `${THEO}|${jour(S2, 2)}|10:00|12:00`,
    `${INES}|${jour(S2, 0)}|09:00|14:00`,
  ].sort());
  await testInfo.attach('remplacer-pointe-garde', { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });

  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect.poll(() => semaine(B, S2).ids.sort()).toEqual([...avant.ids].sort());
  expect(semaine(B, S2)).toEqual(avant);
  expect(operations(B)).toEqual(['annulee']);
});

test('consultant multisite : Compléter une personne garde l\'existant ; une copie modifiée bloque l\'annulation entière', async ({ page }) => {
  poser([
    ['e2e-pa-4a', A, CARRON, jour(S1, 0), '09:00', '14:00'],
    ['e2e-pa-4b', A, CARRON, jour(S1, 1), '09:00', '14:00'],
    ['e2e-pa-4c', A, CARRON, jour(S1, 2), '09:00', '14:00'],
    ['e2e-pa-4d', A, CARRON, jour(S1, 3), '09:00', '14:00'],
    ['e2e-pa-4e', A, DUBOIS, jour(S1, 0), '09:00', '14:00'],
    ['e2e-pa-4k', A, CARRON, jour(S2, 0), '10:00', '12:00'],
  ]);
  await seConnecter(page, 'consultant');
  await ouvrirPlanning(page, S1);
  const fenetre = await ouvrirDupliquer(page);
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByRole('radio', { name: /La semaine d'une personne/ }).check();
  await fenetre.getByLabel('Personne', { exact: true }).selectOption(CARRON);
  await fenetre.getByRole('radio', { name: /Garder l'existant/ }).check();
  await page.getByRole('button', { name: 'Dupliquer (3)' }).click();

  await expect(bandeau(page, 3)).toBeVisible();
  const apres = semaine(A, S2);
  expect(apres.ids).toContain('e2e-pa-4k');
  expect(apres.horaires).toEqual([
    `${CARRON}|${jour(S2, 0)}|10:00|12:00`,
    `${CARRON}|${jour(S2, 1)}|09:00|14:00`,
    `${CARRON}|${jour(S2, 2)}|09:00|14:00`,
    `${CARRON}|${jour(S2, 3)}|09:00|14:00`,
  ]);

  // Une copie est modifiée ailleurs : l'annulation est refusée en entier.
  psql(`update public.shifts set fin = '15:00' where etablissement_id = '${A}' and user_id = ${sqlTexte(CARRON)} and date = '${jour(S2, 2)}';`);
  const modifiee = semaine(A, S2);
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByText(/Annulation impossible\..*une copie a été modifiée/)).toBeVisible();
  expect(semaine(A, S2)).toEqual(modifiee);
  expect(operations(A)).toEqual(['appliquee']);
  await expect(bandeau(page, 3)).toHaveCount(0);
});

// Gouvernante : la base la laisse gérer le planning par défaut (policies de
// shifts, planning_verifier_acteur), et l'écran aussi depuis la revue des rôles
// hôtel d'origin/main (defaultRoles de moduleConfig.js, 27.11.2026, en
// production). L'écart écrit à la livraison de P0-B-22 est fermé par
// l'intégration (étape 0 de QA-P) : l'écran offre « Faire le planning » et
// « Dupliquer », comme la base le permet.
test("gouvernante : « Faire le planning » et « Dupliquer », comme la base le permet", async ({ page }) => {
  await seConnecter(page, 'gouvernante_beta', 'Maison Bêta');
  await page.evaluate(() => window.setPage('planning'));
  await expect(page.getByRole('button', { name: /^Faire le planning/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^La semaine de l'équipe/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Faire le planning/ }).click();
  await expect(page.getByLabel('Semaine affichée')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dupliquer', exact: true })).toBeVisible();
});

test('cuisinier sans droit : ni « Faire le planning » ni « Dupliquer »', async ({ page }) => {
  await seConnecter(page, 'cuisinier_alpha');
  await page.evaluate(() => window.setPage('planning'));
  await expect(page.getByText('Mes horaires').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Faire le planning/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dupliquer', exact: true })).toHaveCount(0);
});

test('conflit concurrent : un horaire modifié après l\'aperçu fait refuser la copie, rien n\'est écrit, la relecture permet de valider', async ({ page }) => {
  poser([
    ['e2e-pa-6a', A, DUBOIS, jour(S1, 0), '09:00', '14:00'],
    ['e2e-pa-6b', A, DUBOIS, jour(S1, 1), '09:00', '14:00'],
    ['e2e-pa-6s', A, DUBOIS, jour(S2, 0), '16:00', '20:00'],
  ]);
  await seConnecter(page, 'patron_alpha');
  await ouvrirPlanning(page, S1);
  const fenetre = await ouvrirDupliquer(page);
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByRole('radio', { name: /Toute la semaine/ }).check();
  await fenetre.getByRole('radio', { name: /Remplacer ses horaires de la semaine/ }).check();
  await expect(page.getByRole('button', { name: 'Dupliquer (2)' })).toBeEnabled();

  // Quelqu'un modifie l'horaire à remplacer entre l'aperçu validé et son
  // application : la modification part quand la demande quitte la page, avant
  // qu'elle n'atteigne la base. Faite avant le clic, le temps réel peut la
  // livrer à l'écran d'abord : l'aperçu suit alors la grille, envoie la version
  // fraîche et la copie passe à bon droit (course vue au passage 1 de la
  // batterie finale : événement arrivé 11 ms après le début du clic).
  // La route laisse partir elle-même la requête locale : passée à la garde
  // réseau par fallback, la garde la reprend alors qu'elle est déjà traitée
  // (« Route is already handled »). Un hôte distant reste coupé par la garde.
  await page.route('**/rest/v1/rpc/planning_appliquer', (route) => {
    if (!estHoteLocal(new URL(route.request().url()).hostname)) return route.fallback();
    psql(`update public.shifts set fin = '21:00' where id = 'e2e-pa-6s';`);
    return route.continue();
  }, { times: 1 });
  const demande = page.waitForRequest((r) => r.method() === 'POST' && r.url().includes('/rest/v1/rpc/planning_appliquer'));
  const relu = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes('/rest/v1/shifts?') && r.url().includes('order='));
  await page.getByRole('button', { name: 'Dupliquer (2)' }).click();
  await expect(page.getByText(/Duplication impossible\. Le planning a changé depuis l'aperçu/)).toBeVisible();
  // Le refus vient du contrôle de version : la version envoyée est antérieure
  // à celle de la base.
  const envoye = (await demande).postDataJSON().p_proposition.supprimer;
  expect(envoye.map((s) => s.id)).toEqual(['e2e-pa-6s']);
  expect(psql(`select ${sqlTexte(envoye[0].maj)}::timestamptz < updated_at from public.shifts where id = 'e2e-pa-6s';`)).toBe('t');
  expect(semaine(A, S2).horaires).toEqual([`${DUBOIS}|${jour(S2, 0)}|16:00|21:00`]);
  expect(operations(A)).toEqual([]);
  await expect(fenetre).toBeVisible();

  // La grille est relue après le refus : la même fenêtre valide maintenant la
  // copie, une seule fois (un aperçu resté périmé serait refusé de nouveau).
  await relu;
  await expect(page.getByRole('button', { name: 'Dupliquer (2)' })).toBeEnabled();
  await page.getByRole('button', { name: 'Dupliquer (2)' }).click();
  await expect(bandeau(page, 2)).toBeVisible();
  expect(semaine(A, S2).horaires).toEqual([
    `${DUBOIS}|${jour(S2, 0)}|09:00|14:00`,
    `${DUBOIS}|${jour(S2, 1)}|09:00|14:00`,
  ]);
  expect(operations(A)).toEqual(['appliquee']);
});

// Le cas qui vidait la semaine cible avec l'ancien chemin (reproduction 1) :
// Remplacer, puis une personne de l'aperçu est désactivée avant la validation.
// L'ancien front, servi contre cette même base, efface encore la cible (banc
// de la section 17, livraison) ; celui-ci est refusé en entier.
test("personne désactivée après l'aperçu, en Remplacer : refus entier, semaine cible intacte", async ({ page }) => {
  poser([
    ['e2e-pa-7a', A, VUILLE, jour(S1, 0), '10:00', '15:00'],
    ['e2e-pa-7b', A, DUBOIS, jour(S1, 0), '09:00', '14:00'],
    ['e2e-pa-7x', A, VUILLE, jour(S2, 2), '10:00', '12:00'],
    ['e2e-pa-7y', A, DUBOIS, jour(S2, 1), '08:00', '10:00'],
  ]);
  const avant = semaine(A, S2);
  await seConnecter(page, 'patron_alpha');
  await ouvrirPlanning(page, S1);
  const fenetre = await ouvrirDupliquer(page);
  await fenetre.getByRole('button', { name: 'Autres copies' }).click();
  await fenetre.getByRole('radio', { name: /Toute la semaine/ }).check();
  await fenetre.getByRole('radio', { name: /Remplacer ses horaires de la semaine/ }).check();
  await expect(page.getByRole('button', { name: 'Dupliquer (2)' })).toBeEnabled();

  psql(`update public.profiles set actif = false where id = ${sqlTexte(VUILLE)};`);
  await page.getByRole('button', { name: 'Dupliquer (2)' }).click();
  await expect(page.getByText(/Duplication impossible\. Une personne de l'aperçu n'est plus active/)).toBeVisible();
  expect(semaine(A, S2)).toEqual(avant);
  expect(operations(A)).toEqual([]);
});
