// node --test : récapitulatif cuisine de l'hôtel (recapCuisine.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allergiesDuTexte, libellePersonnes, recapCuisine, regimesDuTexte } from './recapCuisine.js';

const J = '2026-12-04';
const chambres = [{ id: 'c101', numero: '101' }, { id: 'c204', numero: '204' }, { id: 'c112', numero: '112' }, { id: 'c305', numero: '305' }];
const sejour = (o = {}) => ({ id: 's1', chambreId: 'c204', hoteId: 'h1', nomHote: 'Keller', nbAdultes: 2, nbEnfants: 0, arrivee: '2026-12-02', depart: '2026-12-06', statut: 'en_maison', pension: 'demi', demandesSpeciales: '', ...o });
const hote = (o = {}) => ({ id: 'h1', prenom: 'Anna', nom: 'Keller', allergies: '', preferences: '', occasions: '', vip: false, ...o });

test('allergies : trois états, absence n\'est pas aucune', () => {
  assert.equal(allergiesDuTexte('').etat, 'non_renseigne');
  assert.equal(allergiesDuTexte('   ').etat, 'non_renseigne');
  assert.equal(allergiesDuTexte('aucune').etat, 'aucune');
  assert.equal(allergiesDuTexte('Aucun').etat, 'aucune');
  const a = allergiesDuTexte('arachides, gluten');
  assert.equal(a.etat, 'declarees');
  assert.deepEqual([...a.ids].sort(), ['arachides', 'gluten']);
});

test('allergies : un texte non reconnu reste visible, jamais écarté', () => {
  const a = allergiesDuTexte('kiwi');
  assert.equal(a.etat, 'declarees');
  assert.deepEqual(a.ids, []);
  assert.deepEqual(a.autres, ['kiwi']);
  const b = allergiesDuTexte('fils : arachides\nkiwi');
  assert.ok(b.ids.includes('arachides'));
  assert.ok(b.autres.includes('kiwi'));
});

test('régimes reconnus dans les préférences et les demandes', () => {
  assert.deepEqual(regimesDuTexte('Végétarien, aime le vin rouge'), ['vegetarien']);
  assert.deepEqual(regimesDuTexte('vegan'), ['vegetalien']);
  assert.deepEqual(regimesDuTexte(null, 'Sans porc svp'), ['sans_porc']);
  assert.deepEqual(regimesDuTexte('chambre calme'), []);
  assert.deepEqual(regimesDuTexte('porcelaine'), []);
});

test('dîner : demi-pension comptée, petit-déjeuner seul exclu, annulé exclu', () => {
  const r = recapCuisine({
    sejours: [
      sejour(),
      sejour({ id: 's2', chambreId: 'c101', hoteId: null, nomHote: 'Rossi', pension: 'petit_dejeuner' }),
      sejour({ id: 's3', chambreId: 'c112', hoteId: null, nomHote: 'Meier', statut: 'annule' }),
    ],
    chambres, hotes: [hote()], jour: J, repas: 'diner',
  });
  assert.equal(r.lignes.length, 1);
  assert.equal(r.couverts, 2);
  assert.equal(r.enPension, 2);
  assert.equal(r.chambres, 1);
});

test('jour de départ : petit-déjeuner compté, dîner non ; arrivée : dîner compté', () => {
  const partant = sejour({ depart: J });
  assert.equal(recapCuisine({ sejours: [partant], chambres, hotes: [hote()], jour: J, repas: 'petit_dejeuner' }).couverts, 2);
  assert.equal(recapCuisine({ sejours: [partant], chambres, hotes: [hote()], jour: J, repas: 'diner' }).couverts, 0);
  const arrivant = sejour({ arrivee: J, statut: 'prevu', nbEnfants: 1 });
  const r = recapCuisine({ sejours: [arrivant], chambres, hotes: [hote()], jour: J, repas: 'diner' });
  assert.equal(r.couverts, 3);
  assert.equal(r.arrivees, 3);
  assert.equal(r.enfants, 1);
});

