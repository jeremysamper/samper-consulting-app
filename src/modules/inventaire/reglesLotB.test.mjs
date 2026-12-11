import test from 'node:test';
import assert from 'node:assert/strict';
import { dernierComptage, difference, syntheseDifferences, aZeroDeuxFois, enPieces, zoneSuivante } from './reglesLotB.js';
import { avancementZones, SANS_ZONE } from './zones.js';
import { construireReferencesPrix, ligneDepuisRecette, coutUnitaireRecette } from './produitsMaison.js';

test('dernier comptage : repris, absent après un produit pas compté, absent pour une ligne neuve', () => {
  assert.equal(dernierComptage({ stockTheo: 1.5, precedent: 1.5 }), 1.5);
  assert.equal(dernierComptage({ stockTheo: 0, precedent: 0 }), 0, 'un zéro compté est un comptage');
  assert.equal(dernierComptage({ stockTheo: 0, precedent: null }), null);
  assert.equal(dernierComptage({ stockTheo: 0 }), null, 'ligne du catalogue ou nom tapé');
  assert.equal(dernierComptage({ stockTheo: 4 }), 4, 'ancienne ligne sans precedent');
  assert.equal(dernierComptage({ stockTheo: 1500, precedent: 1.5 }), 1500, 'le stockTheo converti par le lot A fait foi');
});

test('différence : seulement pour une ligne comptée qui a un dernier comptage', () => {
  assert.deepEqual(difference({ stockTheo: 2, precedent: 2, stockReel: 1.5, ecart: -0.5, ecartValeur: -3 }), { quantite: -0.5, valeur: -3 });
  assert.equal(difference({ stockTheo: 2, precedent: 2, stockReel: null }), null);
  assert.equal(difference({ stockTheo: 0, stockReel: 3, ecart: 3, ecartValeur: 6 }), null);
});

test('synthèse : baisse, hausse, sans changement, lignes sans dernier comptage ignorées', () => {
  const s = syntheseDifferences([
    { stockTheo: 2, precedent: 2, stockReel: 1, ecart: -1, ecartValeur: -4 },
    { stockTheo: 2, precedent: 2, stockReel: 3, ecart: 1, ecartValeur: 2.5 },
    { stockTheo: 2, precedent: 2, stockReel: 2, ecart: 0, ecartValeur: 0 },
    { stockTheo: 0, stockReel: 5, ecart: 5, ecartValeur: 10 },
    { stockTheo: 2, precedent: 2, stockReel: null },
  ]);
  assert.deepEqual(s, { baisse: 1, hausse: 1, egal: 1, avecDifference: 3, valeurBaisse: -4, valeurHausse: 2.5 });
});

const inv = (date, statut, lignes) => ({ date, statut, lignes });
const l = (produit, stockReel) => ({ produit, stockReel });

test('à zéro deux fois : présent et à zéro ou non compté dans les deux derniers validés', () => {
  const source = [l('Safran', null), l('Farine', 2), l('Câpres', null), l('Nouveau', null), l('Sel', null)];
  const valides = [
    inv('2026-11-01', 'validé', [l('Safran', 0), l('Farine', 0), l('Câpres', 1), l('Sel', null)]),
    inv('2026-12-01', 'validé', [l('safran ', null), l('Farine', 3), l('Câpres', 0), l('Nouveau', 0), l('Sel', 0)]),
  ];
  assert.deepEqual(aZeroDeuxFois(source, valides).map(x => x.produit), ['Safran', 'Sel'], 'casse et espaces confondus par cleProduit');
});

test('à zéro deux fois : moins de deux validés, inventaire en cours ignoré, seuls les deux derniers comptent', () => {
  const source = [l('Safran', null)];
  assert.deepEqual(aZeroDeuxFois(source, [inv('2026-12-01', 'validé', [l('Safran', 0)])]), []);
  assert.deepEqual(aZeroDeuxFois(source, [inv('2026-12-01', 'validé', [l('Safran', 0)]), inv('2026-12-08', 'en cours', [l('Safran', 0)])]), []);
  assert.deepEqual(aZeroDeuxFois(source, []), []);
  assert.deepEqual(aZeroDeuxFois(source, null), []);
  const trois = [
    inv('2026-10-01', 'validé', [l('Safran', 4)]),
    inv('2026-11-01', 'validé', [l('Safran', 0)]),
    inv('2026-12-01', 'validé', [l('Safran', 0)]),
  ];
  assert.equal(aZeroDeuxFois(source, trois).length, 1, 'le plus ancien ne compte pas');
  assert.equal(aZeroDeuxFois(source, [trois[0], trois[2]]).length, 0, 'compté au troisième avant-dernier');
});

const refs = construireReferencesPrix({ catalogue: [], lignesInventaire: [
  { produit: 'Farine', unite: 'kg', prixUnit: 1.2 },
  { produit: 'Sucre', unite: 'kg', prixUnit: 1.5 },
  { produit: 'Beurre', unite: 'kg', prixUnit: 12 },
] });
const madeleine = (portions) => ({ id: 'r-mad', nom: 'Madeleine', portions, ingredients: [
  { nom: 'Farine', quantite: 600, unite: 'g' },
  { nom: 'Sucre', quantite: 538, unite: 'g' },
  { nom: 'Beurre', quantite: 600, unite: 'g' },
] });

