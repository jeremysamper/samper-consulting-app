// Parcours de l'application sur la base locale (lot P0-A) : connexion réelle
// des personas, planning, pointage, absences, comptes refusés, démo publique
// et application historique. Aucune requête ne quitte la machine (garde-reseau).
import { test, expect } from './garde-reseau.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../devenv/scripts/generer-donnees.mjs';
import { psql } from '../devenv/tests/outils.mjs';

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

test('pointage : une personne qui travaille aujourd\'hui pointe son arrivée', async ({ page }) => {
  const ids = PERSONAS.filter((p) => p.etabs?.length === 1 && p.etabs[0] === 'etab-alpha' && p.actif !== false && !['patron', 'consultant'].includes(p.role)).map((p) => sqlTexte(p.id));
  const ligne = psql(`select s.id || '|' || s.user_id from public.shifts s
    where s.etablissement_id = 'etab-alpha' and s.date = (now() at time zone 'Europe/Zurich')::date
      and s.pointage_debut is null and s.user_id in (${ids.join(', ')})
    order by s.debut limit 1;`);
  test.skip(!ligne, 'aucun persona d\'Alpha ne travaille aujourd\'hui dans les données générées');
  const [shiftId, userId] = ligne.split('|');
  const cle = PERSONAS.find((p) => p.id === userId).cle;
  try {
    await seConnecter(page, cle);
    await attendreCoque(page);
    await page.getByRole('button', { name: /Pointer mon arrivée/ }).first().click();
    await expect(page.getByText(/Arrivée pointée à/).first()).toBeVisible();
    expect(psql(`select pointage_debut is not null from public.shifts where id = ${sqlTexte(shiftId)};`)).toBe('t');
  } finally {
    psql(`update public.shifts set pointage_debut = null where id = ${sqlTexte(shiftId)};`);
  }
});

test('absences : la responsable voit l\'absence acceptée de l\'équipe', async ({ page }) => {
  await seConnecter(page, 'resp_cuisine_alpha');
  await attendreCoque(page);
  await page.evaluate(() => window.setPage('planning'));
  await page.getByRole('button', { name: /^Gérer/ }).click();
  await page.getByText('Absences', { exact: true }).first().click();
  const dialogue = page.getByRole('dialog', { name: 'Absences de l\'équipe' });
  await expect(dialogue).toBeVisible();
  const absente = psql(`select p.prenom || ' ' || p.nom from public.absences a join public.profiles p on p.id = a.user_id
    where a.etablissement_id = 'etab-alpha' and a.statut = 'acceptee' order by a.date_debut limit 1;`);
  await expect(dialogue.getByText(absente, { exact: true }).filter({ visible: true }).first()).toBeVisible();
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
