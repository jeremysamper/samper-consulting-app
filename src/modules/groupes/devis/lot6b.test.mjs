import test from 'node:test';
import assert from 'node:assert/strict';
import { centimes, totalLignes } from '../facturation/calculs.js';
import { lignesPdf, payloadDevis } from '../facturation/documents.js';
import * as G from './gestes.js';
import * as V from './variantes.js';
import * as C from './catalogue.js';
import { ID_MODELE_MARIAGE, MOMENTS_MARIAGE, modeleMariage, planCategoriesMariage } from './modeleMariage.js';
import { CAS, TAUX, DATE_CAS } from './casDevis.fixture.mjs';
import { CAS_HT } from './pariteHt.fixture.mjs';

// Lot 6b, gestes et écrans sans DOM : changer de mode, prix venus dans
// l'autre mode, forfait mixte, options d'un forfait, modèle mariage, PDF.

const ctx = { taux: TAUX, date: DATE_CAS };
const cas = (id) => CAS.find((c) => c.id === id);
const ligne = (id, libelle, quantite, prixUnitaire, extra = {}) => G.nouvelleLigne({ id, libelle, quantite, prixUnitaire, ...extra });
const normal = { tvaCode: 'CH-NORMAL', tvaTaux: 8.1 };
const hebergement = { tvaCode: 'CH-HEBERGEMENT', tvaTaux: 3.8 };
const reduit = { tvaCode: 'CH-REDUIT', tvaTaux: 2.6 };

// ── D7 : changer de mode ───────────────────────────────────────────────────
test('D7 : le cas 3 passé en HT tombe sur le total relevé en base au 6a', () => {
  const r = G.convertirMode(cas('cas3').saisie, 'ht', ctx);
  assert.equal(r.erreur, undefined);
  assert.equal(r.contenu.prixMode, 'ht');
  assert.equal(r.n, 8, 'huit prix convertis, la taxe de séjour ne change pas');
  const prix = r.contenu.blocs.flatMap((b) => b.lignes.map((l) => l.prixUnitaire));
  const attendus = CAS_HT.find((c) => c.id === 'cas3').lignesHt.map((l) => l.prixUnitaire);
  assert.deepEqual(prix, attendus);
  const calcul = G.calculer(r.contenu, ctx);
  assert.deepEqual(calcul.erreurs, []);
  assert.equal(calcul.total.toFixed(2), CAS_HT.find((c) => c.id === 'cas3').htConverti);
  assert.equal(totalLignes(calcul.lignes, 'ht'), calcul.total, 'la base totalise les lignes projetées au même centime');
  // Total HT, TVA par taux sur la base HT, total TTC.
  assert.equal(centimes(calcul.totalHt) + centimes(calcul.tva), centimes(calcul.total));
  calcul.parTaux.forEach((g) => assert.equal(centimes(g.ht) + centimes(g.tva), centimes(g.base)));
});

// Chaque conversion arrondit au centime : un aller et retour peut déplacer
// un prix d'un centime (134.14 x 1.081 = 145.005, arrondi à 145.01).
test('D7 : retour en TTC, prix reconvertis au centime, à un centime près de l\'origine', () => {
  const ht = G.convertirMode(cas('cas3').saisie, 'ht', ctx).contenu;
  const r = G.convertirMode(ht, 'ttc', ctx);
  assert.equal(r.contenu.prixMode, 'ttc');
  const prix = r.contenu.blocs.flatMap((b) => b.lignes.map((l) => l.prixUnitaire));
  assert.deepEqual(prix, [28, 145.01, 45, 65, 2500, 1200, 300, 260, 3.5]);
});

test('D7 : refusé tant qu\'une ligne est « TVA à choisir », avec la raison', () => {
  const c = G.normaliser({ blocs: [{ id: 'b1', type: 'lignes', titre: 'Repas', lignes: [ligne('l1', 'Menu', 10, 50)] }] });
  const r = G.convertirMode(c, 'ht', ctx);
  assert.match(r.erreur, /Il manque le taux de TVA/);
  assert.equal(r.contenu, undefined);
});

