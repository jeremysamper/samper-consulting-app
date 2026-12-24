// Liaison en masse : un groupe, un geste. À lancer avec : node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectIngredientGroups, compterNonLiees, detectPerteDePrix, detectUniteSansPrix, matchGroup, planLinkWrites } from './bulkLinkLogic.js';

const fiche = (id, ...ingredients) => ({ id, nom: id, ingredients });
const ing = (id, nom, unite = 'g') => ({ id, nom, unite, quantite: 3 });

test('un groupe réunit le même nom, jamais deux aliments', () => {
  const { groups } = collectIngredientGroups([
    fiche('a', ing('1', 'Échalote'), ing('2', 'échalotes'), ing('3', 'Riz au lait'), ing('4', 'Chocolat sans lait')),
    fiche('b', ing('5', 'echalotte'), ing('6', 'Lait de riz'), ing('7', 'Chocolat au lait'), ing('8', 'Thé citron'), ing('9', 'Citron')),
  ]);
  const tailles = Object.fromEntries(groups.map(g => [g.nom, g.nbOccurrences]));
  assert.equal(groups[0].nbOccurrences, 3);
  for (const nom of ['Riz au lait', 'Lait de riz', 'Chocolat sans lait', 'Chocolat au lait', 'Thé citron', 'Citron']) assert.equal(tailles[nom], 1, nom);
});

test('un nom voisin se tranche, il n’est pas pré-coché', () => {
  const produits = [{ id: 'o', nom: 'Oeuf' }, { id: 'c', nom: 'Carottes' }];
  assert.equal(matchGroup({ nom: 'Boeuf' }, produits).statut, 'ambigu');
  assert.equal(matchGroup({ nom: 'Boeuf' }, produits).product, null);
  assert.equal(matchGroup({ nom: 'carotte' }, produits).statut, 'auto');
});

test('lier en masse ne change pas l’unité des lignes', () => {
  const recettes = [fiche('a', ing('1', 'Céleri', 'pcs'), ing('2', 'Sel fin'))];
  const { groups } = collectIngredientGroups(recettes);
  const [ecrit] = planLinkWrites(recettes, groups, new Map([[groups.find(g => g.nom === 'Céleri').key, { id: 'p', nom: 'Céleri', uniteRef: 'kg', prixUnitaire: 4 }]]));
  assert.deepEqual([ecrit.ingredients[0].quantite, ecrit.ingredients[0].unite, ecrit.ingredients[0].produitId], [3, 'pcs', 'p']);
  assert.equal(ecrit.ingredients[1].produitId, undefined);
});

test('deux aliments que seul un accent ou une préposition sépare font deux groupes', () => {
  const recettes = [
    fiche('tarte', ing('1', 'Pâte'), ing('2', 'Pâte'), ing('3', 'pate')),
    fiche('planche', ing('4', 'Pâté'), ing('5', 'Beurre noisette'), ing('6', 'Beurre de noisettes')),
  ];
  const { groups } = collectIngredientGroups(recettes);
  assert.deepEqual(groups.map(g => [g.nom, g.nbOccurrences]).sort(), [['Beurre de noisettes', 1], ['Beurre noisette', 1], ['Pâte', 2], ['Pâté', 1], ['pate', 1]].sort());
  assert.equal(new Set(groups.map(g => g.key)).size, 5);
  const pate = { id: 'p', nom: 'Pâte', uniteRef: 'kg', prixUnitaire: 3 };
  assert.equal(matchGroup(groups.find(g => g.nom === 'Pâte'), [pate]).statut, 'auto');
  assert.equal(matchGroup(groups.find(g => g.nom === 'Pâté'), [pate]).statut, 'ambigu');
});

test('un nom sans accent ne couvre pas un nom que le produit contredit', () => {
  const { groups } = collectIngredientGroups([fiche('a', ing('1', 'pate'), ing('2', 'pate'), ing('3', 'Pâté'))]);
  assert.equal(groups.length, 1);
  const m = matchGroup(groups[0], [{ id: 'p', nom: 'Pâte' }]);
  assert.deepEqual([m.statut, m.nom, m.product, m.suggestions.length], ['ambigu', 'Pâté', null, 1]);
});

test('les allergènes du produit s’ajoutent à la fiche, aucun ne part', () => {
  const recettes = [{ ...fiche('rosti', ing('1', 'Moutarde de Dijon')), allergenesIds: ['lactose'] }];
  const { groups } = collectIngredientGroups(recettes);
  const [ecrit] = planLinkWrites(recettes, groups, new Map([[groups[0].key, { id: 'm', nom: 'Moutarde de Dijon', uniteRef: 'kg', allergenes: ['moutarde', 'lactose'] }]]));
  assert.deepEqual(ecrit.allergenesIds, ['lactose', 'moutarde']);
});

test('une fiche dupliquée garde ses propres lignes', () => {
  const recettes = [fiche('a', ing('1', 'Thym')), fiche('b', { ...ing('1', 'Persil'), produitId: 'persil' }), fiche('c', ing('1', 'Sauge'))];
  const { groups } = collectIngredientGroups(recettes);
  const ecrits = planLinkWrites(recettes, groups, new Map([[groups.find(g => g.nom === 'Thym').key, { id: 't', nom: 'Thym', uniteRef: 'g' }]]));
  assert.deepEqual(ecrits.map(e => e.recette.id), ['a']);
});

