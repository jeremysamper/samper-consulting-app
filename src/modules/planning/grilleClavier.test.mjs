// node --test : déplacement au clavier dans la grille du planning (grilleClavier.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arretDeTabulation, cibleVoisine } from './grilleClavier.js';

// Grille de l'essai, dans l'ordre du document :
// ligne 1 : téléphone (colonne 0), lundi vide (1), mardi deux horaires (2), mercredi vide (3)
// ligne 2 : sans téléphone, lundi un horaire et « second horaire » (1), mardi vide (2), mercredi vide (3)
// ligne 3 : titre de section, sans commande
// ligne 4 : mardi seul (2) : en sélection, une case vide n'a pas de commande
const places = [
  { l: 1, c: 0, s: 0 }, // 0 téléphone
  { l: 1, c: 1, s: 0 }, // 1 lundi, ajouter
  { l: 1, c: 2, s: 0 }, // 2 mardi, midi
  { l: 1, c: 2, s: 1 }, // 3 mardi, soir
  { l: 1, c: 3, s: 0 }, // 4 mercredi, ajouter
  { l: 2, c: 1, s: 0 }, // 5 lundi, midi
  { l: 2, c: 1, s: 1 }, // 6 lundi, second horaire
  { l: 2, c: 2, s: 0 }, // 7 mardi, ajouter
  { l: 2, c: 3, s: 0 }, // 8 mercredi, ajouter
  { l: 4, c: 2, s: 0 }, // 9 mardi, case à cocher
];

test('droite et gauche : la case voisine de la même ligne', () => {
  assert.equal(cibleVoisine(places, 1, 'ArrowRight'), 2);
  assert.equal(cibleVoisine(places, 2, 'ArrowLeft'), 1);
  assert.equal(cibleVoisine(places, 1, 'ArrowLeft'), 0);
});

test('droite depuis le second rang : même rang, sinon le dernier de la case', () => {
  assert.equal(cibleVoisine(places, 3, 'ArrowRight'), 4);
  assert.equal(cibleVoisine(places, 6, 'ArrowRight'), 7);
  assert.equal(cibleVoisine(places, 3, 'ArrowLeft'), 1);
});

test('bord de ligne : on reste sur place', () => {
  assert.equal(cibleVoisine(places, 4, 'ArrowRight'), -1);
  assert.equal(cibleVoisine(places, 0, 'ArrowLeft'), -1);
  assert.equal(cibleVoisine(places, 5, 'ArrowLeft'), -1);
});

test('bas et haut : la case avant la ligne voisine', () => {
  assert.equal(cibleVoisine(places, 2, 'ArrowDown'), 3);
  assert.equal(cibleVoisine(places, 3, 'ArrowDown'), 7);
  assert.equal(cibleVoisine(places, 3, 'ArrowUp'), 2);
  assert.equal(cibleVoisine(places, 7, 'ArrowUp'), 3);
  assert.equal(cibleVoisine(places, 1, 'ArrowDown'), 5);
  assert.equal(cibleVoisine(places, 5, 'ArrowUp'), 1);
});

test('bas : une ligne sans commande dans la colonne est sautée', () => {
  assert.equal(cibleVoisine(places, 7, 'ArrowDown'), 9);
  assert.equal(cibleVoisine(places, 9, 'ArrowUp'), 7);
  assert.equal(cibleVoisine(places, 8, 'ArrowDown'), -1);
  assert.equal(cibleVoisine(places, 0, 'ArrowDown'), -1);
});

test('Début et Fin : la ligne ; avec Ctrl, la grille', () => {
  assert.equal(cibleVoisine(places, 3, 'Home'), 0);
  assert.equal(cibleVoisine(places, 1, 'End'), 4);
  assert.equal(cibleVoisine(places, 7, 'Home'), 5);
  assert.equal(cibleVoisine(places, 7, 'Home', true), 0);
  assert.equal(cibleVoisine(places, 2, 'End', true), 9);
});

test('touche sans effet ou départ inconnu : -1', () => {
  assert.equal(cibleVoisine(places, 2, 'PageDown'), -1);
  assert.equal(cibleVoisine(places, 42, 'ArrowRight'), -1);
  assert.equal(cibleVoisine([], 0, 'Home'), -1);
});

// Arrêt de tabulation : des objets tiennent lieu de commandes.
const entete = { nom: 'téléphone' };
const plus = { nom: '+ du lundi', enCase: true };
const service = { nom: 'service à pourvoir', enCase: true };
const enCase = (x) => !!x.enCase;

test('arrêt : sans toucher, la première commande d\'une case, même arrivée après', () => {
  assert.equal(arretDeTabulation([entete, plus], { enCase }), plus);
  assert.equal(arretDeTabulation([entete, service, plus], { enCase }), service);
});

test('arrêt : le dernier élément touché, puis le focus, s\'ils sont encore là', () => {
  assert.equal(arretDeTabulation([entete, service, plus], { touche: plus, enCase }), plus);
  assert.equal(arretDeTabulation([entete, service, plus], { focus: entete, enCase }), entete);
  assert.equal(arretDeTabulation([entete, service, plus], { touche: plus, focus: entete, enCase }), plus);
  assert.equal(arretDeTabulation([entete, service], { touche: plus, enCase }), service);
});

test('arrêt : sans commande de case, la première ; sans commande, null', () => {
  assert.equal(arretDeTabulation([entete], { enCase }), entete);
  assert.equal(arretDeTabulation([], { enCase }), null);
});
