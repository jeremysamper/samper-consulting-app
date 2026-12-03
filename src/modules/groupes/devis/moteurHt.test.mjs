import test from 'node:test';
import assert from 'node:assert/strict';
import {
  centimes, convertirPrix, ecartArrondiTva, lignesAcompte, lignesSolde, planTranches, totalLignes, totaux,
} from '../facturation/calculs.js';
import { calculerDevis, etatForfait } from './moteur.js';
import { CAS, TAUX, DATE_CAS } from './casDevis.fixture.mjs';
import { CAS_HT, JEUX_HT } from './pariteHt.fixture.mjs';

// Lot 6b : mode HT du moteur, parité avec la base, acomptes et solde d'un
// devis HT, forfait mixte. Les nombres attendus viennent de la base
// (pariteHt.fixture.mjs) ou se recalculent à la main dans le test.

const cts = (x) => centimes(x);
const calc = (contenu) => calculerDevis(contenu, { taux: TAUX, date: DATE_CAS });
const ligne = (id, libelle, quantite, prixUnitaire, extra = {}) => ({
  id, genre: 'prestation', libelle, quantite, prixUnitaire, remise: null, offert: false, option: null, tvaCode: null, tvaTaux: null, ...extra,
});
const devis = (blocs, extra = {}) => ({
  v: 2, prixMode: 'ht', convives: {}, blocs, variantes: [{ id: 'v1', nom: 'Proposition', blocs: blocs.map((b) => b.id) }], varianteRetenue: null, remiseGlobale: null, ...extra,
});
const bloc = (id, lignes) => ({ id, type: 'lignes', titre: id, lignes });

// ── Parité avec groupe_lignes_total ────────────────────────────────────────
test('parité : totalLignes égale la base sur 105 jeux tirés au hasard, dans les deux modes', () => {
  assert.equal(JEUX_HT.length, 105);
  JEUX_HT.forEach(([lignes, ht, ttc], i) => {
    assert.equal(totalLignes(lignes, 'ht').toFixed(2), ht, `jeu ${i + 1} en ht`);
    assert.equal(totalLignes(lignes, 'ttc').toFixed(2), ttc, `jeu ${i + 1} en ttc`);
  });
});

test('parité : les sept projections des cas, lues comme HT et converties, égalent la base', () => {
  CAS_HT.forEach((c) => {
    assert.equal(totalLignes(c.lignes, 'ttc').toFixed(2), c.ttc, `${c.id} ttc`);
    assert.equal(totalLignes(c.lignes, 'ht').toFixed(2), c.htProjection, `${c.id} ht, projection`);
    assert.equal(totalLignes(c.lignesHt, 'ht').toFixed(2), c.htConverti, `${c.id} ht, converti`);
  });
});

test('totalLignes : refus du contrat (taux manquant en ht, mode inconnu), valeur non numérique à 0 en ttc', () => {
  assert.throws(() => totalLignes([{ quantite: 1, prixUnitaire: 10 }], 'ht'), (e) => e.code === '23514');
  assert.throws(() => totalLignes([{ quantite: 1, prixUnitaire: 10, tvaTaux: '8.1' }], 'ht'), (e) => e.code === '23514');
  assert.throws(() => totalLignes([], 'brut'), (e) => e.code === '22023');
  assert.equal(totalLignes([{ quantite: '2', prixUnitaire: 10 }, { quantite: 1, prixUnitaire: 5 }], 'ttc'), 5);
  assert.equal(totalLignes([], 'ht'), 0);
});

test('TVA sur la somme du taux, jamais ligne par ligne', () => {
  // Trois lignes à 1.67 : 3 x 0.14 = 0.42 ligne par ligne, 5.01 x 8,1 % = 0.41 sur la somme.
  const lignes = [1, 2, 3].map(() => ({ quantite: 1, prixUnitaire: 1.67, tvaTaux: 8.1 }));
  assert.equal(totalLignes(lignes, 'ht'), 5.42);
  const t = totaux(lignes, 'ht');
  assert.deepEqual(t, { total: 5.42, tva: 0.41, totalHt: 5.01, parTaux: [{ taux: 8.1, base: 5.42, tva: 0.41, ht: 5.01 }] });
});

