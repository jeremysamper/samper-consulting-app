// node --test : chevauchement de deux créneaux du même jour (chevauche,
// planningModeles.js) et pose d'un modèle, qui en hérite (horairesDuModele).
// Une fin après minuit compte jusqu'au lendemain, comme pour la durée
// (dureeHoraire.js) ; une fin égale au début ne dure rien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELES_DEFAUT, chevauche, horairesDuModele } from './planningModeles.js';

test('deux services de jour qui se recouvrent : chevauchement', () => {
  assert.equal(chevauche('10:00', '15:00', '14:00', '18:00'), true);
  assert.equal(chevauche('14:00', '18:00', '10:00', '15:00'), true);
});

test('bornes adjacentes et service coupé : pas de chevauchement', () => {
  assert.equal(chevauche('10:00', '15:00', '15:00', '18:00'), false);
  assert.equal(chevauche('10:00', '15:00', '17:00', '23:00'), false);
});

test('deux services qui finissent après minuit : chevauchement', () => {
  assert.equal(chevauche('22:00', '02:00', '23:00', '01:00'), true);
  assert.equal(chevauche('23:00', '01:00', '22:00', '02:00'), true);
  assert.equal(chevauche('22:00', '02:00', '23:00', '03:00'), true);
  assert.equal(chevauche('22:00:00', '02:00:00', '23:00:00', '01:00:00'), true);
});

test('un service qui finit après minuit recouvre la soirée du même jour', () => {
  assert.equal(chevauche('22:00', '02:00', '20:00', '23:00'), true);
  assert.equal(chevauche('20:00', '23:00', '22:00', '02:00'), true);
  assert.equal(chevauche('08:00', '01:30', '18:00', '22:15'), true);
});

test('une fin à minuit compte jusqu\'à minuit, pas jusqu\'au début du jour', () => {
  assert.equal(chevauche('18:00', '00:00', '19:00', '23:00'), true);
  assert.equal(chevauche('17:00', '00:00', '23:30', '01:00'), true);
});

test('un service de nuit touche le soir qui finit à son début sans le chevaucher', () => {
  assert.equal(chevauche('17:00', '22:00', '22:00', '02:00'), false);
  assert.equal(chevauche('22:00', '02:00', '17:00', '22:00'), false);
});

test('même date : un créneau qui commence après minuit est le matin de ce jour', () => {
  assert.equal(chevauche('22:00', '02:00', '01:00', '03:00'), false);
});

test('fin égale au début : ne dure rien et n\'occupe pas la journée', () => {
  // L'horaire d'un pointage hors planning naît avec fin = début.
  assert.equal(chevauche('08:12', '08:12', '17:00', '23:00'), false);
  assert.equal(chevauche('17:00', '23:00', '08:12', '08:12'), false);
});

const base = { userId: 'u1', date: '2026-12-10', etablissementId: 'e1' };
const soir = MODELES_DEFAUT.find(m => m.id === 'soir');
const nuit = { id: 'nuit', nom: 'Nuit', segments: [{ typeShift: 'soir', debut: '22:00', fin: '02:00', pause: 0 }] };

test('pose d\'un modèle : un service qui finit après minuit fait laisser le soir de côté', () => {
  const existants = [{ userId: 'u1', date: '2026-12-10', debut: '22:00', fin: '02:00' }];
  const r = horairesDuModele(soir, { ...base, existants });
  assert.equal(r.aCreer.length, 0);
  assert.equal(r.ignores, 1);
});

test('pose d\'un modèle de nuit sur un service de nuit déjà posé : laissé de côté', () => {
  const existants = [{ userId: 'u1', date: '2026-12-10', debut: '23:00', fin: '01:00' }];
  const r = horairesDuModele(nuit, { ...base, existants });
  assert.equal(r.aCreer.length, 0);
  assert.equal(r.ignores, 1);
});

test('pose d\'un modèle : le pointage hors planning du matin ne bloque pas le soir', () => {
  const existants = [{ userId: 'u1', date: '2026-12-10', debut: '08:12', fin: '08:12' }];
  const r = horairesDuModele(soir, { ...base, existants });
  assert.equal(r.aCreer.length, 1);
  assert.equal(r.ignores, 0);
  assert.equal(r.aCreer[0].debut, '17:00');
});