test('D7 : la remise globale en montant reste telle quelle et le dit', () => {
  const c = G.normaliser({
    blocs: [{ id: 'b1', type: 'lignes', titre: 'Repas', lignes: [ligne('l1', 'Menu', 10, 54.05, normal)] }],
    remiseGlobale: { type: 'montant', valeur: 20, libelle: '' },
  });
  const r = G.convertirMode(c, 'ht', ctx);
  assert.equal(r.remiseGardee, true);
  assert.equal(r.contenu.remiseGlobale.valeur, 20);
  assert.equal(r.contenu.blocs[0].lignes[0].prixUnitaire, 50);
});

test('D7 : le contenu enregistré porte le mode, la colonne le suit', () => {
  const ht = G.convertirMode(cas('cas3').saisie, 'ht', ctx).contenu;
  const p = G.preparerEnregistrement({ form: { clientNom: 'Client' }, contenu: ht, ...ctx });
  assert.equal(p.donnees.prixMode, 'ht');
  assert.equal(p.donnees.contenu.prixMode, 'ht');
  assert.equal(p.total.toFixed(2), '29450.32');
});

// ── Prix venus dans l'autre mode ───────────────────────────────────────────
test('prix du catalogue (TTC) dans un devis HT : converti au taux connu, marqué sinon', () => {
  const c = G.normaliser({ prixMode: 'ht', blocs: [{ id: 'b1', type: 'lignes', titre: 'Repas', lignes: [] }] });
  const avecTaux = C.ajouterPrestation(c, { id: 'p1', nom: 'Menu', prixIndicatif: 54.05, tvaCode: 'CH-NORMAL' }, { ...ctx, categories: [] });
  const l1 = avecTaux.contenu.blocs[0].lignes[0];
  assert.equal(l1.prixUnitaire, 50);
  assert.equal(l1.prixEn, undefined);
  const sansTaux = C.ajouterPrestation(c, { id: 'p2', nom: 'Décoration', prixIndicatif: 108.1 }, { ...ctx, categories: [] });
  const l2 = sansTaux.contenu.blocs[0].lignes[0];
  assert.equal(l2.prixUnitaire, 108.1);
  assert.equal(l2.prixEn, 'ttc');
  // Le taux choisi convertit le prix et retire la marque.
  const choisi = G.choisirTaux(sansTaux.contenu, l2.id, 'code:CH-NORMAL', ctx);
  const l3 = choisi.blocs[0].lignes[0];
  assert.equal(l3.prixUnitaire, 100);
  assert.equal(l3.prixEn, undefined);
  // Même chose par « Appliquer ce taux aux lignes sans taux ».
  const r = G.appliquerTauxSansTaux(sansTaux.contenu, 'CH-NORMAL', ctx);
  assert.equal(r.contenu.blocs[0].lignes[0].prixUnitaire, 100);
  assert.equal(r.contenu.blocs[0].lignes[0].prixEn, undefined);
  // Dans un devis TTC, rien ne change.
  const ttc = C.ajouterPrestation(G.normaliser({ blocs: [{ id: 'b1', type: 'lignes', titre: 'R', lignes: [] }] }), { id: 'p2', nom: 'D', prixIndicatif: 108.1 }, { ...ctx, categories: [] });
  assert.equal(ttc.contenu.blocs[0].lignes[0].prixEn, undefined);
});

test('prix d\'un menu (TTC) dans un devis HT : converti au choix du taux, marque jamais enregistrée', () => {
  const menu = G.menuAuMode({ id: 'm1', type: 'menu', titre: 'Menu', prix: { mode: 'global', parPersonne: 108.1 }, quantite: { lien: null, valeur: 10 }, plats: [{ id: 'p1', libelle: 'Plat', section: 'plat', prix: 54.05 }] }, 'ttc', 'ht', ctx);
  assert.equal(menu.prixEn, 'ttc');
  const c = G.normaliser({ prixMode: 'ht', blocs: [menu] });
  assert.equal(G.nettoyer(c).blocs[0].prixEn, undefined);
  const choisi = G.choisirTaux(c, 'm1', 'code:CH-NORMAL', ctx);
  assert.equal(choisi.blocs[0].prix.parPersonne, 100);
  assert.equal(choisi.blocs[0].plats[0].prix, 50);
  assert.equal(choisi.blocs[0].prixEn, undefined);
});

