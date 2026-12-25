import { quandRetoursArrives } from '../../services/historyNav.js';
import { decouper, selecteurs } from './tutorielLogique.js';

// ─── Ce que le tutoriel lit et touche dans la page ──────────────────────────
// Trouver une cible à l'écran, l'attendre, l'amener en vue, mesurer ce qu'on en
// voit. Rien ici n'écrit dans un champ ni n'appelle la base : le seul geste est
// `toucher`, réservé aux boutons qui ouvrent ou ferment un écran.

const SORTIE_FENETRE = 1500; // garde : une fenêtre sort en 200 ms au plus

const visible = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1 && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
};

// La première cible visible, dans l'ordre des sélecteurs. Un module quitté
// reste monté mais n'a pas de surface : il ne compte pas.
export function trouver(cible) {
  for (const s of selecteurs(cible)) {
    const el = [...document.querySelectorAll(s)].find(visible);
    if (el) return el;
  }
  return null;
}

export const dormir = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

// Attend une cible, `delai` au plus. `encore()` faux : l'attente s'arrête.
export async function attendre(cible, delai, encore) {
  const fin = Date.now() + delai;
  for (;;) {
    const el = trouver(cible);
    if (el || !encore() || Date.now() >= fin) return el;
    await dormir(50);
  }
}

// Un toucher, puis le temps que le retour d'historique qu'il a pu lancer soit
// arrivé : deux écrans refermés l'un après l'autre se suivent proprement.
// Une fenêtre s'efface avant de partir (`Fenetre`, data-sortie) et ne lance son
// retour qu'ensuite : sans l'attendre, ce retour arriverait pendant l'étape
// suivante et fermerait le tutoriel, comme le retour de l'appareil.
export async function toucher(el) {
  const fenetre = el.closest('[data-fenetre]');
  el.click();
  await dormir(30);
  const fin = Date.now() + SORTIE_FENETRE;
  while (fenetre?.isConnected && fenetre.hasAttribute('data-sortie') && Date.now() < fin) await dormir(20);
  if (fenetre && !fenetre.isConnected) await dormir(30);
  await new Promise((ok) => { quandRetoursArrives(ok); });
}

const arrondir = (z) => ({ x: Math.round(z.x), y: Math.round(z.y), l: Math.round(z.l), h: Math.round(z.h) });
const boite = (r) => ({ x: r.left, y: r.top, l: r.width, h: r.height });
export const boiteDe = (el) => boite(el.getBoundingClientRect());

// Les ancêtres qui coupent la cible (une liste qui défile dans sa colonne) :
// la zone éclairée ne dépasse pas ce qu'on en voit. Rien au-dessus d'un élément
// fixe (une fenêtre) ne le coupe.
export function coupeurs(el) {
  const suite = [];
  let p = el;
  while (getComputedStyle(p).position !== 'fixed') {
    p = p.parentElement;
    if (!p || p === document.body) break;
    const s = getComputedStyle(p);
    if (/auto|scroll|hidden|clip/.test(`${s.overflowX} ${s.overflowY}`)) suite.push(p);
  }
  return suite;
}

const croiser = (a, b) => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, l: Math.min(a.x + a.l, b.x + b.l) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
};

export function zoneVisible(el, parents, vue) {
  const large = decouper(boiteDe(el), vue);
  const reste = large && parents.reduce((z, p) => croiser(z, boiteDe(p)), large);
  return reste && reste.l > 3 && reste.h > 3 ? arrondir(reste) : null;
}

// Au milieu de l'écran, ou par son début quand la cible est plus haute que lui.
// Une cible déjà entière à l'écran ne fait rien bouger.
export function amener(el, vue, reduit) {
  const b = boiteDe(el);
  const parents = coupeurs(el);
  const cadre = parents.reduce((z, p) => croiser(z, boiteDe(p)), vue);
  const entiere = b.x >= cadre.x - 1 && b.y >= cadre.y - 1 && b.x + b.l <= cadre.x + cadre.l + 1 && b.y + b.h <= cadre.y + cadre.h + 1;
  if (entiere) return parents;
  const grande = b.h > cadre.h * 0.7;
  try {
    el.scrollIntoView({ block: grande ? 'start' : 'center', inline: 'nearest', behavior: reduit ? 'auto' : 'smooth' });
  } catch { /* l'explication reste lisible sans la cible en vue */ }
  return parents;
}
