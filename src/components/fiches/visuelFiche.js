// ─────────────────────────────────────────────────────────────
// Pictogrammes des fiches en vitrine : lucide au trait, jamais d'émoji.
// - iconeCategorie : le picto du visuel de remplacement d'une fiche sans
//   photo, tiré de sa catégorie (null : on affiche l'initiale du nom).
// - ICONES_ALLERGENES : le picto posé devant le libellé d'un allergène
//   (jamais seul : le libellé est toujours écrit à côté).
// ─────────────────────────────────────────────────────────────
import {
  Salad, UtensilsCrossed, Fish, Beef, CookingPot, Milk, CakeSlice, Wine, BookOpen,
  Soup, ChefHat, Croissant, Wheat, Egg, Shrimp, Nut, Bean, LeafyGreen, Droplet,
  Sprout, Shell, Flower2, createLucideIcon,
} from 'lucide-react';
import { normalizeSearch } from '../../utils/searchText.js';

// Comparaison sur le nom normalisé, au mot entier, pluriel permis :
// « Pâtes & Risottos » trouve « pate », « Fonds & sauces » trouve « fond ».
// « Fondues » ne trouve plus « fond » (une soupe), ni « Plateau de fromages »
// « plat » : la fondue a son picto, le plateau celui des fromages. Premier
// trouvé, premier servi : l'ordre de la table compte.
const PICTOS_CATEGORIE = [
  ['entree', Salad],
  ['plat', UtensilsCrossed],
  ['poisson', Fish],
  ['viande', Beef],
  ['pate', CookingPot],
  ['risotto', CookingPot],
  ['fromage', Milk],
  ['fondue', CookingPot],
  ['dessert', CakeSlice],
  ['boisson', Wine],
  ['menu', BookOpen],
  ['sauce', Soup],
  ['fond', Soup],
  ['base', ChefHat],
  ['garniture', ChefHat],
  ['preparation', ChefHat],
  ['petit-dejeuner', Croissant],
  ['brunch', Croissant],
];

const echappe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MOTIFS = PICTOS_CATEGORIE.map(([cle, Icone]) => [new RegExp(`(^|[^a-z0-9])${echappe(cle)}(e?s|x)?($|[^a-z0-9])`), Icone]);

export function iconeCategorie(categorie) {
  const c = normalizeSearch(categorie).trim();
  if (!c) return null;
  const trouve = MOTIFS.find(([re]) => re.test(c));
  return trouve ? trouve[1] : null;
}

// Lucide n'a pas de cacahuète, et le gland est déjà celui des fruits à coque :
// deux allergènes différents ne portent jamais le même picto.
const Arachide = createLucideIcon('Arachide', [
  ['path', { d: 'M12.8 3.7c3.6-1.7 8.1.5 8.2 4.6.1 3-2 4.4-3.9 5.3-1.6.8-2.2 1.8-2.9 3.4-1 2.4-2.8 4.2-5.8 4-3.8-.2-6-3.8-5-7.2.8-2.6 3-3.4 4.6-4.2 1.6-.8 2-2 2.6-3.4.5-1.2 1.2-2 2.2-2.5Z', key: 'coque' }],
  ['path', { d: 'M15.6 7.4h.01M17.6 9.6h.01M7.4 14.6h.01M9.4 16.8h.01M12 11.8h.01', key: 'grain' }],
]);

export const ICONES_ALLERGENES = {
  gluten: Wheat,
  lactose: Milk,
  oeufs: Egg,
  poissons: Fish,
  crustaces: Shrimp,
  fruits_coque: Nut,
  sulfites: Wine,
  arachides: Arachide,
  soja: Bean,
  celeri: LeafyGreen,
  moutarde: Droplet,
  sesame: Sprout,
  mollusques: Shell,
  lupin: Flower2,
};
