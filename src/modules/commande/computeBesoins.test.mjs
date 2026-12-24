// node --test : unités canoniques des besoins (computeBesoins.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCanonical } from './computeBesoins.js';

test('pcs, pce et pièce s’additionnent, les autres unités restent à part', () => {
  for (const u of ['pcs', 'pce', 'pièce']) assert.deepEqual(toCanonical(u), { canonical: 'pcs', factor: 1 });
  assert.deepEqual(toCanonical('kg'), { canonical: 'g', factor: 1000 });
  assert.deepEqual(toCanonical('L'), { canonical: 'ml', factor: 1000 });
  assert.deepEqual(toCanonical('pincée'), { canonical: 'pincée', factor: 1 });
});
