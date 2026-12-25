import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultEtabModuleKeys, etabToggleableModules } from '../moduleConfig.js';
import { GROUPES_MODULES, nombreModules, nombrePersonnes, trierEtablissements } from './rangementEtablissements.js';

test('chaque module réglable se range une fois, et une seule', () => {
  const ranges = GROUPES_MODULES.filter((g) => g.id !== 'fonctions').flatMap((g) => g.modules).map((m) => m.permKey);
  assert.equal(new Set(ranges).size, ranges.length);
  assert.deepEqual([...ranges].sort(), etabToggleableModules.map((m) => m.permKey).sort());
});

test('un établissement jamais réglé compte les modules de départ, une fonction ne compte pas', () => {
  assert.equal(nombreModules(null), defaultEtabModuleKeys.length);
  assert.equal(nombreModules([]), 0);
  assert.equal(nombreModules(['haccp', 'remplacements']), 1);
});

test('l’équipe d’un établissement : les comptes actifs seulement', () => {
  const u = [
    { id: 1, etablissementIds: ['a'] }, { id: 2, etablissementIds: ['a', 'b'], actif: false }, { id: 3, etablissementIds: ['b'], actif: true }, { id: 4 },
  ];
  assert.equal(nombrePersonnes('a', u), 1);
  assert.equal(nombrePersonnes('b', u), 1);
  assert.equal(nombrePersonnes('c', undefined), 0);
});

test('les établissements désactivés passent à la fin', () => {
  const liste = [{ nom: 'Woodland' }, { nom: 'Anzevui', actif: false }, { nom: 'Évolène' }, { nom: 'Démo', actif: null }];
  assert.deepEqual(trierEtablissements(liste).map((e) => e.nom), ['Démo', 'Évolène', 'Woodland', 'Anzevui']);
});
