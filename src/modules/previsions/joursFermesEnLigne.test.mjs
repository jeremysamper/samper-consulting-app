// node --test : réservation en ligne à resynchroniser (joursASynchroniser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joursASynchroniser, joursFermesEnLigne } from './joursFermesEnLigne.js';

// Le 09.12.2026 est un mercredi.
const AUJ = '2026-12-09';
const LUNDIS = { joursFermes: [1], periodes: [] };
const ligne = (champs) => ({ en_ligne_actif: true, horizon_jours: 13, jours_fermes: [], ...champs });

test('sans ligne de réservation en ligne, ou fermée : pas d\'écart', () => {
  assert.deepEqual(joursASynchroniser(LUNDIS, null, AUJ), []);
  assert.deepEqual(joursASynchroniser(LUNDIS, undefined, AUJ), []);
  assert.deepEqual(joursASynchroniser(LUNDIS, ligne({ en_ligne_actif: false }), AUJ), []);
});

test('un jour fermé chaque semaine et absent des jours fermés en ligne est un écart', () => {
  // Horizon de 13 jours : du 09 au 22.12, deux lundis.
  assert.deepEqual(joursASynchroniser(LUNDIS, ligne(), AUJ), ['2026-12-14', '2026-12-21']);
  assert.deepEqual(joursASynchroniser(LUNDIS, ligne({ jours_fermes: ['2026-12-14'] }), AUJ), ['2026-12-21']);
});

test('tout suit : aucun écart, et un jour hérité en trop n\'en est pas un', () => {
  const suit = ligne({ jours_fermes: ['2026-12-14', '2026-12-21'] });
  assert.deepEqual(joursASynchroniser(LUNDIS, suit, AUJ), []);
  const avecHerite = ligne({ jours_fermes: ['2026-12-10', '2026-12-14', '2026-12-21', '2027-03-01'] });
  assert.deepEqual(joursASynchroniser(LUNDIS, avecHerite, AUJ), []);
  assert.deepEqual(joursASynchroniser({ joursFermes: [], periodes: [] }, ligne({ jours_fermes: ['2026-12-10'] }), AUJ), []);
});

test('l\'horizon est celui de la page publique, 60 jours par défaut', () => {
  // Le 07.02.2027 est le 60e jour après le 09.12.2026, le 08.02 le 61e.
  const vacances = { joursFermes: [], periodes: [{ du: '2027-02-07', au: '2027-02-08', motif: '' }] };
  assert.deepEqual(joursASynchroniser(vacances, ligne({ horizon_jours: null }), AUJ), ['2027-02-07']);
  assert.deepEqual(joursASynchroniser(vacances, ligne({ horizon_jours: 0 }), AUJ), ['2027-02-07']);
  assert.deepEqual(joursASynchroniser(vacances, ligne({ horizon_jours: 61 }), AUJ), ['2027-02-07', '2027-02-08']);
  assert.deepEqual(joursASynchroniser(vacances, ligne({ horizon_jours: 30 }), AUJ), []);
});

test('l\'horizon reste borné à celui de la recopie', () => {
  // 400 jours après le 09.12.2026 : le 13.01.2028 ; le 14.01.2028 est au-delà.
  const loin = { joursFermes: [], periodes: [{ du: '2028-01-13', au: '2028-01-14', motif: '' }] };
  assert.deepEqual(joursASynchroniser(loin, ligne({ horizon_jours: 1000 }), AUJ), ['2028-01-13']);
});

test('une recopie complète ne laisse aucun écart', () => {
  const f = { joursFermes: [1, 7], periodes: [{ du: '2026-12-24', au: '2027-01-05', motif: 'Vacances' }] };
  const herites = ['2026-12-11'];
  const recopie = ligne({ horizon_jours: 365, jours_fermes: joursFermesEnLigne(f, herites, AUJ) });
  assert.deepEqual(joursASynchroniser(f, recopie, AUJ), []);
  assert.ok(joursASynchroniser(f, ligne({ horizon_jours: 365 }), AUJ).length > 100);
});

test('une date du jour illisible ne donne aucun écart', () => {
  assert.deepEqual(joursASynchroniser(LUNDIS, ligne(), ''), []);
  assert.deepEqual(joursASynchroniser(LUNDIS, ligne(), '09.12.2026'), []);
});
