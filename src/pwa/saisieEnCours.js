// ─────────────────────────────────────────────────────────────────────────────
// Ce qu'un rechargement de l'app ferait perdre : un texte écrit et encore à
// l'écran, une fenêtre de saisie restée ouverte. Les mises à jour automatiques
// (majAuto.js) attendent qu'il n'y en ait plus.
//
// On ne sait pas si un texte est déjà enregistré : dans le doute, il compte.
// L'inverse (un oubli) ferait perdre la recette de quelqu'un. Un champ qui
// s'enregistre seul, ou qui ne sert qu'à calculer (le nombre de portions d'une
// fiche), porte `data-saisie-libre`, sur lui ou sur son conteneur : il ne
// retient rien.
//
// Un travail gardé en mémoire que son champ ne montre plus (un relevé commencé
// puis quitté, une carte modifiée au doigt) porte `data-brouillon` sur un
// élément encore affiché, tant qu'il n'est pas enregistré.
// ─────────────────────────────────────────────────────────────────────────────

const SANS_TEXTE = new Set([
  'search', 'checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'image', 'file', 'hidden', 'color', 'password',
]);
const FENETRES = '[data-fenetre], .modal-sheet-overlay, .modal-full-overlay';
const CHAMPS = 'input, textarea, [contenteditable]:not([contenteditable="false"])';
const BROUILLON = '[data-brouillon]';

const departs = new WeakMap(); // champ -> son texte quand on y est entré
const ecrits = new Map(); // champ -> { depart, quand }
const travaillees = new Set(); // fenêtres ouvertes où l'on a écrit ou choisi

const texteDe = (el) => String((el.isContentEditable ? el.textContent : el.value) ?? '');

/** Un champ où l'on écrit quelque chose qui se perdrait. */
export function estUneSaisie(el) {
  if (!el || typeof el.closest !== 'function') return false;
  const nom = String(el.tagName || '').toLowerCase();
  if (nom === 'input') {
    if (SANS_TEXTE.has(String(el.type || 'text').toLowerCase())) return false;
  } else if (nom !== 'textarea' && !el.isContentEditable) return false;
  if (el.getAttribute?.('role') === 'searchbox' || el.readOnly || el.disabled) return false;
  return !el.closest('[data-saisie-libre]');
}

// Dans une fenêtre, une case cochée, une liste ou un fichier choisi comptent
// autant qu'un texte. Une recherche ne compte jamais.
const estUnChoix = (el) => estUneSaisie(el)
  || (/^(checkbox|radio|file|select-one|select-multiple)$/.test(el.type || '') && !el.closest('[data-saisie-libre]'));

function entrer(e) {
  if (!estUneSaisie(e.target)) return;
  // Revenir dans un champ déjà écrit ne remet pas son point de départ.
  if (!ecrits.has(e.target)) departs.set(e.target, texteDe(e.target));
}

function ecrire(e) {
  const el = e.target;
  const fenetre = el?.closest?.(FENETRES);
  if (fenetre && estUnChoix(el)) travaillees.add(fenetre);
  if (!estUneSaisie(el)) return;
  ecrits.set(el, { depart: ecrits.get(el)?.depart ?? departs.get(el) ?? '', quand: Date.now() });
}

/** Suit les saisies du document. Rend de quoi arrêter. */
export function suivreSaisies(racine = document) {
  racine.addEventListener('focusin', entrer, true);
  racine.addEventListener('input', ecrire, true);
  return () => {
    racine.removeEventListener('focusin', entrer, true);
    racine.removeEventListener('input', ecrire, true);
    ecrits.clear();
    travaillees.clear();
  };
}

// Une fenêtre ouverte avec un champ, ou déjà travaillée : à une étape suivante,
// le champ a pu quitter l'écran.
function fenetreDeSaisie(racine) {
  for (const fenetre of travaillees) {
    if (fenetre.isConnected) return true;
    travaillees.delete(fenetre);
  }
  for (const fenetre of racine.querySelectorAll(FENETRES)) {
    for (const champ of fenetre.querySelectorAll(CHAMPS)) if (estUneSaisie(champ)) return true;
  }
  return false;
}

/**
 * Âge, en millisecondes, de la saisie la plus récente encore ouverte ; null
 * quand il n'y a rien à perdre.
 *
 * @param {number} maintenant
 * @param {number} dernierToucher  une fenêtre ouverte ou un brouillon a l'âge
 *                                 du dernier geste
 */
export function ageSaisie(maintenant, dernierToucher, racine = document) {
  let age = null;
  for (const [el, { depart, quand }] of ecrits) {
    const texte = texteDe(el);
    // Champ parti de l'écran, vidé (message envoyé) ou remis comme avant.
    if (!el.isConnected || !texte.trim() || texte === depart) { ecrits.delete(el); continue; }
    age = age === null ? maintenant - quand : Math.min(age, maintenant - quand);
  }
  if (racine.querySelector(BROUILLON) || fenetreDeSaisie(racine)) {
    const geste = maintenant - dernierToucher;
    age = age === null ? geste : Math.min(age, geste);
  }
  return age === null ? null : Math.max(0, age);
}
