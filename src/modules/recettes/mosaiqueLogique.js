// ─────────────────────────────────────────────────────────────
// Mosaïque des plats d'une carte (Cartes & Recettes), util pur testé par
// mosaiqueLogique.test.mjs : combien de colonnes pour tant de plats. Toutes
// les tuiles d'une page ont la même largeur, donc toutes les photos le même
// format et tous les bords le même alignement ; la grille s'arrête où la carte
// s'arrête.
// ─────────────────────────────────────────────────────────────

const LARGEUR_TUILE = 216;
const COLONNES_MAX = 6;

// Ce que la largeur de la page permet.
export const colonnesPossibles = (largeur) => {
  const l = Number(largeur) || 0;
  return l < 340 ? 1 : Math.max(2, Math.min(COLONNES_MAX, Math.floor(l / LARGEUR_TUILE)));
};

// Ce qu'une catégorie en prend quand elle est seule à l'écran : deux rangées
// dès quatre plats. Peu de plats, de grandes tuiles ; huit plats font quatre
// colonnes pleines, pas cinq et un trou.
export const colonnesPour = (nombre, possibles) => Math.min(possibles, nombre < 4 ? Math.max(2, nombre) : Math.ceil(nombre / 2));
