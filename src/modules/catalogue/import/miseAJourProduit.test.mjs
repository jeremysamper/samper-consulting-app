// node --test : l'import d'un fichier ne retire rien à un produit existant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memeReference, miseAJourProduit } from './miseAJourProduit.js';

const beurre = { id: 'p1', nom: 'Beurre', categorie: 'Produits laitiers', uniteRef: 'g', prixUnitaire: 0.02, prixUnitaireManuel: 0.014,
  allergenes: ['lactose'], notes: 'Seau de 5 kg', sousCategorie: 'Matières grasses', fournisseurId: 'f1', referenceFourn: '1001' };

test('ce que le fichier ne dit pas n’est pas envoyé', () => {
  const p = miseAJourProduit({ nom: 'Beurre', categorie: 'Autres', uniteRef: 'g', prixUnitaire: 0.016, conditionnement: '', referenceFourn: '', fournisseurId: null, actif: true }, beurre);
  assert.deepEqual(p, { id: 'p1', nom: 'Beurre', categorie: 'Produits laitiers', uniteRef: 'g', prixUnitaire: 0.016, actif: true });
});

test('ce que le fichier apporte remplace', () => {
  const p = miseAJourProduit({ nom: 'Beurre de cuisine', categorie: 'Crèmerie / fromages', uniteRef: 'pcs', prixUnitaire: 3, conditionnement: 'plaque', referenceFourn: '77', fournisseurId: 'f2' }, beurre);
  assert.deepEqual(p, { id: 'p1', nom: 'Beurre de cuisine', categorie: 'Crèmerie / fromages', uniteRef: 'pcs', prixUnitaire: 3, conditionnement: 'plaque', referenceFourn: '77', fournisseurId: 'f2' });
});

test('sans prix lu, ou prix verrouillé : le prix saisi et son unité restent', () => {
  for (const [importe, existant] of [
    [{ nom: 'Beurre', uniteRef: 'pcs', prixUnitaire: 0 }, beurre],
    [{ nom: 'Beurre', uniteRef: 'pcs', prixUnitaire: 3 }, { ...beurre, prixVerrouille: true }],
  ]) {
    const p = miseAJourProduit(importe, existant);
    assert.equal(p.uniteRef, 'g');
    assert.equal(p.prixUnitaireManuel, 0.014);
  }
});

test('un même numéro chez deux fournisseurs n’est pas le même produit', () => {
  assert.equal(memeReference('BEURRE CUISINE 5KG', beurre), true);
  assert.equal(memeReference('Thon à l’huile', beurre), false);
  assert.equal(memeReference('', beurre), false);
});
