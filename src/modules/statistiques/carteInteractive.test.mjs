// Lancer : node --test src/modules/statistiques/carteInteractive.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { bornesCarte, tranchesCarte, resumeCarte, pourCent, PHRASE_INDICATIVE } from './carteInteractive.js';

test('période : les n derniers jours, aujourd\'hui compris', () => {
  assert.deepEqual(bornesCarte('7', '2026-12-03'), { debut: '2026-11-27', fin: '2026-12-03', pas: 'jour' });
  assert.deepEqual(bornesCarte('30', '2026-12-03'), { debut: '2026-11-04', fin: '2026-12-03', pas: 'semaine' });
  assert.deepEqual(bornesCarte('90', '2026-03-01'), { debut: '2025-12-02', fin: '2026-03-01', pas: 'mois' });
  assert.equal(bornesCarte('inconnue', '2026-12-03').pas, 'semaine');
});

test('tranches : jours, semaines depuis le lundi, mois', () => {
  const jours = tranchesCarte({ debut: '2026-11-27', fin: '2026-12-03', pas: 'jour' });
  assert.equal(jours.length, 7);
  assert.deepEqual(jours[0], { cle: '2026-11-27', libelle: '27.11' });
  const semaines = tranchesCarte({ debut: '2026-11-04', fin: '2026-12-03', pas: 'semaine' });
  assert.deepEqual(semaines.map((t) => t.cle), ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
  assert.equal(semaines[0].libelle, '04.11');
  assert.equal(semaines[1].libelle, '09.11');
  const mois = tranchesCarte({ debut: '2025-12-02', fin: '2026-03-01', pas: 'mois' });
  assert.deepEqual(mois.map((t) => t.libelle), ['déc.', 'janv.', 'févr.', 'mars']);
});

test('résumé : ouvertures, part des tables, fiches, plats les plus regardés, par carte', () => {
  const lignes = [
    { carte_graphique_id: 'fr', jour: '2026-12-01', type: 'ouverture', source: 'site', plat_id: null, compte: 6 },
    { carte_graphique_id: 'fr', jour: '2026-12-01', type: 'ouverture', source: 'table', plat_id: null, compte: 2 },
    { carte_graphique_id: 'en', jour: '2026-12-02', type: 'ouverture', source: 'table', plat_id: null, compte: 2 },
    { carte_graphique_id: 'fr', jour: '2026-12-01', type: 'fiche', source: 'site', plat_id: 'pl-b', compte: 3 },
    { carte_graphique_id: 'en', jour: '2026-12-02', type: 'fiche', source: 'table', plat_id: 'pl-a', compte: 3 },
    { carte_graphique_id: 'fr', jour: '2026-12-03', type: 'fiche', source: 'site', plat_id: 'pl-c', compte: 5 },
    { carte_graphique_id: 'fr', jour: '2026-11-01', type: 'ouverture', source: 'site', plat_id: null, compte: 99 },
    { carte_graphique_id: 'fr', jour: '2026-12-02', type: 'ouverture', source: 'site', plat_id: null, compte: 0 },
    { carte_graphique_id: 'fr', jour: '2026-12-02', type: 'fiche', source: 'site', plat_id: null, compte: 4 },
  ];
  const r = resumeCarte(lignes, { debut: '2026-11-27', fin: '2026-12-03', pas: 'jour' });
  assert.equal(r.ouvertures, 10);
  assert.equal(r.ouverturesTable, 4);
  assert.equal(r.partTable, 0.4);
  assert.equal(r.fiches, 11);
  assert.deepEqual(r.plats, [{ platId: 'pl-c', compte: 5 }, { platId: 'pl-a', compte: 3 }, { platId: 'pl-b', compte: 3 }]);
  assert.deepEqual(r.tranches.map((t) => t.ouvertures), [0, 0, 0, 0, 8, 2, 0]);
  assert.deepEqual(r.cartes.map((c) => [c.carteGraphiqueId, c.ouvertures, c.fiches]), [['fr', 8, 8], ['en', 2, 3]]);
});

test('résumé vide : rien d\'inventé, pas de part', () => {
  const r = resumeCarte([], { debut: '2026-11-27', fin: '2026-12-03', pas: 'jour' });
  assert.equal(r.ouvertures, 0);
  assert.equal(r.partTable, null);
  assert.equal(pourCent(r.partTable), '');
  assert.equal(pourCent(0.375), '38 %');
  assert.equal(resumeCarte(null, { debut: '2026-11-27', fin: '2026-12-03', pas: 'jour' }).plats.length, 0);
});

test('phrase indicative : charte', () => {
  assert.ok(!/[\u2014\u2013\u00B7]/.test(PHRASE_INDICATIVE));
});
