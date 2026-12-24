import React from 'react';
import { usePageActive } from '../components/parcours/pageActive.js';
import { useShell } from './ShellContext.js';

// Au téléphone, un seul « … » par écran : celui de la barre du haut. Le module
// ouvert y range ses gestes rares (place 'gestes', GestesTete.jsx) et ses
// réglages (place 'regler', BoutonRegler.jsx) ; la coque les montre en premier,
// avant les siens (MenuAffichage.jsx).
//   gestes : [{ titre, Icone?, onClick, disabled?, danger? } | null]
// Rend vrai quand la coque les prend : le module n'affiche alors rien à cette
// place. Faux à la tablette, à l'ordinateur, en plein écran et sous une tête de
// module (BordsTelephone.jsx).
//
// La liste est lue à l'ouverture du menu, jamais recopiée : ses gestes sont
// ceux du dernier rendu. Un module gardé monté derrière un autre se retire.
export function useGestesCoque(place, gestes) {
  const poser = useShell()?.poserGestes || null;
  const active = usePageActive();
  const derniers = React.useRef(gestes);
  React.useEffect(() => { derniers.current = gestes; });
  const presents = Boolean(gestes?.some(Boolean));
  React.useEffect(() => {
    if (!poser || !active || !presents) return undefined;
    return poser(place, { lire: () => (derniers.current || []).filter(Boolean) });
  }, [poser, active, presents, place]);
  return Boolean(poser);
}
