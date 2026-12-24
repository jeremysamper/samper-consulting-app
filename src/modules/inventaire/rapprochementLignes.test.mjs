// node --test : une ligne de facture en capitales rejoint le produit en dés, pas
// le produit entier (achatsLogic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construireContexteRapprochement, rapprocherLigneDoc } from './achatsLogic.js';
import { normalizeName } from '../../services/recipeProductMatching.js';
import { construireReferencesPrix, prixIngredient, suggererRecette } from './produitsMaison.js';

const rapproche = (libelle, ...noms) => rapprocherLigneDoc({ libelle }, construireContexteRapprochement({
  produits: noms.map(nom => ({ cle: normalizeName(nom), nom, unite: 'kg' })), documents: [], aliasCatalogue: [], catalogue: [],
}));

test('« EN DES » et « DES DE » sans accent', () => {
  for (const [libelle, attendu, ...noms] of [
    ['TOMATES EN DES 2.5 KG', 'Tomates en dés', 'Tomates'],
    ['BETTERAVES ROUGES EN DES BIO 2.5 KG', 'Betteraves rouges en dés', 'Betteraves rouges'],
    ['DES DE JAMBON CH 2 KG', 'Dés de jambon', 'Jambon'],
    ['TOMATES PELEES EN DES 6 x 2.5 KG', 'Tomates pelées en dés', 'Tomates', 'Tomates en dés'],
  ]) {
    const r = rapproche(libelle, ...noms, attendu);
    assert.equal(r.mode, 'auto', libelle);
    assert.equal(r.produit.nom, attendu, libelle);
  }
});

test('une fiche reconnue à quelques mots se confirme', () => {
  const s = suggererRecette({ produit: 'Mayonnaise (maison)' }, [{ id: 'r', nom: "Mayonnaise à l'estragon" }]);
  assert.equal(s.recette.id, 'r');
  assert.equal(s.sure, false);
});

test('le beurre noisette prend le prix du beurre, pas celui du beurre de noisettes', () => {
  const refs = construireReferencesPrix({ lignesInventaire: [], catalogue: [
    { id: 'n', nom: 'Beurre de noisettes', uniteRef: 'kg', prixUnitaire: 30 }, { id: 'b', nom: 'Beurre', uniteRef: 'kg', prixUnitaire: 14 },
  ] });
  const p = prixIngredient({ nom: 'Beurre noisette', unite: 'g', quantite: 100 }, refs);
  assert.equal(p.reference, 'Beurre');
  assert.equal(p.prix, 0.014);
});

test('un produit cité dans le libellé d’un autre aliment se confirme', () => {
  for (const [libelle, produit] of [
    ['LAIT DE COCO 1L', 'Lait'], ['LAIT COCO', 'Lait'], ['Jus de Pomme 50 cl', 'Pomme'], ['PUREE DE TOMATES 2.5 KG', 'Tomates'],
    ['TOMATES PUREE', 'Tomates'], ['Opalin Limonade Fleurs Sureau Bio 33 cl', 'Fleur de sureau'], ['Drops de chocolat noir 50 % Barry', 'Chocolat noir'],
    ['HUILE DE NOIX', 'Noix'], ['VINAIGRE BALSAMIQUE', 'Vinaigre'], ['BEURRE NOISETTE 1 KG', 'Beurre de noisettes'],
  ]) {
    const r = rapproche(libelle, produit);
    assert.equal(r.mode, 'ambigu', libelle);
    assert.equal(r.produit, null, libelle);
    assert.equal(r.suggestions[0].produit.nom, produit, libelle);
  }
});

test('une marque, un calibre ou une origine n’empêchent pas le lien', () => {
  for (const [libelle, produit] of [
    ['CREMO Lait entier UHT Tetra 12 x 5dl', 'Lait entier'], ['Acide citrique Dr. Oetker 5 × 5 g', 'Acide citrique'], ['Fraises IMP 500g', 'Fraise'],
    ['EMMI Burrata 6x125g', 'Burrata'], ['Clémentines a.feuilles', 'Clémentine'], ['Stocki flocons de pommes de terre Knorr', 'Flocons pomme de terre'],
    ['IRIS Nectar Abricot 25 cl', 'Iris abricot'], ['BOIRON Purée myrtille 100% 1kg', 'Purée de myrtille'], ['LAIT 1L', 'Lait'], ['LAIT BIO 1L', 'Lait'],
  ]) {
    const r = rapproche(libelle, produit);
    assert.equal(r.mode, 'auto', libelle);
    assert.equal(r.produit.nom, produit, libelle);
  }
  assert.equal(rapproche('LAIT DE COCO 1L', 'Lait', 'Lait de coco').produit.nom, 'Lait de coco');
});
