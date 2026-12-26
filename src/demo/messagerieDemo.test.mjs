// node --test : la doublure de la messagerie suit la migration 20261226c.
import test from 'node:test';
import assert from 'node:assert/strict';
import { creerRpcMessagerie, refusMessagePrive } from './messagerieDemo.js';

const RPC = creerRpcMessagerie();
const p = (id, etablissement_ids, plus = {}) => ({ id, prenom: id, nom: '', role: 'cuisinier', etablissement_ids, ...plus });
const base = (plus = {}) => ({
  etablissements: [{ id: 'A' }, { id: 'B' }, { id: 'F', actif: false }],
  profiles: [p('moi', ['A', 'F']), p('ines', ['A', 'B']), p('bruno', ['B']), p('ferme', ['F']), p('parti', ['A'], { actif: false }), p('cache', ['A'])],
  planning_masques: [{ etablissement_id: 'A', user_id: 'cache' }],
  private_messages: [
    { sender_id: 'parti', recipient_id: 'moi', read_at: null }, { sender_id: 'cache', recipient_id: 'moi', read_at: null },
    { sender_id: 'moi', recipient_id: 'bruno', read_at: null },
  ],
  ...plus,
});
const vus = (db, uid = 'moi') => RPC.messagerie_contacts({ db, uid }).map((c) => [c.user_id, c.ouvert]);
const envoi = (db, a, de = 'moi') => refusMessagePrive('INSERT', 'private_messages', { sender_id: de, recipient_id: a }, { db, uid: 'moi' });

test('même établissement seulement, sans personne masquée ; une conversation commencée reste à relire', () => {
  assert.deepEqual(vus(base()), [['ines', true], ['bruno', false], ['parti', false]]);
  assert.equal(RPC.messagerie_non_lus({ db: base(), uid: 'moi' }), 1, 'le message de la personne masquée ne compte pas');
});

test('masqué à la connexion, ou masqué soi-même : plus personne', () => {
  assert.deepEqual(vus(base({ demo_connexion_masques: [{ etablissement_id: 'A', user_id: 'ines' }] })), [['bruno', false], ['parti', false]]);
  assert.ok(!vus(base(), 'cache').some(([, ouvert]) => ouvert));
});

test('l\'envoi suit la même règle, et personne n\'écrit au nom d\'un autre', () => {
  const db = base();
  assert.equal(envoi(db, 'ines'), null);
  for (const a of ['bruno', 'ferme', 'parti', 'cache', 'moi']) assert.equal(envoi(db, a)?.code, '42501', a);
  assert.equal(envoi(db, 'ines', 'bruno')?.code, '42501');
  assert.equal(RPC.messagerie_peut_ecrire({ db, uid: 'moi' }, { p_destinataire: 'ines' }), true);
});
