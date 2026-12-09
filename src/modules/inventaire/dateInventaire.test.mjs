// node --test : date d'un inventaire (lot A, A1, D1 et C3).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { joursEntre, proposerDateDuJour, datePoseeDe, phraseDatePosee } from './dateInventaire.js';
import { zurichToday } from '../../utils/zurichTime.js';

const enCours = (date, lignes = [{ id: 'l1', stockReel: 2 }, { id: 'l2', stockReel: null }]) => ({ id: 'inv', date, statut: 'en cours', lignes });

test('D1 : trois jours, pas de proposition ; quatre jours, proposition', () => {
  assert.equal(joursEntre('2026-12-06', '2026-12-09'), 3);
  assert.equal(proposerDateDuJour(enCours('2026-12-06'), '2026-12-09'), false);
  assert.equal(joursEntre('2026-12-05', '2026-12-09'), 4);
  assert.equal(proposerDateDuJour(enCours('2026-12-05'), '2026-12-09'), true);
});

test('D1 : ni validé, ni sans quantité, ni daté du jour ou du futur', () => {
  assert.equal(proposerDateDuJour({ ...enCours('2026-11-01'), statut: 'validé' }, '2026-12-09'), false);
  assert.equal(proposerDateDuJour(enCours('2026-11-01', [{ id: 'l1', stockReel: null }]), '2026-12-09'), false, 'rien de compté : la base posera la date à la première quantité');
  assert.equal(proposerDateDuJour(enCours('2026-11-01', [{ id: 'l1', stockReel: 0 }]), '2026-12-09'), true, 'un zéro compté est un comptage');
  assert.equal(proposerDateDuJour(enCours('2026-12-09'), '2026-12-09'), false);
  assert.equal(proposerDateDuJour(enCours('2026-12-20'), '2026-12-09'), false);
  assert.equal(proposerDateDuJour(enCours(''), '2026-12-09'), false);
  assert.equal(proposerDateDuJour(null, '2026-12-09'), false);
});

test('jours entre deux dates : changement de mois, d\'année et d\'heure', () => {
  assert.equal(joursEntre('2026-11-28', '2026-12-02'), 4);
  assert.equal(joursEntre('2026-12-30', '2027-01-02'), 3);
  assert.equal(joursEntre('2026-03-28', '2026-03-30'), 2, 'passage à l\'heure d\'été');
  assert.ok(Number.isNaN(joursEntre('', '2026-12-09')));
});

test('aujourd\'hui se lit à Zurich : à 23 h 30 UTC, c\'est déjà le lendemain', () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-09T23:30:00Z') });
  try {
    assert.equal(new Date().toISOString().slice(0, 10), '2026-12-09', 'le jour UTC, lui, n\'a pas changé');
    assert.equal(zurichToday(), '2026-12-10');
  } finally {
    mock.timers.reset();
  }
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-01T21:59:00Z') });
  try { assert.equal(zurichToday(), '2026-07-01'); } finally { mock.timers.reset(); }
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-01T22:00:00Z') });
  try { assert.equal(zurichToday(), '2026-07-02', 'heure d\'été : minuit à Zurich tombe à 22 h UTC'); } finally { mock.timers.reset(); }
});

test('C3 : la date posée par la base est prise, seulement avec les règles du lot A', () => {
  assert.equal(datePoseeDe({ status: 'applied', regles: 2, datePosee: '2026-12-09' }), '2026-12-09');
  assert.equal(datePoseeDe({ status: 'applied', regles: 2 }), null);
  assert.equal(datePoseeDe({ status: 'applied', datePosee: '2026-12-09' }), null, 'base d\'avant la migration : rien n\'est posé');
  assert.equal(datePoseeDe({ status: 'applied', regles: 2, datePosee: 'demain' }), null);
  assert.equal(datePoseeDe(null), null);
});

test('C6 : la phrase dit la date posée, au format suisse', () => {
  assert.equal(phraseDatePosee('2026-12-01'), "La date de l'inventaire devient le 01.12.2026, jour du premier comptage. Vous pouvez la changer.");
});
