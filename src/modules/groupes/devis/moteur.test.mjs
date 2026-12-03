import test from 'node:test';
import assert from 'node:assert/strict';
import { totaux, centimes, centimesLigne } from '../facturation/calculs.js';
import { calculerDevis, contenuDepuisLignes } from './moteur.js';
import {
  CAS, CAS_SANS_REMISE_NI_OPTION, CAS_AVEC_REMISE, DOCUMENTS_PROD,
  MENU_MODELE_CAS1, TAUX, DATE_CAS, TOTAL_BASE_PAR_CAS,
} from './casDevis.fixture.mjs';

// Chantier « devis Groupes et Mariages » (plan du 01.12.2026, section 4).
//
// Trois familles de tests :
//   1. Lot 0. Ils rejouent les cinq cas avec le totaux() actuel de
//      facturation/calculs.js sur la projection plate, et recalculent les six
//      documents de production. Ils prouvent les attendus sur ce que
//      l'existant sait déjà calculer.
//   2. Lot 1. Les mêmes cas calculés par moteur.js depuis la saisie.
//   3. Lot 1. Les règles du moteur que les cinq cas ne couvrent pas : TVA à
//      choisir (D10), variantes et options (D13), devis v1 (D15), mode HT,
//      quantités liées, menu détaillé, taux daté.

const cas = (id) => CAS.find((c) => c.id === id);
const cts = (x) => centimes(x);

// ── 1. Actifs : totaux() actuel ────────────────────────────────────────────

// Les attendus du plan sont-ils cohérents entre eux ? Une faute de frappe dans
// la fixture se verrait ici avant de fausser les autres tests.
test('fixture : chaque attendu est cohérent (bases, TVA, remise, options)', () => {
  CAS.forEach((c) => {
    const a = c.attendu;
    const bases = a.parTaux.reduce((s, g) => s + cts(g.base), 0) + cts(a.exclu) + cts(a.taxesEtDebours);
    assert.equal(bases, cts(a.total), `${c.id} : somme des bases`);
    assert.equal(a.parTaux.reduce((s, g) => s + cts(g.tva), 0), cts(a.tva), `${c.id} : somme des TVA`);
    if (a.repartitionRemise) {
      assert.equal(a.repartitionRemise.reduce((s, p) => s + cts(p.montant), 0), cts(a.remiseGlobale),
        `${c.id} : la répartition de la remise vaut la remise`);
    }
  });
  const b = cas('cas1B').attendu;
  assert.equal(cts(b.brut) + cts(b.remiseLignes), cts(b.total), 'cas 1B : brut moins remise');
});

test('cas 1A, 2, 3, 4 contractuel : totaux() actuel donne les attendus du plan', () => {
  CAS_SANS_REMISE_NI_OPTION.forEach((id) => {
    const c = cas(id);
    assert.ok(c.projection.every((l) => l.prixUnitaire >= 0), `${id} : aucune ligne négative`);
    verifierAvecTotaux(c);
  });
});

test('cas 1B et 5 : la projection plate (lignes négatives de remise) donne les attendus avec totaux() actuel', () => {
  CAS_AVEC_REMISE.forEach((id) => {
    const c = cas(id);
    assert.ok(c.projection.some((l) => l.prixUnitaire < 0), `${id} : une ligne de remise est négative`);
    verifierAvecTotaux(c);
  });
});

function verifierAvecTotaux(c) {
  const a = c.attendu;
  const t = totaux(c.projection);
  assert.equal(cts(t.total), cts(a.total), `${c.id} : total`);
  assert.equal(cts(t.tva), cts(a.tva), `${c.id} : TVA incluse`);
  const imposes = t.parTaux.filter((g) => g.taux > 0);
  assert.equal(imposes.length, a.parTaux.length, `${c.id} : nombre de taux imposés`);
  a.parTaux.forEach((g) => {
    const trouve = imposes.find((x) => x.taux === g.taux);
    assert.ok(trouve, `${c.id} : taux ${g.taux} présent`);
    assert.equal(cts(trouve.base), cts(g.base), `${c.id} : base à ${g.taux} %`);
    assert.equal(cts(trouve.tva), cts(g.tva), `${c.id} : TVA à ${g.taux} %`);
  });
  // Le taux 0 du format plat mêle salle exclue, taxes et débours : le moteur
  // les distingue par la nature et le genre, la projection plate ne le peut pas.
  const sansTaux = t.parTaux.find((g) => g.taux === 0);
  assert.equal(cts(sansTaux ? sansTaux.base : 0), cts(a.exclu) + cts(a.taxesEtDebours), `${c.id} : base hors TVA`);
  // La somme des lignes projetées, au centime, égale le total contractuel.
  assert.equal(c.projection.reduce((s, l) => s + centimesLigne(l), 0), cts(a.total), `${c.id} : somme des lignes projetées`);
}

