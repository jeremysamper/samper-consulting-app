// node --test : messages commencés (brouillons.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleFil, lireBrouillons, poserBrouillon, viderBrouillon } from './brouillons.js';

test('un texte par conversation, et un autre compte ne voit rien', () => {
  poserBrouillon('moi', 'ines', 'Bonjour');
  poserBrouillon('moi', cleFil('cuisine'), 'Livraison');
  assert.deepEqual(lireBrouillons('moi'), { ines: 'Bonjour', 'fil:cuisine': 'Livraison' });
  assert.deepEqual(lireBrouillons('autre'), {});
  poserBrouillon('autre', 'ines', 'Salut');
  assert.deepEqual(lireBrouillons('moi'), {}, 'les textes du compte précédent sont oubliés');
});

test('un envoi ne vide que le texte envoyé', () => {
  poserBrouillon('moi', 'ines', 'Bonjour Inès');
  viderBrouillon('moi', 'ines', 'Bonjour');
  assert.equal(lireBrouillons('moi').ines, 'Bonjour Inès');
  viderBrouillon('moi', 'ines', 'Bonjour Inès');
  assert.deepEqual(lireBrouillons('moi'), {});
});
