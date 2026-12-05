// node --test : moment du jour d'un horaire (planningModeles.js), lu à son
// heure de début : le matin jusqu'à 15 h, le soir à partir de 15 h.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fondMoment, momentHoraire } from './planningModeles.js';

test('avant 15 h : matin', () => {
  assert.equal(momentHoraire('06:00'), 'matin');
  assert.equal(momentHoraire('10:00'), 'matin');
  assert.equal(momentHoraire('14:59'), 'matin');
});

test('à partir de 15 h : soir', () => {
  assert.equal(momentHoraire('15:00'), 'soir');
  assert.equal(momentHoraire('17:00'), 'soir');
  assert.equal(momentHoraire('23:30'), 'soir');
});

test('un horaire du matin qui finit le soir reste du matin', () => {
  assert.equal(momentHoraire('08:00'), 'matin');
});

test('sans heure de début : fond neutre', () => {
  assert.equal(momentHoraire(''), null);
  assert.equal(momentHoraire(undefined), null);
  assert.equal(fondMoment(null), null);
});

test('les fonds lisent les jetons de service', () => {
  assert.equal(fondMoment('10:00'), 'var(--svc-midi-bg)');
  assert.equal(fondMoment('18:00'), 'var(--svc-soir-bg)');
});