// Égalité avec la fonction de la base : groupe_lignes_total(projection) lu en
// production en lecture seule (voir le rapport du lot 0).
test('les sept projections valent ce que groupe_lignes_total a rendu en base', () => {
  CAS.forEach((c) => {
    const base = TOTAL_BASE_PAR_CAS[c.id];
    assert.notEqual(base, null, `${c.id} : lecture en base à refaire`);
    assert.equal(cts(base), cts(c.attendu.total), `${c.id} : base égale attendu`);
    assert.equal(cts(totaux(c.projection).total), cts(base), `${c.id} : totaux() égale la base`);
  });
});

// ── Les six documents existants (établissement Démo, 01.12.2026) ───────────
test('les 3 devis et les 3 factures de production : stocké, base et totaux() sont égaux au centime', () => {
  assert.equal(DOCUMENTS_PROD.length, 6);
  DOCUMENTS_PROD.forEach((d) => {
    const nom = d.numero || 'facture prévue';
    const calcule = cts(totaux(d.lignes).total);
    assert.equal(calcule, cts(d.stocke), `${nom} : totaux() contre le total stocké`);
    assert.equal(cts(d.totalBase), cts(d.stocke), `${nom} : groupe_lignes_total contre le total stocké`);
  });
});

test('les deux factures émises gardent leur total (figées)', () => {
  const emises = DOCUMENTS_PROD.filter((d) => d.genre === 'facture' && d.statut === 'emise');
  assert.deepEqual(emises.map((d) => [d.numero, cts(d.stocke)]), [['FAC-2026-0001', 160600], ['FAC-2026-0002', 91200]]);
});

// ── 2. moteur.js (lot 1) : les cinq cas calculés depuis la saisie ──────────
const calculer = (c) => calculerDevis(c.saisie, { taux: TAUX, date: DATE_CAS });
// Lecture de la sortie du moteur : les noms de clés vivent ici seulement, les
// nombres attendus de la fixture ne changent pas.
const lire = (r) => ({
  total: r.total,
  tva: r.tva,
  parTaux: r.parTaux,
  exclu: r.exclu,
  taxesEtDebours: r.taxesEtDebours,
  remiseGlobale: r.remiseGlobale,
  repartitionRemise: r.repartitionRemise,
  optionsHorsTotal: r.optionsHorsTotal,
  projection: r.lignes,
});
const triple = (l) => JSON.stringify([Math.round(l.quantite * 1000), cts(l.prixUnitaire), l.tvaTaux]);

CAS.forEach((c) => {
  test(`moteur, ${c.id} : total, TVA par taux, hors TVA, taxes et débours`, () => {
    const r = lire(calculer(c));
    const a = c.attendu;
    assert.equal(cts(r.total), cts(a.total), 'total');
    assert.equal(cts(r.tva), cts(a.tva), 'TVA incluse');
    assert.equal(r.parTaux.length, a.parTaux.length, 'nombre de taux imposés');
    a.parTaux.forEach((g) => {
      const trouve = r.parTaux.find((x) => x.taux === g.taux);
      assert.ok(trouve, `taux ${g.taux} présent`);
      assert.equal(cts(trouve.base), cts(g.base), `base à ${g.taux} %`);
      assert.equal(cts(trouve.tva), cts(g.tva), `TVA à ${g.taux} %`);
    });
    assert.equal(cts(r.exclu || 0), cts(a.exclu), 'exclu du champ');
    assert.equal(cts(r.taxesEtDebours || 0), cts(a.taxesEtDebours), 'taxes et débours');
  });

  test(`moteur, ${c.id} : la projection plate égale celle du plan et la valeur lue en base`, () => {
    const r = lire(calculer(c));
    assert.deepEqual(r.projection.map(triple).sort(), c.projection.map(triple).sort(), 'lignes projetées');
    assert.equal(r.projection.reduce((s, l) => s + centimesLigne(l), 0), cts(TOTAL_BASE_PAR_CAS[c.id]),
      'somme des lignes projetées contre groupe_lignes_total');
  });
});

