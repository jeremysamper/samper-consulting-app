// Catalogue au devis (lot 4b, D9 à D11) : tests purs, node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ajouterLigneLibre, ajouterPrestation, appliquerModele, blocDArrivee, categoriesAuChoix, contenuDeModele, devisVide,
  familleDuBloc, libelleCategorie, ligneDepuisPrestation, modelesDuType, resultatsAjout,
} from './catalogue.js';
import { calculer, contenuALOuverture, majLigne, nouveauBloc, nouvelleLigne, normaliser } from './gestes.js';
import { TAUX, DATE_CAS, CAS } from './casDevis.fixture.mjs';

const ctxTaux = { taux: TAUX, date: DATE_CAS };
const CATEGORIES = [
  { id: 'cat-boissons', famille: 'boissons', nom: 'Boissons', tvaCodeDefaut: 'CH-NORMAL', ordre: 2, actif: true },
  { id: 'cat-salle', famille: 'privatisation', nom: 'Privatisation', tvaCodeDefaut: 'CH-NORMAL', ordre: 3, actif: true },
  { id: 'cat-heb', famille: 'hebergement', nom: 'Hébergement', tvaCodeDefaut: null, ordre: 4, actif: true },
  { id: 'cat-vieille', famille: 'autre', nom: 'Ancienne', tvaCodeDefaut: null, ordre: 1, actif: false },
];
const prest = (id, categorieId, nom, extra = {}) => ({
  id, categorieId, nom, description: '', prixIndicatif: null, unite: 'forfait', quantiteLien: null,
  genre: 'prestation', tvaCode: null, actif: true, ordre: 1, ...extra,
});

test('ligneDepuisPrestation : copie nom, description en détail, prix, unité, lien, genre, catégorie et source', () => {
  const p = prest('p-forfait', 'cat-boissons', 'Forfait boissons', {
    description: 'Vins de la maison', prixIndicatif: 35, unite: 'personne', quantiteLien: 'adultes',
  });
  const l = ligneDepuisPrestation(p, { categories: CATEGORIES, convives: { adultes: 45 }, ...ctxTaux });
  assert.equal(l.libelle, 'Forfait boissons');
  assert.equal(l.detail, 'Vins de la maison');
  assert.equal(l.prixUnitaire, 35);
  assert.equal(l.unite, 'personne');
  assert.equal(l.quantiteLien, 'adultes');
  assert.equal(l.quantite, 45);
  assert.equal(l.genre, 'prestation');
  assert.equal(l.categorieId, 'cat-boissons');
  assert.deepEqual(l.source, { catalogueId: 'p-forfait' });
});

test('ligneDepuisPrestation : taux de la prestation, puis de la catégorie, puis à choisir', () => {
  const propre = ligneDepuisPrestation(prest('p1', 'cat-boissons', 'Vin', { tvaCode: 'CH-REDUIT' }), { categories: CATEGORIES, ...ctxTaux });
  assert.deepEqual([propre.tvaCode, propre.tvaTaux], ['CH-REDUIT', 2.6]);
  const herite = ligneDepuisPrestation(prest('p2', 'cat-salle', 'Location de salle'), { categories: CATEGORIES, ...ctxTaux });
  assert.deepEqual([herite.tvaCode, herite.tvaTaux], ['CH-NORMAL', 8.1]);
  const aChoisir = ligneDepuisPrestation(prest('p3', 'cat-heb', 'Suite'), { categories: CATEGORIES, ...ctxTaux });
  assert.deepEqual([aChoisir.tvaCode, aChoisir.tvaTaux], [null, null]);
  const sansCat = ligneDepuisPrestation(prest('p4', null, 'Divers'), { categories: CATEGORIES, ...ctxTaux });
  assert.deepEqual([sansCat.tvaCode, sansCat.tvaTaux], [null, null]);
});

