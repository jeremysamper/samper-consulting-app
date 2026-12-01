// Service des taux de TVA (lot 1a des devis) : tests purs, node --test.
// Le client Supabase est simulé ; src/services/supabase.js n'est jamais chargé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COLONNES_TAUX, DUREE_CACHE_TAUX_MS, TABLE_TAUX, creerListerTaux, listerTaux, tauxDepuisLigne,
} from './tva.js';
import { TVA_TAUX } from '../demo/donnees/tvaTaux.js';

// Client simulé : note chaque lecture et rend la réponse suivante de la file.
function clientSimule(reponses) {
  const appels = [];
  const client = {
    from(table) {
      const appel = { table, colonnes: null, ordres: [] };
      appels.push(appel);
      const reponse = reponses.length > 1 ? reponses.shift() : reponses[0];
      const requete = {
        select(colonnes) { appel.colonnes = colonnes; return requete; },
        order(colonne) { appel.ordres.push(colonne); return requete; },
        then(resoudre, rejeter) {
          const r = typeof reponse === 'function' ? reponse() : reponse;
          return Promise.resolve(r).then(resoudre, rejeter);
        },
      };
      return requete;
    },
  };
  return { client, appels };
}

const ok = (data) => ({ data, error: null });
const ATTENDU = [
  { code: 'CH-EXCLU', pays: 'CH', libelle: 'Exclu du champ de la TVA', taux: 0, nature: 'exclu', valableDu: '2018-01-01', valableAu: null },
  { code: 'CH-EXONERE', pays: 'CH', libelle: 'Exonéré', taux: 0, nature: 'exonere', valableDu: '2018-01-01', valableAu: null },
];

test('une ligne de la base devient un taux au format du contrat (camelCase, taux en nombre)', () => {
  const t = tauxDepuisLigne({ id: 'x', pays: 'CH', code: 'CH-NORMAL', libelle: 'Taux normal', taux: '8.10', nature: 'imposable', valable_du: '2024-01-01' });
  assert.deepEqual(t, { code: 'CH-NORMAL', pays: 'CH', libelle: 'Taux normal', taux: 8.1, nature: 'imposable', valableDu: '2024-01-01', valableAu: null });
  assert.equal(typeof t.taux, 'number');
  assert.ok(Object.isFrozen(t));
});

test('listerTaux lit tva_taux, colonnes nommées, triées par code puis date de début', async () => {
  const { client, appels } = clientSimule([ok([
    { code: 'CH-EXCLU', pays: 'CH', libelle: 'Exclu du champ de la TVA', taux: 0, nature: 'exclu', valable_du: '2018-01-01', valable_au: null },
    { code: 'CH-EXONERE', pays: 'CH', libelle: 'Exonéré', taux: 0, nature: 'exonere', valable_du: '2018-01-01', valable_au: null },
  ])]);
  const lister = creerListerTaux(() => client);
  const taux = await lister();
  assert.deepEqual(taux, ATTENDU);
  assert.equal(appels.length, 1);
  assert.equal(appels[0].table, TABLE_TAUX);
  assert.equal(appels[0].colonnes, COLONNES_TAUX);
  assert.deepEqual(appels[0].ordres, ['code', 'valable_du']);
  assert.ok(Object.isFrozen(taux), 'liste partagée entre appelants : gelée');
});

test('deux appels pendant la même lecture n\'en font qu\'une', async () => {
  let liberer;
  const enAttente = new Promise((r) => { liberer = r; });
  const { client, appels } = clientSimule([() => enAttente]);
  const lister = creerListerTaux(() => client);
  const a = lister();
  const b = lister();
  liberer(ok(TVA_TAUX));
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(appels.length, 1);
  assert.equal(ra, rb);
  assert.equal(ra.length, 8);
});

test('cache court : relu après la durée, pas avant ; oublier() force la relecture', async () => {
  let t = 1000;
  const { client, appels } = clientSimule([ok(TVA_TAUX)]);
  const lister = creerListerTaux(() => client, { maintenant: () => t });
  await lister();
  t += DUREE_CACHE_TAUX_MS - 1;
  await lister();
  assert.equal(appels.length, 1);
  t += 1;
  await lister();
  assert.equal(appels.length, 2);
  lister.oublier();
  await lister();
  assert.equal(appels.length, 3);
});

