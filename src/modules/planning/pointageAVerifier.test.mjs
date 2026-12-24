// node --test : pointage à vérifier et prédicat unique « pointé en entier »
// (lot D de l'audit du planning). Les cas réels de Woodland y sont, sans nom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aVerifier, ecartCadran, horairesAVerifier, periodeAVerifier, pointeEnEntier, raisonsAVerifier, heuresPointees } from './pointageRegles.js';
import { heuresFaites, soldePersonne } from './soldesHeures.js';
import { heuresHoraire } from '../comptabilite/personnelCompta.js';
import { payloadPointages } from './planningExport.js';
import { DEFAUTS } from '../../utils/reglagesMaison.js';
import { messageRefusGarde, REFUS_GARDE } from './gardePointage.js';

const h = (debut, fin, pointageDebut, pointageFin, extra = {}) => ({
  id: extra.id || `${debut}-${pointageDebut}`, userId: 'u1', etablissementId: 'e-test', date: '2026-12-11', pause: 0,
  debut, fin, pointageDebut, pointageFin, ...extra,
});

test('écart pris au plus court sur le cadran de 24 heures', () => {
  assert.equal(ecartCadran(23 * 60 + 50, 10), 20);
  assert.equal(ecartCadran(10, 23 * 60 + 50), 20);
  assert.equal(ecartCadran(9 * 60, 21 * 60), 720);
  assert.equal(ecartCadran(600, 600), 0);
});

test('cas réels : midi pointé jusqu\'à la nuit, soir et hors planning dans la même minute', () => {
  // Midi prévu de 09:00 à 14:15, pointé de 09:12 à 23:04.
  const midi = h('09:00', '14:15', '09:12', '23:04');
  assert.deepEqual(raisonsAVerifier(midi), [{ type: 'depart', pointe: '23:04', prevu: '14:15' }]);
  // Soir prévu de 18:00 à 23:00, pointé à 23:04 en arrivée et en départ.
  const soir = h('18:00', '23:00', '23:04', '23:04');
  assert.deepEqual(raisonsAVerifier(soir), [{ type: 'court' }, { type: 'arrivee', pointe: '23:04', prevu: '18:00' }]);
  // Hors planning à 23:06, arrivée et départ : seule la règle des 15 minutes.
  const hors = h('23:06', '23:06', '23:06', '23:06', { note: 'Pointage hors planning' });
  assert.deepEqual(raisonsAVerifier(hors), [{ type: 'court' }]);
  // Prévu de 15:00 à 21:00, pointé à 18:00 en arrivée et en départ.
  assert.deepEqual(raisonsAVerifier(h('15:00', '21:00', '18:00', '18:00')).map((r) => r.type), ['court', 'arrivee', 'depart']);
  // Prévu de 09:00 à 14:00, pointé en entier à 22:35.
  assert.deepEqual(raisonsAVerifier(h('09:00', '14:00', '22:35', '22:35')), [
    { type: 'court' }, { type: 'arrivee', pointe: '22:35', prevu: '09:00' }, { type: 'depart', pointe: '22:35', prevu: '14:00' },
  ]);
  [midi, soir, hors].forEach((s) => { assert.equal(aVerifier(s), true); assert.equal(pointeEnEntier(s), false); });
});

test('pointages longs, peut-être de vraies heures supplémentaires : à vérifier, gardés ensuite', () => {
  const long1 = h('09:00', '14:00', '09:02', '17:35');
  const long2 = h('08:00', '16:00', '08:12', '19:12');
  assert.deepEqual(raisonsAVerifier(long1), [{ type: 'depart', pointe: '17:35', prevu: '14:00' }]);
  assert.deepEqual(raisonsAVerifier(long2), [{ type: 'depart', pointe: '19:12', prevu: '16:00' }]);
  const garde = { ...long1, pointageGardePar: 'u-direction', pointageGardeLe: '2026-12-16T09:00:00Z' };
  assert.equal(aVerifier(garde), false);
  assert.equal(pointeEnEntier(garde), true);
  // La garde tient même quand le compte qui a gardé a disparu.
  assert.equal(pointeEnEntier({ ...garde, pointageGardePar: null }), true);
});

