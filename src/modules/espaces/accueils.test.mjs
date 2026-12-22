// node --test : les calculs des accueils des quatre espaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  couvertsDuService, devisARevoir, echeanceDeListe, feuilleImprimee, miseEnPlaceParPoste, serviceDuGroupe, ventesComparees,
} from './accueils.js';

const JOUR = '2026-12-22';
const sejour = (id, n, plus = {}) => ({ id, statut: 'en_maison', pension: 'demi', arrivee: '2026-12-20', depart: '2026-12-24', nb_adultes: n, nb_enfants: 0, ...plus });
const resa = (id, n, plus = {}) => ({ id, date_service: JOUR, service: 'soir', statut: 'confirme', nb_couverts: n, groupe_evenement_id: null, ...plus });
const groupe = (nbPax) => ({ id: 'g1', nom: 'Les Tilleuls', dateEvenement: JOUR, heure: '19:00', nbPax, annule: false });
const maison = (nbPax) => ({
  jour: JOUR, service: 'soir',
  sejours: [sejour('s1', 10), sejour('s2', 8), sejour('s3', 4, { pension: 'petit_dejeuner' })],
  // La base tient la réservation du groupe à son effectif : elle suit ici aussi.
  reservations: [resa('r1', 9), resa('r2', 7), resa('r3', nbPax, { groupe_evenement_id: 'g1' })],
  groupes: [groupe(nbPax)],
});

test('18 pensions, 16 individuels et un groupe de 8 relié à sa réservation font 42 couverts', () => {
  const c = couvertsDuService(maison(8));
  assert.deepEqual([c.pensions, c.individuels, c.groupes, c.total, c.nbGroupes], [18, 16, 8, 42, 1]);
});

test('le groupe passe à 10 : 44 couverts, pensions inchangées, devis signalé et intact', () => {
  const c = couvertsDuService(maison(10));
  assert.deepEqual([c.pensions, c.individuels, c.groupes, c.total], [18, 16, 10, 44]);
  const devis = [{ id: 'd1', groupeEvenementId: 'g1', statut: 'envoye', nbPax: 8, valideJusqu: '2026-12-31' }];
  const avant = structuredClone(devis);
  const vus = devisARevoir({ devis, groupes: [groupe(10)], aujourdhui: JOUR });
  assert.deepEqual(vus.map((x) => [x.devis.id, x.prevus, x.actuels]), [['d1', 8, 10]]);
  assert.deepEqual(devis, avant);
  assert.equal(devisARevoir({ devis, groupes: [groupe(8)], aujourdhui: JOUR }).length, 0);
});

test('la réservation du groupe en retard sur son effectif ne change pas le total', () => {
  const m = maison(10);
  m.reservations[2].nb_couverts = 8;
  assert.equal(couvertsDuService(m).total, 44);
});

test('sans accès aux groupes, leur réservation les compte une fois', () => {
  const c = couvertsDuService({ ...maison(8), groupes: null });
  assert.deepEqual([c.groupes, c.total, c.listeGroupes.length], [8, 42, 0]);
});

test('un groupe sans réservation compte, un groupe annulé et sa réservation non', () => {
  const m = maison(8);
  m.reservations = m.reservations.slice(0, 2);
  assert.equal(couvertsDuService(m).total, 42);
  const annule = maison(8);
  annule.groupes[0].annule = true;
  assert.equal(couvertsDuService(annule).total, 34);
});

test('un séjour relié à une table ou à un groupe du même service ne compte pas deux fois', () => {
  const m = maison(8);
  assert.equal(couvertsDuService({ ...m, liens: [{ type: 'reservation', sejour_id: 's1', cible_id: 'r1' }] }).pensions, 8);
  assert.equal(couvertsDuService({ ...m, liens: [{ type: 'groupe', sejourId: 's2', cibleId: 'g1' }] }).pensions, 10);
  assert.equal(couvertsDuService({ ...m, liens: [{ type: 'reservation', sejour_id: 's1', cible_id: 'autre' }] }).pensions, 18);
});

