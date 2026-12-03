// Simulacre local des notifications et des SMS (lot P0-A.1, ticket 02).
//
//   node devenv/simulacre/simulacre.mjs demarrer | arreter | nettoyer | etat
//   (npm run simulacre:demarrer, simulacre:arreter, simulacre:nettoyer, simulacre:etat)
//
// Les fonctions de la base locale qui appelaient la production (Edge Function
// notifications, passerelle SMS) visent http://host.docker.internal:54399. Ce
// serveur y répond comme le ferait le service, sans rien faire d'autre :
// - il écoute sur 127.0.0.1 seulement (jamais sur le réseau du poste) ; Docker
//   Desktop lui transmet les appels des conteneurs par host.docker.internal ;
// - il ne retransmet rien : ce fichier n'importe aucun client HTTP et ne
//   connaît aucun fournisseur ; son seul appel est sa propre vérification de
//   santé, sur 127.0.0.1 ;
// - il écrit chaque appel dans un journal JSON (une ligne par événement) :
//   devenv/.simulacre/journal.jsonl, non versionné ;
// - il masque à l'écriture tout secret (clé, mot de passe, jeton, en-tête
//   Authorization) et les numéros de téléphone (deux derniers chiffres gardés).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ICI = path.dirname(fileURLToPath(import.meta.url));
export const PORT_SIMULACRE = 54399;
export const HOTE_ECOUTE = '127.0.0.1';
export const DOSSIER_ETAT = path.resolve(ICI, '..', '.simulacre');
export const JOURNAL = path.join(DOSSIER_ETAT, 'journal.jsonl');
const PID = path.join(DOSSIER_ETAT, 'simulacre.pid');
const TAILLE_MAX = 64 * 1024;

const CLE_SECRETE = /secret|password|passe|token|jeton|authorization|apikey|api_key|signature|^cle$|^key$|cookie/i;
const CLE_TELEPHONE = /phone|telephone|tel$|numero|mobile/i;

export function masquerTelephone(v) {
  const s = String(v);
  const chiffres = s.replace(/\D/g, '');
  if (chiffres.length < 4) return '[masqué]';
  return `${s.startsWith('+') ? '+' : ''}${'*'.repeat(chiffres.length - 2)}${chiffres.slice(-2)}`;
}

/** Copie de l'objet reçu, secrets et téléphones masqués, textes longs coupés. */
export function masquer(valeur, cle = '') {
  if (CLE_SECRETE.test(cle)) return valeur == null ? valeur : '[masqué]';
  if (Array.isArray(valeur)) return valeur.map((v) => masquer(v, CLE_TELEPHONE.test(cle) ? cle : ''));
  if (valeur && typeof valeur === 'object') return Object.fromEntries(Object.entries(valeur).map(([k, v]) => [k, masquer(v, k)]));
  if (typeof valeur === 'string') {
    if (CLE_TELEPHONE.test(cle) || /^\+?\d[\d\s.-]{6,}$/.test(valeur.trim())) return masquerTelephone(valeur);
    return valeur.length > 500 ? `${valeur.slice(0, 500)}… (${valeur.length} caractères)` : valeur;
  }
  return valeur;
}

function entetesJournal(entetes) {
  const garde = {};
  for (const [k, v] of Object.entries(entetes)) {
    if (['content-type', 'user-agent', 'content-length'].includes(k)) garde[k] = v;
    else if (CLE_SECRETE.test(k)) garde[k] = '[présent, masqué]';
  }
  return garde;
}

const ROUTES = [
  { methode: 'POST', motif: /^\/functions\/v1\/notifications$/, type: 'notification', reponse: (corps) => ({ statut: 200, corps: { ok: true, simule: true, action: corps?.action ?? null } }) },
  { methode: 'POST', motif: /^\/sms\/3rdparty\/v1\/messages?$/, type: 'sms', reponse: (_c, n) => ({ statut: 202, corps: { id: `simule-${n}`, state: 'Pending', simule: true } }) },
];

/**
 * Serveur du simulacre. Renvoie { serveur, adresse, fermer() }.
 * journal : chemin du fichier JSONL (créé au besoin).
 */
