import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_FERME, etablissementsOuverts, tousFermes } from './etablissementsOuverts.js';
import { messageErreur } from './messageErreur.js';

const A = { id: 'a', actif: true };
const B = { id: 'b', actif: false };
const C = { id: 'c', actif: null };
const ids = (liste) => liste.map((e) => e.id);

test('un établissement désactivé ne s’ouvre plus que pour le consultant', () => {
  assert.deepEqual(ids(etablissementsOuverts({ role: 'serveur' }, [A, B])), ['a']);
  assert.deepEqual(ids(etablissementsOuverts({ role: 'patron' }, [A, B])), ['a']);
  assert.deepEqual(ids(etablissementsOuverts({ role: 'consultant' }, [A, B])), ['a', 'b']);
});

test('un établissement sans état connu reste ouvert', () => {
  assert.deepEqual(ids(etablissementsOuverts({ role: 'serveur' }, [C, { id: 'd' }])), ['c', 'd']);
});

test('une liste vide ne veut pas dire fermé', () => {
  assert.equal(tousFermes({ role: 'serveur' }, []), false);
  assert.equal(tousFermes({ role: 'serveur' }, [B]), true);
  assert.equal(tousFermes({ role: 'serveur' }, [A, B]), false);
  assert.equal(tousFermes({ role: 'consultant' }, [B]), false);
});

test('le message affiché à l’équipe passe tel quel', () => {
  const avant = console.error;
  console.error = () => {};
  try { assert.equal(messageErreur(new Error(MESSAGE_FERME)), MESSAGE_FERME); } finally { console.error = avant; }
});
