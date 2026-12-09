// node --test : contrôle d'un inventaire avant sa validation (lot A, A3, D2 à D5 et D12).
import test from 'node:test';
import assert from 'node:assert/strict';
import { controleValidation } from './controleValidation.js';

const ligne = (id, produit, stockReel, prixUnit, unite = 'kg') => ({ id, produit, stockReel, prixUnit, unite });

// Le dernier inventaire validé : quatre lignes qui font CHF 5 818.77.
const reference = {
  id: 'inv-ref',
  date: '2026-11-02',
  statut: 'validé',
  lignes: [
    ligne('r1', 'Framboise', 0.25, 28.60),      // 7.15
    ligne('r2', 'Mûre', 1, 2.27),               // 2.27
    ligne('r3', 'Myrtille', 1, 5.67),           // 5.67
    ligne('r4', 'Filet de bœuf', 1, 5803.68),   // 5 803.68
  ],
};

test('référence du jeu : CHF 5 818.77', () => {
  const c = controleValidation({ inventaire: { lignes: [] }, reference });
  assert.equal(c.totalReference, 5818.77);
});

test('valeurs inhabituelles : les quatre lignes du brief sont signalées', () => {
  const inventaire = {
    lignes: [
      ligne('a', 'Framboise', 250, 28.60),        // 7 150.00 contre 7.15
      ligne('b', 'Mûre', 1998.2379, 2.27),        // 4 536.00 contre 2.27
      ligne('c', 'Myrtille', 500, 5.67),          // 2 835.00 contre 5.67
      ligne('d', 'Pomme de terre', 500, 1.48),    // 740.00 contre 0 : plus de 10 % de 5 818.77
      ligne('e', 'Filet de bœuf', 1, 5803.68),    // inchangé
    ],
  };
  const c = controleValidation({ inventaire, reference });
  assert.deepEqual(c.signalees.map((s) => [s.produit, s.valeur, s.valeurAvant, s.motif]), [
    ['Framboise', 7150, 7.15, 'hausse'],
    ['Mûre', 4536, 2.27, 'hausse'],
    ['Myrtille', 2835, 5.67, 'hausse'],
    ['Pomme de terre', 740, 0, 'nouveau'],
  ]);
  assert.equal(c.totalSignale, true);
});

test('D2 : trois fois pile, ou CHF 50 d\'écart pile, ne signalent rien', () => {
  const ref = { id: 'r', date: '2026-11-02', lignes: [ligne('r1', 'Beurre', 1, 30), ligne('r2', 'Crème', 1, 20), ligne('r3', 'Lait', 1, 7.15), ligne('r4', 'Reste', 1, 1000)] };
  const c = controleValidation({
    inventaire: { lignes: [
      ligne('a', 'Beurre', 3, 30),        // 90 = 3 × 30, écart 60 : pas plus de trois fois
      ligne('b', 'Crème', 3.5, 20),       // 70 = 3.5 × 20, écart 50 pile
      ligne('c', 'Lait', 3, 7.15),        // 21.45 = 3 × 7.15, écart sous 50
      ligne('d', 'Reste', 1, 1000),
    ] },
    reference: ref,
  });
  assert.deepEqual(c.signalees, []);
  const juste = controleValidation({ inventaire: { lignes: [ligne('a', 'Beurre', 3, 30.01), ligne('b', 'Crème', 1, 70.01)] }, reference: ref });
  assert.deepEqual(juste.signalees.map((s) => s.produit), ['Beurre', 'Crème'], 'un centime au-dessus des deux seuils : signalé');
});

test('D3 : produit nouveau à 10 % pile du total d\'avant, pas de signal ; au-dessus, signal', () => {
  const ref = { id: 'r', date: '2026-11-02', lignes: [ligne('r1', 'Reste', 1, 1000), ligne('r2', 'Sel', 0, 3)] };
  const pile = controleValidation({ inventaire: { lignes: [ligne('a', 'Truffe', 1, 100), ligne('b', 'Sel', 1, 100)] }, reference: ref });
  assert.deepEqual(pile.signalees, []);
  const dessus = controleValidation({ inventaire: { lignes: [ligne('a', 'Truffe', 1, 100.01), ligne('b', 'Sel', 1, 100.01)] }, reference: ref });
  assert.deepEqual(dessus.signalees.map((s) => [s.produit, s.motif]), [['Truffe', 'nouveau'], ['Sel', 'nouveau']]);
});

