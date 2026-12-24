import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  datesExceptionnelles, dejaFerme, fermerDate, heuresPourOuvrir, ouvrirDate, retirerFermeture, retirerOuverture,
} from './datesExceptionnelles.js';
import {
  datesFermees, datesOuvertes, joursOuvertsSemaine, ouvertureLe, plafondLe, servicesOuvertsLe,
} from '../../../supabase/functions/spa-mailer/joursEnLigne.js';

const AUJ = '2026-12-24';
const LUNDI = '2026-12-28';
const MARDI = '2026-12-29';
const JEUDI = '2026-12-31';
const MIDI = { de: '12:00', a: '13:30' };
const SOIR = { de: '19:00', a: '21:00' };
const LIGNE = {
  horaires: { 2: { midi: MIDI, soir: SOIR }, 4: { midi: MIDI, soir: SOIR }, 7: { brunch: { de: '10:00', a: '12:00' } } },
  capacite_service: 40,
  capacite_jours: { 4: { soir: 60 } },
  jours_fermes: [],
  services_fermes: {},
  ouvertures_exceptionnelles: {},
};
const apres = (p, changement) => ({ ...p, ...changement });
const ouverts = (p, d) => servicesOuvertsLe(p, d).map((x) => x.service);

test('sans date exceptionnelle, la semaine décide', () => {
  assert.deepEqual(ouverts(LIGNE, LUNDI), []);
  assert.deepEqual(ouverts(LIGNE, JEUDI), ['midi', 'soir']);
  assert.deepEqual(joursOuvertsSemaine(LIGNE), [2, 4, 7]);
  assert.deepEqual(datesFermees(LIGNE, AUJ), []);
  assert.deepEqual(datesOuvertes(LIGNE, AUJ), []);
  // Une ligne lue avant la migration n'a pas la colonne.
  const { ouvertures_exceptionnelles: _absente, ...ancienne } = LIGNE;
  assert.deepEqual(ouverts(ancienne, JEUDI), ['midi', 'soir']);
  assert.equal(plafondLe(ancienne, JEUDI, 'soir'), 60);
});

test('fermer la journée, le midi ou le soir', () => {
  const journee = fermerDate(LIGNE, JEUDI);
  assert.deepEqual(journee, { jours_fermes: [JEUDI] });
  assert.deepEqual(ouverts(apres(LIGNE, journee), JEUDI), []);
  assert.deepEqual(datesFermees(apres(LIGNE, journee), AUJ), [JEUDI]);

  const midi = apres(LIGNE, fermerDate(LIGNE, JEUDI, 'midi'));
  assert.deepEqual(midi.services_fermes, { [JEUDI]: ['midi'] });
  assert.deepEqual(ouverts(midi, JEUDI), ['soir']);
  assert.deepEqual(datesFermees(midi, AUJ), []);

  // Le soir en plus : plus rien n'ouvre, la date se grise sur la page publique.
  const deux = apres(midi, fermerDate(midi, JEUDI, 'soir'));
  assert.deepEqual(deux.services_fermes, { [JEUDI]: ['midi', 'soir'] });
  assert.deepEqual(datesFermees(deux, AUJ), [JEUDI]);

  // La journée entière reprend les services un par un.
  const tout = apres(deux, fermerDate(deux, JEUDI));
  assert.deepEqual([tout.jours_fermes, tout.services_fermes], [[JEUDI], {}]);
  assert.deepEqual(fermerDate(tout, JEUDI), {});
  assert.deepEqual(fermerDate(tout, JEUDI, 'soir'), {});
});

test('retirer une fermeture rend la date', () => {
  const p = apres(LIGNE, { jours_fermes: [MARDI], services_fermes: { [JEUDI]: ['midi', 'soir'] } });
  assert.deepEqual(retirerFermeture(p, MARDI), { jours_fermes: [] });
  assert.deepEqual(retirerFermeture(p, JEUDI, 'midi'), { services_fermes: { [JEUDI]: ['soir'] } });
  assert.deepEqual(retirerFermeture(p, LUNDI), {});
});

test('ouvrir un jour que la semaine ferme', () => {
  const p = apres(LIGNE, ouvrirDate(LIGNE, LUNDI, { soir: { de: '18:00', a: '23:00', couverts: 80 } }));
  assert.deepEqual(servicesOuvertsLe(p, LUNDI), [{ service: 'soir', de: '18:00', a: '23:00', exceptionnel: true }]);
  assert.equal(plafondLe(p, LUNDI, 'soir'), 80);
  assert.deepEqual(datesOuvertes(p, AUJ), [LUNDI]);
  // Le midi ajouté ensuite garde le soir ; sans nombre, le nombre habituel.
  const deux = apres(p, ouvrirDate(p, LUNDI, { midi: { ...MIDI, couverts: null } }));
  assert.deepEqual(ouverts(deux, LUNDI), ['midi', 'soir']);
  assert.equal(plafondLe(deux, LUNDI, 'midi'), 40);
});