test('moteur, cas 1 : le menu modèle reste à 65 CHF avec son dessert', () => {
  const avant = structuredClone(MENU_MODELE_CAS1);
  calculer(cas('cas1A'));
  calculer(cas('cas1B'));
  assert.deepEqual(MENU_MODELE_CAS1, avant, 'le modèle n\'est jamais écrit par le calcul');
  assert.equal(MENU_MODELE_CAS1.prixParPersonne, 65);
  assert.ok(MENU_MODELE_CAS1.plats.some((p) => p.section === 'dessert'));
});

test('moteur, cas 1 : retirer un plat ne change pas le prix, le renégocier est un geste explicite', () => {
  const b = lire(calculer(cas('cas1B')));
  assert.equal(cts(b.projection.reduce((s, l) => s + l.quantite * l.prixUnitaire, 0)), cts(cas('cas1B').attendu.total));
  const brut = b.projection.find((l) => l.prixUnitaire > 0);
  assert.equal(cts(brut.prixUnitaire), cts(65), 'le dessert retiré laisse le prix à 65');
});

test('moteur, cas 4 : les options non retenues sont hors total et gardent leur montant', () => {
  const r = lire(calculer(cas('cas4')));
  assert.deepEqual(
    r.optionsHorsTotal.map((o) => ({ libelle: o.libelle, montant: cts(o.montant), etat: o.etat })),
    cas('cas4').attendu.optionsHorsTotal.map((o) => ({ libelle: o.libelle, montant: cts(o.montant), etat: o.etat })),
  );
});

test('moteur, cas 5 : la remise globale se répartit au prorata, sans perdre un centime, jamais sur les taxes', () => {
  const r = lire(calculer(cas('cas5')));
  const a = cas('cas5').attendu;
  assert.equal(cts(r.remiseGlobale), cts(a.remiseGlobale), 'remise totale');
  const parTaux = (liste) => liste.map((p) => [p.taux, cts(p.montant)]).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(parTaux(r.repartitionRemise), parTaux(a.repartitionRemise), 'répartition par taux');
  assert.equal(r.repartitionRemise.reduce((s, p) => s + cts(p.montant), 0), cts(a.remiseGlobale), 'somme des parts');
  assert.equal(cts(r.taxesEtDebours), cts(a.taxesEtDebours), 'les taxes ne reçoivent aucune part');
});

test('moteur, cas 1B : brut et remise de ligne', () => {
  const r = calculer(cas('cas1B'));
  assert.equal(cts(r.brut), cts(cas('cas1B').attendu.brut), 'brut');
  assert.equal(cts(r.remiseLignes), cts(cas('cas1B').attendu.remiseLignes), 'remise de ligne');
});

// ── 3. Règles du moteur hors des cinq cas ──────────────────────────────────
const ligne = (id, libelle, quantite, prixUnitaire, extra = {}) => ({
  id, genre: 'prestation', libelle, detail: '', quantite, prixUnitaire,
  remise: null, offert: false, option: null, tvaCode: null, tvaTaux: null, ...extra,
});
const devis = (blocs, extra = {}) => ({
  v: 2, prixMode: 'ttc', convives: {},
  variantes: [{ id: 'v1', nom: 'Proposition', blocs: blocs.map((b) => b.id) }],
  varianteRetenue: null, blocs, remiseGlobale: null, ...extra,
});
const bloc = (id, lignes) => ({ id, type: 'lignes', titre: id, lignes });
const calc = (contenu, date = DATE_CAS) => calculerDevis(contenu, { taux: TAUX, date });

