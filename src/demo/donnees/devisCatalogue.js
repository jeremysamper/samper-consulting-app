// Catalogue des devis de la démo (lot 4a, migration 20261203_devis_catalogue) :
// les cinq catégories du cahier des charges et leurs prestations, avec des prix
// indicatifs et des taux posés par la maison, pour que la démo montre un
// catalogue rempli. Les noms sont ceux du catalogue de départ (lot 4b).
// Le cas 2 de casDevis.fixture.mjs se saisit avec ces prix : forfait boissons
// 35, droit de bouchon 20, location de salle 500 (taux de sa catégorie).
// Modèles de devis : aucun, ils naissent d'un devis (« Enregistrer comme
// modèle », lot 4b). La seconde maison n'a pas de catalogue : c'est
// l'établissement vide où se crée le catalogue de départ.
import { ETAB, aujourdhui, instant, jour } from './base.js';

const CATEGORIES = [
  ['dcat-restauration', 'restauration', 'Restauration', 'CH-NORMAL'],
  ['dcat-boissons', 'boissons', 'Boissons', 'CH-NORMAL'],
  ['dcat-privatisation', 'privatisation', 'Privatisation', 'CH-NORMAL'],
  ['dcat-hebergement', 'hebergement', 'Hébergement', 'CH-HEBERGEMENT'],
  ['dcat-organisation', 'organisation', 'Organisation et logistique', 'CH-NORMAL'],
];

// [id, catégorie, nom, prix indicatif, unité, lien de quantité, extra]
const PRESTATIONS = [
  ['dpre-vin-honneur', 'dcat-restauration', 'Vin d\'honneur', 18, 'personne', 'adultes'],
  ['dpre-menu-mariage', 'dcat-restauration', 'Menu mariage', 119, 'personne', 'adultes'],
  ['dpre-buffet', 'dcat-restauration', 'Buffet', 58, 'personne', 'adultes'],
  ['dpre-repas-enfants', 'dcat-restauration', 'Repas enfants', 35, 'personne', 'enfants'],
  ['dpre-repas-prestataires', 'dcat-restauration', 'Repas prestataires', 30, 'personne', 'prestataires'],
  ['dpre-gateau', 'dcat-restauration', 'Gâteau de mariage', 9, 'personne', 'total'],
  ['dpre-collation', 'dcat-restauration', 'Collation de nuit', 12, 'personne', 'adultes', { actif: false }],
  ['dpre-forfait-boissons', 'dcat-boissons', 'Forfait boissons', 35, 'personne', 'adultes',
    { description: 'Vins de la maison, eaux minérales et cafés' }],
  ['dpre-droit-bouchon', 'dcat-boissons', 'Droit de bouchon', 20, 'bouteille', null],
  ['dpre-champagne', 'dcat-boissons', 'Champagne', 75, 'bouteille', null],
  ['dpre-sans-alcool', 'dcat-boissons', 'Boissons sans alcool', 8, 'personne', 'enfants'],
  ['dpre-location-salle', 'dcat-privatisation', 'Location de salle', 500, 'forfait', null,
    { description: 'Salle privatisée, mise en place comprise' }],
  ['dpre-prolongation', 'dcat-privatisation', 'Prolongation horaire', 150, 'heure', null],
  ['dpre-chambre-double', 'dcat-hebergement', 'Chambre double', 180, 'nuit', null],
  ['dpre-petit-dejeuner', 'dcat-hebergement', 'Petit-déjeuner', 22, 'personne', 'heberges'],
  // Une taxe n'est pas soumise à la TVA : son code l'emporte sur la catégorie.
  ['dpre-taxe-sejour', 'dcat-hebergement', 'Taxe de séjour', 3.5, 'nuit', 'heberges', { genre: 'taxe', tva_code: 'CH-EXCLU' }],
  ['dpre-coordination', 'dcat-organisation', 'Coordination de l\'événement', 450, 'forfait', null],
  // Débours : refacturé au coût, prix à saisir au devis.
  ['dpre-decoration', 'dcat-organisation', 'Décoration', null, 'forfait', null, { genre: 'debours', tva_code: 'CH-EXCLU' }],
];

export function genererCatalogueDevis() {
  const le = instant(jour(-40, aujourdhui()), '10:00');
  const categories = CATEGORIES.map(([id, famille, nom, tvaCodeDefaut], i) => ({
    id, etablissement_id: ETAB, famille, nom, tva_code_defaut: tvaCodeDefaut,
    ordre: i + 1, actif: true, created_at: le, updated_at: le,
  }));
  const ordreDans = {};
  const catalogue = PRESTATIONS.map(([id, categorieId, nom, prix, unite, lien, extra = {}]) => {
    ordreDans[categorieId] = (ordreDans[categorieId] || 0) + 1;
    return {
      id, etablissement_id: ETAB, categorie_id: categorieId, nom, description: null,
      prix_indicatif: prix, unite, quantite_lien: lien, genre: 'prestation', tva_code: null,
      actif: true, ordre: ordreDans[categorieId], created_at: le, updated_at: le, ...extra,
    };
  });
  return { categories, catalogue, modeles: [] };
}
