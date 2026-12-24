// La réservation d'un groupe, tenue par la démo comme par la base : migration
// 20261028_groupes_vers_reservations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { champsReservation, poserReservationDuGroupe } from './groupesVersReservations.js';

const contexte = { id: 'r-1', uid: 'demo-patron', maintenant: '2026-12-23T10:00:00.000Z' };
const groupe = {
  id: 'ge-9', etablissement_id: 'etab-demo', date_evenement: '2027-06-12', heure: '18:00:00', type_groupe: 'mariage', menu_numero: 2, nom: 'Famille Dupont',
  contact: '079 123 45 67, marie@exemple.test', nb_pax: 60, nb_enfants: 4, nb_vegetariens: 1, allergies_note: '1 coeliaque', annule: false,
};

test('la date, le service, le nombre, le contact et les notes', () => {
  assert.deepEqual(champsReservation(groupe), {
    date_service: '2027-06-12', service: 'soir', heure_arrivee: '18:00:00', nb_couverts: 60, nom: 'Famille Dupont',
    email: 'marie@exemple.test', telephone: '079 123 45 67', est_groupe: true,
    notes_libres: 'Mariage, menu n°2. Dont 1 végétarien, 4 enfants. Allergies : 1 coeliaque',
  });
  assert.equal(champsReservation({ ...groupe, heure: '12:00:00' }).service, 'midi');
  assert.match(champsReservation({ ...groupe, occasion: 'Baptême', menu_type: 'groupe', menu_type_numero: 3, menu_numero: null }).notes_libres, /^Baptême, menu Groupe n°3\./);
  // Le menu choisi par un appareil pas encore à jour l'emporte.
  assert.match(champsReservation({ ...groupe, menu_type: 'groupe', menu_type_numero: 3 }).notes_libres, /^Mariage, menu n°2\./);
  const sansHeure = champsReservation({ ...groupe, heure: null });
  assert.equal(sansHeure.heure_arrivee, '19:00:00');
  assert.match(sansHeure.notes_libres, /Heure à définir/);
});

test('elle naît, suit la date, s’annule et revient avec son groupe', () => {
  const db = { reservations: [] };
  const poser = (g, avant = null) => poserReservationDuGroupe(db, g, avant, contexte);
  poser(groupe);
  assert.equal(db.reservations.length, 1);
  db.reservations[0].statut = 'arrive';
  // Un nombre qui change garde le statut ; une date qui change le remet à confirmé.
  poser({ ...groupe, nb_pax: 45 }, groupe);
  assert.deepEqual([db.reservations[0].nb_couverts, db.reservations[0].statut], [45, 'arrive']);
  poser({ ...groupe, date_evenement: '2027-06-19' }, groupe);
  assert.deepEqual([db.reservations[0].date_service, db.reservations[0].statut], ['2027-06-19', 'confirme']);
  poser({ ...groupe, annule: true }, groupe);
  assert.equal(db.reservations[0].statut, 'annule');
  poser(groupe, { ...groupe, annule: true });
  assert.equal(db.reservations[0].statut, 'confirme');
  assert.equal(db.reservations.length, 1);
});

test('un groupe déjà annulé ne crée pas de réservation', () => {
  const db = {};
  poserReservationDuGroupe(db, { ...groupe, annule: true }, null, contexte);
  assert.equal((db.reservations || []).length, 0);
});
