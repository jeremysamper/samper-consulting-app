import test from 'node:test';
import assert from 'node:assert/strict';
import { loadGlossary, lookupGlossary } from './glossary.js';

await Promise.all(['es', 'de', 'it', 'pt'].map(loadGlossary));

test('un verbe et un participe perdent leur majuscule avec leur source', () => {
  assert.equal(lookupGlossary('supprimer', 'en'), 'delete');
  assert.equal(lookupGlossary('supprimer', 'de'), 'löschen');
  assert.equal(lookupGlossary('supprimer', 'es'), 'eliminar');
  assert.equal(lookupGlossary('Supprimer', 'de'), 'Löschen');
});

test('un nom allemand garde sa majuscule, où qu\'il soit', () => {
  assert.equal(lookupGlossary('factures', 'de'), 'Rechnungen');
  assert.equal(lookupGlossary('absence de', 'de'), 'Abwesenheit von');
  assert.equal(lookupGlossary('sans photo', 'de'), 'ohne Foto');
  assert.equal(lookupGlossary('dernier pointage', 'de'), 'letzte Stempelung');
  assert.equal(lookupGlossary('factures', 'en'), 'invoices');
});

test('un sigle garde ses majuscules', () => {
  assert.equal(lookupGlossary('tva', 'en'), 'VAT');
  assert.equal(lookupGlossary('tva', 'es'), 'IVA');
  assert.equal(lookupGlossary('tva', 'de'), 'MWST');
});

test('tout en majuscules reste tout en majuscules', () => {
  assert.equal(lookupGlossary('SUPPRIMER', 'en'), 'DELETE');
  assert.equal(lookupGlossary('SUPPRIMER…', 'de'), 'LÖSCHEN…');
});
