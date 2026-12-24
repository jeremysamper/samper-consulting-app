// node --test : remplir une liste de mise en place depuis une carte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ajouter, appliquer, blocsDesPlats, cartesAChoisir, chercher, cleDe, dansLaListe, defaire, ecrireQuantite, jourARemplir,
  lireQuantite, listeDuJour, listesARemplir, preparationEcrite, preparationsDe, rangerListes, sectionsDeCarte, sectionsHorsCarte, toucher,
} from './choixParCarte.js';

const recettes = [
  { id: 'r1', nom: 'Filet de féra, beurre blanc', categorie: 'Plats', congelable: null },
  { id: 'r2', nom: 'Beurre blanc', categorie: 'Sauces', congelable: false },
  { id: 'r3', nom: 'Fond de volaille', categorie: 'Fonds', congelable: true },
  { id: 'r4', nom: 'Pickles de légumes', categorie: 'Garnitures' },
  { id: 'r5', nom: 'Sirop de sureau', categorie: 'Boissons' },
];
const lien = (recetteId, ordre = 0, role = 'composant') => ({ recetteId, ordre, role });
const plats = [
  { id: 'p1', nom: 'Filet de féra, beurre blanc', categorie: 'Plats', actif: true, carteIds: ['hiver'], recettes: [lien('r1', 0, 'principal'), lien('r2', 1)] },
  { id: 'p2', nom: 'Burger', categorie: 'Plats', actif: true, carteIds: ['hiver', 'brunch'], recettes: [lien('r3'), lien('r2', 1)] },
  { id: 'p3', nom: 'Assiette de fromages', categorie: 'Fromages', actif: true, carteIds: ['hiver'], recettes: [] },
  { id: 'p4', nom: 'Ancien plat', categorie: 'Plats', actif: false, carteIds: ['brunch'], recettes: [lien('r4')] },
  { id: 'p5', nom: 'Fendant', categorie: 'Vins', actif: true, carteIds: ['vins'], recettes: [] },
  { id: 'p6', nom: 'Spritz maison', categorie: 'Cocktails', actif: true, carteIds: ['bar'], recettes: [lien('r5')] },
  { id: 'p7', nom: 'Bière pression', categorie: 'Bières', actif: true, carteIds: ['bar'], recettes: [] },
];
const cartes = [
  { id: 'hiver', nom: 'Carte hivernale' }, { id: 'brunch', nom: 'Brunch' }, { id: 'vide', nom: 'Carte vide' },
  { id: 'vins', nom: 'Vins', genre: 'boissons' }, { id: 'bar', nom: 'Bar', genre: 'boissons' },
];
const blocs = blocsDesPlats(plats, recettes);
let n = 0;
const neuf = () => { n += 1; return `id-${n}`; };

test('un plat donne sa fiche puis ses sous-recettes ; sans fiche à lui, son nom', () => {
  assert.deepEqual([blocs[0].tete.recetteId, blocs[0].suite.map((p) => p.nom)], ['r1', ['Beurre blanc']]);
  assert.deepEqual([blocs[1].tete.recetteId, blocs[1].tete.nom, blocs[1].suite.map((p) => p.recetteId)], [null, 'Burger', ['r3', 'r2']]);
  assert.equal(blocs[2].tete.cle, 'n:assiette de fromages');
  assert.ok(!blocs.some((b) => b.id === 'p4'));
});

test('une recette sans réponse sur la congélation est urgente', () => {
  assert.equal(blocs[0].tete.congelable, false);
  assert.equal(blocs[1].suite[0].congelable, true);
});

test('les cartes où il y a quelque chose à préparer', () => {
  assert.deepEqual(cartesAChoisir(cartes, blocs).map((c) => c.id), ['hiver', 'brunch', 'bar']);
});

test('une carte se lit par catégorie ; le bar ne montre que ce qui se prépare', () => {
  assert.deepEqual(sectionsDeCarte(blocs, cartes[0]).map(([c, b]) => [c, b.map((x) => x.id)]), [['Plats', ['p1', 'p2']], ['Fromages', ['p3']]]);
  assert.deepEqual(sectionsDeCarte(blocs, cartes[4]).flatMap(([, b]) => b.map((x) => x.id)), ['p6']);
});

test('hors carte : les recettes qu\'aucun plat servi ne montre', () => {
  assert.deepEqual(sectionsHorsCarte(recettes, blocs).flatMap(([, b]) => b.map((x) => x.id)), ['r4']);
});

test('la recherche trouve les plats des cartes visibles, puis les recettes, sans doublon', () => {
  const visibles = new Set(['hiver', 'brunch']);
  assert.deepEqual(chercher('burger', blocs, recettes, visibles).map(([t, b]) => [t, b.map((x) => x.nom)]), [['Plats', ['Burger']]]);
  assert.deepEqual(chercher('beurre blanc', blocs, recettes, visibles).map(([t, b]) => [t, b.map((x) => x.nom)]), [['Plats', ['Filet de féra, beurre blanc']]]);
  assert.deepEqual(chercher('pickles', blocs, recettes, visibles).map(([t, b]) => [t, b.length]), [['Recettes', 1]]);
  assert.deepEqual(chercher('fendant', blocs, recettes, visibles), []);
});

test('un toucher ajoute, le suivant retire ; la recette partagée compte une fois', () => {
  const beurre = blocs[0].suite[0];
  const un = appliquer([], toucher([], 'l', beurre, neuf));
  assert.equal(un.length, 1);
  assert.deepEqual([un[0].label, un[0].recetteId, un[0].congelable, un[0].ordre, un[0].listeId], ['Beurre blanc', 'r2', false, 0, 'l']);
  assert.ok(dansLaListe(un).has(blocs[1].suite[1].cle));
  assert.deepEqual(appliquer(un, toucher(un, 'l', blocs[1].suite[1], neuf)), []);
});

