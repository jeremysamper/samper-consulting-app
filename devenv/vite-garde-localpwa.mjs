// Garde du mode Vite « localpwa » (lot P0-B-E3) : construire et prévisualiser
// la vraie application, avec son vrai service worker, sur la base locale.
//
//   npm run build:localpwa     construit dist-localpwa
//   npm run preview:localpwa   construit puis sert http://127.0.0.1:4177
//
// Inerte hors du mode localpwa : le build de production (vite build sans mode),
// la démo et le mode localdb gardent exactement leur comportement.
// En mode localpwa :
// - les variables viennent de .env.localdb (adresse et clé publique de la pile
//   locale) et sont posées par define ; toute variable VITE_ qui désigne la
//   production, un projet distant ou une clé secrète arrête le build ;
// - la sortie est dist-localpwa, jamais dist-vite ni dist-demo, et jamais sur
//   Vercel ; aucun serveur de développement dans ce mode ;
// - les adresses de production écrites en dur sont réécrites vers la pile
//   locale : dans src au build, puis dans tout le dossier produit (public/
//   compris) avant que le service worker ne calcule ses révisions ;
// - chaque cache d'exécution du service worker dont le motif vise
//   https://*.supabase.co reçoit son équivalent local, même nom et même durée,
//   par le crochet integration.configureOptions de vite-plugin-pwa ;
//   registerType, le précache et ses globPatterns ne changent pas ;
// - le marqueur .samper-cible.json porte la cible, le commit, la date et
//   l'empreinte sha256 de chaque fichier (manifeste du build) ;
// - l'aperçu ne sert, sur 127.0.0.1:4177 seulement, qu'un dossier dont le
//   marqueur et toutes les empreintes concordent et qui ne contient aucune
//   adresse de production ; sa politique de contenu part avec chaque réponse,
//   sw.js compris : ni la page ni le service worker ne joignent un autre hôte
//   que la page servie et la pile locale.
import { loadEnv } from 'vite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { verifierAdresse, REF_PROD } from './scripts/garde-local.mjs';
import { remplacementsLocaux, neutraliserAdresses, scriptNavigation } from './vite-garde-localdb.mjs';
import {
  RefusCible, MARQUEUR, MODE_LOCALPWA, DOSSIER_PRODUCTION, DOSSIER_DEMO,
  fautesVariables, fichiersAvecProduction, neutraliserDossier,
} from './vite-garde-cible.mjs';

export { MODE_LOCALPWA };
export const DOSSIER_LOCALPWA = 'dist-localpwa';
export const PORT_APERCU_LOCALPWA = 4177;
export const ORIGINE_LOCALPWA = `http://127.0.0.1:${PORT_APERCU_LOCALPWA}`;
export const ETIQUETTE_NAVIGATION = 'garde localpwa';

// Début du motif des caches d'exécution qui visent un projet Supabase distant
// (vite.config.js), tel que RegExp.source l'écrit.
export const PREFIXE_DISTANT = '^https:\\/\\/[^/]+\\.supabase\\.co';

const echapper = (texte) => texte.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const sha256 = (contenu) => crypto.createHash('sha256').update(contenu).digest('hex');

/**
 * Variables du mode localpwa : adresse et clé de .env.localdb, vérifiées.
 * Lève si l'adresse n'est pas locale, si la clé manque, ou si une variable
 * VITE_ (fichiers .env du mode localpwa ou terminal) désigne la production, un
 * projet distant ou une clé secrète. Les valeurs ne sont jamais recopiées dans
 * les messages.
 */
export function variablesLocalpwa(racine) {
  const locales = loadEnv('localdb', racine, 'VITE_');
  verifierAdresse(locales.VITE_SUPABASE_URL, 'VITE_SUPABASE_URL (.env.localdb)');
  if (!locales.VITE_SUPABASE_ANON_KEY) {
    throw new RefusCible('VITE_SUPABASE_ANON_KEY absente de .env.localdb. Lancer « npm run db:local ».');
  }
  const fautes = [...new Set([
    ...fautesVariables(locales),
    ...fautesVariables(loadEnv(MODE_LOCALPWA, racine, 'VITE_')),
  ])];
  if (fautes.length) {
    throw new RefusCible(`configuration incohérente pour l'aperçu PWA local :\n  - ${fautes.join('\n  - ')}\nRetirer ces variables du terminal ou du fichier .env.`);
  }
  return { VITE_SUPABASE_URL: locales.VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY: locales.VITE_SUPABASE_ANON_KEY };
}

/** Équivalents locaux des caches d'exécution qui visent https://*.supabase.co. */
export function equivalentsLocaux(entrees, urlApi) {
  verifierAdresse(urlApi, 'VITE_SUPABASE_URL (.env.localdb)');
  const prefixe = `^${echapper(new URL(urlApi).origin)}`;
  return (entrees || [])
    .filter((e) => e?.urlPattern instanceof RegExp && e.urlPattern.source.startsWith(PREFIXE_DISTANT))
    .map((e) => ({ ...e, urlPattern: new RegExp(prefixe + e.urlPattern.source.slice(PREFIXE_DISTANT.length), e.urlPattern.flags) }));
}

