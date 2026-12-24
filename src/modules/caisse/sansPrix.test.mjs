import test from 'node:test';
import assert from 'node:assert/strict';
import { articleSansPrix, ligneSansPrix, nombreSansPrix } from './sansPrix.js';

test('un plat sans prix, ou à zéro, est signalé ; un plat à prix ne l\'est pas', () => {
  assert.equal(articleSansPrix({ prixVente: null }), true);
  assert.equal(articleSansPrix({ prixVente: 0 }), true);
  assert.equal(articleSansPrix({ prixVente: 0.5 }), false);
  assert.equal(articleSansPrix({}), true);
});

test('une boisson à formats se juge sur ses formats, pas sur son propre prix', () => {
  assert.equal(articleSansPrix({ prixVente: null, formats: [{ prix: 5 }, { prix: 32 }] }), false);
  assert.equal(articleSansPrix({ prixVente: 9, formats: [{ prix: 0 }, { prix: 32 }] }), true);
});

test('une ligne à zéro est signalée, sauf offerte, remisée ou prise dans une formule', () => {
  assert.equal(ligneSansPrix({ prix_unitaire: '0.00' }), true);
  assert.equal(ligneSansPrix({ prix_unitaire: 12 }), false);
  assert.equal(ligneSansPrix({ prix_unitaire: 0, offert: true, prix_origine: 12 }), false);
  assert.equal(ligneSansPrix({ prix_unitaire: 0, prix_origine: 12 }), false);
  assert.equal(ligneSansPrix({ prix_unitaire: 0, formule_groupe: 'g1' }), false);
  assert.equal(ligneSansPrix(null), false);
});

test('le compte suit les quantités', () => {
  assert.equal(nombreSansPrix([{ prix_unitaire: 0, quantite: 2 }, { prix_unitaire: 0, quantite: '1' }, { prix_unitaire: 8, quantite: 4 }]), 3);
  assert.equal(nombreSansPrix(null), 0);
});
