import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function legacyRawComponentsPlugin() {
  const componentsDir = path.join(rootDir, 'components');

  return {
    name: 'samper-legacy-raw-components',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url?.split('?')[0] || '';
        const decodedUrl = decodeURIComponent(rawUrl).replace(/\\/g, '/');

        if (!decodedUrl.startsWith('/components/')) {
          next();
          return;
        }

        const relativePath = decodedUrl.replace('/components/', '');
        const filePath = path.normalize(path.join(componentsDir, relativePath));
        const relativeFromComponents = path.relative(componentsDir, filePath);

        if (relativeFromComponents.startsWith('..') || path.isAbsolute(relativeFromComponents)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }

        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          next();
          return;
        }

        const ext = path.extname(filePath);
        res.setHeader(
          'Content-Type',
          ext === '.js' ? 'application/javascript; charset=utf-8' : 'text/plain; charset=utf-8'
        );
        res.end(fs.readFileSync(filePath));
      });
    }
  };
}

// Dev : /reserver/<adresse> (et son guide /integrer) sert la page publique de réservation, comme la
// réécriture vercel.json le fait en production. /table/<adresse> (réservation d'une table) aussi.
function reservationPubliqueDevPlugin() {
  return {
    name: 'samper-reservation-publique-dev',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const [chemin, requete] = (req.url || '').split('?');
        if (/^\/reserver\/[a-z0-9-]+(\/integrer)?\/?$/i.test(chemin) || /^\/table\/[a-z0-9-]+\/?$/i.test(chemin)) {
          req.url = `/reserver.html${requete ? `?${requete}` : ''}`;
        }
        // /commande/<adresse> : commande de boissons par QR (lot L3), entrée à part.
        if (/^\/commande\/[a-z0-9-]+\/?$/i.test(chemin)) {
          req.url = `/commande.html${requete ? `?${requete}` : ''}`;
        }
        // /carte/<adresse> : carte interactive publique (QR), entrée à part.
        if (/^\/carte\/[a-z0-9-]+\/?$/i.test(chemin)) {
          req.url = `/carte.html${requete ? `?${requete}` : ''}`;
        }
        // /chambre/<jeton> : demande de l'hôte par le QR de la chambre (lot 17), entrée à part.
        if (/^\/chambre\/[a-z0-9]+\/?$/.test(chemin)) {
          req.url = `/chambre.html${requete ? `?${requete}` : ''}`;
        }
        // /demo : l'application sur un Supabase simulé (src/demo), comme
        // cleanUrls le sert en production.
        if (/^\/demo\/?$/i.test(chemin)) {
          req.url = `/demo.html${requete ? `?${requete}` : ''}`;
        }
        next();
      });
    }
  };
}

// Démo (/demo) : empreinte du jeu de départ (src/demo/donnees/ et les modèles
// de procédures qu'il reprend), lue par src/demo/fauxSupabase.js dans la clé de
// sa base gardée. Un jeu changé se recharge seul chez qui a déjà ouvert la démo
// dans la journée. En dev, un fichier du jeu modifié invalide l'empreinte.
function demoEmpreintePlugin() {
  const ID = 'virtual:demo-empreinte';
  const RESOLU = '\0' + ID;
  const sources = () => {
    const dossier = path.join(rootDir, 'src', 'demo', 'donnees');
    return [
      ...fs.readdirSync(dossier).filter((f) => f.endsWith('.js')).sort().map((f) => path.join(dossier, f)),
      path.join(rootDir, 'src', 'data', 'sopTemplates.js'),
    ];
  };
  const empreinte = () => {
    const h = crypto.createHash('sha256');
    for (const f of sources()) h.update(path.basename(f)).update(fs.readFileSync(f));
    return h.digest('hex').slice(0, 12);
  };
  return {
    name: 'samper-demo-empreinte',
    resolveId(id) {
      return id === ID ? RESOLU : null;
    },
    load(id) {
      return id === RESOLU ? `export default ${JSON.stringify(empreinte())};` : null;
    },
    handleHotUpdate({ file, server }) {
      if (!sources().some((f) => path.resolve(f) === path.resolve(file))) return;
      const m = server.moduleGraph.getModuleById(RESOLU);
      if (m) server.moduleGraph.invalidateModule(m);
    },
  };
}

