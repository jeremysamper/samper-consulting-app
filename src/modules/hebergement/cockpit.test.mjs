// node --test : cockpit « Chambres et séjours » (cockpit.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FILTRES, GRAVITE, aTraiter, compteurs, demandesPressantes, dimensionsChambre, dimensionsDesChambres, filtrer,
  journee, nePasDeranger, ordresPressants, parEtage, prochainSejour, sejoursPassesDeLaChambre,
} from './cockpit.js';

const J = '2026-12-04';
const MAINTENANT = '2026-12-04T10:00:00.000Z';
const ch = (id, numero, etage, statutMenage = 'propre', extra = {}) => ({ id, numero, etage, statutMenage, actif: true, horsServiceMotif: '', ...extra });
const sj = (id, chambreId, arrivee, depart, statut, extra = {}) => ({ id, chambreId, arrivee, depart, statut, nomHote: `Hote ${id}`, nbAdultes: 2, nbEnfants: 0, hoteId: null, ...extra });

const chambres = [
  ch('c101', '101', '1', 'a_faire'),
  ch('c102', '102', '1', 'propre'),
  ch('c103', '103', '1', 'en_cours'),
  ch('c201', '201', '2', 'inspectee'),
  ch('c202', '202', '2', 'hors_service', { horsServiceMotif: 'Fuite' }),
  ch('c203', '203', '2', 'a_faire'),
  ch('c9', '9', '', 'propre'),
  ch('cx', 'X', '3', 'propre', { actif: false }),
];
const sejours = [
  sj('s1', 'c101', '2026-12-01', J, 'en_maison'), // départ encore en maison
  sj('s2', 'c101', J, '2026-12-06', 'prevu'), // arrivée dans une chambre à faire, après un départ
  sj('s3', 'c102', '2026-12-02', '2026-12-07', 'en_maison'), // recouche
  sj('s4', 'c103', J, '2026-12-05', 'prevu'), // arrivée, ménage en cours
  sj('s5', 'c201', J, '2026-12-05', 'prevu', { hoteId: 'h-vip' }), // arrivée VIP, chambre prête
  sj('s6', 'c202', J, '2026-12-05', 'prevu'), // arrivée dans une chambre hors service
  sj('s7', null, J, '2026-12-08', 'prevu'), // arrivée sans chambre
  sj('s8', 'c203', '2026-11-30', J, 'parti'), // départ fait
  sj('s9', 'c9', '2026-12-10', '2026-12-12', 'prevu'), // plus tard
  sj('s10', 'c9', '2026-11-20', '2026-11-22', 'parti'),
  sj('s11', 'c9', '2026-11-25', '2026-11-27', 'annule'),
];
const demandes = [
  { id: 'd1', chambreId: 'c102', titre: 'Serviettes', statut: 'ouverte', priorite: 'normale', echeance: '2026-12-04T09:30:00.000Z', escaladee: false, pole: 'etages', createdAt: '2026-12-04T08:00:00Z' },
  { id: 'd2', chambreId: 'c103', titre: 'Fuite douche', statut: 'en_cours', priorite: 'urgente', echeance: null, escaladee: false, pole: 'technique', createdAt: '2026-12-04T07:00:00Z' },
  { id: 'd3', chambreId: 'c9', titre: 'Oreiller', statut: 'ouverte', priorite: 'basse', echeance: '2026-12-05T09:00:00.000Z', escaladee: false, pole: 'etages', createdAt: '2026-12-04T06:00:00Z' },
  { id: 'd4', chambreId: 'c101', titre: 'Fait', statut: 'faite', priorite: 'urgente', echeance: null, escaladee: false, pole: 'etages', createdAt: '2026-12-03T06:00:00Z' },
];
const ordres = [
  { id: 'o1', chambreId: 'c201', titre: 'Ampoule', statut: 'ouvert', priorite: 'normale', prevuLe: '', createdAt: '2026-12-03' },
  { id: 'o2', chambreId: null, titre: 'Ascenseur', statut: 'planifie', priorite: 'urgente', prevuLe: '2026-12-09', createdAt: '2026-12-01' },
  { id: 'o3', chambreId: 'c9', titre: 'Peinture', statut: 'termine', priorite: 'urgente', prevuLe: '', createdAt: '2026-11-01' },
];
const hotes = [{ id: 'h-vip', vip: true }];
const ctx = { sejours, ordres, demandes, jour: J, maintenantIso: MAINTENANT };
const dims = dimensionsDesChambres(chambres, ctx);
const dimDe = (id) => dims.find((d) => d.chambre.id === id);

