// node --test : refus d'une écriture du planning en phrase claire
// (messageEcriture.js, lot P0-B-E3, suite c du Lead).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_CONCURRENCE, messageEcriturePlanning } from './messageEcriture.js';

const silence = (fn) => {
  const origine = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = origine; }
};

test('verrou mortel (40P01) : rien n\'a été enregistré, relire puis réessayer', () => {
  const err = { code: '40P01', message: 'deadlock detected', details: 'Process 12 waits for ShareLock on transaction 34' };
  assert.equal(silence(() => messageEcriturePlanning(err)), MESSAGE_CONCURRENCE);
  assert.match(MESSAGE_CONCURRENCE, /rien n'a été enregistré/);
});

test('garde de chevauchement (23P01) : le message de la base passe tel quel', () => {
  const err = { code: '23P01', message: 'Cet horaire chevauche un autre horaire de la même personne.', details: 'HORAIRE_CHEVAUCHEMENT' };
  assert.equal(silence(() => messageEcriturePlanning(err)), 'Cet horaire chevauche un autre horaire de la même personne.');
});

test('les autres refus suivent messageErreur', () => {
  assert.equal(silence(() => messageEcriturePlanning({ code: '42501', message: 'permission denied for table shifts' })), "Vous n'avez pas le droit de faire cette action.");
  assert.match(silence(() => messageEcriturePlanning(new TypeError('Failed to fetch'))), /Vérifiez le réseau/);
  assert.equal(silence(() => messageEcriturePlanning({ code: 'XX000', message: 'internal error' }, 'Repli.')), 'Repli.');
  assert.equal(silence(() => messageEcriturePlanning(null)), 'Une erreur est survenue. Réessayez.');
});