test('en pièces : 1.738 kg d\'une fiche de 100 portions deviennent 100 pièces, au coût d\'une portion', () => {
  const ligne = { produit: 'Madeleine (maison)', unite: 'kg', stockTheo: 1.738, precedent: 1.738, stockReel: null, prixUnit: 5, recetteId: 'r-mad', precedentParZone: { Économat: 1.738 } };
  const p = enPieces(ligne, madeleine(100), refs);
  assert.equal(p.unite, 'pcs');
  assert.equal(p.stockTheo, 100);
  assert.equal(p.precedent, 100);
  assert.equal(p.stockReel, null);
  assert.deepEqual(p.precedentParZone, { Économat: 100 });
  const portion = coutUnitaireRecette(madeleine(100), 'pcs', refs).prix;
  assert.ok(Math.abs(portion - 0.08727) < 1e-9, 'coût de la fiche / portions');
  assert.equal(p.prixUnit, Number(portion.toFixed(12)));
  assert.equal(p.recetteId, 'r-mad', 'la ligne garde son lien');
});

test('en pièces : fiche à une portion, arrondi à une décimale, grammes et litres', () => {
  const une = enPieces({ unite: 'kg', stockTheo: 3.476, precedent: 3.476, prixUnit: 0 }, madeleine(1), refs);
  assert.equal(une.stockTheo, 2, 'une pièce est la fiche entière');
  assert.ok(Math.abs(une.prixUnit - 8.727) < 1e-9, 'le prix est le coût de la fiche');
  assert.equal(enPieces({ unite: 'g', stockTheo: 500, prixUnit: 0 }, madeleine(100), refs).stockTheo, 28.8);
  assert.equal(enPieces({ unite: 'L', stockTheo: 1.738, prixUnit: 0 }, madeleine(100), refs).stockTheo, 100, '1 kg par litre');
});

test('en pièces : null sans poids, sans portions, sans fiche, ou déjà à la pièce', () => {
  const ligne = { unite: 'kg', stockTheo: 1, prixUnit: 2 };
  assert.equal(enPieces(ligne, { portions: 10, ingredients: [{ nom: 'Oeuf', quantite: 4, unite: 'pcs' }] }, refs), null);
  assert.equal(enPieces(ligne, madeleine(0), refs), null);
  assert.equal(enPieces(ligne, null, refs), null);
  assert.equal(enPieces({ ...ligne, unite: 'pcs' }, madeleine(100), refs), null);
});

test('en pièces : prix à 12 décimales, sans prix chiffrable le prix au kilo est ramené à la pièce', () => {
  const p = enPieces({ unite: 'kg', stockTheo: 1, prixUnit: 0 }, madeleine(7), refs);
  assert.equal(p.prixUnit, Number((8.727 / 7).toFixed(12)));
  assert.ok(String(p.prixUnit).split('.')[1].length > 4, 'pas d\'arrondi à 4 décimales');
  const sansPrix = { portions: 4, ingredients: [{ nom: 'Truffe noire', quantite: 200, unite: 'g' }] };
  assert.equal(enPieces({ unite: 'kg', stockTheo: 0.4, prixUnit: 800 }, sansPrix, construireReferencesPrix({ catalogue: [], lignesInventaire: [] })).prixUnit, 40);
});

test('ligneDepuisRecette : une fiche neuve naît en pièces, au coût d\'une portion', () => {
  const ligne = ligneDepuisRecette(madeleine(7), refs);
  assert.equal(ligne.unite, 'pcs');
  assert.equal(ligne.prixUnit, Number((8.727 / 7).toFixed(12)));
  assert.equal(ligne.stockReel, null);
  assert.equal(ligne.recetteId, 'r-mad');
  assert.equal(ligneDepuisRecette({ id: 'r', nom: 'Sauce', portions: 1, ingredients: [] }, refs).unite, 'pcs');
});

test('avancement par zone : ordre du tour, multi-zone compté dans chacune, sans zone en dernier, zone suivante', () => {
  const lignes = [
    { produit: 'Vin', zone: 'Cave', stockReel: 3 },
    { produit: 'Beurre', zones: ['Froid positif', 'Économat'], parZone: { 'Froid positif': { q: 2 } }, stockReel: 2 },
    { produit: 'Farine', zone: 'Économat', stockReel: null },
    { produit: 'Sel', stockReel: null },
  ];
  const av = avancementZones(lignes);
  assert.deepEqual(av, [
    { zone: 'Cave', comptes: 1, total: 1 },
    { zone: 'Économat', comptes: 0, total: 2 },
    { zone: 'Froid positif', comptes: 1, total: 1 },
    { zone: SANS_ZONE, comptes: 0, total: 1 },
  ]);
  assert.equal(zoneSuivante(av, 'Cave').zone, 'Économat');
  assert.equal(zoneSuivante(av, 'Économat').zone, SANS_ZONE, 'Froid positif est fini');
  assert.equal(zoneSuivante(av, SANS_ZONE).zone, 'Économat', 'retour au début du tour');
  assert.equal(zoneSuivante(av.map(a => ({ ...a, comptes: a.total })), 'Cave'), null);
  assert.equal(zoneSuivante([], 'Cave'), null);
});
