// Catégories du menu (refonte de la navigation, 01.12.2026) : chaque module a
// une catégorie connue, l'ordre enregistré ne range plus un module hors de sa
// catégorie, et le regroupement suit l'ordre fixe des cinq catégories.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES_MENU, categorieDePage, grouperParCategorie, navItems, ordonnerParCategorie, tousLesNavItems,
} from './moduleConfig.js';
import { applyNavOrder } from '../hooks/useNavOrder.js';

const IDS_CATEGORIES = CATEGORIES_MENU.map((c) => c.id);
const ids = (liste) => liste.map((item) => item.id);

test('chaque module a une catégorie connue, le tableau de bord seul reste en tête', () => {
  for (const item of tousLesNavItems) {
    if (item.id === 'dashboard') assert.equal(item.categorie, null);
    else assert.ok(IDS_CATEGORIES.includes(item.categorie), `${item.id} : catégorie ${item.categorie}`);
    assert.equal(item.group, undefined, `${item.id} porte encore une rubrique`);
  }
});

test('les cinq catégories, dans l\'ordre validé', () => {
  assert.deepEqual(IDS_CATEGORIES, ['cuisine', 'salle', 'administratif', 'hotel', 'consultant']);
});

test('arbitrages du 01.12.2026 : Spa avec l\'hôtel, SOP avec les documents, Groupes en salle, Messages en administratif', () => {
  const cat = (id) => tousLesNavItems.find((item) => item.id === id).categorie;
  assert.equal(cat('spa'), 'hotel');
  assert.equal(cat('sop'), 'administratif');
  assert.equal(cat('documents'), 'administratif');
  assert.equal(cat('groupes'), 'salle');
  assert.equal(cat('messages'), 'administratif');
  assert.equal(cat('catalogue'), 'cuisine');
  assert.equal(cat('consultant_tools'), 'consultant');
});

test('grouperParCategorie : tête, puis catégories non vides dans l\'ordre fixe', () => {
  const liste = navItems.filter((item) => ['technique', 'dashboard', 'planning', 'cartes'].includes(item.id));
  const { tete, categories } = grouperParCategorie(liste);
  assert.deepEqual(ids(tete), ['dashboard']);
  assert.deepEqual(categories.map((c) => c.id), ['cuisine', 'administratif', 'hotel']);
  assert.deepEqual(ids(ordonnerParCategorie(liste)), ['dashboard', 'cartes', 'planning', 'technique']);
});

test('l\'ordre enregistré range dans la catégorie et ignore sa rubrique', () => {
  // Extrait de l'ordre lu en prod le 01.12.2026 (rubriques d'avant la refonte).
  const ordre = [
    { id: 'dashboard', group: 'Général' }, { id: 'caisse', group: 'Général' }, { id: 'previsions', group: 'Général' },
    { id: 'planning', group: 'Général' }, { id: 'groupes', group: 'Général' }, { id: 'cartes', group: 'Cuisine' },
    { id: 'kds', group: 'Cuisine' }, { id: 'fiches_salle', group: 'Cuisine' }, { id: 'inventaire', group: 'Stock' },
    { id: 'achats', group: 'Stock' }, { id: 'messages', group: 'Consultant' }, { id: 'catalogue', group: 'Consultant' },
  ];
  const range = applyNavOrder(navItems, ordre);
  const parId = new Map(range.map((item) => [item.id, item]));
  assert.equal(parId.get('catalogue').categorie, 'cuisine');
  assert.equal(parId.get('messages').categorie, 'administratif');
  assert.equal(parId.get('fiches_salle').categorie, 'salle');
  assert.equal(parId.get('catalogue').group, undefined);
  const { categories } = grouperParCategorie(range);
  const salle = ids(categories.find((c) => c.id === 'salle').items);
  // Ordre enregistré dans la catégorie, bons cadeaux et boissons (absentes de
  // l'ordre) à la fin, dans l'ordre du menu.
  assert.deepEqual(salle, ['caisse', 'previsions', 'groupes', 'fiches_salle', 'bons_cadeaux', 'boissons']);
  const cuisine = ids(categories.find((c) => c.id === 'cuisine').items);
  assert.ok(cuisine.indexOf('achats') === cuisine.indexOf('inventaire') + 1, 'Factures & achats suit l\'Inventaire');
});

test('catégorie d\'une page : le pointage est dans celle du planning', () => {
  assert.equal(categorieDePage('pointage'), 'administratif');
  assert.equal(categorieDePage('cartes'), 'cuisine');
  assert.equal(categorieDePage('dashboard'), null);
  assert.equal(categorieDePage('compte'), null);
});
