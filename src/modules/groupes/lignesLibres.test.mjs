// node --test : demandes spéciales du choix du client (lignes libres, choixMenu.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { choixEstVide, lignesLibresRemplies, normaliserChoix, prixLibre, tarif } from './choixMenu.js';
import { lignesDepuisGroupe } from './facturation/calculs.js';

const menu = { nom: 'Mariage n°2', prixPax: 95, lignes: [] };
const choix = {
  lignesLibres: [
    { id: 'a', libelle: 'Bouteille de champagne à table', prix: '12,50', parPersonne: true },
    { id: 'b', libelle: "Gâteau d'anniversaire", prix: '80', parPersonne: false },
    { id: 'c', libelle: '', prix: '' },
  ],
};

test('prix tapé : virgule, point, vide, négatif', () => {
  assert.equal(prixLibre('12,5'), 12.5);
  assert.equal(prixLibre('12.'), 12);
  assert.equal(prixLibre(''), null);
  assert.equal(prixLibre('-10'), -10);
  assert.equal(prixLibre('abc'), null);
});

test('normalisation : prix en nombre, par personne par défaut, ligne vide écartée', () => {
  const c = normaliserChoix({ lignesLibres: [{ id: 'x', libelle: 'Vin', prix: '7,5' }] });
  assert.deepEqual(c.lignesLibres, [{ id: 'x', libelle: 'Vin', prix: 7.5, parPersonne: true }]);
  assert.deepEqual(lignesLibresRemplies(choix).map((l) => l.id), ['a', 'b']);
  assert.deepEqual(normaliserChoix({}).lignesLibres, []);
});

test('une demande spéciale ne coche aucun plat', () => {
  assert.equal(choixEstVide(choix), true);
});

test('tarif : par personne au total par personne, au total à part', () => {
  const t = tarif({ menu, rubriques: [], choix, menus: [] });
  assert.equal(t.parPersonne, 107.5);
  assert.deepEqual(t.lignes.map((l) => l.label), ['Menu Mariage n°2', 'Bouteille de champagne à table']);
  assert.deepEqual(t.forfaits, [{ label: "Gâteau d'anniversaire", prix: 80, libre: true }]);
});

test('devis depuis le groupe : une ligne par personne, une ligne au montant', () => {
  const groupe = { typeGroupe: 'mariage', menuNumero: 2, nbPax: 40, choix };
  const lignes = lignesDepuisGroupe({ groupe, menu, complements: null, menus: [] });
  const champagne = lignes.find((l) => l.libelle === 'Bouteille de champagne à table');
  const gateau = lignes.find((l) => l.libelle === "Gâteau d'anniversaire");
  assert.equal(champagne.quantite, 40);
  assert.equal(Number(champagne.prixUnitaire), 12.5);
  assert.equal(gateau.quantite, 1);
  assert.equal(Number(gateau.prixUnitaire), 80);
});
