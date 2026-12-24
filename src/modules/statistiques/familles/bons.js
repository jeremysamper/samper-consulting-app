// Famille Bons cadeaux du catalogue des Statistiques (06.12.2026) : le
// registre des bons d'une maison qui encaisse sur sa propre caisse (module
// Bons cadeaux, Caisse Jouanet non active). Aucune règle de calcul ici :
// chaque pas lit bonsCadeaux (calculRapports.js), la fonction des Rapports de
// la caisse, sur le registre lu par listMouvementsRapport, où une ligne hors
// caisse compte au jour de Zurich de sa date. Une maison qui a la Caisse garde
// les mesures caisse.bons_* de la famille Caisse. Sans React ni service.

import { bonsCadeaux } from '../../caisse/rapports/calculRapports.js';

// Un pas sans mouvement de bon vaut « n/a » pour un flux, jamais 0.
const flux = (p, f) => (!p.bons || !p.bons.mouvements ? null : f(p.bons));

export const familleBons = {
  id: 'bons',
  libelle: 'Bons cadeaux',
  journee: 'Chaque vente, débit ou remboursement compte le jour où il a lieu.',
  calculer(donnees, tranches) {
    return (tranches || []).map((t) => {
      const b = bonsCadeaux(donnees?.mouvements, t, donnees?.jour_courant || null);
      return { debut: t.debut, fin: t.fin, vide: !b || !b.mouvements, bons: b };
    });
  },
  mesures: [
    {
      id: 'bons.vendus', libelle: 'Bons cadeaux vendus', unite: 'chf', nature: 'flux',
      valeur: (p) => flux(p, (b) => b.vendus.montant),
      phrase: "Retrouvez la valeur des bons vendus à la date de vente. Ce montant n’entre pas dans votre chiffre d’affaires.",
    },
    {
      id: 'bons.vendus_nombre', libelle: 'Nombre de bons cadeaux vendus', unite: 'nombre', nature: 'flux',
      valeur: (p) => flux(p, (b) => b.vendus.nombre),
      phrase: 'Chaque bon vendu compte à la date de sa vente.',
    },
    {
      id: 'bons.debites', libelle: 'Bons cadeaux débités', unite: 'chf', nature: 'flux',
      valeur: (p) => flux(p, (b) => b.depenses),
      phrase: 'Retrouvez les montants réglés avec des bons, une fois les annulations déduites.',
    },
    {
      id: 'bons.rembourses', libelle: 'Bons cadeaux remboursés', unite: 'chf', nature: 'flux',
      valeur: (p) => flux(p, (b) => b.rendus.montant),
      phrase: "Vous retrouvez les bons remboursés avant utilisation à la date du remboursement.",
    },
    {
      id: 'bons.circulation', libelle: 'Bons cadeaux en circulation', unite: 'chf', nature: 'stock',
      valeur: (p) => (p.bons ? p.bons.circulation : null),
      phrase: 'Voyez combien vos clients peuvent encore dépenser avec leurs bons à la fin de la période.',
    },
  ],
};