test('une lecture en échec rejette avec l\'erreur et n\'est pas gardée en cache', async () => {
  const panne = { message: 'JWT expired', code: 'PGRST301' };
  const { client, appels } = clientSimule([{ data: null, error: panne }, ok(TVA_TAUX)]);
  const lister = creerListerTaux(() => client);
  await assert.rejects(lister(), (e) => e === panne);
  const taux = await lister();
  assert.equal(taux.length, 8);
  assert.equal(appels.length, 2);
});

test('jamais une liste vide : une réponse vide ou nulle rejette', async () => {
  for (const data of [[], null, undefined]) {
    const { client } = clientSimule([ok(data)]);
    const lister = creerListerTaux(() => client);
    await assert.rejects(lister(), (e) => e.code === 'tva_vide' && /introuvables/.test(e.message));
  }
});

test('un client qui ne se charge pas rejette aussi, sans cache', async () => {
  let essais = 0;
  const { client } = clientSimule([ok(TVA_TAUX)]);
  const lister = creerListerTaux(() => { essais += 1; if (essais === 1) throw new Error('module absent'); return client; });
  await assert.rejects(lister(), /module absent/);
  assert.equal((await lister()).length, 8);
});

test('listerTaux est prêt sans charger le client du navigateur', () => {
  assert.equal(typeof listerTaux, 'function');
  assert.equal(typeof listerTaux.oublier, 'function');
});

// ── Données de départ : migration, démo et contrat disent la même chose ─────

function lignesDeLaMigration() {
  const sql = readFileSync(new URL('../../supabase/migrations/20261202_devis_moteur_tva.sql', import.meta.url), 'utf8');
  const debut = sql.indexOf('insert into public.tva_taux');
  const bloc = sql.slice(debut, sql.indexOf('on conflict', debut));
  const motif = /\('([A-Z]{2})',\s*'([^']+)',\s*'([^']+)',\s*([\d.]+),\s*'([a-z]+)',\s*'(\d{4}-\d{2}-\d{2})',\s*(null|'\d{4}-\d{2}-\d{2}')\)/g;
  return [...bloc.matchAll(motif)].map((m) => ({
    pays: m[1], code: m[2], libelle: m[3], taux: Number(m[4]), nature: m[5], valable_du: m[6],
    valable_au: m[7] === 'null' ? null : m[7].slice(1, -1),
  }));
}

test('la démo sert exactement les taux de la migration', () => {
  const migration = lignesDeLaMigration();
  assert.equal(migration.length, 8);
  const sansId = TVA_TAUX.map(({ id, ...reste }) => reste);
  assert.deepEqual(sansId, migration);
  assert.equal(new Set(TVA_TAUX.map((t) => t.id)).size, TVA_TAUX.length);
});

test('données de départ du contrat : codes, natures et taux par période', () => {
  const taux = lignesDeLaMigration().map(tauxDepuisLigne);
  assert.deepEqual([...new Set(taux.map((t) => t.code))].sort(), ['CH-EXCLU', 'CH-EXONERE', 'CH-HEBERGEMENT', 'CH-NORMAL', 'CH-REDUIT']);
  for (const t of taux) assert.ok(['imposable', 'exonere', 'exclu'].includes(t.nature), t.code);
  const a = (code, du) => taux.find((t) => t.code === code && t.valableDu === du);
  for (const [code, avant, depuis] of [['CH-NORMAL', 7.7, 8.1], ['CH-REDUIT', 2.5, 2.6], ['CH-HEBERGEMENT', 3.7, 3.8]]) {
    assert.deepEqual([a(code, '2018-01-01').taux, a(code, '2018-01-01').valableAu], [avant, '2023-12-31'], code);
    assert.deepEqual([a(code, '2024-01-01').taux, a(code, '2024-01-01').valableAu], [depuis, null], code);
    assert.equal(a(code, '2024-01-01').nature, 'imposable');
  }
  assert.deepEqual([a('CH-EXONERE', '2018-01-01').taux, a('CH-EXONERE', '2018-01-01').nature], [0, 'exonere']);
  assert.deepEqual([a('CH-EXCLU', '2018-01-01').taux, a('CH-EXCLU', '2018-01-01').nature], [0, 'exclu']);
  // Un code n'a jamais deux périodes qui se chevauchent.
  for (const code of new Set(taux.map((t) => t.code))) {
    const p = taux.filter((t) => t.code === code).sort((x, y) => x.valableDu.localeCompare(y.valableDu));
    for (let i = 1; i < p.length; i += 1) assert.ok(p[i - 1].valableAu && p[i - 1].valableAu < p[i].valableDu, code);
  }
});
