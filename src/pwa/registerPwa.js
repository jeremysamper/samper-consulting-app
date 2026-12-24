// ─────────────────────────────────────────────────────────────────────────────
// La version de l'app : l'enregistrer, chercher la suivante, l'installer.
//
// vite-plugin-pwa reste en mode 'prompt' : une nouvelle version se télécharge
// en arrière-plan puis attend, elle ne remplace jamais l'app sous les doigts de
// quelqu'un. Quand l'installer se décide ailleurs : majAuto.js (à 4 h du matin,
// à la réouverture d'un appareil éteint cette nuit-là, à la demande du
// consultant) ou Réglages > Mise à jour (sur un geste).
//
// Sans service worker (navigation privée, démo, développement), la version se
// compare au fichier de départ que sert le site, et l'installer est un simple
// rechargement.
// ─────────────────────────────────────────────────────────────────────────────

import { registerSW } from 'virtual:pwa-register';
import { choisirDepart, nomDeVersion, scriptDeDepart } from './calendrierMaj.js';
import { readJson, writeJson } from '../utils/storage.js';

const CONTROLE_MS = 60 * 60 * 1000; // une version qui sort se télécharge dans l'heure
const TELECHARGEMENT_MS = 3 * 60 * 1000; // au-delà, la recherche est en échec
const GARDE_INSTALLATION_MS = 8000; // la page se recharge même sans réponse
const GARDE_RECHARGEMENT_MS = 6000; // écran d'erreur : on ne fait pas attendre
const GARDE_FICHIER_MS = 30 * 1000; // un fichier qui n'arrive pas n'arrête pas les autres
const FICHIERS_ENSEMBLE = 8;
const CLE_VERSION = 'sc_maj_version';

let inscription = null; // ServiceWorkerRegistration
let rechargement = false;
let recherche = null; // une seule recherche à la fois

// phase : 'repos' | 'recherche' | 'telechargement' | 'installation'
let etat = {
  phase: 'repos', prete: false, echec: false, verifieeLe: null, urgence: false, nom: '', installeeLe: null,
};
const abonnes = new Set();

function publier(plus) {
  etat = { ...etat, ...plus };
  abonnes.forEach((f) => { try { f(); } catch { /* abonné défaillant : ignoré */ } });
}

/** Abonnement et lecture pour useSyncExternalStore. */
export function suivreVersion(f) {
  abonnes.add(f);
  return () => abonnes.delete(f);
}
export const lireVersion = () => etat;

// Ce que majAuto.js sait faire et que Réglages > Mise à jour demande. Il
// s'inscrit ici à son installation. Les réglages ne l'importent pas : son
// fichier est celui du démarrage de l'app (main.jsx), et la démo, qui a sa propre
// entrée, lancerait l'app une seconde fois en les ouvrant.
const auto = { textesOuverts: async () => false, demanderATous: null };
export function brancherAuto(gestes) { Object.assign(auto, gestes); }

/** Un texte pas encore enregistré, dans cet onglet ou dans un autre. */
export const textesOuverts = () => auto.textesOuverts();

/** Demande la version en ligne à tous les appareils (consultant seulement). */
export async function demanderATous() {
  if (!auto.demanderATous) throw new Error('La connexion n’est pas disponible pour le moment.');
  await auto.demanderATous();
}

/** Le consultant demande cette version tout de suite (majAuto.js). */
export function marquerUrgence(urgence) {
  if (etat.urgence !== urgence) publier({ urgence });
}

const fichierDeDepart = () => choisirDepart([...document.querySelectorAll('script[type="module"][src]')].map((s) => s.src));

// Le jour où cet appareil a ouvert cette version pour la première fois.
function noterVersion() {
  const nom = nomDeVersion(fichierDeDepart());
  const connue = readJson(CLE_VERSION, null);
  if (connue?.nom === nom && connue.depuis) return { nom, installeeLe: connue.depuis };
  const depuis = new Date().toISOString();
  writeJson(CLE_VERSION, { nom, depuis });
  // Premier relevé : on ne sait pas depuis quand elle est là, on ne l'invente pas.
  return { nom, installeeLe: connue?.nom ? depuis : null };
}

