import { basculeEspaces } from '../utils/espaces.js';
import { pageAccueil } from '../modules/moduleConfig.js';
import { readJson } from '../utils/storage.js';

// Les quatre espaces sont-ils allumés pour un établissement ? La réponse sert
// aussi hors de la coque (App.jsx, écrans de refus), avant que le menu soit
// relu : la dernière valeur lue sur ce poste (useMenuConfig l'y garde).
const connus = new Map(); // etabId -> boolean

export function retenirEspacesActifs(etabId, menuBrut) {
  if (etabId) connus.set(etabId, basculeEspaces(menuBrut));
}

export function espacesActifsPour(etabId) {
  if (!etabId) return false;
  if (!connus.has(etabId)) connus.set(etabId, basculeEspaces(readJson(`sc_menu_maison:${etabId}`, null)));
  return connus.get(etabId);
}

// La page d'accueil d'une personne. Avec les espaces, la page « accueil » : la
// coque la remplace aussitôt par l'accueil de l'espace de départ
// (useVisibleNav), qu'elle seule sait choisir.
export function pageAccueilDe(etablissement, permissions, shellMode) {
  return espacesActifsPour(etablissement?.id) ? 'accueil' : pageAccueil(etablissement, permissions, shellMode);
}
