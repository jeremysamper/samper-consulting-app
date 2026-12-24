// Animaux de la carte (animauxCarte.js) : node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMAUX, RAISONS, cartesAComparer, classerPlats, groupesAPart, partDeMarge, platsDeCarte, ventesParPlat,
} from './animauxCarte.js';

const plat = (id, marge, { categorie = 'Plats', cout = 10, nonChiffrees = 0 } = {}) => ({
  plat: { id, nom: id, categorie }, cout, prix: marge == null ? null : cout + marge, marge, nonChiffrees,
});
const ventes = (o) => new Map(Object.entries(o));
const familleDe = (r, id) => ANIMAUX.map((a) => a.id).find((f) => r.familles[f].some((p) => p.id === id)) || null;
const ligneDe = (r, id) => Object.values(r.familles).flat().find((p) => p.id === id);

test('un plat de chaque famille', () => {
  // Quatre plats : part égale 25 %, seuil 17,5 % de 200 ventes, soit 35.
  // Marge moyenne : (80 × 20 + 70 × 8 + 25 × 25 + 25 × 6) / 200 = 14,675.
  const r = classerPlats(
    [plat('entrecote', 20), plat('burger', 8), plat('fera', 25), plat('salade', 6)],
    ventes({ entrecote: 80, burger: 70, fera: 25, salade: 25 }),
  );
  assert.equal(familleDe(r, 'entrecote'), 'etoile');
  assert.equal(familleDe(r, 'burger'), 'vache');
  assert.equal(familleDe(r, 'fera'), 'enigme');
  assert.equal(familleDe(r, 'salade'), 'chien');
  assert.equal(r.classes, 4);
  assert.equal(r.portions, 200);
  assert.equal(r.marge, 80 * 20 + 70 * 8 + 25 * 25 + 25 * 6);
  assert.equal(r.aPart.length, 0);
  assert.equal(Math.round(ANIMAUX.reduce((s, a) => s + partDeMarge(r, a.id), 0) * 1000), 1000);
});

test('les deux seuils comptent leur borne', () => {
  // Deux plats : seuil 35 %. 35 ventes sur 100 suffisent, 34 non.
  const egal = classerPlats([plat('a', 10), plat('b', 10)], ventes({ a: 35, b: 65 }));
  assert.equal(familleDe(egal, 'a'), 'etoile');
  const dessous = classerPlats([plat('a', 10), plat('b', 10)], ventes({ a: 34, b: 66 }));
  assert.equal(familleDe(dessous, 'a'), 'enigme');
});

test('un plat ne se compare qu\'à sa catégorie', () => {
  const r = classerPlats(
    [plat('soupe', 9, { categorie: 'Entrées' }), plat('terrine', 7, { categorie: 'Entrées' }), plat('filet', 30), plat('rosti', 15)],
    ventes({ soupe: 60, terrine: 40, filet: 50, rosti: 50 }),
  );
  // Neuf francs de marge : peu à côté d'un filet, le mieux des entrées.
  assert.equal(familleDe(r, 'soupe'), 'etoile');
  assert.equal(familleDe(r, 'filet'), 'etoile');
  assert.equal(familleDe(r, 'terrine'), 'vache');
  assert.equal(familleDe(r, 'rosti'), 'vache');
});

test('ce qui manque se dit, rien n\'est deviné', () => {
  const r = classerPlats(
    [plat('a', 10), plat('b', 12), plat('sans_fiche', null, { cout: null }), plat('sans_prix', null), plat('sorbet', 8, { categorie: 'Desserts' }), plat('tisane', 3, { categorie: 'Infusions' }), plat('cafe', 2, { categorie: 'Infusions' })],
    ventes({ a: 10, b: 10, sans_fiche: 20, sorbet: 5 }),
  );
  const raison = (id) => r.aPart.find((p) => p.id === id)?.raison;
  assert.equal(raison('sans_fiche'), 'fiche');
  assert.equal(raison('sans_prix'), 'prix');
  assert.equal(raison('sorbet'), 'seul');
  assert.equal(raison('tisane'), 'ventes');
  assert.equal(raison('cafe'), 'ventes');
  assert.ok(r.aPart.every((p) => RAISONS[p.raison]));
  assert.equal(r.aPart[0].id, 'sans_fiche', 'le plus vendu à compléter en premier');
  assert.deepEqual(groupesAPart(r.aPart).map((g) => [g.raison, g.plats.length]), [['prix', 1], ['fiche', 1], ['ventes', 2], ['seul', 1]]);
  assert.deepEqual(groupesAPart([]), []);
  assert.equal(r.classes, 2);
});

