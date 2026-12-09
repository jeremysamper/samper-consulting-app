// node --test : dans les tableaux denses des Statistiques, le food cost porte
// le mot de son niveau et, sous le tableau, la base de son calcul (etats.js).
// Le seuil reste celui de niveauFoodCost (src/utils/chiffrage.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_FOOD_COST, motFoodCost, niveauFoodCost } from '../../../utils/chiffrage.js';
import { loadGlossary, lookupGlossary } from '../../../i18n/glossary.js';
import { PHRASE_MARGES } from '../../comptabilite/serieMarges.js';
import { familleChiffrage, familleMarges, motRapportFoodCost } from './etats.js';

test('mot du niveau sur un rapport : mêmes seuils que niveauFoodCost', () => {
  for (const fc of [0, 9.4, 29.9, 30, 33.7, 34.99, 35, 36.6, 120]) {
    assert.deepEqual(motRapportFoodCost(fc / 100), { texte: motFoodCost(fc), ton: niveauFoodCost(fc) }, `food cost ${fc}`);
  }
  assert.equal(motRapportFoodCost(null), null);
  assert.equal(motRapportFoodCost(undefined), null);
  assert.equal(motRapportFoodCost(NaN), null);
});

test('seules les trois mesures de food cost portent un mot et une note', () => {
  const mesures = [...familleMarges.mesures, ...familleChiffrage.mesures];
  assert.deepEqual(mesures.filter((m) => m.mot).map((m) => m.id), ['marges.carte_food_cost', 'marges.fiche_food_cost', 'chiffrage.food_cost']);
  mesures.forEach((m) => assert.equal(!!m.mot, !!m.note, m.id));
  const note = (id) => mesures.find((m) => m.id === id).note;
  assert.equal(note('marges.carte_food_cost'), PHRASE_MARGES);
  assert.equal(note('marges.fiche_food_cost'), BASE_FOOD_COST);
  assert.equal(note('chiffrage.food_cost'), BASE_FOOD_COST);
});

test('les mots et les phrases du food cost sont aux cinq glossaires', async () => {
  // L'espagnol, l'allemand, l'italien et le portugais se chargent à la demande, comme dans l'app.
  await Promise.all([loadGlossary('es'), loadGlossary('de'), loadGlossary('it'), loadGlossary('pt')]);
  const textes = [motFoodCost(10), motFoodCost(32), motFoodCost(40), BASE_FOOD_COST, PHRASE_MARGES];
  assert.equal(new Set(textes).size, 5);
  const manquants = [];
  textes.forEach((t) => ['en', 'es', 'de', 'it', 'pt'].forEach((langue) => {
    if (!lookupGlossary(t, langue)) manquants.push(`${langue}: ${t}`);
  }));
  assert.deepEqual(manquants, []);
});
