// Sert supabase/functions/connexion-pin/index.ts sous Node 22, sans Deno :
// une cale pour Deno.env et Deno.serve, et un crochet de résolution qui prête
// le supabase-js du dépôt à l'import jsr:@supabase/supabase-js@2. Node retire
// lui-même les types du fichier .ts.
//
// Pour le banc local du mode PIN (banc.mjs) et pour essayer les écrans contre
// la base locale ; jamais contre la production : SUPABASE_URL doit être une
// adresse locale.
//
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SERVICE_ROLE_KEY=... \
//   PIN_ACTIF=1 PIN_POIVRE=<32 caractères au moins> \
//   node supabase/essais/mode-pin/servir-fonction.mjs [port]

import http from 'node:http';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const FONCTION = path.resolve(ICI, '../../functions/connexion-pin/index.ts');

export function adresseLocale(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

let servie = null;

export async function servirFonction({ port = 0 } = {}) {
  if (servie) return servie;
  if (!adresseLocale(process.env.SUPABASE_URL)) {
    throw new Error('SUPABASE_URL doit viser la base locale (http://127.0.0.1:...), jamais la production.');
  }

  const cible = import.meta.resolve('@supabase/supabase-js');
  const crochet = `export async function resolve(specificateur, contexte, suite) {
    if (specificateur === 'jsr:@supabase/supabase-js@2') return { url: ${JSON.stringify(cible)}, shortCircuit: true };
    return suite(specificateur, contexte);
  }`;
  register(`data:text/javascript,${encodeURIComponent(crochet)}`);

  let pret;
  const ecoute = new Promise((resoudre) => { pret = resoudre; });
  globalThis.Deno = {
    env: { get: (cle) => process.env[cle] },
    serve(a, b) {
      const traiter = typeof a === 'function' ? a : b;
      const serveur = http.createServer(async (req, res) => {
        try {
          const morceaux = [];
          for await (const m of req) morceaux.push(m);
          const entetes = new Headers();
          for (const [cle, valeur] of Object.entries(req.headers)) {
            if (Array.isArray(valeur)) valeur.forEach((v) => entetes.append(cle, v));
            else if (valeur != null) entetes.set(cle, valeur);
          }
          const sansCorps = req.method === 'GET' || req.method === 'HEAD';
          const requete = new Request(`http://${req.headers.host ?? '127.0.0.1'}${req.url}`, {
            method: req.method, headers: entetes, body: sansCorps ? undefined : Buffer.concat(morceaux),
          });
          const reponse = await traiter(requete);
          res.writeHead(reponse.status, Object.fromEntries(reponse.headers));
          res.end(Buffer.from(await reponse.arrayBuffer()));
        } catch {
          res.writeHead(500);
          res.end();
        }
      });
      serveur.listen(port, '127.0.0.1', () => pret(serveur));
      return { shutdown: () => new Promise((r) => serveur.close(r)) };
    },
  };

  await import(pathToFileURL(FONCTION).href);
  const serveur = await ecoute;
  servie = {
    url: `http://127.0.0.1:${serveur.address().port}`,
    fermer: () => new Promise((r) => { serveur.closeAllConnections?.(); serveur.close(r); }),
  };
  return servie;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { url } = await servirFonction({ port: Number(process.argv[2] || 54399) });
  console.log(`connexion-pin servie sur ${url}`);
}
