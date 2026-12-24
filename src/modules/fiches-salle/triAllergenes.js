import { partitionAllergenes } from '../../utils/allergenes.js';

// ─────────────────────────────────────────────────────────────
// « Mon client ne peut pas manger… » : les fiches salle triées selon les
// allergènes choisis dans le damier. Util pur, testé par
// triAllergenes.test.mjs.
//   non      : la fiche déclare au moins un des allergènes choisis ;
//   aVerifier: rien n'est déclaré, ou une valeur libre que l'app ne sait pas
//              lire. Le silence d'une fiche n'est jamais lu comme « sans » ;
//   sans     : la fiche déclare ses allergènes, aucun n'est choisi.
// allergenesDe(fiche) rend la liste affichée partout ailleurs (union des
// recettes du plat et de la fiche).
// ─────────────────────────────────────────────────────────────
export function trierParAllergenes(fiches, choisis, allergenesDe) {
  const voulus = new Set(choisis || []);
  const tri = { non: [], sans: [], aVerifier: [] };
  (fiches || []).forEach((fiche) => {
    const { valides, inconnus } = partitionAllergenes(allergenesDe(fiche));
    if (valides.some((id) => voulus.has(id))) tri.non.push(fiche);
    else if (!valides.length || inconnus.length) tri.aVerifier.push(fiche);
    else tri.sans.push(fiche);
  });
  return tri;
}

// Les allergènes choisis que déclare une fiche, pour son bandeau d'alerte.
export const allergenesEnCause = (ids, choisis) => {
  const { valides } = partitionAllergenes(ids);
  return (choisis || []).filter((id) => valides.includes(id));
};
