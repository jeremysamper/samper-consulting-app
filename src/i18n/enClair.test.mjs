// node --test : dates et petits mots écrits dans la langue demandée.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateEnClair, jourEtMois, moisEnClair, periodeEnClair, petitMot } from './enClair.js';

const LANGUES = ['fr', 'en', 'es', 'de', 'it', 'pt'];
// Selon la version du navigateur, une virgule suit le jour de la semaine.
const sansVirgule = (t) => t.replace(/,/g, '');

test('une date entière, dans les six langues', () => {
  assert.deepEqual(LANGUES.map((l) => sansVirgule(dateEnClair('2027-06-12', l))), [
    'samedi 12 juin 2027', 'Saturday 12 June 2027', 'sábado 12 de junio de 2027', 'Samstag 12. Juni 2027', 'sabato 12 giugno 2027', 'sábado 12 de junho de 2027',
  ]);
  assert.equal(dateEnClair('2027-05-01'), 'samedi 1er mai 2027');
  assert.equal(dateEnClair('2027-05-01', 'fr', { annee: false }), 'samedi 1er mai');
  assert.equal(jourEtMois('2027-01-01'), '1er janvier');
  assert.equal(jourEtMois('2027-01-01', 'de'), '1. Januar');
  // Langue inconnue : le français.
  assert.equal(jourEtMois('2027-01-21', 'xx'), '21 janvier');
});

test('un mois', () => {
  assert.equal(moisEnClair('2027-06', 'fr'), 'juin 2027');
  assert.equal(moisEnClair('2027-06-30', 'en'), 'June 2027');
  assert.equal(moisEnClair('2027-06', 'pt', { annee: false }), 'junho');
});

test('une période : le mois et l’année ne se répètent pas', () => {
  assert.deepEqual(LANGUES.map((l) => periodeEnClair('2027-02-09', '2027-02-12', l)), [
    'du 9 au 12 février 2027', 'from 9 to 12 February 2027', 'del 9 al 12 de febrero de 2027', 'vom 9. bis 12. Februar 2027', 'dal 9 al 12 febbraio 2027', 'de 9 a 12 de fevereiro de 2027',
  ]);
  assert.equal(periodeEnClair('2027-02-27', '2027-03-01'), 'du 27 février au 1er mars 2027');
  assert.equal(periodeEnClair('2026-12-31', '2027-01-02'), 'du 31 décembre 2026 au 2 janvier 2027');
  assert.equal(periodeEnClair('2027-02-01', '2027-02-03', 'fr', { annee: false, du: false }), '1er au 3 février');
  assert.equal(periodeEnClair('2027-02-08', '2027-02-11', 'it', { annee: false }), "dall'8 all'11 febbraio");
  assert.equal(periodeEnClair('2027-02-18', '2027-02-21', 'it', { annee: false }), 'dal 18 al 21 febbraio');
});

test('les petits mots, un sens par entrée', () => {
  assert.equal(petitMot('a', 'en'), 'to');
  assert.equal(petitMot('heure', 'en'), 'at');
  assert.equal(petitMot('ou', 'de'), 'oder');
  assert.equal(petitMot('le', 'xx'), 'le');
});
