import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupGlossary } from './glossary.js';

// Les textes portent l'apostrophe courbe, les clés d'avant l'apostrophe droite :
// les deux formes trouvent la même traduction.
test('l’apostrophe droite et la courbe trouvent la même entrée', () => {
  for (const langue of ['en']) {
    const courbe = lookupGlossary("Aujourd\u2019hui", langue);
    assert.ok(courbe, langue);
    assert.equal(courbe, lookupGlossary("Aujourd'hui", langue));
  }
});
