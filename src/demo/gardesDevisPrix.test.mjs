// Mode de prix imité par la démo (lot 6a des devis) : les résultats de
// groupe_lignes_total(jsonb, text) relevés en base à l'essai à blanc de la
// migration 20261205_devis_prix_ht (02.12.2026), et les refus des deux gardes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REFUS_ANCIEN_BUNDLE, REFUS_DEVIS_ACCEPTE, REFUS_FACTURE_ANNULEE, REFUS_FACTURE_EMISE, REFUS_MODE_FACTURE,
  REFUS_TAUX_MANQUANT, modePrix, refusDevisAncienBundle, refusDevisPrix, refusFacturePrix, totalLignesDemo,
} from './gardesDevis.js';
import { executer } from './postgrest.js';
import { CAS, TOTAL_BASE_PAR_CAS } from '../modules/groupes/devis/casDevis.fixture.mjs';
import { totaux } from '../modules/groupes/facturation/calculs.js';
import { genererFacturation } from './donnees/facturation.js';

// Rendus de la base sur les sept projections des cinq cas : la projection
// lue en HT (prix tels quels), et ses prix exprimés en HT par leur taux
// (round(p x 100 / (100 + t), 2), demi loin de zéro).
const BASE_HT = {
  cas1A: { projection: 1880.94, converti: 1739.87 },
  cas1B: { projection: 1897.16, converti: 1755.01 },
  cas2T: { projection: 5664.44, converti: 5240.13 },
  cas2E: { projection: 5623.94, converti: 5240.13 },
  cas3: { projection: 31717.98, converti: 29450.32 },
  cas4: { projection: 2513.33, converti: 2324.96 },
  cas5: { projection: 9666.0, converti: 9210.17 },
};

// Prix TTC exprimé en HT, au centime, demi loin de zéro (calcul exact).
function versHt(prix, taux) {
  const frac = (x) => {
    const [e, d = ''] = String(Math.abs(x)).split('.');
    return { n: BigInt(e + d) * (x < 0 ? -1n : 1n), d: 10n ** BigInt(d.length) };
  };
  const p = frac(prix); const t = frac(taux);
  const n = p.n * 10000n * t.d; const d = p.d * (100n * t.d + t.n);
  const a = n < 0n ? -n : n;
  const c = (2n * a + d) / (2n * d);
  return Number(n < 0n ? -c : c) / 100;
}

const cts = (x) => Math.round(x * 100);
const erreur = (fn) => { try { fn(); return null; } catch (e) { return `${e.code} ${e.message}`; } };

test('les sept projections : TTC égal au lot 0 et à totaux(), HT égal à la base', () => {
  for (const c of CAS) {
    const lignes = c.projection;
    assert.equal(cts(totalLignesDemo(lignes, 'ttc')), cts(TOTAL_BASE_PAR_CAS[c.id]), `${c.id} ttc`);
    assert.equal(cts(totalLignesDemo(lignes, 'ttc')), cts(totaux(lignes).total), `${c.id} ttc contre totaux()`);
    assert.equal(cts(totalLignesDemo(lignes, 'ht')), cts(BASE_HT[c.id].projection), `${c.id} ht, projection`);
    const enHt = lignes.map((l) => ({ ...l, prixUnitaire: versHt(l.prixUnitaire, l.tvaTaux) }));
    assert.equal(cts(totalLignesDemo(enHt, 'ht')), cts(BASE_HT[c.id].converti), `${c.id} ht, prix convertis`);
  }
});

test('bords relevés en base : TVA sur la somme du taux, demi loin de zéro, vide et illisible', () => {
  const l = (quantite, prixUnitaire, tvaTaux) => ({ quantite, prixUnitaire, tvaTaux });
  assert.equal(totalLignesDemo([l(1, 0.1, 8.1), l(1, 0.1, 8.1), l(1, 0.1, 8.1)], 'ht'), 0.32);
  assert.equal(totalLignesDemo([l(1, 0.1, 8.1), l(1, 0.2, 8.10)], 'ht'), 0.32);
  assert.equal(totalLignesDemo([l(1, 0.5, 3)], 'ht'), 0.52);
  assert.equal(totalLignesDemo([l(1, -0.5, 3)], 'ht'), -0.52);
  assert.equal(totalLignesDemo([l(3, 0.335, 0)], 'ht'), 1.01);
  assert.equal(totalLignesDemo([l(3, 0.335, 0)], 'ttc'), 1.01);
  assert.equal(totalLignesDemo([l(-3, 0.335, 0)], 'ttc'), -1.01);
  assert.equal(totalLignesDemo([], 'ht'), 0);
  assert.equal(totalLignesDemo({}, 'ht'), 0);
  assert.equal(totalLignesDemo(null, 'ttc'), 0);
  assert.equal(totalLignesDemo([l('2', 10, 8.1)], 'ht'), 0);
  assert.equal(totalLignesDemo([{ quantite: 1, prixUnitaire: 10 }], 'ttc'), 10);
  const lht = [l(10, 60, 8.1), l(2, 150, 3.8), l(2, 3, 0)];
  assert.deepEqual([totalLignesDemo(lht, 'ht'), totalLignesDemo(lht, 'ttc')], [966, 906]);
});

