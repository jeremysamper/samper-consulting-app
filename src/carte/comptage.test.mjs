// Lancer : node --test src/carte/comptage.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { creerCompteur, PLAFOND_LOT } from './comptage.js';

test('une ouverture par chargement, même en changeant de carte', () => {
  const c = creerCompteur();
  assert.equal(c.ouverture('woodland'), true);
  assert.equal(c.ouverture('woodland'), false);
  assert.equal(c.ouverture('woodland-en'), false);
  assert.deepEqual(c.prendre(), [{ adresse: 'woodland', evenements: [{ type: 'ouverture' }] }]);
});

test('une fiche au plus une fois par plat et par chargement', () => {
  const c = creerCompteur();
  assert.equal(c.fiche('woodland', 'pl-1'), true);
  assert.equal(c.fiche('woodland', 'pl-1'), false);
  assert.equal(c.fiche('woodland-en', 'pl-1'), false);
  assert.equal(c.fiche('woodland', 'pl-2'), true);
  assert.deepEqual(c.prendre(), [{
    adresse: 'woodland',
    evenements: [{ type: 'fiche', plat: 'pl-1' }, { type: 'fiche', plat: 'pl-2' }],
  }]);
});

test('déjà envoyé : la fiche ne repart pas après un prendre()', () => {
  const c = creerCompteur();
  c.fiche('woodland', 'pl-1');
  c.prendre();
  assert.equal(c.fiche('woodland', 'pl-1'), false);
  assert.deepEqual(c.prendre(), []);
});

test('les événements partent avec l\'adresse de la carte où ils ont eu lieu', () => {
  const c = creerCompteur();
  c.ouverture('woodland');
  c.fiche('woodland-en', 'pl-1');
  c.fiche('woodland', 'pl-2');
  const lots = c.prendre();
  assert.equal(lots.length, 2);
  assert.deepEqual(lots.find((l) => l.adresse === 'woodland').evenements, [{ type: 'ouverture' }, { type: 'fiche', plat: 'pl-2' }]);
  assert.deepEqual(lots.find((l) => l.adresse === 'woodland-en').evenements, [{ type: 'fiche', plat: 'pl-1' }]);
  assert.equal(c.enAttente, 0);
});

test('lots de 50 au plus', () => {
  const c = creerCompteur();
  c.ouverture('w');
  for (let i = 0; i < 120; i++) c.fiche('w', `pl-${i}`);
  const lots = c.prendre();
  assert.deepEqual(lots.map((l) => l.evenements.length), [PLAFOND_LOT, PLAFOND_LOT, 21]);
  assert.equal(PLAFOND_LOT, 50);
});

test('adresse ou plat absent : rien de retenu', () => {
  const c = creerCompteur();
  assert.equal(c.ouverture(''), false);
  assert.equal(c.fiche('w', ''), false);
  assert.equal(c.fiche('', 'pl-1'), false);
  assert.equal(c.enAttente, 0);
  assert.equal(c.ouverture('w'), true);
});
