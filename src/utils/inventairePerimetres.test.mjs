// node --test : le stock de la maison se lit sur les inventaires validés (lot A, A5 et D11).
import test from 'node:test';
import assert from 'node:assert/strict';
import { derniersParPerimetre, valeurStockConsolidee, dernierValideDuPerimetre } from './inventairePerimetres.js';

const inv = (id, nom, date, statut, valeurTotale, createdAt) => ({ id, nom, date, statut, valeurTotale, ...(createdAt ? { createdAt } : {}) });

test('un inventaire en cours, même plus récent, n\'entre pas dans le stock', () => {
  const liste = [
    inv('inv-1', 'Général', '2026-12-02', 'validé', 5716.32),
    inv('inv-2', 'Général', '2026-12-09', 'en cours', 1758.94),
  ];
  assert.deepEqual(derniersParPerimetre(liste).map((i) => i.id), ['inv-1']);
  assert.equal(valeurStockConsolidee(liste), 5716.32);
});

test('un périmètre sans inventaire validé est absent du total', () => {
  const liste = [
    inv('inv-1', 'Cuisine', '2026-12-02', 'validé', 4000),
    inv('inv-2', 'Cave', '2026-12-08', 'en cours', 900),
  ];
  assert.deepEqual(derniersParPerimetre(liste).map((i) => i.nom), ['Cuisine']);
  assert.equal(valeurStockConsolidee(liste), 4000);
  assert.equal(valeurStockConsolidee([inv('inv-3', 'Cave', '2026-12-08', 'en cours', 900)]), 0);
  assert.deepEqual(derniersParPerimetre([]), []);
  assert.deepEqual(derniersParPerimetre(null), []);
});

test('D11 : deux inventaires validés du même périmètre à la même date, le dernier créé compte', () => {
  const liste = [
    inv('inv-b', 'Général', '2026-12-02', 'validé', 200, '2026-12-02T15:00:00Z'),
    inv('inv-a', 'Général', '2026-12-02', 'validé', 100, '2026-12-02T09:00:00Z'),
  ];
  assert.equal(valeurStockConsolidee(liste), 200);
  assert.equal(valeurStockConsolidee(liste.slice().reverse()), 200, 'l\'ordre de la liste ne décide pas');
  // Sans date de création lue, l'horodatage de l'identifiant départage.
  const parId = [inv('inv-1765000000000', 'Général', '2026-12-02', 'validé', 100), inv('inv-1765000900000', 'Général', '2026-12-02', 'validé', 300)];
  assert.equal(valeurStockConsolidee(parId), 300);
  assert.equal(valeurStockConsolidee(parId.slice().reverse()), 300);
});

test('plusieurs périmètres : le dernier validé de chacun, additionnés', () => {
  const liste = [
    inv('inv-1', 'Cuisine', '2026-11-02', 'validé', 4000),
    inv('inv-2', 'Cuisine', '2026-12-02', 'validé', 4200),
    inv('inv-3', 'Cave', '2026-10-15', 'validé', 1500),
    inv('inv-4', 'Cave', '2026-12-08', 'en cours', 10),
    inv('inv-5', '', '2026-12-01', 'validé', 300),
  ];
  assert.equal(valeurStockConsolidee(liste), 4200 + 1500 + 300);
  assert.deepEqual(derniersParPerimetre(liste).map((i) => i.id).sort(), ['inv-2', 'inv-3', 'inv-5']);
});

test('dernier validé d\'un périmètre : hors l\'inventaire lui-même, et avant lui si demandé', () => {
  const a = inv('inv-a', 'Général', '2026-11-02', 'validé', 100, '2026-11-02T10:00:00Z');
  const b = inv('inv-b', 'Général', '2026-12-02', 'validé', 200, '2026-12-02T10:00:00Z');
  const c = inv('inv-c', 'Général', '2026-12-09', 'en cours', 50, '2026-12-09T08:00:00Z');
  const autre = inv('inv-d', 'Cave', '2026-12-05', 'validé', 900, '2026-12-05T10:00:00Z');
  const liste = [a, b, c, autre];
  assert.equal(dernierValideDuPerimetre(liste, 'Général', { sauf: c.id }).id, 'inv-b');
  assert.equal(dernierValideDuPerimetre(liste, 'Général', { sauf: b.id, avant: b }).id, 'inv-a');
  assert.equal(dernierValideDuPerimetre(liste, 'Général', { sauf: a.id, avant: a }), null);
  assert.equal(dernierValideDuPerimetre(liste, 'Bar'), null);
  assert.equal(dernierValideDuPerimetre([c], 'Général', { sauf: c.id }), null);
});
