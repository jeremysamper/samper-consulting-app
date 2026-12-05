// PV-11 (plan B1-QA ; QA-L-b, puis batterie en QA-L-c, décision L-B-7) :
// formats iPad et téléphone des écrans touchés par la chaîne, sur le V2
// installé, base locale.
//
//   npm run test:pwa (après node devenv/scripts/generations-pwa.mjs)
//
// Instrument : protocole DevTools (Emulation.setDeviceMetricsOverride et
// Emulation.setTouchEmulationEnabled), page rechargée après chaque format pour
// que les largeurs lues au rendu et (pointer: coarse) suivent (mémoire du
// projet : audit géométrique, mesure tactile). Formats : 1024 x 1366 et
// 1366 x 1024 (iPad), 768 x 1024 et 1024 x 768 (fenêtre à risque de 768 à
// 1023), 375 x 812 (téléphone).
// Écrans : Planning (et son onglet Absences s'il existe), Inventaire, import
// des achats (« Facture reçue »), Paramètres et sa fenêtre « Supprimer
// l'établissement ». Sonde : éléments interactifs qui se chevauchent (dans la
// fenêtre ouverte s'il y en a une), éléments hors de l'écran, défilement
// horizontal, cibles sous 44 px au doigt. Ne remplace pas l'appareil réel (PV-31).
// Issues imposées depuis QA-L-c : chaque écran atteint dans chaque format, le
// format tenu à chaque mesure, aucun chevauchement, rien hors de l'écran, aucun
// défilement horizontal. Les cibles sous 44 px restent une annotation (QALB-10,
// réservé à Jérémy).
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { PERSONAS, MOT_DE_PASSE_LOCAL } from '../../devenv/scripts/generer-donnees.mjs';
import {
  PAGE_APP, nouveauProfil, ouvrirNavigateur, verifierTentatives, servir, entreeDeLaPage, etatSw,
} from './navigateur-pwa.mjs';

test.describe.configure({ mode: 'serial' });

const FORMATS = [
  { nom: 'ipad-portrait', largeur: 1024, hauteur: 1366 },
  { nom: 'ipad-paysage', largeur: 1366, hauteur: 1024 },
  { nom: 'risque-portrait', largeur: 768, hauteur: 1024 },
  { nom: 'risque-paysage', largeur: 1024, hauteur: 768 },
  { nom: 'telephone', largeur: 375, hauteur: 812 },
];
const tentatives = [];
const constat = {};
let serveur = null;

async function ouvrir(cle) {
  const { V2 } = lireGenerations();
  const contexte = await ouvrirNavigateur(nouveauProfil(`pwa-formats-${cle}`), tentatives);
  const page = await contexte.newPage();
  page.on('dialog', (d) => d.dismiss());
  await page.goto(PAGE_APP);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  expect(await etatSw(page)).toMatchObject({ controle: true, actif: 'activated' });
  expect(await entreeDeLaPage(page), 'bundle V2').toBe(V2.entree);
  const p = PERSONAS.find((x) => x.cle === cle);
  await page.locator('input[type="email"]').fill(p.email);
  await page.locator('input[type="password"]').fill(MOT_DE_PASSE_LOCAL);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client);
  const cdp = await contexte.newCDPSession(page);
  return { contexte, page, cdp };
}

async function format(page, cdp, f) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: f.largeur, height: f.hauteur, deviceScaleFactor: 2, mobile: f.largeur < 768 });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.reload();
  await page.waitForFunction(() => typeof window.setPage === 'function' && !!window.SB?.client, null, { timeout: 30_000 });
}

/** DOM stable (aucune mutation pendant 600 ms, 8 s au plus), animations finies. */
async function stabiliser(page) {
  await page.evaluate(() => new Promise((ok) => {
    let minuterie = setTimeout(fin, 600);
    const garde = setTimeout(fin, 8_000);
    const obs = new MutationObserver(() => { clearTimeout(minuterie); minuterie = setTimeout(fin, 600); });
    obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    function fin() { obs.disconnect(); clearTimeout(minuterie); clearTimeout(garde); ok(); }
  }));
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* animation infinie */ } }));
}