// Chaque page HTML a son entrée, qui lance son application en se chargeant. Un
// fichier chargé à la demande qui importe l'entrée d'une autre page la lance donc
// une seconde fois dans la même page (23.12.2026 : la démo tombait en ouvrant les
// réglages). Le serveur de développement ne le montre pas : la construction
// s'arrête et dit par quel chemin.
function entreesSepareesPlugin() {
  return {
    name: 'samper-entrees-separees',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entrees = Object.values(bundle).filter((m) => m.type === 'chunk' && m.isEntry);
      for (const entree of entrees) {
        const parent = new Map([[entree.fileName, null]]);
        const file = [entree.fileName];
        while (file.length) {
          const nom = file.shift();
          for (const suite of [...(bundle[nom]?.imports || []), ...(bundle[nom]?.dynamicImports || [])]) {
            if (parent.has(suite)) continue;
            parent.set(suite, nom);
            file.push(suite);
          }
        }
        for (const autre of entrees) {
          if (autre === entree || !parent.has(autre.fileName)) continue;
          const chemin = [];
          for (let nom = autre.fileName; nom; nom = parent.get(nom)) chemin.unshift(nom);
          this.error(`${path.basename(entree.facadeModuleId || entree.fileName)} lance aussi ${path.basename(autre.facadeModuleId || autre.fileName)} : ${chemin.join(', puis ')}. Un module partagé vit dans l'entrée : le sortir du graphe de l'entrée.`);
        }
      }
    }
  };
}

function productionIndexPlugin() {
  return {
    name: 'samper-production-index',
    apply: 'build',
    closeBundle() {
      const distDir = path.join(rootDir, 'dist-vite');
      const viteHtml = path.join(distDir, 'vite-index.html');
      const indexHtml = path.join(distDir, 'index.html');

      if (fs.existsSync(viteHtml)) {
        fs.copyFileSync(viteHtml, indexHtml);
      }
    }
  };
}