export function creerSimulacre({ port = PORT_SIMULACRE, hote = HOTE_ECOUTE, journal = JOURNAL } = {}) {
  if (hote !== '127.0.0.1') return Promise.reject(new Error('Simulacre : écoute permise sur 127.0.0.1 seulement.'));
  fs.mkdirSync(path.dirname(journal), { recursive: true });
  let numero = 0;

  const ecrire = (evenement) => fs.appendFileSync(journal, JSON.stringify({ quand: new Date().toISOString(), ...evenement }) + '\n');

  const serveur = http.createServer((req, res) => {
    const repondre = (statut, corps) => {
      res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(corps));
    };
    const chemin = (req.url || '/').split('?')[0];
    const origine = req.socket.remoteAddress;
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(origine)) {
      ecrire({ type: 'refus', raison: 'origine non locale', methode: req.method, chemin, origine });
      repondre(403, { erreur: 'origine non locale' });
      req.destroy();
      return;
    }
    if (req.method === 'GET' && chemin === '/sante') {
      repondre(200, { ok: true, simulacre: true, port });
      return;
    }
    const morceaux = [];
    let taille = 0;
    let coupe = false;
    req.on('data', (m) => {
      taille += m.length;
      if (taille > TAILLE_MAX) {
        if (!coupe) {
          coupe = true;
          ecrire({ type: 'refus', raison: 'corps trop grand', methode: req.method, chemin, taille });
          repondre(413, { erreur: 'corps trop grand' });
        }
        return;
      }
      morceaux.push(m);
    });
    req.on('end', () => {
      if (coupe) return;
      const brut = Buffer.concat(morceaux).toString('utf8');
      let corps = null;
      try { corps = brut ? JSON.parse(brut) : null; } catch { corps = { texte_non_json: brut.slice(0, 200) }; }
      const route = ROUTES.find((r) => r.methode === req.method && r.motif.test(chemin));
      if (!route) {
        ecrire({ type: 'refus', raison: 'chemin inconnu du simulacre', methode: req.method, chemin });
        repondre(404, { erreur: 'chemin inconnu du simulacre' });
        return;
      }
      numero += 1;
      const { statut, corps: reponse } = route.reponse(corps, numero);
      ecrire({ type: route.type, numero, methode: req.method, chemin, statut, origine, entetes: entetesJournal(req.headers), corps: masquer(corps) });
      repondre(statut, reponse);
    });
  });

  return new Promise((ok, ko) => {
    serveur.once('error', (e) => ko(e.code === 'EADDRINUSE' ? new Error(`Simulacre : le port ${port} est déjà pris (simulacre déjà lancé ? « npm run simulacre:arreter »).`) : e));
    serveur.listen(port, hote, () => ok({
      serveur,
      adresse: `http://${hote}:${port}`,
      fermer: () => new Promise((f) => serveur.close(() => f())),
    }));
  });
}

/** Événements du journal (tableau d'objets). */
export function lireJournal(journal = JOURNAL) {
  if (!fs.existsSync(journal)) return [];
  return fs.readFileSync(journal, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

async function sante() {
  try {
    const r = await fetch(`http://${HOTE_ECOUTE}:${PORT_SIMULACRE}/sante`);
    return r.ok;
  } catch {
    return false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commande = process.argv[2];
  try {
    if (commande === 'premier-plan') {
      const s = await creerSimulacre();
      console.log(`Simulacre à l'écoute sur ${s.adresse} (journal : ${path.relative(process.cwd(), JOURNAL)}).`);
      const arret = async () => { await s.fermer(); process.exit(0); };
      process.on('SIGTERM', arret);
      process.on('SIGINT', arret);
    } else if (commande === 'demarrer') {
      if (await sante()) {
        console.log('Simulacre déjà lancé.');
      } else {
        fs.mkdirSync(DOSSIER_ETAT, { recursive: true });
        const enfant = spawn(process.execPath, [fileURLToPath(import.meta.url), 'premier-plan'], { detached: true, stdio: 'ignore', windowsHide: true });
        enfant.unref();
        fs.writeFileSync(PID, String(enfant.pid));
        for (let i = 0; i < 40 && !(await sante()); i++) await new Promise((ok) => setTimeout(ok, 100));
        if (!(await sante())) throw new Error('Simulacre : il ne répond pas après son lancement.');
        console.log(`Simulacre lancé (processus ${enfant.pid}) sur http://${HOTE_ECOUTE}:${PORT_SIMULACRE}.`);
      }
    } else if (commande === 'arreter') {
      const pid = fs.existsSync(PID) ? Number(fs.readFileSync(PID, 'utf8')) : null;
      if (pid) {
        try { process.kill(pid); } catch { /* déjà arrêté */ }
        fs.rmSync(PID, { force: true });
      }
      for (let i = 0; i < 30 && (await sante()); i++) await new Promise((ok) => setTimeout(ok, 100));
      if (await sante()) throw new Error(`Simulacre : toujours à l'écoute sur le port ${PORT_SIMULACRE} (lancé hors de ce script ?).`);
      console.log('Simulacre arrêté.');
    } else if (commande === 'nettoyer') {
      fs.rmSync(JOURNAL, { force: true });
      console.log('Journal du simulacre vidé.');
    } else if (commande === 'etat') {
      const n = lireJournal().length;
      console.log(`Simulacre ${(await sante()) ? 'à l\'écoute' : 'arrêté'} ; ${n} événement(s) au journal.`);
    } else {
      console.error('Usage : node devenv/simulacre/simulacre.mjs demarrer | arreter | nettoyer | etat');
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
