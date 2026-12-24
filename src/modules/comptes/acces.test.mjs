// node --test : l'identifiant proposé suit la règle de la base, le mot de passe
// tiré au sort aussi, et un appareil échu ne compte plus comme connecté.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appareilsConnectes, genererMotDePasse, identifiantPropose } from './acces.js';

// La règle d'etablissement_acces_definir (20261224_etablissement_acces.sql).
const REGLE = /^[a-z0-9]([a-z0-9.-]{1,38})[a-z0-9]$/;

test("identifiant proposé : toujours accepté par la base", () => {
  assert.equal(identifiantPropose('Hôtel du Lac & Spa'), 'hotel-du-lac-spa');
  assert.equal(identifiantPropose("L'Œuf, Café"), 'l-oeuf-cafe');
  assert.equal(identifiantPropose('A'), 'etablissement-a');
  assert.equal(identifiantPropose(''), 'etablissement');
  for (const nom of ['Le Rucher', '  Été  ', 'x'.repeat(80), `${'abc '.repeat(20)}`, '株式', null, '42', '- - -']) {
    assert.match(identifiantPropose(nom), REGLE, String(nom));
  }
});

test('mot de passe : trois groupes de quatre, sans signe ambigu, jamais deux fois le même', () => {
  const tires = new Set();
  for (let i = 0; i < 200; i += 1) {
    const mot = genererMotDePasse();
    assert.match(mot, /^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/);
    tires.add(mot);
  }
  assert.equal(tires.size, 200);
});

test('mot de passe : un octet hors du dernier multiple est rejeté', () => {
  const lots = [[255, 254, 253, 252, 251, 250, 249, 248], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
  assert.equal(genererMotDePasse(() => lots.shift()), 'abcd-efgh-jkmn');
});

test('appareils connectés : ni déconnecté, ni échu', () => {
  const t = Date.parse('2026-12-24T12:00:00Z');
  const p = (id, expire, revoque = null) => ({ id, expire_le: expire, revoque_le: revoque });
  const postes = [
    p('a', '2027-01-20T12:00:00Z'), p('b', '2026-12-24T11:00:00Z'), p('c', '2027-01-20T12:00:00Z', '2026-12-20T08:00:00Z'), p('d', null),
  ];
  assert.deepEqual(appareilsConnectes(postes, t).map((x) => x.id), ['a', 'd']);
  assert.deepEqual(appareilsConnectes(null), []);
});
