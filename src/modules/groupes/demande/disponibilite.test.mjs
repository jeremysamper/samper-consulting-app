import test from 'node:test';
import assert from 'node:assert/strict';
import {
  couvertsParJour, datesDeLaPeriode, datesVoisines, datesVoulues, etatAuCalendrier, etatDuJour, joursDe, joursDuMois, lePire, lireCapacite, moisDecale, serviceDe,
} from './disponibilite.js';

const AUJ = '2026-12-23';
const SAMEDI = '2027-06-12';
const base = { date: SAMEDI, aujourdhui: AUJ, fermetures: { joursFermes: [1, 2], servicesFermes: { 7: ['soir'] }, periodes: [{ du: '2027-08-01', au: '2027-08-15', motif: 'Vacances' }] } };

test('midi ou soir : la règle du déclencheur de Réservations', () => {
  assert.equal(serviceDe('12:00'), 'midi');
  assert.equal(serviceDe('15:59'), 'midi');
  assert.equal(serviceDe('16:00'), 'soir');
  assert.equal(serviceDe(''), 'soir');
  assert.equal(serviceDe('', 'midi'), 'midi');
});

test('libre, puis occupée par un groupe, puis gardée pour un autre', () => {
  assert.equal(etatDuJour(base).etat, 'libre');
  const groupes = [{ dateEvenement: SAMEDI, heure: '19:00', typeGroupe: 'groupe', nbPax: 24, nom: 'Rey' }];
  const occupe = etatDuJour({ ...base, groupes });
  assert.equal(occupe.etat, 'occupe');
  assert.deepEqual(occupe.groupes, [{ service: 'soir', type: 'groupe', nb: 24 }]);
  const options = [{ statut: 'option', dates: [{ date: SAMEDI, fin: null }], echeanceDate: '2027-01-10', type: 'mariage', nbMax: 80, nom: 'Dupont' }];
  const garde = etatDuJour({ ...base, groupes, options });
  assert.equal(garde.etat, 'option');
  assert.equal(garde.options[0].jusquau, '2027-01-10');
  // Jamais le nom d'un autre client : l'écran se montre à celui qui demande.
  assert.ok(!JSON.stringify(garde).includes('Dupont'));
  assert.ok(!JSON.stringify(garde).includes('Rey'));
});

test('un groupe annulé et une date gardée dépassée ne comptent plus', () => {
  const groupes = [{ dateEvenement: SAMEDI, heure: '19:00', typeGroupe: 'groupe', nbPax: 24, annule: true }];
  const options = [{ statut: 'option', dates: [{ date: SAMEDI, fin: null }], echeanceDate: '2026-12-22' }];
  assert.equal(etatDuJour({ ...base, groupes, options }).etat, 'libre');
});

test('fermé : le jour de la semaine, la période et son motif, le service', () => {
  assert.deepEqual(etatDuJour({ ...base, date: '2027-06-14' }).ferme, { motif: '', periode: false, service: false });
  assert.deepEqual(etatDuJour({ ...base, date: '2027-08-07' }).ferme, { motif: 'Vacances', periode: true, service: false });
  assert.equal(etatDuJour({ ...base, date: '2027-06-13', service: 'soir' }).ferme.service, true);
  assert.equal(etatDuJour({ ...base, date: '2027-06-13', service: 'midi' }).etat, 'libre');
  assert.equal(etatDuJour({ ...base, date: '2026-12-01' }).etat, 'passee');
});

test('la place qui reste, au service demandé', () => {
  const couverts = { [SAMEDI]: { midi: 0, soir: 40 } };
  const capacite = () => 60;
  const jour = (nb, service = 'soir') => etatDuJour({ ...base, couverts, capacite, nb, service });
  assert.equal(jour(20).etat, 'libre');
  assert.equal(jour(20).soir.reste, 20);
  assert.equal(jour(30).etat, 'juste');
  assert.equal(jour(30).soir.manque, 10);
  assert.equal(jour(30, 'midi').etat, 'libre');
  assert.equal(etatDuJour({ ...base, couverts: { [SAMEDI]: { midi: 0, soir: 60 } }, capacite, nb: 0 }).etat, 'complet');
  // Réservations pas lues : rien n'est affirmé sur la place.
  assert.equal(etatDuJour({ ...base, capacite, nb: 200 }).etat, 'libre');
  assert.equal(etatDuJour({ ...base, capacite, nb: 200 }).connu, false);
});