test("une ouverture l'emporte sur une fermeture, pour son seul service", () => {
  const ferme = apres(LIGNE, { jours_fermes: [JEUDI] });
  const p = apres(ferme, ouvrirDate(ferme, JEUDI, { soir: { ...SOIR, couverts: null } }));
  assert.deepEqual(p.jours_fermes, [JEUDI]);
  assert.deepEqual(ouverts(p, JEUDI), ['soir']);
  assert.deepEqual(datesFermees(p, AUJ), []);
  // Retirée, le jour est de nouveau fermé.
  assert.deepEqual(ouverts(apres(p, retirerOuverture(p, JEUDI, ['soir'])), JEUDI), []);
  // Un service fermé puis ouvert ne garde pas les deux.
  const soirFerme = apres(LIGNE, { services_fermes: { [JEUDI]: ['midi', 'soir'] } });
  assert.deepEqual(ouvrirDate(soirFerme, JEUDI, { soir: { ...SOIR, couverts: null } }).services_fermes, { [JEUDI]: ['midi'] });
});

test('fermer une date ouverte par exception retire son ouverture', () => {
  const p = apres(LIGNE, ouvrirDate(LIGNE, LUNDI, { midi: { ...MIDI }, soir: { ...SOIR } }));
  const soir = apres(p, fermerDate(p, LUNDI, 'soir'));
  assert.deepEqual(ouverts(soir, LUNDI), ['midi']);
  const tout = apres(p, fermerDate(p, LUNDI));
  assert.deepEqual([tout.jours_fermes, tout.ouvertures_exceptionnelles], [[LUNDI], {}]);
});

test("modifier une ouverture la déplace sans laisser l'ancienne", () => {
  const p = apres(LIGNE, ouvrirDate(LIGNE, LUNDI, { midi: { ...MIDI }, soir: { ...SOIR } }));
  const p2 = apres(p, ouvrirDate(p, LUNDI, { midi: { ...MIDI, couverts: 20 } }, { date: LUNDI, services: ['midi', 'soir'] }));
  assert.deepEqual(p2.ouvertures_exceptionnelles, { [LUNDI]: { midi: { ...MIDI, couverts: 20 } } });
  const p3 = apres(p, ouvrirDate(p, MARDI, { soir: { ...SOIR } }, { date: LUNDI, services: ['midi', 'soir'] }));
  assert.deepEqual(Object.keys(p3.ouvertures_exceptionnelles), [MARDI]);
});

test('la liste : à venir seulement, dans l’ordre, la maison à part', () => {
  const p = {
    ...LIGNE,
    jours_fermes: ['2026-12-01', '2026-12-25', MARDI],
    services_fermes: { '2026-11-02': ['soir'], [JEUDI]: ['soir', 'midi'] },
    ouvertures_exceptionnelles: { [LUNDI]: { brunch: MIDI, midi: MIDI, soir: SOIR }, '2026-12-02': { soir: SOIR } },
  };
  assert.deepEqual(datesExceptionnelles(p, AUJ, (d) => d === '2026-12-25'), [
    { sens: 'ouvert', date: LUNDI, services: ['midi', 'soir'] },
    { sens: 'ouvert', date: LUNDI, services: ['brunch'] },
    { sens: 'ferme', date: MARDI, services: null },
    { sens: 'ferme', date: JEUDI, services: ['midi'] },
    { sens: 'ferme', date: JEUDI, services: ['soir'] },
  ]);
});

test('déjà fermé, et heures proposées pour ouvrir', () => {
  assert.equal(dejaFerme(LIGNE, LUNDI), true);
  assert.equal(dejaFerme(LIGNE, JEUDI), false);
  assert.equal(dejaFerme(LIGNE, JEUDI, 'brunch'), true);
  assert.deepEqual(heuresPourOuvrir(LIGNE, JEUDI, 'soir', { de: '18:00', a: '20:00' }), SOIR);
  assert.deepEqual(heuresPourOuvrir(LIGNE, LUNDI, 'midi', { de: '11:00', a: '12:00' }), MIDI);
  assert.deepEqual(heuresPourOuvrir({ horaires: {} }, '', 'soir', { de: '18:00', a: '20:00' }), { de: '18:00', a: '20:00' });
});

test('une ouverture illisible ne compte pas', () => {
  const lire = (x) => ouvertureLe({ [LUNDI]: { soir: x } }, LUNDI, 'soir');
  assert.equal(lire({ de: '22:00', a: '18:00' }), null);
  assert.equal(lire({ de: '9h', a: '18:00' }), null);
  assert.equal(lire(null), null);
  assert.equal(ouvertureLe([], LUNDI, 'soir'), null);
  assert.deepEqual(lire({ de: '18:00', a: '18:00', couverts: 0 }), { de: '18:00', a: '18:00', couverts: null });
});
