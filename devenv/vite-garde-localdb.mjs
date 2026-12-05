// Garde du mode Vite « localdb » (npm run dev:localdb), lots P0-A et P0-A.1.
//
// Inerte dans tous les autres modes : npm run dev, le build et la preview
// gardent exactement leur comportement. En mode localdb :
// - le serveur refuse de démarrer si VITE_SUPABASE_URL n'est pas locale, si la
//   clé manque, ou si une variable VITE_ désigne le projet de production ;
// - il refuse tout build (aucun bundle pointé vers la base locale ne se déploie) ;
// - il écoute sur un port à part (5175) : aucun ancien service worker de l'app
//   enregistré sur 5173 ne peut servir un bundle qui parle à la production ;
// - il sert à l'ancienne app (/index.html) une configuration locale à la place
//   de components/config.js, sans modifier ce fichier ;
// - P0-A.1 : il réécrit, dans le code de src/ qu'il sert, les adresses de
//   production écrites en dur (replis de VITE_SUPABASE_URL, retour OAuth de
//   Lightspeed, origine publique jouanet.com) vers la pile et le serveur locaux.
//   Les fichiers sur le disque ne changent pas ;
// - P0-A.1 : sa politique de contenu limite aussi images, médias, cadres et
//   formulaires à la machine, et un petit script coupe les navigations de la
//   page vers un hôte qui n'est pas local (lien, location, window.open).
import { loadEnv } from 'vite';
import path from 'node:path';
import { verifierAdresse, REF_PROD, estHoteLocal } from './scripts/garde-local.mjs';

export const PORT_LOCALDB = 5175;
const ORIGINE_LOCALE = `http://127.0.0.1:${PORT_LOCALDB}`;

/**
 * Remplacements appliqués au code servi en mode localdb (adresse de production -> locale).
 * `origine` : origine locale de l'app (5175 en localdb ; 4177 pour l'aperçu PWA local, lot P0-B-E3).
 */
export function remplacementsLocaux(urlApi, origine = ORIGINE_LOCALE) {
  const api = new URL(urlApi);
  return [
    [`https://${REF_PROD}.supabase.co`, api.origin],
    [`wss://${REF_PROD}.supabase.co`, `ws://${api.host}`],
    ['https://www.jouanet.com', origine],
    ['https://jouanet.com', origine],
    ['https://www.samperconsulting-app.com', origine],
    ['https://samperconsulting-app.com', origine],
  ];
}

/** Code réécrit et nombre de remplacements faits. */
export function neutraliserAdresses(code, remplacements) {
  let n = 0;
  let sortie = code;
  for (const [de, vers] of remplacements) {
    const morceaux = sortie.split(de);
    n += morceaux.length - 1;
    sortie = morceaux.join(vers);
  }
  return { code: sortie, n };
}

/** Politique de contenu du mode localdb : rien ne sort de la machine. */
export function politiqueLocale(urlApi) {
  const api = new URL(urlApi);
  return [
    `connect-src 'self' ${api.origin} ws://${api.host}`,
    `img-src 'self' data: blob: ${api.origin}`,
    `media-src 'self' data: blob: ${api.origin}`,
    "frame-src 'self' blob:",
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}

// Script posé en tête des pages en mode localdb : refuse toute navigation de la
// page vers un hôte non local (Navigation API, clic sur un lien, window.open).
// Les hôtes permis sont ceux de la liste blanche de garde-local.mjs.
export function scriptNavigation(etiquette = 'garde localdb') {
  const hotes = ['127.0.0.1', 'localhost', '::1', '[::1]'];
  return `(() => {
  const permis = ${JSON.stringify(hotes)};
  const local = (adresse) => {
    try {
      const u = new URL(adresse, location.href);
      if (['blob:', 'data:', 'about:', 'javascript:'].includes(u.protocol)) return true;
      if (!['http:', 'https:'].includes(u.protocol)) return false;
      return permis.includes(u.hostname) || u.hostname.endsWith('.localhost');
    } catch { return false; }
  };
  const refuser = (adresse) => { console.warn('[${etiquette}] navigation vers un hôte non local refusée : ' + adresse); window.__navigationsRefusees = (window.__navigationsRefusees || []).concat(String(adresse)); };
  if (window.navigation) {
    navigation.addEventListener('navigate', (e) => { if (!local(e.destination.url) && e.cancelable) { e.preventDefault(); refuser(e.destination.url); } });
  }
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a && !local(a.href)) { e.preventDefault(); e.stopImmediatePropagation(); refuser(a.href); }
  }, true);
  const ouvrir = window.open;
  window.open = function (adresse, ...reste) { if (adresse && !local(adresse)) { refuser(adresse); return null; } return ouvrir.call(window, adresse, ...reste); };
})();`;
}

export function gardeLocaldb() {
  let actif = false;
  let env = {};
  let racineSrc = null;
  let remplacements = [];
  return {
    name: 'samper-garde-localdb',
    enforce: 'pre',
    config(_config, { mode, command }) {
      if (mode !== 'localdb') return undefined;
      actif = true;
      if (command === 'build') {
        throw new Error('Garde locale : le mode localdb ne se construit pas.');
      }
      env = loadEnv(mode, process.cwd(), 'VITE_');
      verifierAdresse(env.VITE_SUPABASE_URL, 'VITE_SUPABASE_URL (.env.localdb)');
      if (!env.VITE_SUPABASE_ANON_KEY) {
        throw new Error('Garde locale : VITE_SUPABASE_ANON_KEY absente de .env.localdb. Lancer « npm run db:local ».');
      }
      for (const [nom, valeur] of Object.entries(env)) {
        if (String(valeur).includes(REF_PROD)) throw new Error(`Garde locale : ${nom} désigne le projet de production.`);
      }
      remplacements = remplacementsLocaux(env.VITE_SUPABASE_URL);
      racineSrc = path.resolve(process.cwd(), 'src') + path.sep;
      return { server: { host: '127.0.0.1', port: PORT_LOCALDB, strictPort: true } };
    },
    transform(code, id) {
      if (!actif) return null;
      const fichier = path.resolve(id.split('?')[0]);
      if (!fichier.startsWith(racineSrc) || !/\.(m?js|jsx|ts|tsx)$/.test(fichier)) return null;
      const r = neutraliserAdresses(code, remplacements);
      if (r.code.includes(REF_PROD)) this.warn(`garde localdb : l'identifiant du projet de production reste dans ${path.relative(process.cwd(), fichier)}.`);
      return r.n ? { code: r.code, map: null } : null;
    },
    transformIndexHtml() {
      if (!actif) return undefined;
      return [{ tag: 'script', children: scriptNavigation(), injectTo: 'head-prepend' }];
    },
    configureServer(server) {
      if (!actif) return;
      if (!estHoteLocal(new URL(env.VITE_SUPABASE_URL).hostname)) throw new Error('Garde locale : API non locale.');
      const politique = politiqueLocale(env.VITE_SUPABASE_URL);
      server.middlewares.use((req, res, next) => {
        res.setHeader('Content-Security-Policy', politique);
        if (req.url && req.url.split('?')[0] === '/components/config.js') {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(`// Servi par la garde du mode localdb à la place de components/config.js.\nwindow.SUPABASE_CONFIG = ${JSON.stringify({ url: env.VITE_SUPABASE_URL, anonKey: env.VITE_SUPABASE_ANON_KEY })};\n`);
          return;
        }
        next();
      });
    },
  };
}
