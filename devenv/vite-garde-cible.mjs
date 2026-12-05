// Garde de cible de Vite (lot P0-B1-E1, décision D04 de l'architecte).
//
// Branchée en tête des plugins de vite.config.js, elle couvre aussi les
// lancements directs de Vite (node_modules/vite/bin/vite.js, npx vite) qui ne
// passent par aucun script de package.json.
//
// - `vite build` sans mode (Vercel, npm run build) : inerte. Le build de
//   production garde exactement son comportement.
// - Serveur de développement : seulement en mode « localdb » (base locale,
//   garde de vite-garde-localdb.mjs) ou « demo » (démo isolée). Sans mode, ou
//   dans tout autre mode, Vite s'arrête avec un message : aucun serveur local ne
//   vise la production, et il n'existe pas de mode de diagnostic sur la
//   production (procédure à part, sans serveur local).
// - `vite preview` : seulement en mode « demo », sur un build de démo vérifié
//   (jamais dist-vite ; marqueur de cible ; aucune adresse de production).
// - Mode demo, sur toutes les routes : les entrées de l'application réelle
//   renvoient vers /demo.html ; le code de src/ servi ou construit a ses
//   adresses de production remplacées par une adresse morte ; l'ancienne app
//   (components/, servie telle quelle par vite.config.js) et les fichiers de
//   public/ sont réécrits au service, jamais sur le disque ; une politique de
//   contenu ferme les connexions hors de la page ; un script coupe les
//   navigations vers un hôte non local (liens, OAuth, window.open) ; /sw.js est
//   remplacé par un service worker qui se retire seul.
// - Mode demo : toute variable VITE_ héritée du terminal ou d'un fichier .env
//   qui désigne un projet Supabase distant, ou qui porte une clé secrète,
//   arrête Vite (configuration incohérente).
// - Mode localdb : la garde ajoute à celle de vite-garde-localdb.mjs la
//   réécriture au service de components/ et de public/, et le même /sw.js.
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from 'vite';
import { REF_PROD, estAdresseLocale } from './scripts/garde-local.mjs';
import { neutraliserAdresses, remplacementsLocaux, scriptNavigation } from './vite-garde-localdb.mjs';

export const MODES_SERVEUR = ['localdb', 'demo'];
// Aperçu PWA local (lot P0-B-E3) : build et aperçu seulement, jamais de serveur de développement.
export const MODE_LOCALPWA = 'localpwa';
export const PORT_DEMO = 5176;
export const PORT_APERCU_DEMO = 4176;
export const DOSSIER_DEMO = 'dist-demo';
export const DOSSIER_PRODUCTION = 'dist-vite';
export const MARQUEUR = '.samper-cible.json';
// Port de rejet (discard) : un appel oublié échoue sur la machine au lieu de partir.
export const ADRESSE_MORTE = 'http://127.0.0.1:9';
// Entrées de l'application réelle (nouvelle et ancienne), renvoyées vers la démo en mode demo.
export const ENTREES_APP = ['/', '/index.html', '/vite-index.html'];
const EXTENSIONS_TEXTE = new Set(['.js', '.mjs', '.cjs', '.jsx', '.html', '.json', '.webmanifest', '.css', '.txt', '.map', '.svg', '.xml']);
const TYPES = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.cjs': 'application/javascript', '.jsx': 'application/javascript', '.html': 'text/html', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.svg': 'image/svg+xml', '.xml': 'application/xml' };

export class RefusCible extends Error {
  constructor(message) {
    super(`Garde de cible : ${message}`);
    this.name = 'RefusCible';
  }
}

/** Origines de production écrites en dur dans le code, l'ancienne app et public/. */
export const ORIGINES_PRODUCTION = [
  `https://${REF_PROD}.supabase.co`,
  `wss://${REF_PROD}.supabase.co`,
  'https://www.jouanet.com',
  'https://jouanet.com',
  'https://www.samperconsulting-app.com',
  'https://samperconsulting-app.com',
];

/** Remplacements du mode demo : toute origine de production vers l'adresse morte. */
export function remplacementsDemo() {
  return ORIGINES_PRODUCTION.map((o) => [o, o.startsWith('wss:') ? ADRESSE_MORTE.replace('http:', 'ws:') : ADRESSE_MORTE]);
}

/** Vrai si le texte contient l'identifiant du projet de production ou une origine de production. */
export function contientProduction(texte) {
  const t = String(texte);
  return t.includes(REF_PROD) || ORIGINES_PRODUCTION.some((o) => t.includes(o));
}