test('les couverts : ni annulés ni absents, le brunch à midi', () => {
  const r = (service, nb, statut = 'confirme') => ({ date_service: SAMEDI, service, nb_couverts: nb, statut });
  assert.deepEqual(couvertsParJour([r('midi', 4), r('brunch', 6), r('soir', 10), r('soir', 8, 'annule'), r('soir', 2, 'no_show')]), { [SAMEDI]: { midi: 10, soir: 10 } });
});

test('la capacité : le jour, le service, puis les places du plan', () => {
  const tables = [{ nb_places: 4 }, { nb_places: 6, actif: false }, { nb_places: 2 }];
  assert.equal(lireCapacite(null, tables)(SAMEDI, 'soir'), 6);
  assert.equal(lireCapacite({ capacite_service: 60 }, tables)(SAMEDI, 'soir'), 60);
  assert.equal(lireCapacite({ capacite_service: 60, capacite_jours: { 6: { soir: 80 } } }, tables)(SAMEDI, 'soir'), 80);
  assert.equal(lireCapacite(null, [])(SAMEDI, 'soir'), null);
});

test('« samedi 13 juin » : les dates que le client a pu vouloir dire', () => {
  assert.deepEqual(datesVoulues('2027-06-13', 6), ['2027-06-13', '2027-06-12']);
  assert.deepEqual(datesVoulues('2027-06-12', 6), []);
  assert.deepEqual(datesVoulues('2027-06-12', null), []);
  assert.deepEqual(datesVoulues('2027-06-12', 1), ['2027-06-12', '2027-06-14', '2028-06-12']);
});

test('des dates voisines : seulement celles que l’on peut proposer', () => {
  const pris = new Set(['2027-06-11', '2027-06-19']);
  const voisines = datesVoisines(SAMEDI, (d) => ({ etat: pris.has(d) ? 'ferme' : 'libre' }), { aujourdhui: AUJ });
  assert.deepEqual(voisines.map((v) => v.date), ['2027-05-29', '2027-06-05', '2027-06-13', '2027-06-26']);
  assert.deepEqual(datesVoisines('2026-12-24', () => ({ etat: 'libre' }), { aujourdhui: AUJ, max: 2 }).map((v) => v.date), ['2026-12-25', '2026-12-31'], 'jamais le jour même');
});

test('un groupe plus grand que la maison ne marque pas chaque jour du mois', () => {
  const jour = (couverts) => etatDuJour({ ...base, nb: 100, couverts, capacite: () => 60 });
  assert.equal(jour({}).etat, 'juste');
  assert.equal(etatAuCalendrier(jour({})), 'libre');
  assert.equal(etatAuCalendrier(jour({ [SAMEDI]: { midi: 0, soir: 20 } })), 'juste');
  assert.equal(etatAuCalendrier(etatDuJour({ ...base, nb: 30, couverts: {}, capacite: () => 60 })), 'libre');
});

test('plusieurs jours valent ce que vaut le plus difficile', () => {
  assert.equal(lePire([{ etat: 'libre' }, { etat: 'complet' }, { etat: 'occupe' }]).etat, 'complet');
  assert.equal(lePire([{ etat: 'libre' }]).etat, 'libre');
});

test('un mois, une période, une étendue', () => {
  assert.equal(joursDuMois('2027-06').vides, 1);
  assert.equal(joursDuMois('2027-06').dates.length, 30);
  assert.equal(moisDecale('2027-12', 1), '2028-01');
  assert.equal(moisDecale('2027-01', -1), '2026-12');
  assert.deepEqual(datesDeLaPeriode({ mois: ['2027-06'], jours: [6], partie: null }, AUJ), ['2027-06-05', '2027-06-12', '2027-06-19', '2027-06-26']);
  assert.deepEqual(datesDeLaPeriode({ mois: ['2027-06'], jours: [6], partie: 'fin' }, AUJ), ['2027-06-26']);
  assert.deepEqual(datesDeLaPeriode({ mois: ['2027-06'], jours: [], partie: null }, AUJ), []);
  assert.deepEqual(joursDe({ date: '2027-04-12', fin: '2027-04-14' }), ['2027-04-12', '2027-04-13', '2027-04-14']);
  assert.deepEqual(joursDe({ date: '2027-04-12', fin: null }), ['2027-04-12']);
});
