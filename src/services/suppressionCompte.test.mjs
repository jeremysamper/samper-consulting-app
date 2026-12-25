import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFIL_SEUL, supprimerCompte } from './suppressionCompte.js';

const http = (status, corps) => ({ name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code', context: { status, text: async () => (typeof corps === 'string' ? corps : JSON.stringify(corps)) } });

// Un client qui compte les suppressions directes de profil.
function client(reponse, lignes = [{ id: 'x' }]) {
  const directes = [];
  return {
    directes,
    functions: { invoke: async () => { if (reponse instanceof Error) throw reponse; return reponse; } },
    from: () => ({ delete: () => ({ eq: (_, id) => ({ select: async () => { directes.push(id); return { data: lignes, error: null }; } }) }) }),
  };
}

test('un refus de la fonction est rendu tel quel, le profil n’est pas effacé', async () => {
  for (const [statut, phrase] of [[403, 'Vous ne pouvez pas supprimer un compte consultant.'], [409, 'Ce compte reste lié à des réservations.'], [500, 'Nous n’avons pas pu supprimer ce profil.']]) {
    const c = client({ data: null, error: http(statut, { error: phrase }) });
    await assert.rejects(supprimerCompte(c, 'a'), { message: phrase });
    assert.deepEqual(c.directes, []);
  }
});

test('un accès refusé sans phrase n’efface rien non plus', async () => {
  for (const statut of [401, 403]) {
    const c = client({ data: null, error: http(statut, 'pas du JSON') });
    await assert.rejects(supprimerCompte(c, 'a'));
    assert.deepEqual(c.directes, []);
  }
});

test('une fonction absente ou injoignable laisse le repli', async () => {
  const absente = { data: null, error: http(404, { code: 'NOT_FOUND', message: 'Requested function was not found' }) };
  const reseau = { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function', context: new Error('x') } };
  for (const r of [absente, reseau, new Error('coupé')]) {
    const c = client(r);
    assert.equal((await supprimerCompte(c, 'a')).method, 'db_fallback');
    assert.deepEqual(c.directes, ['a']);
  }
  await assert.rejects(supprimerCompte(client(reseau, []), 'a'), /pas été supprimé/);
});

test('un profil déjà parti n’est pas effacé deux fois', async () => {
  const c = client({ data: null, error: http(500, { error: 'Profil supprimé.', profile_deleted: true, auth_deleted: false }) });
  assert.deepEqual(await supprimerCompte(c, 'a'), { success: true, method: 'db_fallback', message: PROFIL_SEUL });
  assert.deepEqual(c.directes, []);
});

test('une réussite rend la réponse de la fonction', async () => {
  const c = client({ data: { success: true, method: 'edge' }, error: null });
  assert.deepEqual(await supprimerCompte(c, 'a'), { success: true, method: 'edge' });
  assert.deepEqual(c.directes, []);
});