export function initPwa() {
  if (typeof window === 'undefined') return;
  publier(noterVersion());
  if (!('serviceWorker' in navigator)) return;
  try {
    // Un autre onglet a installé la nouvelle version : celui-ci la suit, ses
    // anciens fichiers ne sont plus gardés sur l'appareil.
    const suivi = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (suivi) recharger(); });
    registerSW({
      immediate: true,
      onNeedRefresh() { publier({ prete: true, echec: false }); },
      onRegisteredSW(url, registration) {
        if (!registration) return;
        inscription = registration;
        if (attend()) publier({ prete: true });
        setInterval(chercherVersion, CONTROLE_MS);
      },
    });
  } catch (err) {
    console.warn('[PWA] Enregistrement du service worker impossible', err);
  }
}

// Une version installée attend derrière celle qui tourne. À la toute première
// visite, celle qui s'installe n'attend personne.
const attend = () => Boolean(inscription?.waiting && inscription.active);

// La nouvelle version finit de se télécharger : vrai si elle attend.
function telechargee(sw) {
  return new Promise((resolve) => {
    const fin = (ok) => { clearTimeout(garde); sw.removeEventListener('statechange', suivre); resolve(ok); };
    const suivre = () => {
      if (sw.state === 'installed') fin(true);
      else if (sw.state === 'redundant' || sw.state === 'activated') fin(false);
    };
    const garde = setTimeout(() => fin(false), TELECHARGEMENT_MS);
    sw.addEventListener('statechange', suivre);
    suivre();
  });
}

async function versionDuSite() {
  // Le paramètre passe à côté des fichiers gardés par le service worker.
  const adresse = `${window.location.pathname}?maj=${Date.now()}`;
  const reponse = await fetch(adresse, { cache: 'no-store', headers: { Accept: 'text/html' } });
  if (!reponse.ok) throw new Error(`Nous n’avons pas pu ouvrir votre page de départ (${reponse.status}).`);
  const src = scriptDeDepart(await reponse.text());
  if (!src) throw new Error('Page de départ sans fichier de départ');
  return new URL(src, window.location.href).href;
}

async function chercher() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Hors ligne');
  if (!inscription) return (await versionDuSite()) !== fichierDeDepart();
  await inscription.update();
  const neuve = inscription.installing;
  if (neuve) {
    publier({ phase: 'telechargement' });
    const premiere = !inscription.active;
    if (!(await telechargee(neuve)) && !premiere && !inscription.waiting) throw new Error('Téléchargement interrompu');
  }
  return attend();
}

/** Cherche une nouvelle version : 'a_jour', 'prete' ou 'echec'. */
export function chercherVersion() {
  if (recherche) return recherche;
  publier({ phase: 'recherche', echec: false });
  recherche = chercher()
    .then((prete) => {
      publier({ phase: 'repos', prete, verifieeLe: new Date().toISOString() });
      return prete ? 'prete' : 'a_jour';
    })
    .catch((err) => {
      console.warn('[PWA] Recherche de mise à jour impossible', err);
      publier({ phase: 'repos', echec: true });
      return etat.prete ? 'prete' : 'echec';
    })
    .finally(() => { recherche = null; });
  return recherche;
}

function recharger() {
  if (rechargement) return;
  rechargement = true;
  window.location.reload();
}

// Voile posé pendant que l'app repart : l'écran dit pourquoi. Le texte et
// l'avancement sont deux nœuds : le premier se traduit, le second non.
function poserVoile(texte) {
  let voile = document.querySelector('.maj-voile');
  if (!voile) {
    voile = document.createElement('div');
    voile.className = 'maj-voile';
    voile.setAttribute('role', 'status');
    document.body.appendChild(voile);
  }
  const phrase = document.createElement('span');
  phrase.textContent = texte;
  const part = document.createElement('span');
  part.className = 'maj-voile-part';
  part.setAttribute('data-no-translate', '');
  part.setAttribute('aria-hidden', 'true');
  voile.replaceChildren(phrase, part);
  return (fait) => { part.textContent = `${Math.round(fait * 100)} %`; };
}

