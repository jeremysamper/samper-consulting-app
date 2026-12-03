// Listes fermées de l'éditeur des devis v2 (plan du 01.12.2026, 2.2). Données
// seulement : ni React, ni réseau.
//
// FAMILLES : la famille d'un bloc ; ses lignes en héritent (categorieId lu
// par le moteur). Remplacées au lot 4 par les catégories de l'établissement.
// UNITES : liste fermée, extensible ici seulement.
// LIENS_QUANTITE : la quantité d'une ligne peut suivre un nombre de convives.

export const FAMILLES = [
  { id: 'restauration', label: 'Restauration' },
  { id: 'boissons', label: 'Boissons' },
  { id: 'privatisation', label: 'Privatisation' },
  { id: 'hebergement', label: 'Hébergement' },
  { id: 'organisation', label: 'Organisation' },
  { id: 'autre', label: 'Autre' },
];
export const FAMILLE_DEFAUT = 'autre';
export const libelleFamille = (id) => FAMILLES.find((f) => f.id === id)?.label || 'Autre';

export const UNITES = [
  { id: 'personne', label: 'personne' },
  { id: 'piece', label: 'pièce' },
  { id: 'heure', label: 'heure' },
  { id: 'nuit', label: 'nuit' },
  { id: 'chambre', label: 'chambre' },
  { id: 'bouteille', label: 'bouteille' },
  { id: 'forfait', label: 'forfait' },
  { id: 'jour', label: 'jour' },
];

export const CONVIVES = [
  { id: 'adultes', label: 'Adultes' },
  { id: 'enfants', label: 'Enfants' },
  { id: 'vegetariens', label: 'Végétariens' },
  { id: 'prestataires', label: 'Prestataires' },
  { id: 'heberges', label: 'Hébergés' },
];

// label : l'entrée de « Gérer » ; nom : la fin du nom accessible du champ
// (« Quantité liée aux adultes »), écrite en entier pour le glossaire.
export const LIENS_QUANTITE = [
  { id: 'adultes', label: 'Adultes', nom: 'Quantité liée aux adultes' },
  { id: 'enfants', label: 'Enfants', nom: 'Quantité liée aux enfants' },
  { id: 'total', label: 'Total', nom: 'Quantité liée au total' },
  { id: 'vegetariens', label: 'Végétariens', nom: 'Quantité liée aux végétariens' },
  { id: 'prestataires', label: 'Prestataires', nom: 'Quantité liée aux prestataires' },
  { id: 'heberges', label: 'Hébergés', nom: 'Quantité liée aux hébergés' },
];
