// Famille Groupes du catalogue des Statistiques : chaque mesure lit un
// chiffre rendu par serieGroupes (groupes/serieGroupes.js), la règle de la
// liste du mois du calendrier. Sans React ni service.
// Une tranche sans groupe vaut « n/a », jamais 0.

import { serieGroupes } from '../../groupes/serieGroupes.js';

const sauf = (p, f) => (p.vide ? null : f(p));

export const familleGroupes = {
  id: 'groupes',
  libelle: 'Groupes',
  journee: 'la date de l\'événement',
  calculer(donnees, tranches) {
    return serieGroupes(donnees.groupes, tranches);
  },
  mesures: [
    {
      id: 'groupes.groupes', libelle: 'Groupes reçus', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.groupes),
      phrase: 'Groupes au jour de l\'événement, sans les annulés.',
    },
    {
      id: 'groupes.convives', libelle: 'Convives des groupes', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.convives),
      phrase: 'Personnes annoncées par les groupes, sans les annulés.',
    },
    {
      id: 'groupes.annules', libelle: 'Groupes annulés', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.annules),
      phrase: 'Groupes annulés, à la date prévue de l\'événement.',
    },
  ],
};
