// QA-L-c, PV-18 (plan B1-QA, section 2.1 ; P0-B-20 section 18, E3 section 6) :
// le front après un retrait de maison, un retrait de permission, une
// désactivation (ancien jeton compris) et une réactivation, sur le V2 installé
// (le dossier courant), base locale de la chaîne.
//
//   npx playwright test -c e2e/pwa/playwright.pv.config.mjs pv-desactivation-front
//
// Un compte d'essai (connexion locale créée par le rôle de service, profil
// patron d'Alpha et de Bêta, comme patron_multi, pour ne pas toucher aux
// personas) est connecté sur un appareil. Le rôle de service change ensuite
// ses droits pendant la session :
//   1. retrait de Bêta pendant que l'écran est sur Bêta : écran, lectures de
//      Bêta par la session, caches de données, avant et après rechargement ;
//   2. retrait de la permission « planning » (permissions_utilisateurs) :
//      page, lecture des horaires par la session ;
//   3. désactivation : écran sans rechargement, puis « Accès suspendu » au
//      rechargement ; caches relus ; l'ancien jeton d'accès (encore valide)
//      lit, écrit et se renouvelle-t-il ?
//   4. réactivation : retour à l'application au rechargement.
// La file de pointage d'un compte désactivé est déjà imposée par
// file-pointage.pwa.mjs (batterie). Relevés seulement, sauf l'écran
// « Accès suspendu » et le retour à l'application, imposés. Les jetons ne
// sont jamais écrits : seuls leurs effets le sont.
// Tout ce qui est posé est retiré à la fin, contrôle à zéro.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import { clientService, configLocale, psql, sqlTexte } from '../../devenv/tests/outils.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const A = 'etab-alpha';
const B = 'etab-beta';
const L = sqlTexte;
const MARQUE = `pv18-${Date.now().toString(36)}`;
const EMAIL = `${MARQUE}@essai.test`;
const tentatives = [];
const constat = {};
let serveur = null;
let compte = null;
let contexte = null;
let page = null;

const MAISON_ACTIVE = () => { const v = localStorage.getItem('sc_current_etab'); try { return JSON.parse(v); } catch { return v; } };
const nomMaison = (id) => psql(`select nom from public.etablissements where id = ${L(id)};`);

async function aller(id) {
  await page.evaluate((p) => window.setPage(p), id);
  await page.waitForTimeout(2_000);
  return page.evaluate(() => { const v = localStorage.getItem('sc_page'); try { return JSON.parse(v); } catch { return v; } });
}
async function recharger() {
  await page.reload();
  await page.waitForTimeout(3_000);
}
/** Ce que la session lit elle-même, par le client de l'application. */
const lecture = (table, etab) => page.evaluate(async ([t, e]) => {
  const { data, error } = await window.SB.client.from(t).select('id').eq('etablissement_id', e).limit(50);
  return error ? `erreur ${error.code || ''} ${error.message}`.trim() : `${data.length} ligne(s)`;
}, [table, etab]);
/** Entrées des caches de données du service worker, et celles qui portent une maison. */
const caches = () => page.evaluate(async () => {
  const r = {};
  for (const nom of await window.caches.keys()) {
    if (nom.startsWith('workbox-precache')) continue;
    const c = await window.caches.open(nom);
    const cles = (await c.keys()).map((q) => q.url);
    r[nom] = { entrees: cles.length, beta: cles.filter((u) => u.includes('etab-beta')).length, alpha: cles.filter((u) => u.includes('etab-alpha')).length };
  }
  return r;
});
const ecran = () => page.evaluate(() => ({
  suspendu: document.body.innerText.includes('Accès suspendu'),
  connexion: !!document.querySelector('input[type="password"]'),
  maison: (() => { const v = localStorage.getItem('sc_current_etab'); try { return JSON.parse(v); } catch { return v; } })(),
  texte: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300),
}));