test('une préparation déjà faite se redemande', () => {
  const faite = [{ id: 'a', recetteId: 'r2', label: 'Beurre blanc', fait: true, ordre: 4 }];
  const suite = appliquer(faite, toucher(faite, 'l', blocs[0].suite[0], neuf));
  assert.deepEqual(suite.map((l) => [l.fait, l.ordre]), [[true, 4], [false, 5]]);
});

test('tout ajouter : chaque préparation une fois, à la suite', () => {
  const toutes = preparationsDe(sectionsDeCarte(blocs, cartes[0]));
  assert.deepEqual(toutes.map((p) => p.nom), ['Filet de féra, beurre blanc', 'Beurre blanc', 'Burger', 'Fond de volaille', 'Assiette de fromages']);
  const deja = [{ id: 'a', recetteId: 'r2', label: 'Beurre blanc', fait: false, ordre: 0 }];
  assert.deepEqual(ajouter(deja, 'l', toutes, neuf).map((c) => c.apres.ordre), [1, 2, 3, 4]);
});

test('annuler un retrait rend la ligne à sa place, à recréer', () => {
  const avant = [
    { id: 'a', recetteId: 'r1', label: 'A', ordre: 0, quantite: 2, createdAt: 'x' },
    { id: 'b', recetteId: 'r2', label: 'B', ordre: 1, createdAt: 'x' },
  ];
  const retrait = [{ id: 'a', apres: null }];
  const retour = defaire(avant, retrait);
  const rendues = appliquer(appliquer(avant, retrait), retour);
  assert.deepEqual(rendues.map((l) => [l.id, l.quantite ?? null, l.createdAt]), [['a', 2, null], ['b', null, 'x']]);
  assert.deepEqual(defaire(avant, [{ id: 'c', apres: { id: 'c' } }]), [{ id: 'c', apres: null }]);
});

test('autre chose : la recette du même nom, sinon le nom écrit', () => {
  assert.equal(preparationEcrite('  FOND de volaille ', recettes).recetteId, 'r3');
  assert.deepEqual(preparationEcrite(' Éplucher les pommes ', recettes), { cle: 'n:eplucher les pommes', nom: 'Éplucher les pommes', recetteId: null, congelable: false });
  assert.equal(preparationEcrite('   ', recettes), null);
  assert.equal(cleDe({ label: 'ÉPLUCHER  les pommes' }), 'n:eplucher les pommes');
});

test('quantité : la virgule compte, un mot se refuse', () => {
  assert.deepEqual(['2,5', '3', ' 0.125 ', ',5', '2,', '', '2 bacs', '-1'].map(lireQuantite), [2.5, 3, 0.125, 0.5, 2, null, undefined, undefined]);
  assert.deepEqual([2.5, 3, null, 0].map(ecrireQuantite), ['2,5', '3', '', '0']);
});

const liste = (id, dateService, itemsCount = 0, itemsFaits = 0, createdAt = id) => ({ id, nom: `Liste ${id}`, dateService, itemsCount, itemsFaits, createdAt });

test('la liste du jour : la dernière créée qui n\'est pas finie', () => {
  assert.equal(listeDuJour([liste('1', '2026-12-24', 4, 4), liste('2', '2026-12-24', 3, 1), liste('3', '2026-12-25')], '2026-12-24').id, '2');
  assert.equal(listeDuJour([liste('1', '2026-12-24', 3, 1), liste('2', '2026-12-24', 4, 4)], '2026-12-24').id, '1');
  assert.equal(listeDuJour([liste('1', '2026-12-24', 4, 4)], '2026-12-24').id, '1');
  assert.equal(listeDuJour([liste('1', null)], '2026-12-24'), null);
});

test('dès 21 h, on remplit la liste du lendemain', () => {
  assert.equal(jourARemplir('a', 'b', 20 * 60 + 59), 'a');
  assert.equal(jourARemplir('a', 'b', 21 * 60), 'b');
});

test('aujourd\'hui et demain ; un jour à plusieurs listes les nomme', () => {
  const jours = ['2026-12-24', '2026-12-25'];
  const provisoire = (jour) => ({ id: `p-${jour}`, nom: 'Mise en place', dateService: jour });
  const lues = (listes) => listesARemplir(listes, jours, provisoire).map((c) => [c.id, c.label.join('')]);
  assert.deepEqual(lues([]), [['p-2026-12-24', "Aujourd'hui"], ['p-2026-12-25', 'Demain']]);
  const trois = [liste('1', '2026-12-24'), liste('2', '2026-12-24'), liste('3', '2026-12-25T00:00:00')];
  assert.deepEqual(lues(trois), [['1', 'Liste 1'], ['2', 'Liste 2'], ['3', 'Demain']]);
  assert.deepEqual(lues([...trois, liste('4', '2026-12-25')]).slice(2), [['3', 'Demain, Liste 3'], ['4', 'Demain, Liste 4']]);
});

test('accueil : le jour et la suite, sans date, puis ce qui reste de la semaine', () => {
  const { enCours, passees } = rangerListes([
    liste('hier-finie', '2026-12-23', 3, 3), liste('hier-reste', '2026-12-23', 3, 1), liste('vieille', '2026-12-10', 3, 1),
    liste('sans', null), liste('demain', '2026-12-25'), liste('jour', '2026-12-24', 2, 2), liste('hier-vide', '2026-12-23'),
  ], '2026-12-24', '2026-12-17');
  assert.deepEqual(enCours.map((l) => l.id), ['jour', 'demain', 'sans', 'hier-reste']);
  assert.deepEqual(passees.map((l) => l.id), ['hier-finie', 'hier-vide', 'vieille']);
});
