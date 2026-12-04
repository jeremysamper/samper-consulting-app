// Contrôles stricts (refonte Hôtel, lot 5) : reflet à l'écran des règles de
// la base (H13). Ce qui bloque, qui remplit, qui décide, ce qui manque.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bloquantsDeLaChambre, cheminPhotoControle, controleBloquant, controleDeLIntervention, decisionsPossibles, etatChecklist,
  gestesControle, manquesAvant, mapControle, peutDecider, peutRemplir, pointsDepuisSop, pointsParSection, repondrePoint,
} from './controles.js';
import { couleurCase } from './interventions.js';

const pts = (...r) => r.map((res, i) => ({ id: `1-${i + 1}`, libelle: `Point ${i + 1}`, critique: i === 0, section: 'Salle de bain', resultat: res, note: null }));
const ctrl = (o = {}) => mapControle({
  id: 'k1', chambre_id: 'c1', statut: 'a_faire', bloque: ['chambre_prete'], points: pts(null, null), executants: [], ...o,
});

test('mapControle : tableaux et booléens jamais nuls', () => {
  const c = mapControle({ id: 'k', statut: null, points: null, bloque: null, executants: null, double_validation: null });
  assert.deepEqual([c.statut, c.points, c.bloque, c.executants, c.doubleValidation], ['a_faire', [], [], [], false]);
});

test('bloquant : comme hotel_controles_bloquants', () => {
  assert.equal(controleBloquant(ctrl()), true);
  assert.equal(controleBloquant(ctrl({ bloque: [] })), false);
  assert.equal(controleBloquant(ctrl({ derogation_at: '2026-12-04T10:00:00Z' })), false);
  assert.equal(controleBloquant(ctrl({ statut: 'conforme' })), false);
  assert.equal(controleBloquant(ctrl({ statut: 'annule' })), false);
  assert.equal(controleBloquant(ctrl({ statut: 'non_conforme' })), true, 'un contrôle manuel non conforme bloque encore');
  assert.equal(controleBloquant(ctrl({ statut: 'non_conforme', intervention_id: 'i1' })), false, 'la reprise en crée un autre');
  assert.equal(controleBloquant(ctrl({ statut: 'bloque' })), true);
  const liste = [ctrl(), ctrl({ id: 'k2', chambre_id: 'c2' }), ctrl({ id: 'k3', statut: 'conforme' })];
  assert.deepEqual(bloquantsDeLaChambre(liste, 'c1').map((c) => c.id), ['k1']);
});

test('contrôle d\'une intervention : le plus récent ouvert', () => {
  const liste = [
    ctrl({ id: 'a', intervention_id: 'i1', statut: 'non_conforme', created_at: '2026-12-04T08:00:00Z' }),
    ctrl({ id: 'b', intervention_id: 'i1', statut: 'a_faire', created_at: '2026-12-04T09:00:00Z' }),
    ctrl({ id: 'c', intervention_id: 'i2', statut: 'a_faire' }),
  ];
  assert.equal(controleDeLIntervention(liste, 'i1').id, 'b');
  assert.equal(controleDeLIntervention(liste, 'i9'), null);
  assert.equal(controleDeLIntervention(liste, null), null);
});

test('checklist : comptes, réponse d\'un point, sections dans l\'ordre', () => {
  const p = pts('conforme', 'non_conforme', null);
  assert.deepEqual(etatChecklist(p), { total: 3, repondus: 2, sansReponse: 1, nonConformes: 1, critiquesNonConformes: 0 });
  assert.equal(etatChecklist(repondrePoint(p, '1-1', 'non_conforme')).critiquesNonConformes, 1);
  assert.deepEqual(repondrePoint(p, '1-3', 'sans_objet').map((x) => x.resultat), ['conforme', 'non_conforme', 'sans_objet']);
  assert.equal(repondrePoint(p, '1-3', 'sans_objet')[0], p[0], 'les autres points restent les mêmes objets');
  const s = pointsParSection([{ id: 'a', section: 'A' }, { id: 'b', section: 'A' }, { id: 'c', section: null }, { id: 'd', section: 'A' }]);
  assert.deepEqual(s.map((x) => [x.titre, x.points.length]), [['A', 2], ['', 1], ['A', 1]]);
});

test('remplir : qui gère ou la personne chargée, tant que c\'est ouvert', () => {
  assert.equal(peutRemplir(ctrl(), { gere: true }), true);
  assert.equal(peutRemplir(ctrl({ assignee: 'u1' }), { userId: 'u1' }), true);
  assert.equal(peutRemplir(ctrl({ assignee: 'u1' }), { userId: 'u2' }), false);
  assert.equal(peutRemplir(ctrl(), { userId: null }), false);
  assert.equal(peutRemplir(ctrl({ statut: 'a_valider' }), { gere: true }), false);
});

test('décider : direction, valideur, rôle désigné, sinon le droit Inspecter', () => {
  assert.equal(peutDecider(ctrl(), { role: 'patron' }), true);
  assert.equal(peutDecider(ctrl(), { role: 'gouvernante', inspecte: true }), true);
  assert.equal(peutDecider(ctrl(), { role: 'receptionniste' }), false);
  assert.equal(peutDecider(ctrl({ valideur: 'u1' }), { userId: 'u2', role: 'gouvernante', inspecte: true }), false);
  assert.equal(peutDecider(ctrl({ valideur: 'u1' }), { userId: 'u1', role: 'receptionniste' }), true);
  assert.equal(peutDecider(ctrl({ valideur_role: 'technicien' }), { role: 'technicien' }), true);
});