// ── Conversion TTC vers HT (D7) ────────────────────────────────────────────
test('conversion : chaque prix des cas converti par son taux égale la conversion relevée au 6a', () => {
  CAS_HT.forEach((c) => {
    assert.deepEqual(c.lignes.map((l) => convertirPrix(l.prixUnitaire, l.tvaTaux, 'ht')), c.lignesHt.map((l) => l.prixUnitaire), c.id);
  });
  assert.equal(convertirPrix(58, 8.1, 'ht'), 53.65);
  assert.equal(convertirPrix(53.65, 8.1, 'ttc'), 58);
  assert.equal(convertirPrix(-10.81, 8.1, 'ht'), -10);
  assert.equal(convertirPrix(12.34, 0, 'ht'), 12.34);
});

// ── Moteur en mode HT ──────────────────────────────────────────────────────
CAS.forEach((c) => {
  test(`moteur ht, ${c.id} : prix lus HT, même projection, total égal à la base`, () => {
    const ttc = calc(c.saisie);
    const r = calc({ ...c.saisie, prixMode: 'ht' });
    const attendu = CAS_HT.find((x) => x.id === c.id);
    assert.deepEqual(r.erreurs, []);
    assert.equal(r.prixMode, 'ht');
    assert.equal(r.total.toFixed(2), attendu.htProjection, 'total TTC dû relevé en base');
    assert.equal(r.total, totalLignes(r.lignes, 'ht'), 'les lignes projetées tombent sur le total');
    assert.deepEqual(
      r.lignes.map((l) => [l.id, l.quantite, l.prixUnitaire, l.tvaTaux]),
      ttc.lignes.map((l) => [l.id, l.quantite, l.prixUnitaire, l.tvaTaux]),
      'remises, offerts et remise globale : les mêmes montants, lus HT',
    );
    // Par taux : base = TTC du taux = HT + TVA ; total = bases HT + TVA + hors TVA.
    r.parTaux.forEach((g) => assert.equal(cts(g.base), cts(g.ht) + cts(g.tva), `${c.id} ${g.taux}`));
    const horsTva = cts(r.exclu) + cts(r.exonere) + cts(r.horsTva) + cts(r.taxesEtDebours);
    assert.equal(cts(r.total), r.parTaux.reduce((s, g) => s + cts(g.base), 0) + horsTva);
    assert.equal(cts(r.totalHt), cts(r.total) - cts(r.tva));
  });
});

test('moteur ht : remise de ligne et offert sur le HT, remise globale sur les bases HT, jamais sur taxes et débours', () => {
  const r = calc(devis([bloc('b1', [
    ligne('l1', 'Repas', 40, 100, { tvaTaux: 8.1, remise: { type: 'pct', valeur: 10 } }),
    ligne('l2', 'Chambres', 10, 200, { tvaTaux: 3.8 }),
    ligne('l3', 'Apéritif', 40, 5, { tvaTaux: 8.1, offert: true }),
    ligne('l4', 'Taxe de séjour', 20, 3.5, { genre: 'taxe', tvaTaux: 0 }),
  ])], { remiseGlobale: { type: 'montant', valeur: 290, libelle: 'Geste' } }));
  assert.deepEqual(r.erreurs, []);
  // Bases HT : 8,1 % = 4000 - 400 + 200 - 200 = 3600 ; 3,8 % = 2000. Remise 290 au prorata : 186.43 et 103.57.
  assert.deepEqual(r.repartitionRemise.map((p) => [p.taux, p.montant]), [[8.1, -186.43], [3.8, -103.57]]);
  // TVA : 3413.57 x 8,1 % = 276.499 → 276.50 ; 1896.43 x 3,8 % = 72.064 → 72.06.
  assert.deepEqual(r.parTaux, [
    { taux: 8.1, base: 3690.07, tva: 276.5, ht: 3413.57 },
    { taux: 3.8, base: 1968.49, tva: 72.06, ht: 1896.43 },
  ]);
  assert.equal(r.taxes, 70);
  assert.equal(cts(r.total), 369007 + 196849 + 7000);
  assert.equal(r.total, totalLignes(r.lignes, 'ht'));
});

test('moteur : un mode inconnu sort en erreur, sans projection', () => {
  const r = calc({ ...CAS[0].saisie, prixMode: 'brut' });
  assert.deepEqual(r.erreurs, [{ motif: 'mode_inconnu' }]);
  assert.equal(r.lignes, null);
});

