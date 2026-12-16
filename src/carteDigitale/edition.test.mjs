// Lancer : node --test src/carteDigitale/edition.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { deplacerArticle, deplacerRubrique, deplacerVolet, decaler, modifier, retirer, ajouterArticles, platsPoses, memeContenu } from './edition.js';

const a = (id, plat = null) => ({ id, plat_id: plat, nom: id, description: null, prix: [], photo: null, regimes: [], en_avant: false });
const C = { volets: [
  { id: 'v1', titre: 'V1', du: null, au: null, rubriques: [
    { id: 'r1', titre: 'R1', articles: [a('a1', 'p1'), a('a2'), a('a3', 'p3')] },
    { id: 'r2', titre: 'R2', articles: [a('b1', 'p4')] },
  ] },
  { id: 'v2', titre: 'V2', du: null, au: null, rubriques: [] },
] };
const noms = (c, r) => c.volets.flatMap((v) => v.rubriques).find((x) => x.id === r).articles.map((x) => x.id);

test('déplacer un article dans sa rubrique et vers une autre', () => {
  assert.deepEqual(noms(deplacerArticle(C, 'a1', 'r1', 2), 'r1'), ['a2', 'a3', 'a1']);
  assert.deepEqual(noms(deplacerArticle(C, 'a3', 'r1', 0), 'r1'), ['a3', 'a1', 'a2']);
  const c = deplacerArticle(C, 'a2', 'r2', 0);
  assert.deepEqual(noms(c, 'r1'), ['a1', 'a3']);
  assert.deepEqual(noms(c, 'r2'), ['a2', 'b1']);
  assert.deepEqual(noms(C, 'r1'), ['a1', 'a2', 'a3'], 'original intact');
  assert.deepEqual(deplacerArticle(C, 'a2', 'inconnue', 0), C);
});

test('déplacer rubriques et volets, décaler au clavier', () => {
  assert.deepEqual(deplacerRubrique(C, 'v1', 'r2', 0).volets[0].rubriques.map((r) => r.id), ['r2', 'r1']);
  assert.deepEqual(deplacerVolet(C, 'v2', 0).volets.map((v) => v.id), ['v2', 'v1']);
  assert.deepEqual(decaler(C.volets[0].rubriques[0].articles, 'a1', 1).map((x) => x.id), ['a2', 'a1', 'a3']);
  assert.deepEqual(decaler(C.volets[0].rubriques[0].articles, 'a1', -1).map((x) => x.id), ['a1', 'a2', 'a3']);
});

test('modifier, retirer, ajouter, plats posés, égalité', () => {
  assert.equal(modifier(C, 'a2', (x) => ({ ...x, nom: 'Neuf' })).volets[0].rubriques[0].articles[1].nom, 'Neuf');
  assert.equal(modifier(C, 'v2', (x) => ({ ...x, titre: 'Vins' })).volets[1].titre, 'Vins');
  assert.deepEqual(noms(retirer(C, 'a2'), 'r1'), ['a1', 'a3']);
  assert.equal(retirer(C, 'r2').volets[0].rubriques.length, 1);
  assert.equal(retirer(C, 'v1').volets.length, 1);
  assert.deepEqual(noms(ajouterArticles(C, 'r2', [a('n1')]), 'r2'), ['b1', 'n1']);
  assert.deepEqual([...platsPoses(C)].sort(), ['p1', 'p3', 'p4']);
  assert.equal(memeContenu(C, JSON.parse(JSON.stringify(C))), true);
  assert.equal(memeContenu(C, retirer(C, 'a1')), false);
});
