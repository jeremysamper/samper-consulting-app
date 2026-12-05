// Compatibilité du client, registre B (lot P0-B-E3, E3-03).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPACITES_CLIENT, COMPATIBILITE_INCONNUE, PROTOCOLE_COMPATIBILITE,
  evaluerCompatibilite, getCompatibilite, lireCompatibilite, operationSuspendue,
  reinitialiserCompatibilite, subscribeCompatibilite, suivreCompatibilite,
} from './compatibilite.js';

const registre = (capacites) => ({ protocole: 1, capacites });
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

beforeEach(() => reinitialiserCompatibilite());

test('capacités fonctionnelles, jamais un numéro de version ni un SHA', () => {
  assert.equal(PROTOCOLE_COMPATIBILITE, 1);
  assert.ok(Object.isFrozen(CAPACITES_CLIENT));
  for (const c of CAPACITES_CLIENT) assert.match(c, /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, c);
  assert.ok(!CAPACITES_CLIENT.some((c) => /\d+\.\d+|[0-9a-f]{7,}/.test(c)));
  assert.ok(CAPACITES_CLIENT.includes('planning.suppression.serveur'));
});

test('registre vide ou capacités toutes portées : compatible', () => {
  assert.equal(evaluerCompatibilite(registre([])).etat, 'compatible');
  const r = evaluerCompatibilite(registre(CAPACITES_CLIENT.map((capacite) => ({ capacite, niveau: 3, module: 'x', operations: ['x.y'], message: 'm' }))));
  assert.deepEqual({ ...r }, { etat: 'compatible', niveau: 0, manquantes: [], operationsSuspendues: [], messages: [] });
});

test('trois niveaux : le plus haut des capacités manquantes ; seuls 2 et 3 suspendent et parlent', () => {
  const r1 = evaluerCompatibilite(registre([{ capacite: 'caisse.v9', niveau: 1, module: 'caisse', operations: ['caisse.encaisser'], message: 'Améliorations' }]));
  assert.deepEqual({ ...r1 }, { etat: 'ordinaire', niveau: 1, manquantes: ['caisse.v9'], operationsSuspendues: [], messages: [] });
  const r2 = evaluerCompatibilite(registre([
    { capacite: 'planning.versions', niveau: 2, module: 'planning', operations: ['planning.dupliquer', 'planning.supprimer'], message: '  Dupliquer demande la dernière version.  ' },
    { capacite: 'caisse.v9', niveau: 1, module: 'caisse', operations: ['caisse.encaisser'], message: 'ignoré' },
  ]));
  assert.equal(r2.etat, 'requise');
  assert.deepEqual(r2.operationsSuspendues, ['planning.dupliquer', 'planning.supprimer']);
  assert.deepEqual(r2.messages, ['Dupliquer demande la dernière version.']);
  const r3 = evaluerCompatibilite(registre([
    { capacite: 'absences.soldes.serveur', niveau: 3, module: 'absences', operations: ['absences.solde'], message: 'Soldes' },
    { capacite: 'planning.versions', niveau: 2, module: 'planning', operations: ['planning.dupliquer'], message: 'Soldes' },
  ]));
  assert.equal(r3.etat, 'critique');
  assert.deepEqual(r3.manquantes, ['absences.soldes.serveur', 'planning.versions']);
  assert.deepEqual(r3.operationsSuspendues, ['absences.solde', 'planning.dupliquer']);
  assert.deepEqual(r3.messages, ['Soldes'], 'messages dédoublonnés');
});

test('registre illisible, protocole inconnu ou plus récent : inconnu, comme avant', () => {
  for (const r of [null, undefined, 'x', 42, {}, { protocole: 0, capacites: [] }, { protocole: 1.5, capacites: [] }, { protocole: 2, capacites: [] }, { protocole: 1 }, { protocole: 1, capacites: {} }]) {
    assert.equal(evaluerCompatibilite(r), COMPATIBILITE_INCONNUE, JSON.stringify(r));
  }
});