// Liste d'origine des caches d'exécution, par objet workbox : un second appel
// (autre mode dans le même processus) repart toujours d'elle.
const listesOrigine = new WeakMap();

/**
 * Crochet integration.configureOptions de vite-plugin-pwa, appelé à la
 * résolution de la configuration. Hors du mode localpwa, il remet la liste
 * d'origine et ne change rien d'autre.
 */
export function motifsLocalpwa(viteConfig, options) {
  const workbox = options?.workbox;
  if (!workbox) return;
  if (!listesOrigine.has(workbox)) listesOrigine.set(workbox, workbox.runtimeCaching || []);
  const origine = listesOrigine.get(workbox);
  if (viteConfig.mode !== MODE_LOCALPWA) {
    workbox.runtimeCaching = origine;
    return;
  }
  const { VITE_SUPABASE_URL } = variablesLocalpwa(viteConfig.root);
  workbox.runtimeCaching = [...origine, ...equivalentsLocaux(origine, VITE_SUPABASE_URL)];
}

/** Fichiers d'un dossier de build et leur empreinte, marqueur exclu. */
export function empreintesDuDossier(dossier) {
  const fichiers = {};
  const parcourir = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) parcourir(p);
      else {
        const rel = path.relative(dossier, p).split(path.sep).join('/');
        if (rel !== MARQUEUR) fichiers[rel] = sha256(fs.readFileSync(p));
      }
    }
  };
  parcourir(dossier);
  return Object.fromEntries(Object.entries(fichiers).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function commitCourant(racine) {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: racine, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const sale = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: racine, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
    return { commit, sale };
  } catch {
    return { commit: null, sale: null };
  }
}

/**
 * Vérifie qu'un dossier est un build localpwa intact, sûr à servir. Lève
 * RefusCible sinon ; rend le marqueur.
 */
export function verifierSortieLocalpwa(dossier, racine) {
  const d = path.resolve(dossier);
  for (const interdit of [DOSSIER_PRODUCTION, DOSSIER_DEMO]) {
    if (d === path.resolve(racine, interdit)) {
      throw new RefusCible(`${interdit} n'est pas un build localpwa : il ne se sert pas par l'aperçu PWA local.`);
    }
  }
  let m = null;
  try { m = JSON.parse(fs.readFileSync(path.join(d, MARQUEUR), 'utf8')); } catch { /* absent ou illisible */ }
  if (m?.cible !== MODE_LOCALPWA || !m.fichiers || typeof m.fichiers !== 'object') {
    throw new RefusCible(`${path.relative(racine, d) || d} n'est pas un build localpwa vérifié (marqueur ${MARQUEUR} absent). Lancer « npm run preview:localpwa », qui construit avant de servir.`);
  }
  const attendus = m.fichiers;
  const trouves = empreintesDuDossier(d);
  const ecarts = [...new Set([...Object.keys(attendus), ...Object.keys(trouves)])]
    .filter((rel) => attendus[rel] !== trouves[rel]);
  if (ecarts.length) {
    throw new RefusCible(`le build localpwa a changé depuis sa construction (${ecarts.length} fichier(s) : ${ecarts.slice(0, 5).join(', ')}${ecarts.length > 5 ? '...' : ''}). Reconstruire : « npm run preview:localpwa ».`);
  }
  const restes = fichiersAvecProduction(d);
  if (restes.length) {
    throw new RefusCible(`le build localpwa contient une adresse de production : ${restes.slice(0, 5).join(', ')}${restes.length > 5 ? '...' : ''}.`);
  }
  return m;
}

/** Empreintes CSP des scripts en ligne de la garde dans les pages d'un dossier. */
export function hachagesNavigation(dossier) {
  const hachages = new Set();
  for (const nom of fs.readdirSync(dossier)) {
    if (!nom.endsWith('.html')) continue;
    const html = fs.readFileSync(path.join(dossier, nom), 'utf8');
    for (const [, corps] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      if (corps.includes(`[${ETIQUETTE_NAVIGATION}]`)) {
        hachages.add(`'sha256-${crypto.createHash('sha256').update(corps).digest('base64')}'`);
      }
    }
  }
  return [...hachages];
}

/**
 * Politique de contenu de l'aperçu, calquée sur celle de la production
 * (vercel.json) avec la pile locale à la place du projet Supabase, sans hôte
 * de polices distant, et le seul script en ligne de la garde.
 */
export function politiqueLocalpwa(urlApi, hachages = []) {
  const api = new URL(urlApi);
  const ws = `ws://${api.host}`;
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    `img-src 'self' data: blob: ${api.origin}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    ["script-src 'self'", ...hachages].join(' '),
    `connect-src 'self' ${api.origin} ${ws}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    `media-src 'self' blob: ${api.origin}`,
    `frame-src 'self' ${api.origin}`,
    "form-action 'self'",
  ].join('; ');
}

