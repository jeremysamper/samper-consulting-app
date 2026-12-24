// ─── L'ouverture d'une fiche salle : la vague ───────────────────────────────
// Toucher un plat lance une vague à la hauteur du doigt, vers le haut et vers
// le bas. À chaque hauteur, ce qu'on lisait part au moment même où la neuve
// arrive : même départ, même durée, même courbe, même distance. Une seule
// horloge : ni vide, ni deux textes l'un sur l'autre. Ce qui ne change pas
// d'une fiche à l'autre reste en place. Refermer joue la même vague dans
// l'autre sens.
//
// Deux temps, autour du rendu de React :
//   avant(geste, cadre) : au toucher, avant le changement. Relève la hauteur du
//                         doigt et garde une copie de ce qu'on voyait.
//   apres()             : dès que la neuve est dans la page. Pose la copie,
//                         joue, puis retire tout.
//
// Les règles du socle (src/utils/mouvement.js) : la position et l'opacité
// bougent ; rien n'attend la fin du mouvement, un toucher pendant l'ouverture
// en commence une autre ; animations réduites : rien ne joue ; un délai de
// garde retire la copie quoi qu'il arrive.
import { mouvementReduit, reglages } from '../../utils/mouvement.js';

// Deux éléments à la même hauteur, à un rang près, partent ensemble.
const RANG = 48;
const RANGS_MAX = 12;

let releve = null;
let enCours = null;

const boite = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, l: r.width, h: r.height };
};

// La part d'une boîte qui tient dans l'écran.
const aLEcran = (b) => {
  const x = Math.max(0, b.x);
  const y = Math.max(0, b.y);
  return { x, y, l: Math.min(window.innerWidth, b.x + b.l) - x, h: Math.min(window.innerHeight, b.y + b.h) - y };
};

const poser = (el, { x, y, l, h }, repere) => {
  Object.assign(el.style, { left: `${x - repere.x}px`, top: `${y - repere.y}px`, width: `${l}px`, height: `${h}px` });
  return el;
};

const element = (classe) => {
  const el = document.createElement('div');
  el.className = classe;
  el.setAttribute('aria-hidden', 'true');
  return el;
};

// Ce qui défile autour d'un cadre qui ne défile pas lui-même.
function defileur(el) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document.scrollingElement;
}

// ── Avant ──
export function avant(geste, cadre) {
  releve = null;
  enCours?.();
  if (!cadre || typeof cadre.animate !== 'function' || mouvementReduit()) return;
  try {
    const cible = geste?.cible?.isConnected ? geste.cible : null;
    const seul = !/(auto|scroll)/.test(getComputedStyle(cadre).overflowY);
    const vue = aLEcran(boite(seul ? defileur(cadre) : cadre));
    const clone = cadre.cloneNode(true);
    clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    clone.querySelectorAll('img').forEach((n) => { n.decoding = 'sync'; });
    clone.inert = true;
    // Déjà dans la langue de l'écran : le traducteur la prendrait pour du français.
    clone.setAttribute('data-no-translate', '');
    const ligne = cible && boite(cible);
    releve = {
      cadre, clone, seul, vue,
      place: boite(cadre),
      defile: cadre.scrollTop,
      // Au clavier, la hauteur de la ligne elle-même.
      y0: (geste?.y || (ligne && ligne.y + ligne.h / 2)) || vue.y,
    };
  } catch {
    releve = null;
  }
}