test('D10 : une prestation sans taux sort en erreur, reste dans le total TTC, hors du récapitulatif, sans projection', () => {
  const contenu = devis([bloc('b1', [
    ligne('l1', 'Menu', 10, 50, { tvaCode: 'CH-NORMAL', tvaTaux: 8.1 }),
    ligne('l2', 'Location de la salle', 1, 300),
    ligne('l3', 'Code inconnu', 1, 100, { tvaCode: 'XX-INCONNU' }),
    ligne('l4', 'Taxe de séjour', 10, 3.5, { genre: 'taxe', tvaCode: 'CH-NORMAL', tvaTaux: 8.1 }),
    ligne('l5', 'Fleurs payées pour le client', 1, 120, { genre: 'debours' }),
  ])]);
  const r = calc(contenu);
  assert.deepEqual(r.erreurs, [{ ligneId: 'l2', motif: 'tva_a_choisir' }, { ligneId: 'l3', motif: 'tva_a_choisir' }]);
  assert.equal(r.lignes, null, 'aucune projection tant qu\'une erreur existe');
  assert.equal(cts(r.total), 50000 + 30000 + 10000 + 3500 + 12000, 'total TTC compté');
  assert.deepEqual(r.parTaux.map((g) => [g.taux, cts(g.base)]), [[8.1, 50000]], 'seule la ligne au taux connu');
  assert.equal(cts(r.tvaAChoisir), 40000, 'montant à TVA à choisir');
  assert.equal(cts(r.taxes), 3500, 'taxe à part, jamais de TVA même si un taux est saisi');
  assert.equal(cts(r.debours), 12000, 'débours à part');
  assert.equal(cts(r.taxesEtDebours), 15500);
  assert.equal(cts(r.tva), cts(r.parTaux[0].tva), 'TVA du seul taux connu');
  // Une option non retenue sans taux ne bloque rien : elle n'entre pas au total.
  const o = calc(devis([bloc('b1', [
    ligne('l1', 'Menu', 10, 50, { tvaTaux: 8.1 }),
    ligne('l2', 'Animation', 1, 600, { option: { etat: 'proposee' } }),
  ])]));
  assert.deepEqual(o.erreurs, []);
  assert.ok(Array.isArray(o.lignes));
});

test('D10 : les taxes et débours sortent en projection à 0 %, avec leur genre', () => {
  const r = calc(devis([bloc('b1', [
    ligne('l1', 'Chambre', 2, 180, { tvaCode: 'CH-HEBERGEMENT', tvaTaux: 3.8 }),
    ligne('l2', 'Taxe de séjour', 4, 3, { genre: 'taxe' }),
    ligne('l3', 'Débours', 1, 50, { genre: 'debours' }),
  ])]));
  assert.deepEqual(r.lignes.map((l) => [l.id, l.tvaTaux, l.genre]), [['l1', 3.8, 'prestation'], ['l2', 0, 'taxe'], ['l3', 0, 'debours']]);
  assert.deepEqual(r.parTaux.map((g) => g.taux), [3.8]);
  assert.equal(cts(r.exclu) + cts(r.exonere) + cts(r.horsTva), 0, 'ni exclu ni exonéré');
});

test('taux daté : sans taux figé, le taux du code à la date ; un taux figé l\'emporte et l\'écart est signalé', () => {
  const contenu = devis([bloc('b1', [
    ligne('l1', 'Menu', 1, 100, { tvaCode: 'CH-NORMAL' }),
    ligne('l2', 'Panier', 1, 100, { tvaCode: 'CH-REDUIT' }),
    ligne('l3', 'Menu figé avant 2024', 1, 100, { tvaCode: 'CH-NORMAL', tvaTaux: 7.7 }),
  ])]);
  const en2023 = calc(contenu, '2023-12-31');
  assert.deepEqual(en2023.parTaux.map((g) => [g.taux, cts(g.base)]), [[7.7, 20000], [2.5, 10000]]);
  assert.deepEqual(en2023.ecartsTaux, []);
  const en2024 = calc(contenu, '2024-01-01');
  assert.deepEqual(en2024.parTaux.map((g) => [g.taux, cts(g.base)]), [[8.1, 10000], [7.7, 10000], [2.6, 10000]]);
  assert.deepEqual(en2024.ecartsTaux, [{ ligneId: 'l3', tvaCode: 'CH-NORMAL', tauxFige: 7.7, tauxEnVigueur: 8.1 }]);
  assert.ok(Array.isArray(en2024.lignes), 'un écart de taux ne bloque pas la projection');
  // Avant toute période connue, ou sans date : TVA à choisir, jamais deviné.
  assert.deepEqual(calc(contenu, '2017-06-01').erreurs.map((e) => e.ligneId), ['l1', 'l2']);
  assert.deepEqual(calc(contenu, null).erreurs.map((e) => e.ligneId), ['l1', 'l2']);
});