export function gardeLocalpwa() {
  let actif = false;
  let commande = 'serve';
  let apercu = false;
  let racine = process.cwd();
  let racineSrc = null;
  let outDir = null;
  let env = {};
  let remplacements = [];

  const principal = {
    name: 'samper-garde-localpwa',
    enforce: 'pre',
    config(config, { mode, command, isPreview }) {
      if (mode !== MODE_LOCALPWA) return undefined;
      actif = true;
      commande = command;
      apercu = Boolean(isPreview);
      racine = config.root ? path.resolve(config.root) : process.cwd();
      if (process.env.VERCEL) throw new RefusCible('le mode localpwa ne se construit pas sur Vercel.');
      if (command === 'serve' && !apercu) {
        throw new RefusCible("le mode localpwa ne sert qu'un build vérifié : « npm run preview:localpwa ». Pour le développement : « npm run dev ».");
      }
      env = variablesLocalpwa(racine);
      remplacements = remplacementsLocaux(env.VITE_SUPABASE_URL, ORIGINE_LOCALPWA);
      return {
        define: {
          'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(env.VITE_SUPABASE_URL),
          'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(env.VITE_SUPABASE_ANON_KEY),
        },
        build: { outDir: DOSSIER_LOCALPWA },
        preview: { host: '127.0.0.1', port: PORT_APERCU_LOCALPWA, strictPort: true },
      };
    },
    configResolved(c) {
      if (!actif) return;
      racineSrc = path.resolve(c.root, 'src') + path.sep;
      outDir = path.resolve(c.root, c.build.outDir);
      if (outDir !== path.resolve(c.root, DOSSIER_LOCALPWA)) {
        throw new RefusCible(`le mode localpwa s'écrit dans ${DOSSIER_LOCALPWA} seulement (sortie demandée : ${path.relative(c.root, outDir) || outDir}).`);
      }
      if (apercu) {
        if (c.preview.host !== '127.0.0.1' || c.preview.port !== PORT_APERCU_LOCALPWA) {
          throw new RefusCible(`l'aperçu PWA local se sert sur ${ORIGINE_LOCALPWA} seulement.`);
        }
        verifierSortieLocalpwa(outDir, c.root);
      }
    },
    transform(code, id) {
      if (!actif || commande !== 'build') return null;
      const fichier = path.resolve(id.split('?')[0]);
      if (!fichier.startsWith(racineSrc) || !/\.(m?js|jsx|ts|tsx)$/.test(fichier)) return null;
      const r = neutraliserAdresses(code, remplacements);
      if (r.code.includes(REF_PROD)) this.warn(`garde localpwa : l'identifiant du projet de production reste dans ${path.relative(racine, fichier)}.`);
      return r.n ? { code: r.code, map: null } : null;
    },
    transformIndexHtml() {
      if (!actif) return undefined;
      return [{ tag: 'script', children: scriptNavigation(ETIQUETTE_NAVIGATION), injectTo: 'head-prepend' }];
    },
    configurePreviewServer(server) {
      if (!actif) return;
      const politique = politiqueLocalpwa(env.VITE_SUPABASE_URL, hachagesNavigation(outDir));
      server.middlewares.use((req, res, next) => {
        res.setHeader('Content-Security-Policy', politique);
        if ((req.url || '').split('?')[0] === `/${MARQUEUR}`) {
          res.statusCode = 404;
          res.end();
          return;
        }
        next();
      });
    },
    // Avant le service worker (crochet normal de vite-plugin-pwa) : les pages
    // et public/ sont réécrits, ses révisions décrivent le contenu servi.
    closeBundle: {
      order: 'pre',
      sequential: true,
      handler() {
        if (!actif || commande !== 'build') return;
        const marqueur = path.join(outDir, MARQUEUR);
        if (fs.existsSync(marqueur)) fs.rmSync(marqueur);
        neutraliserDossier(outDir, remplacements);
      },
    },
  };

  const fin = {
    name: 'samper-garde-localpwa-fin',
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        if (!actif || commande !== 'build') return;
        const restes = fichiersAvecProduction(outDir);
        if (restes.length) throw new RefusCible(`le build localpwa contient encore une adresse de production : ${restes.slice(0, 5).join(', ')}.`);
        if (!fs.existsSync(path.join(outDir, 'sw.js'))) throw new RefusCible('le build localpwa n\'a pas de service worker (sw.js absent).');
        const { commit, sale } = commitCourant(racine);
        fs.writeFileSync(path.join(outDir, MARQUEUR), JSON.stringify({
          cible: MODE_LOCALPWA,
          outil: 'samper-garde-localpwa',
          version: 1,
          commit,
          sale,
          api: new URL(env.VITE_SUPABASE_URL).origin,
          construitLe: new Date().toISOString(),
          fichiers: empreintesDuDossier(outDir),
        }, null, 2) + '\n');
      },
    },
  };

  return [principal, fin];
}
