// Catalogue de départ des devis (lot 4, D8), d'après le cahier des charges de
// Jérémy : cinq catégories et leurs prestations. Données seulement : ni
// React, ni réseau.
//
// Aucun prix et aucun taux : l'établissement complète. Une unité de la liste
// fermée (UNITES) pour chaque prestation, un lien de quantité seulement quand
// il va de soi (LIENS_QUANTITE). La taxe de séjour est une taxe : elle ne
// porte jamais de TVA.
//
// « Créer le catalogue de départ » (réglages) crée ces lignes ; une catégorie
// déjà présente sous le même nom et la même famille est reprise, pas doublée.

export const CATEGORIES_DEPART = Object.freeze([
  { cle: 'restauration', famille: 'restauration', nom: 'Restauration' },
  { cle: 'boissons', famille: 'boissons', nom: 'Boissons' },
  { cle: 'privatisation', famille: 'privatisation', nom: 'Privatisation' },
  { cle: 'hebergement', famille: 'hebergement', nom: 'Hébergement' },
  { cle: 'organisation', famille: 'organisation', nom: 'Organisation et logistique' },
]);

// [catégorie, nom, unité, lien de quantité, genre]
const LISTE = [
  ['restauration', "Vin d'honneur", 'personne', 'adultes'],
  ['restauration', 'Cocktail apéritif', 'personne', 'adultes'],
  ['restauration', 'Amuse-bouches', 'personne', 'adultes'],
  ['restauration', 'Menu mariage', 'personne', 'adultes'],
  ['restauration', 'Buffet', 'personne', 'adultes'],
  ['restauration', 'Repas enfants', 'personne', 'enfants'],
  ['restauration', 'Repas prestataires', 'personne', 'prestataires'],
  ['restauration', 'Brunch du lendemain', 'personne', null],
  ['restauration', 'Collation de nuit', 'personne', 'adultes'],
  ['restauration', 'Gâteau de mariage', 'personne', 'total'],
  ['restauration', 'Suppléments du menu', 'personne', null],

  ['boissons', 'Forfait boissons', 'personne', 'adultes'],
  ['boissons', 'Accords mets et vins', 'personne', 'adultes'],
  ['boissons', 'Vin à la bouteille', 'bouteille', null],
  ['boissons', 'Champagne', 'bouteille', null],
  ['boissons', 'Open bar', 'personne', 'adultes'],
  ['boissons', 'Cocktails', 'piece', null],
  ['boissons', 'Boissons sans alcool', 'personne', 'total'],
  ['boissons', 'Droit de bouchon', 'bouteille', null],
  ['boissons', 'Forfait bar', 'forfait', null],

  ['privatisation', 'Privatisation du restaurant', 'forfait', null],
  ['privatisation', "Privatisation d'une salle", 'forfait', null],
  ['privatisation', 'Privatisation de la terrasse', 'forfait', null],
  ['privatisation', "Privatisation de l'établissement", 'forfait', null],
  ['privatisation', 'Frais de mise à disposition', 'forfait', null],
  ['privatisation', 'Prolongation horaire', 'heure', null],
  ['privatisation', 'Supplément horaire', 'heure', null],
  ['privatisation', 'Location de salle', 'forfait', null],

  ['hebergement', 'Chambre individuelle', 'nuit', null],
  ['hebergement', 'Chambre double', 'nuit', null],
  ['hebergement', 'Nuitée en suite', 'nuit', null],
  ['hebergement', 'Nuitée supplémentaire', 'nuit', null],
  ['hebergement', 'Petit-déjeuner', 'personne', 'heberges'],
  ['hebergement', 'Forfait hébergement', 'forfait', null],
  ['hebergement', 'Taxe de séjour', 'nuit', 'heberges', 'taxe'],

  ['organisation', "Coordination de l'événement", 'forfait', null],
  ['organisation', 'Organisation du mariage', 'forfait', null],
  ['organisation', 'Installation et démontage', 'forfait', null],
  ['organisation', 'Mise en place spécifique', 'forfait', null],
  ['organisation', 'Location de mobilier', 'forfait', null],
  ['organisation', 'Décoration', 'forfait', null],
  ['organisation', 'Matériel audiovisuel', 'forfait', null],
  ['organisation', 'Sonorisation', 'forfait', null],
  ['organisation', 'Éclairage', 'forfait', null],
  ['organisation', 'Transport', 'forfait', null],
  ['organisation', 'Nettoyage', 'forfait', null],
  ['organisation', 'Personnel supplémentaire', 'heure', null],
  ['organisation', 'Heures supplémentaires', 'heure', null],
  ['organisation', 'Forfait mariage', 'forfait', null],
  ['organisation', 'Installation événementielle', 'forfait', null],
];

export const PRESTATIONS_DEPART = Object.freeze(LISTE.map(([categorie, nom, unite, quantiteLien, genre]) => Object.freeze({
  categorie,
  nom,
  unite,
  quantiteLien,
  genre: genre || 'prestation',
  prixIndicatif: null,
  tvaCode: null,
})));

const cleNom = (t) => String(t || '').trim().toLowerCase();

// Ce qu'il reste à créer, compte tenu des catégories déjà en base.
// Rend { categoriesACreer: [{ cle, famille, nom, ordre }], idsExistants:
// { cle: id } } ; une catégorie existante (même famille, même nom) garde son
// id et reçoit les prestations de sa clé.
export function planDepart(categoriesExistantes = []) {
  const existantes = Array.isArray(categoriesExistantes) ? categoriesExistantes : [];
  const idsExistants = {};
  const categoriesACreer = [];
  const ordreMax = existantes.reduce((m, c) => Math.max(m, Number(c?.ordre) || 0), 0);
  CATEGORIES_DEPART.forEach((c) => {
    const trouvee = existantes.find((e) => e && e.famille === c.famille && cleNom(e.nom) === cleNom(c.nom));
    if (trouvee) idsExistants[c.cle] = trouvee.id;
    else categoriesACreer.push({ cle: c.cle, famille: c.famille, nom: c.nom, ordre: ordreMax + categoriesACreer.length + 1 });
  });
  return { categoriesACreer, idsExistants };
}

// Prestations à créer, rattachées aux ids de leurs catégories ({ cle: id }).
// L'ordre suit la liste, par catégorie.
export function prestationsDepart(idsParCle) {
  const rang = {};
  return PRESTATIONS_DEPART.map((p) => {
    rang[p.categorie] = (rang[p.categorie] || 0) + 1;
    return {
      categorieId: idsParCle?.[p.categorie] || null,
      nom: p.nom,
      description: null,
      prixIndicatif: null,
      unite: p.unite,
      quantiteLien: p.quantiteLien,
      genre: p.genre,
      tvaCode: null,
      actif: true,
      ordre: rang[p.categorie],
    };
  });
}