// ── Acomptes et solde d'un devis HT (D8) ───────────────────────────────────
function factures(lignesDevis, pct) {
  const totalDevis = totalLignes(lignesDevis, 'ht');
  const [acompte] = planTranches('acompte_solde', totalDevis, { pct });
  const la = lignesAcompte(lignesDevis, acompte.montant, 'Acompte', 'DEV-1', 'ht');
  const solde = lignesSolde(lignesDevis, [{ id: 'fa-1', numero: 'FAC-1', statut: 'emise', lignes: la }]);
  return { totalDevis, acompte, la, solde, totalAcompte: totalLignes(la, 'ht'), totalSolde: totalLignes(solde, 'ht') };
}
const nbTaux = (lignes) => new Set(lignes.map((l) => l.tvaTaux).filter(Boolean)).size;

test('acompte de 30 % puis solde, cas 3 converti en HT : écart de TVA borné à 1 centime par taux et affiché exact', () => {
  const lignesDevis = CAS_HT.find((c) => c.id === 'cas3').lignesHt;
  const f = factures(lignesDevis, 30);
  assert.equal(f.totalDevis.toFixed(2), '29450.32');
  assert.ok(f.la.every((l) => typeof l.tvaTaux === 'number'), 'chaque part a son taux');
  assert.ok(Math.abs(cts(f.totalAcompte) - cts(f.acompte.montant)) <= nbTaux(f.la), 'acompte : à un centime par taux du montant dû');
  const ecart = ecartArrondiTva(f.solde, 'ht');
  assert.equal(cts(f.totalAcompte) + cts(f.totalSolde) - cts(f.totalDevis), cts(ecart), 'somme des factures = devis + écart');
  assert.ok(Math.abs(cts(ecart)) <= nbTaux(lignesDevis));
});

test('acompte et solde HT sur les 105 jeux : la somme des factures diffère du devis de l\'écart seul, borné par taux', () => {
  JEUX_HT.forEach(([lignes], i) => {
    if (totalLignes(lignes, 'ht') <= 0) return;
    const lignesDevis = lignes.map((l, k) => ({ id: `l${k}`, libelle: `Ligne ${k}`, ...l }));
    const f = factures(lignesDevis, 30);
    const ecart = ecartArrondiTva(f.solde, 'ht');
    assert.equal(cts(f.totalAcompte) + cts(f.totalSolde) - cts(f.totalDevis), cts(ecart), `jeu ${i + 1}`);
    assert.ok(Math.abs(cts(ecart)) <= nbTaux(lignesDevis), `jeu ${i + 1} : écart ${ecart}`);
  });
});

test('écart de TVA : nul pour une facture TTC, nul sans acompte', () => {
  const lignesDevis = CAS_HT.find((c) => c.id === 'cas3').lignes;
  assert.equal(ecartArrondiTva(lignesDevis, 'ttc'), 0);
  assert.equal(ecartArrondiTva(lignesDevis, 'ht'), 0);
});

// ── Forfait mixte (D9) ─────────────────────────────────────────────────────
const forfait = (extra = {}) => ({
  id: 'f1',
  type: 'forfait',
  titre: 'Forfait mariage',
  categorieId: 'hebergement',
  prix: { mode: 'personne', montant: 250 },
  quantite: { lien: 'adultes', valeur: 0 },
  composants: [
    { id: 'c1', libelle: 'Repas', part: { type: 'montant', valeur: 180 }, tvaCode: 'CH-NORMAL', tvaTaux: 8.1 },
    { id: 'c2', libelle: 'Nuitée', part: { type: 'montant', valeur: 50 }, tvaCode: 'CH-HEBERGEMENT', tvaTaux: 3.8 },
    { id: 'c3', libelle: 'Petit-déjeuner', part: { type: 'montant', valeur: 20 }, tvaCode: 'CH-REDUIT', tvaTaux: 2.6 },
  ],
  option: null,
  ...extra,
});