const sonde = (page) => page.evaluate(() => {
  const W = innerWidth;
  const H = innerHeight;
  const dialogues = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.getBoundingClientRect().width > 0);
  const portee = dialogues.length ? dialogues[dialogues.length - 1] : document.body;
  const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="menuitem"], [role="switch"]';
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    let x1 = r.left; let y1 = r.top; let x2 = r.right; let y2 = r.bottom;
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(`${cs.overflowX} ${cs.overflowY}`)) {
        const q = p.getBoundingClientRect();
        x1 = Math.max(x1, q.left); y1 = Math.max(y1, q.top); x2 = Math.min(x2, q.right); y2 = Math.min(y2, q.bottom);
      }
    }
    x1 = Math.max(x1, 0); y1 = Math.max(y1, 0); x2 = Math.min(x2, W); y2 = Math.min(y2, H);
    return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
  };
  const nom = (e) => (e.getAttribute('aria-label') || e.innerText || e.value || e.getAttribute('placeholder') || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 40);
  const els = [...portee.querySelectorAll(sel)].filter((e) => {
    const cs = getComputedStyle(e);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 && !e.closest('[aria-hidden="true"], [inert]');
  }).map((e) => ({ e, v: visible(e) })).filter((o) => o.v.w > 1 && o.v.h > 1);
  const chevauchements = [];
  for (let i = 0; i < els.length; i += 1) {
    for (let j = i + 1; j < els.length; j += 1) {
      const a = els[i]; const b = els[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const w = Math.min(a.v.x2, b.v.x2) - Math.max(a.v.x1, b.v.x1);
      const h = Math.min(a.v.y2, b.v.y2) - Math.max(a.v.y1, b.v.y1);
      if (w > 2 && h > 2) {
        const cx = Math.max(a.v.x1, b.v.x1) + w / 2; const cy = Math.max(a.v.y1, b.v.y1) + h / 2;
        const dessus = document.elementFromPoint(cx, cy);
        chevauchements.push({ a: nom(a.e), b: nom(b.e), w: Math.round(w), h: Math.round(h), dessus: dessus ? nom(dessus.closest(sel) || dessus) : null });
      }
    }
  }
  const coarse = matchMedia('(pointer: coarse)').matches;
  const petites = coarse ? els.filter((o) => {
    const r = o.e.getBoundingClientRect();
    return o.e.tagName !== 'A' && !['checkbox', 'radio'].includes(o.e.type) && (r.height < 44 || r.width < 24);
  }).map((o) => `${nom(o.e)} (${Math.round(o.e.getBoundingClientRect().width)} x ${Math.round(o.e.getBoundingClientRect().height)})`) : [];
  return {
    largeur: W, hauteur: H, coarse, dans_fenetre: dialogues.length > 0,
    defilement_horizontal: document.scrollingElement.scrollWidth > W + 1,
    hors_ecran: els.filter((o) => o.e.getBoundingClientRect().right > W + 1).map((o) => nom(o.e)).slice(0, 15),
    chevauchements: chevauchements.slice(0, 25), nb_chevauchements: chevauchements.length,
    nb_petites_cibles: petites.length, petites_cibles: petites.slice(0, 12),
  };
});

// Capture par le protocole DevTools : page.screenshot de Playwright remet sa propre
// fenêtre (1280 x 720) et efface l'émulation du format (constat du premier lancement :
// seul le premier écran de chaque format était mesuré au bon format).
async function releve(page, cdp, cle, f, ecran) {
  await stabiliser(page);
  const mesure = await sonde(page);
  mesure.format_tenu = mesure.largeur === f.largeur && mesure.hauteur === f.hauteur;
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const chemin = test.info().outputPath(`pv11-${f.nom}-${cle}-${ecran}.png`);
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  fs.writeFileSync(chemin, Buffer.from(data, 'base64'));
  constat[f.nom] ??= {};
  constat[f.nom][`${cle}:${ecran}`] = mesure;
  return mesure;
}

/** Écarts aux issues imposées, pour une personne et ses écrans attendus. */
function ecarts(prefixe, ecrans) {
  const liste = [];
  for (const f of FORMATS) {
    const vus = Object.entries(constat[f.nom] || {}).filter(([k]) => k.startsWith(`${prefixe}:`));
    for (const e of ecrans) if (!vus.some(([k]) => k === `${prefixe}:${e}`)) liste.push(`${f.nom} ${prefixe}:${e} non atteint`);
    for (const [k, m] of vus) {
      if (!m.format_tenu) liste.push(`${f.nom} ${k} : format non tenu (${m.largeur} x ${m.hauteur})`);
      if (m.nb_chevauchements) liste.push(`${f.nom} ${k} : ${m.nb_chevauchements} chevauchement(s) ${JSON.stringify(m.chevauchements.slice(0, 3))}`);
      if (m.hors_ecran.length) liste.push(`${f.nom} ${k} : hors de l'écran ${m.hors_ecran.join(', ')}`);
      if (m.defilement_horizontal) liste.push(`${f.nom} ${k} : défilement horizontal`);
    }
  }
  return liste;
}

