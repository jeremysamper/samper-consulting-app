// Tests node des règles de connexion-pin : node --test supabase/functions/connexion-pin/logique.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ORIGINES, RE_CODE, RE_ID, RE_JETON, RE_PIN, RE_UUID, chargeJwt, egalTempsConstant, hex, heureDuGeste, interrupteurActif, jetonPorteur,
  jetonPosteNeuf, methodesJwt, normaliserCode, originesAdmises, pinEvident, poivreValable, reseauDe,
} from './logique.js';

test('pinEvident : chiffres répétés, suites, ABAB, AABB, pavé, années', () => {
  for (const pin of ['0000', '9999', '1234', '6789', '4321', '3210', '1212', '9090', '1122', '0011',
    '2580', '0852', '1470', '3690', '7890', '0987', '1004', '6969', '1950', '1987', '2026', '2029']) {
    assert.equal(pinEvident(pin), true, pin);
  }
  for (const pin of ['3817', '9402', '5063', '1949', '2030', '7316', '0472', '8591']) {
    assert.equal(pinEvident(pin), false, pin);
  }
});

test('pinEvident : refuse ce qui n\'est pas quatre chiffres', () => {
  for (const pin of ['', '123', '12345', 'abcd', ' 382', null, undefined, 3817]) assert.equal(pinEvident(pin), true, String(pin));
});

test('pinEvident : environ 3 % des PIN refusés', () => {
  let refuses = 0;
  for (let n = 0; n < 10000; n += 1) if (pinEvident(String(n).padStart(4, '0'))) refuses += 1;
  assert.ok(refuses > 200 && refuses < 400, `${refuses} refusés`);
});

test('borne : identifiant du geste et heure du geste', () => {
  assert.ok(RE_UUID.test('3f2b8c1e-0d4a-4f6b-9a77-1c2d3e4f5a6b'));
  assert.ok(!RE_UUID.test('3f2b8c1e0d4a4f6b9a771c2d3e4f5a6b'));
  assert.equal(heureDuGeste(undefined), null);
  assert.equal(heureDuGeste(null), null);
  assert.equal(heureDuGeste('2026-12-24T09:12:00.000Z'), '2026-12-24T09:12:00.000Z');
  for (const brut of ['hier', '', 12, {}, '2026-12-24T09:12:00.000Z'.padEnd(60, ' ')]) assert.equal(heureDuGeste(brut), undefined, String(brut));
});

test('reseauDe : une IPv6 compte par réseau de 64 bits, une IPv4 par adresse', () => {
  for (const [brut, attendu] of [
    ['203.0.113.7', '203.0.113.7'], [' 203.0.113.7 ', '203.0.113.7'],
    ['2001:db8:1:2::1', '2001:db8:1:2::/64'], ['2001:0DB8:0001:0002:ffff:1:2:3', '2001:db8:1:2::/64'],
    ['2001:db8:1:3::1', '2001:db8:1:3::/64'], ['2001:db8::', '2001:db8:0:0::/64'], ['::1', '0:0:0:0::/64'],
    ['1:2:3:4:5:6:7::', '1:2:3:4::/64'], ['::2:3:4:5:6:7:8', '0:2:3:4::/64'],
    ['::ffff:203.0.113.7', '203.0.113.7'], ['::ffff:cb00:7107', '203.0.113.7'], ['64:ff9b::203.0.113.7', '64:ff9b:0:0::/64'],
  ]) assert.equal(reseauDe(brut), attendu, brut);
  for (const brut of ['', null, undefined, 'abc', '203.0.113', '203.0.113.256', '1:2:3', '1::2::3', '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7:8::', '12345::', '::ffff:203.0.113.999', ':1:2:3:4:5:6:7', 'x'.repeat(80)]) assert.equal(reseauDe(brut), null, String(brut));
});

test('normaliserCode : minuscules, espaces et tirets', () => {
  assert.equal(normaliserCode(' k7m2-q9xr '), 'K7M2Q9XR');
  assert.equal(normaliserCode('k7m2 q9xr'), 'K7M2Q9XR');
  assert.ok(RE_CODE.test(normaliserCode('k7m2-q9xr')));
  assert.ok(!RE_CODE.test(normaliserCode('k7m2-q9x0')), 'le zéro n\'est pas dans l\'alphabet');
  assert.equal(normaliserCode(null), '');
});

test('egalTempsConstant : égalité exacte seulement', () => {
  const a = 'a'.repeat(64);
  assert.equal(egalTempsConstant(a, a), true);
  assert.equal(egalTempsConstant(a, 'a'.repeat(63) + 'b'), false);
  assert.equal(egalTempsConstant(a, 'a'.repeat(63)), false);
  assert.equal(egalTempsConstant(a, null), false);
});

test('interrupteurActif et poivreValable', () => {
  for (const v of ['1', 'true', 'oui', 'on', ' ON ']) assert.equal(interrupteurActif(v), true, v);
  for (const v of ['', '0', 'false', 'non', undefined, null]) assert.equal(interrupteurActif(v), false, String(v));
  assert.equal(poivreValable('x'.repeat(32)), true);
  assert.equal(poivreValable('x'.repeat(31)), false);
  assert.equal(poivreValable(undefined), false);
});

test('originesAdmises : l\'app, l\'ancienne adresse, et les seules origines exactes ajoutées', () => {
  assert.deepEqual(originesAdmises(undefined), ORIGINES);
  const o = originesAdmises(' https://sc-app-git-x-samper-consulting.vercel.app , http://evil.test, https://a.test/chemin, *');
  assert.ok(o.includes('https://sc-app-git-x-samper-consulting.vercel.app'));
  assert.ok(!o.includes('http://evil.test'));
  assert.ok(!o.some((x) => x.includes('/chemin') || x === '*'));
});

test('chargeJwt, methodesJwt, jetonPorteur', () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', session_id: 's1', amr: [{ method: 'otp', timestamp: 1 }], nom: 'Zoé' })}.sig`;
  assert.deepEqual(chargeJwt(jwt), { sub: 'u1', session_id: 's1', amr: [{ method: 'otp', timestamp: 1 }], nom: 'Zoé' });
  assert.deepEqual(methodesJwt(chargeJwt(jwt)), ['otp']);
  assert.deepEqual(methodesJwt({ amr: ['password', { method: 'totp' }, 3] }), ['password', 'totp']);
  assert.equal(chargeJwt('pas.un.jeton'), null);
  assert.equal(chargeJwt('a.b'), null);
  assert.equal(jetonPorteur(`Bearer ${jwt}`), jwt);
  assert.equal(jetonPorteur('Basic abc'), null);
  assert.equal(jetonPorteur(null), null);
});

test('formats : jeton, PIN, identifiant, hex', () => {
  assert.ok(RE_JETON.test('0123456789abcdef'.repeat(4)));
  assert.ok(!RE_JETON.test('0123456789ABCDEF'.repeat(4)));
  assert.ok(RE_PIN.test('0472') && !RE_PIN.test('047'));
  assert.ok(RE_ID.test('00000000-0000-4000-8000-000000000010') && !RE_ID.test("x' or 1=1"));
  assert.equal(hex(new Uint8Array([0, 15, 255]).buffer), '000fff');
});

test('jetonPosteNeuf : 64 chiffres hexadécimaux, jamais deux fois le même', () => {
  const jetons = Array.from({ length: 50 }, jetonPosteNeuf);
  assert.ok(jetons.every((j) => RE_JETON.test(j)));
  assert.equal(new Set(jetons).size, 50);
});