test('refus de la fonction : taux manquant en HT (23514), mode inconnu (22023)', () => {
  const manquant = `23514 ${REFUS_TAUX_MANQUANT}`;
  assert.equal(erreur(() => totalLignesDemo([{ quantite: 1, prixUnitaire: 10 }], 'ht')), manquant);
  assert.equal(erreur(() => totalLignesDemo([{ quantite: 1, prixUnitaire: 10, tvaTaux: '8.1' }], 'ht')), manquant);
  assert.equal(erreur(() => totalLignesDemo([{ quantite: 1, prixUnitaire: 10, tvaTaux: null }], 'ht')), manquant);
  assert.equal(erreur(() => totalLignesDemo([{ quantite: 1, prixUnitaire: 10, tvaTaux: 8.1 }, 'texte'], 'ht')), manquant);
  assert.equal(erreur(() => totalLignesDemo([], 'TTC')), '22023 Mode de prix inconnu : TTC');
  assert.equal(erreur(() => totalLignesDemo([], undefined)), '22023 Mode de prix inconnu : nul');
});

test('données de démo : toutes en TTC, total inchangé', () => {
  const { devis, factures } = genererFacturation();
  for (const d of devis) {
    assert.equal(d.prix_mode, 'ttc', d.id);
    assert.equal(cts(totalLignesDemo(d.lignes, modePrix(d))), cts(d.total), d.id);
  }
  for (const f of factures) {
    assert.equal(f.prix_mode, 'ttc', f.id);
    assert.equal(cts(totalLignesDemo(f.lignes, modePrix(f))), cts(f.montant), f.id);
  }
  assert.equal(modePrix({}), 'ttc', 'document d\'avant le lot 6a');
});

// Base en mémoire et écritures passées par le PostgREST simulé, avec le même
// enchaînement que fauxSupabase.js : garde (refus), puis total posé.
function banc() {
  const db = { groupe_devis: [], groupe_factures: [] };
  const defauts = { groupe_devis: { statut: 'brouillon', lignes: [], total: 0, contenu: null, prix_mode: 'ttc' },
    groupe_factures: { statut: 'prevue', lignes: [], montant: 0, prix_mode: 'ttc' } };
  const options = {
    defauts,
    garde: (type, table, nouvelle, ancienne) => {
      if (type === 'DELETE') return;
      let refus = null;
      if (table === 'groupe_devis') {
        const ancienBundle = type === 'UPDATE' ? refusDevisAncienBundle(nouvelle, ancienne) : null;
        const prix = refusDevisPrix(type, nouvelle, ancienne);
        refus = (prix?.code === '42501' ? prix : null) || (ancienBundle ? { message: ancienBundle, code: '42501' } : null) || prix;
      }
      if (table === 'groupe_factures') refus = refusFacturePrix(type, nouvelle, ancienne, (id) => db.groupe_devis.find((d) => d.id === id));
      if (refus) throw Object.assign(new Error(refus.message), { code: refus.code });
    },
    avantEcriture: (type, table, l, avant) => {
      if (table === 'groupe_devis') l.total = totalLignesDemo(l.lignes, modePrix(l));
      if (table === 'groupe_factures' && (!avant || avant.statut !== 'annulee')) l.montant = totalLignesDemo(l.lignes, modePrix(l));
    },
  };
  const requete = (methode, table, corps, filtre = '') => {
    try {
      return executer(db, { methode, table, params: new URLSearchParams(filtre), entetes: new Headers({ Prefer: 'return=representation' }), corps }, options);
    } catch (e) {
      return { refus: `${e.code} ${e.message}` };
    }
  };
  const creer = (table, corps) => {
    const r = requete('POST', table, { etablissement_id: 'etab-demo', client_nom: 'Essai', ...corps });
    return r.refus || r.corps[0].id;
  };
  const maj = (table, id, corps) => requete('PATCH', table, corps, `id=eq.${id}`).refus || 'PASSE';
  const dv = (id) => { const d = db.groupe_devis.find((x) => x.id === id); return `${d.prix_mode}:${d.total.toFixed(2)}:${d.statut}`; };
  const fa = (id) => { const f = db.groupe_factures.find((x) => x.id === id); return `${f.prix_mode}:${f.montant.toFixed(2)}:${f.statut}`; };
  return { creer, maj, dv, fa };
}

const lht = [{ id: 'h1', libelle: 'Menu', quantite: 10, prixUnitaire: 60, tvaTaux: 8.1 },
  { id: 'h2', libelle: 'Chambre', quantite: 2, prixUnitaire: 150, tvaTaux: 3.8 },
  { id: 'h3', libelle: 'Taxe de séjour', quantite: 2, prixUnitaire: 3, tvaTaux: 0 }];
const lht2 = lht.map((l) => (l.id === 'h1' ? { ...l, quantite: 11 } : l));
const lsans = [{ id: 's1', libelle: 'Sans taux', quantite: 1, prixUnitaire: 10 }];

