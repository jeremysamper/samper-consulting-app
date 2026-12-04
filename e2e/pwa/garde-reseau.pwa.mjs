// Garde réseau des parcours PWA (lot P0-B-E3, section 8) : ni la page ni le
// vrai service worker ne joignent un hôte hors de la machine. Trois couches :
// politique de contenu de l'aperçu (sw.js compris), résolution des noms coupée,
// garde des parcours sur le contexte. Hôtes d'essai en .invalid : ils ne
// peuvent exister nulle part.
import { test, expect } from '@playwright/test';
import { lireGenerations } from '../../devenv/scripts/generations-pwa.mjs';
import { REF_PROD } from '../../devenv/scripts/garde-local.mjs';
import { PAGE_APP, nouveauProfil, ouvrirNavigateur, servir } from './navigateur-pwa.mjs';

test('le service worker et la page ne joignent aucun hôte distant, production comprise', async () => {
  const { V1 } = lireGenerations();
  const tentatives = [];
  const serveur = await servir(V1.racine);
  const contexte = await ouvrirNavigateur(nouveauProfil('garde'), tentatives);
  try {
    const page = await contexte.newPage();
    await page.goto(PAGE_APP);
    await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
    const sw = contexte.serviceWorkers()[0] || await contexte.waitForEvent('serviceworker');
    const cibles = ['https://interdit-sw.invalid/', `https://${REF_PROD}.supabase.co/rest/v1/profiles`];
    for (const cible of cibles) {
      const r = await sw.evaluate((u) => fetch(u).then(() => 'joint', (e) => `refus : ${e.name}`), cible);
      expect(r, `service worker vers ${cible}`).toMatch(/^refus/);
      const p = await page.evaluate((u) => fetch(u).then(() => 'joint', (e) => `refus : ${e.name}`), cible);
      expect(p, `page vers ${cible}`).toMatch(/^refus/);
    }
    // Navigation de la page (hors politique connect-src) : coupée par la garde du contexte.
    await expect(page.goto('http://interdit-navigation.invalid/')).rejects.toThrow();
    expect(tentatives.some((u) => u.startsWith('http://interdit-navigation.invalid/')), 'navigation consignée').toBe(true);
    expect(tentatives.filter((u) => !/\.invalid\//.test(u)), 'seuls les hôtes d\'essai ont été tentés, jamais la production').toEqual([]);
  } finally {
    await contexte.close();
    await serveur.arreter();
  }
});
