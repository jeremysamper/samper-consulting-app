// ─────────────────────────────────────────────────────────────
// Compatibilité du client (lot P0-B-E3, E3-03, registre B).
//
// Le serveur publie les capacités qu'il attend d'un client
// (public.compatibilite_lire, migration 20261204_compatibilite_clients) ;
// ce build porte la liste des siennes. La comparaison dit à l'équipe s'il
// faut mettre l'app à jour et quelles opérations sont suspendues.
//
// Coordination seulement : rien de ce que le client déclare ou calcule ici
// n'autorise quoi que ce soit. La protection reste dans les refus du
// serveur. Aucune donnée d'appareil ni de personne : le client lit, il
// n'écrit jamais.
//
// Lecture au montage de la coque, au retour du réseau et toutes les heures,
// jamais à chaque geste. Fonction absente de la base (migration pas encore
// appliquée) : état « inconnu », l'app se comporte comme avant. Erreur
// passagère (réseau, session) : l'état précédent est gardé.
//
// Jamais de mise à jour forcée : le registre change le texte du bandeau et
// de la fenêtre, la mise à jour reste au geste de l'utilisateur.
// ─────────────────────────────────────────────────────────────

/** Forme du registre que ce client sait lire. */
export const PROTOCOLE_COMPATIBILITE = 1;

/** Capacités fonctionnelles de ce build, jamais un numéro de version ni un SHA. */
export const CAPACITES_CLIENT = Object.freeze([
  // P0-B-03 : le motif d'absence se lit dans absences_motifs, jamais dans absences.motif.
  'absences.motifs.confidentiels',
  // Ce mécanisme : le client lit le registre et l'annonce.
  'compatibilite.registre',
  // P0-B-22 : duplication et saisie groupée par planning_appliquer, annulation par planning_annuler.
  'planning.operations.atomiques',
  // P0-B-E3, E3-05 : suppression d'horaires par planning_supprimer, jamais par l'API.
  'planning.suppression.serveur',
]);

const ETATS = ['compatible', 'ordinaire', 'requise', 'critique'];
const MESSAGE_MAX = 280;

export const COMPATIBILITE_INCONNUE = Object.freeze({
  etat: 'inconnu', niveau: 0, manquantes: [], operationsSuspendues: [], messages: [],
});

const estCapacite = (c) => Boolean(c) && typeof c === 'object'
  && typeof c.capacite === 'string' && c.capacite.length > 0
  && [1, 2, 3].includes(c.niveau);

/**
 * Compare le registre du serveur aux capacités du client. Fonction pure.
 * Registre illisible ou d'une forme plus récente : « inconnu », comme avant.
 */
export function evaluerCompatibilite(registre, capacites = CAPACITES_CLIENT) {
  if (!registre || typeof registre !== 'object') return COMPATIBILITE_INCONNUE;
  if (!Number.isInteger(registre.protocole) || registre.protocole < 1 || registre.protocole > PROTOCOLE_COMPATIBILITE) {
    return COMPATIBILITE_INCONNUE;
  }
  if (!Array.isArray(registre.capacites)) return COMPATIBILITE_INCONNUE;
  const portees = new Set(capacites);
  const manquantes = registre.capacites.filter(estCapacite).filter((c) => !portees.has(c.capacite));
  const niveau = manquantes.reduce((max, c) => Math.max(max, c.niveau), 0);
  const bloquantes = manquantes.filter((c) => c.niveau >= 2);
  const operations = new Set();
  for (const c of bloquantes) {
    for (const op of Array.isArray(c.operations) ? c.operations : []) {
      if (typeof op === 'string' && op) operations.add(op);
    }
  }
  const messages = [...new Set(bloquantes
    .map((c) => (typeof c.message === 'string' ? c.message.trim().slice(0, MESSAGE_MAX) : ''))
    .filter(Boolean))];
  return Object.freeze({
    etat: ETATS[niveau],
    niveau,
    manquantes: manquantes.map((c) => c.capacite).sort(),
    operationsSuspendues: [...operations].sort(),
    messages,
  });
}

// ── État partagé (useSyncExternalStore) ─────────────────────

let courant = COMPATIBILITE_INCONNUE;
const abonnes = new Set();

function publier(etat) {
  courant = etat;
  abonnes.forEach((f) => {
    try { f(courant); } catch { /* abonné défaillant : ignoré */ }
  });
}

export function subscribeCompatibilite(f) {
  abonnes.add(f);
  return () => abonnes.delete(f);
}

export function getCompatibilite() {
  return courant;
}

/** Vrai si le registre suspend cette opération sur ce client. */
export function operationSuspendue(nom) {
  return courant.operationsSuspendues.includes(nom);
}

const estAbsente = (err) => err?.code === 'PGRST202' || err?.code === '42883';

/** Lit le registre par le pont (db.compatibiliteLire) et publie l'état. */
export async function lireCompatibilite(db) {
  if (typeof db?.compatibiliteLire !== 'function') return courant;
  try {
    publier(evaluerCompatibilite(await db.compatibiliteLire()));
  } catch (err) {
    if (estAbsente(err)) publier(COMPATIBILITE_INCONNUE);
    // Sinon (réseau, session) : l'état précédent tient jusqu'à la prochaine lecture.
  }
  return courant;
}

// ── Suivi : un seul pour toute la coque (deux bandeaux montés) ──

const UNE_HEURE = 60 * 60 * 1000;
let suivi = null;

/**
 * Démarre le suivi (lecture immédiate, au retour du réseau, toutes les
 * heures) et rend la fonction qui le relâche. Compté : le dernier qui
 * relâche l'arrête.
 */
export function suivreCompatibilite(getDb, { intervalle = UNE_HEURE } = {}) {
  const lire = () => lireCompatibilite(typeof getDb === 'function' ? getDb() : getDb);
  if (suivi) {
    suivi.n += 1;
  } else {
    const minuterie = setInterval(lire, intervalle);
    const surRetour = () => { lire(); };
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', surRetour);
    suivi = { n: 1, minuterie, surRetour };
    lire();
  }
  let relache = false;
  return () => {
    if (relache || !suivi) return;
    relache = true;
    suivi.n -= 1;
    if (suivi.n > 0) return;
    clearInterval(suivi.minuterie);
    if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('online', suivi.surRetour);
    suivi = null;
  };
}

/** Pour les tests : remet l'état de départ. */
export function reinitialiserCompatibilite() {
  if (suivi) {
    clearInterval(suivi.minuterie);
    if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('online', suivi.surRetour);
  }
  suivi = null;
  publier(COMPATIBILITE_INCONNUE);
}
