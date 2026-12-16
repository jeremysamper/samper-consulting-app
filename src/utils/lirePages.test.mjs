import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toutesLesPages } from './lirePages.js';

// Faux serveur : `total` lignes, jamais plus de 1000 par réponse, comme PostgREST.
function serveur(total) {
  const appels = [];
  const requete = async (de, a) => {
    appels.push([de, a]);
    const fin = Math.min(a, de + 999, total - 1);
    const data = [];
    for (let i = de; i <= fin; i += 1) data.push({ id: i + 1 });
    return { data, error: null };
  };
  return { requete, appels };
}

test('lit toutes les lignes au-delà de 1000', async () => {
  const s = serveur(2345);
  const { data, error } = await toutesLesPages(s.requete);
  assert.equal(error, null);
  assert.equal(data.length, 2345);
  assert.equal(data.at(-1).id, 2345);
  assert.deepEqual(s.appels, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test('un compte rond de 1000 demande une page vide de plus', async () => {
  const s = serveur(1000);
  const { data } = await toutesLesPages(s.requete);
  assert.equal(data.length, 1000);
  assert.equal(s.appels.length, 2);
});

test('max borne le total, même au-delà de 1000', async () => {
  const s = serveur(5000);
  const { data } = await toutesLesPages(s.requete, { max: 1500 });
  assert.equal(data.length, 1500);
  assert.deepEqual(s.appels, [[0, 999], [1000, 1499]]);
});

test('max plus petit qu une page : une seule requête', async () => {
  const s = serveur(50);
  const un = await toutesLesPages(s.requete, { max: 1 });
  assert.equal(un.data.length, 1);
  assert.deepEqual(s.appels, [[0, 0]]);
  const s2 = serveur(5000);
  const deuxCents = await toutesLesPages(s2.requete, { max: 200 });
  assert.equal(deuxCents.data.length, 200);
  assert.deepEqual(s2.appels, [[0, 199]]);
});

test('une erreur arrête la lecture et remonte', async () => {
  let n = 0;
  const requete = async (de) => {
    n += 1;
    if (de >= 1000) return { data: null, error: { message: 'panne' } };
    return { data: Array.from({ length: 1000 }, (_, i) => ({ id: i })), error: null };
  };
  const { data, error } = await toutesLesPages(requete);
  assert.equal(data, null);
  assert.equal(error.message, 'panne');
  assert.equal(n, 2);
});
