// Service du catalogue des devis (lot 4b, D6) : tests purs, node --test.
// Le client Supabase est simulé ; src/services/supabase.js n'est jamais chargé.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TABLE_CATALOGUE, TABLE_CATEGORIES, creerServiceCatalogue, messageErreur, prestationVersLigne,
} from './devisCatalogue.js';
import { PRESTATIONS_DEPART } from '../modules/groupes/devis/catalogueDepart.js';

// Client simulé : chaque requête note ce qu'elle fait et rend la réponse que
// `repondre(appel)` donne.
function clientSimule(repondre) {
  const appels = [];
  const client = {
    from(table) {
      const appel = { table, op: 'select', valeurs: null, filtres: [] };
      appels.push(appel);
      const requete = {
        select() { return requete; },
        insert(v) { appel.op = 'insert'; appel.valeurs = v; return requete; },
        update(v) { appel.op = 'update'; appel.valeurs = v; return requete; },
        eq(col, val) { appel.filtres.push([col, val]); return requete; },
        single() { appel.single = true; return requete; },
        then(resoudre, rejeter) { return Promise.resolve(repondre(appel)).then(resoudre, rejeter); },
      };
      return requete;
    },
  };
  return { client, appels };
}

const ligneCat = (id, nom, ordre, extra = {}) => ({ id, etablissement_id: 'e1', famille: 'boissons', nom, tva_code_defaut: null, ordre, actif: true, ...extra });

test('lecture stricte : une lecture en échec rend une erreur, jamais une liste vide', async () => {
  const { client } = clientSimule(() => ({ data: null, error: { code: 'PGRST301', message: 'boom' } }));
  const svc = creerServiceCatalogue(() => client);
  const r = await svc.listerCategories('e1');
  assert.equal(r.data, null);
  assert.ok(r.error);
  const tout = await svc.lireCatalogue('e1');
  assert.equal(tout.data, null);
  assert.ok(tout.error);
});

test('lecture stricte : une exception du client est une erreur, une réponse illisible aussi', async () => {
  const svc = creerServiceCatalogue(() => { throw new Error('hors ligne'); });
  assert.equal((await svc.listerPrestations('e1')).data, null);
  const { client } = clientSimule(() => ({ data: 'illisible', error: null }));
  const r = await creerServiceCatalogue(() => client).listerModeles('e1');
  assert.equal(r.data, null);
  assert.ok(r.error);
});

test('lecture : une liste vide est une vraie réponse ; tri par ordre puis par nom ; filtre par établissement', async () => {
  const { client, appels } = clientSimule((a) => (a.table === TABLE_CATEGORIES
    ? { data: [ligneCat('b', 'Vins', 2), ligneCat('a', 'Boissons', 2), ligneCat('c', 'Repas', 1, { tva_code_defaut: 'CH-NORMAL' })], error: null }
    : { data: [], error: null }));
  const svc = creerServiceCatalogue(() => client);
  const r = await svc.lireCatalogue('e1');
  assert.equal(r.error, null);
  assert.deepEqual(r.data.categories.map((c) => c.nom), ['Repas', 'Boissons', 'Vins']);
  assert.equal(r.data.categories[0].tvaCodeDefaut, 'CH-NORMAL');
  assert.deepEqual(r.data.prestations, []);
  assert.deepEqual(r.data.modeles, []);
  appels.forEach((a) => assert.deepEqual(a.filtres, [['etablissement_id', 'e1']]));
});

test('écriture : une unité hors de la liste fermée est refusée avant tout appel', async () => {
  const { client, appels } = clientSimule(() => ({ data: [], error: null }));
  const svc = creerServiceCatalogue(() => client);
  const r = await svc.creerPrestation('e1', { nom: 'Bouquet', unite: 'botte' });
  assert.equal(r.data, null);
  assert.match(r.error, /unité/);
  const r2 = await svc.creerPrestation('e1', { nom: 'Bouquet', unite: 'piece', quantiteLien: 'invites' });
  assert.match(r2.error, /lien/);
  assert.equal(appels.length, 0);
});

test('écriture : une taxe ou un débours ne garde jamais de code de TVA', () => {
  assert.equal(prestationVersLigne({ genre: 'taxe', tvaCode: 'CH-EXCLU' }).tva_code, null);
  assert.equal(prestationVersLigne({ genre: 'prestation', tvaCode: 'CH-NORMAL' }).tva_code, 'CH-NORMAL');
  assert.equal(prestationVersLigne({ prixIndicatif: '' }).prix_indicatif, null);
  assert.equal(prestationVersLigne({ prixIndicatif: "1'250,50" }).prix_indicatif, 1250.5);
});

test('écriture : une mise à jour que la RLS filtre (aucune ligne rendue) est une erreur de droits', async () => {
  const { client } = clientSimule(() => ({ data: [], error: null }));
  const r = await creerServiceCatalogue(() => client).activerPrestation('p1', false);
  assert.equal(r.data, null);
  assert.match(r.error, /droits/);
});

test('messageErreur : catégorie qui sert, code de TVA inconnu, droits', () => {
  assert.match(messageErreur({ code: '23503' }), /désactivez/);
  assert.equal(messageErreur({ code: '23514', message: 'Code de TVA inconnu : XX' }), 'Code de TVA inconnu : XX');
  assert.match(messageErreur({ code: '23514', message: 'new row violates check constraint' }), /n’a pas été acceptée/);
  assert.match(messageErreur({ code: '42501', message: 'row-level security' }), /droits/);
});

test('catalogue de départ : catégories reprises, manquantes créées, prestations sans prix ni taux', async () => {
  let n = 0;
  const { client, appels } = clientSimule((a) => {
    if (a.op !== 'insert') return { data: [], error: null };
    return { data: a.valeurs.map((v) => ({ ...v, id: `id-${(n += 1)}` })), error: null };
  });
  const svc = creerServiceCatalogue(() => client);
  const r = await svc.creerCatalogueDepart('e1', [{ id: 'deja', famille: 'boissons', nom: 'Boissons', ordre: 3 }]);
  assert.equal(r.error, null);
  const insCat = appels.find((a) => a.table === TABLE_CATEGORIES);
  assert.equal(insCat.valeurs.length, 4);
  assert.ok(insCat.valeurs.every((c) => c.tva_code_defaut === null && c.etablissement_id === 'e1'));
  const insPre = appels.find((a) => a.table === TABLE_CATALOGUE);
  assert.equal(insPre.valeurs.length, PRESTATIONS_DEPART.length);
  assert.ok(insPre.valeurs.every((p) => p.prix_indicatif === null && p.tva_code === null && p.categorie_id));
  const boissons = PRESTATIONS_DEPART.filter((p) => p.categorie === 'boissons').length;
  assert.equal(insPre.valeurs.filter((p) => p.categorie_id === 'deja').length, boissons);
});