test('annulations, no-shows, autre jour et autre service ne comptent pas ; un brunch compte au midi', () => {
  const m = maison(8);
  m.reservations.push(resa('x1', 5, { statut: 'annule' }), resa('x2', 5, { statut: 'no_show' }), resa('x3', 5, { service: 'midi' }), resa('x4', 5, { date_service: '2026-12-23' }), resa('x5', 3, { service: 'brunch' }));
  assert.equal(couvertsDuService(m).total, 42);
  assert.equal(couvertsDuService({ ...m, service: 'midi' }).total, 8);
});

test('service d’un groupe : avant 16 h midi, sinon soir', () => {
  assert.deepEqual(['12:00', '15:59:00', '16:00', '', null].map(serviceDuGroupe), ['midi', 'midi', 'soir', 'soir', 'soir']);
});

test('devis refusé, expiré, d’un groupe passé ou annulé : rien à revoir', () => {
  const d = (plus) => [{ id: 'd', groupeEvenementId: 'g1', statut: 'envoye', nbPax: 8, ...plus }];
  assert.equal(devisARevoir({ devis: d({ statut: 'refuse' }), groupes: [groupe(10)], aujourdhui: JOUR }).length, 0);
  assert.equal(devisARevoir({ devis: d({ valideJusqu: '2026-12-01' }), groupes: [groupe(10)], aujourdhui: JOUR }).length, 0);
  assert.equal(devisARevoir({ devis: d(), groupes: [groupe(10)], aujourdhui: '2026-12-23' }).length, 0);
  assert.equal(devisARevoir({ devis: d(), groupes: [{ ...groupe(10), annule: true }], aujourdhui: JOUR }).length, 0);
});

test('ventes : seuls les jours connus des deux semaines se comparent', () => {
  const parJour = [
    { jour: '2026-12-21', ttc: 300 }, { jour: '2026-12-14', ttc: 200 },
    { jour: '2026-12-20', ttc: 900 }, // le 13 n'a pas de chiffre : hors comparaison
    { jour: '2026-12-22', ttc: 5000 }, // aujourd'hui n'est pas fini
  ];
  const v = ventesComparees(parJour, JOUR);
  assert.deepEqual([v.total, v.comparables, v.courant, v.precedent, v.ecart], [1200, 1, 300, 200, 50]);
  const vide = ventesComparees([], JOUR);
  assert.deepEqual([vide.total, vide.ecart, vide.comparables], [null, null, 0]);
});

test('mise en place par poste : le jour demandé, plus ce qui reste en retard', () => {
  const l = (id, dateService, poste, faits) => ({ id, nom: id, dateService, poste, items: faits.map((fait, i) => ({ id: `${id}${i}`, label: `p${i}`, quantite: 2, unite: 'kg', fait })) });
  const listes = [
    l('jour', JOUR, 'Chaud', [true, false]), l('retard', '2026-12-21', 'Froid', [false]), l('finie', '2026-12-21', 'Froid', [true]),
    l('demain', '2026-12-23', null, [false]),
  ];
  const p = miseEnPlaceParPoste(listes, { jour: JOUR, aujourdhui: JOUR });
  assert.deepEqual(p.map((x) => [x.poste, x.reste, x.listes.map((y) => [y.id, y.echeance])]), [['Chaud', 1, [['jour', 'aujourdhui']]], ['Froid', 1, [['retard', 'retard']]]]);
  assert.deepEqual(miseEnPlaceParPoste(listes, { jour: '2026-12-23', aujourdhui: JOUR }).map((x) => [x.poste, x.reste]), [['', 1]]);
  assert.equal(echeanceDeListe(null, JOUR), 'sans_date');
  const feuille = feuilleImprimee({ libelleJour: 'mardi 22 décembre', libelleService: 'soir', couverts: couvertsDuService(maison(8)), postes: p });
  assert.equal(feuille.sousTitre, 'mardi 22 décembre. 42 couverts : 18 en pension, 16 sur réservation, 8 en groupe');
  assert.deepEqual(feuille.sections[0].items[0], { label: 'p0', qtyText: '2 kg', fait: true });
});
