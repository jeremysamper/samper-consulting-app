import { useCallback, useRef, useState } from 'react';

// Largeur d'un élément, suivie par ResizeObserver. Ref en CALLBACK et non en
// objet : le calendrier est démonté quand on passe sur l'onglet Menus, et un
// effet à dépendances vides continuerait d'observer l'ancien nœud détaché -
// la densité des cases restait figée après un aller-retour puis une rotation.
export function useLargeur() {
  const [largeur, setLargeur] = useState(0);
  const observateur = useRef(null);
  const ref = useCallback((el) => {
    if (observateur.current) { observateur.current.disconnect(); observateur.current = null; }
    if (!el) return;
    const initiale = el.getBoundingClientRect().width;
    if (initiale > 0) setLargeur(initiale);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      // Module gardé monté en arrière-plan (display:none) : largeur 0, ignorée.
      if (w > 0) setLargeur(w);
    });
    ro.observe(el);
    observateur.current = ro;
  }, []);
  return [ref, largeur];
}