test('ligneDepuisPrestation : le taux se fige à la date de l’événement', () => {
  const l = ligneDepuisPrestation(prest('p2', 'cat-salle', 'Location de salle'), { categories: CATEGORIES, taux: TAUX, date: '2023-06-01' });
  assert.equal(l.tvaTaux, 7.7);
});

test('ligneDepuisPrestation : taxe sans TVA, prix à saisir, sans lien la quantité vaut 1', () => {
  const t = ligneDepuisPrestation(prest('p5', 'cat-heb', 'Taxe de séjour', { genre: 'taxe', tvaCode: 'CH-EXCLU', quantiteLien: 'heberges' }), {
    categories: CATEGORIES, convives: { heberges: 20 }, ...ctxTaux,
  });
  assert.deepEqual([t.genre, t.tvaCode, t.tvaTaux, t.quantite], ['taxe', null, 0, 20]);
  const libre = ligneDepuisPrestation(prest('p6', 'cat-salle', 'Décoration'), { categories: CATEGORIES, ...ctxTaux });
  assert.equal(libre.prixUnitaire, 0);
  assert.equal(libre.quantite, 1);
});

test('blocDArrivee : bloc de la catégorie, sinon de sa famille, sinon aucun', () => {
  const contenu = normaliser({ blocs: [
    nouveauBloc({ id: 'b-resto', categorieId: 'restauration' }),
    nouveauBloc({ id: 'b-boissons-famille', categorieId: 'boissons' }),
    nouveauBloc({ id: 'b-salle', categorieId: 'cat-salle' }),
    nouveauBloc({ id: 'b-salle-2', categorieId: 'cat-salle' }),
  ] });
  assert.equal(blocDArrivee(contenu, 'cat-salle', CATEGORIES), 'b-salle-2');
  assert.equal(blocDArrivee(contenu, 'cat-boissons', CATEGORIES), 'b-boissons-famille');
  assert.equal(blocDArrivee(contenu, 'cat-heb', CATEGORIES), null);
  assert.equal(blocDArrivee(contenu, null, CATEGORIES), 'b-salle-2');
});

test('ajouterPrestation : dans le bloc de sa catégorie, ou dans un bloc neuf qui porte la catégorie', () => {
  const depart = normaliser({ blocs: [nouveauBloc({ id: 'b-salle', categorieId: 'cat-salle', lignes: [] })] });
  const dansBloc = ajouterPrestation(depart, prest('p2', 'cat-salle', 'Location de salle', { prixIndicatif: 500 }), { categories: CATEGORIES, ...ctxTaux });
  assert.equal(dansBloc.blocId, 'b-salle');
  assert.equal(dansBloc.blocNe, null);
  assert.equal(dansBloc.contenu.blocs[0].lignes[0].id, dansBloc.id);
  const neuf = ajouterPrestation(depart, prest('p7', 'cat-heb', 'Suite'), { categories: CATEGORIES, ...ctxTaux });
  assert.ok(neuf.blocNe);
  const bloc = neuf.contenu.blocs.find((b) => b.id === neuf.blocNe);
  assert.deepEqual([bloc.titre, bloc.categorieId, bloc.lignes.length], ['Hébergement', 'cat-heb', 1]);
});

test('cas 2 saisi par le champ Ajouter : salle au taux de sa catégorie, total 5240.00', () => {
  const prestations = [
    prest('dpre-forfait-boissons', 'cat-boissons', 'Forfait boissons', { prixIndicatif: 35, unite: 'personne', quantiteLien: 'adultes' }),
    prest('dpre-droit-bouchon', 'cat-boissons', 'Droit de bouchon', { prixIndicatif: 20, unite: 'bouteille' }),
    prest('dpre-location-salle', 'cat-salle', 'Location de salle', { prixIndicatif: 500 }),
  ];
  let c = contenuALOuverture({ nbPax: 45 });
  let r = ajouterLigneLibre(c, 'Menu', { categories: CATEGORIES, ...ctxTaux });
  c = majLigne(r.contenu, r.id, { prixUnitaire: 65, quantite: 45, tvaCode: 'CH-NORMAL', tvaTaux: 8.1 });
  prestations.forEach((p) => { r = ajouterPrestation(c, p, { categories: CATEGORIES, ...ctxTaux }); c = r.contenu; });
  const bouchon = c.blocs.flatMap((b) => b.lignes || []).find((l) => l.libelle === 'Droit de bouchon');
  c = majLigne(c, bouchon.id, { quantite: 12 });
  const calcul = calculer(c, ctxTaux);
  assert.deepEqual(calcul.erreurs, []);
  assert.equal(calcul.total, 5240);
  const attendu = CAS.find((x) => x.id === 'cas2T').attendu;
  assert.equal(calcul.total, attendu.total);
  assert.equal(calcul.tva, attendu.tva);
});

