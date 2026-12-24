import { NUMEROS_MENU, NUMERO_COMPLEMENTS, TYPES_GROUPE } from '../typesGroupe.js';

// Les menus à proposer pour un type de groupe : les siens, puis ceux des autres
// types, rangés par type. Un menu sans plat ni prix n'est proposé qu'à son type.
//
// `choisi` : un groupe déjà confirmé ({ menuNumero, menuType }). Son menu est
// toujours dans la liste, même effacé depuis, et une maison qui n'a composé aucun
// menu choisit parmi leurs numéros.
const nu = (numero) => ({ numero, nom: '', prixPax: null, lignes: [] });

export function choixDesMenus(menus, type, choisi = null) {
  if (!type) return { siens: [], autres: [], parType: [] };
  const composes = (menus || []).filter((m) => m.numero !== NUMERO_COMPLEMENTS);
  let siens = composes.filter((m) => m.typeGroupe === type);
  const autres = composes.filter((m) => m.typeGroupe !== type && (m.lignes?.length || m.prixPax != null));
  if (choisi) {
    if (!siens.length && !autres.length) siens = NUMEROS_MENU.map(nu);
    if (choisi.menuNumero && !choisi.menuType && !siens.some((m) => m.numero === choisi.menuNumero)) siens = [...siens, nu(choisi.menuNumero)];
  }
  const parType = TYPES_GROUPE.map((t) => ({ type: t.id, menus: autres.filter((m) => m.typeGroupe === t.id) })).filter((x) => x.menus.length);
  return { siens, autres, parType };
}