export default defineConfig({
  plugins: [
    legacyRawComponentsPlugin(),
    reservationPubliqueDevPlugin(),
    demoEmpreintePlugin(),
    react(),
    VitePWA({
      // 'prompt' : le nouveau SW reste en attente. Pas de skipWaiting en pleine
      // session : les chunks lazy du bundle courant restent servis jusqu'au
      // rechargement (pas de vieux bundle cassé après release). C'est
      // src/pwa/majAuto.js qui l'active, à 4 h du matin sur un écran au repos,
      // ou Réglages > Mise à jour, sur un geste. Ne pas passer à 'autoUpdate' :
      // l'app se rechargerait sous les doigts de la brigade.
      registerType: 'prompt',
      // On fournit notre propre manifest.json dans public/ : pas de génération auto
      manifest: false,
      includeAssets: ['favicon.ico', 'favicon.svg', 'icons/*.png'],
      workbox: {
        // Notifications push (nouvelles réservations en ligne) : gestionnaires
        // push / notificationclick, dans public/push-sw.js.
        importScripts: ['/push-sw.js'],
        // Précache de tous les assets statiques compilés par Vite : app shell
        // servi cache-first, revalidé en arrière-plan à chaque release.
        // ttf : les polices de marque embarquées dans les PDF (public/fonts).
        // Sans elles dans le précache, un export lancé hors-ligne sortirait
        // dans la police de repli - la cuisine imprime sans réseau.
        // woff2 : les polices de l'interface (public/fonts/ui, IBM Plex), même
        // logique : l'app garde sa typographie hors-ligne dès la première ouverture.
        // woff2 : les polices de l'interface (public/fonts/ui, IBM Plex), même
        // logique : l'app garde sa typographie hors-ligne dès la première ouverture.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,ttf}'],
        // La page /demo vient de la version de la semaine, posée après cette
        // étape (scripts/demo-de-la-semaine.mjs) : une copie gardée par
        // l'appareil demanderait des fichiers remplacés le lundi suivant.
        globIgnores: ['**/node_modules/**/*', 'demo.html'],
        // Navigation offline → app shell précaché, l'app boote sans réseau.
        // Pas '/index.html' : la copie dist est faite par productionIndexPlugin
        // APRÈS la génération du SW, elle n'est donc pas dans le précache.
        navigateFallback: '/vite-index.html',
        // /reserver/ et /table/ : pages publiques de réservation (spas,
        // restaurants ; entrée à part), jamais remplacées par l'app shell.
        // /demo : la démo publique (src/demo) ne passe jamais par l'app shell.
        // /commande/ : la commande par QR (lot L3), page publique à part.
        // /carte/ : la carte interactive publique (QR), page publique à part.
        // /q/ : redirection des QR permanents (api/q.ts) ; /menu/ : la carte
        // digitale publique (lot 3). Un QR imprimé ne doit jamais ouvrir l'app.
        navigateFallbackDenylist: [/^\/api\//, /^\/reserver\//, /^\/table\//, /^\/commande\//, /^\/carte\//, /^\/chambre\//, /^\/confidentialite/, /^\/demo/, /^\/q\//, /^\/menu\//],
        cleanupOutdatedCaches: true,
        // Caches runtime : l'ordre compte (première route qui matche gagne).
        // Les clés de cache sont les URL PostgREST complètes : le filtre
        // etablissement_id fait partie de la clé, aucun service cross-tenant
        // possible depuis le cache. Purge en plus au logout et au changement
        // d'établissement (src/services/offline/offlineCaches.js).
        // Tout est NetworkFirst (online strictement identique à avant, le
        // cache ne sert qu'en secours) ; /auth/ n'est volontairement JAMAIS caché.
        runtimeCaching: [
          {
            // Bibliothèque recettes (fiches, plats, cartes et liaisons) :
            // lecture hors-ligne = besoin métier, secours 30 jours.
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/(recettes|plats|cartes|carte_plats|plat_recettes)\b/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'sb-recettes',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 120, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
          {
            // Lectures critiques du boot (profil, établissements, permissions,
            // réglages) : secours 7 jours pour que l'app démarre hors-ligne
            // le lendemain matin.
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/(profiles|etablissements|permissions|user_settings)\b/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'sb-boot',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 60, maxAgeSeconds: 7 * 24 * 60 * 60 },
            },
          },
          {
            // Shifts : la vue Pointage doit lister les shifts du jour
            // hors-ligne pour offrir les boutons de punch. Secours 7 jours.
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/shifts\b/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'sb-shifts',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 60, maxAgeSeconds: 7 * 24 * 60 * 60 },
            },
          },
          {
            // Inventaires : on compte en chambre froide, en cave, en réserve,
            // là où il n'y a pas de réseau. La pile de l'établissement doit
            // donc être lisible hors-ligne pour que les lignes s'affichent et
            // que les quantités puissent être saisies (file IndexedDB).
            // Secours 30 jours : un inventaire mensuel préparé au pass doit
            // survivre jusqu'au comptage suivant.
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/inventaires\b/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'sb-inventaires',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 60, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
          {
            // Photos de recettes (bucket public, chemins immuables) : cache-first.
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/recette-photos\//i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'sb-photos',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
          {
            // HACCP (lot 08) : frigos, heures de relevé, contrôles et relevés.
            // L'écran se rouvre sans réseau au sous-sol sur sa dernière
            // lecture des sept derniers jours. Lectures seulement (GET).
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/(haccp_zones|haccp_creneaux|haccp_ctrl_templates|haccp_releves|haccp_controls)\b/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'sb-haccp',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 40, maxAgeSeconds: 7 * 24 * 60 * 60 },
            },
          },
          {
            // Groupes (lot 24) : groupes, demandes, menus de groupe et catalogue des
            // produits (liste de courses ; plats et fiches sont déjà dans
            // sb-recettes). Une fiche de groupe ouverte avec le réseau se
            // rouvre sans réseau chez le client, en lecture seule, sur sa
            // dernière lecture des sept derniers jours. Lectures seulement (GET).
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/(groupe_evenements|groupe_demandes|groupe_menus|produits)\b/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'sb-groupes',
              networkTimeoutSeconds: 6,
              expiration: { maxEntries: 60, maxAgeSeconds: 7 * 24 * 60 * 60 },
            },
          },
          {
            // Reste des lectures REST : filet court (micro-coupures).
            urlPattern: /^https:\/\/[^/]+\.supabase\.co\/rest\/v1\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'supabase-cache',
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 50, maxAgeSeconds: 5 * 60 },
            },
          },
          {
            // Google Fonts : StaleWhileRevalidate (cache immédiat, màj en fond)
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 an
              },
            },
          },
        ],
      },
      devOptions: {
        // Désactivé en dev (évite les conflits HMR + SW)
        // Mettre à true pour tester le SW localement
        enabled: false,
      },
    }),
    entreesSepareesPlugin(),
    productionIndexPlugin(),
  ],
  build: {
    outDir: 'dist-vite',
    emptyOutDir: true,
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      input: {
        app: 'vite-index.html',
        // Pages publiques de réservation (/reserver/<adresse> pour un spa,
        // /table/<adresse> pour un restaurant), sans le bundle de l'app :
        // servies seules ou dans le site du client.
        reserver: 'reserver.html',
        // Démo publique de l'application (/demo), sur un Supabase simulé dans
        // le navigateur : aucune requête vers la base de production.
        demo: 'demo.html',
        // Commande de boissons par QR (/commande/<adresse>, lot L3), sans le
        // bundle de l'app.
        commande: 'commande.html',
        // Demande de l'hôte par le QR de la chambre (/chambre/<jeton>, lot 17),
        // sans le bundle de l'app.
        chambre: 'chambre.html',
        // Carte interactive publique (/carte/<adresse>), sans le bundle de l'app.
        carte: 'carte.html'
      },
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-xlsx': ['xlsx'],
        }
      }
    }
  },
  server: {
    port: 5173,
    strictPort: false
  },
  preview: {
    port: 4173,
    strictPort: false
  }
});
