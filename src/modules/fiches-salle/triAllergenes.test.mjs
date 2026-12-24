import test from 'node:test';
import assert from 'node:assert/strict';
import { allergenesEnCause, trierParAllergenes } from './triAllergenes.js';

const fiches = [
  { nom: 'Salade mêlée', a: ['fruits_coque', 'lactose'] },
  { nom: 'Huîtres', a: ['mollusques'] },
  { nom: 'Planchette', a: [] },
  { nom: 'Ancien import', a: ['mollusques', 'traces de noix'] },
  { nom: 'Velouté', a: ['lactose', 'celeri'] },
];
const noms = (l) => l.map((f) => f.nom);
const tri = (choisis) => trierParAllergenes(fiches, choisis, (f) => f.a);

test('un plat qui déclare un allergène choisi ne se sert pas', () => {
  assert.deepEqual(noms(tri(['fruits_coque']).non), ['Salade mêlée']);
  assert.deepEqual(noms(tri(['fruits_coque', 'celeri']).non), ['Salade mêlée', 'Velouté']);
});

test('une fiche muette ou illisible est à vérifier, jamais « sans »', () => {
  const t = tri(['fruits_coque']);
  assert.deepEqual(noms(t.aVerifier), ['Planchette', 'Ancien import']);
  assert.deepEqual(noms(t.sans), ['Huîtres', 'Velouté']);
});

test('chaque fiche est rangée une fois', () => {
  for (const c of [[], ['lactose'], ['mollusques', 'lactose', 'celeri']]) {
    const t = tri(c);
    assert.equal(t.non.length + t.sans.length + t.aVerifier.length, fiches.length);
  }
});

test("le bandeau d'alerte nomme les allergènes en cause", () => {
  assert.deepEqual(allergenesEnCause(['lactose', 'celeri'], ['celeri', 'gluten']), ['celeri']);
  assert.deepEqual(allergenesEnCause([], ['celeri']), []);
});
