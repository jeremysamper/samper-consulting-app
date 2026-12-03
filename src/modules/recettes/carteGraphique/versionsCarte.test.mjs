// Lancer : node --test src/modules/recettes/carteGraphique/versionsCarte.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cleTraduction, versionsEnOrdre, languesAjoutables, versionFrancaise, adresseVersion, textesDesPlats, lotsATraduire,
} from './versionsCarte.js';

test('clé d\'une traduction : les quatre blancs de bord de btrim, rien d\'autre', () => {
  assert.equal(cleTraduction('  Filet de bœuf \n'), 'Filet de bœuf');
  assert.equal(cleTraduction('\tSoupe\r\n'), 'Soupe');
  assert.equal(cleTraduction(' Soupe '), ' Soupe ');
  assert.equal(cleTraduction(null), '');
});

test('la clé suit le btrim de carte_publique dans la migration', () => {
  const sql = readFileSync(new URL('../../../../supabase/migrations/20261203_carte_qr_langues_stats.sql', import.meta.url), 'utf8');
  assert.match(sql, /md5\(btrim\(p\.nom, E' \\t\\r\\n'\)\)/);
  assert.match(sql, /md5\(btrim\(p\.description, E' \\t\\r\\n'\)\)/);
});

test('versions dans l\'ordre des langues, langues encore libres', () => {
  const v = [{ id: 'b', langue: 'de' }, { id: 'a', langue: 'fr' }, { id: 'c', langue: 'en' }];
  assert.deepEqual(versionsEnOrdre(v).map((x) => x.id), ['a', 'c', 'b']);
  assert.deepEqual(languesAjoutables(v), ['it', 'es', 'pt']);
  assert.deepEqual(languesAjoutables([{ id: 'a' }]), ['en', 'de', 'it', 'es', 'pt']);
  assert.equal(versionFrancaise(v).id, 'a');
  assert.equal(versionFrancaise([{ id: 'z', langue: 'en' }]).id, 'z');
  assert.equal(versionFrancaise([]), null);
});

test('adresse d\'une version : la langue en suffixe, 40 signes au plus', () => {
  assert.equal(adresseVersion('woodland-automne', 'en'), 'woodland-automne-en');
  assert.equal(adresseVersion('woodland-automne', 'fr'), 'woodland-automne');
  const longue = 'a'.repeat(39);
  assert.equal(adresseVersion(longue, 'de').length, 40);
  assert.ok(adresseVersion(longue, 'de').endsWith('-de'));
  assert.equal(adresseVersion(`${'a'.repeat(36)}-bb`, 'it'), `${'a'.repeat(36)}-it`);
});

test('textes des plats : nom et description, chacun une fois, plats retirés exclus', () => {
  const t = textesDesPlats([
    { id: 'p1', nom: ' Soupe ', description: 'Légumes du jour.' },
    { id: 'p2', nom: 'Soupe', description: '' },
    { id: 'p3', nom: 'Tarte', description: null, actif: false },
    { id: 'p4', nom: 'Rösti', description: '  ' },
  ]);
  assert.deepEqual(t, [
    { platId: 'p1', champ: 'nom', source: 'Soupe' },
    { platId: 'p1', champ: 'description', source: 'Légumes du jour.' },
    { platId: 'p4', champ: 'nom', source: 'Rösti' },
  ]);
});

test('lots de 40 textes au plus, sans doublon', () => {
  const sources = Array.from({ length: 95 }, (_, i) => `t${i}`);
  assert.deepEqual(lotsATraduire([...sources, 't1', '']).map((l) => l.length), [40, 40, 15]);
});