test('un plat sans coût compte dans la popularité de sa catégorie', () => {
  // Trois plats, seuil 23,3 % de 100 ventes. Sans le plat non chiffré, « a »
  // aurait 20 ventes sur 40 et passerait pour un plat qui se vend bien.
  const r = classerPlats([plat('a', 10), plat('b', 10), plat('c', null, { cout: null })], ventes({ a: 20, b: 20, c: 60 }));
  assert.equal(familleDe(r, 'a'), 'enigme');
});

test('le conseil chiffré fait bien changer de famille', () => {
  const plats = [plat('entrecote', 20), plat('burger', 8), plat('fera', 25), plat('salade', 6)];
  const v = { entrecote: 80, burger: 70, fera: 25, salade: 25 };
  const r = classerPlats(plats, ventes(v));

  const plus = ligneDe(r, 'fera').ventesManquantes;
  assert.ok(plus > 0);
  assert.equal(familleDe(classerPlats(plats, ventes({ ...v, fera: 25 + plus })), 'fera'), 'etoile');
  assert.equal(familleDe(classerPlats(plats, ventes({ ...v, fera: 24 + plus })), 'fera'), 'enigme');

  const marge = ligneDe(r, 'burger').margeManquante;
  assert.ok(marge > 0);
  const avec = (m) => plats.map((p) => (p.plat.id === 'burger' ? plat('burger', m) : p));
  assert.equal(familleDe(classerPlats(avec(8 + marge), ventes(v)), 'burger'), 'etoile');
  assert.equal(familleDe(classerPlats(avec(8 + marge - 0.05), ventes(v)), 'burger'), 'vache');
  assert.equal(ligneDe(r, 'entrecote').ventesManquantes, null);
  assert.equal(ligneDe(r, 'salade').margeManquante, null);
});

test('les formats d\'une boisson font une seule vente, un article libre aucune', () => {
  const v = ventesParPlat([
    { cle: 'p:fendant|f:1dl', qte: 12 }, { cle: 'p:fendant|fl:50 cl', qte: 3 }, { cle: 'p:rosti', qte: 4 }, { cle: 'l:bougie', qte: 9 },
  ]);
  assert.deepEqual([...v.entries()], [['fendant', 15], ['rosti', 4]]);
  assert.equal(ventesParPlat(null).size, 0);
});

test('une vente annulée plus tard ne rend pas un total négatif', () => {
  const r = classerPlats([plat('a', 10), plat('b', 12)], ventes({ a: -2, b: 10 }));
  assert.equal(ligneDe(r, 'a').qte, 0);
  assert.equal(r.portions, 10);
});

test('toutes les cartes de mets, chaque plat une fois, sans les boissons', () => {
  const a = plat('a', 10);
  const b = plat('b', 12);
  const cartes = [
    { carte: { id: 'hiver' }, calcul: { plats: [a, b] } },
    { carte: { id: 'midi' }, calcul: { plats: [a] } },
    { carte: { id: 'vins', genre: 'boissons' }, calcul: { plats: [plat('v', null, { cout: null })] } },
    { carte: { id: 'cocktails', genre: 'boissons' }, calcul: { plats: [plat('x', 6), plat('y', 7)] } },
    { carte: { id: 'vide' }, calcul: { plats: [] } },
  ];
  assert.deepEqual(platsDeCarte(cartes).map((p) => p.plat.id), ['a', 'b']);
  assert.deepEqual(platsDeCarte(cartes, 'midi').map((p) => p.plat.id), ['a']);
  assert.deepEqual(platsDeCarte(cartes, 'cocktails').map((p) => p.plat.id), ['x', 'y']);
  assert.deepEqual(cartesAComparer(cartes).map((x) => x.carte.id), ['hiver', 'midi', 'cocktails']);
});

test('des ingrédients sans prix se signalent', () => {
  const r = classerPlats([plat('a', 10, { nonChiffrees: 2 }), plat('b', 12)], ventes({ a: 5, b: 5 }));
  assert.equal(r.incomplets, 1);
  assert.equal(ligneDe(r, 'a').incomplet, 2);
});
