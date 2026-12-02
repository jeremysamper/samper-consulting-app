// Versions des devis imitées par la démo (lot 5a des devis) : les cas de
// l'essai à blanc de la migration 20261204_devis_versions, côté démo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REFUS_VERSIONS, TABLE_VERSIONS, figerVersion, versionnerDevis, versionsDeDepart } from './versionsDevis.js';
import { executer } from './postgrest.js';
import { totaux } from '../modules/groupes/facturation/calculs.js';

const ligne = (quantite) => [{ id: 'e1', libelle: 'Essai 5a', detail: '', quantite, prixUnitaire: 50, tvaTaux: 8.1 }];
const l1 = ligne(2);
const l2 = ligne(3);
const l3 = ligne(4);
const c1 = { v: 2, essai: '5a-1' };
const c2 = { v: 2, essai: '5a-2' };
const c3 = { v: 2, essai: '5a-3' };

// Base en mémoire et écritures passées par le PostgREST simulé, avec le même
// enchaînement que fauxSupabase.js : garde, total posé, versions figées.
function banc() {
  const db = { groupe_devis: [], [TABLE_VERSIONS]: [] };
  let n = 0;
  let minute = 0;
  const options = {
    garde: (type, table) => {
      if (table === TABLE_VERSIONS) throw Object.assign(new Error(REFUS_VERSIONS), { code: '42501' });
    },
    avantEcriture: (type, table, l, avant) => {
      if (table !== 'groupe_devis') return;
      if (l.statut === 'envoye' && !l.envoye_le) l.envoye_le = '2026-12-02T08:00:00.000Z';
      l.total = totaux(l.lignes).total;
      n += 1;
      versionnerDevis(db, type, l, avant, { id: `v-${n}`, uid: 'patron-a', maintenant: `2026-12-02T09:${String(n).padStart(2, '0')}:00.000Z` });
    },
  };
  const requete = (methode, table, corps, filtre = '') => executer(db, {
    methode, table, params: new URLSearchParams(filtre), entetes: new Headers({ Prefer: 'return=representation' }), corps,
  }, options);
  const creer = (corps) => requete('POST', 'groupe_devis', { etablissement_id: 'etab-demo', client_nom: 'Essai', ...corps }).corps[0].id;
  const maj = (id, corps) => requete('PATCH', 'groupe_devis', corps, `id=eq.${id}`);
  const renvoi = (id) => { minute += 1; return maj(id, { envoye_le: `2026-12-02T10:${String(minute).padStart(2, '0')}:00.000Z` }); };
  // « vc=N|version:statut:total,... », comme l'essai à blanc
  const etat = (id) => {
    const d = db.groupe_devis.find((x) => x.id === id);
    const v = db[TABLE_VERSIONS].filter((x) => x.devis_id === id).sort((a, b) => a.version - b.version)
      .map((x) => `${x.version}:${x.statut}:${x.total.toFixed(2)}`).join(',');
    return `vc=${d ? d.version_courante : 'absent'}|${v}`;
  };
  return { db, requete, creer, maj, renvoi, etat };
}

const t1 = totaux(l1).total.toFixed(2);
const t2 = totaux(l2).total.toFixed(2);
const t3 = totaux(l3).total.toFixed(2);

test('cycle d\'un devis : envoi, modification, renvois, acceptations, réouverture, refus', () => {
  const b = banc();
  const d = b.creer({ statut: 'brouillon', lignes: l1, contenu: c1, version_courante: 7 });
  assert.equal(b.etat(d), 'vc=1|', 'brouillon : version 1 en préparation, version forgée ignorée');
  b.maj(d, { statut: 'envoye' });
  assert.equal(b.etat(d), `vc=1|1:envoye:${t1}`, 'brouillon vers envoyé : version 1');
  const v1 = b.db[TABLE_VERSIONS][0];
  assert.deepEqual([v1.cree_par, v1.etablissement_id, v1.contenu, v1.lignes], ['patron-a', 'etab-demo', c1, l1]);
  b.maj(d, { contenu: c2, lignes: l2 });
  assert.equal(b.etat(d), `vc=2|1:envoye:${t1}`, 'modification : version 2 en préparation, aucune ligne de plus');
  b.maj(d, { notes: 'note interne', version_courante: 99 });
  assert.equal(b.etat(d), `vc=2|1:envoye:${t1}`, 'notes et version forgée : rien');
  b.renvoi(d);
  assert.equal(b.etat(d), `vc=2|1:envoye:${t1},2:envoye:${t2}`, 'renvoi : version 2');
  b.renvoi(d);
  assert.equal(b.etat(d), `vc=2|1:envoye:${t1},2:envoye:${t2}`, 'renvoi sans changement : rien');
  b.maj(d, { statut: 'accepte' });
  assert.equal(b.etat(d), `vc=2|1:envoye:${t1},2:accepte:${t2}`, 'acceptation sans changement : la version 2 passe en acceptée');
  b.maj(d, { statut: 'envoye' });
  assert.equal(b.etat(d), `vc=2|1:envoye:${t1},2:accepte:${t2}`, 'rouvrir : rien');
  b.maj(d, { contenu: c3, lignes: l3 });
  assert.equal(b.etat(d), `vc=3|1:envoye:${t1},2:accepte:${t2}`, 'modification : version 3 en préparation');
  b.maj(d, { statut: 'accepte' });
  const trois = `1:envoye:${t1},2:accepte:${t2},3:accepte:${t3}`;
  assert.equal(b.etat(d), `vc=3|${trois}`, 'acceptation après changement : version 3 acceptée');
  b.maj(d, { statut: 'envoye' });
  b.maj(d, { statut: 'accepte' });
  assert.equal(b.etat(d), `vc=3|${trois}`, 'rouvrir puis réaccepter sans changement : rien de plus');
  b.maj(d, { statut: 'envoye' });
  b.maj(d, { statut: 'refuse' });
  assert.equal(b.etat(d), `vc=3|${trois}`, 'refus : rien');
  b.maj(d, { statut: 'envoye' });
  assert.equal(b.etat(d), `vc=3|${trois}`, 'renvoi après refus sans changement : pas de doublon');
  b.maj(d, { statut: 'refuse' });
  b.maj(d, { contenu: c1, lignes: l1 });
  assert.equal(b.etat(d), `vc=4|${trois}`, 'refusé puis modifié : version 4 en préparation');
  b.maj(d, { statut: 'envoye' });
  assert.equal(b.etat(d), `vc=4|${trois},4:envoye:${t1}`, 'renvoi après refus et changement : version 4');
});