test('lignes mal formées ignorées ; message borné', () => {
  const r = evaluerCompatibilite(registre([
    null, 'x', { capacite: '', niveau: 3 }, { capacite: 'a.b', niveau: 4 }, { capacite: 'a.c', niveau: '3' },
    { capacite: 'a.d', niveau: 2, operations: ['ok.op', '', 7, null], message: 'é'.repeat(400) },
  ]));
  assert.equal(r.etat, 'requise');
  assert.deepEqual(r.manquantes, ['a.d']);
  assert.deepEqual(r.operationsSuspendues, ['ok.op']);
  assert.equal(r.messages[0].length, 280);
});

test('lecture : publie l\'état, et operationSuspendue le suit', async () => {
  const vus = [];
  const stop = subscribeCompatibilite((e) => vus.push(e.etat));
  const db = { async compatibiliteLire() { return registre([{ capacite: 'x.y', niveau: 2, module: 'x', operations: ['x.agir'], message: '' }]); } };
  await lireCompatibilite(db);
  assert.equal(getCompatibilite().etat, 'requise');
  assert.equal(operationSuspendue('x.agir'), true);
  assert.equal(operationSuspendue('x.autre'), false);
  stop();
  assert.deepEqual(vus, ['requise']);
});

test('fonction absente de la base : inconnu ; erreur passagère : l\'état d\'avant tient', async () => {
  await lireCompatibilite({ async compatibiliteLire() { return registre([{ capacite: 'x.y', niveau: 3, module: 'x', operations: ['x.agir'] }]); } });
  assert.equal(getCompatibilite().etat, 'critique');
  await lireCompatibilite({ async compatibiliteLire() { throw new TypeError('Failed to fetch'); } });
  assert.equal(getCompatibilite().etat, 'critique', 'réseau');
  await lireCompatibilite({ async compatibiliteLire() { throw Object.assign(new Error('permission denied'), { code: '42501' }); } });
  assert.equal(getCompatibilite().etat, 'critique', 'session');
  for (const code of ['PGRST202', '42883']) {
    await lireCompatibilite({ async compatibiliteLire() { return registre([{ capacite: 'x.y', niveau: 3, module: 'x' }]); } });
    await lireCompatibilite({ async compatibiliteLire() { throw Object.assign(new Error('absente'), { code }); } });
    assert.equal(getCompatibilite(), COMPATIBILITE_INCONNUE, code);
  }
});

test('pont sans la méthode (démo ancienne, pas encore chargé) : aucun appel, état inchangé', async () => {
  assert.equal(await lireCompatibilite(null), COMPATIBILITE_INCONNUE);
  assert.equal(await lireCompatibilite({}), COMPATIBILITE_INCONNUE);
});

test('le client n\'écrit jamais : le pont n\'est appelé qu\'en lecture, sans argument', async () => {
  const appels = [];
  await lireCompatibilite({ async compatibiliteLire(...args) { appels.push(args); return registre([]); } });
  assert.deepEqual(appels, [[]]);
});

test('suivi : une lecture au départ, un seul suivi pour deux bandeaux, minuterie, arrêt au dernier relâché', async () => {
  let lectures = 0;
  const db = { async compatibiliteLire() { lectures += 1; return registre([]); } };
  const r1 = suivreCompatibilite(() => db, { intervalle: 30 });
  const r2 = suivreCompatibilite(() => db, { intervalle: 30 });
  await pause(5);
  assert.equal(lectures, 1, 'une seule lecture au départ');
  await pause(80);
  const pendant = lectures;
  assert.ok(pendant >= 2, `lectures périodiques (${pendant})`);
  r1();
  r1();
  await pause(50);
  assert.ok(lectures > pendant, 'le second bandeau garde le suivi');
  r2();
  const fin = lectures;
  await pause(80);
  assert.equal(lectures, fin, 'arrêté');
});
