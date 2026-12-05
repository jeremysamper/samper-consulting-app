// Durée des liens signés du bucket documents (P0-B-23, décision L-C-3).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { DUREE_LIEN_APERCU, DUREE_LIEN_TELECHARGEMENT, dureeLienDocument } from './dureesLiens.js';

test('téléchargement : une minute ; aperçu : une heure', () => {
  assert.equal(DUREE_LIEN_TELECHARGEMENT, 60);
  assert.equal(DUREE_LIEN_APERCU, 3600);
  assert.equal(dureeLienDocument({ download: 'facture.pdf' }), 60);
  assert.equal(dureeLienDocument({ download: null }), 3600);
  assert.equal(dureeLienDocument(), 3600);
});

test('le pont legacySupabase demande ces durées pour le bucket documents, jamais une durée écrite en dur, et aucun lien d\'envoi signé', () => {
  const source = fs.readFileSync(new URL('./legacySupabase.js', import.meta.url), 'utf8');
  const appels = source.match(/from\('documents'\)\.createSigned\w+\([^)]*\)/g) || [];
  assert.equal(appels.length, 2, `deux liens signés de lecture attendus : ${appels.join(' | ')}`);
  assert.match(source, /from\('documents'\)\.createSignedUrl\(storagePath, dureeLienDocument\(\{ download \}\), opts\)/, 'getFileURL : durée selon l\'usage');
  assert.match(source, /from\('documents'\)\.createSignedUrls\(chemins, DUREE_LIEN_APERCU\)/, 'pièces d\'un achat : durée d\'aperçu');
  assert.doesNotMatch(source, /createSignedUploadUrl/, 'aucun lien d\'envoi signé');
});
