// Liste des comptes oubliée à la fin d'une session (B1-QA, D12) : tests purs,
// node --test. Le parcours sur l'appareil est e2e/pwa/appareil-partage-utilisateurs.pwa.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';

// Stockage de l'appareil simulé : storage.js lit globalThis.localStorage.
const memoire = new Map();
globalThis.localStorage = {
  getItem: (k) => (memoire.has(k) ? memoire.get(k) : null),
  setItem: (k, v) => { memoire.set(k, String(v)); },
  removeItem: (k) => { memoire.delete(k); },
};

const { CLE_COMPTES_APPAREIL, oublierComptesSession } = await import('./demoData.js');

test('oublierComptesSession : retire la clé de l\'appareil et vide la liste lue par la session', () => {
  memoire.clear();
  memoire.set(CLE_COMPTES_APPAREIL, JSON.stringify([{ id: 'a1', email: 'personne@essai.test' }]));
  memoire.set('sc_permissions_perso', '{"userId":"b1"}');
  memoire.set('sc_tdb_disposition', '{"v":1}');
  globalThis.window = { DEMO_DATA: { utilisateurs: [{ id: 'a1' }, { id: 'b1' }], etablissements: [{ id: 'etab-alpha' }] } };
  oublierComptesSession();
  assert.equal(memoire.has(CLE_COMPTES_APPAREIL), false);
  assert.deepEqual(globalThis.window.DEMO_DATA.utilisateurs, []);
  // Aucune purge générale : le reste de l'appareil et de la mémoire ne bouge pas.
  assert.equal(memoire.get('sc_permissions_perso'), '{"userId":"b1"}');
  assert.equal(memoire.get('sc_tdb_disposition'), '{"v":1}');
  assert.deepEqual(globalThis.window.DEMO_DATA.etablissements, [{ id: 'etab-alpha' }]);
});

test('oublierComptesSession : sans données chargées ni fenêtre, rien ne casse', () => {
  memoire.clear();
  memoire.set(CLE_COMPTES_APPAREIL, '[]');
  globalThis.window = {};
  assert.doesNotThrow(() => oublierComptesSession());
  assert.equal(memoire.has(CLE_COMPTES_APPAREIL), false);
  delete globalThis.window;
  assert.doesNotThrow(() => oublierComptesSession());
});

test('la clé retirée est celle que Rôles et accès écrivait avant le correctif', () => {
  assert.equal(CLE_COMPTES_APPAREIL, 'sc_utilisateurs');
});
