// node --test : rangement des fiches en colonnes (colonnesFiches.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombreDePistes, couper, rangerColonnes, fichesDuPlat, sousRecettesDeLaCarte } from './colonnesFiches.js';

const suite = (n, p = 'x') => Array.from({ length: n }, (_, i) => `${p}${i}`);
const h50 = () => 50;
const aplatir = (r) => r.panneaux.flatMap((p) => p.groupes.flatMap((g) => g.colonnes.flat()));

test('nombre de colonnes par largeur : téléphone 1, tablette debout 2, tablette couchée et ordinateur 4', () => {
  assert.deepEqual([0, 390, 746, 964, 1106, 1364, 2400].map(nombreDePistes), [1, 1, 2, 3, 4, 4, 4]);
});

test('couper : morceaux qui se suivent, équilibrés, rien de perdu', () => {
  const parts = couper(suite(18), 2, h50);
  assert.deepEqual(parts.map((p) => p.length), [9, 9]);
  assert.deepEqual(parts.flat(), suite(18));
  assert.deepEqual(couper([1, 1, 1, 9], 2, (x) => x * 10).map((p) => p.length), [3, 1]);
  assert.deepEqual(couper([], 3, h50), [[]]);
  assert.deepEqual(couper(['a'], 3, h50), [['a']]);
});

test('quatre colonnes : la grande catégorie en prend deux, comme sur la carte', () => {
  const g = [['Entrées', suite(12, 'e')], ['Plats', suite(18, 'p')], ['Fromages', suite(1, 'f')], ['Desserts', suite(9, 'd')]];
  const r = rangerColonnes(g, 4, h50);
  assert.equal(r.mode, 'colonnes');
  assert.deepEqual(r.panneaux.map((p) => [p.pistes, p.groupes.map((x) => x.titre)]), [[1, ['Entrées']], [2, ['Plats']], [1, ['Fromages', 'Desserts']]]);
  assert.deepEqual(aplatir(r), g.flatMap(([, i]) => i));
});

test('deux colonnes : la première catégorie à gauche, équilibre avec les autres', () => {
  const g = [['Entrées', suite(12, 'e')], ['Plats', suite(18, 'p')], ['Fromages', suite(1, 'f')], ['Desserts', suite(9, 'd')]];
  const r = rangerColonnes(g, 2, h50);
  assert.equal(r.panneaux[0].groupes[0].titre, 'Entrées');
  assert.ok(r.panneaux[1].groupes.some((x) => x.titre === 'Plats'));
  assert.equal(aplatir(r).length, 40);
});

test('une colonne, une seule catégorie, aucune : rien ne se perd', () => {
  assert.deepEqual(rangerColonnes([], 4, h50).panneaux, []);
  assert.deepEqual(rangerColonnes([['Plats', []]], 4, h50).panneaux, []);
  const seul = rangerColonnes([['Plats', suite(3)]], 4, h50);
  assert.equal(aplatir(seul).length, 3);
  assert.ok(seul.panneaux[0].pistes <= 3);
  const tel = rangerColonnes([['A', suite(3, 'a')], ['B', suite(2, 'b')]], 1, h50);
  assert.deepEqual(tel.panneaux.map((p) => p.groupes.map((x) => x.titre)), [['A', 'B']]);
});

test('dix catégories et 124 plats hauts : un bandeau par catégorie, dans l\'ordre', () => {
  const g = Array.from({ length: 10 }, (_, i) => [`C${i}`, suite(12, `c${i}-`)]);
  const r = rangerColonnes(g, 4, () => 110);
  assert.equal(r.mode, 'bandeaux');
  assert.deepEqual(r.panneaux.map((p) => p.groupes[0].titre), g.map(([t]) => t));
  assert.equal(aplatir(r).length, 120);
});

test('une très grande bibliothèque se range sans attendre', () => {
  const g = Array.from({ length: 12 }, (_, i) => [`C${i}`, suite(100, `c${i}-`)]);
  const debut = Date.now();
  assert.equal(aplatir(rangerColonnes(g, 4, h50)).length, 1200);
  assert.ok(Date.now() - debut < 500);
});

const rec = (id, nom, categorie) => ({ id, nom, categorie });
const plat = (id, nom, ids, role = 'composant') => ({ id, nom, recettes: ids.map((recetteId, ordre) => ({ recetteId, ordre, role })) });
const recettes = [
  rec('agneau', "Poitrine d'agneau confite 48 h", 'Plats'), rec('jus', "Jus d'agneau réduit", 'Sauces'), rec('bouillon', 'Bouillon de légumes', 'Fonds'),
  rec('puree', 'Purée de panais', 'Garnitures'), rec('caviar', 'Caviar suisse, 30 g', 'Entrées'), rec('veloute', 'Velouté de courge, châtaignes', 'Entrées'),
];

test('la fiche du plat est celle qui porte son nom, le reste sont des sous-recettes', () => {
  const { sienne, sousRecettes } = fichesDuPlat(plat('p', "Poitrine d'agneau confite 48 h", ['jus', 'agneau', 'puree']), recettes);
  assert.equal(sienne.id, 'agneau');
  assert.deepEqual(sousRecettes.map((r) => r.id), ['jus', 'puree']);
});

test('nom prolongé, fiche seule, sauce seule, plat sans fiche', () => {
  assert.equal(fichesDuPlat(plat('p', 'Velouté de courge', ['bouillon', 'veloute']), recettes).sienne.id, 'veloute');
  assert.equal(fichesDuPlat(plat('p', 'Œuf parfait', ['caviar']), recettes).sienne.id, 'caviar');
  const sauce = fichesDuPlat(plat('p', 'Côte de bœuf', ['jus']), recettes);
  assert.equal(sauce.sienne, null);
  assert.deepEqual(sauce.sousRecettes.map((r) => r.id), ['jus']);
  assert.deepEqual(fichesDuPlat(plat('p', 'Fondue', []), recettes), { sienne: null, sousRecettes: [] });
});

test('sous-recettes de la carte : une fois chacune, fonds puis sauces puis garnitures, avec leurs plats', () => {
  const plats = [plat('p1', "Poitrine d'agneau confite 48 h", ['agneau', 'jus', 'bouillon', 'puree']), plat('p2', 'Velouté de courge', ['veloute', 'bouillon'])];
  const g = sousRecettesDeLaCarte(plats, recettes);
  assert.deepEqual(g.map(([c]) => c), ['Fonds', 'Sauces', 'Garnitures']);
  assert.deepEqual(g[0][1][0].plats.map((p) => p.id), ['p1', 'p2']);
});
