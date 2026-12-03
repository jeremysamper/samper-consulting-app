import { CATEGORIES_DEPART } from './catalogueDepart.js';

// ═══════════════════════════════════════════════════════════════════════════
// Modèle de devis intégré pour un mariage (lot 6, D10) : des blocs vides, un
// par moment de la journée, chacun rattaché à une catégorie de
// l'établissement. Une catégorie qui manque est créée au premier usage, sous
// le nom et la famille du catalogue de départ (catalogueDepart.js). Aucune
// ligne, aucun prix, aucun taux : l'établissement remplit, avec le même
// éditeur que pour tout devis. Fonctions pures, sans React ni réseau.
// ═══════════════════════════════════════════════════════════════════════════

export const ID_MODELE_MARIAGE = 'integre-mariage';

// [titre du bloc, clé de la catégorie de départ]
export const MOMENTS_MARIAGE = Object.freeze([
  ["Vin d'honneur", 'restauration'],
  ['Repas', 'restauration'],
  ['Boissons', 'boissons'],
  ['Soirée', 'privatisation'],
  ['Nuit', 'restauration'],
  ['Lendemain', 'restauration'],
  ['Hébergement', 'hebergement'],
  ['Organisation', 'organisation'],
]);

const cleNom = (n) => String(n || '').trim().toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Catégories du modèle : celles de l'établissement qui portent le nom et la
 * famille d'une catégorie de départ (actives d'abord), et celles à créer.
 * Sans liste lue (null), rien n'est créé : chaque bloc garde sa famille.
 * Rend { ids: { cle: id }, aCreer: [{ cle, famille, nom, ordre }] }.
 */
export function planCategoriesMariage(categories) {
  const cles = [...new Set(MOMENTS_MARIAGE.map(([, cle]) => cle))];
  if (!Array.isArray(categories)) return { ids: {}, aCreer: [] };
  const existantes = categories.filter(Boolean);
  const ordreMax = existantes.reduce((m, c) => Math.max(m, Number(c.ordre) || 0), 0);
  const ids = {};
  const aCreer = [];
  cles.forEach((cle) => {
    const depart = CATEGORIES_DEPART.find((c) => c.cle === cle);
    const memes = existantes.filter((e) => e.famille === depart.famille && cleNom(e.nom) === cleNom(depart.nom));
    const trouvee = memes.find((e) => e.actif !== false) || memes[0];
    if (trouvee) ids[cle] = trouvee.id;
    else aCreer.push({ cle, famille: depart.famille, nom: depart.nom, ordre: ordreMax + aCreer.length + 1 });
  });
  return { ids, aCreer };
}

/**
 * Le modèle, au format d'un modèle de l'établissement (appliquerModele). Une
 * clé sans id garde l'id de sa famille, que l'éditeur sait nommer. Aucun mode
 * de prix : le devis garde le sien.
 */
export function modeleMariage(ids = {}) {
  return {
    id: ID_MODELE_MARIAGE,
    nom: 'Mariage, un bloc par moment',
    typeGroupe: 'mariage',
    actif: true,
    contenu: {
      v: 2,
      blocs: MOMENTS_MARIAGE.map(([titre, cle], i) => ({
        id: `mariage-${i + 1}`,
        type: 'lignes',
        titre,
        categorieId: ids[cle] || CATEGORIES_DEPART.find((c) => c.cle === cle).famille,
        lignes: [],
      })),
      remiseGlobale: null,
    },
  };
}
