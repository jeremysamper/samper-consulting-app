import test from 'node:test';
import assert from 'node:assert/strict';
import { dernierComptage, difference, syntheseDifferences } from './reglesLotB.js';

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
