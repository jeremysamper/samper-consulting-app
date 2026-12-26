import test from 'node:test';
import assert from 'node:assert/strict';
import { dernierLundi, doitTourner, momentDeLaDemo } from './demo-de-la-semaine.mjs';

const lundi = (iso) => dernierLundi(new Date(iso)).toISOString();

test('la démo suit le dernier lundi à 4 h, heure suisse', () => {
  assert.equal(lundi('2026-12-26T02:30:00Z'), '2026-12-21T03:00:00.000Z');
  assert.equal(lundi('2026-12-28T02:59:00Z'), '2026-12-21T03:00:00.000Z');
  assert.equal(lundi('2026-12-28T03:00:00Z'), '2026-12-28T03:00:00.000Z');
  assert.equal(lundi('2027-01-03T22:59:00Z'), '2026-12-28T03:00:00.000Z');
  // Dimanche soir à Londres, déjà lundi à Zurich, mais avant 4 h.
  assert.equal(lundi('2027-01-03T23:30:00Z'), '2026-12-28T03:00:00.000Z');
});

test('l’heure d’été garde 4 h en Suisse', () => {
  assert.equal(lundi('2027-03-29T12:00:00Z'), '2027-03-29T02:00:00.000Z');
  assert.equal(lundi('2027-07-07T12:00:00Z'), '2027-07-05T02:00:00.000Z');
  assert.equal(lundi('2027-11-01T12:00:00Z'), '2027-11-01T03:00:00.000Z');
});

test('une date demandée avance la démo, jamais dans le passé ni dans le futur', () => {
  const samedi = new Date('2026-12-26T12:00:00Z');
  const moment = (d) => momentDeLaDemo(samedi, d).toISOString();
  assert.equal(moment('2026-12-26T03:30:00+01:00'), '2026-12-26T02:30:00.000Z');
  assert.equal(moment('2026-12-01T00:00:00Z'), '2026-12-21T03:00:00.000Z');
  assert.equal(moment('2026-12-27T00:00:00Z'), '2026-12-21T03:00:00.000Z');
  assert.equal(moment(undefined), '2026-12-21T03:00:00.000Z');
  assert.equal(moment('pas une date'), '2026-12-21T03:00:00.000Z');
  // Le lundi suivant reprend la main.
  assert.equal(momentDeLaDemo(new Date('2026-12-28T12:00:00Z'), '2026-12-26T03:30:00+01:00').toISOString(), '2026-12-28T03:00:00.000Z');
});

test('seule la production fige la démo', () => {
  assert.equal(doitTourner({ VERCEL_ENV: 'production' }, []), true);
  assert.equal(doitTourner({ VERCEL_ENV: 'preview' }, []), false);
  assert.equal(doitTourner({}, []), false);
  assert.equal(doitTourner({}, ['--essai']), true);
});
