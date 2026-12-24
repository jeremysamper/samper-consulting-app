// Gestes d'une ligne de fiche : nom, produit, unité. À lancer avec : node --test
// Le prix lu est celui de la ligne (prixUnit) ; un prix faux fait un coût plausible.
import test from 'node:test';
import assert from 'node:assert/strict';
import { changerUniteLigne, delierLigne, finirNom, lierParNom, poserProduit, renommerLigne, signalerDoute } from './lignesLogic.js';
import { buildProduitIndex, describePrixIngredient } from '../../../services/prixResolution.js';

const beurre = { id: 'b', nom: 'Beurre', uniteRef: 'kg', prixUnitaire: 14, allergenes: ['lactose'] };
const concombre = { id: 'c', nom: 'Concombre', uniteRef: 'pcs', prixUnitaire: 0.9 };
const creme = { id: 'l', nom: 'Crème entière', uniteRef: 'L', prixUnitaire: 6, allergenes: ['lactose'] };
const oeuf = { id: 'o', nom: 'Oeuf', uniteRef: 'pce', prixUnitaire: 0.35 };
const cacahuete = { id: 'k', nom: 'Beurre de cacahuète', uniteRef: 'kg', prixUnitaire: 9, allergenes: ['arachides'] };
const catalogue = [beurre, concombre, creme, oeuf, cacahuete];
const neuve = (nom) => ({ id: 'n', nom, quantite: 0, unite: 'g', prixUnit: 0 });
const ligne = (nom, quantite, unite, prixUnit, produitId = null) => ({ id: 'n', nom, quantite, unite, prixUnit, produitId });
const cout = (l) => Math.round(l.quantite * describePrixIngredient(l, buildProduitIndex(catalogue)).prix * 100) / 100;

test('une ligne neuve prend l’unité d’un produit qui se compte ou se verse', () => {
  for (const [nom, unite, quantite, attendu] of [['Concombre', 'pcs', 2, 1.8], ['Crème entière', 'L', 0.2, 1.2], ['oeufs', 'pce', 4, 1.4], ['beurre', 'g', 200, 2.8]]) {
    const { ligne: l } = lierParNom(neuve(nom), new Map(), catalogue);
    assert.equal(l.unite, unite, nom);
    assert.equal(cout({ ...l, quantite }), attendu, nom);
  }
});

test('une quantité écrite, une unité choisie ou une quantité absente gardent leur unité', () => {
  assert.equal(poserProduit(ligne('Concombre', 200, 'g', 0), concombre, new Map(), catalogue).unite, 'g');
  assert.equal(poserProduit(ligne('Concombre', 0, 'pincée', 0), concombre, new Map(), catalogue).unite, 'pincée');
  assert.equal(poserProduit({ id: 'n', unite: 'g' }, concombre, new Map(), catalogue).unite, 'g');
});

test('pendant la frappe rien ne se lie ; en sortant du champ, le produit du nom entier', () => {
  const memoire = new Map();
  const entree = neuve('');
  let l = renommerLigne(entree, 'Beurre', memoire, catalogue);
  assert.equal(l.produitId, null);
  l = renommerLigne(l, 'Beurre de cacahuète', memoire, catalogue);
  const lie = finirNom(l, entree, memoire, catalogue);
  assert.equal(lie.produit, cacahuete);
  assert.deepEqual(lie.produit.allergenes, ['arachides']);
});

test('une ligne déliée exprès ne se relie pas en passant dessus', () => {
  const memoire = new Map();
  const l = delierLigne(ligne('Beurre', 200, 'g', 0.014, 'b'), memoire, catalogue);
  assert.equal(finirNom(l, { ...l }, memoire, catalogue), null);
});

test('un nom retapé à l’identique retrouve son produit, même choisi à la main', () => {
  const memoire = new Map();
  const entree = ligne('Matière grasse', 200, 'g', 0.014, 'b');
  let l = renommerLigne(entree, 'Matière', memoire, catalogue);
  assert.equal(l.produitId, null);
  l = renommerLigne(l, 'Matière grasse', memoire, catalogue);
  const lie = finirNom(l, entree, memoire, catalogue);
  assert.equal(lie.produit, beurre);
  assert.equal(cout(lie.ligne), 2.8);
});

test('le prix d’un produit ne passe pas à un autre', () => {
  // Par la loupe, puis par le nom.
  assert.equal(poserProduit(ligne('Beurre', 200, 'g', 0.014, 'b'), concombre, new Map(), catalogue).prixUnit, 0);
  const memoire = new Map();
  const entree = ligne('Beurre', 200, 'g', 0.014, 'b');
  const l = finirNom(renommerLigne(entree, 'Concombre', memoire, catalogue), entree, memoire, catalogue).ligne;
  assert.deepEqual([l.produitId, l.unite, l.prixUnit, cout(l)], ['c', 'g', 0, 0]);
  // Et délier ne le rend pas non plus.
  assert.equal(delierLigne(l, memoire, catalogue).prixUnit, 0);
});

test('un prix saisi à la main reste quand le produit change sous le même nom', () => {
  assert.equal(poserProduit(ligne('Concombre', 200, 'g', 0.003, 'c'), oeuf, new Map(), catalogue).prixUnit, 0.003);
});

