import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allergiesSansAlerte, attendLectureCuisine, lecturePar, mapVigilance, pourLaCuisineEtLaSalle, vigilancesParChambre, personnesDuSejour, pictosDeCase, pourLeService, servicesParDefaut, titreCourt,
  trierVigilances, valeursVigilance, vigilanceActive, vigilancesDeLaChambre, vigilancesDuSejour,
} from './vigilances.js';

const J = '2026-12-04';
const v = (x) => ({ id: x.id, niveau: 'information', nature: 'information', statut: 'active', services: [], libelle: x.id, createdAt: '2026-12-01T10:00:00Z', ...x });

test('une allergie nommée par une alerte critique ne se répète pas, le reste se lit', () => {
  const critique = (libelle, plus = {}) => v({ id: libelle, niveau: 'critique', nature: 'allergie_alimentaire', libelle, ...plus });
  assert.equal(allergiesSansAlerte('Gluten', [critique('Gluten, maladie cœliaque')]), '');
  assert.equal(allergiesSansAlerte('gluten ; Noix', [critique('Gluten')]), 'Noix');
  assert.equal(allergiesSansAlerte('Noix', [critique('Noix de coco')]), 'Noix');
  assert.equal(allergiesSansAlerte('Gluten', [critique('Gluten', { niveau: 'information' })]), 'Gluten');
  assert.equal(allergiesSansAlerte('Gluten', [critique('Gluten', { nature: 'allergie_entretien' })]), 'Gluten');
  // La fiche est celle de l'hôte : l'alerte d'un enfant ou d'un accompagnant ne la remplace jamais.
  const lue = (cible_type, personne) => mapVigilance({ id: '1', niveau: 'critique', nature: 'allergie_alimentaire', cible_type, personne, libelle: 'Arachides' });
  assert.equal(allergiesSansAlerte('Arachides', [lue('hote', 'Thomas Weber')], 'Thomas Weber'), '');
  assert.equal(allergiesSansAlerte('Arachides', [lue('sejour', null)], 'Thomas Weber'), '');
  assert.equal(allergiesSansAlerte('Arachides', [lue('occupant', 'Zoé Weber (10 ans)')], 'Thomas Weber'), 'Arachides');
  assert.equal(allergiesSansAlerte('Arachides', [lue('occupant', null)], 'Thomas Weber'), 'Arachides');
  assert.equal(allergiesSansAlerte('Arachides', [lue('sejour', 'Zoé Weber')], 'Thomas Weber'), 'Arachides');
  assert.equal(allergiesSansAlerte('Gluten', []), 'Gluten');
  assert.equal(allergiesSansAlerte(null, []), '');
});

test('active : statut et dates du jour', () => {
  assert.equal(vigilanceActive(v({ id: 'a' }), J), true);
  assert.equal(vigilanceActive(v({ id: 'a', statut: 'levee' }), J), false);
  assert.equal(vigilanceActive(v({ id: 'a', statut: 'expiree' }), J), false);
  assert.equal(vigilanceActive(v({ id: 'a', fin: '2026-12-03' }), J), false);
  assert.equal(vigilanceActive(v({ id: 'a', fin: J }), J), true);
  assert.equal(vigilanceActive(v({ id: 'a', debut: '2026-12-05' }), J), false);
});

test('tri : le plus grave d\'abord, puis le plus ancien', () => {
  const l = trierVigilances([
    v({ id: 'info' }),
    v({ id: 'crit2', niveau: 'critique', createdAt: '2026-12-02T10:00:00Z' }),
    v({ id: 'ctrl', niveau: 'controle_strict' }),
    v({ id: 'crit1', niveau: 'critique', createdAt: '2026-12-01T09:00:00Z' }),
  ]);
  assert.deepEqual(l.map((x) => x.id), ['crit1', 'crit2', 'ctrl', 'info']);
});

test('séjour : la sienne, celles de ses occupants et de leurs fiches, pas celles d\'un autre', () => {
  const sejour = { id: 's1', hoteId: 'h1', chambreId: 'c1' };
  const occupants = [{ id: 'o1', sejourId: 's1', hoteId: 'h2' }, { id: 'o9', sejourId: 's9', hoteId: 'h9' }];
  const liste = [
    v({ id: 'sej', sejourId: 's1' }),
    v({ id: 'occ', occupantId: 'o1', niveau: 'critique' }),
    v({ id: 'hote', hoteId: 'h1' }),
    v({ id: 'enfant', hoteId: 'h2' }),
    v({ id: 'autre', sejourId: 's9' }),
    v({ id: 'autreOcc', occupantId: 'o9' }),
    v({ id: 'levee', sejourId: 's1', statut: 'levee' }),
  ];
  assert.deepEqual(vigilancesDuSejour(liste, sejour, { occupants, jour: J }).map((x) => x.id), ['occ', 'sej', 'hote', 'enfant']);
});

