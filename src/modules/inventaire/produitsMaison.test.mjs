import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construireReferencesPrix, prixIngredient } from './produitsMaison.js';

const refs = () => construireReferencesPrix({
  catalogue: [
    { id: 'b1', nom: 'Basilic', uniteRef: 'pcs', prixUnitaire: 2.95 },
    { id: 'b2', nom: 'Basilic', uniteRef: 'g', prixUnitaire: 0.03 },
    { id: 'f', nom: 'Fond brun de veau', uniteRef: 'kg', prixUnitaire: 10 },
    { id: 'b', nom: 'Beurre', uniteRef: 'kg', prixUnitaire: 9 },
    { id: 'n', nom: 'Beurre de noisettes', uniteRef: 'kg', prixUnitaire: 30 },
  ],
  lignesInventaire: [],
});
const prix = (nom, unite = 'g') => prixIngredient({ nom, unite }, refs());

test("deux produits du même nom : l'unité de la ligne choisit le prix", () => {
  assert.equal(prix('Basilic').prix, 0.03);
});

test('une parenthèse, un tiret ou un deux-points ne retire pas le prix estimé', () => {
  for (const nom of ['Fond brun (veau)', 'Fond brun - veau', 'Fond brun : veau']) assert.equal(prix(nom).prix, 0.01, nom);
});

test("le beurre noisette ne prend pas le prix du beurre de noisettes", () => {
  assert.equal(prix('Beurre noisette').reference, 'Beurre');
});
