// node --test : dictionnaire des phrases fixes de la carte publique (lot 4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGUES, NOMS_LANGUES, TEXTES, ALLERGENES_LANGUES, CODES_COMMANDE, textes, libelleAllergene } from './langues.js';
import { ALLERGENES } from '../utils/allergenes.js';
import { MESSAGES_COMMANDE } from '../commande/messages.js';
import { splitAffixes } from '../i18n/affixes.js';
import { UI_GLOSSARY } from '../i18n/glossary.js';
import { UI_GLOSSARY_DE } from '../i18n/glossaryDe.js';
import { UI_GLOSSARY_IT } from '../i18n/glossaryIt.js';
import { UI_GLOSSARY_ES } from '../i18n/glossaryEs.js';
import { UI_GLOSSARY_PT } from '../i18n/glossaryPt.js';

const GLOSSAIRES = { en: UI_GLOSSARY, de: UI_GLOSSARY_DE, it: UI_GLOSSARY_IT, es: UI_GLOSSARY_ES, pt: UI_GLOSSARY_PT };
const coeur = (s) => splitAffixes(String(s)).core;

// Toutes les feuilles d'un objet de phrases : [chemin, valeur].
function feuilles(o, chemin = []) {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? feuilles(v, [...chemin, k]) : [[[...chemin, k].join('.'), v]]));
}

test('six langues, les mêmes que la contrainte de la base', () => {
  assert.deepEqual(LANGUES, ['fr', 'en', 'de', 'it', 'es', 'pt']);
  assert.deepEqual(Object.keys(TEXTES).sort(), [...LANGUES].sort());
  assert.deepEqual(Object.keys(NOMS_LANGUES).sort(), [...LANGUES].sort());
  const sql = readFileSync(new URL('../../supabase/migrations/20261203_carte_qr_langues_stats.sql', import.meta.url), 'utf8');
  const liste = /check \(langue in \(([^)]*)\)\)/.exec(sql);
  assert.ok(liste, 'contrainte de langue trouvée dans la migration');
  assert.deepEqual(liste[1].split(',').map((s) => s.trim().replace(/'/g, '')), LANGUES);
});

test('chaque langue a toutes les phrases du français, du même type, jamais vides', () => {
  const fr = new Map(feuilles(TEXTES.fr));
  for (const l of LANGUES) {
    const autre = new Map(feuilles(TEXTES[l]));
    assert.deepEqual([...autre.keys()].sort(), [...fr.keys()].sort(), `clés de ${l}`);
    for (const [cle, v] of autre) {
      assert.equal(typeof v, typeof fr.get(cle), `${l}.${cle} : type`);
      if (typeof v === 'string') assert.ok(v.trim(), `${l}.${cle} vide`);
    }
  }
});

test('les phrases à trous gardent ce qu\'on leur donne', () => {
  for (const l of LANGUES) {
    const t = TEXTES[l];
    assert.match(t.zone('Gratin', true, 2), /Gratin.*2/, l);
    assert.match(t.pageCarte(3), /3/, l);
    assert.match(t.merci('Claire', 'table 7'.replace('table', t.table)), /Claire.*7/, l);
    assert.doesNotMatch(t.merci('Claire', ''), /undefined|null/, l);
    assert.match(t.aPayer(t.articles(2), '18.00'), /18\.00 CHF/, l);
    assert.match(t.articles(1), /^1 /, l);
    assert.match(t.gestes.serveur.question('x 7'), /x 7/, l);
    assert.doesNotMatch(t.gestes.addition.question(''), /undefined|null/, l);
    assert.match(t.retirer('Gratin'), /Gratin/, l);
  }
});

test('messages de la commande : le français est celui de la page de commande', () => {
  for (const c of CODES_COMMANDE) assert.equal(TEXTES.fr.commande[c], MESSAGES_COMMANDE[c], c);
});

test('allergènes : chaque allergène du référentiel dans chaque langue', () => {
  const ids = ALLERGENES.map((a) => a.id);
  assert.deepEqual(Object.keys(ALLERGENES_LANGUES).sort(), [...ids].sort());
  for (const id of ids) {
    assert.equal(libelleAllergene(id, 'fr'), ALLERGENES.find((a) => a.id === id).label);
    for (const l of LANGUES.filter((x) => x !== 'fr')) assert.ok(ALLERGENES_LANGUES[id][l], `${id} en ${l}`);
  }
  assert.equal(libelleAllergene('noix de pécan', 'en'), 'noix de pécan');
  assert.equal(libelleAllergene('lactose', 'de'), 'Milch');
});

test('alignement : une phrase connue des glossaires de l\'app s\'y traduit de la même façon', () => {
  const ecarts = [];
  let comparees = 0;
  const fr = feuilles(TEXTES.fr).filter(([, v]) => typeof v === 'string');
  for (const l of Object.keys(GLOSSAIRES)) {
    const index = new Map(Object.entries(GLOSSAIRES[l]).map(([k, v]) => [coeur(k), v]));
    const trad = new Map(feuilles(TEXTES[l]));
    for (const [cle, v] of fr) {
      if (!index.has(coeur(v))) continue;
      comparees += 1;
      if (coeur(trad.get(cle)) !== coeur(index.get(coeur(v)))) ecarts.push(`${l}.${cle} : « ${trad.get(cle)} » contre « ${index.get(coeur(v))} »`);
    }
    for (const a of ALLERGENES) {
      if (!index.has(coeur(a.label))) continue;
      if (coeur(ALLERGENES_LANGUES[a.id][l]) !== coeur(index.get(coeur(a.label)))) {
        ecarts.push(`${l}.${a.id} : « ${ALLERGENES_LANGUES[a.id][l]} » contre « ${index.get(coeur(a.label))} »`);
      }
    }
  }
  assert.deepEqual(ecarts, []);
  // Le contrôle porte vraiment : une vingtaine de phrases par langue.
  assert.ok(comparees >= 50, `${comparees} phrases comparées`);
});

test('charte : ni tiret long, ni demi-cadratin, ni point médian', () => {
  const tout = LANGUES.flatMap((l) => feuilles(TEXTES[l]).map(([, v]) => (typeof v === 'function' ? v('A', 'B', 'C') : v)));
  const allerg = Object.values(ALLERGENES_LANGUES).flatMap((o) => Object.values(o));
  for (const s of [...tout, ...allerg]) assert.doesNotMatch(String(s), /[\u2014\u2013\u00B7]/, s);
});

test('langue inconnue : le français', () => {
  assert.equal(textes('xx'), TEXTES.fr);
  assert.equal(textes('de').table, 'Tisch');
});
