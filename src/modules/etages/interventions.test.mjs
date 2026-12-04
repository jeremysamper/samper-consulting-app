// Interventions de ménage (refonte Hôtel, lot 3) : couleur d'une case dans
// l'ordre de la section 16.2, gestes permis par droit, compteurs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compteursCases, couleurCase, filtrerCases, gestesPossibles, interventionsDeLaChambre, minutesTravaillees,
} from './interventions.js';

const J = '2026-12-04';
const ch = (o = {}) => ({ id: 'c1', numero: '101', statutMenage: 'propre', horsService: false, ...o });
const iv = (o = {}) => ({ id: 'i1', chambreId: 'c1', jour: J, type: 'depart', statut: 'a_faire', reprises: 0, ...o });

test('interventions du jour d\'une chambre : annulées et autres jours exclus', () => {
  const rows = [iv(), iv({ id: 'i2', statut: 'annulee' }), iv({ id: 'i3', jour: '2026-12-03' }), iv({ id: 'i4', chambreId: 'c2' })];
  assert.deepEqual(interventionsDeLaChambre(rows, 'c1', J).map((i) => i.id), ['i1']);
});

test('rang 1 : hors service l\'emporte, le ménage en attente en sous-titre', () => {
  const r = couleurCase({ chambre: ch({ horsService: true }), interventions: [iv({ statut: 'en_cours' })], npd: true });
  assert.equal(r.ton, 'hors_service');
  assert.equal(r.sousTitre, 'Départ');
  assert.equal(couleurCase({ chambre: ch({ statutMenage: 'hors_service' }) }).ton, 'hors_service');
});

test('rang 2 : ne pas déranger seulement avec une intervention ouverte', () => {
  assert.equal(couleurCase({ chambre: ch(), interventions: [iv({ type: 'recouche' })], npd: true }).ton, 'npd');
  assert.equal(couleurCase({ chambre: ch(), interventions: [iv({ statut: 'conforme' })], npd: true }).ton, 'propre');
});

test('rangs 3 à 7 dans l\'ordre : en cours, à contrôler, à reprendre, complet, recouche', () => {
  const tous = [
    iv({ id: 'a', type: 'recouche' }),
    iv({ id: 'b', type: 'a_blanc' }),
    iv({ id: 'c', reprises: 1 }),
    iv({ id: 'd', statut: 'a_controler' }),
    iv({ id: 'e', statut: 'pause' }),
  ];
  const tons = [];
  for (let n = tous.length; n > 0; n -= 1) tons.push(couleurCase({ chambre: ch(), interventions: tous.slice(0, n) }).ton);
  assert.deepEqual(tons, ['en_cours', 'a_controler', 'a_reprendre', 'complet', 'recouche']);
  assert.equal(couleurCase({ chambre: ch(), interventions: [iv({ statut: 'pause' })] }).libelle, 'En pause');
  assert.equal(couleurCase({ chambre: ch(), interventions: tous }).ouverte.id, 'e');
});

test('rang 8 : prête, recouche faite ou inspectée ; couverture et linge en puces', () => {
  assert.equal(couleurCase({ chambre: ch(), interventions: [iv({ type: 'recouche', statut: 'conforme' })] }).libelle, 'Recouche faite');
  assert.equal(couleurCase({ chambre: ch({ statutMenage: 'inspectee' }), interventions: [iv({ statut: 'conforme' })] }).libelle, 'Inspectée');
  const r = couleurCase({ chambre: ch(), interventions: [iv({ statut: 'conforme' }), iv({ id: 'x', type: 'couverture', statut: 'en_cours' })] });
  assert.equal(r.ton, 'propre');
  assert.deepEqual(r.puces, ['couverture']);
});

test('repli sans intervention : le statut de ménage et la nature du jour', () => {
  assert.equal(couleurCase({ chambre: ch({ statutMenage: 'a_faire' }), nature: 'recouche' }).ton, 'recouche');
  assert.equal(couleurCase({ chambre: ch({ statutMenage: 'a_faire' }) }).ton, 'complet');
  assert.equal(couleurCase({ chambre: ch({ statutMenage: 'en_cours' }) }).ton, 'en_cours');
  assert.equal(couleurCase({ chambre: ch({ statutMenage: 'inspectee' }) }).libelle, 'Inspectée');
  assert.equal(couleurCase({ chambre: ch() }).libelle, 'Propre');
});

test('gestes : par statut et par droit, comme la base', () => {
  assert.deepEqual(gestesPossibles(iv(), { peutFaire: true }), ['commencer']);
  assert.deepEqual(gestesPossibles(iv({ statut: 'en_cours' }), { peutFaire: true, peutAnnuler: true }), ['terminer', 'pause', 'annuler']);
  assert.deepEqual(gestesPossibles(iv({ statut: 'pause' }), { peutFaire: true }), ['reprendre', 'terminer']);
  assert.deepEqual(gestesPossibles(iv({ statut: 'a_controler' }), { peutFaire: true }), []);
  assert.deepEqual(gestesPossibles(iv({ statut: 'a_controler' }), { peutInspecter: true }), ['valider', 'refuser']);
  assert.deepEqual(gestesPossibles(iv({ statut: 'conforme' }), { peutFaire: true, peutInspecter: true, peutAnnuler: true }), []);
  assert.deepEqual(gestesPossibles(iv(), {}), []);
});

test('compteurs et filtre : un par rang présent, dans l\'ordre des rangs', () => {
  const cases = [
    { id: 1, couleur: couleurCase({ chambre: ch(), interventions: [iv({ type: 'recouche' })] }) },
    { id: 2, couleur: couleurCase({ chambre: ch(), interventions: [iv()] }) },
    { id: 3, couleur: couleurCase({ chambre: ch(), interventions: [iv({ type: 'recouche' })] }) },
  ];
  assert.deepEqual(compteursCases(cases).map((c) => `${c.id}:${c.n}`), ['complet:1', 'recouche:2']);
  assert.deepEqual(filtrerCases(cases, 'recouche').map((c) => c.id), [1, 3]);
  assert.equal(filtrerCases(cases, 'toutes').length, 3);
});

test('minutes travaillées : pauses retirées, pause en cours arrêtée', () => {
  const debut = '2026-12-04T09:00:00Z';
  assert.equal(minutesTravaillees(iv({ debutAt: debut, finAt: '2026-12-04T09:40:00Z', pauseCumuleeS: 600 })), 30);
  assert.equal(minutesTravaillees(iv({ debutAt: debut, pauseDepuis: '2026-12-04T09:20:00Z' }), Date.parse('2026-12-04T10:00:00Z')), 20);
  assert.equal(minutesTravaillees(iv()), null);
});