test('bornes strictes : 15 minutes et 2 heures tout juste ne marquent pas', () => {
  assert.equal(aVerifier(h('09:00', '17:00', '09:00', '09:15')), true, 'départ à 9 h 15 : 7 h 45 d\'écart au départ prévu');
  // Durée seule, sans heure prévue : 15 minutes tout juste.
  assert.equal(aVerifier(h('10:00', '10:00', '10:00', '10:15')), false);
  assert.equal(aVerifier(h('10:00', '10:00', '10:00', '10:14')), true);
  // Écart de 2 heures tout juste, à l'arrivée puis au départ.
  assert.equal(aVerifier(h('09:00', '17:00', '11:00', '17:00')), false);
  assert.equal(aVerifier(h('09:00', '17:00', '11:01', '17:00')), true);
  assert.equal(aVerifier(h('09:00', '17:00', '09:00', '19:00')), false);
  assert.equal(aVerifier(h('09:00', '17:00', '09:00', '19:01')), true);
  assert.equal(aVerifier(h('09:00', '17:00', '06:59', '17:00')), true);
});

test('service après minuit : le cadran ne lit pas faux', () => {
  // Prévu de 18:00 à 00:30, pointé de 17:55 à 00:40.
  assert.equal(aVerifier(h('18:00', '00:30', '17:55', '00:40')), false);
  // Départ à 23:50 pour une fin prévue à 00:20 : 30 minutes d'écart.
  assert.equal(aVerifier(h('17:00', '00:20', '17:02', '23:50')), false);
  // Départ à 03:00 pour une fin prévue à 00:30 : 2 h 30.
  assert.deepEqual(raisonsAVerifier(h('18:00', '00:30', '18:00', '03:00')), [{ type: 'depart', pointe: '03:00', prevu: '00:30' }]);
  // Durée de nuit : 23:50 à 00:10 vaut 20 minutes, pas un geste en trop.
  assert.equal(aVerifier(h('23:50', '23:50', '23:50', '00:10')), false);
});

test("clos d'office : lu comme les autres, et pas de marque sans arrivée et départ", () => {
  // Départ posé à la fin prévue par la clôture : rien à vérifier.
  assert.equal(aVerifier(h('09:00', '14:00', '09:05', '14:00', { pointageFinAuto: true })), false);
  // Arrivée pointée trois heures après le début prévu, départ clos d'office.
  assert.equal(aVerifier(h('09:00', '14:00', '12:05', '14:00', { pointageFinAuto: true })), true);
  assert.equal(aVerifier(h('09:00', '14:00', '09:05', null)), false);
  assert.equal(aVerifier(h('09:00', '14:00', null, null)), false);
  assert.equal(pointeEnEntier(h('09:00', '14:00', '09:05', null)), false);
  assert.equal(aVerifier(null), false);
});

test('heures brutes affichées, jamais comptées tant que le pointage est à vérifier', () => {
  const midi = h('09:00', '14:15', '09:12', '23:04');
  assert.equal(Math.round(heuresPointees(midi, DEFAUTS.pointage) * 60), 13 * 60 + 52);
  assert.equal(heuresFaites([midi]), 0);
  const juste = h('09:00', '14:15', '09:05', '14:20');
  assert.equal(heuresFaites([midi, juste]), heuresPointees(juste, DEFAUTS.pointage));
});

test('solde : un horaire à vérifier compte son prévu, gardé il compte le pointé', () => {
  const contrats = [{ profileId: 'u1', debut: '2026-01-01', fin: null, heuresSemaine: 42, taux: 100 }];
  const midi = h('09:00', '14:15', '09:12', '23:04', { id: 'm' });
  const base = { userId: 'u1', debut: '2026-12-11', fin: '2026-12-11', contrats, absences: [], aujourdhui: '2026-12-16' };
  const avant = soldePersonne({ ...base, shifts: [midi] });
  assert.equal(avant.heuresFaites, 0);
  assert.equal(avant.heuresPrevuesNonPointees, 5.25);
  assert.equal(avant.horairesNonPointes, 1);
  const garde = soldePersonne({ ...base, shifts: [{ ...midi, pointageGardeLe: '2026-12-16T09:00:00Z' }] });
  assert.equal(Math.round(garde.heuresFaites * 60), 13 * 60 + 52);
  assert.equal(garde.heuresPrevuesNonPointees, 0);
  assert.notEqual(garde.solde, avant.solde);
});