test('ajouterLigneLibre : au dernier bloc de lignes, avec le défaut de TVA de sa catégorie', () => {
  const c = normaliser({ blocs: [nouveauBloc({ id: 'b1', categorieId: 'cat-salle' })] });
  const r = ajouterLigneLibre(c, '  Vestiaire  ', { categories: CATEGORIES, ...ctxTaux });
  const l = r.contenu.blocs[0].lignes[0];
  assert.deepEqual([l.libelle, l.tvaCode, l.tvaTaux], ['Vestiaire', 'CH-NORMAL', 8.1]);
  const sansDefaut = ajouterLigneLibre(normaliser({ blocs: [nouveauBloc({ categorieId: 'restauration' })] }), 'Menu', { categories: CATEGORIES, ...ctxTaux });
  assert.equal(sansDefaut.contenu.blocs[0].lignes[0].tvaCode, null);
});

test('modèle : sans client, sans dates, sans convives ni notes internes ; prix et blocs gardés', () => {
  const contenu = {
    ...normaliser({
      convives: { adultes: 80, enfants: 4 },
      blocs: [nouveauBloc({ id: 'b1', titre: 'Boissons', categorieId: 'cat-boissons', lignes: [
        nouvelleLigne({ id: 'l1', libelle: 'Forfait', prixUnitaire: 35, quantiteLien: 'adultes', tvaCode: 'CH-NORMAL', tvaTaux: 8.1, noteInterne: 'client difficile' }),
        nouvelleLigne({ id: 'l2', libelle: '' }),
      ] })],
      remiseGlobale: { type: 'pct', valeur: 5, libelle: 'Fidélité' },
    }),
    clientNom: 'Famille Rochat', clientEmail: 'a@b.ch', dateEvenement: '2027-06-12', notes: 'interne',
  };
  const m = contenuDeModele(contenu);
  assert.deepEqual(Object.keys(m).sort(), ['blocs', 'prixMode', 'remiseGlobale', 'v']);
  const texte = JSON.stringify(m);
  ['Rochat', 'a@b.ch', '2027-06-12', 'interne', 'client difficile', 'convives'].forEach((x) => assert.ok(!texte.includes(x), x));
  assert.equal(m.blocs[0].lignes.length, 1, 'la ligne vide part');
  assert.equal(m.blocs[0].lignes[0].prixUnitaire, 35);
  assert.equal(m.blocs[0].lignes[0].quantiteLien, 'adultes');
  assert.equal(m.remiseGlobale.valeur, 5);
});

