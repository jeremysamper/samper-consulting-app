import test from 'node:test';
import assert from 'node:assert/strict';
import { estSaisonnier, heuresContractuelles } from './gardesPlanning.js';

test('la semaine de 43,5 heures dit un établissement saisonnier', () => {
  assert.equal(heuresContractuelles({ ccntHeuresSemaine: 45 }), 45);
  assert.equal(estSaisonnier({ ccntHeuresSemaine: 43.5 }), true);
  assert.equal(estSaisonnier({ type: 'saisonnier' }), true);
  assert.equal(estSaisonnier({ ccntHeuresSemaine: 42 }), false);
  assert.equal(estSaisonnier(null), false);
});