test('à 0 % : exclu du champ et exonéré restent distincts, la remise globale en fait deux parts', () => {
  const r = calc(devis([bloc('b1', [
    ligne('l1', 'Menu', 1, 900, { tvaCode: 'CH-NORMAL', tvaTaux: 8.1 }),
    ligne('l2', 'Salle', 1, 60, { tvaCode: 'CH-EXCLU', tvaTaux: 0 }),
    ligne('l3', 'Prestation exonérée', 1, 40, { tvaCode: 'CH-EXONERE', tvaTaux: 0 }),
  ])], { remiseGlobale: { type: 'pct', valeur: 10, libelle: 'Remise' } }));
  assert.equal(cts(r.exclu), 5400);
  assert.equal(cts(r.exonere), 3600);
  assert.deepEqual(r.repartitionRemise.map((p) => [p.taux, p.nature, cts(p.montant)]),
    [[8.1, 'imposable', -9000], [0, 'exclu', -600], [0, 'exonere', -400]]);
  const zero = r.lignes.filter((l) => l.id.startsWith('remise-globale') && l.tvaTaux === 0);
  assert.deepEqual(zero.map((l) => l.tvaCode).sort(), ['CH-EXCLU', 'CH-EXONERE']);
  assert.equal(r.lignes.reduce((s, l) => s + centimesLigne(l), 0), cts(r.total));
});

test('D11 : la projection porte les champs de ligneEnregistrable, genre, tvaCode, categorieId, et des nombres JSON', () => {
  const r = calculer(cas('cas1B'));
  r.lignes.forEach((l) => {
    assert.deepEqual(Object.keys(l), ['id', 'libelle', 'detail', 'quantite', 'prixUnitaire', 'tvaTaux', 'genre', 'tvaCode', 'categorieId']);
    assert.equal(typeof l.quantite, 'number');
    assert.equal(typeof l.prixUnitaire, 'number');
    assert.equal(typeof l.tvaTaux, 'number');
  });
  // Des chaînes saisies deviennent des nombres (la base lirait une chaîne comme 0).
  const s = calc(devis([bloc('b1', [ligne('l1', 'Vin', '12', '38,50', { tvaTaux: '8.1', categorieId: 'cat-boissons' })])]));
  assert.deepEqual(s.lignes[0], {
    id: 'l1', libelle: 'Vin', detail: '', quantite: 12, prixUnitaire: 38.5, tvaTaux: 8.1, genre: 'prestation', tvaCode: null, categorieId: 'cat-boissons',
  });
  // Les ids sont stables : le même contenu donne les mêmes lignes.
  assert.deepEqual(calculer(cas('cas5')).lignes, calculer(cas('cas5')).lignes);
});

test('D11 : remise en montant et ligne offerte, en lignes négatives au même taux', () => {
  const r = calc(devis([bloc('b1', [
    ligne('l1', 'Forfait boissons', 20, 35, { tvaTaux: 8.1, remise: { type: 'montant', valeur: 50 } }),
    ligne('l2', 'Apéritif', 20, 12, { tvaTaux: 8.1, offert: true }),
    ligne('l3', 'Chambre', 1, 200, { tvaTaux: 3.8, remise: { type: 'pct', valeur: 12.5 }, offert: true }),
  ])]));
  assert.deepEqual(r.lignes.map((l) => [l.id, l.quantite, l.prixUnitaire, l.tvaTaux]), [
    ['l1', 20, 35, 8.1], ['l1-remise', 1, -50, 8.1],
    ['l2', 20, 12, 8.1], ['l2-offert', 1, -240, 8.1],
    ['l3', 1, 200, 3.8], ['l3-remise', 1, -25, 3.8], ['l3-offert', 1, -175, 3.8],
  ]);
  assert.equal(cts(r.total), 65000);
  assert.equal(cts(r.offerts), -41500);
  assert.equal(r.lignes.reduce((s, l) => s + centimesLigne(l), 0), cts(r.total));
});

// D12 (lot 1) : le mode HT est arrivé au lot 6 ; ses tests vivent dans
// moteurHt.test.mjs. Un mode inconnu reste une erreur.
test('D12 : un mode de prix inconnu sort en erreur, sans projection', () => {
  const r = calc({ ...cas('cas3').saisie, prixMode: 'hors-taxe' });
  assert.deepEqual(r.erreurs, [{ motif: 'mode_inconnu' }]);
  assert.equal(r.lignes, null);
  assert.equal(r.total, 0);
});

