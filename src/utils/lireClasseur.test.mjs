import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { decoderTexte, lireClasseur } from './lireClasseur.js';

const lignes = (wb) => XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
const latin = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

test('un CSV en UTF-8 sans marque garde ses accents', () => {
  const wb = lireClasseur(XLSX, new TextEncoder().encode('Recette;Ingrédient\nVelouté;Crème').buffer);
  assert.deepEqual(lignes(wb), [['Recette', 'Ingrédient'], ['Velouté', 'Crème']]);
});

test('un CSV en UTF-8 avec sa marque ne la laisse pas dans la première colonne', () => {
  const wb = lireClasseur(XLSX, new TextEncoder().encode('\uFEFFRecette;Quantité\nVelouté;2'));
  assert.equal(lignes(wb)[0][0], 'Recette');
});

test('un CSV enregistré par Excel sous Windows garde ses accents', () => {
  const wb = lireClasseur(XLSX, latin('Recette;Ingrédient\nVelouté;Crème'));
  assert.deepEqual(lignes(wb)[1], ['Velouté', 'Crème']);
});

test('un vrai classeur s\'ouvre comme avant', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Nom', 'Prix'], ['Crème brûlée', 12.5]]), 'Desserts');
  for (const bookType of ['xlsx', 'biff8']) {
    const octets = XLSX.write(wb, { type: 'array', bookType });
    const lu = lireClasseur(XLSX, octets);
    assert.equal(lu.SheetNames[0], 'Desserts');
    assert.deepEqual(lignes(lu)[1], ['Crème brûlée', 12.5]);
  }
});

test('un texte illisible en UTF-8 se lit en Windows-1252', () => {
  assert.equal(decoderTexte(latin('Pâté')), 'Pâté');
});