test('garde des devis : total HT, ancien front en TTC, taux manquant, mode figé à l\'acceptation', () => {
  const b = banc();
  const d = b.creer('groupe_devis', { lignes: lht, prix_mode: 'ht', total: 1 });
  assert.equal(b.dv(d), 'ht:966.00:brouillon', 'total posé, valeur envoyée ignorée');
  const d2 = b.creer('groupe_devis', { lignes: lht });
  assert.equal(b.dv(d2), 'ttc:906.00:brouillon', 'ancien front : TTC par défaut');
  assert.equal(b.maj('groupe_devis', d, { lignes: lht2 }), 'PASSE');
  assert.equal(b.dv(d), 'ht:1030.86:brouillon');
  assert.equal(b.maj('groupe_devis', d, { lignes: lsans }), `23514 ${REFUS_TAUX_MANQUANT}`);
  assert.equal(b.creer('groupe_devis', { lignes: lsans, prix_mode: 'ht' }), `23514 ${REFUS_TAUX_MANQUANT}`);
  assert.equal(b.maj('groupe_devis', d, { prix_mode: 'ttc' }), 'PASSE');
  assert.equal(b.dv(d), 'ttc:966.00:brouillon');
  assert.equal(b.maj('groupe_devis', d, { prix_mode: 'ht' }), 'PASSE');
  assert.equal(b.maj('groupe_devis', d, { prix_mode: 'HT' }), '22023 Mode de prix inconnu : HT');
  assert.equal(b.maj('groupe_devis', d, { statut: 'accepte' }), 'PASSE');
  assert.equal(b.maj('groupe_devis', d, { prix_mode: 'ttc' }), `42501 ${REFUS_DEVIS_ACCEPTE}`);
  assert.equal(b.dv(d), 'ht:1030.86:accepte');
  assert.equal(b.maj('groupe_devis', d, { notes: 'note' }), 'PASSE');
  // devis v2 : l'ancien bundle reste refusé, avant le total
  const d6 = b.creer('groupe_devis', { lignes: lht, contenu: { v: 2 }, prix_mode: 'ht' });
  assert.equal(b.maj('groupe_devis', d6, { lignes: lsans }), `42501 ${REFUS_ANCIEN_BUNDLE}`);
  assert.equal(b.maj('groupe_devis', d6, { lignes: lht2, contenu: { v: 2, n: 2 } }), 'PASSE');
  assert.equal(b.dv(d6), 'ht:1030.86:brouillon');
});

test('garde des factures : mode du devis, mode figé une fois émise ou annulée, ancien front', () => {
  const b = banc();
  const d = b.creer('groupe_devis', { lignes: lht2, prix_mode: 'ht', statut: 'accepte' });
  const d2 = b.creer('groupe_devis', { lignes: lht });
  const f = b.creer('groupe_factures', { devis_id: d, lignes: lht2, prix_mode: 'ht' });
  assert.equal(b.fa(f), 'ht:1030.86:prevue');
  assert.equal(b.creer('groupe_factures', { devis_id: d, lignes: lht2 }), `23514 ${REFUS_MODE_FACTURE}`, 'ancien front sur un devis HT');
  assert.equal(b.creer('groupe_factures', { devis_id: d, lignes: lht2, prix_mode: 'ttc', statut: 'emise' }), `23514 ${REFUS_MODE_FACTURE}`);
  assert.equal(b.maj('groupe_factures', f, { prix_mode: 'ttc' }), `23514 ${REFUS_MODE_FACTURE}`);
  assert.equal(b.maj('groupe_factures', f, { lignes: lsans }), `23514 ${REFUS_TAUX_MANQUANT}`);
  assert.equal(b.maj('groupe_factures', f, { statut: 'emise' }), 'PASSE');
  assert.equal(b.maj('groupe_factures', f, { prix_mode: 'ttc' }), `42501 ${REFUS_FACTURE_EMISE}`);
  assert.equal(b.maj('groupe_factures', f, { notes: 'note', montant: 1 }), 'PASSE');
  assert.equal(b.fa(f), 'ht:1030.86:emise', 'montant d\'une facture émise inchangé');
  const f3 = b.creer('groupe_factures', { lignes: lht, prix_mode: 'ht' });
  assert.equal(b.fa(f3), 'ht:966.00:prevue');
  assert.equal(b.maj('groupe_factures', f3, { prix_mode: 'ttc' }), 'PASSE', 'sans devis, le mode est libre');
  assert.equal(b.fa(f3), 'ttc:906.00:prevue');
  assert.equal(b.maj('groupe_factures', f3, { devis_id: d }), `23514 ${REFUS_MODE_FACTURE}`);
  assert.equal(b.maj('groupe_factures', f3, { devis_id: d2 }), 'PASSE');
  const f4 = b.creer('groupe_factures', { devis_id: d2, lignes: lht, statut: 'emise' });
  assert.equal(b.fa(f4), 'ttc:906.00:emise', 'ancien front sur un devis TTC');
  assert.equal(b.maj('groupe_factures', f, { statut: 'annulee' }), 'PASSE');
  assert.equal(b.maj('groupe_factures', f, { prix_mode: 'ttc' }), `42501 ${REFUS_FACTURE_ANNULEE}`);
});
