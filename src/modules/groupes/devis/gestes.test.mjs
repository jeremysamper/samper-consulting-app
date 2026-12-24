import test from 'node:test';
import assert from 'node:assert/strict';
import { lignesEnregistrables, totaux } from '../facturation/calculs.js';
import { calculerDevis } from './moteur.js';
import { CAS, TAUX, DATE_CAS } from './casDevis.fixture.mjs';
import {
  ajouterBloc, ajouterLigne, appliquerTauxSansTaux, basculerOffert, blocDepuisLignesMenu, brouillonAProposer,
  calculer, changerFamille, choisirTaux, cleBrouillon, codesALaDate, contenuALOuverture, deplacerBloc, deplacerLigne,
  deplacerLigneAvant, dupliquerBloc, dupliquerLigne, lierQuantite, lignesSansTaux, majConvives, majLigne, memeTotal,
  mettreAJourTaux, nettoyer, normaliser, passerDansBloc, poserRemise, poserRemiseGlobale, preparerEnregistrement,
  retirerBloc, retirerLigne, saisirQuantite, trouverLigne, valeurTaux, libelleCourtTaux,
} from './gestes.js';

// Gestes de l'éditeur des devis v2 (lot 2) : purs, sur le contenu riche.

const ctx = { taux: TAUX, date: DATE_CAS };
const ligne = (id, libelle, quantite, prixUnitaire, extra = {}) => ({
  id, genre: 'prestation', libelle, detail: '', quantite, quantiteLien: null, unite: null, prixUnitaire,
  remise: null, offert: false, option: null, tvaCode: 'CH-NORMAL', tvaTaux: 8.1, categorieId: null, ...extra,
});
const base = () => normaliser({
  convives: { adultes: 92, enfants: 8 },
  blocs: [
    { id: 'b1', type: 'lignes', titre: 'Repas', categorieId: 'restauration', lignes: [ligne('a', 'Menu', 92, 145), ligne('b', 'Menu enfant', 8, 45)] },
    { id: 'b2', type: 'lignes', titre: 'Boissons', categorieId: 'boissons', lignes: [ligne('c', 'Forfait boissons', 92, 65)] },
  ],
});
const ordre = (c) => c.blocs.map((b) => `${b.id}:${b.lignes.map((l) => l.id).join(',')}`).join(' | ');

test('normaliser : une variante unique, miroir de l’ordre des blocs', () => {
  const c = deplacerBloc(base(), 'b2', -1);
  assert.deepEqual(c.variantes, [{ id: 'v1', nom: 'Proposition', blocs: ['b2', 'b1'] }]);
  assert.equal(c.varianteRetenue, null);
  assert.equal(c.v, 2);
  // Le moteur compte alors tous les blocs.
  assert.equal(calculer(c, ctx).total, 92 * 145 + 8 * 45 + 92 * 65);
});

test('dupliquer une ligne : copie juste après, nouvel id, rien de partagé', () => {
  const { contenu, id } = dupliquerLigne(base(), 'a');
  assert.notEqual(id, 'a');
  assert.equal(ordre(contenu), `b1:a,${id},b | b2:c`);
  const copie = trouverLigne(contenu, id).ligne;
  assert.equal(copie.libelle, 'Menu');
  const modifie = majLigne(contenu, id, { libelle: 'Autre' });
  assert.equal(trouverLigne(modifie, 'a').ligne.libelle, 'Menu');
});