test('modèle TTC ajouté à un devis HT rempli : prix convertis au taux de chaque ligne', () => {
  const c = G.normaliser({ prixMode: 'ht', blocs: [{ id: 'b1', type: 'lignes', titre: 'R', lignes: [ligne('l1', 'Menu', 1, 50, normal)] }] });
  const modele = { id: 'mod1', contenu: { v: 2, prixMode: 'ttc', blocs: [{ id: 'x', type: 'lignes', titre: 'Nuit', lignes: [ligne('n1', 'Chambre', 1, 259.5, hebergement)] }] } };
  const r = C.appliquerModele(c, modele, ctx);
  assert.equal(r.remplace, false);
  assert.equal(r.contenu.prixMode, 'ht');
  assert.equal(r.contenu.blocs[1].lignes[0].prixUnitaire, 250);
});

// ── D9 : forfait mixte ─────────────────────────────────────────────────────
test('D9 : gestes du forfait, reste à répartir, nettoyage', () => {
  let c = G.normaliser({ convives: { adultes: 40 }, blocs: [] });
  const f = G.ajouterForfait(c, { titre: 'Forfait mariage' });
  c = f.contenu;
  c = G.majForfait(c, f.id, { prix: { mode: 'personne', montant: 100 } });
  const a = G.ajouterComposant(c, f.id, { libelle: 'Repas' });
  c = G.majComposant(a.contenu, f.id, a.id, { part: { type: 'montant', valeur: '72' } });
  c = G.choisirTauxComposant(c, f.id, a.id, 'code:CH-NORMAL', ctx);
  const b = G.ajouterComposant(c, f.id, { libelle: 'Nuitée' });
  c = G.majComposant(b.contenu, f.id, b.id, { part: { type: 'montant', valeur: '20' } });
  c = G.choisirTauxComposant(c, f.id, b.id, 'code:CH-HEBERGEMENT', ctx);
  const bloc = () => c.blocs.find((x) => x.id === f.id);
  assert.equal(G.resteForfait(bloc(), c.convives), 8);
  // Incomplet : l'enregistrement est refusé avec la raison.
  const refus = G.preparerEnregistrement({ form: { clientNom: 'C' }, contenu: c, ...ctx });
  assert.match(refus.erreur, /forfait est incomplet/);
  const d = G.ajouterComposant(c, f.id, { libelle: 'Petit-déjeuner' });
  c = G.majComposant(d.contenu, f.id, d.id, { part: { type: 'pct', valeur: '8,004' } });
  c = G.choisirTauxComposant(c, f.id, d.id, 'code:CH-REDUIT', ctx);
  // Un composant vide ne compte pas et part à l'enregistrement.
  c = G.ajouterComposant(c, f.id).contenu;
  assert.equal(G.resteForfait(bloc(), c.convives), 0);
  const propre = G.nettoyer(c);
  const fp = propre.blocs.find((x) => x.id === f.id);
  assert.equal(fp.composants.length, 3);
  assert.deepEqual(fp.composants[2].part, { type: 'pct', valeur: 8 });
  const p = G.preparerEnregistrement({ form: { clientNom: 'C' }, contenu: c, ...ctx });
  assert.equal(p.erreur, undefined);
  assert.equal(p.total, 4000);
  assert.deepEqual(p.donnees.lignes.map((l) => [l.libelle, l.prixUnitaire, l.tvaTaux, l.forfaitId]), [
    ['Repas', 2880, 8.1, f.id], ['Nuitée', 800, 3.8, f.id], ['Petit-déjeuner', 320, 2.6, f.id],
  ]);
});

