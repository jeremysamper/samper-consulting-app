import test from 'node:test';
import assert from 'node:assert/strict';
import { droitsAction, manageableModules, roles } from '../moduleConfig.js';
import { departDuRole, estAjustee, estReserveAUnAutreRole, etatModule, gestesDuModule, reglerAcces, reglerGeste } from './droits.js';

const depart = (role, base = {}) => departDuRole(role, base);
const actifs = (e) => e.gestes.filter((g) => g.actif).map((g) => g.id);

test('chaque geste a sa phrase, jamais un verbe seul', () => {
  for (const g of [...manageableModules.map((m) => [m.id, m.permet]), ...droitsAction.map((d) => [d.id, d.label])]) {
    assert.ok(g[1] && g[1].trim().split(' ').length >= 3, `${g[0]} : ${g[1]}`);
    assert.ok(!/gérer/i.test(g[1]), `${g[0]} : ${g[1]}`);
  }
});

test('la carte des boissons tient en une case, qui règle ses deux clés', () => {
  assert.deepEqual(gestesDuModule('serveur', 'boissons').map((g) => g.id), ['boissons']);
  const base = depart('serveur');
  const ecarts = reglerGeste('serveur', base, {}, 'boissons', 'boissons', true);
  assert.deepEqual(ecarts, { 'manage:boissons': true, 'manage:carte_boissons': true });
  assert.deepEqual(reglerGeste('serveur', base, ecarts, 'boissons', 'boissons', false), {});
});

test('cocher les fiches coche aussi les cartes ; décocher les cartes décoche les fiches', () => {
  const base = depart('cuisinier');
  const coche = reglerGeste('cuisinier', base, {}, 'recettes', 'fiches', true);
  assert.deepEqual(coche, { 'manage:recettes': true, 'manage:fiches': true });
  assert.deepEqual(actifs(etatModule('cuisinier', base, coche, 'recettes')), ['recettes', 'fiches']);
  assert.deepEqual(reglerGeste('cuisinier', base, coche, 'recettes', 'recettes', false), {});
});

test('les coûts se donnent seuls, sans les cartes', () => {
  const base = depart('cuisinier');
  assert.deepEqual(reglerGeste('cuisinier', base, {}, 'recettes', 'chiffrage', true), { 'manage:chiffrage': true });
});

test('revenir à la valeur du rôle retire l’écart', () => {
  const base = depart('cuisinier');
  const sans = reglerGeste('cuisinier', base, {}, 'mep', 'mep', false);
  assert.deepEqual(sans, { 'manage:mep': false });
  assert.ok(etatModule('cuisinier', base, sans, 'mep').ajuste);
  assert.deepEqual(reglerGeste('cuisinier', base, sans, 'mep', 'mep', true), {});
  const caisse = reglerAcces('cuisinier', base, {}, 'caisse', true);
  assert.deepEqual(caisse, { caisse: true });
  assert.deepEqual(reglerAcces('cuisinier', base, caisse, 'caisse', false), {});
});

test('un ancien écart égal au rôle, ou d’un module disparu, n’ajuste rien', () => {
  const base = depart('cuisinier', { cuisinier: { spa: true } });
  const modules = [{ permKey: 'spa' }, { permKey: 'haccp' }, { permKey: 'recettes' }];
  assert.equal(estAjustee('cuisinier', base, { spa: false, pos: false }, modules), false);
  assert.equal(estAjustee('cuisinier', base, { haccp: false }, modules), true);
});

test('un geste que la base refuse au rôle n’a pas de case', () => {
  assert.deepEqual(gestesDuModule('patron', 'mep'), []);
  assert.deepEqual(gestesDuModule('cuisinier', 'points'), []);
  assert.equal(gestesDuModule('cuisinier', 'mep').length, 1);
});

test('un module réservé reste fermé, même avec un écart', () => {
  assert.ok(estReserveAUnAutreRole('serveur', 'kds'));
  assert.equal(etatModule('serveur', depart('serveur'), { kds: true }, 'kds').acces, false);
  for (const role of Object.keys(roles)) assert.equal(estReserveAUnAutreRole(role, 'haccp'), false);
});

test('un module fermé ne montre aucun geste', () => {
  assert.deepEqual(etatModule('cuisinier', depart('cuisinier'), { haccp: false }, 'haccp').gestes, []);
});
