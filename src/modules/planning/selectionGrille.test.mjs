import test from 'node:test';
import assert from 'node:assert/strict';
import { basculerLot, basculerTout, etatDuLot, lotsDeLaGrille } from './selectionGrille.js';
import { actionsSelection } from './actionsSelection.js';

const JOURS = ['2026-12-21', '2026-12-22'];
const h = (id, userId, date) => ({ id, userId, date });
const HORAIRES = [
  h('a1', 'tom', '2026-12-21'), h('a2', 'tom', '2026-12-22'), h('a3', 'tom', '2026-12-28'),
  h('b1', 'ines', '2026-12-21'),
];
const liste = (set) => [...set].sort();

test('lots : par personne et par jour, les jours affichés seulement', () => {
  const lots = lotsDeLaGrille(HORAIRES, JOURS);
  assert.deepEqual(lots.tous, ['a1', 'a2', 'b1']);
  assert.deepEqual(lots.parPersonne, { tom: ['a1', 'a2'], ines: ['b1'] });
  assert.deepEqual(lots.parJour, { '2026-12-21': ['a1', 'b1'], '2026-12-22': ['a2'] });
});

test('état : aucun, une partie, tout ; un lot vide n\'est jamais pris', () => {
  assert.equal(etatDuLot(new Set(), ['a1', 'a2']), 'aucun');
  assert.equal(etatDuLot(new Set(['a1']), ['a1', 'a2']), 'partie');
  assert.equal(etatDuLot(new Set(['a1', 'a2', 'z']), ['a1', 'a2']), 'tout');
  assert.equal(etatDuLot(new Set(['a1']), []), 'aucun');
});

test('un lot pris en partie se complète, puis se rend, sans toucher au reste', () => {
  const depart = new Set(['a1', 'ailleurs']);
  const complet = basculerLot(depart, ['a1', 'a2']);
  assert.deepEqual(liste(complet), ['a1', 'a2', 'ailleurs']);
  assert.deepEqual(liste(basculerLot(complet, ['a1', 'a2'])), ['ailleurs']);
  assert.deepEqual(liste(depart), ['a1', 'ailleurs'], 'la sélection de départ ne change pas');
  assert.deepEqual(liste(basculerLot(depart, [])), ['a1', 'ailleurs']);
});

test('tout sélectionner ajoute l\'écran ; tout désélectionner vide la sélection', () => {
  const tout = basculerTout(new Set(['ailleurs']), ['a1', 'a2']);
  assert.deepEqual(liste(tout), ['a1', 'a2', 'ailleurs']);
  assert.deepEqual(liste(basculerTout(tout, ['a1', 'a2'])), []);
  assert.deepEqual(liste(basculerTout(new Set(['a1']), [])), ['a1'], 'un écran vide ne vide rien');
});

// Le défaut du 24.12.2026 : avec « Cuisine » affichée, « Tout sélectionner »
// prenait aussi la salle, que « Supprimer » effaçait sans qu'on l'ait vue.
const ecran = (plus) => {
  let choisis = new Set();
  const actions = () => actionsSelection({
    joursGrille: JOURS, mobileDate: JOURS[0], planningVisible: HORAIRES,
    selectedIds: choisis, setSelectedIds: (f) => { choisis = typeof f === 'function' ? f(choisis) : f; },
    quitterModes: () => {}, setBulkDeleting: () => {}, setPlanning: () => {}, setShowBulkDeleteConfirm: () => {},
    legacySB: null, ...plus,
  });
  return { actions, choisis: () => liste(choisis) };
};

test('tout sélectionner ne prend que la catégorie affichée, à l\'ordinateur', () => {
  const cuisine = HORAIRES.filter((s) => s.userId === 'tom');
  const e = ecran({ isMobile: false, shiftsGrille: cuisine, passeFiltre: () => true });
  e.actions().toggleSelectAllVisible();
  assert.deepEqual(e.choisis(), ['a1', 'a2']);
  assert.equal(e.actions().allVisibleSelected, true);
  e.actions().toggleSelectAllVisible();
  assert.deepEqual(e.choisis(), []);
});

test('tout sélectionner ne prend que la catégorie et le jour affichés, au téléphone', () => {
  const e = ecran({ isMobile: true, shiftsGrille: [], passeFiltre: (id) => id === 'ines' });
  e.actions().toggleSelectAllVisible();
  assert.deepEqual(e.choisis(), ['b1']);
});