test('chambre : séjours du jour et vigilance posée sur la chambre, sans doublon', () => {
  const s1 = { id: 's1', hoteId: 'h1', chambreId: 'c1' };
  const liste = [v({ id: 'sej', sejourId: 's1' }), v({ id: 'ch', chambreId: 'c1', niveau: 'controle_strict' }), v({ id: 'ailleurs', chambreId: 'c2' })];
  assert.deepEqual(vigilancesDeLaChambre(liste, 'c1', { sejoursDuJour: [s1, s1, null], jour: J }).map((x) => x.id), ['ch', 'sej']);
});

test('service : la réception et la direction voient tout, un service ce qui lui est destiné', () => {
  const liste = [v({ id: 'cuis', services: ['cuisine', 'restaurant'] }), v({ id: 'etg', services: ['etages'] })];
  assert.deepEqual(pourLeService(liste, 'reception').map((x) => x.id), ['cuis', 'etg']);
  assert.deepEqual(pourLeService(liste, 'direction').map((x) => x.id), ['cuis', 'etg']);
  assert.deepEqual(pourLeService(liste, 'etages').map((x) => x.id), ['etg']);
  assert.deepEqual(pourLeService(liste, 'technique').map((x) => x.id), []);
  assert.deepEqual(pourLaCuisineEtLaSalle([...liste, v({ id: 'salle', services: ['restaurant'] })]).map((x) => x.id), ['cuis', 'salle']);
});

test('case : deux niveaux au plus, le plus grave d\'abord, libellé pour le lecteur d\'écran', () => {
  const liste = [
    v({ id: 'i', libelle: 'Anniversaire' }),
    v({ id: 'c1', niveau: 'critique', libelle: 'Arachides', personne: 'Lena' }),
    v({ id: 'c2', niveau: 'critique', libelle: 'Lait' }),
    v({ id: 'k', niveau: 'controle_strict', libelle: 'Lit bébé' }),
  ];
  const p = pictosDeCase(liste);
  assert.deepEqual(p.map((x) => x.niveau), ['critique', 'controle_strict']);
  assert.equal(p[0].label, 'Vigilance critique : Arachides, Lena, Lait');
  assert.equal(titreCourt(v({ id: 'x', libelle: 'Soja' })), 'Soja');
});

test('lecture : attendue pour une allergie critique destinée à la cuisine ; première confirmation', () => {
  assert.equal(attendLectureCuisine(v({ id: 'a', niveau: 'critique', nature: 'allergie_alimentaire', services: ['cuisine'] })), true);
  assert.equal(attendLectureCuisine(v({ id: 'a', niveau: 'information', nature: 'intolerance', services: ['cuisine'] })), false);
  assert.equal(attendLectureCuisine(v({ id: 'a', niveau: 'critique', nature: 'allergie_entretien', services: ['etages'] })), false);
  const lectures = [
    { vigilanceId: 'a', pole: 'cuisine', luPar: 'u2', luAt: '2026-12-04T17:00:00Z' },
    { vigilanceId: 'a', pole: 'cuisine', luPar: 'u1', luAt: '2026-12-04T16:00:00Z' },
    { vigilanceId: 'a', pole: 'restaurant', luPar: 'u3', luAt: '2026-12-04T15:00:00Z' },
  ];
  assert.equal(lecturePar({ id: 'a' }, lectures, 'cuisine').luPar, 'u1');
  assert.equal(lecturePar({ id: 'b' }, lectures, 'cuisine'), null);
});

test('services par défaut selon la nature', () => {
  assert.deepEqual(servicesParDefaut('allergie_alimentaire'), ['cuisine', 'restaurant']);
  assert.deepEqual(servicesParDefaut('allergie_entretien'), ['etages']);
  assert.deepEqual(servicesParDefaut('information'), []);
});

