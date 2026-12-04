// node --test : règle de chevauchement du planning (planningModeles.js), la
// même que le serveur (planning_appliquer, étapes 9 et 10, lot P0-B-E3, E3-C1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chevauche, chevaucheHoraire, horairesDuModele } from './planningModeles.js';
import { dureeHeures } from './dureeHoraire.js';

test('service coupé aux bornes jointives : aucun chevauchement', () => {
  assert.equal(chevauche('10:00', '14:00', '14:00', '18:00'), false);
  assert.equal(chevauche('14:00', '18:00', '18:00', '22:00'), false);
  assert.equal(chevauche('10:00', '14:00', '13:59', '18:00'), true);
});

test('horaire de nuit : il recoupe la soirée du même jour, pas le matin', () => {
  assert.equal(dureeHeures('18:00', '01:30'), 7.5, 'même règle que la durée');
  assert.equal(chevauche('18:00', '01:30', '20:00', '23:00'), true);
  assert.equal(chevauche('20:00', '23:00', '18:00', '01:30'), true);
  assert.equal(chevauche('22:00', '02:00', '23:00', '01:00'), true, 'deux nuits');
  assert.equal(chevauche('18:00', '01:30', '08:00', '12:00'), false, 'le matin du même jour est avant la nuit');
});

test('horaire vide (fin égale au début) : il ne recoupe rien', () => {
  assert.equal(chevauche('12:00', '12:00', '10:00', '14:00'), false);
  assert.equal(chevauche('10:00', '14:00', '12:00', '12:00'), false);
});

test('deux dates : la nuit du lundi recoupe le mardi matin, dans les deux sens', () => {
  const lundi = { date: '2026-11-02', debut: '22:00', fin: '03:00' };
  const mardi = { date: '2026-11-03', debut: '01:00', fin: '05:00' };
  assert.equal(chevaucheHoraire(lundi, mardi), true);
  assert.equal(chevaucheHoraire(mardi, lundi), true);
  assert.equal(chevaucheHoraire(lundi, { ...mardi, debut: '03:00', fin: '07:00' }), false, 'bornes jointives au lendemain');
  assert.equal(chevaucheHoraire({ ...lundi, debut: '18:00', fin: '23:00' }, mardi), false, 'soirée sans nuit');
  assert.equal(chevaucheHoraire(lundi, { ...mardi, date: '2026-11-04' }), false, 'plus d\'un jour d\'écart');
  assert.equal(chevaucheHoraire({ date: '2026-10-31', debut: '22:00', fin: '04:00' }, { date: '2026-11-01', debut: '02:00', fin: '06:00' }), true, 'changement de mois');
});

test('horairesDuModele laisse de côté un segment qui recoupe la nuit de la veille', () => {
  const veille = { id: 'v', userId: 'marco', date: '2026-11-02', debut: '22:00', fin: '03:00' };
  const modele = { segments: [{ debut: '01:00', fin: '05:00' }, { debut: '10:00', fin: '14:00' }] };
  const { aCreer, ignores } = horairesDuModele(modele, { userId: 'marco', date: '2026-11-03', etablissementId: 'e1', existants: [veille] });
  assert.equal(ignores, 1);
  assert.deepEqual(aCreer.map(c => `${c.debut}-${c.fin}`), ['10:00-14:00']);
});
