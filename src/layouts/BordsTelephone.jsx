import React from 'react';
import { createPortal } from 'react-dom';
import { useShell } from './ShellContext.js';
import { usePageActive } from '../components/parcours/pageActive.js';
import '../components/nav/espaces.css';

// ─── Les deux bords du téléphone, prêtés au module ouvert ───────────────────
// « Tout sous le pouce », choisi par Jérémy le 22.12.2026. Au téléphone, les
// espaces sont en bas de l'écran (CoqueEspaces). Un module peut alors :
//   useTeteModule(voulue)  mettre sa propre tête à la place de la barre du
//                          haut ; les messages et les alertes restent à un
//                          toucher, sur l'accueil de l'espace
//   <PiedModule>           poser sa barre d'action à la place des espaces, le
//                          temps d'une tâche (portions et étiquette d'une
//                          recette)
// Un module gardé monté derrière un autre ne demande rien : seule la page à
// l'écran est servie. Hors de cette coque, la barre du haut reste et la barre
// d'action se pose au bas de la page.

export function useTeteModule(voulue) {
  const demander = useShell()?.setTeteModule;
  const active = usePageActive();
  const oui = Boolean(voulue && active);
  React.useLayoutEffect(() => {
    if (!demander || !oui) return undefined;
    demander(true);
    return () => demander(false);
  }, [demander, oui]);
}

export function PiedModule({ children }) {
  const hote = useShell()?.hotePied;
  const active = usePageActive();
  if (!hote) return <div className="sc-pied-module" data-ici="">{children}</div>;
  return active ? createPortal(children, hote) : null;
}