test('formulaire : cible occupant, fiche hôte avec accord, séjour, chambre', () => {
  const sejour = { id: 's1', nbAdultes: 1, nbEnfants: 1 };
  const personnes = [
    { cle: 'hote:h1', nom: 'Anna Keller', hoteId: 'h1', occupantId: 'o1' },
    { cle: 'occupant:o2', nom: 'Lena Keller (8 ans)', hoteId: null, occupantId: 'o2' },
  ];
  const base = { niveau: 'critique', nature: 'allergie_alimentaire', libelle: 'Arachides', allergenes: ['arachides', 'arachides'], services: ['cuisine', 'inconnu'] };
  const occ = valeursVigilance({ ...base, personneCle: 'occupant:o2' }, { sejour, hote: { id: 'h1' }, personnes });
  assert.equal(occ.valeurs.cible_type, 'occupant');
  assert.equal(occ.valeurs.occupant_id, 'o2');
  assert.equal(occ.valeurs.sejour_id, 's1', 'le séjour est porté pour les services qui ne lisent pas les occupants');
  assert.equal(occ.valeurs.personne, 'Lena Keller (8 ans)');
  assert.deepEqual(occ.valeurs.allergenes, ['arachides']);
  assert.deepEqual(occ.valeurs.services, ['cuisine']);
  assert.equal('detail' in occ.valeurs, false, 'aucun détail médical écrit sur la vigilance');

  const fiche = valeursVigilance({ ...base, personneCle: 'hote:h1', ficheHote: true }, { sejour, hote: { id: 'h1' }, personnes });
  assert.equal(fiche.valeurs.cible_type, 'hote');
  assert.equal(fiche.valeurs.hote_id, 'h1');
  assert.equal(fiche.valeurs.consentement, true);
  assert.equal(fiche.valeurs.sejour_id, 's1');

  assert.match(valeursVigilance({ ...base, personneCle: 'occupant:o2', ficheHote: true }, { sejour, hote: { id: 'h1' }, personnes }).erreur, /pas de fiche/);
  assert.match(valeursVigilance({ ...base }, { sejour, hote: { id: 'h1' }, personnes }).erreur, /Précisez de qui il s’agit/);
  assert.equal(valeursVigilance({ ...base, personneTexte: 'Le fils' }, { sejour, personnes }).valeurs.cible_type, 'sejour');
  assert.equal(valeursVigilance({ ...base, libelle: '  ' }, { sejour, personnes }).erreur.startsWith('Donnez'), true);
  const regime = valeursVigilance({ niveau: 'information', nature: 'regime', libelle: 'Sans porc', allergenes: ['lait'], services: ['cuisine'] }, { sejour, personnes });
  assert.deepEqual(regime.valeurs.allergenes, ['lait'], 'un régime alimentaire garde ses allergènes s\'il en nomme');
  const chambre = valeursVigilance({ niveau: 'controle_strict', nature: 'controle', libelle: 'Lit bébé', services: ['etages'] }, { chambre: { id: 'c1' }, personnes: [] });
  assert.equal(chambre.valeurs.cible_type, 'chambre');
  assert.deepEqual(chambre.valeurs.allergenes, []);
});

test('personnes du séjour : hôte principal relié à son occupant, enfant avec son âge', () => {
  const sejour = { id: 's1', nomHote: 'Keller' };
  const occupants = [
    { id: 'o1', sejourId: 's1', hoteId: 'h1', prenom: 'Anna', nom: 'Keller' },
    { id: 'o2', sejourId: 's1', hoteId: null, prenom: 'Lena', nom: 'Keller', dateNaissance: '2018-01-01' },
    { id: 'o3', sejourId: 's2', prenom: 'Autre', nom: 'Séjour' },
  ];
  const ageAu = () => 8;
  const p = personnesDuSejour(sejour, { hote: { id: 'h1', prenom: 'Anna', nom: 'Keller' }, occupants, ageAu, jour: J });
  assert.deepEqual(p, [
    { cle: 'hote:h1', nom: 'Anna Keller', hoteId: 'h1', occupantId: 'o1' },
    { cle: 'occupant:o2', nom: 'Lena Keller (8 ans)', hoteId: null, occupantId: 'o2' },
  ]);
});

test('par chambre : nuit, arrivée et départ pas encore fait ; un départ parti ne compte plus', () => {
  const nuit = { id: 'sN', chambreId: 'c1', statut: 'en_maison' };
  const parti = { id: 'sP', chambreId: 'c2', statut: 'parti' };
  const dims = [
    { chambre: { id: 'c1' }, sejourNuit: nuit, arrivee: null, depart: null },
    { chambre: { id: 'c2' }, sejourNuit: null, arrivee: null, depart: parti },
    { chambre: { id: 'c3' }, sejourNuit: null, arrivee: null, depart: null },
  ];
  const liste = [v({ id: 'a', sejourId: 'sN', niveau: 'critique' }), v({ id: 'b', sejourId: 'sP' }), v({ id: 'c', chambreId: 'c3' })];
  const m = vigilancesParChambre(dims, liste, { jour: J });
  assert.deepEqual(m.get('c1').map((x) => x.id), ['a']);
  assert.equal(m.has('c2'), false);
  assert.deepEqual(m.get('c3').map((x) => x.id), ['c']);
  assert.equal(vigilancesParChambre(dims, [], { jour: J }).size, 0);
});
