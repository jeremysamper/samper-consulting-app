// Parcours de l'application sur la base locale (lot P0-A) : connexion réelle
// des personas, planning, pointage, absences, comptes refusés, démo publique
// et application historique. Aucune requête ne quitte la machine (garde-reseau).
import { test, expect } from './garde-reseau.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../devenv/scripts/generer-donnees.mjs';
import { psql } from '../devenv/tests/outils.mjs';
import { REF_PROD } from '../devenv/scripts/garde-local.mjs';

const persona = (cle) => PERSONAS.find((p) => p.cle === cle);
const sqlTexte = (v) => `'${String(v).replace(/'/g, "''")}'`;

async function seConnecter(page, cle) {
  await page.goto('/vite-index.html');
  await page.locator('input[type="email"]').fill(persona(cle).email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
}

async function attendreCoque(page) {
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText('Maison Alpha').first()).toBeVisible();
}

test('la page de connexion se charge et vise la base locale', async ({ page }) => {
  const appelsApi = [];
  page.on('request', (r) => { if (r.url().includes(':54321/')) appelsApi.push(r.url()); });
  await page.goto('/vite-index.html');
  await expect(page.locator('input[type="email"]')).toBeVisible();
  const config = await page.evaluate(() => window.SUPABASE_CONFIG?.url || null);
  expect(config === null || config.startsWith('http://127.0.0.1:54321')).toBe(true);
  await seConnecter(page, 'patron_alpha');
  await attendreCoque(page);
  expect(appelsApi.length, 'les lectures passent par la pile locale').toBeGreaterThan(0);
});

test('le patron se connecte et voit le planning de sa maison', async ({ page }) => {
  const serveur = psql(`select prenom from public.profiles where id = ${sqlTexte(persona('serveur_alpha').id)};`);
  await seConnecter(page, 'patron_alpha');
  await attendreCoque(page);
  await page.evaluate(() => window.setPage('planning'));
  await page.getByRole('button', { name: /^Faire le planning/ }).click();
  await expect(page.getByText(serveur).filter({ visible: true }).first()).toBeVisible();
});

// Fixtures datées par le serveur (lot P0-A.1, ticket 05). Le jeu généré pour
// les tests est figé sur une référence explicite : il ne contient pas
// forcément « aujourd'hui ». Un parcours qui dépend du jour pose donc sa propre
// ligne, datée par l'horloge du serveur (Europe/Zurich, comme l'application),
// et la retire à la fin. Jamais de test.skip : un parcours ignoré fait échouer
// la commande (e2e/bilan-rapporteur.mjs).
const AUJOURDHUI_SERVEUR = "(now() at time zone 'Europe/Zurich')::date";

