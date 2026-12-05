// Garde réseau des parcours (lot P0-A). Chaque page ne joint que la machine :
// toute requête HTTP ou WebSocket vers un autre hôte est coupée avant de
// partir et consignée. Un test échoue s'il a tenté de joindre un hôte externe,
// et la tentative est jointe au rapport : un appel caché vers la production
// ne peut ni passer ni rester inaperçu.
import { test as base, expect } from '@playwright/test';
import { REF_PROD, estHoteLocal } from '../devenv/scripts/garde-local.mjs';

function local(url) {
  try {
    const u = new URL(url);
    if (['data:', 'blob:', 'about:', 'chrome-extension:'].includes(u.protocol)) return true;
    return estHoteLocal(u.hostname);
  } catch {
    return false;
  }
}

export const test = base.extend({
  // Hôtes dont la tentative est connue et tolérée pour un test donné : la
  // requête reste coupée et consignée, mais n'échoue pas le test. La production
  // et Supabase distant ne sont jamais tolérés.
  hotesToleres: [[], { option: true }],
  tentativesExternes: [async ({ context, hotesToleres }, use, testInfo) => {
    const tentatives = [];
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (local(url)) return route.continue();
      tentatives.push(url);
      return route.abort('blockedbyclient');
    });
    await context.routeWebSocket(/.*/, (ws) => {
      if (local(ws.url())) return ws.connectToServer();
      tentatives.push(ws.url());
      return ws.close();
    });
    await use(tentatives);
    if (tentatives.length) {
      await testInfo.attach('requetes-externes-bloquees', { body: tentatives.join('\n'), contentType: 'text/plain' });
    }
    const versProd = tentatives.filter((u) => u.includes(REF_PROD) || /\.supabase\.(co|com|in)\b/.test(u));
    expect(versProd, 'aucune requête vers Supabase distant ni vers la production').toEqual([]);
    const nonToleres = tentatives.filter((u) => !hotesToleres.includes(new URL(u).hostname));
    expect(nonToleres, 'aucune requête hors de la machine').toEqual([]);
  }, { auto: true }],
});

export { expect };
