import test from 'node:test';
import assert from 'node:assert/strict';
import { colonnesPossibles, colonnesPour } from './mosaiqueLogique.js';

test('la place décide du plus grand nombre de colonnes', () => {
  assert.equal(colonnesPossibles(1116), 5);
  assert.equal(colonnesPossibles(1840), 6);
  assert.equal(colonnesPossibles(700), 3);
  assert.equal(colonnesPossibles(390), 2);
  assert.equal(colonnesPossibles(300), 1);
  assert.equal(colonnesPossibles(0), 1);
  assert.equal(colonnesPossibles(undefined), 1);
});

test('peu de plats prennent de grandes tuiles, sur deux rangées dès quatre', () => {
  const sur5 = (n) => colonnesPour(n, 5);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(sur5), [2, 2, 3, 2, 3, 3, 4, 4, 5, 5]);
  assert.equal(sur5(21), 5);
  assert.equal(sur5(93), 5);
});

test('jamais plus de colonnes que la place, jamais plus d\'une case vide jusqu\'à deux rangées', () => {
  for (const possibles of [1, 2, 3, 5, 6]) {
    for (let n = 1; n <= 40; n += 1) {
      const c = colonnesPour(n, possibles);
      assert.ok(c >= 1 && c <= possibles);
      if (n > 1 && n <= 2 * possibles) assert.ok(Math.ceil(n / c) * c - n <= 1, `${n} plats sur ${possibles}`);
    }
  }
});