/** Politique de contenu du mode demo : aucune connexion hors de la page servie. */
export function politiqueDemo() {
  return [
    "connect-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "frame-src 'self' blob:",
    "worker-src 'self' blob:",
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}

/** Service worker servi à la place de /sw.js en local : il vide ses caches et se retire. */
export const SW_AUTODESTRUCTION = `// Servi par la garde de cible (développement local) à la place du service worker de l'app.
// Un ancien service worker enregistré sur cette origine est remplacé par celui-ci, qui se retire.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const cle of await caches.keys()) await caches.delete(cle);
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
})()));
`;

/** Configuration servie à l'ancienne app en mode demo : aucune base. */
export function configAncienneDemo() {
  return `// Servi par la garde de cible (mode demo) à la place de components/config.js : aucune base.\nwindow.SUPABASE_CONFIG = ${JSON.stringify({ url: ADRESSE_MORTE, anonKey: 'demo-sans-base' })};\n`;
}

/** Vrai si la valeur est une clé secrète (clé secrète Supabase, ou jeton de rôle de service). */
export function estCleSecrete(valeur) {
  const v = String(valeur ?? '').trim();
  if (/^sb_secret_/.test(v)) return true;
  const morceaux = v.split('.');
  if (morceaux.length !== 3 || !/^eyJ/.test(morceaux[0])) return false;
  try {
    const charge = JSON.parse(Buffer.from(morceaux[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return charge.role === 'service_role' || charge.role === 'supabase_admin';
  } catch {
    return false;
  }
}

/**
 * Fautes des variables VITE_ (fichiers .env et terminal) pour une cible donnée.
 * Les valeurs ne sont jamais recopiées dans les messages.
 */
export function fautesVariables(env) {
  const fautes = [];
  for (const [nom, valeur] of Object.entries(env)) {
    if (!nom.startsWith('VITE_')) continue;
    const v = String(valeur ?? '');
    if (estCleSecrete(v)) fautes.push(`${nom} porte une clé secrète (jamais dans une variable VITE_, qui part dans le navigateur)`);
    else if (contientProduction(v) || /\.supabase\.(co|com|in)\b/i.test(v)) fautes.push(`${nom} désigne un projet Supabase distant ou une adresse de production`);
    else if (/SUPABASE/i.test(nom) && /^(https?|wss?):\/\//i.test(v) && !estAdresseLocale(v.replace(/^wss?:/i, 'http:'))) fautes.push(`${nom} n'est pas une adresse locale`);
  }
  return fautes;
}

/**
 * Cible d'une invocation de Vite : 'localdb', 'demo', 'localpwa', ou null (build hors demo et
 * localpwa : inchangé). Lève RefusCible pour tout serveur sans cible permise.
 * localpwa (lot P0-B-E3) : build et aperçu seulement, sous la garde de vite-garde-localpwa.mjs.
 */
export function cibleDe({ command, mode, isPreview = false }) {
  if (command === 'build') return mode === 'demo' || mode === MODE_LOCALPWA ? mode : null;
  if (isPreview) {
    if (mode === 'demo' || mode === MODE_LOCALPWA) return mode;
    throw new RefusCible(`« vite preview » en mode « ${mode} » refusé. Seuls le build de démo isolé (« npm run preview ») et l'aperçu PWA local (« npm run preview:localpwa ») se prévisualisent. Le build de production (dist-vite) vise la base de production.`);
  }
  if (mode === MODE_LOCALPWA) {
    throw new RefusCible("le mode localpwa ne sert qu'un build vérifié : « npm run preview:localpwa ». Pour le développement : « npm run dev ».");
  }
  if (MODES_SERVEUR.includes(mode)) return mode;
  throw new RefusCible(`aucune cible explicite (mode « ${mode} »). En local : « npm run dev » sert la base locale, « npm run dev:demo » la démo isolée. Aucun serveur de développement sur la production (décision du 02.12.2026).`);
}

/** Fichiers texte d'un dossier de build qui contiennent encore une adresse de production. */
export function fichiersAvecProduction(dossier) {
  const trouves = [];
  const parcourir = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) parcourir(p);
      else if (EXTENSIONS_TEXTE.has(path.extname(e.name).toLowerCase()) && contientProduction(fs.readFileSync(p, 'utf8'))) trouves.push(path.relative(dossier, p));
    }
  };
  parcourir(dossier);
  return trouves;
}

/** Réécrit en place les fichiers texte d'un build de démo qui contiennent une adresse de production. */
export function neutraliserDossier(dossier, remplacements = remplacementsDemo()) {
  let n = 0;
  for (const rel of fichiersAvecProduction(dossier)) {
    const p = path.join(dossier, rel);
    const r = neutraliserAdresses(fs.readFileSync(p, 'utf8'), remplacements);
    fs.writeFileSync(p, r.code);
    n += 1;
  }
  return n;
}

/** Vérifie qu'un dossier est un build de démo sûr à prévisualiser. Lève RefusCible sinon. */
export function verifierSortieDemo(dossier, racine) {
  if (path.resolve(dossier) === path.resolve(racine, DOSSIER_PRODUCTION)) {
    throw new RefusCible(`${DOSSIER_PRODUCTION} est le build de production (base de production) : il ne se prévisualise pas en local.`);
  }
  const marqueur = path.join(dossier, MARQUEUR);
  let m = null;
  try { m = JSON.parse(fs.readFileSync(marqueur, 'utf8')); } catch { /* absent ou illisible */ }
  if (m?.cible !== 'demo') {
    throw new RefusCible(`${path.relative(racine, dossier) || dossier} n'est pas un build de démo vérifié (marqueur ${MARQUEUR} absent). Lancer « npm run preview », qui construit la démo avant de la servir.`);
  }
  const restes = fichiersAvecProduction(dossier);
  if (restes.length) {
    throw new RefusCible(`le build de démo contient encore une adresse de production : ${restes.slice(0, 5).join(', ')}${restes.length > 5 ? '...' : ''}.`);
  }
}

/** Fichier de public/ ou de components/ demandé par l'adresse, ou null (chemin hors du dossier). */
function fichierSous(dossier, adresseRelative) {
  let rel;
  try { rel = decodeURIComponent(adresseRelative).replace(/\\/g, '/'); } catch { return null; }
  const p = path.normalize(path.join(dossier, rel));
  const r = path.relative(dossier, p);
  if (!r || r.startsWith('..') || path.isAbsolute(r)) return null;
  return fs.existsSync(p) && fs.statSync(p).isFile() ? p : null;
}

function envoyer(res, contenu, ext) {
  res.statusCode = 200;
  res.setHeader('Content-Type', `${TYPES[ext] || 'text/plain'}; charset=utf-8`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(contenu);
}

export function gardeCible() {
  let cible = null;
  let apercu = false;
  let commande = 'serve';
  let racine = process.cwd();
  let racineSrc = null;
  let publicDir = null;
  let outDir = null;
  let remplacements = [];

  // Middleware commun au serveur de développement et à l'aperçu.
  const routes = ({ developpement }) => (req, res, next) => {
    const [chemin, requete] = (req.url || '').split('?');
    if (cible === 'demo') res.setHeader('Content-Security-Policy', politiqueDemo());
    if (/^\/(dist-vite|dist-demo|dist-localpwa)(\/|$)/.test(chemin)) {
      res.statusCode = 403;
      res.end('Garde de cible : un dossier de build ne se sert pas par le serveur de développement.');
      return;
    }
    if (cible === 'demo' && ENTREES_APP.includes(chemin)) {
      res.statusCode = 302;
      res.setHeader('Location', `/demo.html${requete ? `?${requete}` : ''}`);
      res.end();
      return;
    }
    if (chemin === '/sw.js') {
      envoyer(res, SW_AUTODESTRUCTION, '.js');
      return;
    }
    if (!developpement) return next();
    if (chemin.startsWith('/components/')) {
      if (chemin === '/components/config.js') {
        if (cible === 'demo') return envoyer(res, configAncienneDemo(), '.js');
        return next(); // localdb : configuration locale servie par vite-garde-localdb.mjs
      }
      const f = fichierSous(path.join(racine, 'components'), chemin.slice('/components/'.length));
      if (!f) return next();
      const texte = fs.readFileSync(f, 'utf8');
      if (!contientProduction(texte)) return next();
      return envoyer(res, neutraliserAdresses(texte, remplacements).code, path.extname(f));
    }
    if (publicDir) {
      const f = fichierSous(publicDir, chemin.replace(/^\//, ''));
      if (f && EXTENSIONS_TEXTE.has(path.extname(f).toLowerCase())) {
        const texte = fs.readFileSync(f, 'utf8');
        if (contientProduction(texte)) return envoyer(res, neutraliserAdresses(texte, remplacements).code, path.extname(f));
      }
    }
    next();
  };

  // Démo, après le repli de Vite (une adresse inconnue reçoit index.html) : l'entrée de
  // l'application ainsi atteinte renvoie elle aussi vers la démo. Vite pose ce crochet entre
  // son repli et le service des pages, au développement comme à l'aperçu.
  const apresRepli = (req, res, next) => {
    const chemin = (req.url || '').split('?')[0];
    if (cible !== 'demo' || !ENTREES_APP.includes(chemin)) return next();
    res.statusCode = 302;
    res.setHeader('Location', '/demo.html');
    res.end();
  };

  return {
    name: 'samper-garde-cible',
    enforce: 'pre',
    config(config, { command, mode, isPreview }) {
      commande = command;
      apercu = Boolean(isPreview);
      cible = cibleDe({ command, mode, isPreview: apercu });
      if (cible !== 'demo') return undefined; // build de production et autres builds : inchangés ; localdb : vite-garde-localdb.mjs
      const env = loadEnv(mode, config.root ? path.resolve(config.root) : process.cwd(), 'VITE_');
      const fautes = fautesVariables(env);
      if (fautes.length) {
        throw new RefusCible(`configuration incohérente pour la démo isolée :\n  - ${fautes.join('\n  - ')}\nRetirer ces variables du terminal ou du fichier .env : la démo n'en lit aucune.`);
      }
      // Ports de la démo : jamais 5173 ni 4173, où un ancien service worker du build de production a pu
      // s'installer. Port libre suivant si occupé (strictPort de vite.config.js) ; --port et --strictPort restent permis.
      const ajout = {};
      if (!config.build?.outDir || config.build.outDir === DOSSIER_PRODUCTION) ajout.build = { outDir: DOSSIER_DEMO };
      if (command === 'serve' && !apercu) ajout.server = { host: config.server?.host || '127.0.0.1', ...(config.server?.port === 5173 || !config.server?.port ? { port: PORT_DEMO } : {}) };
      if (apercu) ajout.preview = { host: config.preview?.host || '127.0.0.1', ...(config.preview?.port === 4173 || !config.preview?.port ? { port: PORT_APERCU_DEMO } : {}) };
      return ajout;
    },
    configResolved(c) {
      racine = c.root;
      racineSrc = path.resolve(c.root, 'src') + path.sep;
      publicDir = c.publicDir || null;
      outDir = path.resolve(c.root, c.build.outDir);
      if (cible === 'demo') remplacements = remplacementsDemo();
      else if (cible === 'localdb') {
        const env = loadEnv(c.mode, c.root, 'VITE_');
        remplacements = env.VITE_SUPABASE_URL ? remplacementsLocaux(env.VITE_SUPABASE_URL) : remplacementsDemo();
      }
      if (cible === 'demo' && commande === 'build' && outDir === path.resolve(c.root, DOSSIER_PRODUCTION)) {
        throw new RefusCible(`un build de démo ne s'écrit pas dans ${DOSSIER_PRODUCTION} (dossier du build de production).`);
      }
      if (cible === 'demo' && apercu) verifierSortieDemo(outDir, c.root);
    },
    transform(code, id) {
      if (cible !== 'demo') return null;
      const fichier = path.resolve(id.split('?')[0]);
      if (!fichier.startsWith(racineSrc) || !/\.(m?js|jsx|ts|tsx)$/.test(fichier)) return null;
      const r = neutraliserAdresses(code, remplacements);
      if (contientProduction(r.code)) this.warn(`garde de cible : une adresse de production reste dans ${path.relative(racine, fichier)}.`);
      return r.n ? { code: r.code, map: null } : null;
    },
    transformIndexHtml() {
      if (cible !== 'demo') return undefined;
      return [{ tag: 'script', children: scriptNavigation('garde démo'), injectTo: 'head-prepend' }];
    },
    configureServer(server) {
      if (!cible) return undefined;
      server.middlewares.use(routes({ developpement: true }));
      return () => server.middlewares.use(apresRepli);
    },
    configurePreviewServer(server) {
      if (cible !== 'demo') return undefined;
      server.middlewares.use(routes({ developpement: false }));
      return () => server.middlewares.use(apresRepli);
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        if (cible !== 'demo' || commande !== 'build') return;
        neutraliserDossier(outDir);
        const restes = fichiersAvecProduction(outDir);
        if (restes.length) throw new RefusCible(`le build de démo contient encore une adresse de production : ${restes.slice(0, 5).join(', ')}.`);
        fs.writeFileSync(path.join(outDir, MARQUEUR), JSON.stringify({ cible: 'demo', outil: 'samper-garde-cible', version: 1, construitLe: new Date().toISOString() }, null, 2) + '\n');
      },
    },
  };
}
