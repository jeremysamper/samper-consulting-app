// ─────────────────────────────────────────────────────────────────────────────
// Les mises à jour qui se font toutes seules : une fois par nuit, à 4 h, ou à
// la réouverture d'un appareil qui dormait (la règle : calendrierMaj.js).
//
// Installé une fois, au démarrage, pour l'app comme pour la borne de pointage.
// Rien ici n'affiche quoi que ce soit : l'écran se recharge sur la même page,
// ou rien ne se passe. L'état se lit dans Réglages > Mise à jour.
//
// Une tentative par passage, jamais deux : le passage est noté réglé AVANT
// l'installation. Une version qui refuserait de s'installer ne met pas un
// appareil en boucle de rechargement, elle attend la nuit suivante.
// ─────────────────────────────────────────────────────────────────────────────

import { brancherAuto, chercherVersion, installerVersion, lireVersion, marquerUrgence, suivreVersion } from './registerPwa.js';
import { ABSENCE_MS, CALME_MS, REESSAI_MS, decider, demandeATraiter, dernierPassage } from './calendrierMaj.js';
import { ageSaisie, suivreSaisies } from './saisieEnCours.js';
import { getPendingPunchCount } from '../services/offline/punchSync.js';
import { getPendingSaisieCount } from '../services/offline/inventaireSync.js';
import { getPendingReleveCount } from '../services/offline/haccpReleveSync.js';
import { getPendingGesteCount } from '../services/offline/etagesSync.js';
import { getPendingEncaissementCount } from '../services/offline/caisseSync.js';
import { getPendingDemandeCount } from '../services/offline/demandesGroupesSync.js';
import { dbService } from '../services/dbService.js';
import { readText, writeText } from '../utils/storage.js';
import { zurichNowMinutes, zurichToday } from '../utils/zurichTime.js';

export const CLE_DEMANDE = 'mise_a_jour_demandee'; // app_settings
const CLE_PASSAGE = 'sc_maj_passage'; // jour du dernier passage réglé ici
const CLE_TRAITEE = 'sc_maj_demande'; // dernière demande du consultant réglée ici

const TIC_MS = 60 * 1000;
const RETOUR_MS = 700; // laisse le réseau et l'écran revenir
const DEMANDE_MS = 10 * 60 * 1000; // entre deux lectures de la demande
const REPRISE_MS = 40 * 1000; // après une recherche en échec
const ONGLETS_MS = 350; // les autres onglets répondent en quelques millisecondes

let dernierToucher = Date.now();
let arrivee = null; // instant d'une ouverture après une longue absence
let derniereRecherche = 0;
let demande = null; // date demandée par le consultant, lue en base
let occupe = false; // une recherche ou une installation est en route
let canal = null;
let memoire = false; // l'appareil garde ce qu'on y note

/** Ce qui attend encore le réseau sur cet appareil. */
export function envoisEnAttente() {
  return getPendingPunchCount() + getPendingSaisieCount() + getPendingReleveCount()
    + getPendingGesteCount() + getPendingEncaissementCount() + getPendingDemandeCount();
}

const etatDeLOnglet = () => ({
  calmeMs: Date.now() - dernierToucher,
  saisieMs: ageSaisie(Date.now(), dernierToucher),
  envoi: envoisEnAttente() > 0,
});

// L'état des autres onglets de l'app : tous se rechargent ensemble.
function autresOnglets() {
  if (!canal) return Promise.resolve([]);
  return new Promise((resolve) => {
    const id = `${Date.now()}-${Math.random()}`;
    const etats = [];
    const lire = (e) => { if (e.data?.quoi === 'etat' && e.data.id === id) etats.push(e.data.etat); };
    canal.addEventListener('message', lire);
    canal.postMessage({ quoi: 'etat?', id });
    setTimeout(() => { canal.removeEventListener('message', lire); resolve(etats); }, ONGLETS_MS);
  });
}

// Le geste des réglages se fait écran en main : une fenêtre ouverte ici compte
// comme touchée à l'instant.
async function textesOuverts() {
  const maintenant = Date.now();
  const onglets = [{ saisieMs: ageSaisie(maintenant, maintenant) }, ...(await autresOnglets())];
  return onglets.some((o) => o.saisieMs !== null);
}

function ouvrirCanal() {
  if (typeof BroadcastChannel === 'undefined') return;
  canal = new BroadcastChannel('sc-maj');
  canal.addEventListener('message', (e) => {
    if (e.data?.quoi === 'etat?') canal.postMessage({ quoi: 'etat', id: e.data.id, etat: etatDeLOnglet() });
  });
}

// Le passage de cette nuit et la demande du consultant sont réglés. Faux quand
// l'appareil ne l'a pas retenu (mémoire pleine) : on n'installe pas, une version
// qui refuse de s'installer rechargerait l'app sans fin.
function regler() {
  const passage = dernierPassage(zurichToday(), zurichNowMinutes());
  writeText(CLE_PASSAGE, passage);
  if (demande) writeText(CLE_TRAITEE, demande);
  const retenu = readText(CLE_PASSAGE, null) === passage && (!demande || readText(CLE_TRAITEE, null) === demande);
  if (retenu) marquerUrgence(false);
  return retenu;
}