test('pointage : une personne qui travaille aujourd\'hui pointe son arrivée', async ({ page }) => {
  const p = persona('cuisinier_alpha');
  const shiftId = `e2e-pointage-${Date.now()}`;
  // Les services générés de la personne pour ce jour sont mis de côté le temps
  // du parcours, pour que la carte ne propose que le service de la fixture.
  const misDeCote = psql(`select coalesce(string_agg(id || '=' || date, ',' order by id), '') from public.shifts
    where user_id = ${sqlTexte(p.id)} and date = ${AUJOURDHUI_SERVEUR};`).split(',').filter(Boolean).map((l) => l.split('='));
  try {
    if (misDeCote.length) psql(`update public.shifts set date = date '1999-01-04' where id in (${misDeCote.map(([id]) => sqlTexte(id)).join(', ')});`);
    psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, poste, type_shift, statut)
      values (${sqlTexte(shiftId)}, 'etab-alpha', ${sqlTexte(p.id)}, ${AUJOURDHUI_SERVEUR}, '00:05', '23:55', 0, ${sqlTexte(p.role)}, 'simple', 'confirmé');`);
    await seConnecter(page, p.cle);
    await attendreCoque(page);
    await page.getByRole('button', { name: /Pointer mon arrivée/ }).first().click();
    await expect(page.getByText(/Arrivée pointée à/).first()).toBeVisible();
    expect(psql(`select pointage_debut is not null from public.shifts where id = ${sqlTexte(shiftId)};`)).toBe('t');
  } finally {
    psql(`delete from public.shifts where id = ${sqlTexte(shiftId)}
      or (user_id = ${sqlTexte(p.id)} and date = ${AUJOURDHUI_SERVEUR} and id not like 'shift-%');`);
    for (const [id, date] of misDeCote) psql(`update public.shifts set date = ${sqlTexte(date)} where id = ${sqlTexte(id)};`);
  }
});

test('absences : la responsable voit l\'absence acceptée de l\'équipe', async ({ page }) => {
  const absente = persona('cuisiniere_b_alpha');
  const id = psql(`insert into public.absences (etablissement_id, user_id, motif, date_debut, date_fin, statut, created_by)
    values ('etab-alpha', ${sqlTexte(absente.id)}, 'vacances', ${AUJOURDHUI_SERVEUR}, ${AUJOURDHUI_SERVEUR} + 1, 'acceptee', ${sqlTexte(persona('patron_alpha').id)})
    returning id;`).split('\n')[0];
  try {
    const nom = psql(`select prenom || ' ' || nom from public.profiles where id = ${sqlTexte(absente.id)};`);
    await seConnecter(page, 'resp_cuisine_alpha');
    await attendreCoque(page);
    await page.evaluate(() => window.setPage('planning'));
    await page.getByRole('button', { name: /^Gérer/ }).click();
    await page.getByText('Absences', { exact: true }).first().click();
    const dialogue = page.getByRole('dialog', { name: 'Absences de l\'équipe' });
    await expect(dialogue).toBeVisible();
    await expect(dialogue.getByText(nom, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  } finally {
    psql(`delete from public.absences where id = ${sqlTexte(id)};`);
  }
});

test('garde localdb : politique fermée, modules réécrits, navigation externe bloquée', async ({ page }) => {
  const reponse = await page.goto('/vite-index.html');
  const csp = reponse.headers()['content-security-policy'] || '';
  expect(csp).toContain("connect-src 'self' http://127.0.0.1:54321");
  expect(csp).not.toMatch(/supabase\.co|jouanet|samperconsulting/);
  const module = await page.request.get('/src/services/supabase.js');
  expect(module.ok()).toBe(true);
  expect(await module.text()).not.toContain(REF_PROD);
  await expect(page.locator('input[type="email"]')).toBeVisible();
  const avant = page.url();
  await page.evaluate(() => { const a = document.createElement('a'); a.href = 'http://destination-factice.invalid/'; document.body.appendChild(a); a.click(); });
  await page.evaluate(() => window.open('http://destination-factice.invalid/fenetre'));
  await page.waitForTimeout(500);
  expect(page.url()).toBe(avant);
  const refusees = await page.evaluate(() => window.__navigationsRefusees || []);
  expect(refusees.length).toBeGreaterThanOrEqual(2);
  expect(refusees.every((u) => String(u).includes('destination-factice.invalid'))).toBe(true);
});

test('compte désactivé : connexion refusée avec un message clair', async ({ page }) => {
  await seConnecter(page, 'desactive_alpha');
  await expect(page.getByText('Ce compte a été désactivé. Contactez le consultant.')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

test('compte sans profil : connexion refusée avec un message clair', async ({ page }) => {
  await seConnecter(page, 'sans_profil');
  await expect(page.getByText('Compte créé mais profil introuvable. Contactez le consultant.')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

test('démo publique : /demo.html s\'ouvre sans quitter la machine', async ({ page }) => {
  await page.goto('/demo.html');
  await expect(page.locator('#root')).not.toBeEmpty();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
});

test.describe('application historique', () => {
  // L'application historique charge React, Babel, xlsx, jsPDF, html2canvas,
  // supabase-js et ses polices depuis des CDN publics : sous la garde, ces
  // requêtes sont coupées (consignées dans le rapport), l'application ne
  // démarre donc pas entièrement. Le test vérifie la configuration servie et
  // qu'aucune requête ne vise la production. Écart inscrit au rapport P0-A.
  test.use({ hotesToleres: ['unpkg.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com'] });

  test('/index.html reçoit la configuration locale et ne vise pas la production', async ({ page }) => {
    await page.goto('/index.html');
    const config = await page.evaluate(() => window.SUPABASE_CONFIG?.url || '');
    expect(config).toMatch(/^http:\/\/127\.0\.0\.1:54321/);
  });
});
