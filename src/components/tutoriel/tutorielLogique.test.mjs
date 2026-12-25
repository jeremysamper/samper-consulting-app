import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ancetres, aplatir, branche, communs, contour, decouper, etapesPresentes, memeCadre, placerPanneau, selecteurs,
} from './tutorielLogique.js';

// Un module à trois étapes ; la deuxième ouvre un écran, qui en ouvre un autre.
const ETAPES = [
  { cible: 'a', titre: 'A' },
  { cible: 'b', titre: 'B', fermer: 'x', dedans: [
    { cible: 'b1', titre: 'B1' },
    { cible: 'b2', titre: 'B2', fermer: 'y', dedans: [{ cible: 'b2a', titre: 'B2A' }] },
  ] },
  { cible: 'c', titre: 'C' },
];
const suite = aplatir(ETAPES);
const cibles = (indices) => indices.map((i) => suite[i].cible);
const la = (...presentes) => (e) => presentes.includes(e.cible);

test('à plat : chaque étape connaît celle qui ouvre son écran', () => {
  assert.deepEqual(suite.map((s) => s.cible), ['a', 'b', 'b1', 'b2', 'b2a', 'c']);
  assert.deepEqual(suite.map((s) => s.parent), [null, null, 1, 1, 3, null]);
  assert.deepEqual(suite.map((s) => s.ouvre), [false, true, false, true, false, false]);
  assert.deepEqual(cibles(ancetres(suite, 4)), ['b', 'b2']);
  assert.deepEqual(ancetres(suite, 5), []);
  assert.deepEqual(cibles(branche(suite, 1)), ['b', 'b1', 'b2', 'b2a']);
});

test('depuis l’accueil : une cible absente emporte l’écran qu’elle ouvre', () => {
  assert.deepEqual(cibles(etapesPresentes(suite, la('a', 'b', 'c')).liste), ['a', 'b', 'b1', 'b2', 'b2a', 'c']);
  assert.deepEqual(cibles(etapesPresentes(suite, la('a', 'c')).liste), ['a', 'c']);
  assert.deepEqual(etapesPresentes(suite, la('a')).depuis, []);
});

test('depuis un écran intérieur : le tutoriel y reste', () => {
  const dansB = etapesPresentes(suite, la('b1', 'b2'));
  assert.deepEqual(cibles(dansB.liste), ['b1', 'b2', 'b2a']);
  assert.deepEqual(cibles(dansB.depuis), ['b']);
  const dansB2 = etapesPresentes(suite, la('b2a'));
  assert.deepEqual(cibles(dansB2.liste), ['b2a']);
  assert.deepEqual(cibles(dansB2.depuis), ['b', 'b2']);
  assert.deepEqual(etapesPresentes(suite, la()), { liste: [], depuis: [] });
});

test('écrans ouverts : seuls ceux qui ne servent plus se referment', () => {
  assert.equal(communs([1, 3], [1]), 1);
  assert.equal(communs([1, 3], []), 0);
  assert.equal(communs([1], [1, 3]), 1);
  assert.equal(communs([2], [1, 3]), 0);
});

const VUE = { x: 0, y: 0, l: 390, h: 844 };
const PANNEAU = { l: 360, h: 200 };
const chevauche = (p, t) => p.x < t.x + t.l && p.x + PANNEAU.l > t.x && p.y < t.y + t.h && p.y + PANNEAU.h > t.y;
const dedans = (p, v = VUE) => p.x >= v.x && p.y >= v.y && p.x + PANNEAU.l <= v.x + v.l && p.y + PANNEAU.h <= v.y + v.h;

test('explication : dans l’écran, sans couvrir la chose expliquée', () => {
  [
    { trou: { x: 8, y: 40, l: 230, h: 55 }, cote: 'dessous' },
    { trou: { x: 8, y: 780, l: 230, h: 56 }, cote: 'dessus' },
    { trou: { x: 340, y: 400, l: 49, h: 56 }, cote: 'dessous' },
  ].forEach(({ trou, cote }) => {
    const p = placerPanneau({ trou, vue: VUE, panneau: PANNEAU });
    assert.equal(p.cote, cote);
    assert.ok(dedans(p), JSON.stringify(p));
    assert.ok(!chevauche(p, trou));
  });
  // Une colonne de toute la hauteur : à côté, sinon au bord opposé.
  const large = { x: 0, y: 0, l: 1194, h: 834 };
  const colonne = { x: 708, y: 60, l: 486, h: 760 };
  const p = placerPanneau({ trou: colonne, vue: large, panneau: PANNEAU });
  assert.equal(p.cote, 'gauche');
  assert.ok(!chevauche(p, colonne) && dedans(p, large));
  assert.ok(dedans(placerPanneau({ trou: { x: 0, y: 60, l: 390, h: 760 }, vue: VUE, panneau: PANNEAU })));
  assert.equal(placerPanneau({ trou: null, vue: VUE, panneau: PANNEAU }).cote, 'milieu');
});

test('zone éclairée : coupée au bord, nulle quand la cible est hors de l’écran', () => {
  assert.deepEqual(decouper({ x: 0, y: 100, l: 390, h: 40 }, VUE), { x: 0, y: 94, l: 390, h: 52 });
  assert.equal(decouper({ x: 0, y: 900, l: 390, h: 40 }, VUE), null);
  assert.equal(contour(null), 'none');
  assert.match(contour({ x: 10, y: 10, l: 100, h: 40 }), /^polygon\(evenodd, 0 0, 100% 0/);
  assert.equal(memeCadre(null, null), true);
  assert.equal(memeCadre({ x: 1, y: 1, l: 1, h: 1 }, null), false);
  assert.deepEqual(selecteurs('a'), ['a']);
  assert.deepEqual(selecteurs(undefined), []);
});
