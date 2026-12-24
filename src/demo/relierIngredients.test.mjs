// node --test : relier un ingrédient à un produit dans la démo, même contrat
// que recettes_relier_ingredients en base (migrations 20261122b et
// 20261222_relier_ingredients_allergenes) : la ligne prend le produit, la fiche
// reçoit ses allergènes, sans en perdre ni en doubler un.
import test from 'node:test';
import assert from 'node:assert/strict';
import { executerRpc } from './rpc.js';

function maison(allergenesFiche, allergenesProduit) {
  const db = {
    profiles: [{ id: 'chef', role: 'resp_cuisine' }],
    produits: [{ id: 'p-creme', etablissement_id: 'etab', nom: 'Crème', allergenes: allergenesProduit }],
    recettes: [
      { id: 'r-1', etablissement_id: 'etab', allergenes_ids: allergenesFiche, ingredients: [{ id: 'i-1', nom: 'crème', needsReview: true }, { id: 'i-2', nom: 'sel' }] },
      { id: 'r-2', etablissement_id: 'etab', allergenes_ids: ['gluten'], ingredients: [{ id: 'i-3', nom: 'farine' }] },
      { id: 'r-3', etablissement_id: 'autre', allergenes_ids: [], ingredients: [{ id: 'i-4', nom: 'crème' }] },
    ],
  };
  const ctx = { db, uid: 'chef', maj(_table, ligne, valeurs) { Object.assign(ligne, valeurs); } };
  const relier = (liens) => executerRpc(ctx, 'recettes_relier_ingredients', { p_produit_id: 'p-creme', p_liens: liens });
  return { db, relier };
}

test('la fiche reliée reçoit les allergènes du produit et garde les siens', () => {
  const { db, relier } = maison(['oeufs', 'lactose'], ['lactose', 'soja', 'soja']);
  assert.deepEqual(relier([{ recette_id: 'r-1', ingredient_id: 'i-1' }]), { relies: 1, attendus: 1 });
  assert.deepEqual(db.recettes[0].allergenes_ids, ['oeufs', 'lactose', 'soja']);
  assert.deepEqual(db.recettes[0].ingredients, [{ id: 'i-1', nom: 'crème', produitId: 'p-creme' }, { id: 'i-2', nom: 'sel' }]);
});

test('une fiche sans ligne reliée, ou d\'une autre maison, ne change pas', () => {
  const { db, relier } = maison(null, ['lactose']);
  assert.equal(relier([{ recette_id: 'r-2', ingredient_id: 'absent' }, { recette_id: 'r-3', ingredient_id: 'i-4' }]).relies, 0);
  assert.deepEqual(db.recettes.map((r) => r.allergenes_ids), [null, ['gluten'], []]);
});

test('un produit sans allergène ne change pas ceux de la fiche', () => {
  const { db, relier } = maison(null, null);
  relier([{ recette_id: 'r-1', ingredient_id: 'i-1' }]);
  assert.deepEqual(db.recettes[0].allergenes_ids, []);
});

test('une ligne renommée depuis la lecture est laissée, sans allergène ajouté', () => {
  const { db, relier } = maison(['oeufs'], ['lactose']);
  assert.deepEqual(relier([{ recette_id: 'r-1', ingredient_id: 'i-1', nom: 'crème fraîche' }]), { relies: 0, attendus: 1 });
  assert.deepEqual(db.recettes[0].allergenes_ids, ['oeufs']);
  assert.equal(relier([{ recette_id: 'r-1', ingredient_id: 'i-1', nom: ' crème' }]).relies, 1);
});