test('appliquerModele : remplit un devis vide, s’ajoute à la suite d’un devis rempli, ids neufs', () => {
  const modele = { id: 'mod-1', contenu: contenuDeModele(normaliser({ blocs: [
    nouveauBloc({ id: 'b1', titre: 'Salle', categorieId: 'cat-salle', lignes: [nouvelleLigne({ id: 'l1', libelle: 'Location de salle', prixUnitaire: 500, tvaCode: 'CH-NORMAL', tvaTaux: 7.7 })] }),
  ] })) };
  const vide = contenuALOuverture({ nbPax: 30 });
  assert.ok(devisVide(vide));
  const a = appliquerModele(vide, modele, ctxTaux);
  assert.equal(a.remplace, true);
  assert.equal(a.contenu.blocs.length, 1);
  assert.equal(a.contenu.convives.adultes, 30, 'les convives du devis restent');
  assert.notEqual(a.contenu.blocs[0].id, 'b1');
  assert.notEqual(a.contenu.blocs[0].lignes[0].id, 'l1');
  assert.equal(a.contenu.blocs[0].lignes[0].tvaTaux, 8.1, 'le taux est remis à la date du devis');
  assert.equal(a.contenu.blocs[0].source.modeleId, 'mod-1');
  const b = appliquerModele(a.contenu, modele, ctxTaux);
  assert.equal(b.remplace, false);
  assert.equal(b.contenu.blocs.length, 2);
  assert.notEqual(b.contenu.blocs[0].id, b.contenu.blocs[1].id);
});

test('modèles et catégories proposés : actifs, du type ou pour tous ; catégorie désactivée gardée si portée', () => {
  const modeles = [
    { id: 'a', nom: 'Mariage', typeGroupe: 'mariage', actif: true },
    { id: 'b', nom: 'Tous', typeGroupe: null, actif: true },
    { id: 'c', nom: 'Séminaire', typeGroupe: 'seminaire', actif: true },
    { id: 'd', nom: 'Ancien', typeGroupe: null, actif: false },
  ];
  assert.deepEqual(modelesDuType(modeles, 'mariage').map((m) => m.id), ['a', 'b']);
  assert.deepEqual(categoriesAuChoix(CATEGORIES).map((c) => c.id), ['cat-boissons', 'cat-salle', 'cat-heb']);
  assert.deepEqual(categoriesAuChoix(CATEGORIES, 'cat-vieille').map((c) => c.id)[0], 'cat-vieille');
  assert.equal(libelleCategorie('cat-salle', CATEGORIES), 'Privatisation');
  assert.equal(libelleCategorie('boissons', CATEGORIES), 'Boissons');
  assert.equal(familleDuBloc('cat-salle', CATEGORIES), 'privatisation');
  assert.equal(familleDuBloc('inconnu', CATEGORIES), 'autre');
});

test('resultatsAjout : requête vide, recherche par mots, prestations et catégories inactives écartées', () => {
  const prestations = [
    prest('p1', 'cat-boissons', 'Forfait boissons', { ordre: 1 }),
    prest('p2', 'cat-salle', 'Location de salle', { ordre: 1 }),
    prest('p3', 'cat-salle', 'Ancienne salle', { ordre: 2, actif: false }),
    prest('p4', 'cat-vieille', 'Tente', { ordre: 1 }),
  ];
  const menus = [
    { id: 'm1', typeGroupe: 'mariage', numero: 1, nom: 'Prestige', lignes: [{ libelle: 'Truite fumée' }] },
    { id: 'm2', typeGroupe: 'seminaire', numero: 2, nom: 'Midi', lignes: [] },
    { id: 'm0', typeGroupe: 'mariage', numero: 0, nom: 'Compléments', lignes: [] },
  ];
  const vide = resultatsAjout('', { prestations, categories: CATEGORIES, menus, modeles: [], typeGroupe: 'mariage' });
  assert.deepEqual(vide.catalogue.map((p) => p.id), ['p1', 'p2']);
  assert.deepEqual(vide.menus.map((m) => m.id), ['m1']);
  const salle = resultatsAjout('salle loc', { prestations, categories: CATEGORIES, menus, typeGroupe: 'mariage' });
  assert.deepEqual(salle.catalogue.map((p) => p.id), ['p2']);
  const truite = resultatsAjout('truite', { prestations, categories: CATEGORIES, menus, typeGroupe: 'seminaire' });
  assert.deepEqual(truite.menus.map((m) => m.id), ['m1']);
  const parCategorie = resultatsAjout('privatisation', { prestations, categories: CATEGORIES, menus, typeGroupe: 'mariage' });
  assert.deepEqual(parCategorie.catalogue.map((p) => p.id), ['p2']);
});