// ── Après ──
export function apres({ fermeture = false } = {}) {
  const r = releve;
  releve = null;
  if (!r || !r.cadre.isConnected) return;
  const animations = [];
  const parent = r.cadre.parentElement;
  // Refermée, la fiche s'en va par-dessus la liste revenue à sa place.
  const scene = element(`fs-scene${fermeture ? ' fs-scene--dessus' : ''}`);
  let fini = false;
  const retirer = () => {
    if (fini) return;
    fini = true;
    if (enCours === retirer) enCours = null;
    animations.forEach((a) => a.cancel());
    scene.remove();
    r.cadre.removeAttribute('data-ouverture');
  };
  enCours = retirer;
  try {
    // La scène couvre l'écran de travail ; la copie y reprend sa place.
    const zone = r.seul ? r.vue : boite(parent);
    poser(scene, zone, boite(parent));
    const copie = poser(element('fs-copie'), r.vue, zone);
    if (r.seul) Object.assign(r.clone.style, { position: 'absolute', left: `${r.place.x - r.vue.x}px`, top: `${r.place.y - r.vue.y}px`, width: `${r.place.l}px`, height: `${r.place.h}px`, margin: '0' });
    else Object.assign(r.clone.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
    copie.append(r.clone);
    scene.append(copie);
    r.cadre.setAttribute('data-ouverture', '');
    parent.append(scene);
    if (!r.seul) r.clone.scrollTop = r.defile;

    const fin = vague({ ...r, copie, sens: fermeture ? -1 : 1, jouer: (el, images, temps) => animations.push(el.animate(images, temps)) });
    setTimeout(retirer, fin + 400);
    Promise.allSettled(animations.map((a) => a.finished)).then(retirer);
  } catch {
    retirer();
  }
}

// Ce qui se découpe en morceaux ; tout le reste part d'un bloc.
const CONTENANTS = [
  '.fs-fiche', '.fs-nom', '.fs-corps', '.fs-corps section', '.fs-corps ul', '.fs-corps dl', '.fs-famille',
  '.fs-repos', '.fs-repos-tete', '.al', '.al-damier', '.fs-ecran', '.fs-liste',
  '.cf-page', '.fs-volet', '.cf-colonnes', '.cf-panneau', '.cf-groupe', '.cf-pistes', '.cf-pistes > :not(.cf-fiche)', '.cf-liste',
].join(',');

// Les morceaux visibles d'un écran, dans l'ordre de lecture.
function morceaux(racine, vue) {
  const eclater = (el) => (el.matches(CONTENANTS) ? [...el.children].flatMap(eclater) : [el]);
  return eclater(racine).map((el) => ({ el, b: boite(el) })).filter(({ b }) => b.h > 0 && b.l > 0 && b.y < vue.y + vue.h && b.y + b.h > vue.y);
}

function vague({ cadre, clone, copie, vue, y0, sens, jouer }) {
  const m = reglages(cadre);
  const duree = m.d3 * 1.15;
  const pas = m.d1 / 9;
  const loin = m.trajet * 2.5 * sens;
  // Un grand bloc (photo) attend que la vague soit presque à son milieu.
  const distance = (b) => Math.max(0, Math.abs(b.y + b.h / 2 - y0) - Math.min(b.h / 2, 40));
  const delai = (b) => Math.min(RANGS_MAX, Math.round(distance(b) / RANG)) * pas;
  // Ce qui touche les deux bords (photo, bande) change sur place : en glissant,
  // il laisserait un vide au bord.
  const trajet = (b, x) => (b.l >= vue.l - 2 ? {} : { transform: `translateX(${x}px)` });
  const temps = (b, fill) => ({ duration: duree, delay: delai(b), easing: m.ample, fill });
  // Un plat atténué dans la liste garde son atténuation ; une photo pas encore
  // lue vaut 0, elle arrive comme le reste.
  const pleine = (el) => Number(getComputedStyle(el).opacity) || 1;

  // Les aplats de l'ancienne (la colonne blanche de la carte) s'effacent sous
  // ses morceaux, le temps de la vague entière.
  const fin = duree + RANGS_MAX * pas;
  const aplats = [clone, ...clone.querySelectorAll('.cf-panneau')].map((el) => ({ el, b: boite(el), fond: getComputedStyle(el).backgroundColor }))
    .filter(({ fond }) => !/^(transparent|rgba\(.*, 0\))$/.test(fond));
  aplats.forEach(({ el, b, fond }) => {
    const aplat = poser(element('fs-aplat'), b, vue);
    aplat.style.background = fond;
    clone.before(aplat);
    el.style.background = 'none';
    jouer(aplat, [{ opacity: 1 }, { opacity: 0 }], { duration: fin * 0.7, easing: 'linear', fill: 'both' });
  });

  const memeBoite = (a, b) => ['x', 'y', 'l', 'h'].every((k) => Math.abs(a[k] - b[k]) < 1);
  let partants = morceaux(clone, vue);
  const arrivants = morceaux(cadre, vue).filter((n) => {
    const meme = partants.find((p) => memeBoite(p.b, n.b) && p.el.isEqualNode(n.el));
    if (!meme) return true;
    meme.el.style.visibility = 'hidden';
    partants = partants.filter((p) => p !== meme);
    return false;
  });
  partants.forEach(({ el, b }) => jouer(el, [{ opacity: pleine(el), ...trajet(b, 0) }, { opacity: 0, offset: 0.42 }, { opacity: 0, ...trajet(b, loin) }], temps(b, 'both')));
  arrivants.forEach(({ el, b }) => jouer(el, [{ opacity: 0, ...trajet(b, -loin) }, { opacity: 0, offset: 0.26 }, { opacity: pleine(el), offset: 0.88 }, { opacity: pleine(el), ...trajet(b, 0) }], temps(b, 'backwards')));
  return fin;
}