test('une chambre inactive est écartée', () => {
  assert.equal(dims.length, 7);
  assert.ok(!dimDe('cx'));
});

test('occupation lue dans les séjours, une dimension à part', () => {
  assert.equal(dimDe('c101').occupation, 'depart_arrivee');
  assert.equal(dimDe('c102').occupation, 'recouche');
  assert.equal(dimDe('c103').occupation, 'arrivee');
  assert.equal(dimDe('c202').occupation, 'hors_service');
  assert.equal(dimDe('c203').occupation, 'depart');
  assert.equal(dimDe('c9').occupation, 'libre');
});

test('ménage, technique, prête : hors service n\'est pas un état de ménage', () => {
  assert.equal(dimDe('c202').menage, null);
  assert.equal(dimDe('c202').technique, 'hors_service');
  assert.equal(dimDe('c202').prete, false);
  assert.equal(dimDe('c201').technique, 'signale');
  assert.equal(dimDe('c201').prete, true);
  assert.equal(dimDe('c9').technique, 'ok', 'un ordre terminé ne compte plus');
});

test('hors service lu dans la colonne neuve quand elle existe', () => {
  const d = dimensionsChambre(ch('n1', '301', '3', 'propre', { horsService: true }), ctx);
  assert.equal(d.occupation, 'hors_service');
  assert.equal(d.menage, 'propre', 'le ménage reste lisible');
  assert.equal(d.prete, false);
});

test('ne pas déranger : posé, pas commencé, échu', () => {
  assert.equal(nePasDeranger({ nePasDerangerDepuis: '2026-12-04T08:00:00Z' }, MAINTENANT), true);
  assert.equal(nePasDeranger({ nePasDerangerDepuis: '2026-12-04T11:00:00Z' }, MAINTENANT), false);
  assert.equal(nePasDeranger({ nePasDerangerDepuis: '2026-12-04T08:00:00Z', nePasDerangerJusquA: '2026-12-04T09:00:00Z' }, MAINTENANT), false);
  assert.equal(nePasDeranger({}, MAINTENANT), false);
});

test('compteurs du jour : séjours pour les arrivées et départs, chambres pour le reste', () => {
  const c = compteurs({ dims, sejours, demandes, jour: J });
  assert.deepEqual(c, {
    total: 7, occupees: 5, libres: 2, arrivees: 5, departs: 2, recouches: 1,
    pretes: 3, a_faire: 2, en_cours: 1, hors_service: 1, demandes: 3,
  });
});

test('chaque filtre de la grille a sa règle ; un filtre inconnu rend tout', () => {
  for (const f of FILTRES) assert.ok(Array.isArray(filtrer(dims, f.id)), f.id);
  assert.deepEqual(filtrer(dims, 'arrivees').map((d) => d.chambre.numero), ['101', '103', '201', '202']);
  assert.deepEqual(filtrer(dims, 'demandes').map((d) => d.chambre.numero), ['102', '103', '9']);
  assert.deepEqual(filtrer(dims, 'libres').map((d) => d.chambre.numero), ['203', '9'], 'la 203, partie ce matin, est libre ce soir');
  assert.equal(filtrer(dims, 'inconnu').length, dims.length);
});