test('D9 : un composant sans taux bloque le changement de mode ; un forfait complet se convertit', () => {
  const forfait = {
    id: 'f1', type: 'forfait', titre: 'F', categorieId: 'restauration', prix: { mode: 'global', montant: 108.1 }, quantite: { lien: null, valeur: 1 },
    composants: [{ id: 'c1', libelle: 'Repas', part: { type: 'montant', valeur: 108.1 }, tvaCode: null, tvaTaux: null }],
  };
  const c = G.normaliser({ blocs: [forfait] });
  assert.match(G.convertirMode(c, 'ht', ctx).erreur, /Il manque le taux de TVA/);
  const avec = G.choisirTauxComposant(c, 'f1', 'c1', 'code:CH-NORMAL', ctx);
  const r = G.convertirMode(avec, 'ht', ctx);
  assert.equal(r.contenu.blocs[0].prix.montant, 100);
  assert.deepEqual(r.contenu.blocs[0].composants[0].part, { type: 'montant', valeur: 100 });
});

test('D9 : un forfait en option, retenu, puis tranché à l\'acceptation', () => {
  const forfait = {
    id: 'f1', type: 'forfait', titre: 'Forfait', categorieId: 'restauration', prix: { mode: 'global', montant: 500 }, quantite: { lien: null, valeur: 1 },
    composants: [{ id: 'c1', libelle: 'Repas', part: { type: 'pct', valeur: 100 }, ...normal }],
  };
  let c = G.normaliser({ blocs: [forfait] });
  c = V.passerBlocEnOption(c, 'f1');
  assert.equal(V.blocEnOption(c.blocs[0]), true);
  assert.equal(G.calculer(c, ctx).total, 0);
  c = V.etatOption(c, 'f1', 'retenue');
  assert.equal(G.calculer(c, ctx).total, 500);
  const accepte = V.contenuAccepte(V.etatOption(c, 'f1', 'proposee'), {});
  assert.equal(accepte.blocs[0].option.etat, 'refusee');
  assert.equal(V.blocAUneOption(V.retirerOptionsDuBloc(c, 'f1').blocs[0]), false);
});

test('D9 : un bloc forfait dupliqué a des composants à lui', () => {
  const c = G.normaliser({ blocs: [{ id: 'f1', type: 'forfait', titre: 'F', prix: { mode: 'global', montant: 10 }, composants: [{ id: 'c1', libelle: 'A', part: { type: 'pct', valeur: 100 } }] }] });
  const r = G.dupliquerBloc(c, 'f1');
  const copie = r.contenu.blocs.find((b) => b.id === r.id);
  assert.notEqual(copie.composants[0].id, 'c1');
  assert.equal(copie.composants[0].libelle, 'A');
});

test('D9 : un forfait rempli n\'est pas un devis vide', () => {
  assert.equal(C.devisVide(G.normaliser({ blocs: [G.nouveauForfait()] })), true);
  assert.equal(C.devisVide(G.normaliser({ blocs: [G.nouveauForfait({ prix: { mode: 'personne', montant: 90 } })] })), false);
});

