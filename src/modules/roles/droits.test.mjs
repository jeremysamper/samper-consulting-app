import test from 'node:test';
import assert from 'node:assert/strict';
import { droitsAction, manageableModules, roles } from '../moduleConfig.js';
import { departDuRole, ecartsDuRole, estAjustee, estReserveAUnAutreRole, etatModule, gestesDuModule, reglerAcces, reglerGeste } from './droits.js';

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

test('retirer un module hors du pôle écrit le refus : la base ouvre encore la Caisse au responsable de cuisine', () => {
  const base = depart('resp_cuisine');
  const donnee = reglerAcces('resp_cuisine', base, {}, 'caisse', true);
  assert.deepEqual(donnee, { caisse: true });
  const retiree = reglerAcces('resp_cuisine', base, donnee, 'caisse', false);
  assert.deepEqual(retiree, { caisse: false });
  assert.equal(etatModule('resp_cuisine', base, retiree, 'caisse').ajuste, false);
  // Revenir au rôle garde ce refus, et retire le reste.
  assert.deepEqual(ecartsDuRole('resp_cuisine', { caisse: true, 'manage:mep': false, haccp: false, pos: true }), { caisse: false });
  assert.deepEqual(ecartsDuRole('patron', { caisse: false }), {});
});

test('fermer un module retire ses gestes, le rouvrir rend ceux du rôle', () => {
  const base = depart('serveur');
  const donne = reglerGeste('serveur', base, {}, 'groupes', 'groupes', true);
  assert.deepEqual(donne, { 'manage:groupes': true });
  const ferme = reglerAcces('serveur', base, donne, 'groupes', false);
  assert.deepEqual(ferme, { groupes: false });
  // Un droit que le rôle donne se refuse par écrit : la base ne lit que ce geste.
  const cuisine = depart('cuisinier');
  const sans = reglerAcces('cuisinier', cuisine, {}, 'mep', false);
  assert.deepEqual(sans, { mep: false, 'manage:mep': false });
  assert.deepEqual(reglerAcces('cuisinier', cuisine, sans, 'mep', true), {});
});

test('un geste resté donné sur un module fermé se voit', () => {
  const base = depart('serveur');
  assert.equal(etatModule('serveur', base, { 'manage:recettes': true }, 'recettes').ajuste, true);
  assert.equal(etatModule('serveur', base, { 'manage:recettes': false }, 'recettes').ajuste, false);
});

test('un geste donné dont le parent est décoché se voit, et part au premier réglage', () => {
  const base = depart('cuisinier');
  const cache = { 'manage:fiches': true, 'manage:recettes': false };
  const etat = etatModule('cuisinier', base, cache, 'recettes');
  assert.equal(etat.acces, true);
  assert.equal(etat.gestes.find((g) => g.id === 'fiches').actif, false);
  assert.equal(etat.ajuste, true);
  // Cocher le parent ne rallume pas un geste que l'écran montrait décoché.
  const coche = reglerGeste('cuisinier', base, { 'manage:fiches': true }, 'recettes', 'recettes', true);
  assert.equal('manage:fiches' in coche, false);
  // Un autre réglage du module l'efface aussi.
  const autre = reglerGeste('cuisinier', base, { 'manage:fiches': true }, 'recettes', 'chiffrage', true);
  assert.deepEqual(autre, { 'manage:chiffrage': true });
  // Coché avec son parent, il reste.
  assert.equal(etatModule('cuisinier', base, { 'manage:fiches': true, 'manage:recettes': true }, 'recettes').gestes.find((g) => g.id === 'fiches').actif, true);
});
