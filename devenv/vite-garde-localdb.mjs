// Garde du mode Vite « localdb » (npm run dev:localdb), lot P0-A.
//
// Inerte dans tous les autres modes : npm run dev, le build et la preview
// gardent exactement leur comportement. En mode localdb :
// - le serveur refuse de démarrer si VITE_SUPABASE_URL n'est pas locale, si la
//   clé manque, ou si une variable VITE_ désigne le projet de production ;
// - il refuse tout build (aucun bundle pointé vers la base locale ne se déploie) ;
// - il écoute sur un port à part (5175) : aucun ancien service worker de l'app
//   enregistré sur 5173 ne peut servir un bundle qui parle à la production ;
// - il sert à l'ancienne app (/index.html) une configuration locale à la place
//   de components/config.js, sans modifier ce fichier.
import { loadEnv } from 'vite';
import { verifierAdresse, REF_PROD } from './scripts/garde-local.mjs';

export const PORT_LOCALDB = 5175;

export function gardeLocaldb() {
  let actif = false;
  let env = {};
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
      return { server: { host: '127.0.0.1', port: PORT_LOCALDB, strictPort: true } };
    },
    configureServer(server) {
      if (!actif) return;
      // Le navigateur ne peut joindre que ce serveur et la pile locale : une adresse
      // de production écrite en dur dans le code (retour OAuth, repli) est refusée.
      const api = new URL(env.VITE_SUPABASE_URL);
      const connexions = `'self' ${api.origin} ws://${api.host}`;
      server.middlewares.use((req, res, next) => {
        res.setHeader('Content-Security-Policy', `connect-src ${connexions}`);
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