function questionDuMoment(autres = []) {
  const ici = etatDeLOnglet();
  const enLigne = navigator.onLine !== false;
  const maintenant = Date.now();
  const saisies = [ici, ...autres].map((o) => o.saisieMs).filter((ms) => ms !== null && ms !== undefined);
  // Un autre onglet qui sert en ce moment n'est pas « à l'arrivée ».
  const arrive = arrivee !== null && autres.every((o) => o.calmeMs >= CALME_MS);
  return {
    jour: zurichToday(),
    minutes: zurichNowMinutes(),
    fait: readText(CLE_PASSAGE, null),
    prete: lireVersion().prete,
    enLigne,
    envoi: [ici, ...autres].some((o) => o.envoi),
    saisieMs: saisies.length ? Math.min(...saisies) : null,
    calmeMs: Math.min(ici.calmeMs, ...autres.map((o) => o.calmeMs)),
    arriveeMs: arrive ? maintenant - arrivee : null,
    rechercheMs: maintenant - derniereRecherche,
    urgence: demandeATraiter(demande, readText(CLE_TRAITEE, null)),
  };
}

async function evaluer() {
  // Sans mémoire (navigation privée), un passage réglé serait oublié au
  // rechargement, et l'app pourrait repartir en boucle : le bouton suffit.
  if (!memoire || occupe || lireVersion().phase === 'installation') return;
  let geste = decider(questionDuMoment());
  if (geste === 'attendre') return;
  occupe = true;
  try {
    if (geste === 'chercher') {
      derniereRecherche = Date.now();
      const trouve = await chercherVersion();
      if (trouve === 'a_jour') { regler(); return; }
      if (trouve === 'echec') { derniereRecherche = Date.now() - REESSAI_MS + REPRISE_MS; return; }
    }
    geste = decider(questionDuMoment(await autresOnglets()));
    if (geste !== 'installer') return;
    if (regler()) installerVersion();
  } finally {
    occupe = false;
  }
}

// La demande du consultant : une petite lecture, seulement écran allumé.
async function lireDemande() {
  if (document.visibilityState === 'hidden' || navigator.onLine === false) return;
  try {
    const lue = await dbService.getDb()?.getSetting?.(CLE_DEMANDE);
    if (!lue) return;
    demande = lue;
    marquerUrgence(demandeATraiter(demande, readText(CLE_TRAITEE, null)));
    evaluer();
  } catch { /* pas de session, pas de réseau : la prochaine lecture dira */ }
}

async function demanderATous() {
  const db = dbService.getDb();
  if (!db?.setSetting) throw new Error('La connexion n’est pas disponible pour le moment.');
  const quand = new Date().toISOString();
  await db.setSetting(CLE_DEMANDE, quand);
  // Cet appareil vient de la demander : il l'a déjà.
  demande = quand;
  writeText(CLE_TRAITEE, quand);
  marquerUrgence(false);
}

export function installerMajAuto() {
  if (typeof window === 'undefined') return;
  brancherAuto({ textesOuverts, demanderATous });
  // Première ouverture avec ce calendrier : rien n'est en retard.
  if (!readText(CLE_PASSAGE, null)) writeText(CLE_PASSAGE, dernierPassage(zurichToday(), zurichNowMinutes()));
  memoire = Boolean(readText(CLE_PASSAGE, null));
  ouvrirCanal();
  suivreSaisies();

  // Un lien ouvert avec une demande précise (mot de passe, bon cadeau,
  // notification) ne se recharge pas : on perdrait ce qu'il venait faire.
  if (!window.location.search && !window.location.hash) arrivee = Date.now();
  navigator.serviceWorker?.addEventListener?.('message', () => { arrivee = null; });

  const toucher = () => { dernierToucher = Date.now(); arrivee = null; };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((geste) => {
    window.addEventListener(geste, toucher, { capture: true, passive: true });
  });

  let cacheDepuis = null;
  const revenir = (absence) => {
    if (absence >= ABSENCE_MS) { arrivee = Date.now(); lireDemande(); }
    setTimeout(evaluer, RETOUR_MS);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { cacheDepuis = Date.now(); return; }
    const absence = cacheDepuis === null ? 0 : Date.now() - cacheDepuis;
    cacheDepuis = null;
    revenir(absence);
  });
  window.addEventListener('online', () => setTimeout(evaluer, RETOUR_MS));
  suivreVersion(() => { if (lireVersion().prete) setTimeout(evaluer, 0); });

  // Un ordinateur en veille ne dit pas toujours qu'il s'est caché : un trou
  // dans la minuterie le dit pour lui. Si quelqu'un a déjà touché l'écran
  // depuis le réveil, ce n'est plus une arrivée : il travaille.
  let dernierTic = Date.now();
  let derniereDemande = 0;
  setInterval(() => {
    const maintenant = Date.now();
    const trou = maintenant - dernierTic;
    dernierTic = maintenant;
    const personne = maintenant - dernierToucher >= ABSENCE_MS;
    if (trou >= ABSENCE_MS && personne && document.visibilityState !== 'hidden') { revenir(trou); return; }
    if (maintenant - derniereDemande >= DEMANDE_MS) { derniereDemande = maintenant; lireDemande(); }
    evaluer();
  }, TIC_MS);
}