test('création directe envoyée ou acceptée : version 1 ; devis v1 sans contenu', () => {
  const b = banc();
  const e = b.creer({ statut: 'envoye', lignes: l2, contenu: c2 });
  assert.equal(b.etat(e), `vc=1|1:envoye:${t2}`);
  const f = b.creer({ statut: 'accepte', lignes: l2, contenu: c2 });
  assert.equal(b.etat(f), `vc=1|1:accepte:${t2}`);
  const g = b.creer({ statut: 'brouillon', lignes: l1 });
  b.maj(g, { statut: 'envoye' });
  b.maj(g, { lignes: l2 });
  assert.equal(b.etat(g), `vc=2|1:envoye:${t1}`);
  b.renvoi(g);
  assert.equal(b.etat(g), `vc=2|1:envoye:${t1},2:envoye:${t2}`);
});

test('écriture directe dans les versions refusée, base intacte', () => {
  const b = banc();
  const d = b.creer({ statut: 'envoye', lignes: l1, contenu: c1 });
  const avant = structuredClone(b.db[TABLE_VERSIONS]);
  const refus = (e) => e.code === '42501' && e.message === REFUS_VERSIONS;
  assert.throws(() => b.requete('POST', TABLE_VERSIONS, { devis_id: d, etablissement_id: 'etab-demo', version: 9, statut: 'envoye', lignes: [], total: 0 }), refus);
  assert.throws(() => b.requete('PATCH', TABLE_VERSIONS, { total: 0 }, `devis_id=eq.${d}`), refus);
  assert.throws(() => b.requete('DELETE', TABLE_VERSIONS, null, `devis_id=eq.${d}`), refus);
  assert.deepEqual(b.db[TABLE_VERSIONS], avant);
  assert.equal(b.requete('GET', TABLE_VERSIONS, null, `devis_id=eq.${d}`).corps.length, 1);
});

test('égalité au sens de jsonb : clés du contenu dans un autre ordre, total au centime', () => {
  const versions = [{ id: 'v1', devis_id: 'd', version: 1, statut: 'envoye', contenu: { a: 1, b: [1, 2] }, lignes: l1, total: 100 }];
  const devis = { id: 'd', statut: 'envoye', contenu: { b: [1, 2], a: 1 }, lignes: l1, total: 100.004, envoye_le: '2026-12-02T10:00:00Z' };
  const r = figerVersion('UPDATE', { ...devis, envoye_le: '2026-12-02T10:05:00Z' }, devis, versions);
  assert.deepEqual([r.versionCourante, r.ajout, r.accepter], [1, null, null]);
  // même instant écrit autrement : pas un renvoi
  const meme = figerVersion('UPDATE', { ...devis, contenu: { autre: true }, envoye_le: '2026-12-02T12:00:00+02:00' }, devis, versions);
  assert.deepEqual([meme.versionCourante, meme.ajout], [2, null]);
});

test('versions de départ : une version 1 par devis envoyé ou accepté, datée comme la reprise', () => {
  const devis = [
    { id: 'a', etablissement_id: 'e', numero: 'DEV-1', statut: 'accepte', lignes: l1, total: 100, contenu: null, envoye_le: '2026-11-01T10:00:00Z', accepte_le: '2026-11-05T10:00:00Z', accepte_par: 'p' },
    { id: 'b', etablissement_id: 'e', numero: 'DEV-2', statut: 'envoye', lignes: l2, total: 150, contenu: null, envoye_le: '2026-11-20T10:00:00Z' },
    { id: 'c', etablissement_id: 'e', numero: 'DEV-3', statut: 'brouillon', lignes: l3, total: 200, contenu: null },
    { id: 'r', etablissement_id: 'e', numero: 'DEV-4', statut: 'refuse', lignes: l3, total: 200, contenu: null },
  ];
  const v = versionsDeDepart(devis);
  assert.deepEqual(v.map((x) => [x.devis_id, x.version, x.statut, x.cree_le, x.cree_par, x.numero]), [
    ['a', 1, 'accepte', '2026-11-05T10:00:00Z', 'p', 'DEV-1'],
    ['b', 1, 'envoye', '2026-11-20T10:00:00Z', null, 'DEV-2'],
  ]);
});
