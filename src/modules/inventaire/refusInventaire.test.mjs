import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHRASE_INVENTAIRE_VALIDE,
  PHRASE_INVENTAIRE_VALIDE_MODIF,
  phraseRefusValide,
  refusInventaireValide,
  relireApresRejeu,
} from './refusInventaire.js';

const REFUS = { status: 'not_applied', raison: 'inventaire_valide', regles: 2 };

test('A6 : seul le refus pour inventaire validé est reconnu', () => {
  assert.equal(refusInventaireValide(REFUS), true);
  assert.equal(refusInventaireValide({ status: 'not_applied', raison: 'ligne_absente', regles: 2 }), false);
  // Base d'avant la migration : pas de raison, la phrase d'avant reste.
  assert.equal(refusInventaireValide({ status: 'not_applied' }), false);
  assert.equal(refusInventaireValide({ status: 'applied', regles: 2 }), false);
  assert.equal(refusInventaireValide({ status: 'duplicate', regles: 2 }), false);
  assert.equal(refusInventaireValide(null), false);
  assert.equal(refusInventaireValide(undefined), false);
});

test('A6 : la phrase suit le geste refusé', () => {
  assert.equal(phraseRefusValide(REFUS), PHRASE_INVENTAIRE_VALIDE);
  assert.equal(phraseRefusValide(REFUS, 'saisie'), PHRASE_INVENTAIRE_VALIDE);
  assert.equal(phraseRefusValide(REFUS, 'modif'), PHRASE_INVENTAIRE_VALIDE_MODIF);
  assert.equal(phraseRefusValide({ status: 'not_applied', raison: 'ligne_absente' }, 'modif'), null);
  assert.equal(phraseRefusValide({ status: 'applied' }), null);
  assert.equal(PHRASE_INVENTAIRE_VALIDE, "Cet inventaire est validé. La quantité n'est pas enregistrée.");
});

test('B-1 : un refus ou un duplicate au rejeu fait relire l\'inventaire', () => {
  assert.equal(relireApresRejeu(REFUS), true);
  assert.equal(relireApresRejeu({ status: 'not_applied', raison: 'ligne_absente' }), true);
  assert.equal(relireApresRejeu({ status: 'duplicate', regles: 2 }), true);
  assert.equal(relireApresRejeu({ status: 'applied', regles: 2 }), false);
  assert.equal(relireApresRejeu({ status: 'stale' }), false);
  assert.equal(relireApresRejeu(null), false);
});
