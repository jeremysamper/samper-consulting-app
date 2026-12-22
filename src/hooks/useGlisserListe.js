import React from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// Glisser une ligne d'une liste à groupes (menu, espaces), en Pointer Events :
// pas d'API HTML5, morte au doigt. Les écouteurs sont posés dans le
// pointerdown, la place de dépôt est portée par le geste.
//
//   listeRef      le conteneur ; chaque ligne porte data-item-id (sa clé, unique
//                 dans la liste) et data-group-index, chaque tête de groupe
//                 data-group-header et data-group-index
//   nbGroupes     le nombre de groupes
//   onDeposer     (cle, { g, i }) : la ligne se pose dans le groupe g à la place
//                 i, comptée sans elle
// Rend { dragId, slot, onPoigneeDown }. Groupes en colonnes : la colonne sous le
// doigt l'emporte.
// ─────────────────────────────────────────────────────────────────────────────

// Premier ancêtre qui défile (la page des réglages, ou la page elle-même).
function ancetreDefilant(el) {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return document.scrollingElement || document.documentElement;
}

export default function useGlisserListe({ listeRef, nbGroupes, onDeposer }) {
  const [dragId, setDragId] = React.useState(null);
  const [slot, setSlot] = React.useState(null); // { g, i } place de dépôt

  // Places de dépôt : avant chaque ligne et en fin de groupe.
  const calculerSlot = (clientX, clientY, idTenu) => {
    const racine = listeRef.current;
    if (!racine) return null;
    let mieux = null;
    for (let g = 0; g < nbGroupes; g += 1) {
      const lignes = [...racine.querySelectorAll(`[data-group-index="${g}"][data-item-id]`)].filter((r) => r.dataset.itemId !== idTenu);
      const tete = racine.querySelector(`[data-group-index="${g}"][data-group-header]`)?.getBoundingClientRect();
      if (tete) {
        const ys = lignes.map((r) => r.getBoundingClientRect().top);
        ys.push(lignes.length ? lignes[lignes.length - 1].getBoundingClientRect().bottom : tete.bottom);
        const ecart = Math.max(0, tete.left - clientX, clientX - tete.right);
        ys.forEach((y, i) => {
          const d = Math.abs(y - clientY) + ecart * 1000;
          if (!mieux || d < mieux.d) mieux = { g, i, d };
        });
      }
    }
    return mieux && { g: mieux.g, i: mieux.i };
  };

  const onPoigneeDown = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const pointerId = e.pointerId;
    const defilant = ancetreDefilant(listeRef.current);
    let courant = null;
    let dernierY = e.clientY;
    let raf = null;
    setDragId(id);

    const defiler = () => {
      const r = defilant === document.scrollingElement || defilant === document.documentElement
        ? { top: 0, bottom: window.innerHeight }
        : defilant.getBoundingClientRect();
      if (dernierY < r.top + 48) defilant.scrollTop -= 10;
      else if (dernierY > r.bottom - 48) defilant.scrollTop += 10;
      raf = requestAnimationFrame(defiler);
    };
    raf = requestAnimationFrame(defiler);

    const bouge = (ev) => {
      if (ev.pointerId !== pointerId) return;
      dernierY = ev.clientY;
      courant = calculerSlot(ev.clientX, ev.clientY, id);
      setSlot(courant);
    };
    const lache = (ev) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', bouge);
      window.removeEventListener('pointerup', lache);
      window.removeEventListener('pointercancel', lache);
      if (raf) cancelAnimationFrame(raf);
      if (courant && ev.type === 'pointerup') onDeposer(id, courant);
      setDragId(null);
      setSlot(null);
    };
    window.addEventListener('pointermove', bouge);
    window.addEventListener('pointerup', lache);
    window.addEventListener('pointercancel', lache);
  };

  return { dragId, slot, onPoigneeDown };
}
