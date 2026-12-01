import test from 'node:test';
import assert from 'node:assert/strict';
import { totaux, centimes, centimesLigne } from '../facturation/calculs.js';
import {
  CAS, CAS_SANS_REMISE_NI_OPTION, CAS_AVEC_REMISE, DOCUMENTS_PROD,
  MENU_MODELE_CAS1, TAUX, DATE_CAS, TOTAL_BASE_PAR_CAS,
} from './casDevis.fixture.mjs';

// Lot 0 du chantier « devis Groupes et Mariages » (plan du 01.12.2026, section 4).
//
// Deux familles de tests :
//   1. Actifs. Ils rejouent les cinq cas avec le totaux() actuel de
//      facturation/calculs.js sur la projection plate, et recalculent les six
//      documents de production. Ils prouvent les attendus sur ce que
//      l'existant sait déjà calculer.
//   2. todo tant que moteur.js n'existe pas (lot 1). Dès que le fichier existe,
//      ils deviennent actifs, donc rouges tant que le moteur n'est pas juste.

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

// ── 2. moteur.js (lot 1) : todo tant que le fichier n'existe pas ───────────
const moteur = await import('./moteur.js').catch((e) => {
  if (e && e.code === 'ERR_MODULE_NOT_FOUND' && String(e.message).includes('moteur.js')) return null;
  throw e;
});
// Sans moteur.js, chaque test est déclaré todo sans corps : la suite reste verte et
// le compte des todo dit ce qui reste à écrire. Avec lui, les tests sont actifs.
const moteurTest = (nom, fn) => (moteur ? test(nom, fn) : test(nom, { todo: 'moteur.js absent (lot 1)' }));

const calculer = (c) => moteur.calculerDevis(c.saisie, { taux: TAUX, date: DATE_CAS });
// Seul endroit à adapter quand le lot 1 fixera la forme exacte de la sortie :
// les nombres attendus, eux, ne changent pas.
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
  moteurTest(`moteur, ${c.id} : total, TVA par taux, hors TVA, taxes et débours`, () => {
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

  moteurTest(`moteur, ${c.id} : la projection plate égale celle du plan et la valeur lue en base`, () => {
    const r = lire(calculer(c));
    assert.deepEqual(r.projection.map(triple).sort(), c.projection.map(triple).sort(), 'lignes projetées');
    assert.equal(r.projection.reduce((s, l) => s + centimesLigne(l), 0), cts(TOTAL_BASE_PAR_CAS[c.id]),
      'somme des lignes projetées contre groupe_lignes_total');
  });
});

moteurTest('moteur, cas 1 : le menu modèle reste à 65 CHF avec son dessert', () => {
  const avant = structuredClone(MENU_MODELE_CAS1);
  calculer(cas('cas1A'));
  calculer(cas('cas1B'));
  assert.deepEqual(MENU_MODELE_CAS1, avant, 'le modèle n\'est jamais écrit par le calcul');
  assert.equal(MENU_MODELE_CAS1.prixParPersonne, 65);
  assert.ok(MENU_MODELE_CAS1.plats.some((p) => p.section === 'dessert'));
});

moteurTest('moteur, cas 1 : retirer un plat ne change pas le prix, le renégocier est un geste explicite', () => {
  const b = lire(calculer(cas('cas1B')));
  assert.equal(cts(b.projection.reduce((s, l) => s + l.quantite * l.prixUnitaire, 0)), cts(cas('cas1B').attendu.total));
  const brut = b.projection.find((l) => l.prixUnitaire > 0);
  assert.equal(cts(brut.prixUnitaire), cts(65), 'le dessert retiré laisse le prix à 65');
});

moteurTest('moteur, cas 4 : les options non retenues sont hors total et gardent leur montant', () => {
  const r = lire(calculer(cas('cas4')));
  assert.deepEqual(
    r.optionsHorsTotal.map((o) => ({ libelle: o.libelle, montant: cts(o.montant), etat: o.etat })),
    cas('cas4').attendu.optionsHorsTotal.map((o) => ({ libelle: o.libelle, montant: cts(o.montant), etat: o.etat })),
  );
});

moteurTest('moteur, cas 5 : la remise globale se répartit au prorata, sans perdre un centime, jamais sur les taxes', () => {
  const r = lire(calculer(cas('cas5')));
  const a = cas('cas5').attendu;
  assert.equal(cts(r.remiseGlobale), cts(a.remiseGlobale), 'remise totale');
  const parTaux = (liste) => liste.map((p) => [p.taux, cts(p.montant)]).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(parTaux(r.repartitionRemise), parTaux(a.repartitionRemise), 'répartition par taux');
  assert.equal(r.repartitionRemise.reduce((s, p) => s + cts(p.montant), 0), cts(a.remiseGlobale), 'somme des parts');
  assert.equal(cts(r.taxesEtDebours), cts(a.taxesEtDebours), 'les taxes ne reçoivent aucune part');
});