test('D4 : total à 30 % pile, pas de signal ; un centime de plus, signal ; dans les deux sens', () => {
  const ref = { id: 'r', date: '2026-11-02', lignes: [ligne('r1', 'Reste', 1, 1000)] };
  const a = controleValidation({ inventaire: { lignes: [ligne('a', 'Reste', 1, 1300)] }, reference: ref });
  assert.deepEqual([a.total, a.ecart, a.ecartPct, a.totalSignale], [1300, 300, 30, false]);
  assert.equal(controleValidation({ inventaire: { lignes: [ligne('a', 'Reste', 1, 1300.01)] }, reference: ref }).totalSignale, true);
  assert.equal(controleValidation({ inventaire: { lignes: [ligne('a', 'Reste', 1, 700)] }, reference: ref }).totalSignale, false);
  const bas = controleValidation({ inventaire: { lignes: [ligne('a', 'Reste', 1, 699.99)] }, reference: ref });
  assert.equal(bas.totalSignale, true);
  assert.equal(bas.ecart, -300.01);
});

test('sans inventaire validé de référence : ni signal ni pourcentage', () => {
  const c = controleValidation({ inventaire: { lignes: [ligne('a', 'Framboise', 250, 28.60), ligne('b', 'Mûre', null, 2.27)] }, reference: null });
  assert.deepEqual(c.signalees, []);
  assert.equal(c.totalSignale, false);
  assert.equal(c.ecartPct, null);
  assert.equal(c.ecart, null);
  assert.equal(c.totalReference, null);
  assert.equal(c.reference, null);
  assert.equal(c.total, 7150);
});

test('référence à CHF 0 : pas de pourcentage inventé, pas de signal', () => {
  const ref = { id: 'r', date: '2026-11-02', lignes: [ligne('r1', 'Sel', 0, 3)] };
  const c = controleValidation({ inventaire: { lignes: [ligne('a', 'Sel', 10, 3), ligne('b', 'Truffe', 1, 900)] }, reference: ref });
  assert.deepEqual([c.ecartPct, c.totalSignale, c.signalees.length, c.ecart], [null, false, 0, 930]);
});

test('produits pas comptés et produits comptés sans prix', () => {
  const c = controleValidation({
    inventaire: { lignes: [
      ligne('a', 'Carottes', null, 2),
      { id: 'b', produit: 'Oignons', stockReel: '', prixUnit: 1 },
      ligne('c', 'Filet de bœuf', 0.6, 0, 'pcs'),
      ligne('d', 'Persil', 0, 0),             // compté à zéro : son prix manquant ne change rien
      { id: 'e', produit: 'Thym', stockReel: 2, unite: 'pcs' },
      ligne('f', 'Beurre', 2, 9),
    ] },
    reference: null,
  });
  assert.deepEqual(c.nonComptes, [{ id: 'a', produit: 'Carottes' }, { id: 'b', produit: 'Oignons' }]);
  assert.deepEqual(c.sansPrix, [{ id: 'c', produit: 'Filet de bœuf', quantite: 0.6, unite: 'pcs' }, { id: 'e', produit: 'Thym', quantite: 2, unite: 'pcs' }]);
  assert.equal(c.total, 18);
});

test('rapprochement par nom : casse et accents ignorés, deux lignes du même produit additionnées', () => {
  const ref = { id: 'r', date: '2026-11-02', lignes: [ligne('r1', 'Pomme de terre', 10, 2), ligne('r2', 'pomme de terre', 5, 2), ligne('r3', 'Reste', 1, 1000)] };
  const c = controleValidation({ inventaire: { lignes: [ligne('a', 'POMME DE TERRE', 50, 2)] }, reference: ref });
  // 100 contre 30 : plus de trois fois, plus de CHF 50.
  assert.deepEqual(c.signalees.map((s) => [s.valeur, s.valeurAvant]), [[100, 30]]);
});