test.beforeAll(async () => {
  const { data, error } = await clientService().auth.admin.createUser({ email: EMAIL, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai : ${error.message}`);
  compte = data.user.id;
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values (${L(compte)}, ${L(EMAIL)}, 'Essai', 'PV-18', 'patron', array[${L(A)}, ${L(B)}]::text[], true);`);
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
  contexte = await ouvrirNavigateur(nouveauProfil(`pv-qalc-desactivation-${MARQUE}`), tentatives);
  page = await contexte.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
});

test.afterAll(async () => {
  if (contexte) await contexte.close().catch(() => {});
  if (serveur) await serveur.arreter();
  if (compte) {
    psql(`delete from public.permissions_utilisateurs where user_id = ${L(compte)};
delete from public.absences where id like ${L(`${MARQUE}%`)};
delete from public.journal_activite where ligne_id = ${L(compte)} or ligne_id like ${L(`${MARQUE}%`)};
delete from public.profiles where id = ${L(compte)};`);
    await clientService().auth.admin.deleteUser(compte);
    expect(psql(`select (select count(*) from public.profiles where id = ${L(compte)}) + (select count(*) from auth.users where id = ${L(compte)}::uuid)
      + (select count(*) from public.permissions_utilisateurs where user_id = ${L(compte)}) + (select count(*) from public.absences where id like ${L(`${MARQUE}%`)});`), 'tout est retiré').toBe('0');
  }
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-pv18.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-18, retrait de maison : Bêta retirée pendant que l\'écran est sur Bêta ; écran, lectures et caches avant et après rechargement', async () => {
  const c = {};
  if (await page.evaluate(MAISON_ACTIVE) !== B) {
    await page.locator('button.sc-title-switch:visible').first().click();
    await page.getByRole('menuitemradio', { name: nomMaison(B) }).click();
    await expect.poll(() => page.evaluate(MAISON_ACTIVE), { timeout: 10_000 }).toBe(B);
  }
  c.page = await aller('planning');
  c.lecture_beta_avant = await lecture('shifts', B);
  c.caches_avant = await caches();
  psql(`update public.profiles set etablissement_ids = array[${L(A)}]::text[] where id = ${L(compte)};`);
  await page.waitForTimeout(3_000);
  c.sans_rechargement = { ...(await ecran()), lecture_beta: await lecture('shifts', B) };
  await recharger();
  c.apres_rechargement = { ...(await ecran()), lecture_beta: await lecture('shifts', B), lecture_alpha: await lecture('shifts', A), caches: await caches() };
  await page.screenshot({ path: test.info().outputPath('pv18-retrait-maison.png') });
  psql(`update public.profiles set etablissement_ids = array[${L(A)}, ${L(B)}]::text[] where id = ${L(compte)};`);
  constat.retrait_maison = c;
  test.info().annotations.push({ type: 'PV-18 retrait de maison', description: JSON.stringify({ sans: c.sans_rechargement, apres: { maison: c.apres_rechargement.maison, beta: c.apres_rechargement.lecture_beta, alpha: c.apres_rechargement.lecture_alpha } }) });
});

test('PV-18, retrait de permission : « planning » retiré à la personne (permissions_utilisateurs) ; page et lecture des horaires relevées, puis droit rendu', async () => {
  const c = {};
  await recharger();
  psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(compte)}, '{"planning": false}'::jsonb)
  on conflict (user_id) do update set perms = excluded.perms;`);
  await page.waitForTimeout(2_000);
  c.sans_rechargement = { page: await aller('planning'), refus: await page.getByText('Vous n\'avez pas accès à ce module').filter({ visible: true }).count() };
  await recharger();
  c.apres_rechargement = {
    page: await aller('planning'),
    refus: await page.getByText('Vous n\'avez pas accès à ce module').filter({ visible: true }).count(),
    lecture_horaires: await lecture('shifts', await page.evaluate(MAISON_ACTIVE)),
  };
  await page.screenshot({ path: test.info().outputPath('pv18-retrait-permission.png') });
  psql(`delete from public.permissions_utilisateurs where user_id = ${L(compte)};`);
  await recharger();
  c.droit_rendu = { page: await aller('planning'), refus: await page.getByText('Vous n\'avez pas accès à ce module').filter({ visible: true }).count() };
  constat.retrait_permission = c;
  test.info().annotations.push({ type: 'PV-18 retrait de permission', description: JSON.stringify(c) });
});

test('PV-18, désactivation : écran sans rechargement, « Accès suspendu » au rechargement, caches relus ; ce que l\'ancien jeton d\'accès lit, écrit et renouvelle', async () => {
  const c = {};
  const { url, cle } = configLocale();
  const session = await page.evaluate(async () => {
    const { data } = await window.SB.client.auth.getSession();
    return { acces: data.session?.access_token || null, renouvellement: data.session?.refresh_token || null, expire: data.session?.expires_at || null };
  });
  expect(session.acces, 'session ouverte').toBeTruthy();
  c.jeton_expire_dans_s = session.expire ? session.expire - Math.floor(Date.now() / 1000) : null;
  c.caches_avant = await caches();
  psql(`update public.profiles set actif = false where id = ${L(compte)};`);
  await page.waitForTimeout(5_000);
  c.sans_rechargement = await ecran();
  await recharger();
  c.apres_rechargement = await ecran();
  c.caches_apres = await caches();
  await page.screenshot({ path: test.info().outputPath('pv18-acces-suspendu.png') });
  await expect(page.getByText('Accès suspendu')).toBeVisible();
  const entetes = { apikey: cle, Authorization: `Bearer ${session.acces}`, 'Content-Type': 'application/json' };
  const lire = await fetch(`${url}/rest/v1/shifts?select=id&etablissement_id=eq.${A}&limit=50`, { headers: entetes });
  const lu = await lire.json().catch(() => null);
  c.ancien_jeton_lecture = { statut: lire.status, lignes: Array.isArray(lu) ? lu.length : null, code: lu?.code || null };
  const ecrire = await fetch(`${url}/rest/v1/absences`, {
    method: 'POST', headers: { ...entetes, Prefer: 'return=minimal' },
    body: JSON.stringify({ id: `${MARQUE}-abs`, etablissement_id: A, user_id: compte, motif: 'conge', date_debut: '2027-08-02', date_fin: '2027-08-02', statut: 'demande' }),
  });
  const ecrit = await ecrire.json().catch(() => null);
  c.ancien_jeton_ecriture = { statut: ecrire.status, code: ecrit?.code || null, message: ecrit?.message || null, ligne_posee: Number(psql(`select count(*) from public.absences where id = ${L(`${MARQUE}-abs`)};`)) };
  const renouveler = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: cle, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: session.renouvellement }) });
  c.renouvellement_du_jeton = { statut: renouveler.status };
  constat.desactivation = c;
  test.info().annotations.push({ type: 'PV-18 désactivation', description: JSON.stringify({ sans: c.sans_rechargement.suspendu, apres: c.apres_rechargement.suspendu, lecture: c.ancien_jeton_lecture, ecriture: c.ancien_jeton_ecriture, renouvellement: c.renouvellement_du_jeton }) });
});

test('PV-18, réactivation : le compte réactivé retrouve l\'application au rechargement', async () => {
  psql(`update public.profiles set actif = true where id = ${L(compte)};`);
  await recharger();
  const c = await ecran();
  if (c.connexion) {
    // La session a pu être fermée par « Accès suspendu » : reconnexion par l'écran.
    await page.locator('input[type="email"]').fill(EMAIL);
    await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  }
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
  constat.reactivation = { apres_rechargement: c, reconnexion_demandee: c.connexion, page: await aller('planning'), lecture_alpha: await lecture('shifts', A) };
  await page.screenshot({ path: test.info().outputPath('pv18-reactivation.png') });
  test.info().annotations.push({ type: 'PV-18 réactivation', description: JSON.stringify(constat.reactivation) });
  await expect(page.getByText('Accès suspendu')).toHaveCount(0);
  expect(constat.reactivation.page).toBe('planning');
});
