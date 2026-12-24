// Familles de la branche Hôtel du catalogue des Statistiques : Hébergement
// (le registre du mois, sur tout pas), Demandes, Technique, Activités et
// Étages. Une famille par écran d'origine, chacune sous sa propre garde
// (D11). Chaque mesure lit un chiffre rendu par serieHotel
// (hebergement/serieHotel.js), dont statsPeriode est aussi le calcul du
// registre. Sans React ni service.
//
// Un jour sans séjour compte zéro nuitée (l'hôtel était vide) ; un quotient
// sans dénominateur vaut « n/a ».

import { serieHotel } from '../../hebergement/serieHotel.js';

export const familleHebergement = {
  id: 'hebergement',
  libelle: 'Hébergement',
  journee: 'Chaque nuit est comptée à la date où votre hôte la passe à l’hôtel.',
  calculer: serieHotel,
  mesures: [
    {
      id: 'hebergement.nuitees_chambres', libelle: 'Nuitées chambres', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.registre.nuiteesChambres,
      phrase: 'Retrouvez les nuits vendues pour les séjours en cours ou terminés.',
    },
    {
      id: 'hebergement.nuitees_personnes', libelle: 'Nuitées personnes', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.registre.nuiteesPersonnes,
      ventilations: [{ id: 'pays', libelle: 'Par pays de domicile', parts: (p) => p.registre.parPays.map((x) => ({ cle: x.pays, libelle: x.pays, donnee: x.pays !== 'Non renseigné', valeur: x.nuitees })) }],
      phrase: 'Une nuit par personne hébergée. La répartition par pays suit la statistique HESTA.',
    },
    {
      id: 'hebergement.arrivees', libelle: 'Arrivées', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.registre.arrivees,
      phrase: 'Vos séjours commencés sont comptés le jour de l’arrivée.',
    },
    {
      id: 'hebergement.occupation', libelle: 'Taux d’occupation des chambres', unite: 'pct', nature: 'taux',
      valeur: (p) => p.registre.tauxOccupation,
      phrase: 'Divisez le nombre de nuits vendues par le nombre de nuits disponibles.',
    },
    {
      id: 'hebergement.duree_moyenne', libelle: 'Durée moyenne de séjour', unite: 'nombre', nature: 'taux',
      valeur: (p) => p.registre.dureeMoyenne,
      phrase: 'Voyez combien de nuits vos hôtes restent en moyenne.',
    },
    {
      id: 'hebergement.prix_moyen', libelle: 'Prix moyen par nuitée', unite: 'chf', nature: 'taux',
      valeur: (p) => p.registre.prixMoyen,
      phrase: 'Divisez le montant des nuitées par le nombre de nuits vendues.',
    },
    {
      id: 'hebergement.ca_nuitees', libelle: 'Chiffre des nuitées', unite: 'chf', nature: 'flux',
      valeur: (p) => p.registre.caNuitees,
      phrase: 'Retrouvez les nuitées de vos notes de séjour à la date de chaque nuit.',
    },
    {
      id: 'hebergement.taxe_sejour', libelle: 'Taxe de séjour', unite: 'chf', nature: 'flux',
      valeur: (p) => p.registre.taxes.sejour,
      phrase: 'La taxe de séjour des notes est répartie selon la date de chaque nuit.',
    },
    {
      id: 'hebergement.taxe_hebergement', libelle: 'Taxe d\'hébergement', unite: 'chf', nature: 'flux',
      valeur: (p) => p.registre.taxes.hebergement,
      phrase: 'La taxe d’hébergement des notes est répartie selon la date de chaque nuit.',
    },
  ],
};

export const familleDemandes = {
  id: 'demandes',
  libelle: 'Demandes',
  journee: 'Jouanet retient la date de la demande, à l’heure de Zurich.',
  calculer: serieHotel,
  mesures: [
    {
      id: 'demandes.creees', libelle: 'Demandes créées', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.demandes.creees,
      phrase: 'Retrouvez les demandes entre pôles à la date où elles ont été créées.',
    },
    {
      id: 'demandes.faites', libelle: 'Demandes faites', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.demandes.faites,
      phrase: 'Chaque demande traitée compte le jour où elle est terminée.',
    },
    {
      id: 'demandes.delai', libelle: 'Délai de traitement d’une demande', unite: 'h', nature: 'taux',
      valeur: (p) => (p.demandes.nbDelais ? p.demandes.heuresTotal / p.demandes.nbDelais : null),
      phrase: 'Voyez combien d’heures s’écoulent en moyenne entre la création et la fin d’une demande.',
    },
  ],
};

export const familleTechnique = {
  id: 'technique',
  libelle: 'Technique',
  journee: 'Jouanet retient la date de fin de l’ordre de travail, à l’heure de Zurich.',
  calculer: serieHotel,
  mesures: [
    {
      id: 'technique.termines', libelle: 'Ordres de travail terminés', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.technique.termines,
      phrase: 'Chaque ordre de travail terminé compte à sa date de fin.',
    },
    {
      id: 'technique.minutes', libelle: 'Temps passé en technique', unite: 'min', nature: 'flux',
      valeur: (p) => p.technique.minutes,
      phrase: 'Retrouvez le total des minutes saisies sur les ordres de travail terminés.',
    },
    {
      id: 'technique.cout', libelle: 'Coût des ordres de travail', unite: 'chf', nature: 'flux',
      valeur: (p) => p.technique.cout,
      phrase: 'Retrouvez les coûts saisis sur les ordres de travail terminés.',
    },
  ],
};

export const familleActivites = {
  id: 'activites',
  libelle: 'Activités',
  journee: 'Le calcul retient la date de l’activité.',
  calculer: serieHotel,
  mesures: [
    {
      id: 'activites.inscrits', libelle: 'Personnes inscrites aux activités', unite: 'nombre', nature: 'flux',
      valeur: (p) => (p.activites.nombre ? p.activites.inscrits : null),
      phrase: 'Retrouvez les inscrits à la date de l’activité, après déduction des annulations.',
    },
    {
      id: 'activites.remplissage', libelle: 'Remplissage des activités', unite: 'pct', nature: 'taux',
      valeur: (p) => (p.activites.places ? p.activites.inscrits / p.activites.places : null),
      phrase: 'Divisez le nombre d’inscrits par le nombre de places prévues.',
    },
  ],
};

export const familleEtages = {
  id: 'etages',
  libelle: 'Étages',
  journee: 'Jouanet retient la date du passage, à l’heure de Zurich.',
  calculer: serieHotel,
  mesures: [
    {
      id: 'etages.chambres_faites', libelle: 'Chambres faites', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.chambresFaites,
      phrase: 'Voyez combien de chambres l’équipe de ménage a marquées comme « propre ».',
    },
    {
      id: 'etages.linge_sale', libelle: 'Linge sorti sale', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.linge.sale,
      phrase: 'Chaque pièce de linge sale sortie compte le jour de sa sortie.',
    },
    {
      id: 'etages.linge_propre', libelle: 'Linge rentré propre', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.linge.propre,
      phrase: 'Chaque pièce de linge propre rentrée compte le jour de son retour.',
    },
  ],
};
