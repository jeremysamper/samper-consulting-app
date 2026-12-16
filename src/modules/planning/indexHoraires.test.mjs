import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexerHoraires } from './indexHoraires.js';

// Une liste mêlée : plusieurs personnes, plusieurs jours, deux horaires le
// même jour, une personne sans identifiant.
const liste = [
  { id: 'a', userId: 'u1', date: '2026-12-14', debut: '08:00' },
  { id: 'b', userId: 'u2', date: '2026-12-14', debut: '09:00' },
  { id: 'c', userId: 'u1', date: '2026-12-15', debut: '08:00' },
  { id: 'd', userId: 'u1', date: '2026-12-14', debut: '18:00' },
  { id: 'e', userId: null, date: '2026-12-14', debut: '10:00' },
  { id: 'f', userId: undefined, date: '2026-12-14', debut: '11:00' },
  { id: 'g', userId: 'u1', date: '2026-12-14', debut: '07:00' },
];
const ids = (l) => l.map((s) => s.id);

test('duJour rend ce que rendait le filtre de toute la liste, dans le même ordre', () => {
  const idx = indexerHoraires(liste);
  for (const u of ['u1', 'u2', null, undefined, 'u3']) {
    for (const d of ['2026-12-14', '2026-12-15', '2026-12-16']) {
      assert.deepEqual(ids(idx.duJour(u, d)), ids(liste.filter((s) => s.userId === u && s.date === d)));
    }
  }
  assert.deepEqual(ids(idx.duJour('u1', '2026-12-14')), ['a', 'd', 'g']);
});

test('dePersonne rend tous les horaires de la personne, dans le même ordre', () => {
  const idx = indexerHoraires(liste);
  for (const u of ['u1', 'u2', null, undefined, 'inconnu']) {
    assert.deepEqual(ids(idx.dePersonne(u)), ids(liste.filter((s) => s.userId === u)));
  }
});

test('une case vide rend une liste figée, une liste vide indexe sans erreur', () => {
  const idx = indexerHoraires([]);
  assert.deepEqual(idx.duJour('u1', '2026-12-14'), []);
  assert.throws(() => idx.duJour('u1', '2026-12-14').push(1));
  assert.deepEqual(indexerHoraires().dePersonne('u1'), []);
});