test('à traiter : gravité, puis échéance, puis numéro', () => {
  const points = aTraiter({ dims, chambres, sejours, demandes, ordres, hotes, jour: J, maintenantIso: MAINTENANT });
  assert.deepEqual(points.map((p) => [p.type, p.numero]), [
    ['demande', '103'],
    ['arrivee_hors_service', '202'],
    ['demande', '102'],
    ['arrivee_pas_prete', '101'],
    ['arrivee_ordre', '201'],
    ['ordre', null],
    ['sans_chambre', null],
    ['arrivee_pas_prete', '103'],
    ['arrivee_vip', '201'],
  ]);
  assert.equal(points[0].gravite, GRAVITE.critique);
  assert.equal(points[1].gravite, GRAVITE.critique);
  assert.equal(points.find((p) => p.numero === '101').detail, 'Le client précédent n’a pas encore quitté l’établissement.');
});

test('à traiter : une demande ni urgente, ni en retard, ni escaladée n\'y est pas', () => {
  const points = aTraiter({ dims, chambres, sejours, demandes, ordres, hotes, jour: J, maintenantIso: MAINTENANT });
  assert.ok(!points.some((p) => p.demandeId === 'd3'));
  assert.ok(!points.some((p) => p.demandeId === 'd4'));
});

test("à traiter : un ordre né d'une demande déjà citée ne se répète pas", () => {
  const ne = { ...ordres.find((o) => o.priorite === 'urgente'), id: 'o9', chambreId: null, priorite: 'urgente', statut: 'ouvert' };
  const avec = (demandeId) => aTraiter({ dims, chambres, sejours, demandes, ordres: [{ ...ne, demandeId }], hotes, jour: J, maintenantIso: MAINTENANT })
    .filter((p) => p.type === 'ordre').length;
  const citee = aTraiter({ dims, chambres, sejours, demandes, ordres: [], hotes, jour: J, maintenantIso: MAINTENANT }).find((p) => p.demandeId).demandeId;
  assert.equal(avec(citee), 0, 'la demande est déjà dans la liste');
  assert.equal(avec('d3'), 1, 'une demande qui ne presse pas n\'est pas citée : l\'ordre l\'est');
  assert.equal(avec(null), 1, 'un ordre sans demande reste');
});

test("lot 5 : une chambre propre qu'un contrôle bloque n'est pas prête ; un contrôle conforme ou dérogé ne bloque plus", () => {
  const k = (o) => ({ id: 'k', chambreId: 'c201', bloque: ['chambre_prete'], statut: 'a_faire', derogationAt: null, interventionId: null, ...o });
  const avec = (controles) => dimensionsDesChambres(chambres, { ...ctx, controles });
  assert.equal(avec([k()]).find((d) => d.chambre.id === 'c201').prete, false);
  assert.equal(avec([k({ statut: 'conforme' })]).find((d) => d.chambre.id === 'c201').prete, true);
  assert.equal(avec([k({ derogationAt: '2026-12-04T09:00:00Z' })]).find((d) => d.chambre.id === 'c201').prete, true);
  assert.equal(dimDe('c201').prete, true, 'sans contrôles lus, rien ne change');
  const d = avec([k()]);
  const points = aTraiter({ dims: d, chambres, sejours, demandes: [], ordres: [], hotes, jour: J, maintenantIso: MAINTENANT });
  const p = points.find((x) => x.type === 'arrivee_pas_prete' && x.numero === '201');
  assert.equal(p.detail, 'Contrôle à valider.');
});

test('à traiter : un client déjà arrivé ne fait pas de point « pas prête »', () => {
  const s = sejours.map((x) => (x.id === 's4' ? { ...x, statut: 'en_maison' } : x));
  const d = dimensionsDesChambres(chambres, { ...ctx, sejours: s });
  const points = aTraiter({ dims: d, chambres, sejours: s, demandes: [], ordres: [], hotes, jour: J, maintenantIso: MAINTENANT });
  assert.ok(!points.some((p) => p.sejourId === 's4'));
});

