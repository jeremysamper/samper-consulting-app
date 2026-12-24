// Famille Inventaire du catalogue des Statistiques : chaque mesure lit un
// chiffre rendu par serieInventaire (inventaire/serieInventaire.js). Seuls les
// inventaires validés comptent, comme la variation de stock de la
// Comptabilité. Sans React ni service.
//
// La valeur du stock est un relevé : un pas vaut le stock connu à sa fin (le
// dernier inventaire validé de chaque périmètre), la période son dernier
// relevé. Manques et surplus ne sont plus des mesures (lot B de l'inventaire,
// 10.12.2026) : ils reposaient sur un stock attendu que l'app ne connaît pas,
// seul le dernier comptage. serieInventaire garde leurs calculs (lot C).

import { serieInventaire } from '../../inventaire/serieInventaire.js';

export const familleInventaire = {
  id: 'inventaire',
  libelle: 'Inventaire',
  journee: 'Le calcul retient la date de votre inventaire.',
  calculer(donnees, tranches) {
    return serieInventaire(donnees.inventaires, tranches);
  },
  mesures: [
    {
      id: 'inventaire.stock', libelle: 'Valeur du stock', unite: 'chf', nature: 'stock',
      valeur: (p) => p.stock,
      phrase: 'Par périmètre, prenez le dernier inventaire validé. Multipliez chaque quantité comptée par son prix unitaire.',
    },
    {
      id: 'inventaire.comptages', libelle: 'Inventaires validés', unite: 'nombre', nature: 'flux',
      valeur: (p) => (p.inventaires ? p.inventaires : null),
      phrase: 'Retrouvez tous vos inventaires validés, quel que soit leur périmètre.',
    },
  ],
};