async function aller(page, id) {
  await page.evaluate((p) => window.setPage(p), id);
  await page.waitForTimeout(800);
}

test.beforeAll(async () => {
  const { V2 } = lireGenerations();
  serveur = await servir(V2.racine);
});

test.afterAll(async () => {
  if (serveur) await serveur.arreter();
  verifierTentatives(tentatives);
  const sortie = test.info().outputPath('constat-pv11.json');
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, `${JSON.stringify(constat, null, 2)}\n`);
});

test('PV-11 : Planning, Absences, Inventaire et import des achats du patron d\'Alpha, cinq formats tactiles', async () => {
  test.setTimeout(600_000);
  const { contexte, page, cdp } = await ouvrir('patron_alpha');
  try {
    for (const f of FORMATS) {
      await format(page, cdp, f);
      await aller(page, 'planning');
      await releve(page, cdp, 'patron', f, 'planning');
      // Absences : un choix de « Gérer » (barre de la grille ou tuile de l'accueil du Planning).
      const gererPlanning = page.getByRole('button', { name: /^Gérer/ });
      if (await gererPlanning.count()) {
        await gererPlanning.first().click().catch(() => {});
        const absences = page.getByRole('dialog').last().getByRole('button', { name: /^Absences/ });
        if (await absences.count()) {
          await absences.first().click().catch(() => {});
          await releve(page, cdp, 'patron', f, 'absences');
        } else {
          constat.absences_introuvables = [...(constat.absences_introuvables || []), f.nom];
        }
        await page.keyboard.press('Escape').catch(() => {});
      }
      await aller(page, 'inventaire');
      await releve(page, cdp, 'patron', f, 'inventaire');
      await aller(page, 'achats');
      const recue = page.getByRole('button', { name: /Facture reçue/ });
      if (await recue.count()) {
        await recue.first().click().catch(() => {});
        await releve(page, cdp, 'patron', f, 'import');
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
  } finally {
    await contexte.close().catch(() => {});
  }
  expect(ecarts('patron', ['planning', 'absences', 'inventaire', 'import']), 'cinq formats tenus, sans chevauchement, rien hors écran, sans défilement horizontal').toEqual([]);
  test.info().annotations.push({ type: 'PV-11 patron', description: JSON.stringify(Object.fromEntries(FORMATS.map((f) => [f.nom, Object.fromEntries(Object.entries(constat[f.nom] || {}).filter(([k]) => k.startsWith('patron')).map(([k, m]) => [k, { chev: m.nb_chevauchements, hors: m.hors_ecran.length, defil: m.defilement_horizontal, petites: m.nb_petites_cibles }]))]))) });
});

test('PV-11 : Paramètres et fenêtre « Supprimer l\'établissement » du consultant, cinq formats tactiles', async () => {
  test.setTimeout(400_000);
  const { contexte, page, cdp } = await ouvrir('consultant');
  try {
    for (const f of FORMATS) {
      await format(page, cdp, f);
      await aller(page, 'parametres');
      await releve(page, cdp, 'consultant', f, 'parametres');
      const gerer = page.getByRole('button', { name: 'Gérer', exact: true });
      if (await gerer.count()) {
        await gerer.first().click().catch(() => {});
        const actions = page.getByRole('dialog').last();
        await actions.getByText('Supprimer l\'établissement', { exact: true }).first().click().catch(() => {});
        await releve(page, cdp, 'consultant', f, 'suppression');
        await page.getByRole('dialog').getByRole('button', { name: 'Compris' }).first().click().catch(() => {});
      }
    }
  } finally {
    await contexte.close().catch(() => {});
  }
  expect(ecarts('consultant', ['parametres', 'suppression']), 'cinq formats tenus, sans chevauchement, rien hors écran, sans défilement horizontal').toEqual([]);
  test.info().annotations.push({ type: 'PV-11 consultant', description: JSON.stringify(Object.fromEntries(FORMATS.map((f) => [f.nom, Object.fromEntries(Object.entries(constat[f.nom] || {}).filter(([k]) => k.startsWith('consultant')).map(([k, m]) => [k, { chev: m.nb_chevauchements, hors: m.hors_ecran.length, defil: m.defilement_horizontal, petites: m.nb_petites_cibles }]))]))) });
});