test('à traiter : retour en service dépassé', () => {
  const c = [ch('r1', '501', '5', 'hors_service', { horsService: true, horsServiceJusquAu: '2026-12-02' })];
  const d = dimensionsDesChambres(c, { sejours: [], ordres: [], demandes: [], jour: J, maintenantIso: MAINTENANT });
  const points = aTraiter({ dims: d, chambres: c, sejours: [], demandes: [], ordres: [], jour: J, maintenantIso: MAINTENANT });
  assert.deepEqual(points.map((p) => p.type), ['retour_service']);
});

test('la journée : départs et arrivées par chambre, sans chambre en dernier ; tables par heure', () => {
  const liens = [
    { id: 'l1', sejourId: 's3', type: 'reservation', cibleId: 'r1' },
    { id: 'l2', sejourId: 's5', type: 'reservation', cibleId: 'r2' },
    { id: 'l3', sejourId: 's5', type: 'reservation', cibleId: 'r3' },
    { id: 'l4', sejourId: 's11', type: 'reservation', cibleId: 'r1' },
  ];
  const reservations = [
    { id: 'r1', dateService: J, heure: '19:30', nbCouverts: 2, service: 'soir', statut: 'confirmee' },
    { id: 'r2', dateService: J, heure: '12:15', nbCouverts: 2, service: 'midi', statut: 'confirmee' },
    { id: 'r3', dateService: J, heure: '20:00', nbCouverts: 2, service: 'soir', statut: 'annulee' },
  ];
  const j = journee({ sejours, chambres, liens, reservations, jour: J });
  assert.deepEqual(j.departs.map((x) => [x.numero, x.fait]), [['101', false], ['203', true]]);
  assert.deepEqual(j.arrivees.map((x) => x.numero), ['101', '103', '201', '202', null]);
  assert.deepEqual(j.tables.map((x) => [x.heure, x.numero]), [['12:15', '201'], ['19:30', '102']]);
});

test('par étage : ordre numérique, sans étage en dernier', () => {
  assert.deepEqual(parEtage(dims).map((g) => [g.etage, g.dims.length]), [['1', 3], ['2', 3], ['', 1]]);
});

test('demandes et ordres pressants', () => {
  assert.deepEqual(demandesPressantes(demandes, MAINTENANT).map((d) => d.id), ['d1', 'd2', 'd3']);
  assert.deepEqual(ordresPressants(ordres).map((o) => o.id), ['o2', 'o1']);
});

test('historique et prochain séjour d\'une chambre', () => {
  assert.deepEqual(sejoursPassesDeLaChambre(sejours, 'c9', J).map((s) => s.id), ['s10']);
  assert.equal(prochainSejour(sejours, 'c9', J).id, 's9');
  assert.equal(prochainSejour(sejours, 'c102', J), null);
});

test('arrivée prévue sans réponse sur les allergies : un point qui ouvre le séjour ; rien quand la colonne manque ou après réponse', () => {
  const c = [ch('c1', '1', '1', 'propre')];
  const s = [
    sj('a', 'c1', J, '2026-12-05', 'prevu', { allergiesEtat: null }),
    sj('b', null, J, '2026-12-05', 'prevu', { allergiesEtat: null }),
    sj('c', 'c1', J, '2026-12-05', 'prevu', { allergiesEtat: 'aucune' }),
    sj('d', 'c1', J, '2026-12-05', 'prevu'),
    sj('e', 'c1', J, '2026-12-05', 'en_maison', { allergiesEtat: null }),
  ];
  const d = dimensionsDesChambres(c, { sejours: s, jour: J, maintenantIso: MAINTENANT });
  const pts = aTraiter({ dims: d, chambres: c, sejours: s, jour: J, maintenantIso: MAINTENANT }).filter((p) => p.type === 'allergies_non_demandees');
  assert.deepEqual(pts.map((p) => p.sejourId).sort(), ['a', 'b']);
  assert.equal(pts.find((p) => p.sejourId === 'a').numero, '1');
  assert.equal(pts[0].gravite, GRAVITE.attention);
});
