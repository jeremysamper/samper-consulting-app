// Lien d'un produit à un ingrédient : la quantité écrite garde son unité.
// À lancer avec : node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyProductToIngredient, buildProduitIndex, convertPrix, describePrixIngredient, detacherIngredient } from './prixResolution.js';

const produit = (uniteRef, prixUnitaire, id = 'p') => ({ id, nom: 'Produit', uniteRef, prixUnitaire });

test('unités convertibles : l’unité reste, le prix suit', () => {
  const l = applyProductToIngredient({ nom: 'Crème', quantite: 200, unite: 'ml', prixUnit: 3 }, produit('L', 8));
  assert.equal(l.unite, 'ml');
  assert.equal(l.quantite, 200);
  assert.equal(l.prixUnit, 0.008);
  assert.equal(l.produitId, 'p');
});

test('unités inconvertibles : ni l’unité, ni la quantité, ni le prix ne changent', () => {
  for (const [unite, uniteRef] of [['pcs', 'kg'], ['g', 'pcs'], ['ml', 'g'], ['pincée', 'g']]) {
    const avant = { nom: 'Concombre', quantite: 200, unite, prixUnit: 0.5 };
    const l = applyProductToIngredient(avant, produit(uniteRef, 2));
    assert.deepEqual([l.unite, l.quantite, l.prixUnit, l.produitId], [unite, 200, 0.5, 'p']);
    const p = describePrixIngredient(l, buildProduitIndex([produit(uniteRef, 2)]));
    assert.equal(p.source, 'incompatible');
    assert.equal(p.prix, 0.5);
  }
});

test('sans prix connu ni conversion, aucun prix n’est inventé', () => {
  assert.equal('prixUnit' in applyProductToIngredient({ unite: 'pcs' }, produit('kg', 12)), false);
});

test('une ligne sans unité prend celle du produit', () => {
  const l = applyProductToIngredient({ nom: 'Beurre', quantite: 1, unite: '' }, produit('kg', 12));
  assert.deepEqual([l.unite, l.prixUnit], ['kg', 12]);
});

test('le lien lève le drapeau à vérifier et ne touche pas à la ligne d’origine', () => {
  const avant = { unite: 'g', needsReview: true, matchSuggestions: [] };
  const l = applyProductToIngredient(avant, produit('kg', 12));
  assert.equal('needsReview' in l || 'matchSuggestions' in l, false);
  assert.equal(avant.needsReview, true);
});

test('pcs, pce et pièce sont une même unité', () => {
  assert.equal(convertPrix(2, 'pce', 'pcs'), 2);
  assert.equal(convertPrix(2, 'pcs', 'pièce'), 2);
  assert.equal(convertPrix(2, 'pce', 'g'), null);
});

test('le prix d’un autre produit tombe avec lui, celui du même produit reste', () => {
  const avant = { quantite: 200, unite: 'g', prixUnit: 0.014, produitId: 'ancien' };
  assert.equal(applyProductToIngredient(avant, produit('pcs', 0.9)).prixUnit, 0);
  assert.equal(applyProductToIngredient(avant, produit('pcs', 0.9, 'ancien')).prixUnit, 0.014);
  assert.equal(applyProductToIngredient(avant, produit('kg', 12)).prixUnit, 0.012);
});

test('une ligne recopiée vers une autre maison perd tout ce qui désigne la première', () => {
  const avant = { id: 'i', nom: 'Beurre', quantite: 2, unite: 'kg', prixUnit: 12, produitId: 'p', needsReview: true, matchSuggestions: [] };
  assert.deepEqual(detacherIngredient(avant), { id: 'i', nom: 'Beurre', quantite: 2, unite: 'kg', prixUnit: 0 });
  assert.equal(avant.produitId, 'p');
});