test('D13 : un total par variante ; contractuel = la variante retenue, sinon la première', () => {
  const blocs = [
    bloc('b1', [ligne('l1', 'Menu standard', 40, 70, { tvaTaux: 8.1 })]),
    bloc('b2', [ligne('l2', 'Menu premium', 40, 95, { tvaTaux: 8.1 })]),
    bloc('b3', [ligne('l3', 'Chambres', 10, 200, { tvaTaux: 3.8 })]),
  ];
  const contenu = devis(blocs, {
    variantes: [
      { id: 'v1', nom: 'Proposition standard', blocs: ['b1', 'b3'] },
      { id: 'v2', nom: 'Proposition premium', blocs: ['b2', 'b3'] },
    ],
  });
  const sansChoix = calc(contenu);
  assert.deepEqual(sansChoix.variantes.map((v) => [v.id, v.nom, cts(v.total)]),
    [['v1', 'Proposition standard', 480000], ['v2', 'Proposition premium', 580000]]);
  assert.equal(sansChoix.varianteContractuelle, 'v1');
  assert.equal(cts(sansChoix.total), 480000);
  assert.deepEqual(sansChoix.lignes.map((l) => l.id), ['l1', 'l3'], 'l\'autre variante est absente de la projection');
  const retenue = calc({ ...contenu, varianteRetenue: 'v2' });
  assert.equal(retenue.varianteContractuelle, 'v2');
  assert.equal(cts(retenue.total), 580000);
  assert.deepEqual(retenue.lignes.map((l) => l.id), ['l2', 'l3']);
  assert.equal(cts(retenue.variantes[0].total), 480000, 'le total de chaque variante reste rendu');
  // Une variante retenue introuvable : la première.
  assert.equal(calc({ ...contenu, varianteRetenue: 'v9' }).varianteContractuelle, 'v1');
});

test('D13 : options, seule la retenue compte, le montant de chacune est rendu', () => {
  const r = calc(devis([bloc('b1', [
    ligne('l1', 'Menu', 25, 75, { tvaTaux: 8.1 }),
    ligne('l2', 'Apéritif', 25, 18, { tvaTaux: 8.1, option: { etat: 'retenue' } }),
    ligne('l3', 'Animation', 1, 600, { tvaTaux: 8.1, option: { etat: 'refusee' } }),
    ligne('l4', 'Vin', 25, 22, { tvaTaux: 8.1, option: { etat: 'proposee' }, remise: { type: 'pct', valeur: 10 } }),
    ligne('l5', 'Photographe', 1, 900, { tvaTaux: 8.1, option: {} }),
  ])]));
  assert.deepEqual(r.options.map((o) => [o.ligneId, o.etat, cts(o.montant)]), [
    ['l2', 'retenue', 45000], ['l3', 'refusee', 60000], ['l4', 'proposee', 49500], ['l5', 'proposee', 90000],
  ], 'une option sans état est proposée, donc hors total');
  assert.deepEqual(r.optionsHorsTotal.map((o) => o.ligneId), ['l3', 'l4', 'l5']);
  assert.equal(cts(r.total), 232500);
  assert.deepEqual(r.lignes.map((l) => l.id), ['l1', 'l2']);
});

test('D14 : quantité liée aux convives, menu à prix global ou détaillé', () => {
  const contenu = devis([
    {
      id: 'm1', type: 'menu', titre: 'Menu détaillé', prix: { mode: 'detaille', parPersonne: 999 },
      quantite: { lien: 'adultes', valeur: 10 }, tvaCode: 'CH-NORMAL',
      plats: [
        { id: 'p1', libelle: 'Entrée', prix: 18, retire: false },
        { id: 'p2', libelle: 'Plat', prix: '42.50', retire: false },
        { id: 'p3', libelle: 'Dessert', prix: 14, retire: true },
      ],
    },
    {
      id: 'm2', type: 'menu', titre: 'Menu enfant', prix: { mode: 'global', parPersonne: 35 },
      quantite: { lien: 'enfants', valeur: 1 }, tvaCode: 'CH-NORMAL', plats: [],
    },
    bloc('b1', [
      ligne('l1', 'Café', 50, 4, { tvaTaux: 8.1, quantiteLien: 'total' }),
      ligne('l2', 'Repas des prestataires', 2, 30, { tvaTaux: 8.1, quantiteLien: 'prestataires' }),
      ligne('l3', 'Chambres', 3, 200, { tvaTaux: 3.8, quantiteLien: 'heberges' }),
    ]),
  ], { convives: { adultes: 92, enfants: 8, prestataires: 6 } });
  const r = calc(contenu);
  assert.deepEqual(r.lignes.map((l) => [l.id, l.quantite, l.prixUnitaire]), [
    ['m1', 92, 60.5], ['m2', 8, 35], ['l1', 100, 4], ['l2', 6, 30], ['l3', 3, 200],
  ], 'détaillé : 18 + 42.50, le dessert retiré ne compte pas ; total = adultes + enfants ; sans convive lisible, la saisie reste');
  assert.equal(cts(r.total), 556600 + 28000 + 40000 + 18000 + 60000);
});