test('Comptabilité : un pointage à vérifier passe dans les heures prévues non pointées', () => {
  const midi = h('09:00', '14:15', '09:12', '23:04');
  assert.deepEqual(heuresHoraire(midi, '2026-12-16'), { heures: 5.25, prevues: true, apresMinuit: false });
  const garde = heuresHoraire({ ...midi, pointageGardeLe: '2026-12-16T09:00:00Z' }, '2026-12-16');
  assert.equal(garde.prevues, false);
});

test('export des pointages : heures brutes écrites, durée et écart non comptés', () => {
  const midi = h('09:00', '14:15', '09:12', '23:04');
  const juste = h('18:00', '23:00', '18:00', '23:00', { id: 'j' });
  const p = payloadPointages({ titre: 't', sousTitre: '', debut: '2026-12-11', fin: '2026-12-11', personnesIds: ['u1'], shifts: [midi, juste], nomDe: () => 'A' });
  const [l1, l2] = p.jours[0].lignes;
  assert.equal(l1.arrivee, '09:12');
  assert.equal(l1.depart, '23:04');
  assert.equal(l1.duree, '');
  assert.equal(l1.ecart, '');
  assert.notEqual(l2.duree, '');
});

test('À traiter : horaires à vérifier d\'une période, du plus ancien au plus récent', () => {
  const liste = [
    h('18:00', '23:00', '23:04', '23:04', { id: 'b', date: '2026-12-11' }),
    h('09:00', '14:15', '09:12', '23:04', { id: 'a', date: '2026-12-11' }),
    h('09:00', '14:00', '22:35', '22:35', { id: 'c', date: '2026-12-16' }),
    h('09:00', '14:00', '09:00', '14:00', { id: 'd', date: '2026-12-12' }),
    h('09:00', '14:00', '22:35', '22:35', { id: 'e', date: '2026-10-31' }),
  ];
  assert.deepEqual(horairesAVerifier(liste, '2026-11-01', '2026-12-15').map((s) => s.id), ['a', 'b']);
});

test('À traiter : du 1er du mois précédent à hier, changement d\'année et 1er du mois compris', () => {
  assert.deepEqual(periodeAVerifier('2026-12-17'), { depuis: '2026-11-01', jusqua: '2026-12-16' });
  assert.deepEqual(periodeAVerifier('2027-01-05'), { depuis: '2026-12-01', jusqua: '2027-01-04' });
  assert.deepEqual(periodeAVerifier('2027-03-01'), { depuis: '2027-02-01', jusqua: '2027-02-28' });
  assert.deepEqual(periodeAVerifier('2027-01-01'), { depuis: '2026-12-01', jusqua: '2026-12-31' });
});

test('refus de la garde : une phrase par message de la base', () => {
  assert.equal(messageRefusGarde({ message: 'DROIT_REFUSE' }), REFUS_GARDE.DROIT_REFUSE);
  assert.equal(messageRefusGarde({ message: 'PROPRE_POINTAGE' }), 'Une autre personne de la direction doit vérifier votre pointage.');
  assert.equal(messageRefusGarde({ message: 'POINTAGE_INCOMPLET' }), 'Ce pointage n’a pas encore d’arrivée et de départ.');
  assert.equal(messageRefusGarde({ message: 'HORAIRE_INTROUVABLE' }), 'Cet horaire n’existe plus.');
  assert.equal(messageRefusGarde({ message: 'Failed to fetch' }), 'Nous n’avons pas pu établir la connexion pour le moment. Vérifiez le réseau puis réessayez.');
});
