// node --test : contrôle de la fenêtre « Un horaire » (controleHoraire.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controleHoraire } from './controleHoraire.js';

const existant = (id, userId, date, debut, fin) => ({ id, userId, date, debut, fin });
const midi = existant('s1', 'u1', '2026-12-10', '11:00', '15:00');

test('chevauchement avec un autre horaire de la même personne le même jour : refusé', () => {
  const r = controleHoraire({ horaire: { userId: 'u1', date: '2026-12-10', debut: '14:00', fin: '18:00' }, existants: [midi], absences: [] });
  assert.equal(r.conflit, midi);
});

test('service coupé, autre personne, autre jour : rien à dire', () => {
  const autres = [midi, existant('s2', 'u2', '2026-12-10', '14:00', '18:00'), existant('s3', 'u1', '2026-12-11', '14:00', '18:00')];
  const r = controleHoraire({ horaire: { userId: 'u1', date: '2026-12-10', debut: '17:30', fin: '22:00' }, existants: autres, absences: [] });
  assert.equal(r.conflit, null);
  assert.equal(r.absence, null);
});

test('un horaire modifié ne se compare pas à lui-même', () => {
  const r = controleHoraire({ horaire: { ...midi, fin: '15:30' }, existants: [midi], absences: [] });
  assert.equal(r.conflit, null);
});

test('absence acceptée ce jour-là : dite, pas refusée ; une demande en attente ne compte pas', () => {
  const vacances = { userId: 'u1', motif: 'vacances', dateDebut: '2026-12-09', dateFin: '2026-12-11', statut: 'acceptee' };
  const demande = { userId: 'u1', motif: 'conge', dateDebut: '2026-12-12', dateFin: '2026-12-12', statut: 'demande' };
  const r = controleHoraire({ horaire: { userId: 'u1', date: '2026-12-10', debut: '09:00', fin: '14:00' }, existants: [], absences: [vacances, demande] });
  assert.equal(r.conflit, null);
  assert.equal(r.absence, vacances);
  const r2 = controleHoraire({ horaire: { userId: 'u1', date: '2026-12-12', debut: '09:00', fin: '14:00' }, existants: [], absences: [vacances, demande] });
  assert.equal(r2.absence, null);
});

test('saisie incomplète : aucun contrôle (la fenêtre demande d\'abord les champs)', () => {
  const r = controleHoraire({ horaire: { userId: '', date: '2026-12-10', debut: '14:00', fin: '18:00' }, existants: [midi], absences: [] });
  assert.deepEqual(r, { conflit: null, absence: null });
});
