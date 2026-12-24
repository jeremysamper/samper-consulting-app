// node --test : lignes de commande écrites comme sur le papier (lireLigne.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNITES, UNITES_COURANTES, accorder, cleSouple, couper, ecrireQuantite, lireLignes,
  lireNombre, proposer, uniteConnue, uniteDuRayon, uniteRetenue,
} from './lireLigne.js';

const court = (texte) => lireLignes(texte).map(l => [l.nom, l.quantite, l.unite]);

test('la quantité devant le nom', () => {
  assert.deepEqual(court('5 kg oignons'), [['oignons', 5, 'kg']]);
  assert.deepEqual(court('5kg d\'oignons rouges'), [['oignons rouges', 5, 'kg']]);
  assert.deepEqual(court('deux bottes de persil'), [['persil', 2, 'botte']]);
  assert.deepEqual(court('1,5 kg de la truite'), [['truite', 1.5, 'kg']]);
  assert.deepEqual(court('3 x laitue'), [['laitue', 3, '']]);
  assert.deepEqual(court('2 cagettes de tomates'), [['tomates', 2, 'cageot']]);
});

test('la quantité derrière le nom', () => {
  assert.deepEqual(court('oignons 5 kg'), [['oignons', 5, 'kg']]);
  assert.deepEqual(court('beurre 2'), [['beurre', 2, '']]);
  assert.deepEqual(court('persil deux bottes'), [['persil', 2, 'botte']]);
});

test('sans quantité, le nom seul', () => {
  assert.deepEqual(court('papier sulfurisé'), [['papier sulfurisé', null, '']]);
  assert.deepEqual(court('pain un peu sec'), [['pain un peu sec', null, '']]);
});

test('un nombre qui appartient au nom y reste', () => {
  assert.deepEqual(court('2 L crème 35 %'), [['crème 35 %', 2, 'L']]);
  assert.deepEqual(court('chocolat 64% 3 kg'), [['chocolat 64%', 3, 'kg']]);
  assert.deepEqual(court('10 kg farine 550'), [['farine 550', 10, 'kg']]);
  assert.deepEqual(court('farine 550 10 kg'), [['farine 550', 10, 'kg']]);
  assert.deepEqual(court('Fendant 2024 6 bouteilles'), [['Fendant 2024', 6, 'bouteille']]);
});

test('plusieurs produits d\'un coup', () => {
  assert.deepEqual(court('5 kg oignons, 2 bottes persil et 1 carton de beurre'), [
    ['oignons', 5, 'kg'], ['persil', 2, 'botte'], ['beurre', 1, 'carton'],
  ]);
  assert.deepEqual(court('3 kg carottes\nlait 2 cartons\n'), [['carottes', 3, 'kg'], ['lait', 2, 'carton']]);
  assert.deepEqual(couper('œufs (bio, suisses), sel et poivre'), ['œufs (bio, suisses)', 'sel et poivre']);
  assert.deepEqual(couper('1,5 kg veau'), ['1,5 kg veau']);
});

test('une quantité sans nom ne crée rien', () => {
  assert.deepEqual(court('5 kg'), []);
  assert.deepEqual(court('  '), []);
});

test('écrire une quantité : virgule, accord, mesures sans pluriel', () => {
  assert.equal(ecrireQuantite(5, 'kg'), '5 kg');
  assert.equal(ecrireQuantite(1.5, 'botte'), '1,5 botte');
  assert.equal(ecrireQuantite(2, 'botte'), '2 bottes');
  assert.equal(ecrireQuantite(3, 'seau'), '3 seaux');
  assert.equal(ecrireQuantite(4, ''), '4');
  assert.equal(ecrireQuantite(null, 'kg'), '');
  assert.equal(accorder('L', 12), 'L');
});

test('écrire puis relire une ligne rend la même ligne', () => {
  UNITES.forEach(u => [1, 2, 2.5].forEach(q => {
    assert.deepEqual(court(ecrireQuantite(q, u) + ' Oignons'), [['Oignons', q, u]], u + ' ' + q);
  }));
});

test('un nombre écrit au clavier', () => {
  assert.equal(lireNombre('2,5'), 2.5);
  assert.equal(lireNombre(' 3 '), 3);
  assert.equal(lireNombre('2,'), 2);
  assert.equal(lireNombre('deux'), null);
  assert.equal(lireNombre('-2'), null);
  assert.equal(lireNombre(''), null);
});

test('unité retenue : celle d\'un choix, jamais celle d\'une recette', () => {
  assert.equal(uniteRetenue({ unite: 'carton' }), 'carton');
  ['g', 'ml', 'pcs', '', undefined].forEach(unite => assert.equal(uniteRetenue({ unite }), '', String(unite)));
  assert.equal(uniteRetenue(null), '');
  assert.equal(uniteConnue('Kilos'), 'kg');
  assert.equal(uniteConnue('boîtes'), 'boîte');
  assert.equal(uniteConnue('oignons'), '');
  assert.equal(uniteDuRayon('Herbes & fleurs'), 'botte');
  assert.equal(uniteDuRayon('Rayon inconnu'), 'pièce');
  assert.ok(UNITES_COURANTES.every(u => UNITES.includes(u)));
});

test('même produit, deux écritures', () => {
  assert.equal(cleSouple('Oignons jaunes'), cleSouple('oignon jaune'));
  assert.equal(cleSouple('Œufs (plein air)'), cleSouple('oeuf plein air'));
  assert.notEqual(cleSouple('Oignon jaune'), cleSouple('Oignon rouge'));
});

test('proposer : début du nom d\'abord, accents et pluriels tolérés', () => {
  const connus = new Map(['Soupe à l\'oignon', 'Oignons rouges', 'Oignons jaunes', 'Crème entière 35 %']
    .map(nom => [cleSouple(nom), { nom }]));
  assert.deepEqual(proposer('oigno', connus).map(p => p.nom), ['Oignons jaunes', 'Oignons rouges', 'Soupe à l\'oignon']);
  assert.deepEqual(proposer('creme', connus).map(p => p.nom), ['Crème entière 35 %']);
  assert.deepEqual(proposer('', connus), []);
  assert.equal(proposer('o', connus, 2).length, 2);
});
