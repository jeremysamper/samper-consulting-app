import test from 'node:test';
import assert from 'node:assert/strict';
import { natureDuCode, tauxEnVigueur } from './tauxTva.js';
import { TAUX } from './casDevis.fixture.mjs';

const taux = (code, date) => tauxEnVigueur(TAUX, code, date)?.taux ?? null;

test('tauxEnVigueur : bornes comprises, période ouverte, changement au 01.01.2024', () => {
  assert.equal(taux('CH-NORMAL', '2018-01-01'), 7.7);
  assert.equal(taux('CH-NORMAL', '2023-12-31'), 7.7);
  assert.equal(taux('CH-NORMAL', '2024-01-01'), 8.1);
  assert.equal(taux('CH-REDUIT', '2023-06-30'), 2.5);
  assert.equal(taux('CH-HEBERGEMENT', '2031-02-28'), 3.8);
  assert.equal(taux('CH-EXCLU', '2026-12-01'), 0);
  assert.equal(tauxEnVigueur(TAUX, 'CH-EXONERE', '2026-12-01').nature, 'exonere');
});

test('tauxEnVigueur : un horodatage se lit par son jour', () => {
  assert.equal(taux('CH-NORMAL', '2023-12-31T23:30:00Z'), 7.7);
});

test('tauxEnVigueur : jamais de taux deviné', () => {
  assert.equal(tauxEnVigueur(TAUX, 'CH-NORMAL', '2017-12-31'), null, 'avant toute période');
  assert.equal(tauxEnVigueur(TAUX, 'XX-INCONNU', '2026-12-01'), null, 'code inconnu');
  assert.equal(tauxEnVigueur(TAUX, 'CH-NORMAL', ''), null, 'sans date');
  assert.equal(tauxEnVigueur(TAUX, 'CH-NORMAL', '01.12.2026'), null, 'date illisible');
  assert.equal(tauxEnVigueur(null, 'CH-NORMAL', '2026-12-01'), null, 'liste absente');
  assert.equal(tauxEnVigueur(TAUX, null, '2026-12-01'), null, 'code absent');
});

test('tauxEnVigueur : deux périodes qui se recouvrent, la plus récente l\'emporte', () => {
  const liste = [
    { code: 'CH-NORMAL', taux: 8.1, nature: 'imposable', valableDu: '2024-01-01', valableAu: null },
    { code: 'CH-NORMAL', taux: 8.5, nature: 'imposable', valableDu: '2030-01-01', valableAu: null },
  ];
  assert.equal(tauxEnVigueur(liste, 'CH-NORMAL', '2029-12-31').taux, 8.1);
  assert.equal(tauxEnVigueur(liste, 'CH-NORMAL', '2030-01-01').taux, 8.5);
});

test('natureDuCode : la nature sans date', () => {
  assert.equal(natureDuCode(TAUX, 'CH-EXCLU'), 'exclu');
  assert.equal(natureDuCode(TAUX, 'CH-NORMAL'), 'imposable');
  assert.equal(natureDuCode(TAUX, 'XX'), null);
});
