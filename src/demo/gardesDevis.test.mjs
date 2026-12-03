// Garde de l'ancien bundle imitée par la démo (lot 1a des devis) : les cas de
// l'essai à blanc de la migration 20261202_devis_moteur_tva, côté démo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REFUS_ANCIEN_BUNDLE, memeJson, refusDevisAncienBundle } from './gardesDevis.js';
import { executer } from './postgrest.js';

const lignes = [{ id: 'e1', libelle: 'Essai', quantite: 2, prixUnitaire: 50, tvaTaux: 8.1 }];
const autres = [{ id: 'e1', libelle: 'Essai', quantite: 3, prixUnitaire: 50, tvaTaux: 8.1 }];
const v1 = { id: 'dv-v1', statut: 'envoye', lignes, contenu: null };
const v2 = { id: 'dv-v2', statut: 'envoye', lignes, contenu: { v: 2, blocs: [] } };

test('égalité au sens de jsonb : ordre des clés libre, ordre des tableaux compté, absent = NULL', () => {
  assert.ok(memeJson({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }));
  assert.ok(!memeJson([1, 2], [2, 1]));
  assert.ok(memeJson(undefined, null));
  assert.ok(!memeJson(null, {}));
});

test('devis sans contenu, lignes modifiées : passe', () => {
  assert.equal(refusDevisAncienBundle({ ...v1, lignes: autres }, v1), null);
});

test('devis v2, lignes modifiées sans contenu : refusé', () => {
  assert.equal(refusDevisAncienBundle({ ...v2, lignes: autres, titre: 'Ancien bundle' }, v2), REFUS_ANCIEN_BUNDLE);
});

test('devis v2, lignes réenregistrées à l\'identique (clés dans un autre ordre) : passe', () => {
  const memes = lignes.map((l) => ({ tvaTaux: l.tvaTaux, prixUnitaire: l.prixUnitaire, quantite: l.quantite, libelle: l.libelle, id: l.id }));
  assert.equal(refusDevisAncienBundle({ ...v2, lignes: memes, titre: 'Titre changé' }, v2), null);
});

test('devis v2, lignes et contenu modifiés ensemble : passe ; contenu retiré : passe', () => {
  assert.equal(refusDevisAncienBundle({ ...v2, lignes: autres, contenu: { v: 2, blocs: [], essai: 'c4' } }, v2), null);
  assert.equal(refusDevisAncienBundle({ ...v2, lignes: autres, contenu: null }, v2), null);
});

test('devis v2, statut seul ou notes seules : passe ; insertion : passe', () => {
  assert.equal(refusDevisAncienBundle({ ...v2, statut: 'refuse' }, v2), null);
  assert.equal(refusDevisAncienBundle({ ...v2, notes: 'note libre' }, v2), null);
  assert.equal(refusDevisAncienBundle({ ...v2, lignes: autres }, null), null);
});

test('dans le PostgREST simulé, un refus ne laisse aucune ligne modifiée', () => {
  const db = { groupe_devis: [structuredClone(v2)] };
  const garde = (type, table, nouvelle, ancienne) => {
    const refus = table === 'groupe_devis' && type === 'UPDATE' ? refusDevisAncienBundle(nouvelle, ancienne) : null;
    if (refus) throw Object.assign(new Error(refus), { code: '42501' });
  };
  const req = (corps) => ({
    methode: 'PATCH', table: 'groupe_devis', params: new URLSearchParams('id=eq.dv-v2'),
    entetes: new Headers({ Prefer: 'return=representation' }), corps,
  });
  assert.throws(() => executer(db, req({ lignes: autres, titre: 'Ancien bundle' }), { garde }), (e) => e.code === '42501' && e.message === REFUS_ANCIEN_BUNDLE);
  assert.deepEqual(db.groupe_devis[0], v2);
  const r = executer(db, req({ statut: 'refuse' }), { garde });
  assert.equal(r.status, 200);
  assert.equal(db.groupe_devis[0].statut, 'refuse');
});