test('double validation : envoyer, puis une autre personne décide', () => {
  const d = ctrl({ double_validation: true, assignee: 'fdc' });
  assert.deepEqual(decisionsPossibles(d, { userId: 'fdc', role: 'femme_de_chambre' }), ['soumettre']);
  assert.deepEqual(decisionsPossibles(d, { userId: 'g', role: 'gouvernante', inspecte: true, gere: true }), ['soumettre']);
  const envoye = ctrl({ double_validation: true, statut: 'a_valider', executants: ['g'] });
  assert.deepEqual(decisionsPossibles(envoye, { userId: 'g', role: 'gouvernante', inspecte: true }), []);
  assert.deepEqual(decisionsPossibles(envoye, { userId: 'g2', role: 'gouvernante', inspecte: true }), ['conforme', 'non_conforme']);
  assert.deepEqual(decisionsPossibles(ctrl(), { role: 'gouvernante', inspecte: true }), ['conforme', 'non_conforme']);
  assert.deepEqual(decisionsPossibles(ctrl({ statut: 'conforme' }), { role: 'patron' }), []);
});

test('ce qui manque avant une décision', () => {
  assert.deepEqual(manquesAvant(ctrl(), 'conforme'), ['Répondez à chaque point de la checklist.']);
  const critique = ctrl({ points: pts('non_conforme', 'conforme') });
  assert.equal(manquesAvant(critique, 'conforme').length, 2, 'point critique et note');
  assert.deepEqual(manquesAvant(critique, 'conforme', 'Cheveux au lavabo'), ['Un point critique est non conforme : le contrôle ne peut pas être validé.']);
  assert.deepEqual(manquesAvant(ctrl({ points: pts('conforme', 'conforme'), photo_requise: true }), 'soumettre'), ['Ce contrôle demande une photo.']);
  assert.deepEqual(manquesAvant(ctrl(), 'non_conforme'), ['Dites ce qui n\'est pas conforme dans la note.']);
  assert.deepEqual(manquesAvant(ctrl(), 'non_conforme', 'Poussière'), []);
});

test('gestes : annuler un contrôle qui bloque et déroger reviennent à la direction', () => {
  assert.deepEqual(gestesControle(ctrl(), { role: 'gouvernante', gere: true }), ['bloquer']);
  assert.deepEqual(gestesControle(ctrl(), { role: 'patron', gere: true }), ['bloquer', 'annuler', 'deroger']);
  assert.deepEqual(gestesControle(ctrl({ bloque: [] }), { role: 'gouvernante', gere: true }), ['bloquer', 'annuler']);
  assert.deepEqual(gestesControle(ctrl({ statut: 'non_conforme', bloque: [] }), { gere: true }), ['rouvrir', 'annuler']);
  assert.deepEqual(gestesControle(ctrl({ statut: 'non_conforme', intervention_id: 'i1', bloque: [] }), { gere: true }), ['annuler']);
  assert.deepEqual(gestesControle(ctrl({ statut: 'bloque', assignee: 'u' }), { userId: 'u' }), ['debloquer']);
  assert.deepEqual(gestesControle(ctrl({ derogation_at: '2026-12-04T10:00:00Z' }), { role: 'patron', gere: true }), ['bloquer', 'annuler']);
});

test('photo : chemin attendu par la base', () => {
  assert.equal(cheminPhotoControle('etab-1', 'k1', 'aaaaaaaa-0000-4000-a000-000000000001'), 'etab-1/k1/aaaaaaaa-0000-4000-a000-000000000001.jpg');
  assert.match(cheminPhotoControle('e', 'k', 'u', 'image/png'), /\.png$/);
});

test('points depuis une SOP : comme le déclencheur, étapes vides écartées', () => {
  const p = pointsDepuisSop({ sections: [
    { titre: 'Salle de bain', etapes: [{ label: 'Lavabo' }, { label: '  ' }, { label: 'Cheveux', critique: true }] },
    { titre: '', etapes: [{ label: 'Lit fait' }] },
  ] });
  assert.deepEqual(p.map((x) => [x.id, x.libelle, x.critique, x.section]), [
    ['1-1', 'Lavabo', false, 'Salle de bain'], ['1-3', 'Cheveux', true, 'Salle de bain'], ['2-1', 'Lit fait', false, null],
  ]);
  assert.deepEqual(pointsDepuisSop(null), []);
});

test('case : une chambre prête mais bloquée se lit « Contrôle à faire »', () => {
  const chambre = { id: 'c1', statutMenage: 'propre', horsService: false };
  const r = couleurCase({ chambre, bloquants: [ctrl({ titre: 'Climatisation' })] });
  assert.equal(r.ton, 'a_controler');
  assert.equal(r.libelle, 'Contrôle à faire');
  assert.equal(r.sousTitre, 'Climatisation');
  assert.equal(couleurCase({ chambre }).ton, 'propre');
  const conforme = { id: 'i1', chambreId: 'c1', jour: 'J', type: 'depart', statut: 'conforme', reprises: 0 };
  assert.equal(couleurCase({ chambre, interventions: [conforme], bloquants: [ctrl()] }).ton, 'a_controler');
  assert.equal(couleurCase({ chambre: { ...chambre, statutMenage: 'a_faire' }, bloquants: [ctrl()] }).ton, 'complet', 'le ménage à faire garde son rang');
});
