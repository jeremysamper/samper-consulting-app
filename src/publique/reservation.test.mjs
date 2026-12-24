import test from 'node:test';
import assert from 'node:assert/strict';
import { decaler, dernierJour, jourCourt, jourLong, jourSuivant, joursProposes, premierJour, quantieme } from './jours.js';
import { CHAMPS_CONTACT, manqueContact } from './contact.js';

const infos = { aujourdhui: '2026-12-23', horizonJours: 60, joursOuverts: [2, 3, 4, 5, 6, 7], joursFermes: ['2026-12-25'] };

test('jours : fin de mois, fin d\'année, année bissextile', () => {
  assert.equal(decaler('2026-12-31', 1), '2027-01-01');
  assert.equal(decaler('2028-02-28', 1), '2028-02-29');
  assert.equal(decaler('2027-03-01', -1), '2027-02-28');
  // Passage à l'heure d'été et d'hiver : un jour reste un jour.
  assert.equal(decaler('2027-03-27', 1), '2027-03-28');
  assert.equal(decaler('2027-10-30', 2), '2027-11-01');
});

test('jours : écrits en français', () => {
  assert.equal(jourLong('2026-12-23'), 'Mercredi 23 décembre');
  assert.equal(jourLong('2027-01-01'), 'Vendredi 1er janvier');
  assert.equal(jourCourt('2026-12-27'), 'dim.');
  assert.equal(quantieme('2027-01-01'), 1);
});

test('jours proposés : trois semaines, fermés compris', () => {
  const jours = joursProposes(infos);
  assert.equal(jours.length, 21);
  assert.equal(jours[0].iso, '2026-12-23');
  const etat = Object.fromEntries(jours.map((j) => [j.iso, j.ouvert]));
  assert.equal(etat['2026-12-25'], false); // fermé ce jour-là
  assert.equal(etat['2026-12-27'], true); // dimanche : 7 côté serveur
  assert.equal(etat['2026-12-28'], false); // lundi
  assert.equal(joursProposes({ ...infos, horizonJours: 5 }).length, 6);
  // Dates ouvertes par exception : un lundi, et un jour fermé.
  const avec = { ...infos, datesOuvertes: ['2026-12-25', '2026-12-28'] };
  const rouverts = Object.fromEntries(joursProposes(avec).map((j) => [j.iso, j.ouvert]));
  assert.deepEqual([rouverts['2026-12-25'], rouverts['2026-12-28'], rouverts['2027-01-04']], [true, true, false]);
  assert.equal(jourSuivant(avec, '2026-12-27'), '2026-12-28');
  assert.deepEqual(joursProposes(null), []);
});

test('jours proposés : fermeture de plus de trois semaines, la bande part de la réouverture', () => {
  const ferme = Array.from({ length: 35 }, (_, i) => decaler('2026-12-23', i));
  const jours = joursProposes({ ...infos, joursFermes: ferme });
  assert.deepEqual(jours[0], { iso: '2027-01-27', ouvert: true });
  assert.equal(jours.length, 21);
  // Près du dernier jour réservable, elle s'arrête avec lui.
  assert.equal(joursProposes({ ...infos, horizonJours: 40, joursFermes: ferme }).at(-1).iso, '2027-02-01');
  // Aucun jour ouvert : la bande reste celle d'aujourd'hui, l'écran le dit.
  assert.equal(joursProposes({ ...infos, joursOuverts: [] })[0].iso, '2026-12-23');
});

test('jour suivant : le prochain ouvert, aussi au-delà des trois semaines', () => {
  assert.equal(jourSuivant(infos, '2026-12-24'), '2026-12-26');
  assert.equal(jourSuivant(infos, '2027-02-06'), '2027-02-07');
  assert.equal(jourSuivant(infos, '2027-02-07'), '2027-02-09');
  assert.equal(dernierJour(infos), '2027-02-21');
  assert.equal(jourSuivant(infos, '2027-02-21'), null);
  assert.equal(jourSuivant({ ...infos, joursOuverts: [] }, '2026-12-24'), null);
  assert.equal(premierJour(infos), '2026-12-23');
  assert.equal(premierJour({ ...infos, aujourdhui: '2026-12-25' }), '2026-12-26');
  // Un mois de fermeture entre deux saisons : le premier jour est plus loin.
  const ferme = Array.from({ length: 35 }, (_, i) => decaler('2026-12-23', i));
  assert.equal(premierJour({ ...infos, joursFermes: ferme }), '2027-01-27');
  assert.equal(premierJour({ ...infos, joursOuverts: undefined }), null);
});

test('coordonnées : le premier champ à reprendre, avec sa phrase', () => {
  const bon = { prenom: 'Camille', nom: 'Martin', email: 'camille@exemple.test', telephone: '079 000 00 00' };
  assert.equal(manqueContact(bon), null);
  assert.equal(manqueContact({ ...bon, prenom: ' ' }).suffixe, 'prenom');
  assert.equal(manqueContact({ ...bon, nom: '' }).suffixe, 'nom');
  assert.equal(manqueContact({ ...bon, email: 'camille@exemple' }).suffixe, 'email');
  assert.equal(manqueContact({ ...bon, telephone: '+41 7' }).suffixe, 'tel');
  const suffixes = CHAMPS_CONTACT.map((c) => c.suffixe);
  for (const f of [{ ...bon, prenom: '' }, { ...bon, nom: '' }, { ...bon, email: '' }, { ...bon, telephone: '' }]) assert.ok(suffixes.includes(manqueContact(f).suffixe));
});
