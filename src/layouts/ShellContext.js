import { createContext, useContext } from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// Ce que la coque (AppLayout) partage avec la page d'accueil tactile : le mode
// de présentation, la liste des modules visibles et leurs badges
// (useVisibleNav, la même source que la barre latérale), les libellés
// personnalisés, la navigation et le compte.
//
//   {
//     mode,            'ordinateur' | 'tablette' | 'telephone'
//     visibleNav, menu ({ tete, categories }), badges,
//     categorieOuverte, basculerCategorie(id),
//     getLabelForModule(id, defaultLabel),
//     setPage(pageId),
//     etablissement, etabs,
//     accountUser,     utilisateur affiché (surcharge locale après édition)
//     openAccount(),   ouvre la fenêtre « Mon compte »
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
