// node --test : ce qu'écrivent la fenêtre « Modifier l'horaire » et la
// correction du pointage (saisieHoraire.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { champsModifies, departLendemain, refusCorrection } from './saisieHoraire.js';
import { dureeMinutes } from './dureeHoraire.js';

// Un horaire tel que la fenêtre le reçoit à son ouverture (mapShiftFromDB).
const ouverture = {
  id: 'sh-283', etablissementId: 'etab-1', userId: 'u-ines', date: '2026-12-17', debut: '09:00', fin: '14:30',
  pause: 0, poste: '', typeShift: 'midi', statut: 'confirmé', pointageDebut: null, pointageFin: null,
  pointageFinAuto: false, pointageGardePar: null, pointageGardeLe: null, note: '',
};

test('fenêtre ouverte pendant un pointage : seul le poste changé part, l\'arrivée pointée reste celle de la base', () => {
  // L'arrivée est pointée à 08:58 sur un autre appareil pendant que la fenêtre
  // est ouverte ; sa saisie porte encore les heures pointées de l'ouverture.
  const saisie = { ...ouverture, poste: 'Garde-manger' };
  assert.deepEqual(champsModifies(ouverture, saisie), { poste: 'Garde-manger' });
});

test('les heures pointées et les autres colonnes ne partent jamais par la fenêtre', () => {
  const saisie = {
    ...ouverture, pointageDebut: '08:58', pointageFin: '14:40', pointageFinAuto: true,
    pointageGardePar: 'demo-patron', pointageGardeLe: '2026-12-17T15:00:00Z', note: 'note', etablissementId: 'etab-2',
  };
  assert.deepEqual(champsModifies(ouverture, saisie), {});
});

test('rien de changé : rien à écrire ; chaque champ changé part avec sa valeur', () => {
  assert.deepEqual(champsModifies(ouverture, { ...ouverture }), {});
  assert.deepEqual(
    champsModifies(ouverture, { ...ouverture, userId: 'u-julien', typeShift: 'continue', date: '2026-12-18', debut: '10:00', fin: '15:00', pause: 30, statut: 'modifié', poste: 'Pass' }),
    { userId: 'u-julien', typeShift: 'continue', date: '2026-12-18', debut: '10:00', fin: '15:00', pause: 30, statut: 'modifié', poste: 'Pass' },
  );
  // Un champ vidé puis laissé vide n'a pas changé ; une pause reste un nombre.
  assert.deepEqual(champsModifies({ ...ouverture, poste: null }, { ...ouverture, poste: '' }), {});
  assert.deepEqual(champsModifies(ouverture, { ...ouverture, pause: 0 }), {});
});

test('correction d\'un service fini après minuit : 17:28 à 00:15 part, le départ tombe le lendemain', () => {
  assert.equal(refusCorrection('17:28', '00:15'), null);
  assert.equal(departLendemain('17:28', '00:15'), true);
  // La durée lue partout ensuite : 6 h 47.
  assert.equal(dureeMinutes('17:28', '00:15'), 407);
});

test('correction : un départ dans la journée ne tombe pas le lendemain ; sans arrivée, il reste refusé', () => {
  assert.equal(departLendemain('09:03', '14:33'), false);
  assert.equal(departLendemain('23:04', '23:04'), false);
  assert.equal(departLendemain('17:28', ''), false);
  assert.equal(departLendemain('', '00:15'), false);
  assert.equal(refusCorrection('09:03', '14:33'), null);
  assert.equal(refusCorrection('09:03', null), null);
  assert.equal(refusCorrection(null, null), null);
  assert.equal(refusCorrection(null, '00:15'), 'Renseignez d\'abord l\'heure d\'arrivée.');
});
