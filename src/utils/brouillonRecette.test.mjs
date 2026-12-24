// Empreinte d'une fiche. À lancer avec : node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { empreinteRecette } from './brouillonRecette.js';

test('l’ordre des clés rendu par la base ne change pas l’empreinte, une valeur si', () => {
  const ici = { nom: 'Rosti', ingredients: [{ id: '1', nom: 'Beurre', unite: 'g', quantite: 200 }] };
  const base = { ingredients: [{ nom: 'Beurre', id: '1', quantite: 200, unite: 'g' }], nom: 'Rosti' };
  assert.equal(empreinteRecette(ici), empreinteRecette(base));
  assert.notEqual(empreinteRecette(ici), empreinteRecette({ ...base, ingredients: [{ ...base.ingredients[0], produitId: 'b' }] }));
  assert.notEqual(empreinteRecette({ ...ici, etapes: ['a', 'b'] }), empreinteRecette({ ...ici, etapes: ['b', 'a'] }));
});