test('pur : le contenu et la liste des taux ne sont jamais écrits', () => {
  const avant = structuredClone(cas('cas5').saisie);
  const taux = structuredClone(TAUX);
  calculerDevis(cas('cas5').saisie, { taux: TAUX, date: DATE_CAS });
  assert.deepEqual(cas('cas5').saisie, avant);
  assert.deepEqual(TAUX, taux);
});

test('erreurs de structure : contenu illisible, version, bloc inconnu, remise globale trop forte', () => {
  assert.deepEqual(calculerDevis(null, { taux: TAUX, date: DATE_CAS }).erreurs, [{ motif: 'contenu_illisible' }]);
  assert.deepEqual(calc({ v: 1, blocs: [] }).erreurs, [{ motif: 'version_non_prise_en_charge' }]);
  const inconnu = calc(devis([{ id: 'x1', type: 'forfait_mixte' }]));
  assert.deepEqual(inconnu.erreurs, [{ blocId: 'x1', motif: 'bloc_inconnu' }]);
  assert.equal(inconnu.lignes, null);
  const tropForte = calc(devis([bloc('b1', [ligne('l1', 'Menu', 1, 100, { tvaTaux: 8.1 })])], {
    remiseGlobale: { type: 'montant', valeur: 150 },
  }));
  assert.deepEqual(tropForte.erreurs, [{ motif: 'remise_globale_invalide' }]);
  assert.equal(tropForte.lignes, null);
});

// D15 : un devis v1 devient un contenu v2 à un bloc « Lignes », taux conservés.
test('D15 : la projection de contenuDepuisLignes vaut le total stocké des six documents', () => {
  DOCUMENTS_PROD.forEach((d) => {
    const nom = d.numero || 'facture prévue';
    const contenu = contenuDepuisLignes(d.lignes);
    assert.equal(contenu.v, 2);
    assert.equal(contenu.blocs.length, 1, `${nom} : un seul bloc`);
    assert.equal(contenu.blocs[0].titre, 'Lignes');
    const r = calculerDevis(contenu, { taux: TAUX, date: DATE_CAS });
    assert.deepEqual(r.erreurs, [], `${nom} : aucune erreur`);
    assert.equal(r.lignes.reduce((s, l) => s + centimesLigne(l), 0), cts(d.stocke), `${nom} : projection contre le total stocké`);
    assert.equal(cts(r.total), cts(d.stocke), `${nom} : total du moteur`);
    assert.equal(cts(r.tva), cts(totaux(d.lignes).tva), `${nom} : même TVA que totaux()`);
    assert.deepEqual(r.lignes.map((l) => [l.id, l.tvaTaux]), d.lignes.map((l) => [l.id, l.tvaTaux]), `${nom} : taux conservés`);
    const deduites = r.lignes.filter((l) => l.deduction).map((l) => l.deduction);
    assert.deepEqual(deduites, d.lignes.filter((l) => l.deduction).map((l) => l.deduction), `${nom} : déductions gardées`);
  });
  // Un taux absent reste absent : TVA à choisir, jamais 8,1 % par défaut.
  const sansTaux = contenuDepuisLignes([{ id: 'a', libelle: 'Ligne', quantite: 1, prixUnitaire: 10 }]);
  assert.equal(sansTaux.blocs[0].lignes[0].tvaTaux, null);
  assert.deepEqual(calculerDevis(sansTaux, { taux: TAUX, date: DATE_CAS }).erreurs, [{ ligneId: 'a', motif: 'tva_a_choisir' }]);
});
