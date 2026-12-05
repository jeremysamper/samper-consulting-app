// node --test : solde d'heures par personne (soldesHeures.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bornesMois, calcHeures, formatSolde, joursEntre, periodeEnCours, retardsDuJour, soldeMois, soldePersonne,
} from './soldesHeures.js';

const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} au lieu de ${b}`);
const contrat = (extra = {}) => ({ id: 'k1', profileId: 'u1', taux: 100, heuresSemaine: 42, debut: '2026-01-01', fin: null, ...extra });
const horaire = (date, debut, fin, extra = {}) => ({ userId: 'u1', date, debut, fin, pause: 0, pointageDebut: debut, pointageFin: fin, ...extra });
const absence = (motif, dateDebut, dateFin = dateDebut) => ({ userId: 'u1', motif, dateDebut, dateFin });

test('mois plein de 31 jours à 100 % et 42 h : 186 h dues', () => {
  const r = soldeMois({ mois: '2026-12', userId: 'u1', contrats: [contrat()], shifts: [], absences: [] });
  proche(r.heuresDues, 42 * 31 / 7);
  assert.equal(r.joursDus, 31);
  assert.equal(r.heuresFaites, 0);
  proche(r.solde, -186);
});

test('mois à 30 jours (novembre) : 180 h dues', () => {
  const r = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat()], shifts: [], absences: [] });
  proche(r.heuresDues, 180);
});

test('mois à 28 jours (février 2027) : 168 h dues', () => {
  assert.deepEqual(bornesMois('2027-02'), { debut: '2027-02-01', fin: '2027-02-28' });
  const r = soldeMois({ mois: '2027-02', userId: 'u1', contrats: [contrat()], shifts: [], absences: [] });
  proche(r.heuresDues, 168);
});

test('passage à l\'heure d\'hiver (25.10.2026) : octobre compte 31 jours, pas 30,96', () => {
  assert.equal(joursEntre('2026-10-01', '2026-10-31').length, 31);
  assert.ok(joursEntre('2026-10-24', '2026-10-27').join() === '2026-10-24,2026-10-25,2026-10-26,2026-10-27');
  const r = soldeMois({ mois: '2026-10', userId: 'u1', contrats: [contrat()], shifts: [horaire('2026-10-25', '10:00', '15:00')], absences: [] });
  proche(r.heuresDues, 186);
  proche(r.heuresFaites, 5);
});

test('service coupé : les deux créneaux du jour comptent, pause déduite', () => {
  const r = soldeMois({
    mois: '2026-10', userId: 'u1', contrats: [contrat()], absences: [],
    shifts: [horaire('2026-10-05', '10:00', '15:00', { pause: 30 }), horaire('2026-10-05', '17:00', '23:00')],
  });
  proche(r.heuresFaites, 4.5 + 6);
});

test('horaire sans départ pointé : rien de fait, comme au relevé CCNT', () => {
  const r = soldeMois({ mois: '2026-10', userId: 'u1', contrats: [contrat()], absences: [], shifts: [horaire('2026-10-05', '10:00', '15:00', { pointageFin: null })] });
  assert.equal(r.heuresFaites, 0);
});

test('chaque motif d\'absence : congé, vacances, formation et jour férié créditent un jour', () => {
  for (const motif of ['conge', 'vacances', 'formation', 'ferie']) {
    const r = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat()], shifts: [], absences: [absence(motif, '2026-11-02')] });
    assert.equal(r.joursDus, 29, motif);
    proche(r.heuresDues, 42 * 29 / 7);
    assert.equal(r.joursParMotif[motif], 1, motif);
  }
});

test('« absence » ne crédite pas : jours dus inchangés, jour compté à part', () => {
  const r = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat()], shifts: [], absences: [absence('absence', '2026-11-02', '2026-11-04')] });
  assert.equal(r.joursDus, 30);
  proche(r.heuresDues, 180);
  assert.equal(r.joursParMotif.absence, 3);
});

test('vacances sur une semaine qui déborde du mois : seuls les jours du mois comptent', () => {
  const r = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat()], shifts: [], absences: [absence('vacances', '2026-10-28', '2026-11-03')] });
  assert.equal(r.joursParMotif.vacances, 3);
  assert.equal(r.joursDus, 27);
});

test('contrat commencé le 16 du mois : 16 jours dus sur 31', () => {
  const r = soldeMois({ mois: '2026-10', userId: 'u1', contrats: [contrat({ debut: '2026-10-16' })], shifts: [horaire('2026-10-02', '08:00', '12:00')], absences: [] });
  assert.equal(r.joursDus, 16);
  proche(r.heuresDues, 42 * 16 / 7);
  proche(r.heuresFaites, 4); // les heures pointées avant le contrat restent faites (même mesure que le relevé)
});

test('taux 50 % : moitié des heures dues', () => {
  const r = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat({ taux: 50 })], shifts: [], absences: [] });
  proche(r.heuresDues, 90);
  assert.equal(r.contrat.taux, 50);
});

test('changement de taux en cours de mois : chaque jour prend son contrat', () => {
  const r = soldeMois({
    mois: '2026-11', userId: 'u1', shifts: [], absences: [],
    contrats: [contrat({ id: 'a', debut: '2026-01-01', fin: '2026-11-15' }), contrat({ id: 'b', taux: 50, debut: '2026-11-16' })],
  });
  proche(r.heuresDues, 42 * 15 / 7 + 21 * 15 / 7);
  assert.equal(r.contrat.id, 'b');
});

test('retard de 4 minutes non compté, de 6 minutes compté', () => {
  const r = soldeMois({
    mois: '2026-10', userId: 'u1', contrats: [contrat()], absences: [],
    shifts: [
      horaire('2026-10-05', '10:00', '15:00', { pointageDebut: '10:04' }),
      horaire('2026-10-06', '10:00', '15:00', { pointageDebut: '10:06' }),
      horaire('2026-10-07', '10:00', '15:00', { pointageDebut: '10:05' }),
      horaire('2026-10-08', '10:00', '15:00', { pointageDebut: '09:50' }),
    ],
  });
  assert.deepEqual(r.retards, { nombre: 1, minutes: 6 });
});

test('sans contrat : solde et heures dues non calculés (null, jamais 0), heures faites gardées', () => {
  const r = soldeMois({ mois: '2026-10', userId: 'u1', contrats: [contrat({ profileId: 'autre' })], shifts: [horaire('2026-10-05', '10:00', '15:00')], absences: [] });
  assert.equal(r.avecContrat, false);
  assert.equal(r.solde, null);
  assert.equal(r.heuresDues, null);
  proche(r.heuresFaites, 5);
  assert.equal(formatSolde(r.solde), '');
});

test('contrat fini avant la période : sans contrat', () => {
  const r = soldeMois({ mois: '2026-10', userId: 'u1', contrats: [contrat({ fin: '2026-09-30' })], shifts: [], absences: [] });
  assert.equal(r.avecContrat, false);
});

test('calcHeures : même résultat que le relevé CCNT, départ après minuit au lendemain', () => {
  assert.equal(calcHeures('10:00', '15:00', 30), 4.5);
  assert.equal(calcHeures('18:00', '00:30', 0), 6.5);
  assert.equal(calcHeures('', '15:00', 0), null);
});

test('période en cours : du 1er à hier, le 1er le mois précédent entier', () => {
  assert.deepEqual(periodeEnCours('2026-10-29'), { debut: '2026-10-01', fin: '2026-10-28', complet: false });
  assert.deepEqual(periodeEnCours('2026-11-01'), { debut: '2026-10-01', fin: '2026-10-31', complet: true });
  assert.deepEqual(periodeEnCours('2027-03-01'), { debut: '2027-02-01', fin: '2027-02-28', complet: true });
});

test('retards du jour : par personne, le plus en retard d\'abord', () => {
  const r = retardsDuJour([
    horaire('2026-10-29', '10:00', '15:00', { userId: 'a', pointageDebut: '10:07' }),
    horaire('2026-10-29', '17:00', '23:00', { userId: 'a', pointageDebut: '17:10' }),
    horaire('2026-10-29', '08:00', '12:00', { userId: 'b', pointageDebut: '08:30' }),
    horaire('2026-10-29', '08:00', '12:00', { userId: 'c', pointageDebut: '08:03' }),
    horaire('2026-10-28', '08:00', '12:00', { userId: 'd', pointageDebut: '09:00' }),
  ], '2026-10-29');
  assert.deepEqual(r, [{ userId: 'b', minutes: 30 }, { userId: 'a', minutes: 17 }]);
});

test('formatSolde : signe et minutes', () => {
  assert.equal(formatSolde(3.25), '+3 h 15');
  assert.equal(formatSolde(-1 - 5 / 60), '-1 h 05');
  assert.equal(formatSolde(0.001), '0 h');
  assert.equal(formatSolde(null), '');
});

test('période libre (semaine) : même règle que le mois', () => {
  const r = soldePersonne({ userId: 'u1', debut: '2026-10-26', fin: '2026-11-01', contrats: [contrat()], shifts: [], absences: [] });
  proche(r.heuresDues, 42);
});

// ── Série d'une équipe (module Statistiques) ──
import { serieHeures } from './soldesHeures.js';
import { jeuHoraires, PERSONNES } from './jeuHoraires.mjs';
import { chiffresGestion } from '../dashboard/tableauLogique.js';

const moisDe2026 = () => Array.from({ length: 12 }, (_, m) => bornesMois(`2026-${String(m + 1).padStart(2, '0')}`));
const somme = (liste) => liste.reduce((s, v) => s + (v || 0), 0);

test('série : plus de mille horaires, la somme des mois fait l\'année, par personne comme la grille', () => {
  const { shifts, contrats, absences } = jeuHoraires();
  assert.ok(shifts.length > 1000);
  const mois = serieHeures({ shifts, contrats, absences, tranches: moisDe2026() });
  const [annee] = serieHeures({ shifts, contrats, absences, tranches: [{ debut: '2026-01-01', fin: '2026-12-31' }] });
  proche(somme(mois.map((p) => p.prevues)), annee.prevues);
  proche(somme(mois.map((p) => p.pointees)), annee.pointees);
  assert.equal(somme(mois.map((p) => p.retards.nombre)), annee.retards.nombre);
  assert.equal(somme(mois.map((p) => p.retards.minutes)), annee.retards.minutes);
  // Grille du Planning : calcHeures de chaque horaire de la personne.
  PERSONNES.forEach((u) => {
    const grille = shifts.filter((s) => s.userId === u).reduce((t, s) => t + parseFloat(calcHeures(s.debut, s.fin, s.pause)), 0);
    proche(annee.parPersonne[u].prevues, grille);
  });
});

test('série : le solde d\'un mois est celui de soldeMois, personne par personne ; la somme des jours fait le mois', () => {
  const { shifts, contrats, absences } = jeuHoraires();
  const [oct] = serieHeures({ shifts, contrats, absences, tranches: [bornesMois('2026-10')] });
  ['u1', 'u2'].forEach((u) => proche(oct.soldes[u], soldeMois({ mois: '2026-10', userId: u, contrats, shifts, absences }).solde));
  assert.equal(oct.soldes.u3, undefined, 'contrat fini le 30.09 : pas de solde en octobre');
  assert.equal(oct.soldes.u4, undefined, 'sans contrat : pas de solde');
  const jours = serieHeures({ shifts, contrats, absences, tranches: joursEntre('2026-10-01', '2026-10-31').map((j) => ({ debut: j, fin: j })) });
  proche(somme(jours.map((p) => p.solde)), oct.solde);
  const [juil] = serieHeures({ shifts, contrats, absences, tranches: [bornesMois('2026-07')] });
  assert.equal(juil.absences.vacances, 14);
});

test('série : sans contrat le solde est n/a, au-delà de 400 jours aussi (jamais tronqué)', () => {
  const { shifts } = jeuHoraires();
  const [p] = serieHeures({ shifts, contrats: [], absences: [], tranches: [bornesMois('2026-05')] });
  assert.equal(p.solde, null);
  const { contrats } = jeuHoraires();
  const [long] = serieHeures({ shifts, contrats, absences: [], tranches: [{ debut: '2025-01-01', fin: '2026-12-31' }] });
  assert.equal(long.solde, null);
  assert.equal(long.absences, null);
  const [vide] = serieHeures({ shifts, contrats, absences: [], tranches: [{ debut: '2024-01-01', fin: '2024-01-07' }] });
  assert.equal(vide.vide, true);
});

test('série : sept jours d\'heures prévues égalent la carte du tableau de bord, horaire qui passe minuit compris', () => {
  const sansNuit = jeuHoraires().shifts;
  const [p] = serieHeures({ shifts: sansNuit, contrats: [], absences: [], tranches: [{ debut: '2026-11-09', fin: '2026-11-15' }] });
  assert.equal(Math.round(p.prevues * 10) / 10, chiffresGestion({ pertes: [], shifts: sansNuit, couverts: [], aujourdhui: '2026-11-09' }).heures);
  // Horaire de 08:00 à 01:30 : 17,5 h pour la grille comme pour la carte du
  // tableau de bord, une seule règle (dureeHoraire.js, afa4da3).
  const nuit = jeuHoraires({ nuit: true }).shifts;
  const [q] = serieHeures({ shifts: nuit, contrats: [], absences: [], tranches: [{ debut: '2026-11-09', fin: '2026-11-15' }] });
  assert.ok(nuit.some((s) => s.debut === '08:00' && s.fin === '01:30'));
  assert.equal(Math.round(q.prevues * 10) / 10, chiffresGestion({ pertes: [], shifts: nuit, couverts: [], aujourdhui: '2026-11-09' }).heures);
});

// Motif confidentiel (P0-B-03) : un motif non communiqué (null) rend le solde
// incalculable, jamais un zéro ni un chiffre calculé sur la valeur neutre.
test('motif réservé : ni heures dues, ni solde, ni jours dus ; heures faites et retards gardés', () => {
  const r = soldeMois({
    mois: '2026-11', userId: 'u1', contrats: [contrat()],
    shifts: [horaire('2026-11-05', '08:00', '12:00', { pointageDebut: '08:10' })],
    absences: [absence(null, '2026-11-02', '2026-11-03')],
  });
  assert.equal(r.reserve, true);
  assert.equal(r.heuresDues, null);
  assert.equal(r.solde, null);
  assert.equal(r.joursDus, null);
  assert.equal(r.joursReserves, 2);
  assert.deepEqual(r.joursParMotif, {}, 'un motif réservé n\'est compté dans aucun motif');
  assert.equal(r.avecContrat, true);
  proche(r.heuresFaites, 3 + 50 / 60);
  assert.equal(r.retards.nombre, 1);
  assert.equal(formatSolde(r.solde), '', 'rien d\'affichable');
});

test('motif réservé hors contrat ou hors période : le solde reste calculable', () => {
  const avant = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat({ debut: '2026-11-10' })], shifts: [], absences: [absence(null, '2026-11-02')] });
  assert.equal(avant.reserve, false, 'jour sans contrat : le crédit ne change rien');
  assert.equal(avant.joursReserves, 1);
  assert.equal(avant.joursDus, 21);
  const autre = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat()], shifts: [], absences: [{ ...absence(null, '2026-11-02'), userId: 'u2' }, absence('vacances', '2026-11-03')] });
  assert.equal(autre.reserve, false, 'le motif réservé d\'une autre personne ne compte pas');
  assert.equal(autre.joursDus, 29);
  const dehors = soldeMois({ mois: '2026-11', userId: 'u1', contrats: [contrat()], shifts: [], absences: [absence(null, '2026-10-30', '2026-10-31')] });
  assert.equal(dehors.reserve, false);
  assert.equal(dehors.joursDus, 30);
});

test('série : un motif réservé retire la somme des soldes et la ventilation par motif', () => {
  const tranche = bornesMois('2026-11');
  const contrats = [contrat(), contrat({ id: 'k2', profileId: 'u2' })];
  const [p] = serieHeures({ shifts: [], contrats, absences: [absence('vacances', '2026-11-02'), { ...absence(null, '2026-11-03'), userId: 'u2' }], tranches: [tranche] });
  assert.equal(p.reserve, true);
  assert.equal(p.solde, null, 'une somme partielle serait fausse');
  assert.equal(p.absences, null);
  assert.deepEqual(Object.keys(p.soldes), ['u1'], 'seules les personnes calculables');
  const [sansContrat] = serieHeures({ shifts: [], contrats: [contrat()], absences: [{ ...absence(null, '2026-11-03'), userId: 'u2' }], tranches: [tranche] });
  assert.equal(sansContrat.reserve, true);
  assert.notEqual(sansContrat.solde, null, 'solde de u1 calculable : u2 n\'a pas de contrat');
  assert.equal(sansContrat.absences, null, 'ventilation partielle : retirée');
  const [clair] = serieHeures({ shifts: [], contrats, absences: [absence('vacances', '2026-11-02')], tranches: [tranche] });
  assert.equal(clair.reserve, false);
  assert.deepEqual(clair.absences, { vacances: 1 });
});
