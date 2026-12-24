// node --test : le menu par catégories d'avant se relit sans rien laisser
// passer d'illisible (son ordre sert de départ aux quatre espaces).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireConfig, MAX_CATEGORIES } from './menuConfig.js';

test('lecture : illisible, vide, doublons et trop de catégories', () => {
  assert.equal(lireConfig(null), null);
  assert.equal(lireConfig('pas du json'), null);
  assert.equal(lireConfig({}), null);
  assert.equal(lireConfig([]), null);
  assert.equal(lireConfig({ v: 2, categories: [{ id: 'a', label: '   ', modules: ['caisse'] }] }), null);
  const lue = lireConfig(JSON.stringify({
    v: 2,
    categories: [
      { id: 'bar', label: '  Bar   du soir ', modules: ['caisse', 'boissons', 'caisse', 3] },
      { id: 'bar', label: 'Doublon', modules: ['haccp'] },
      { id: 'autre', label: 'Autre', modules: ['boissons', 'haccp'] },
    ],
  }));
  assert.deepEqual(lue.categories, [
    { id: 'bar', label: 'Bar du soir', icone: null, modules: ['caisse', 'boissons'] },
    { id: 'autre', label: 'Autre', icone: null, modules: ['haccp'] },
  ]);
  const beaucoup = { categories: Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, label: `C ${i}`, modules: [] })) };
  assert.equal(lireConfig(beaucoup).categories.length, MAX_CATEGORIES);
});
