import test from 'node:test';
import assert from 'node:assert/strict';
import { ETABLISSEMENT_DEMO, estCompteDemo, sansComptesDemo } from './comptesDemo.js';

const fictive = { id: 'f', prenom: 'Fictive', nom: 'Démo', etablissement_ids: [ETABLISSEMENT_DEMO] };
const vraie = { id: 'v', prenom: 'Vraie', nom: 'Personne', etablissement_ids: ['etab-2'] };
const partout = { id: 'c', prenom: 'Partout', nom: 'Consultant', etablissement_ids: ['etab-2', ETABLISSEMENT_DEMO] };
const neuve = { id: 'n', prenom: 'Neuve', nom: 'Sans', etablissement_ids: [] };
const TOUS = [fictive, vraie, partout, neuve];

test('un compte est de démonstration quand Démo est son seul établissement', () => {
  assert.equal(estCompteDemo(fictive), true);
  assert.equal(estCompteDemo({ etablissementIds: [ETABLISSEMENT_DEMO] }), true);
  for (const p of [vraie, partout, neuve, {}, null]) assert.equal(estCompteDemo(p), false);
});

test('les comptes de démonstration se montrent seulement dans Démo', () => {
  assert.deepEqual(sansComptesDemo(TOUS, 'etab-2').map((p) => p.id), ['v', 'c', 'n']);
  assert.deepEqual(sansComptesDemo(TOUS, null).map((p) => p.id), ['v', 'c', 'n']);
  assert.deepEqual(sansComptesDemo(TOUS, ETABLISSEMENT_DEMO).map((p) => p.id), ['f', 'v', 'c', 'n']);
  assert.deepEqual(sansComptesDemo(undefined, 'etab-2'), []);
});
