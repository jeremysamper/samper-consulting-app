import test from 'node:test';
import assert from 'node:assert/strict';
import { choixImportXlsx, FORMATS_IMPORT_XLSX } from './importXlsx.js';

test('choixImportXlsx : inventaire validé et import qui fusionnerait, le message passe avant le sélecteur', () => {
  assert.equal(choixImportXlsx({ estValide: true, format: 'fusion' }), 'message');
  assert.equal(choixImportXlsx({ estValide: true }), 'message', 'format inconnu à l\'entrée : fusion par défaut');
});

test('choixImportXlsx : classeur Samper (multi-feuilles), il crée un inventaire neuf, le sélecteur s\'ouvre même validé', () => {
  assert.equal(choixImportXlsx({ estValide: true, format: 'multi-feuilles' }), 'selecteur');
});

test('choixImportXlsx : inventaire en cours ou aucun inventaire, le sélecteur s\'ouvre', () => {
  assert.equal(choixImportXlsx({ estValide: false, format: 'fusion' }), 'selecteur');
  assert.equal(choixImportXlsx({ estValide: false, format: 'multi-feuilles' }), 'selecteur');
  assert.equal(choixImportXlsx(), 'selecteur');
});

test('FORMATS_IMPORT_XLSX : les deux formats connus', () => {
  assert.deepEqual(FORMATS_IMPORT_XLSX, ['fusion', 'multi-feuilles']);
});
