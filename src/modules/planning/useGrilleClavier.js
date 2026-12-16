import { useCallback, useLayoutEffect, useRef } from 'react';
import { arretDeTabulation, cibleVoisine } from './grilleClavier.js';

// La grille du planning au clavier (lot B de l'audit du planning) : un seul
// arrêt de tabulation pour toute la grille, les flèches d'une commande à
// l'autre (grilleClavier.js), Début et Fin. Entrée et Espace restent aux
// commandes elles-mêmes (activable de ShiftCell.jsx, boutons, liens).
//
// L'arrêt de tabulation est le dernier élément touché ; à défaut, la première
// commande d'une case de jour (arretDeTabulation). Il est reposé après chaque
// rendu (une case neuve arrive avec tabIndex 0) et au clavier, sur l'état et
// non sur les seuls événements de focus, qu'un navigateur sans focus système
// n'envoie pas. Un arrêt posé au rendu ne vaut pas un toucher : sinon il
// restait sur la commande choisie avant l'arrivée d'une autre, plus haut, et
// la tabulation entrait dans la grille à un endroit qui dépendait de l'ordre
// des lectures.

const COMMANDES = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]';
const TOUCHES = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];

// Les commandes visibles de la grille et leur place { l, c, s } : ligne,
// colonne (rang de la case dans sa ligne), rang dans la case.
function relever(grille) {
  const items = [];
  const places = [];
  grille.querySelectorAll(':scope > [role="row"]').forEach((ligne, l) => {
    [...ligne.children].forEach((cellule, c) => {
      let s = 0;
      cellule.querySelectorAll(COMMANDES).forEach((el) => {
        if (!el.getClientRects().length || el.closest('[hidden], [inert]')) return;
        items.push(el);
        places.push({ l, c, s: s++ });
      });
    });
  });
  return { items, places };
}

export function useGrilleClavier(actif) {
  const ref = useRef(null);
  const courant = useRef(null);
  // Dernier élément touché au focus ou aux flèches ; jamais posé par un rendu.
  const touche = useRef(null);

  const poser = useCallback((el, items) => {
    courant.current = el;
    items.forEach((x) => {
      const v = x === el ? 0 : -1;
      if (x.tabIndex !== v) x.tabIndex = v;
    });
  }, []);

  // Après chaque rendu, sans dépendances : une commande neuve ne doit pas
  // devenir un second arrêt de tabulation.
  useLayoutEffect(() => {
    const grille = ref.current;
    if (!actif || !grille) return;
    const { items } = relever(grille);
    if (!items.length) return;
    const garde = arretDeTabulation(items, {
      touche: touche.current,
      focus: document.activeElement,
      enCase: (x) => !!x.closest('[role="gridcell"]'),
    });
    poser(garde, items);
  });

  const onFocus = useCallback((e) => {
    const grille = ref.current;
    if (!actif || !grille) return;
    if (e.target === courant.current) { touche.current = e.target; return; }
    const { items } = relever(grille);
    if (!items.includes(e.target)) return;
    touche.current = e.target;
    poser(e.target, items);
  }, [actif, poser]);

  const onKeyDown = useCallback((e) => {
    const grille = ref.current;
    if (!actif || !grille || !TOUCHES.includes(e.key) || e.altKey || e.metaKey || e.shiftKey) return;
    const { items, places } = relever(grille);
    const depuis = items.indexOf(e.target);
    if (depuis < 0) return;
    e.preventDefault();
    const i = cibleVoisine(places, depuis, e.key, e.ctrlKey);
    if (i < 0) return;
    touche.current = items[i];
    poser(items[i], items);
    items[i].focus();
  }, [actif, poser]);

  return { ref, onFocus, onKeyDown };
}
