// node --test : appels des tables (lot 3 de la carte par QR).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  APPEL_MAX_MS, annonceAppel, appelsNeufs, appelsParTablee, appelsVisibles, minutesDepuis, pastilleAppels,
} from './appelsTable.js';
import { aFaireMaintenant } from './accueilCaisse.js';

const T0 = Date.parse('2026-12-03T19:00:00Z');
const il_y_a = (min) => new Date(T0 - min * 60000).toISOString();
const appel = (id, table_id, type, min, table_nom = table_id.replace('tb-', '')) => ({ id, table_id, table_nom, type, created_at: il_y_a(min) });

test('appels visibles : moins de 30 minutes, les plus anciens d\'abord', () => {
  const v = appelsVisibles([
    appel('a', 'tb-1', 'serveur', 2),
    appel('b', 'tb-2', 'addition', 12),
    appel('c', 'tb-3', 'serveur', 30),
    appel('d', 'tb-4', 'dessert', 1),
    { id: 'e', table_id: 'tb-5', type: 'serveur', created_at: 'pas une date' },
    null,
  ], T0);
  assert.deepEqual(v.map((a) => a.id), ['b', 'a']);
  assert.equal(APPEL_MAX_MS, 1800000);
  assert.equal(minutesDepuis(appel('x', 'tb-1', 'serveur', 7), T0), 7);
});

test('appels par tablée : une table réunie revient à sa principale', () => {
  const m = appelsParTablee(
    [appel('a', 'tb-1', 'serveur', 2), appel('b', 'tb-2', 'addition', 3), appel('c', 'tb-9', 'serveur', 1)],
    (id) => (id === 'tb-2' ? 'tb-1' : id),
  );
  assert.deepEqual([...m.keys()], ['tb-1', 'tb-9']);
  assert.equal(pastilleAppels(m.get('tb-1')), 'Serveur, Addition');
  assert.equal(pastilleAppels(m.get('tb-9')), 'Serveur');
  assert.equal(pastilleAppels([]), '');
});

test('annonce et appels neufs', () => {
  assert.equal(annonceAppel(appel('a', 'tb-7', 'serveur', 0)), 'Table 7 : appelle le serveur.');
  assert.equal(annonceAppel(appel('b', 'tb-t', 'addition', 0, 'Terrasse 2')), "Table Terrasse 2 : demande l'addition.");
  assert.equal(annonceAppel(appel('c', 'tb-t', 'addition', 0, 'Table haute')), "Table haute : demande l'addition.");
  const liste = [appel('a', 'tb-1', 'serveur', 2), appel('b', 'tb-2', 'addition', 1)];
  assert.deepEqual(appelsNeufs(null, liste), []);
  assert.deepEqual(appelsNeufs(new Set(['a']), liste).map((a) => a.id), ['b']);
});

test('à faire maintenant : les appels en tête, du plus ancien au plus récent', () => {
  const tablees = [{ table: { id: 'tb-3', nom: '3' }, ticket: { id: 't3' }, e: { prets: 2 }, etat: 'pret' }];
  const liste = aFaireMaintenant({
    tablees,
    appels: [appel('b', 'tb-2', 'addition', 4), appel('a', 'tb-1', 'serveur', 9)],
  });
  assert.deepEqual(liste.map((x) => x.cle), ['a-a', 'a-b', 'p-t3']);
  assert.equal(liste[0].type, 'appel');
  assert.equal(liste[0].appel.type, 'serveur');
  assert.deepEqual(aFaireMaintenant({ tablees }).map((x) => x.cle), ['p-t3']);
});
