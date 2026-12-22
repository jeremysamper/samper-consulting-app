import React from 'react';
import { getBrowserWindow } from '../legacy/legacyApi.js';

// Largeurs de la barre des quatre espaces. Media queries seulement, jamais
// innerWidth (piège iPad décrit dans useIsMobile).
//   jusqu'à 1000 px      tiroir, la page garde toute la largeur
//   de 1001 à 1260 px    223 px
//   au-delà              242 px
//   repliée              78 px, à toute largeur de barre fixe
export const LARGEURS_BARRE = { pleine: 242, etroite: 223, repliee: 78 };

function useRequete(requete) {
  const abonner = React.useCallback((prevenir) => {
    const mq = getBrowserWindow()?.matchMedia?.(requete);
    if (!mq) return () => {};
    if (mq.addEventListener) {
      mq.addEventListener('change', prevenir);
      return () => mq.removeEventListener('change', prevenir);
    }
    mq.addListener(prevenir);
    return () => mq.removeListener(prevenir);
  }, [requete]);
  return React.useSyncExternalStore(abonner, () => Boolean(getBrowserWindow()?.matchMedia?.(requete).matches), () => false);
}

export function useBarreEspaces(depliee) {
  const tiroir = useRequete('(max-width: 1000px)');
  const etroite = useRequete('(max-width: 1260px)');
  // Le bandeau, le titre et les outils tiennent sur une ligne dès 900 px de
  // contenu ; en dessous, le bandeau passe sous le titre.
  const serre = useRequete('(max-width: 1122px)');
  const largeur = tiroir ? 0 : !depliee ? LARGEURS_BARRE.repliee : etroite ? LARGEURS_BARRE.etroite : LARGEURS_BARRE.pleine;
  return { tiroir, largeur, bandeauDessous: tiroir || (depliee && serre) };
}