const retirerVoile = () => document.querySelector('.maj-voile')?.remove();

/** Installe la version qui attend, puis rouvre l'app sur la même page. */
export function installerVersion() {
  if (etat.phase === 'installation') return;
  publier({ phase: 'installation' });
  poserVoile("Nous mettons à jour votre application…");
  setTimeout(recharger, GARDE_INSTALLATION_MS);
  const neuve = inscription?.waiting;
  if (!neuve) { recharger(); return; }
  neuve.addEventListener('statechange', () => { if (neuve.state === 'activated') recharger(); });
  neuve.postMessage({ type: 'SKIP_WAITING' });
}

/**
 * « Recharger la page » d'un écran en panne : la panne est peut-être déjà
 * corrigée, on prend la nouvelle version s'il y en a une.
 */
export async function rechargerApp() {
  poserVoile('Rechargement…');
  const garde = new Promise((resolve) => { setTimeout(resolve, GARDE_RECHARGEMENT_MS, 'echec'); });
  const trouve = etat.prete ? 'prete' : await Promise.race([chercherVersion(), garde]);
  if (trouve === 'prete') installerVersion();
  else recharger();
}

// Un fichier du programme, relu sur le site. Le paramètre passe à côté de la
// réserve du service worker. Rend null si la réponse n'est pas ce fichier-là
// (absent, ou remplacé par une page).
async function relireFichier(cle) {
  const adresse = new URL(cle.url);
  adresse.searchParams.set('maj', Date.now());
  const arret = new AbortController();
  const garde = setTimeout(() => arret.abort(), GARDE_FICHIER_MS);
  try {
    const reponse = await fetch(adresse, { cache: 'no-store', signal: arret.signal });
    const page = (reponse.headers.get('content-type') || '').includes('text/html');
    if (!reponse.ok || (page && !/\.html?$/.test(adresse.pathname))) return null;
    // Une copie sans adresse : la réserve la rend comme si elle venait du site.
    return new Response(await reponse.blob(), { status: 200, headers: reponse.headers });
  } finally {
    clearTimeout(garde);
  }
}

// Remplace un par un les fichiers gardés sur l'appareil. On n'efface pas la
// réserve : le service worker ne la remplit qu'à l'installation d'une version,
// l'app ne s'ouvrirait plus sans réseau jusqu'à la suivante. Rend le nombre de
// fichiers remplacés et le nombre de fichiers gardés.
async function relireReserve(avancer) {
  const fichiers = [];
  for (const nom of (await caches.keys()).filter((n) => n.startsWith('workbox-precache'))) {
    const reserve = await caches.open(nom);
    for (const cle of await reserve.keys()) fichiers.push({ reserve, cle });
  }
  const total = fichiers.length;
  let vus = 0;
  let relus = 0;
  const file = async () => {
    for (let f = fichiers.shift(); f; f = fichiers.shift()) {
      try {
        const neuf = await relireFichier(f.cle);
        if (neuf) { await f.reserve.put(f.cle, neuf); relus += 1; }
      } catch { /* pas arrivé : l'ancien reste */ }
      vus += 1;
      avancer(vus / total);
    }
  };
  await Promise.all(Array.from({ length: FICHIERS_ENSEMBLE }, file));
  return { relus, total };
}

/**
 * Télécharge à nouveau toute l'app, même si elle se croit à jour (écran blanc,
 * fichier abîmé). Seuls les fichiers du programme sont remplacés : la session,
 * les données gardées et les saisies en attente restent, l'abonnement aux
 * notifications aussi (le service worker n'est pas désinscrit).
 */
export async function retelechargerApp() {
  await versionDuSite(); // le site répond, sinon on ne commence pas
  if ((await chercherVersion()) === 'prete') { installerVersion(); return; }
  publier({ phase: 'installation' });
  const avancer = poserVoile("Téléchargement de l'app…");
  const { relus, total } = 'caches' in window ? await relireReserve(avancer) : { relus: 0, total: 0 };
  if (total && !relus) {
    retirerVoile();
    publier({ phase: 'repos', echec: true });
    throw new Error("Votre appareil n’a reçu aucun fichier de Jouanet.");
  }
  recharger();
}
