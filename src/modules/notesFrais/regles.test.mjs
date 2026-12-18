// node --test : règles des notes de frais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chf, dateSuisse, droitsSurNote, lireMontant, sections, total } from './regles.js';

test('montant tapé au doigt', () => {
  assert.equal(lireMontant('12,50'), 12.5);
  assert.equal(lireMontant('12.5'), 12.5);
  assert.equal(lireMontant("CHF 1'234.50"), 1234.5);
  assert.equal(lireMontant('1 234,5'), 1234.5);
  assert.equal(lireMontant(' 8 '), 8);
  assert.equal(lireMontant('0'), null);
  assert.equal(lireMontant('-3'), null);
  assert.equal(lireMontant('12,345'), null);
  assert.equal(lireMontant('abc'), null);
  assert.equal(lireMontant(''), null);
  assert.equal(lireMontant('100001'), null);
});

test('montant affiché à la suisse', () => {
  assert.equal(chf(1234.5), "1'234.50");
  assert.equal(chf(0), '0.00');
  assert.equal(chf(1000000), "1'000'000.00");
});

test('total sans erreur d\'arrondi', () => {
  assert.equal(total([{ montant: 0.1 }, { montant: 0.2 }]), 0.3);
  assert.equal(total([{ montant: '19.95' }, { montant: 5.05 }]), 25);
  assert.equal(total([]), 0);
});

test('deux sections, chacune avec son total', () => {
  const notes = [
    { id: 'a', statut: 'a_traiter', montant: 10, dateTicket: '2026-12-10', creeLe: '2026-12-10T09:00:00Z' },
    { id: 'b', statut: 'traite', montant: 20, traiteLe: '2026-12-12T09:00:00Z' },
    { id: 'c', statut: 'a_traiter', montant: 5.5, dateTicket: '2026-12-08', creeLe: '2026-12-11T09:00:00Z' },
    { id: 'd', statut: 'traite', montant: 1.25, traiteLe: '2026-12-15T09:00:00Z' },
  ];
  const s = sections(notes);
  assert.deepEqual(s.aTraiter.notes.map((n) => n.id), ['c', 'a']);
  assert.equal(s.aTraiter.total, 15.5);
  assert.equal(s.aTraiter.nombre, 2);
  assert.deepEqual(s.traitees.notes.map((n) => n.id), ['d', 'b']);
  assert.equal(s.traitees.total, 21.25);
});

test('date en clair', () => {
  assert.equal(dateSuisse('2026-12-08'), '08.12.2026');
  assert.equal(dateSuisse(null), '');
});

test('droits sur une note, miroir des politiques', () => {
  const sienne = { creePar: 'u1', statut: 'a_traiter' };
  const traitee = { creePar: 'u1', statut: 'traite' };
  const autre = { creePar: 'u2', statut: 'a_traiter' };
  assert.deepEqual(droitsSurNote(sienne, { userId: 'u1', gere: false }), { modifier: true, supprimer: true, traiter: false });
  assert.deepEqual(droitsSurNote(traitee, { userId: 'u1', gere: false }), { modifier: false, supprimer: false, traiter: false });
  assert.deepEqual(droitsSurNote(autre, { userId: 'u1', gere: false }), { modifier: false, supprimer: false, traiter: false });
  assert.deepEqual(droitsSurNote(traitee, { userId: 'u9', gere: true }), { modifier: true, supprimer: true, traiter: true });
});
