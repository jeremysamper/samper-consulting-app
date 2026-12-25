import test from 'node:test';
import assert from 'node:assert/strict';
import { roles } from '../moduleConfig.js';
import { MODULES, modulesDeLaPersonne, rangerEquipe, rangerModules } from './rangement.js';

const cles = (liste) => liste.map((m) => m.permKey);

test('chaque module se range une fois, et une seule, pour chaque rôle', () => {
  for (const role of Object.keys(roles)) {
    const { groupes, autres } = rangerModules(role, MODULES);
    const ranges = [...groupes.flatMap((g) => g.modules), ...autres].map((m) => m.id);
    assert.equal(new Set(ranges).size, ranges.length, role);
    assert.deepEqual([...ranges].sort(), MODULES.map((m) => m.id).sort(), role);
  }
});

test('la fiche commence par le pôle de la personne, puis tous les pôles', () => {
  assert.deepEqual(rangerModules('cuisinier', MODULES).groupes.map((g) => g.id), ['cuisine', 'partout']);
  assert.deepEqual(rangerModules('serveur', MODULES).groupes.map((g) => g.id), ['salle', 'partout']);
  assert.equal(rangerModules('patron', MODULES).groupes[0].id, 'partout');
  assert.deepEqual(rangerModules('patron', MODULES).autres, []);
});

test('la caisse d’un cuisinier est dans les autres pôles, nommés dans l’ordre des espaces', () => {
  const { autres } = rangerModules('cuisinier', MODULES);
  assert.equal(autres.find((m) => m.permKey === 'caisse').pole, 'Salle');
  assert.deepEqual([...new Set(autres.map((m) => m.pole))], ['Salle', 'Chambres', 'Administratif']);
});

test('un module éteint dans tous les établissements de la personne ne se montre pas', () => {
  const un = { id: 'a', modulesActifs: ['haccp', 'planning'] };
  const deux = { id: 'b', modulesActifs: ['caisse'] };
  assert.ok(cles(modulesDeLaPersonne([un])).includes('haccp'));
  assert.ok(!cles(modulesDeLaPersonne([un])).includes('caisse'));
  assert.ok(cles(modulesDeLaPersonne([un, deux])).includes('caisse'));
  assert.equal(modulesDeLaPersonne([]).length, MODULES.length);
});

test('l’équipe : direction en tête, puis les pôles, les comptes inactifs à la fin', () => {
  const p = (prenom, role, actif = true) => ({ id: prenom, prenom, nom: 'X', role, actif });
  const groupes = rangerEquipe([
    p('Zoé', 'cuisinier'), p('Abel', 'cuisinier', false), p('Luc', 'resp_cuisine'), p('Eva', 'serveur'), p('Max', 'patron'), p('Ida', 'gouvernante'),
  ]);
  assert.deepEqual(groupes.map((g) => g.label), ['Direction', 'Cuisine', 'Salle', 'Chambres et spa']);
  assert.deepEqual(groupes[1].personnes.map((u) => u.id), ['Luc', 'Zoé', 'Abel']);
});
