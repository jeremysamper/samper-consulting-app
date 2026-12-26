import { createContext, useContext } from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// Ce que la coque (AppLayout) partage avec les modules : le mode de
// présentation, la liste des modules visibles et leurs badges (useVisibleNav,
// la même source que la barre latérale), les espaces, les libellés
// personnalisés, la navigation et le compte.
//
//   {
//     mode,            'ordinateur' | 'tablette' | 'telephone'
//     visibleNav, badges,
//     espaces,         { menu, courant, pageLogo, departs } (useEspaces.js)
//     getLabelForModule(id, defaultLabel),
//     setPage(pageId),
//     etablissement,
//     etablissements,  ceux que la personne peut ouvrir ; setEtablissement(e)
//                      passe à l'un d'eux
//     pageAvant,       dernière page ouverte avant « Bugs et idées »
//     accountUser,     utilisateur affiché (surcharge locale après édition)
//     poserGestes(place, { lire }),  au téléphone, ce que le module range dans
//                      le « … » de la barre du haut (gestesCoque.js) ; rend de
//                      quoi le retirer. Absent ailleurs.
//   }
// ─────────────────────────────────────────────────────────────────────────────

const ShellContext = createContext(null);

export const ShellProvider = ShellContext.Provider;

export function useShell() {
  return useContext(ShellContext);
}
