// Suppression d'horaires par le serveur (lot P0-B-E3, E3-05, étape 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_SUPPRESSION_INDISPONIBLE, demandeSuppression, supprimerHoraires } from './suppressionHoraires.js';

const pont = (repondre) => {
  const appels = [];
  return { appels, db: { async planningSupprimer(a) { appels.push(a); return repondre(a); } } };
};

test('demande : chaque horaire une fois, avec la version lue par l\'écran', () => {
  assert.deepEqual(
    demandeSuppression([{ id: 'a', majLe: '2026-12-04T10:00:00.123456+00:00' }, { id: 'b' }, { id: 'a', majLe: 'autre' }, null, { id: '' }]),
    [{ id: 'a', maj: '2026-12-04T10:00:00.123456+00:00' }, { id: 'b', maj: null }],
  );
});

test('rien à supprimer : aucun appel au serveur', async () => {
  const { appels, db } = pont(() => { throw new Error('appel inattendu'); });
  assert.deepEqual(await supprimerHoraires(db, { etablissementId: 'm', horaires: [] }), { supprimes: [], ignores: 0 });
  assert.equal(appels.length, 0);
});

test('une seule écriture pour toute la sélection, maison et versions transmises', async () => {
  const { appels, db } = pont(() => ({ supprimes: ['a'], ignores: 1 }));
  const r = await supprimerHoraires(db, { etablissementId: 'm', horaires: [{ id: 'a', majLe: 'v1' }, { id: 'x' }] });
  assert.deepEqual(r, { supprimes: ['a'], ignores: 1 });
  assert.deepEqual(appels, [{ etablissementId: 'm', horaires: [{ id: 'a', maj: 'v1' }, { id: 'x', maj: null }] }]);
});

test('fonction absente de la base : rien n\'est effacé, la raison est dite, aucun repli sur la suppression directe', async () => {
  for (const code of ['PGRST202', '42883']) {
    const db = {
      async planningSupprimer() { throw Object.assign(new Error('Could not find the function'), { code }); },
      async deleteShifts() { throw new Error('repli interdit'); },
      async deleteShift() { throw new Error('repli interdit'); },
    };
    await assert.rejects(
      supprimerHoraires(db, { etablissementId: 'm', horaires: [{ id: 'a' }] }),
      (err) => err.message === MESSAGE_SUPPRESSION_INDISPONIBLE && err.details === 'PLANNING_INDISPONIBLE' && err.code === code,
    );
  }
});

test('refus de la base : rendu tel quel, code stable compris', async () => {
  const refus = Object.assign(new Error('Un horaire a changé depuis que vous l\'avez ouvert : relisez le planning avant de le supprimer.'), { code: '40001', details: 'PLANNING_APERCU_PERIME' });
  const { db } = pont(() => { throw refus; });
  await assert.rejects(supprimerHoraires(db, { etablissementId: 'm', horaires: [{ id: 'a', majLe: 'v0' }] }), (err) => err === refus);
});

test('réponse incomplète : lue prudemment', async () => {
  const { db } = pont(() => null);
  assert.deepEqual(await supprimerHoraires(db, { etablissementId: 'm', horaires: [{ id: 'a' }] }), { supprimes: [], ignores: 0 });
});
