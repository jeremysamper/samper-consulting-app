// Écritures d'une duplication (P0-B-22) : une seule écriture par geste,
// aucun repli vers l'ancien chemin. Tests purs sur un pont simulé ; la base
// locale les rejoue avec de vrais jetons (devenv/tests/planning-atomique.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MESSAGE_INDISPONIBLE, annulerDuplicationEcrite, ecrireDuplication, idOperationDe, propositionDe, raisonsAnnulation,
} from './ecrituresDuplication.js';

const plan = {
  aCreer: [{ source: 'sp-1', userId: 'u1', date: '2026-12-14', debut: '09:00', fin: '14:00', pause: 0, poste: '', typeShift: 'simple', note: '' }],
  aSupprimer: ['sp-9'],
};
const operation = { id: 'op-1', etablissementId: 'etab-1', type: 'semaines', params: { debutSource: '2026-12-07', offsets: [7], personneId: null, remplacer: true } };
const ligne = { id: 'sp-10', etablissement_id: 'etab-1', user_id: 'u1', date: '2026-12-14', debut: '09:00:00', fin: '14:00:00', updated_at: '2026-12-04T10:00:00.123456+00:00' };

function pont(reponses) {
  const appels = [];
  const suite = [...reponses];
  const repondre = async (nom, args) => {
    appels.push({ nom, args });
    const r = suite.shift();
    if (r instanceof Error) throw r;
    return r;
  };
  return {
    appels,
    planningAppliquer: (a) => repondre('appliquer', a),
    planningAnnuler: (a) => repondre('annuler', a),
    mapShiftFromDB: (r) => ({ id: r.id, majLe: r.updated_at }),
    // L'ancien chemin ne doit jamais être appelé.
    deleteShifts: () => { throw new Error('ancien chemin appelé'); },
    createShifts: () => { throw new Error('ancien chemin appelé'); },
  };
}

test('la proposition porte la source de chaque copie et la version lue de chaque horaire à effacer', () => {
  const p = propositionDe(plan, [{ id: 'sp-9', majLe: '2026-12-01T08:00:00+00:00' }]);
  assert.deepEqual(p.supprimer, [{ id: 'sp-9', maj: '2026-12-01T08:00:00+00:00' }]);
  assert.deepEqual(p.creer[0], { source: 'sp-1', userId: 'u1', date: '2026-12-14', debut: '09:00', fin: '14:00', pause: 0, poste: null, typeShift: 'simple', note: null });
  assert.equal(propositionDe(plan, []).supprimer[0].maj, null, 'sans version lue, le serveur refusera');
});

test('un id par plan : le même plan validé deux fois garde son id, un plan recalculé en prend un neuf', () => {
  const a = idOperationDe(plan);
  assert.equal(idOperationDe(plan), a);
  assert.notEqual(idOperationDe({ ...plan }), a);
  assert.match(a, /^[0-9a-f-]{36}$/);
});

test('une seule écriture : planning_appliquer, jamais effacer puis créer', async () => {
  const db = pont([{ statut: 'appliquee', rejoue: false, crees: [ligne], supprimes: ['sp-9'] }]);
  const r = await ecrireDuplication(db, { operation, plan, remplaces: [] });
  assert.equal(db.appels.length, 1);
  assert.equal(db.appels[0].nom, 'appliquer');
  assert.equal(db.appels[0].args.operationId, 'op-1');
  assert.deepEqual(r, { crees: [{ id: 'sp-10', majLe: ligne.updated_at }], supprimes: ['sp-9'], rejoue: false });
});

test('réponse perdue : un seul nouvel essai, avec le même id ; une erreur du serveur n\'est jamais rejouée', async () => {
  const db = pont([new TypeError('Failed to fetch'), { statut: 'appliquee', rejoue: true, crees: [], supprimes: [] }]);
  const r = await ecrireDuplication(db, { operation, plan });
  assert.equal(r.rejoue, true);
  assert.deepEqual(db.appels.map((a) => a.args.operationId), ['op-1', 'op-1']);

  const refus = Object.assign(new Error('Le planning a changé depuis l\'aperçu : relisez-le avant de valider.'), { code: '40001', details: 'PLANNING_APERCU_PERIME' });
  const db2 = pont([refus]);
  await assert.rejects(ecrireDuplication(db2, { operation, plan }), (e) => e.details === 'PLANNING_APERCU_PERIME');
  assert.equal(db2.appels.length, 1);

  const db3 = pont([new TypeError('Failed to fetch'), new TypeError('Failed to fetch')]);
  await assert.rejects(ecrireDuplication(db3, { operation, plan }), /fetch/);
  assert.equal(db3.appels.length, 2);
});

test('fonction absente de la base : indisponible, rien n\'est écrit, aucun repli', async () => {
  const db = pont([Object.assign(new Error('Could not find the function'), { code: 'PGRST202' })]);
  await assert.rejects(ecrireDuplication(db, { operation, plan }), (e) => e.message === MESSAGE_INDISPONIBLE && e.details === 'PLANNING_INDISPONIBLE');
  const sansFonction = { mapShiftFromDB: (r) => r };
  await assert.rejects(ecrireDuplication(sansFonction, { operation, plan }), (e) => e.details === 'PLANNING_INDISPONIBLE');
  await assert.rejects(annulerDuplicationEcrite(sansFonction, { operation }), (e) => e.details === 'PLANNING_INDISPONIBLE');
});

test('même id rejoué après une annulation : refus, rien n\'est réécrit', async () => {
  const db = pont([{ statut: 'annulee', rejoue: true, crees: [], supprimes: ['sp-9'] }]);
  await assert.rejects(ecrireDuplication(db, { operation, plan }), (e) => e.details === 'PLANNING_OPERATION_ID_REUTILISE');
});

test('opération incomplète : refus avant tout appel', async () => {
  const db = pont([]);
  await assert.rejects(ecrireDuplication(db, { operation: { ...operation, etablissementId: '' }, plan }));
  await assert.rejects(annulerDuplicationEcrite(db, { operation: {} }), (e) => e.details === 'PLANNING_ANNULATION_REFUSEE');
  assert.equal(db.appels.length, 0);
});

test('annulation par la trace du serveur, et ses raisons de refus en phrases', async () => {
  const db = pont([{ statut: 'annulee', rejoue: false, retires: ['sp-10'], remis: [ligne] }]);
  const r = await annulerDuplicationEcrite(db, { operation });
  assert.deepEqual(db.appels, [{ nom: 'annuler', args: { operationId: 'op-1' } }]);
  assert.deepEqual(r.retires, ['sp-10']);
  assert.deepEqual(raisonsAnnulation({ hint: 'modifie,pointe,inconnue' }), ['une copie a été modifiée', 'une copie a été pointée']);
  assert.deepEqual(raisonsAnnulation(null), []);
});