test('dupliquer un bloc : nouveaux ids pour le bloc et ses lignes', () => {
  const { contenu, id } = dupliquerBloc(base(), 'b1');
  assert.equal(contenu.blocs.length, 3);
  assert.equal(contenu.blocs[1].id, id);
  const ids = contenu.blocs.flatMap((b) => b.lignes.map((l) => l.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(calculer(contenu, ctx).total, 2 * (92 * 145 + 8 * 45) + 92 * 65);
});

test('déplacer une ligne : monter, descendre, passer le bord d’un bloc', () => {
  let c = base();
  c = deplacerLigne(c, 'b', -1);
  assert.equal(ordre(c), 'b1:b,a | b2:c');
  c = deplacerLigne(c, 'b', -1); // déjà en tête du premier bloc : rien
  assert.equal(ordre(c), 'b1:b,a | b2:c');
  c = deplacerLigne(c, 'a', 1); // dernier de b1 : en tête de b2
  assert.equal(ordre(c), 'b1:b | b2:a,c');
  c = deplacerLigne(c, 'a', -1); // premier de b2 : à la fin de b1
  assert.equal(ordre(c), 'b1:b,a | b2:c');
  c = deplacerLigne(c, 'c', 1); // dernier du dernier bloc : rien
  assert.equal(ordre(c), 'b1:b,a | b2:c');
});

test('déplacer une ligne avant une autre, ou dans un autre bloc (poignée, Gérer)', () => {
  let c = deplacerLigneAvant(base(), 'c', 'b1', 'b');
  assert.equal(ordre(c), 'b1:a,c,b | b2:');
  c = passerDansBloc(c, 'a', 'b2');
  assert.equal(ordre(c), 'b1:c,b | b2:a');
  assert.equal(ordre(deplacerLigneAvant(c, 'c', 'b1', 'c')), ordre(c));
  assert.equal(ordre(deplacerLigneAvant(c, 'c', 'inconnu', null)), ordre(c));
  // La ligne prend la famille de son nouveau bloc (héritée par le moteur).
  const calc = calculerDevis(nettoyer(c), ctx);
  assert.equal(calc.categories.find((x) => x.categorieId === 'boissons').total, 92 * 145);
});

test('gestes des blocs : ajouter, renommer, famille, monter, retirer', () => {
  const r = ajouterBloc(base(), { titre: 'Hébergement', categorieId: 'hebergement' });
  assert.equal(r.contenu.blocs.at(-1).id, r.id);
  let c = changerFamille(r.contenu, 'b1', 'privatisation');
  assert.equal(c.blocs[0].categorieId, 'privatisation');
  c = deplacerBloc(c, r.id, -1);
  assert.deepEqual(c.blocs.map((b) => b.id), ['b1', r.id, 'b2']);
  c = retirerBloc(c, 'b1');
  assert.deepEqual(c.variantes[0].blocs, [r.id, 'b2']);
});

test('ajouter une ligne : TVA à choisir, au bloc donné ou au dernier, un bloc naît s’il n’y en a pas', () => {
  const r = ajouterLigne(base(), 'b1');
  const l = trouverLigne(r.contenu, r.id);
  assert.equal(l.bloc.id, 'b1');
  assert.equal(l.ligne.tvaCode, null);
  assert.equal(l.ligne.tvaTaux, null);
  assert.equal(trouverLigne(ajouterLigne(base()).contenu, ajouterLigne(base()).id), null); // ids frais à chaque appel
  const r2 = ajouterLigne(base());
  assert.equal(trouverLigne(r2.contenu, r2.id).bloc.id, 'b2');
  const vide = ajouterLigne(normaliser({ blocs: [] }));
  assert.equal(vide.contenu.blocs.length, 1);
  assert.equal(vide.contenu.blocs[0].lignes[0].id, vide.id);
});

test('une ligne vide ne compte pas et ne bloque pas ; remplie, elle demande son taux', () => {
  const r = ajouterLigne(base(), 'b2');
  assert.deepEqual(calculer(r.contenu, ctx).erreurs, []);
  assert.deepEqual(lignesSansTaux(r.contenu), []);
  const remplie = majLigne(r.contenu, r.id, { libelle: 'Vin', prixUnitaire: '40' });
  assert.deepEqual(lignesSansTaux(remplie), [r.id]);
  assert.deepEqual(calculer(remplie, ctx).erreurs.map((e) => e.motif), ['tva_a_choisir']);
  assert.equal(calculer(remplie, ctx).lignes, null);
});

test('quantité liée : suit les convives, une saisie à la main détache le lien', () => {
  let c = lierQuantite(base(), 'a', 'adultes');
  assert.equal(trouverLigne(c, 'a').ligne.quantiteLien, 'adultes');
  c = majConvives(c, { adultes: '95' });
  assert.equal(calculer(c, ctx).lignesCalculees.find((x) => x.ligneId === 'a').quantite, 95);
  assert.equal(nettoyer(c).blocs[0].lignes[0].quantite, 95, 'la quantité enregistrée suit les convives');
  c = saisirQuantite(c, 'a', '90');
  assert.equal(trouverLigne(c, 'a').ligne.quantiteLien, null);
  assert.equal(calculer(c, ctx).lignesCalculees.find((x) => x.ligneId === 'a').quantite, 90);
  c = majConvives(c, { adultes: '100' });
  assert.equal(calculer(c, ctx).lignesCalculees.find((x) => x.ligneId === 'a').quantite, 90, 'détachée, elle ne suit plus');
  // Délier garde la quantité affichée ; « total » = adultes + enfants.
  c = lierQuantite(c, 'b', 'total');
  assert.equal(calculer(c, ctx).lignesCalculees.find((x) => x.ligneId === 'b').quantite, 108);
  c = lierQuantite(c, 'b', null);
  assert.equal(trouverLigne(c, 'b').ligne.quantite, 108);
  // Vider un convive le retire ; la saisie reprend alors la main.
  c = majConvives(lierQuantite(c, 'c', 'prestataires'), { prestataires: '' });
  assert.equal(calculer(c, ctx).lignesCalculees.find((x) => x.ligneId === 'c').quantite, 92);
});

test('taux : codes en vigueur à la date, libellés lisibles, choix appliqué', () => {
  const codes = codesALaDate(TAUX, DATE_CAS);
  assert.deepEqual(codes.map((x) => x.label), ['8,1 %, taux normal', '3,8 %, hébergement', '2,6 %, taux réduit', 'Exonéré', 'Exclu du champ']);
  assert.equal(codesALaDate(TAUX, '2022-05-01')[0].taux, 7.7);
  const r = ajouterLigne(base(), 'b1', { libelle: 'Chambres', prixUnitaire: 260, quantite: 10 });
  let c = choisirTaux(r.contenu, r.id, 'code:CH-HEBERGEMENT', ctx);
  assert.deepEqual([trouverLigne(c, r.id).ligne.tvaCode, trouverLigne(c, r.id).ligne.tvaTaux], ['CH-HEBERGEMENT', 3.8]);
  assert.equal(valeurTaux(trouverLigne(c, r.id).ligne), 'code:CH-HEBERGEMENT');
  c = choisirTaux(c, r.id, 'genre:taxe', ctx);
  assert.equal(trouverLigne(c, r.id).ligne.genre, 'taxe');
  assert.equal(valeurTaux(trouverLigne(c, r.id).ligne), 'genre:taxe');
  assert.equal(calculer(c, ctx).taxes, 2600);
  c = choisirTaux(c, r.id, '', ctx);
  assert.equal(valeurTaux(trouverLigne(c, r.id).ligne), '');
  assert.deepEqual(lignesSansTaux(c), [r.id]);
  // Ligne v1 : un taux figé sans code se lit « fige » et ne change pas.
  assert.equal(valeurTaux({ tvaTaux: 8.1, tvaCode: null }), 'fige');
  assert.equal(choisirTaux(c, r.id, 'fige', ctx), c);
});

test('appliquer un taux aux lignes sans taux : toutes celles qui en manquent, pas les autres', () => {
  const sans = { tvaCode: null, tvaTaux: null };
  let c = normaliser({
    blocs: [{ id: 'b1', type: 'lignes', titre: 'Menu', lignes: [
      ligne('x', 'Cocktail', 100, 28, sans), ligne('y', 'Menu', 92, 145, sans),
      ligne('z', 'Chambres', 10, 260, { tvaCode: 'CH-HEBERGEMENT', tvaTaux: 3.8 }),
      ligne('t', 'Taxe de séjour', 20, 3.5, { genre: 'taxe', tvaCode: null, tvaTaux: 0 }),
    ] }],
  });
  assert.deepEqual(lignesSansTaux(c), ['x', 'y']);
  assert.equal(calculer(c, ctx).erreurs.length, 2);
  const r = appliquerTauxSansTaux(c, 'CH-NORMAL', ctx);
  assert.equal(r.n, 2);
  c = r.contenu;
  assert.deepEqual(lignesSansTaux(c), []);
  assert.equal(trouverLigne(c, 'z').ligne.tvaTaux, 3.8);
  assert.equal(trouverLigne(c, 't').ligne.genre, 'taxe');
  const calc = calculer(c, ctx);
  assert.deepEqual(calc.erreurs, []);
  assert.equal(calc.total, 2800 + 13340 + 2600 + 70);
  assert.equal(appliquerTauxSansTaux(c, 'CH-INCONNU', ctx).n, 0);
});

test('mettre à jour les taux : un taux figé d’une autre période reprend celui de la date', () => {
  const c = normaliser({ blocs: [{ id: 'b1', type: 'lignes', titre: 'Menu', lignes: [ligne('a', 'Menu', 10, 100, { tvaTaux: 7.7 })] }] });
  assert.equal(calculer(c, ctx).ecartsTaux.length, 1);
  const r = mettreAJourTaux(c, ctx);
  assert.equal(r.n, 1);
  assert.equal(trouverLigne(r.contenu, 'a').ligne.tvaTaux, 8.1);
  assert.equal(calculer(r.contenu, ctx).ecartsTaux.length, 0);
  assert.equal(mettreAJourTaux(r.contenu, ctx).n, 0);
});

test('remise, offert et remise globale passent par le moteur', () => {
  let c = poserRemise(base(), 'a', { type: 'pct', valeur: '10' });
  assert.equal(calculer(c, ctx).remiseLignes, -1334);
  c = basculerOffert(c, 'b');
  assert.equal(calculer(c, ctx).offerts, -360);
  c = poserRemiseGlobale(c, { type: 'montant', valeur: '100', libelle: ' Fidélité ' });
  const calc = calculer(c, ctx);
  assert.equal(calc.total, 92 * 145 - 1334 + 92 * 65 - 100);
  assert.equal(nettoyer(c).remiseGlobale.libelle, 'Fidélité');
  assert.equal(nettoyer(poserRemiseGlobale(c, { type: 'pct', valeur: '' })).remiseGlobale, null);
  assert.equal(nettoyer(poserRemise(c, 'a', { type: 'pct', valeur: '0' })).blocs[0].lignes[0].remise, null);
});

test('les cinq cas saisis par les gestes retrouvent les totaux de la fixture (cas à lignes)', () => {
  // Cas 3 : le mariage, tout en lignes ; la taxe de séjour par le choix « Taxe ».
  let c = normaliser({ convives: { adultes: 92, enfants: 8 }, blocs: [] });
  const poser = (bloc, libelle, quantite, prix, choix) => {
    const r = ajouterLigne(c, bloc, { libelle, quantite, prixUnitaire: prix });
    c = choisirTaux(r.contenu, r.id, choix, ctx);
  };
  let r = ajouterBloc(c, { titre: 'Repas', categorieId: 'restauration' }); c = r.contenu; const repas = r.id;
  poser(repas, 'Cocktail', 100, 28, 'code:CH-NORMAL');
  poser(repas, 'Menu gastronomique', 92, 145, 'code:CH-NORMAL');
  poser(repas, 'Menu enfant', 8, 45, 'code:CH-NORMAL');
  poser(repas, 'Forfait boissons', 92, 65, 'code:CH-NORMAL');
  r = ajouterBloc(c, { titre: 'Organisation', categorieId: 'organisation' }); c = r.contenu; const orga = r.id;
  poser(orga, 'Privatisation', 1, 2500, 'code:CH-NORMAL');
  poser(orga, 'Coordination', 1, 1200, 'code:CH-NORMAL');
  poser(orga, 'Prolongation', 2, 300, 'code:CH-NORMAL');
  r = ajouterBloc(c, { titre: 'Hébergement', categorieId: 'hebergement' }); c = r.contenu; const heb = r.id;
  poser(heb, 'Chambres doubles', 10, 260, 'code:CH-HEBERGEMENT');
  poser(heb, 'Taxe de séjour', 20, 3.5, 'genre:taxe');
  const calc = calculer(c, ctx);
  const attendu = CAS.find((x) => x.id === 'cas3').attendu;
  assert.equal(calc.total, attendu.total);
  assert.equal(calc.tva, attendu.tva);
  assert.deepEqual(calc.parTaux.map((g) => [g.taux, g.base, g.tva]), attendu.parTaux.map((g) => [g.taux, g.base, g.tva]));
  assert.equal(calc.taxesEtDebours, attendu.taxesEtDebours);
  // Cas 5 : TVA mixte et remise globale de 5 %.
  c = normaliser({ blocs: [] });
  r = ajouterBloc(c, { titre: 'Tout' }); c = r.contenu; const tout = r.id;
  poser(tout, 'Menu', 40, 80, 'code:CH-NORMAL');
  poser(tout, 'Panier', 40, 15, 'code:CH-REDUIT');
  poser(tout, 'Chambres', 30, 180, 'code:CH-HEBERGEMENT');
  poser(tout, 'Salle', 1, 400, 'code:CH-EXCLU');
  poser(tout, 'Taxe de séjour', 30, 3, 'genre:taxe');
  c = poserRemiseGlobale(c, { type: 'pct', valeur: 5, libelle: '' });
  const c5 = calculer(c, ctx);
  const a5 = CAS.find((x) => x.id === 'cas5').attendu;
  assert.equal(c5.total, a5.total);
  assert.equal(c5.tva, a5.tva);
  assert.equal(c5.remiseGlobale, a5.remiseGlobale);
});

test('préparation de l’enregistrement : contenu propre, lignes projetées, nb_pax, refus avec raison', () => {
  const form = { clientNom: 'Morand', dateEvenement: DATE_CAS };
  const r = ajouterLigne(base(), 'b2');
  const ok = preparerEnregistrement({ form, contenu: r.contenu, ...ctx });
  assert.equal(ok.erreur, undefined);
  assert.equal(ok.donnees.nbPax, 100);
  assert.equal(ok.donnees.contenu.blocs[1].lignes.length, 1, 'la ligne vide part');
  assert.equal(ok.total, 92 * 145 + 8 * 45 + 92 * 65);
  // La projection est ce que la base totalise, et lignesEnregistrables la garde telle quelle.
  assert.deepEqual(lignesEnregistrables(ok.donnees.lignes), ok.donnees.lignes);
  assert.equal(totaux(ok.donnees.lignes).total, ok.total);
  assert.ok(ok.donnees.lignes.every((l) => l.genre === 'prestation' && l.tvaCode === 'CH-NORMAL'));
  assert.equal(ok.donnees.lignes.find((l) => l.id === 'c').categorieId, 'boissons');
  assert.ok(memeTotal(totaux(ok.donnees.lignes).total, ok.total));
  assert.ok(!memeTotal(10, 10.01));

  assert.match(preparerEnregistrement({ form: { clientNom: ' ' }, contenu: base(), ...ctx }).erreur, /nom du client/);
  assert.match(preparerEnregistrement({ form, contenu: base(), taux: [], date: DATE_CAS }).erreur, /pas pu récupérer les taux de TVA/);
  const sansTaux = majLigne(base(), 'a', { tvaCode: null, tvaTaux: null });
  assert.equal(preparerEnregistrement({ form, contenu: sansTaux, ...ctx }).erreur, 'Une ligne est sans taux de TVA : choisissez son taux.');
  const deux = majLigne(sansTaux, 'b', { tvaCode: null, tvaTaux: null });
  assert.match(preparerEnregistrement({ form, contenu: deux, ...ctx }).erreur, /^2 lignes sans taux/);
});

test('ouverture d’un devis v1 : un bloc « Lignes », taux et total gardés (DEV-2026-0002)', () => {
  const lignesD2 = [
    { id: 'd2-l1', libelle: 'Menu Prestige', detail: 'Mariage n°3', quantite: 76, prixUnitaire: 119, tvaTaux: 8.1 },
    { id: 'd2-l2', libelle: 'Menu enfant', detail: '', quantite: 4, prixUnitaire: 35, tvaTaux: 8.1 },
    { id: 'd2-l3', libelle: 'Location de la salle', detail: '', quantite: 1, prixUnitaire: 600, tvaTaux: 8.1 },
    { id: 'd2-l4', libelle: 'Chambres des mariés, une nuit', detail: '', quantite: 2, prixUnitaire: 180, tvaTaux: 3.8 },
  ];
  const devis = { id: 'dv-2', nbPax: 80, lignes: lignesD2, contenu: null, clientNom: 'Léa Morand et Paul Fournier', dateEvenement: '2027-03-30' };
  const c = contenuALOuverture(devis);
  assert.equal(c.blocs.length, 1);
  assert.equal(c.blocs[0].titre, 'Lignes');
  assert.equal(c.blocs[0].categorieId, 'autre');
  assert.deepEqual(c.convives, { adultes: 80 });
  assert.ok(c.blocs[0].lignes.every((l) => valeurTaux(l) === 'fige'));
  const p = preparerEnregistrement({ form: devis, contenu: c, taux: TAUX, date: devis.dateEvenement });
  assert.equal(p.erreur, undefined);
  assert.equal(p.total, 10144);
  assert.equal(totaux(p.donnees.lignes).total, 10144);
  assert.equal(p.donnees.nbPax, 80, 'le nombre de personnes du devis v1 est gardé');
  assert.deepEqual(p.donnees.lignes.map((l) => [l.id, l.libelle, l.detail, l.quantite, l.prixUnitaire, l.tvaTaux]),
    lignesD2.map((l) => [l.id, l.libelle, l.detail, l.quantite, l.prixUnitaire, l.tvaTaux]));
  // Un devis v2 s'ouvre tel quel.
  const v2 = contenuALOuverture({ id: 'dv-9', contenu: p.donnees.contenu });
  assert.deepEqual(v2, p.donnees.contenu);
});

test('ouverture d’un devis neuf : convives du groupe, lignes du menu en bloc à taux à choisir', () => {
  const lignesMenu = [
    { libelle: 'Menu Prestige', detail: 'Mariage n°3', quantite: 46, quantiteLien: 'adultes', prixUnitaire: 119, tvaTaux: 8.1 },
    { libelle: 'Menu enfant', detail: '', quantite: 4, quantiteLien: 'enfants', prixUnitaire: 0, tvaTaux: 8.1 },
  ];
  const c = contenuALOuverture({ convives: { adultes: 46, enfants: 4, vegetariens: 0 }, lignes: lignesMenu });
  assert.deepEqual(c.convives, { adultes: 46, enfants: 4 });
  assert.equal(c.blocs[0].titre, 'Menu');
  assert.equal(c.blocs[0].categorieId, 'restauration');
  assert.deepEqual(c.blocs[0].lignes.map((l) => [l.quantiteLien, l.unite, l.tvaTaux]), [['adultes', 'personne', null], ['enfants', 'personne', null]]);
  assert.equal(calculer(c, ctx).erreurs.filter((e) => e.motif === 'tva_a_choisir').length, 2, 'le menu enfant à 0 a un nom : il compte et demande son taux');
  const vide = contenuALOuverture({});
  assert.equal(vide.blocs.length, 1);
  assert.equal(vide.blocs[0].lignes.length, 0);
  // « Remplir depuis le menu » : un bloc de plus, jamais à la place.
  const bloc = blocDepuisLignesMenu(lignesMenu);
  const avec = normaliser({ ...base(), blocs: [...base().blocs, bloc] });
  assert.equal(avec.blocs.length, 3);
  assert.equal(avec.blocs[0].lignes.length, 2);
});

test('brouillon local : clé par établissement et devis, proposé s’il est plus récent', () => {
  assert.equal(cleBrouillon('etab-1', 'dv-2'), 'sc_devis_brouillon:etab-1:dv-2');
  assert.equal(cleBrouillon('etab-1', null), 'sc_devis_brouillon:etab-1:nouveau');
  const b = { ts: Date.parse('2026-12-01T10:00:00Z'), form: {}, contenu: {} };
  assert.equal(brouillonAProposer(b, { id: 'dv-2', updatedAt: '2026-12-01T09:00:00Z' }), true);
  assert.equal(brouillonAProposer(b, { id: 'dv-2', updatedAt: '2026-12-01T11:00:00Z' }), false);
  assert.equal(brouillonAProposer(b, {}), true);
  assert.equal(brouillonAProposer(null, {}), false);
  assert.equal(brouillonAProposer({ ts: 1 }, {}), false);
});

test('libellé court du choix de TVA : celui du champ fermé', () => {
  const l = (extra) => ({ genre: 'prestation', tvaCode: null, tvaTaux: null, ...extra });
  assert.equal(libelleCourtTaux(l({ tvaCode: 'CH-NORMAL', tvaTaux: 8.1 }), ctx), '8,1 %');
  assert.equal(libelleCourtTaux(l({ tvaCode: 'CH-HEBERGEMENT', tvaTaux: 3.8 }), ctx), '3,8 %');
  assert.equal(libelleCourtTaux(l({ tvaCode: 'CH-REDUIT', tvaTaux: 2.6 }), ctx), '2,6 %');
  assert.equal(libelleCourtTaux(l({ tvaCode: 'CH-EXCLU', tvaTaux: 0 }), ctx), 'Exclu');
  assert.equal(libelleCourtTaux(l({ tvaCode: 'CH-EXONERE', tvaTaux: 0 }), ctx), 'Exonéré');
  assert.equal(libelleCourtTaux(l({ genre: 'taxe', tvaTaux: 0 }), ctx), 'Taxe');
  assert.equal(libelleCourtTaux(l({ genre: 'debours', tvaTaux: 0 }), ctx), 'Débours');
  assert.equal(libelleCourtTaux(l({}), ctx), 'À choisir');
  // Ligne v1 : taux figé sans code.
  assert.equal(libelleCourtTaux(l({ tvaTaux: 8.1 }), ctx), '8,1 %');
  assert.equal(libelleCourtTaux(l({ tvaTaux: 0 }), ctx), 'Hors TVA');
  // Code sans taux figé : celui de la date, sinon à choisir.
  assert.equal(libelleCourtTaux(l({ tvaCode: 'CH-NORMAL' }), ctx), '8,1 %');
  assert.equal(libelleCourtTaux(l({ tvaCode: 'CH-NORMAL' }), { taux: TAUX, date: '2010-01-01' }), 'À choisir');
});
