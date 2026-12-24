// node --test : gestes de la commande (gestes.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireLignes } from './lireLigne.js';
import {
  appliquer, corriger, ecrire, ligneEnCours, parRayon, pasDe, prendre, produitDe, produitEcrit,
  retirer, toucher, uniteDe, vider,
} from './gestes.js';

const oignon = { cle: 'nom:oignons jaunes', nom: 'Oignons jaunes', rayon: 'Fruits & légumes' };
const persil = { cle: 'nom:persil plat', nom: 'Persil plat', rayon: 'Herbes & fleurs' };
const CONNUS = { 'oignons': oignon, 'oignons jaunes': oignon, persil };
const trouver = (nom) => CONNUS[nom.toLowerCase()] || produitEcrit(nom);
const joue = (lignes, texte) => appliquer(lignes, ecrire(lignes, 'e1', lireLignes(texte), trouver).changements);
const vue = (lignes) => lignes.filter(l => l.coche).map(l => [l.nom, l.quantite, l.unite]);

test('toucher : un de plus à chaque fois, dans l\'unité du rayon', () => {
  let lignes = appliquer([], toucher([], 'e1', oignon));
  assert.deepEqual(vue(lignes), [['Oignons jaunes', 1, 'kg']]);
  lignes = appliquer(lignes, toucher(lignes, 'e1', oignon));
  assert.deepEqual(vue(lignes), [['Oignons jaunes', 2, 'kg']]);
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].source, 'auto');
  assert.equal(lignes[0].etablissementId, 'e1');
});

test('un de moins jusqu\'à zéro : le produit sort, son unité reste', () => {
  let lignes = appliquer([], [prendre([], 'e1', oignon, { quantite: 1, unite: 'cageot' })]);
  lignes = appliquer(lignes, toucher(lignes, 'e1', oignon, -1));
  assert.deepEqual(vue(lignes), []);
  assert.equal(lignes[0].quantite, null);
  lignes = appliquer(lignes, toucher(lignes, 'e1', oignon));
  assert.deepEqual(vue(lignes), [['Oignons jaunes', 1, 'cageot']]);
});

test('une ancienne ligne ne rend ni sa quantité ni l\'unité de la recette', () => {
  const ancienne = { id: 'x', cle: 'prod:12|g', nom: 'oignons jaunes', categorie: 'Fruits & légumes', unite: 'g', quantite: 7, coche: false, source: 'auto', ordre: 0 };
  const lignes = appliquer([ancienne], toucher([ancienne], 'e1', oignon));
  assert.deepEqual(vue(lignes), [['oignons jaunes', 1, 'kg']]);
  assert.equal(lignes.length, 1);
});

test('écrire : neuf, remplacé, déjà là', () => {
  let lignes = joue([], '5 kg oignons, 2 bottes persil, 3 papier sulfurisé');
  assert.deepEqual(vue(lignes), [['Oignons jaunes', 5, 'kg'], ['Persil plat', 2, 'botte'], ['Papier sulfurisé', 3, 'pièce']]);
  assert.equal(ligneEnCours(lignes, produitEcrit('papier sulfurisé')).source, 'manual');
  const suite = ecrire(lignes, 'e1', lireLignes('8 kg oignons, persil, 2 bottes persil'), trouver);
  assert.deepEqual(suite.faits.map(f => f.quoi), ['remplace', 'deja', 'neuf']);
  assert.equal(suite.faits[0].avant.quantite, 5);
  lignes = appliquer(lignes, suite.changements);
  assert.deepEqual(vue(lignes)[0], ['Oignons jaunes', 8, 'kg']);
  // Sans unité écrite, celle que la commande porte déjà.
  assert.deepEqual(vue(joue(lignes, '4 oignons'))[0], ['Oignons jaunes', 4, 'kg']);
});

test('le même produit deux fois sur une ligne : une seule ligne', () => {
  assert.deepEqual(vue(joue([], '5 kg oignons, 6 kg oignons')), [['Oignons jaunes', 6, 'kg']]);
});

test('annuler remet les lignes d\'avant', () => {
  const avant = joue([], '5 kg oignons');
  const changements = ecrire(avant, 'e1', lireLignes('8 kg oignons, 1 sel'), trouver).changements;
  const apres = appliquer(avant, changements);
  const retour = changements.map(c => ({ id: c.id, apres: avant.find(l => l.id === c.id) || null }));
  assert.deepEqual(appliquer(apres, retour), avant);
});

test('corriger : la quantité, puis le produit', () => {
  let lignes = joue([], '5 kg oignons, 1 sel');
  const ligne = ligneEnCours(lignes, oignon);
  assert.deepEqual(corriger(lignes, 'e1', ligne, '5 kg Oignons jaunes', trouver), []);
  lignes = appliquer(lignes, corriger(lignes, 'e1', ligne, '3 cartons oignon jaune', trouver));
  assert.deepEqual(vue(lignes)[0], ['Oignons jaunes', 3, 'carton']);
  lignes = appliquer(lignes, corriger(lignes, 'e1', ligneEnCours(lignes, oignon), '2 bottes de persil', trouver));
  assert.equal(ligneEnCours(lignes, oignon), null);
  assert.deepEqual([ligneEnCours(lignes, persil).quantite, ligneEnCours(lignes, persil).ordre], [2, ligne.ordre]);
  assert.equal(corriger(lignes, 'e1', ligneEnCours(lignes, persil), '4 kg', trouver), null);
});

test('retirer un produit ajouté à la main l\'efface, vider le garde pour la fois suivante', () => {
  const lignes = joue([], '2 papier sulfurisé, 5 kg oignons');
  assert.deepEqual(retirer(lignes, produitEcrit('Papier sulfurisé')).map(c => c.apres), [null]);
  const vides = appliquer(lignes, vider(lignes));
  assert.equal(vides.length, 2);
  assert.deepEqual(vue(vides), []);
  assert.deepEqual(vue(joue(vides, '1 papier sulfurisé')), [['Papier sulfurisé', 1, 'pièce']]);
});

test('l\'ordre d\'écriture reste, le rangement par rayon aussi', () => {
  const lignes = joue([], '5 kg oignons, 2 bottes persil');
  assert.deepEqual(lignes.map(l => l.ordre), [1, 2]);
  assert.deepEqual(parRayon(lignes).map(r => [r.categorie, r.items.length]), [['Fruits & légumes', 1], ['Herbes & fleurs', 1]]);
});

test('unités : anciennes lignes à la pièce, grammes par cent', () => {
  assert.equal(uniteDe({ unite: 'pcs' }), 'pièce');
  assert.equal(uniteDe({ unite: '' }), 'pièce');
  assert.equal(uniteDe({ unite: 'botte' }), 'botte');
  assert.equal(pasDe('g'), 100);
  assert.equal(pasDe('kg'), 1);
  assert.equal(produitDe({ cle: 'a', nom: 'Sel', source: 'manual', categorie: 'Autres' }).manuel, true);
});
