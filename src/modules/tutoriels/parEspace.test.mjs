import test from 'node:test';
import assert from 'node:assert/strict';
import { phraseA, tutorielsParEspace } from './parEspace.js';
import { PAGES_TUTORIEL } from '../../components/tutoriel/pagesTutoriel.js';
import { navItems } from '../moduleConfig.js';

test('chaque tutoriel est rangé une fois, dans un seul espace', () => {
  const espaces = tutorielsParEspace(navItems, PAGES_TUTORIEL);
  const pages = espaces.flatMap((e) => e.modules.map((m) => m.id));
  assert.deepEqual([...pages].sort(), [...PAGES_TUTORIEL].sort());
});

test('un module que la personne n’ouvre pas ne se montre pas, un espace vide non plus', () => {
  const nav = navItems.filter((i) => ['mep', 'pertes'].includes(i.id));
  const espaces = tutorielsParEspace(nav, PAGES_TUTORIEL);
  assert.deepEqual(espaces.map((e) => [e.id, e.modules.map((m) => m.id)]), [['cuisine', ['mep', 'pertes']]]);
  assert.deepEqual(tutorielsParEspace([], PAGES_TUTORIEL), []);
  assert.deepEqual(tutorielsParEspace(undefined, PAGES_TUTORIEL), []);
});

test('la phrase affichée suit la vidéo', () => {
  const p = [[0, 'a'], [3.5, 'b'], [8, 'c']];
  assert.deepEqual([0, 3.4, 3.5, 7.9, 8, 60].map((t) => phraseA(p, t)), [0, 0, 1, 1, 2, 2]);
});