test('allergènes : total par allergène avec les chambres, non renseignés à part', () => {
  const r = recapCuisine({
    sejours: [
      sejour(),
      sejour({ id: 's2', chambreId: 'c112', hoteId: 'h2', nomHote: 'Weber' }),
      sejour({ id: 's3', chambreId: 'c305', hoteId: 'h3', nomHote: 'Blanc' }),
      sejour({ id: 's4', chambreId: 'c101', hoteId: null, nomHote: 'Sans fiche' }),
    ],
    chambres,
    hotes: [hote({ allergies: 'arachides' }), hote({ id: 'h2', nom: 'Weber', allergies: 'gluten, arachides' }), hote({ id: 'h3', nom: 'Blanc', allergies: 'aucune' })],
    jour: J, repas: 'diner',
  });
  const arachides = r.allergenes.find((a) => a.id === 'arachides');
  assert.equal(arachides.personnes, 2);
  assert.deepEqual(arachides.lignes.map((l) => l.numero).sort(), ['112', '204']);
  assert.ok(r.allergenes.find((a) => a.id === 'gluten'));
  // La 305 dit « aucune » : pas dans les manquants ; la 101 n'a pas de fiche : manquante.
  assert.deepEqual(r.nonRenseignes.map((l) => l.numero), ['101']);
  assert.equal(r.lignes.find((l) => l.numero === '305').etatAllergies, 'aucune');
});

test('occupant relié à sa propre fiche : son allergie compte à son nom', () => {
  const r = recapCuisine({
    sejours: [sejour({ nbEnfants: 1 })],
    chambres,
    hotes: [hote({ allergies: 'aucune' }), hote({ id: 'h9', prenom: 'Léo', nom: 'Keller', allergies: 'arachides' })],
    occupants: [{ sejourId: 's1', hoteId: 'h9', prenom: 'Léo', nom: 'Keller', dateNaissance: '2018-03-01' }],
    jour: J, repas: 'diner',
  });
  const l = r.lignes[0];
  assert.equal(l.etatAllergies, 'declarees');
  assert.deepEqual(l.personnes.map((p) => p.nom), ['Léo Keller']);
  assert.deepEqual(l.agesEnfants, [8]);
  assert.equal(libellePersonnes(l), '2 adultes, 1 enfant (8 ans)');
});

test('table reliée : séjour sans pension compté, ordre par heure de table', () => {
  const r = recapCuisine({
    sejours: [
      sejour({ id: 's1', chambreId: 'c204', pension: 'aucune' }),
      sejour({ id: 's2', chambreId: 'c112', hoteId: null, nomHote: 'Weber' }),
    ],
    chambres, hotes: [hote()],
    liens: [{ sejourId: 's1', type: 'reservation', cibleId: 'r1' }, { sejourId: 's2', type: 'reservation', cibleId: 'r2' }],
    reservations: [
      { id: 'r1', dateService: J, service: 'soir', heure: '19:00', nbCouverts: 2, statut: 'confirmee' },
      { id: 'r2', dateService: J, service: 'soir', heure: '20:30', nbCouverts: 2, statut: 'annulee' },
    ],
    jour: J, repas: 'diner',
  });
  assert.deepEqual(r.lignes.map((l) => l.numero), ['204', '112']);
  assert.equal(r.tablesLiees, 1);
  assert.equal(r.lignes[0].heure, '19:00');
  assert.equal(r.lignes[0].enPension, false);
  assert.equal(r.enPension, 2);
  assert.equal(r.couverts, 4);
});

test('donnée minimale : aucune coordonnée ni note interne dans une ligne', () => {
  const r = recapCuisine({
    sejours: [sejour({ notes: 'impayé', prixNuit: 240 })],
    chambres, hotes: [hote({ telephone: '079', email: 'a@b.ch', notes: 'interne' })], jour: J, repas: 'diner',
  });
  const cles = Object.keys(r.lignes[0]);
  for (const interdit of ['telephone', 'email', 'notes', 'prixNuit', 'adresse']) assert.ok(!cles.includes(interdit), interdit);
});