// ── D11 : une ligne par forfait au PDF ─────────────────────────────────────
test('D11 : les composants d\'un forfait se montrent en une ligne, taux mixte', () => {
  const lignes = [
    { id: 'l0', libelle: 'Apéritif', quantite: 10, prixUnitaire: 12, tvaTaux: 8.1 },
    { id: 'f1-c1', libelle: 'Repas', quantite: 1, prixUnitaire: 2880, tvaTaux: 8.1, forfaitId: 'f1', forfaitLibelle: 'Forfait mariage', forfaitQuantite: 40, forfaitPrix: 100 },
    { id: 'f1-c2', libelle: 'Nuitée', quantite: 1, prixUnitaire: 800, tvaTaux: 3.8, forfaitId: 'f1', forfaitLibelle: 'Forfait mariage', forfaitQuantite: 40, forfaitPrix: 100 },
    { id: 'f1-c3', libelle: 'Petit-déjeuner', quantite: 1, prixUnitaire: 320, tvaTaux: 2.6, forfaitId: 'f1', forfaitLibelle: 'Forfait mariage', forfaitQuantite: 40, forfaitPrix: 100 },
  ];
  const sortie = lignesPdf(lignes);
  assert.equal(sortie.length, 2);
  assert.deepEqual(
    { libelle: sortie[1].libelle, quantite: sortie[1].quantite, prix: sortie[1].prixUnitaire, tva: sortie[1].tvaTexte, montant: sortie[1].montant },
    { libelle: 'Forfait mariage', quantite: 40, prix: 100, tva: 'mixte', montant: 4000 },
  );
  // Un document TTC ne porte aucun champ du mode HT.
  const p = payloadDevis({ numero: 'DEV-1', clientNom: 'C', lignes: lignes.slice(0, 1), total: 120, prixMode: 'ttc' }, { reglages: {}, etablissementNom: 'X' });
  assert.equal('prixMode' in p, false);
  assert.equal('ecart' in p, false);
  const h = payloadDevis({ numero: 'DEV-1', clientNom: 'C', lignes: lignes.slice(0, 1), total: 129.72, prixMode: 'ht' }, { reglages: {}, etablissementNom: 'X' });
  assert.equal(h.prixMode, 'ht');
  assert.equal(h.totaux.total, 129.72);
});

// ── D10 : modèle mariage ───────────────────────────────────────────────────
test('D10 : catégories du modèle mariage, reprises ou à créer', () => {
  const existantes = [
    { id: 'cat-r', nom: 'Restauration', famille: 'restauration', ordre: 1, actif: true },
    { id: 'cat-b-off', nom: 'boissons', famille: 'boissons', ordre: 2, actif: false },
    { id: 'cat-b', nom: 'Boissons', famille: 'boissons', ordre: 3, actif: true },
    { id: 'cat-x', nom: 'Hébergement', famille: 'autre', ordre: 4, actif: true },
  ];
  const plan = planCategoriesMariage(existantes);
  assert.deepEqual(plan.ids, { restauration: 'cat-r', boissons: 'cat-b' });
  assert.deepEqual(plan.aCreer.map((c) => [c.cle, c.nom, c.famille, c.ordre]), [
    ['privatisation', 'Privatisation', 'privatisation', 5],
    ['hebergement', 'Hébergement', 'hebergement', 6],
    ['organisation', 'Organisation et logistique', 'organisation', 7],
  ]);
  assert.deepEqual(planCategoriesMariage(null), { ids: {}, aCreer: [] });
});

test('D10 : le modèle mariage remplit un devis vide de huit blocs vides, mode du devis gardé', () => {
  const m = modeleMariage({ restauration: 'cat-r', boissons: 'cat-b' });
  assert.equal(m.id, ID_MODELE_MARIAGE);
  assert.equal(m.contenu.blocs.length, MOMENTS_MARIAGE.length);
  assert.deepEqual(m.contenu.blocs.map((b) => b.titre), ["Vin d'honneur", 'Repas', 'Boissons', 'Soirée', 'Nuit', 'Lendemain', 'Hébergement', 'Organisation']);
  assert.deepEqual(m.contenu.blocs.map((b) => b.categorieId), ['cat-r', 'cat-r', 'cat-b', 'privatisation', 'cat-r', 'cat-r', 'hebergement', 'organisation']);
  const vide = G.contenuALOuverture({});
  const ht = { ...vide, prixMode: 'ht' };
  const r = C.appliquerModele(ht, m, ctx);
  assert.equal(r.remplace, true);
  assert.equal(r.contenu.prixMode, 'ht');
  assert.equal(r.contenu.blocs.length, 8);
  assert.ok(r.contenu.blocs.every((b) => b.type === 'lignes' && b.lignes.length === 0 && b.source.modeleId === ID_MODELE_MARIAGE));
  // Toujours vide : rien ne s'enregistre de plus qu'un devis vide.
  assert.equal(C.devisVide(r.contenu), true);
});
