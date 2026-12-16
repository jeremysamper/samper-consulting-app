// Lancer : node --test src/carteDigitale/statuts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { statutsDesVersions, prochainChangement, trierVersions, versionEnLigne, gestesDuStatut } from './statuts.js';

const MAINTENANT = '2026-12-16T10:00:00Z';
const versions = [
  { id: 'a', etablissement_id: 'e1', mise_en_ligne_le: '2026-10-01T08:00:00Z', modifie_le: '2026-10-01T08:00:00Z' },
  { id: 'b', etablissement_id: 'e1', mise_en_ligne_le: '2026-12-01T08:00:00Z', modifie_le: '2026-12-01T08:00:00Z' },
  { id: 'c', etablissement_id: 'e1', mise_en_ligne_le: '2027-03-20T05:00:00Z', modifie_le: '2026-12-10T08:00:00Z' },
  { id: 'd', etablissement_id: 'e1', mise_en_ligne_le: null, modifie_le: '2026-12-15T08:00:00Z' },
];

const statuts = (liste, t = MAINTENANT) => Object.fromEntries(statutsDesVersions(liste, t).map((v) => [v.id, v.statut]));

test('quatre versions, quatre statuts', () => {
  assert.deepEqual(statuts(versions), { a: 'archivee', b: 'publiee', c: 'programmee', d: 'brouillon' });
  assert.equal(versionEnLigne(statutsDesVersions(versions, MAINTENANT)).id, 'b');
});

test('l\'heure d\'une version programmée passe : elle prend la place', () => {
  assert.deepEqual(statuts(versions, '2027-03-20T05:00:00Z'), { a: 'archivee', b: 'archivee', c: 'publiee', d: 'brouillon' });
  assert.deepEqual(statuts(versions, '2027-03-20T04:59:59.999Z'), { a: 'archivee', b: 'publiee', c: 'programmee', d: 'brouillon' });
  assert.equal(prochainChangement(versions, MAINTENANT), Date.parse('2027-03-20T05:00:00Z'));
  assert.equal(prochainChangement(versions, '2027-04-01T00:00:00Z'), null);
});

test('chaque maison a sa version en ligne', () => {
  const deux = [...versions, { id: 'x', etablissement_id: 'e2', mise_en_ligne_le: '2026-09-01T08:00:00Z' }];
  assert.equal(statuts(deux).x, 'publiee');
  assert.equal(statuts(deux).b, 'publiee');
});

test('sans version passée : aucune en ligne ; liste vide', () => {
  assert.deepEqual(statuts([versions[2], versions[3]]), { c: 'programmee', d: 'brouillon' });
  assert.deepEqual(statutsDesVersions(null, MAINTENANT), []);
  assert.equal(versionEnLigne([]), null);
});

test('tri de la liste et gestes permis', () => {
  const triees = trierVersions(statutsDesVersions(versions, MAINTENANT)).map((v) => v.id);
  assert.deepEqual(triees, ['c', 'b', 'd', 'a']);
  assert.deepEqual(gestesDuStatut('publiee'), { modifier: false, publier: false, programmer: false, deprogrammer: false, supprimer: false, restaurer: false, dupliquer: true });
  assert.equal(gestesDuStatut('programmee').deprogrammer, true);
  assert.equal(gestesDuStatut('programmee').supprimer, false);
  assert.equal(gestesDuStatut('brouillon').supprimer, true);
  assert.equal(gestesDuStatut('archivee').restaurer, true);
});