test('une ligne renommée sans produit garde son prix', () => {
  assert.equal(renommerLigne(ligne('Beurre', 200, 'g', 0.014, 'b'), 'Beurre du chalet', new Map(), catalogue).prixUnit, 0.014);
});

test('délier rend le prix d’avant, dans l’unité d’aujourd’hui', () => {
  const memoire = new Map();
  let l = poserProduit(ligne('Beurre', 2, 'kg', 15), beurre, memoire, catalogue);
  assert.equal(l.prixUnit, 14);
  l = changerUniteLigne(l, 'g', memoire, catalogue);
  assert.equal(l.quantite, 2000);
  l = delierLigne(l, memoire, catalogue);
  assert.equal(cout(l), 30);
});

test('une unité qui ne se convertit pas fait tomber le prix, l’ancienne le rend', () => {
  // Ligne liée : le catalogue reprend la main dès que l'unité redevient la sienne.
  let l = changerUniteLigne(ligne('Concombre', 2, 'pcs', 0.9, 'c'), 'g', new Map(), catalogue);
  assert.deepEqual([l.quantite, l.unite, l.prixUnit], [2, 'g', 0]);
  assert.equal(cout({ ...l, quantite: 200 }), 0);
  l = changerUniteLigne(l, 'pcs', new Map(), catalogue);
  assert.equal(l.prixUnit, 0.9);
  // Ligne non liée : le prix saisi revient avec son unité.
  const memoire = new Map();
  l = ligne('Fleur', 2, 'pcs', 5);
  for (const [unite, prix] of [['g', 0], ['ml', 0], ['pcs', 5], ['g', 0], ['pcs', 5]]) {
    l = changerUniteLigne(l, unite, memoire, catalogue);
    assert.equal(l.prixUnit, prix, unite);
  }
});

test('une unité convertible garde le coût', () => {
  const l = changerUniteLigne(ligne('Beurre du chalet', 2, 'kg', 15), 'g', new Map(), catalogue);
  assert.deepEqual([l.quantite, l.prixUnit], [2000, 0.015]);
});

test('un nom voisin se signale, un nom net lève le signal', () => {
  const l = signalerDoute(neuve('Concombe'), catalogue);
  assert.equal(l.needsReview, true);
  assert.equal(l.matchSuggestions[0].produitId, 'c');
  assert.equal('needsReview' in renommerLigne(l, 'Persil', new Map(), catalogue), false);
});

test('un nom retapé sur une ligne mal liée ou non liée cherche son produit', () => {
  const tout = [...catalogue, { id: 't', nom: 'Thon', uniteRef: 'kg', prixUnitaire: 30, allergenes: ['poissons'] }, { id: 'y', nom: 'Thym', uniteRef: 'kg', prixUnitaire: 20 }];
  const retaper = (nom, produitId, liste = tout) => finirNom(neuve(nom), { id: 'n', nom, produitId, retape: true }, new Map(), liste)?.produit.id ?? null;
  assert.equal(retaper('Beurre', 'k'), 'b');
  assert.equal(retaper('Thym', 't'), 'y');
  assert.equal(retaper('Beurre', null), 'b');
  // Rien de mieux au catalogue : le produit choisi à la main reste.
  assert.equal(retaper('Matière grasse', 'b'), 'b');
  // Un homonyme choisi à la main reste aussi.
  assert.equal(retaper('Beurre', 'b2', [beurre, { ...beurre, id: 'b2' }]), 'b2');
});

test('un prix que le produit ne donne pas revient avec son unité', () => {
  for (const [depart, ...unites] of [
    [ligne('Huile', 2, 'cs', 0.15, 'l'), 'cc', 'cs'],
    [ligne('Huile', 2, 'cs', 0.15, 'l'), 'ml', 'cs', 'g', 'cs'],
    [ligne('Crème', 700, 'ml', 0.005, 'mort'), 'g', 'ml'],
    [ligne('Concombre', 200, 'g', 0.0045, 'c'), 'pcs', 'g'],
  ]) {
    const memoire = new Map();
    const fin = unites.reduce((l, u) => changerUniteLigne(l, u, memoire, catalogue), depart);
    assert.equal(fin.prixUnit, depart.prixUnit, depart.nom);
    assert.equal(cout(fin), cout(depart), depart.nom);
  }
});

test('le prix gardé d’une ligne liée ne passe pas à un autre produit', () => {
  const memoire = new Map();
  const enPieces = changerUniteLigne(ligne('Crème', 10, 'g', 0.012, 'mort'), 'pcs', memoire, catalogue);
  assert.equal(enPieces.prixUnit, 0);
  assert.equal(changerUniteLigne({ ...enPieces, produitId: 'mort2' }, 'g', memoire, catalogue).prixUnit, 0);
});

test('à nom égal, le produit dont l’unité va à la ligne', () => {
  const basilics = [{ id: 'pcs', nom: 'Basilic', uniteRef: 'pcs' }, { id: 'g', nom: 'Basilic', uniteRef: 'g' }];
  assert.equal(lierParNom(ligne('Basilic', 5, 'g', 0), new Map(), basilics).produit.id, 'g');
});
