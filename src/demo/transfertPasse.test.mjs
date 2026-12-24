// La table d'un ticket change : ses bons encore ouverts au passe suivent, ceux
// déjà partis gardent la leur. Miroir de la migration 20261222.
import test from 'node:test';
import assert from 'node:assert/strict';
import { precisionsDuPlat, suivreTransfert } from './rpc.js';

const base = () => ({
  salle_tables: [{ id: 't4', nom: '4' }, { id: 't8', nom: '8' }],
  kds_orders: [
    { id: 'a', ls_check_uuid: 'caisse:k1:1', status: 'open', completed_at: null, table_no: '4' },
    { id: 'b', ls_check_uuid: 'caisse:k1:2', status: 'done', completed_at: '2026-12-22T11:00:00Z', table_no: '4' },
    { id: 'c', ls_check_uuid: 'caisse:k2:1', status: 'open', completed_at: null, table_no: '4' },
  ],
});
const contexte = (db) => ({ db, maj: (table, ligne, valeurs) => Object.assign(ligne, valeurs) });
const numeros = (db) => db.kds_orders.map((o) => o.table_no);

test('le bon ouvert prend le numéro de la nouvelle table', () => {
  const db = base();
  suivreTransfert(contexte(db), { id: 'k1', statut: 'ouvert', table_id: 't8' });
  assert.deepEqual(numeros(db), ['8', '4', '4']);
});

test('sans table, le bon passe en direct ; un ticket réglé ne bouge plus', () => {
  const db = base();
  suivreTransfert(contexte(db), { id: 'k1', statut: 'ouvert', table_id: null });
  assert.equal(numeros(db)[0], 'Direct');
  suivreTransfert(contexte(db), { id: 'k1', statut: 'encaisse', table_id: 't8' });
  assert.equal(numeros(db)[0], 'Direct');
});

test('la note pour la cuisine arrive au passe', () => {
  assert.ok(JSON.stringify(precisionsDuPlat([], 'sauce à part')).includes('sauce à part'));
});
