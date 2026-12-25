// node --test : ce que montre la carte à toucher (rangements.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besoinsDeCarte, contexteCommande } from './besoinsParCarte.js';
import { avecLignes, platsParCategorie, produitsConnus, produitsDesAutres, produitsParRayon, trouverDans } from './rangements.js';

const recettes = [
  { id: 'r1', nom: 'Burger (assemblage)', ingredients: [{ nom: 'Bœuf haché', quantite: 150, unite: 'g' }, { nom: 'Oignons rouges', quantite: 20, unite: 'g' }, { nom: 'Pesto', quantite: 15, unite: 'g' }] },
  { id: 'r2', nom: 'Pesto', ingredients: [{ nom: 'Basilic frais', quantite: 500, unite: 'g' }] },
  { id: 'r3', nom: 'Soupe', ingredients: [{ nom: 'Oignons rouges', quantite: 200, unite: 'g' }] },
];
const plats = [
  { id: 'p1', nom: 'Burger', categorie: 'Plats', carteIds: ['c1'], recettes: [{ recetteId: 'r1', ordre: 1 }, { recetteId: 'r2', ordre: 2 }] },
  { id: 'p2', nom: 'Soupe du jour', categorie: 'Entrées', carteIds: ['c1'], recettes: [{ recetteId: 'r3', ordre: 1 }] },
  { id: 'v1', nom: 'Fendant 2024', categorie: 'Vins blancs', carteIds: ['c2'], recettes: [] },
  { id: 'v2', nom: 'Johannisberg 2023', categorie: 'Vins blancs', carteIds: ['c2'], recettes: [] },
  { id: 'v3', nom: 'Humagne 2022', categorie: 'Vins rouges', carteIds: ['c2'], recettes: [] },
];
const catalogue = [{ id: 'k1', nom: 'Papier sulfurisé', categorie: 'Autres' }];
const ctx = contexteCommande({ plats, recettes, catalogue });

test('par rayon : un produit une seule fois, sans les préparations maison', () => {
  const noms = produitsParRayon(besoinsDeCarte({ id: 'c1' }, ctx).groupes).flatMap(r => r.produits.map(p => p.nom));
  assert.deepEqual([...noms].sort(), ['Basilic frais', 'Bœuf haché', 'Oignons rouges']);
});

test('par plat : les plats par catégorie, leurs préparations nommées à part', () => {
  const vus = platsParCategorie(besoinsDeCarte({ id: 'c1' }, ctx).groupes);
  assert.deepEqual(vus.map(c => [c.titre, c.blocs.map(b => b.titre)]), [['Entrées', ['Soupe du jour']], ['Plats', ['Burger']]]);
  assert.deepEqual(vus[1].blocs[0].preparations, ['Pesto']);
  assert.deepEqual(vus[1].blocs[0].produits.map(p => p.nom), ['Bœuf haché', 'Oignons rouges', 'Basilic frais']);
});

test('une carte des vins : un bloc par catégorie, pas un bloc par bouteille', () => {
  const vus = platsParCategorie(besoinsDeCarte({ id: 'c2' }, ctx).groupes);
  assert.equal(vus.length, 2);
  assert.ok(vus.every(c => c.blocs.length === 1 && c.blocs[0].sansFiche));
  assert.equal(vus.flatMap(c => c.blocs[0].produits).length, 3);
});

test('autres cartes : leurs produits par rayon, sans ceux de la carte choisie', () => {
  const autres = contexteCommande({
    plats: [...plats, { id: 'p3', nom: 'Tarte', categorie: 'Desserts', carteIds: ['c3'], recettes: [{ recetteId: 'r4', ordre: 1 }] }],
    recettes: [...recettes, { id: 'r4', nom: 'Tarte aux pommes', ingredients: [{ nom: 'Pommes', quantite: 1, unite: 'kg' }, { nom: 'oignon rouge', quantite: 1, unite: 'pcs' }, { nom: 'Pesto', quantite: 1, unite: 'g' }] }],
  });
  const groupes = (id) => besoinsDeCarte({ id }, autres).groupes;
  const noms = (rayons) => rayons.flatMap(r => r.produits.map(p => p.nom)).sort();
  const suite = produitsDesAutres([...groupes('c2'), ...groupes('c3')], groupes('c1'));
  assert.deepEqual(noms(suite), ['Fendant 2024', 'Humagne 2022', 'Johannisberg 2023', 'Pommes']);
  assert.ok(suite.every(r => r.produits.length > 0));
  assert.deepEqual(noms(produitsDesAutres(groupes('c1'), groupes('c3'))), ['Basilic frais', 'Bœuf haché']);
  assert.deepEqual(produitsDesAutres(groupes('c1'), groupes('c1')), []);
});

test('les produits connus se retrouvent par une écriture proche', () => {
  const connus = avecLignes(produitsConnus({ groupes: besoinsDeCarte({ id: 'c1' }, ctx).groupes, catalogue }), [{ cle: 'nom:pinces', nom: 'Pinces', categorie: 'Autres', source: 'manual' }]);
  const trouver = trouverDans(connus);
  assert.equal(trouver('oignon rouge').nom, 'Oignons rouges');
  assert.equal(trouver('boeuf haché').nom, 'Bœuf haché');
  assert.equal(trouver('papier sulfurise').manuel, false);
  assert.equal(trouver('pince').manuel, true);
  assert.deepEqual([trouver('truc neuf').nom, trouver('truc neuf').manuel], ['Truc neuf', true]);
  // Seules les cartes données servent.
  assert.equal([...connus.values()].some(p => p.nom === 'Fendant 2024'), false);
});
