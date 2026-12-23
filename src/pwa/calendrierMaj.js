// ─────────────────────────────────────────────────────────────────────────────
// Le calendrier des mises à jour : quand une nouvelle version de l'app
// s'installe d'elle-même. Fonctions pures, sans navigateur ni horloge.
//
// La règle, demandée par Jérémy le 23.12.2026 : plus aucune fenêtre dans la
// journée, tout passe à 4 h du matin.
//
//   la nuit      à 4 h (heure suisse), un appareil allumé que personne ne
//                touche cherche la nouvelle version et l'installe. S'il sert à
//                ce moment-là, il réessaie jusqu'à 6 h.
//   le lendemain un appareil éteint ou en veille à 4 h rattrape ce passage
//                quand on le rouvre après une longue absence, avant le premier
//                toucher. Si quelqu'un travaille déjà, il attend la prochaine
//                réouverture ou la nuit suivante.
//   sur demande  le consultant peut demander une version à tous les appareils
//                (une panne à corriger) : elle s'installe dès que l'écran est
//                au repos, de jour comme de nuit.
//
// Un envoi en attente ou l'absence de réseau retiennent toujours l'installation.
// Une saisie ouverte la retient vingt heures : un texte commencé le soir attend
// son auteur toute la journée du lendemain. Passé trois nuits manquées, elle ne
// protège plus que quatre heures, sinon un appareil où l'on écrit chaque soir ne
// se mettrait jamais à jour.
//
// La journée, un écran allumé que personne ne touche n'est pas un écran libre :
// une recette se lit les mains occupées.
// ─────────────────────────────────────────────────────────────────────────────

const MINUTE = 60 * 1000;

export const PASSAGE = 4 * 60; // 4 h, en minutes depuis minuit
export const FIN_DE_NUIT = 6 * 60; // 6 h : l'équipe arrive
export const CALME_MS = 5 * MINUTE; // personne n'a touché l'écran
export const ABSENCE_MS = 30 * MINUTE; // app rouverte « après une absence »
export const ARRIVEE_MS = 15 * 1000; // au-delà, on regarde déjà l'écran
export const REESSAI_MS = 5 * MINUTE; // entre deux recherches du même passage
export const GARDE_SAISIE_MS = 20 * 60 * MINUTE;
export const GARDE_COURTE_MS = 4 * 60 * MINUTE;
export const NUITS_MANQUEES = 3;

// La veille d'un jour AAAA-MM-JJ.
function veille(jour) {
  const [a, m, j] = String(jour).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j - 1)).toISOString().slice(0, 10);
}

/** Le jour du dernier passage de 4 h déjà sonné. */
export function dernierPassage(jour, minutes) {
  return minutes >= PASSAGE ? jour : veille(jour);
}

/** Combien de passages cet appareil a laissés passer (0 : il est à jour). */
export function passagesManques(fait, jour, minutes) {
  const du = Date.parse(`${dernierPassage(jour, minutes)}T00:00:00Z`);
  const regle = Date.parse(`${fait}T00:00:00Z`);
  if (!Number.isFinite(regle)) return 1;
  const jours = Math.round((du - regle) / (24 * 60 * MINUTE));
  // Un passage noté loin dans le futur vient d'une horloge déréglée ce jour-là.
  return jours < -1 ? 1 : Math.max(0, jours);
}

/** Vrai quand une saisie encore ouverte retient l'installation. */
export function saisieRetient(saisieMs, manques) {
  if (saisieMs === null || saisieMs === undefined) return false;
  return saisieMs < (manques >= NUITS_MANQUEES ? GARDE_COURTE_MS : GARDE_SAISIE_MS);
}

/** Vrai entre 4 h et 6 h. */
export function estLaNuit(minutes) {
  return minutes >= PASSAGE && minutes < FIN_DE_NUIT;
}

/**
 * Que faire maintenant : 'attendre', 'chercher' ou 'installer'.
 *
 * @param {object} e
 * @param {string} e.jour         jour en Suisse, AAAA-MM-JJ
 * @param {number} e.minutes      minutes depuis minuit, en Suisse
 * @param {string|null} e.fait    jour du dernier passage réglé sur l'appareil
 * @param {boolean} e.prete       une version téléchargée attend
 * @param {boolean} e.enLigne
 * @param {boolean} e.envoi       des saisies hors ligne attendent leur envoi
 * @param {number|null} e.saisieMs   âge de la saisie ouverte la plus récente
 * @param {number} e.calmeMs      temps écoulé depuis le dernier toucher
 * @param {number|null} e.arriveeMs  temps écoulé depuis une ouverture après une
 *                                longue absence ; null si l'écran a déjà été
 *                                touché, ou si l'absence était courte
 * @param {number} e.rechercheMs  temps écoulé depuis la dernière recherche
 * @param {boolean} e.urgence     le consultant demande la version tout de suite
 */
export function decider({
  jour, minutes, fait, prete, enLigne, envoi = false, saisieMs = null, calmeMs, arriveeMs = null, rechercheMs = Infinity, urgence = false,
}) {
  const manques = passagesManques(fait, jour, minutes);
  if ((!manques && !urgence) || !enLigne) return 'attendre';
  if (!prete) return rechercheMs >= REESSAI_MS ? 'chercher' : 'attendre';
  if (envoi || saisieRetient(saisieMs, manques)) return 'attendre';
  const arrive = arriveeMs !== null && arriveeMs <= ARRIVEE_MS;
  const repos = calmeMs >= CALME_MS;
  const libre = arrive || (repos && (urgence || estLaNuit(minutes)));
  return libre ? 'installer' : 'attendre';
}

/**
 * Une demande du consultant qui reste à traiter sur cet appareil.
 *
 * @param {string|null} demande   date de la demande (ISO), lue en base
 * @param {string|null} traitee   date de la dernière demande réglée ici (ISO)
 */
export function demandeATraiter(demande, traitee) {
  const d = Date.parse(demande || '');
  if (!Number.isFinite(d)) return false;
  const t = Date.parse(traitee || '');
  return !Number.isFinite(t) || d > t;
}

/** Le nom court d'une version : le fichier de départ de l'app, sans sa date. */
export function nomDeVersion(src) {
  const fichier = String(src || '').split(/[?#]/)[0].split('/').pop() || '';
  const trouve = /-([A-Za-z0-9_-]{6,})\.js$/.exec(fichier);
  return trouve ? trouve[1] : '';
}

/** Le fichier de départ cité par une page de l'app, '' s'il n'y en a pas. */
export function scriptDeDepart(html) {
  const adresses = (String(html || '').match(/<script\b[^>]*>/gi) || [])
    .filter((balise) => /\btype\s*=\s*["']module["']/i.test(balise))
    .map((balise) => /\bsrc\s*=\s*["']([^"']+)["']/i.exec(balise)?.[1])
    .filter(Boolean);
  return choisirDepart(adresses);
}

/** Parmi les modules d'une page, celui qui porte le nom de la version. */
export function choisirDepart(adresses) {
  return adresses.find((src) => nomDeVersion(src)) || adresses[0] || '';
}