test('forfait : trois composants au bon taux, somme exacte de prix x quantité, une ligne chacun', () => {
  const r = calc(devis([forfait()], { prixMode: 'ttc', convives: { adultes: 40 } }));
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.lignes.map((l) => [l.id, l.libelle, l.quantite, l.prixUnitaire, l.tvaTaux, l.forfaitId, l.forfaitLibelle]), [
    ['f1-c1', 'Repas', 1, 7200, 8.1, 'f1', 'Forfait mariage'],
    ['f1-c2', 'Nuitée', 1, 2000, 3.8, 'f1', 'Forfait mariage'],
    ['f1-c3', 'Petit-déjeuner', 1, 800, 2.6, 'f1', 'Forfait mariage'],
  ]);
  assert.ok(r.lignes.every((l) => l.forfaitQuantite === 40 && l.forfaitPrix === 250));
  assert.equal(r.total, 10000);
  assert.deepEqual(r.parTaux.map((g) => [g.taux, g.base]), [[8.1, 7200], [3.8, 2000], [2.6, 800]]);
  assert.deepEqual(r.blocs, [{ id: 'f1', type: 'forfait', titre: 'Forfait mariage', total: 10000 }]);
});

test('forfait : parts en pourcentage réparties par plus forts restes, la somme tombe juste', () => {
  const f = forfait({
    prix: { mode: 'personne', montant: 99.99 },
    composants: [
      { id: 'c1', libelle: 'Repas', part: { type: 'pct', valeur: 33.33 }, tvaTaux: 8.1 },
      { id: 'c2', libelle: 'Nuitée', part: { type: 'pct', valeur: 33.33 }, tvaTaux: 3.8 },
      { id: 'c3', libelle: 'Petit-déjeuner', part: { type: 'pct', valeur: 33.34 }, tvaTaux: 2.6 },
    ],
  });
  const r = calc(devis([f], { prixMode: 'ttc', convives: { adultes: 7 } }));
  assert.deepEqual(r.erreurs, []);
  assert.equal(r.lignes.reduce((s, l) => s + cts(l.prixUnitaire), 0), 69993, '99.99 x 7');
  assert.deepEqual(r.lignes.map((l) => cts(l.prixUnitaire)), [23329, 23329, 23335]);
});

test('forfait global : quantité 1, en mode HT la TVA suit les composants', () => {
  const f = forfait({ prix: { mode: 'global', montant: 250 } });
  const r = calc(devis([f], { convives: { adultes: 40 } }));
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.lignes.map((l) => l.prixUnitaire), [180, 50, 20]);
  // 180 + 14.58, 50 + 1.90, 20 + 0.52.
  assert.equal(r.total, 267);
  assert.equal(r.total, totalLignes(r.lignes, 'ht'));
});

test('forfait incomplet : la somme des parts n\'égale pas le prix, erreur et aucune projection', () => {
  const f = forfait();
  f.composants[2].part.valeur = 10;
  const r = calc(devis([f], { prixMode: 'ttc', convives: { adultes: 40 } }));
  assert.deepEqual(r.erreurs, [{ blocId: 'f1', motif: 'forfait_incomplet' }]);
  assert.equal(r.lignes, null);
  assert.equal(r.tvaAChoisir, 10000, 'le montant reste au total, sans taux');
  const e = etatForfait(f, { adultes: 40 });
  assert.equal(e.complet, false);
  assert.equal(e.sommeParts, 240);
  assert.deepEqual(calc(devis([forfait({ composants: [] })], { convives: { adultes: 4 } })).erreurs, [{ blocId: 'f1', motif: 'forfait_incomplet' }]);
});

test('forfait : composant sans taux = TVA à choisir ; forfait en option = une seule option', () => {
  const sansTaux = forfait();
  sansTaux.composants[1] = { ...sansTaux.composants[1], tvaCode: null, tvaTaux: null };
  assert.deepEqual(calc(devis([sansTaux], { convives: { adultes: 2 } })).erreurs, [{ ligneId: 'f1-c2', motif: 'tva_a_choisir' }]);
  const enOption = calc(devis([bloc('b1', [ligne('l1', 'Salle', 1, 500, { tvaTaux: 8.1 })]), forfait({ option: { etat: 'proposee' } })], { prixMode: 'ttc', convives: { adultes: 2 } }));
  assert.deepEqual(enOption.erreurs, []);
  assert.deepEqual(enOption.optionsHorsTotal, [{ ligneId: 'f1', blocId: 'f1', libelle: 'Forfait mariage', montant: 500, etat: 'proposee' }]);
  assert.equal(enOption.total, 500);
});