test('l’alerte de prix suit les unités', () => {
  const groupe = (unite, prixUnit) => ({ occurrences: [{ unite, prixUnit }] });
  const aneth = { id: 'a', nom: 'Aneth', uniteRef: 'pcs', prixUnitaire: 0 };
  assert.equal(detectPerteDePrix(groupe('g', 0.03), aneth), false);
  assert.equal(detectPerteDePrix(groupe('pce', 2), aneth), true);
  assert.equal(detectPerteDePrix(groupe('', 2), aneth), true);
  assert.equal(detectUniteSansPrix(groupe('g', 0.03), aneth), true);
  assert.equal(detectUniteSansPrix(groupe('pièce', 2), aneth), false);
  assert.equal(detectUniteSansPrix(groupe('g', 1), null), false);
});

test('relier un groupe ne change pas la clé du groupe voisin', () => {
  for (const [a, b, ...suite] of [['Beurre noisette', 'Beurre de noisettes'], ['Pâte', 'Pâté'], ['Crème à la menthe', 'Crème de menthe'], ['Pâte', 'Pâté', 'pate']]) {
    const toutes = [a, b, ...suite].map((nom, i) => ing(String(i), nom));
    const cles = (lignes) => Object.fromEntries(collectIngredientGroups([fiche('r', ...lignes)]).groups.map(g => [g.nom, g.key]));
    const avant = cles(toutes);
    const apres = cles(toutes.map((l, i) => (i ? l : { ...l, produitId: 'x' })));
    assert.equal(new Set(Object.values(avant)).size, Object.keys(avant).length, a);
    // Un groupe garde sa clé tant qu'il garde ses écritures, et n'hérite jamais d'une autre.
    if (!suite.length) assert.equal(apres[b], avant[b], b);
    assert.ok(!Object.values(apres).includes(avant[a]), a);
  }
});

test('la ligne d’un produit supprimé se relie, et garde son prix figé', () => {
  const produits = [{ id: 'm', nom: 'Moutarde', uniteRef: 'kg', prixUnitaire: 8, allergenes: ['moutarde'] }, { id: 'e', nom: 'Estragon', uniteRef: 'pcs', prixUnitaire: 2 }];
  const recettes = [fiche('a',
    { ...ing('1', 'Moutarde'), produitId: 'mort', prixUnit: 0.004 },
    { ...ing('2', 'Estragon'), produitId: 'mort2', prixUnit: 0.0598 },
    { ...ing('3', 'Moutarde'), produitId: 'm', prixUnit: 0.008 })];
  assert.equal(compterNonLiees(recettes, produits), 2);
  assert.equal(compterNonLiees(recettes, []), 0);
  assert.equal(collectIngredientGroups(recettes, []).dejaLies, 3);
  const { groups, dejaLies } = collectIngredientGroups(recettes, produits);
  assert.equal(dejaLies, 1);
  const [w] = planLinkWrites(recettes, groups, new Map(groups.map(g => [g.key, matchGroup(g, produits).product])), produits);
  assert.deepEqual(w.ingredients.map(i => [i.produitId, i.prixUnit]), [['m', 0.008], ['e', 0.0598], ['m', 0.008]]);
  assert.deepEqual(w.allergenesIds, ['moutarde']);
  assert.equal(w.nbLignes, 2);
});

test('entre deux produits du même nom, un groupe prend celui de son unité', () => {
  const basilics = [{ id: 'pcs', nom: 'Basilic', uniteRef: 'pcs' }, { id: 'g', nom: 'Basilic', uniteRef: 'g' }];
  const [g] = collectIngredientGroups([fiche('a', ing('1', 'Basilic'))]).groups;
  assert.equal(matchGroup(g, basilics).product.id, 'g');
});

test('« pate » et « Pâté » dans un même groupe : une personne tranche', () => {
  const recettes = [
    { id: 'a', nom: 'Terrine', ingredients: [{ id: '1', nom: 'Pâté' }] },
    { id: 'b', nom: 'Tarte', ingredients: [{ id: '2', nom: 'pate' }] },
  ];
  const produits = [{ id: 'pt', nom: 'Pâté', uniteRef: 'g' }];
  for (const g of collectIngredientGroups(recettes, produits).groups) {
    const m = matchGroup(g, produits);
    if (g.ecritures.includes('pate')) { assert.equal(m.statut, 'ambigu'); assert.equal(m.product, null); }
  }
});

test('une ligne renommée depuis la lecture n\'est pas liée au produit de son ancien nom', () => {
  const produits = [{ id: 'f', nom: 'Farine', uniteRef: 'kg', prixUnitaire: 1.5, allergenes: ['gluten'] }];
  const lue = { id: 'r', nom: 'Galette', ingredients: [{ id: '1', nom: 'Farine', unite: 'g' }] };
  const { groups } = collectIngredientGroups([lue], produits);
  const choix = new Map([[groups[0].key, produits[0]]]);
  assert.equal(planLinkWrites([lue], groups, choix, produits).length, 1);
  assert.equal(planLinkWrites([{ ...lue, ingredients: [{ id: '1', nom: 'Farine de sarrasin', unite: 'g' }] }], groups, choix, produits).length, 0);
});
