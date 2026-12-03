import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detaillerArticles, lirePlatsDetailles, platDeLaRecette, platsDetaillables, recettesDuPlat, recettesSansPlat,
} from './platsDetailles.js';
import { fusionnerReglages } from './reglages.js';

const rec = (...ids) => ids.map((recetteId, ordre) => ({ recetteId, role: 'composant', ordre: 0, _ordre: ordre }));
const plateau = { id: 'plateau', nom: 'Plateau à table', recettes: rec('r1', 'r2', 'r3'), carteIds: ['pdj'], boisson: false, actif: true };
const p1 = { id: 'p1', nom: 'Lait infusé', recettes: rec('r1'), carteIds: [], actif: true };
const p2 = { id: 'p2', nom: 'Skyr battu', recettes: rec('r2'), carteIds: [], actif: true };
const p3 = { id: 'p3', nom: 'Pancakes', recettes: rec('r3'), carteIds: [], actif: true };
const autre = { id: 'autre', nom: 'Brioche perdue', recettes: rec('x1', 'x2'), carteIds: ['pdj'], actif: true };
const tous = [plateau, p1, p2, p3, autre];
const regle = { plateau: { r1: 'p1', r2: 'p2', r3: 'p3' } };

test('lecture prudente du réglage', () => {
  assert.deepEqual(lirePlatsDetailles(null), {});
  assert.deepEqual(lirePlatsDetailles([1]), {});
  assert.deepEqual(lirePlatsDetailles({ plateau: { r1: 'p1', r2: 3, '': 'p' }, x: 'non' }), { plateau: { r1: 'p1' } });
  assert.deepEqual(fusionnerReglages({ plats_detailles: regle }).plats_detailles, regle);
  assert.deepEqual(fusionnerReglages(null).plats_detailles, {});
});

test('recettes dans l’ordre de la fiche, sans doublon', () => {
  assert.deepEqual(recettesDuPlat({ recettes: [{ recetteId: 'b', ordre: 2 }, { recetteId: 'a', ordre: 1 }, { recetteId: 'b', ordre: 0 }] }), ['a', 'b']);
  assert.deepEqual(recettesDuPlat(null), []);
});

test('sans réglage, les articles restent tels quels', () => {
  const articles = [plateau, autre];
  assert.equal(detaillerArticles(articles, tous, {}), articles);
});

test('le plat détaillé est remplacé à sa place par un produit par recette', () => {
  const sortie = detaillerArticles([autre, plateau], tous, regle);
  assert.deepEqual(sortie.map((a) => a.id), ['autre', 'p1', 'p2', 'p3']);
  // Le produit de recette prend la carte du plat détaillé (onglet de carte).
  assert.deepEqual(sortie[1].carteIds, ['pdj']);
  assert.equal(sortie[1].detailDe, 'plateau');
  assert.equal(sortie[1].nom, 'Lait infusé');
});

test('une recette sans plat lisible est sautée ; sans aucun, le plat reste entier', () => {
  assert.deepEqual(detaillerArticles([plateau], tous, { plateau: { r1: 'p1', r2: 'disparu' } }).map((a) => a.id), ['p1']);
  assert.deepEqual(detaillerArticles([plateau], tous, { plateau: {} }).map((a) => a.id), ['plateau']);
  const inactif = [plateau, { ...p1, actif: false }];
  assert.deepEqual(detaillerArticles([plateau], inactif, { plateau: { r1: 'p1' } }).map((a) => a.id), ['plateau']);
});

test('une recette retirée du plat ne se vend plus', () => {
  const reduit = { ...plateau, recettes: rec('r1', 'r3') };
  assert.deepEqual(detaillerArticles([reduit], tous, regle).map((a) => a.id), ['p1', 'p3']);
});

test('pas de doublon quand les plats de recette vendent déjà (repli tous les plats)', () => {
  assert.deepEqual(detaillerArticles([plateau, p1, p2, p3], tous, regle).map((a) => a.id), ['p1', 'p2', 'p3']);
});

test('plats détaillables : deux recettes au moins, hors boissons, et ceux déjà détaillés', () => {
  const vin = { id: 'vin', recettes: rec('v1', 'v2'), boisson: true };
  assert.deepEqual(platsDetaillables([plateau, p1, vin, autre], tous, {}).map((a) => a.id), ['plateau', 'autre']);
  assert.deepEqual(platsDetaillables([autre], tous, regle).map((a) => a.id), ['autre', 'plateau']);
});

test('plat existant d’une recette, recettes sans plat', () => {
  assert.equal(platDeLaRecette(tous, 'r2'), p2);
  assert.equal(platDeLaRecette(tous, 'x1'), null);
  assert.equal(platDeLaRecette([{ ...p2, carteIds: ['pdj'] }], 'r2'), null);
  assert.deepEqual(recettesSansPlat(plateau, { r1: 'p1', r2: 'disparu' }, tous), ['r2', 'r3']);
});
