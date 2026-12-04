// Vérification des demandes (lot 5, H14) : qui peut passer une demande
// « à vérifier » en « faite ».
import test from 'node:test';
import assert from 'node:assert/strict';
import { peutVerifier } from './verification.js';

const d = (o = {}) => ({ id: 'd1', statut: 'a_verifier', pole: 'etages', creePar: 'recep', faitePar: 'fdc', ...o });

test('la créatrice vérifie, jamais la personne qui a fait le travail', () => {
  assert.equal(peutVerifier(d(), { userId: 'recep' }), true);
  assert.equal(peutVerifier(d(), { userId: 'fdc', gereDemandes: true }), false);
  assert.equal(peutVerifier(d({ creePar: 'fdc' }), { userId: 'fdc' }), false);
});

test('qui gère les Demandes vérifie ; qui gère les Étages, pour le pôle Étages seulement', () => {
  assert.equal(peutVerifier(d(), { userId: 'x', gereDemandes: true }), true);
  assert.equal(peutVerifier(d(), { userId: 'g', gereEtages: true }), true);
  assert.equal(peutVerifier(d({ pole: 'technique' }), { userId: 'g', gereEtages: true }), false);
  assert.equal(peutVerifier(d(), { userId: 'x' }), false);
});

test('seulement une demande à vérifier, et une personne connectée', () => {
  assert.equal(peutVerifier(d({ statut: 'en_cours' }), { userId: 'recep' }), false);
  assert.equal(peutVerifier(d({ statut: 'faite' }), { userId: 'recep' }), false);
  assert.equal(peutVerifier(d(), {}), false);
  assert.equal(peutVerifier(null, { userId: 'recep' }), false);
});
