// Catalogue de départ des devis (lot 4, D8) : tests purs, node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES_DEPART, PRESTATIONS_DEPART, planDepart, prestationsDepart } from './catalogueDepart.js';
import { LIENS_QUANTITE, UNITES } from './referentiel.js';

const FAMILLES_BASE = ['restauration', 'boissons', 'privatisation', 'hebergement', 'organisation', 'autre'];
const GENRES_BASE = ['prestation', 'taxe', 'debours'];

test('catalogue de départ : cinq catégories du cahier des charges, familles de la base', () => {
  assert.deepEqual(CATEGORIES_DEPART.map((c) => c.nom), [
    'Restauration', 'Boissons', 'Privatisation', 'Hébergement', 'Organisation et logistique',
  ]);
  CATEGORIES_DEPART.forEach((c) => assert.ok(FAMILLES_BASE.includes(c.famille), c.nom));
});

test('catalogue de départ : aucune prestation n’a de prix ni de taux', () => {
  assert.ok(PRESTATIONS_DEPART.length >= 40, `${PRESTATIONS_DEPART.length} prestations`);
  PRESTATIONS_DEPART.forEach((p) => {
    assert.equal(p.prixIndicatif, null, p.nom);
    assert.equal(p.tvaCode, null, p.nom);
  });
  prestationsDepart({}).forEach((p) => {
    assert.equal(p.prixIndicatif, null, p.nom);
    assert.equal(p.tvaCode, null, p.nom);
  });
});

test('catalogue de départ : toutes les unités et tous les liens viennent des listes fermées', () => {
  const unites = new Set(UNITES.map((u) => u.id));
  const liens = new Set(LIENS_QUANTITE.map((l) => l.id));
  PRESTATIONS_DEPART.forEach((p) => {
    assert.ok(unites.has(p.unite), `${p.nom} : unité ${p.unite}`);
    assert.ok(p.quantiteLien === null || liens.has(p.quantiteLien), `${p.nom} : lien ${p.quantiteLien}`);
    assert.ok(GENRES_BASE.includes(p.genre), `${p.nom} : genre ${p.genre}`);
  });
});

test('catalogue de départ : aucun nom en double, chaque prestation dans une catégorie de la liste', () => {
  const noms = PRESTATIONS_DEPART.map((p) => p.nom.trim().toLowerCase());
  assert.equal(new Set(noms).size, noms.length);
  const cles = new Set(CATEGORIES_DEPART.map((c) => c.cle));
  PRESTATIONS_DEPART.forEach((p) => assert.ok(cles.has(p.categorie), p.nom));
  CATEGORIES_DEPART.forEach((c) => assert.ok(PRESTATIONS_DEPART.some((p) => p.categorie === c.cle), c.nom));
});

test('catalogue de départ : la taxe de séjour est une taxe, rien n’est déduit du nom ailleurs', () => {
  const taxes = PRESTATIONS_DEPART.filter((p) => p.genre !== 'prestation');
  assert.deepEqual(taxes.map((p) => [p.nom, p.genre]), [['Taxe de séjour', 'taxe']]);
});

test('planDepart : une catégorie existante (même famille, même nom) est reprise, les autres créées à la suite', () => {
  const existantes = [
    { id: 'c-1', famille: 'boissons', nom: ' boissons ', ordre: 4 },
    { id: 'c-2', famille: 'autre', nom: 'Restauration', ordre: 1 },
  ];
  const plan = planDepart(existantes);
  assert.deepEqual(plan.idsExistants, { boissons: 'c-1' });
  assert.deepEqual(plan.categoriesACreer.map((c) => [c.cle, c.ordre]), [
    ['restauration', 5], ['privatisation', 6], ['hebergement', 7], ['organisation', 8],
  ]);
  assert.equal(planDepart([]).categoriesACreer.length, 5);
});

test('prestationsDepart : chaque prestation reçoit l’id de sa catégorie, ordre par catégorie', () => {
  const ids = { restauration: 'r', boissons: 'b', privatisation: 'p', hebergement: 'h', organisation: 'o' };
  const lignes = prestationsDepart(ids);
  assert.equal(lignes.length, PRESTATIONS_DEPART.length);
  lignes.forEach((l) => assert.ok(Object.values(ids).includes(l.categorieId), l.nom));
  const boissons = lignes.filter((l) => l.categorieId === 'b');
  assert.deepEqual(boissons.map((l) => l.ordre), boissons.map((_, i) => i + 1));
  assert.ok(lignes.every((l) => l.actif === true));
});
