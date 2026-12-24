import test from 'node:test';
import assert from 'node:assert/strict';
import { computeListeCourses } from '../listeCourses.js';
import { payloadFicheGroupe } from '../pdfGroupe.js';
import { postesProduction } from '../choixMenu.js';
import { CAS, DATE_CAS, MENU_MODELE_CAS1, TAUX } from './casDevis.fixture.mjs';
import * as G from './gestes.js';
import { calculer, normaliser } from './gestes.js';
import {
  ajouterPlat, blocDepuisMenu, deplacerPlat, ecritureGroupeDepuisDevis, lierQuantiteMenu, lignesSupplements,
  menuEffectif, menuPersonnaliseDepuisDevis, poserPrixMenu, prixAAjuster, productionEffective, remplacerPlat,
  retablirPlat, retirerPlat, supprimerPlat, majBlocMenu,
} from './menuPersonnalise.js';

// Menus ajustés par devis (lot 3) : copie en bloc, gestes sur les plats,
// valeur écrite dans le groupe, et ce que la cuisine lit.

const ctx = { taux: TAUX, date: DATE_CAS };

// Le menu modèle du cas 1 au format de groupe_menus (useGroupeMenus).
const MODELE = {
  id: 'm-groupe-1',
  typeGroupe: 'groupe',
  numero: 1,
  nom: MENU_MODELE_CAS1.libelle,
  prixPax: MENU_MODELE_CAS1.prixParPersonne,
  description: 'Menu de saison',
  regles: { sections: { aperitif: { mode: 'table', nombre: 1, formules: [{ id: 'f1', label: 'Avec cocktail', prix: 9 }] } } },
  lignes: MENU_MODELE_CAS1.plats.map((p) => ({ ...p, parPersonne: 1, platId: `plat-${p.id}`, recetteIds: [] })),
};
const MENU_ENFANT = {
  id: 'm-groupe-9', typeGroupe: 'groupe', numero: 9, nom: 'Menu enfant', prixPax: 25, regles: {},
  lignes: [
    { id: 'e1', section: 'plat', libelle: 'Pâtes à la tomate', parPersonne: 1, recetteIds: ['r-pates'] },
    { id: 'e2', section: 'dessert', libelle: 'Glace vanille', parPersonne: 1 },
  ],
};
const COMPLEMENTS = { id: 'm-groupe-0', typeGroupe: 'groupe', numero: 0, nom: '', lignes: [], regles: {} };
const MENUS = [MODELE, MENU_ENFANT, COMPLEMENTS];
const menuDe = (t, n) => MENUS.find((m) => m.typeGroupe === t && m.numero === Number(n)) || null;

const avecBloc = (bloc, convives = { adultes: 30 }) => normaliser({ convives, blocs: [bloc], remiseGlobale: null });
const dessert = (bloc) => bloc.plats.find((p) => p.section === 'dessert').id;
// Chaîne de clés à toute profondeur : une clé de montant ne doit jamais
// partir dans le groupe.
const cles = (v, acc = []) => {
  if (Array.isArray(v)) v.forEach((x) => cles(x, acc));
  else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { acc.push(k); cles(x, acc); });
  return acc;
};

test('copie d’un menu en bloc : aucun champ perdu, le modèle intact', () => {
  const modele = { ...MODELE, lignes: [...MODELE.lignes, { id: 's1', section: 'stations', libelle: 'Raclette', prix: '6 CHF la portion', unite: 'portion', portionsParUnite: 1, minimum: 20, saison: 'hiver', moisDebut: 11, moisFin: 2, regime: 'vegetarien', chaud: true, premium: true, rubrique: 'Fromages', note: 'Four', description: 'Au feu de bois' }] };
  const avant = JSON.stringify(modele);
  const bloc = blocDepuisMenu(modele, { convives: { adultes: 30 }, copieLe: '2026-12-02T10:00:00Z' });
  assert.equal(bloc.type, 'menu');
  assert.equal(bloc.titre, 'Menu du groupe');
  assert.deepEqual(bloc.source, { typeGroupe: 'groupe', numero: 1, copieLe: '2026-12-02T10:00:00Z', prixModele: 65 });
  assert.deepEqual(bloc.prix, { mode: 'global', parPersonne: 65 });
  assert.deepEqual(bloc.quantite, { lien: 'adultes', valeur: 30 });
  assert.equal(bloc.tvaCode, null);
  assert.equal(bloc.tvaTaux, null);
  assert.deepEqual(bloc.regles, modele.regles);
  modele.lignes.forEach((l, i) => {
    const p = bloc.plats[i];
    Object.entries(l).forEach(([k, v]) => {
      if (k === 'prix') assert.equal(p.prixTexte, v);
      else assert.deepEqual(p[k], v, `champ ${k} de ${l.id}`);
    });
    assert.equal(p.prix, null);
    assert.equal(p.retire, false);
    assert.equal(p.origine, 'modele');
  });
  // Copie profonde : changer le bloc ne touche pas le modèle.
  bloc.regles.sections.aperitif.nombre = 4;
  bloc.plats[0].libelle = 'Autre';
  assert.equal(JSON.stringify(modele), avant);
});

test('retirer puis rétablir un plat : la ligne reste, barrée puis rendue', () => {
  const bloc = blocDepuisMenu(MODELE, { convives: { adultes: 30 } });
  const id = dessert(bloc);
  const retire = retirerPlat(avecBloc(bloc), bloc.id, id);
  const p = retire.blocs[0].plats.find((x) => x.id === id);
  assert.equal(p.retire, true);
  assert.equal(retire.blocs[0].plats.length, 3);
  assert.equal(prixAAjuster(retire.blocs[0]), true);
  // Un prix tapé à la main efface l'invite, revenir au prix du modèle la rend.
  const ajuste = poserPrixMenu(retire, bloc.id, 52);
  assert.equal(prixAAjuster(ajuste.blocs[0]), false);
  assert.equal(prixAAjuster(poserPrixMenu(ajuste, bloc.id, 65).blocs[0]), true);
  const rendu = retablirPlat(retire, bloc.id, id);
  assert.equal(rendu.blocs[0].plats.find((x) => x.id === id).retire, false);
  assert.equal(prixAAjuster(rendu.blocs[0]), false);
});

test('remplacer : l’ancien barré, le nouveau à sa suite, nouvel id, lien et rubrique', () => {
  const bloc = blocDepuisMenu(MODELE);
  const id = dessert(bloc);
  const choisi = { id: 'x9', section: 'plat', libelle: 'Fondant au chocolat', platId: 'plat-99', recetteIds: ['r1'], regime: 'vegetarien', prix: '8 CHF', retire: true, origine: 'modele', saison: 'ete' };
  const { contenu, id: nouvelId } = remplacerPlat(avecBloc(bloc), bloc.id, id, choisi);
  const plats = contenu.blocs[0].plats;
  const i = plats.findIndex((p) => p.id === id);
  assert.equal(plats[i].retire, true);
  const n = plats[i + 1];
  assert.equal(n.id, nouvelId);
  assert.notEqual(n.id, 'x9');
  assert.equal(n.section, 'dessert');
  assert.equal(n.origine, 'remplacement');
  assert.equal(n.remplace, id);
  assert.equal(n.retire, false);
  assert.equal(n.libelle, 'Fondant au chocolat');
  assert.equal(n.platId, 'plat-99');
  assert.deepEqual(n.recetteIds, ['r1']);
  assert.equal(n.prix, null);
  assert.equal(n.prixTexte, undefined);
  assert.equal(n.saison, undefined, 'la saison est celle du plat remplacé (aucune ici)');
  // Annuler le remplacement : le plat ajouté part, l’ancien revient.
  const annule = supprimerPlat(contenu, bloc.id, nouvelId);
  assert.deepEqual(annule.blocs[0].plats.map((p) => [p.id, p.retire]), bloc.plats.map((p) => [p.id, false]));
});

test('ajouter un plat : origine « ajout », au pied de sa rubrique, rubrique neuve à sa place', () => {
  const bloc = blocDepuisMenu(MODELE);
  let r = ajouterPlat(avecBloc(bloc), bloc.id, 'entree', { libelle: 'Velouté', recetteIds: ['r-v'] });
  let plats = r.contenu.blocs[0].plats;
  assert.deepEqual(plats.map((p) => p.section), ['entree', 'entree', 'plat', 'dessert']);
  assert.equal(plats[1].id, r.id);
  assert.equal(plats[1].origine, 'ajout');
  assert.equal(plats[1].parPersonne, 1);
  r = ajouterPlat(r.contenu, bloc.id, 'fromage', { libelle: 'Plateau' });
  plats = r.contenu.blocs[0].plats;
  assert.deepEqual(plats.map((p) => p.section), ['entree', 'entree', 'plat', 'fromage', 'dessert']);
  // Monter dans sa rubrique ; au bord, rien ne bouge.
  const monte = deplacerPlat(r.contenu, bloc.id, plats[1].id, -1);
  assert.equal(monte.blocs[0].plats[0].libelle, 'Velouté');
  assert.deepEqual(deplacerPlat(monte, bloc.id, monte.blocs[0].plats[0].id, -1).blocs[0].plats.map((p) => p.id), monte.blocs[0].plats.map((p) => p.id));
});

// Cas 1 du plan, saisi avec un vrai bloc menu.
function blocCas1(prix) {
  const bloc = blocDepuisMenu(MODELE, { convives: { adultes: 30 } });
  let c = avecBloc({ ...bloc, tvaCode: 'CH-NORMAL', tvaTaux: 8.1 });
  c = retirerPlat(c, bloc.id, dessert(bloc));
  c = poserPrixMenu(c, bloc.id, prix);
  return { c, id: bloc.id };
}

test('moteur : cas 1 A et B avec un vrai bloc menu, mêmes attendus que la fixture', () => {
  const a = calculer(blocCas1(58).c, ctx);
  const attenduA = CAS.find((x) => x.id === 'cas1A').attendu;
  assert.equal(a.total, attenduA.total);
  assert.equal(a.tva, attenduA.tva);
  const { c, id } = blocCas1(65);
  const b = calculer(majBlocMenu(c, id, { remise: { type: 'pct', valeur: 10 } }), ctx);
  const attenduB = CAS.find((x) => x.id === 'cas1B').attendu;
  assert.equal(b.total, attenduB.total);
  assert.equal(b.tva, attenduB.tva);
  assert.equal(b.brut, attenduB.brut);
});

test('menuPersonnaliseDepuisDevis : aucun montant, nul si identique au modèle', () => {
  const bloc = blocDepuisMenu(MODELE, { convives: { adultes: 30 } });
  const devis = { id: 'd1', numero: 'DEV-2026-0012', typeGroupe: 'groupe' };
  // Copie intacte, même prix renégocié : rien à écrire.
  assert.equal(menuPersonnaliseDepuisDevis(poserPrixMenu(avecBloc(bloc), bloc.id, 58), { devis, menuDe }), null);
  // Sans bloc menu : rien non plus.
  assert.equal(menuPersonnaliseDepuisDevis(normaliser({ blocs: [{ id: 'b', type: 'lignes', lignes: [] }] }), { devis, menuDe }), null);
  // Renommé : ce n’est plus le modèle.
  assert.notEqual(menuPersonnaliseDepuisDevis(majBlocMenu(avecBloc(bloc), bloc.id, { titre: 'Menu de Paul' }), { devis, menuDe }), null);

  const { c } = blocCas1(58);
  const v = menuPersonnaliseDepuisDevis(c, { devis, menuDe });
  assert.equal(v.v, 1);
  assert.equal(v.devisId, 'd1');
  assert.equal(v.devisNumero, 'DEV-2026-0012');
  assert.deepEqual(v.source, { typeGroupe: 'groupe', numero: 1 });
  assert.equal(v.menus.length, 1);
  assert.equal(v.menus[0].role, 'principal');
  assert.equal(v.menus[0].nombre, 30);
  assert.equal(v.menus[0].lignes.find((l) => l.section === 'dessert').retire, true);
  const k = cles(v);
  ['prix', 'prixPax', 'prixModele', 'prixTexte', 'supplement', 'parPersonneTarif', 'tvaTaux', 'remise'].forEach((m) => assert.ok(!k.includes(m), `clé ${m} absente`));
  assert.equal(v.menus[0].regles.sections.aperitif.formules[0].label, 'Avec cocktail');
});

test('menuPersonnaliseDepuisDevis : menu principal lié aux adultes, menus servis avec leur nombre', () => {
  const enfant = blocDepuisMenu(MENU_ENFANT);
  const principal = blocDepuisMenu(MODELE);
  let c = normaliser({ convives: { adultes: 92, enfants: 8 }, blocs: [enfant, principal] });
  c = lierQuantiteMenu(c, enfant.id, 'enfants');
  const v = menuPersonnaliseDepuisDevis(c, { devis: { id: 'd2', numero: 'DEV-2026-0013' }, menuDe });
  assert.deepEqual(v.menus.map((m) => [m.nom, m.role, m.quantiteLien, m.nombre]), [
    ['Menu enfant', 'servi', 'enfants', 8],
    ['Menu du groupe', 'principal', 'adultes', 92],
  ]);
  assert.deepEqual(v.source, { typeGroupe: 'groupe', numero: 1 });
});

const groupeCas1 = (menuPersonnalise = null) => ({
  id: 'g1', typeGroupe: 'groupe', menuNumero: 1, nbPax: 30, nbEnfants: 0, nbVegetariens: 0,
  dateEvenement: DATE_CAS, nom: 'Famille Rey', allergenesIds: [],
  choix: { sections: { entree: { items: [{ id: 'p1', libelle: 'Salade de saison' }] }, plat: { items: [{ id: 'p2', libelle: 'Suprême de volaille' }] }, dessert: { items: [{ id: 'p3', libelle: 'Tarte du jour' }] } } },
  menuPersonnalise,
});
const valeurCas1 = () => menuPersonnaliseDepuisDevis(blocCas1(58).c, { devis: { id: 'd1', numero: 'DEV-2026-0012' }, menuDe });

test('menuEffectif : ajusté, modèle, et source qui ne correspond plus', () => {
  const modele = menuEffectif(groupeCas1(), menuDe);
  assert.equal(modele.principal, MODELE);
  assert.equal(modele.ajuste, null);
  assert.equal(modele.ecart, null);
  assert.equal(modele.complements, COMPLEMENTS);

  const ajuste = menuEffectif(groupeCas1(valeurCas1()), menuDe);
  assert.ok(ajuste.ajuste);
  assert.equal(ajuste.ajuste.devisNumero, 'DEV-2026-0012');
  assert.deepEqual(ajuste.principal.lignes.map((l) => l.id), ['p1', 'p2']);
  assert.equal(ajuste.principal.prixPax, null);
  assert.equal(ajuste.principal.description, 'Menu de saison');
  assert.deepEqual(ajuste.ajuste.retires.map((l) => l.id), ['p3']);
  assert.equal(ajuste.ecart, null);

  // Un ancien bundle a changé le numéro du menu : on lit le modèle, et on le dit.
  const change = menuEffectif({ ...groupeCas1(valeurCas1()), menuNumero: 9 }, menuDe);
  assert.equal(change.principal, MENU_ENFANT);
  assert.equal(change.ajuste, null);
  assert.equal(change.ecart, 'menu_change');
});

test('productionEffective, cas 1 : dessert retiré, ni poste, ni courses, ni PDF', () => {
  const recettes = [
    { id: 'r-salade', nom: 'Salade', portions: 10, ingredients: [{ nom: 'Laitue', quantite: 1, unite: 'pièce' }] },
    { id: 'r-volaille', nom: 'Volaille', portions: 10, ingredients: [{ nom: 'Suprême', quantite: 10, unite: 'pièce' }] },
    { id: 'r-tarte', nom: 'Tarte', portions: 10, ingredients: [{ nom: 'Pâte brisée', quantite: 1, unite: 'pièce' }] },
  ];
  const plats = [
    { id: 'plat-p1', recettes: [{ recetteId: 'r-salade' }] },
    { id: 'plat-p2', recettes: [{ recetteId: 'r-volaille' }] },
    { id: 'plat-p3', recettes: [{ recetteId: 'r-tarte' }] },
  ];
  // Témoin : le modèle produit le dessert choisi.
  const avant = productionEffective({ groupe: groupeCas1(), menuDe, menus: MENUS });
  assert.deepEqual(avant.postes.map((p) => [p.section, p.portions]), [['entree', 30], ['plat', 30], ['dessert', 30]]);
  assert.deepEqual(avant.postes, postesProduction({ groupe: groupeCas1(), menu: MODELE, complements: COMPLEMENTS, menus: MENUS }).postes);

  const g = groupeCas1(valeurCas1());
  const apres = productionEffective({ groupe: g, menuDe, menus: MENUS });
  assert.deepEqual(apres.postes.map((p) => [p.section, p.portions]), [['entree', 30], ['plat', 30]]);
  assert.deepEqual(apres.aChoisir, []);

  const courses = computeListeCourses({ postes: apres.postes, plats, recettes, catalogue: [] });
  const noms = courses.items.map((i) => i.nom);
  assert.ok(noms.includes('Laitue') && noms.includes('Suprême'));
  assert.ok(!noms.includes('Pâte brisée'));

  const avecChoix = payloadFicheGroupe({ groupe: g, menu: apres.effectif.principal, production: apres }).payload;
  assert.ok(!JSON.stringify(avecChoix.sections).includes('Tarte du jour'));
  const saison = payloadFicheGroupe({ groupe: g, menu: apres.effectif.principal, production: null }).payload;
  assert.ok(!JSON.stringify(saison.sections).includes('Tarte du jour'));
  assert.ok(JSON.stringify(saison.sections).includes('Suprême de volaille'));
  // Le modèle, relu après : dessert et prix toujours là.
  assert.equal(MODELE.lignes.length, 3);
  assert.equal(MODELE.prixPax, 65);
});

test('productionEffective : un menu enfant servi à 8, sans choix', () => {
  const principal = blocDepuisMenu(MODELE);
  const enfant = blocDepuisMenu(MENU_ENFANT);
  let c = normaliser({ convives: { adultes: 22, enfants: 8 }, blocs: [principal, enfant] });
  c = lierQuantiteMenu(c, enfant.id, 'enfants');
  const v = menuPersonnaliseDepuisDevis(c, { devis: { id: 'd3', numero: 'DEV-2026-0014' }, menuDe });
  const g = { ...groupeCas1(v), nbPax: 30, nbEnfants: 8 };
  const prod = productionEffective({ groupe: g, menuDe, menus: MENUS });
  const servis = prod.postes.filter((p) => p.menuServi);
  assert.deepEqual(servis.map((p) => [p.sectionLabel, p.libelle, p.portions, p.couverts]), [
    ['Menu enfant', 'Pâtes à la tomate', 8, 8],
    ['Menu enfant', 'Glace vanille', 8, 8],
  ]);
  // Le menu principal reste produit pour les 22 adultes, choix compris.
  assert.deepEqual(prod.postes.filter((p) => !p.menuServi).map((p) => p.portions), [22, 22, 22]);
  // Identifiants des postes uniques (clés d’affichage).
  assert.equal(new Set(prod.postes.map((p) => p.ligneId)).size, prod.postes.length);
});

test('écriture à l’acceptation : création, groupe relié inchangé, nul seulement pour ce devis', () => {
  const { c } = blocCas1(58);
  const devis = { id: 'd1', numero: 'DEV-2026-0012', typeGroupe: 'groupe', menuNumero: 1, contenu: { ...c, convives: { adultes: 28, enfants: 2, vegetariens: 3, prestataires: 4 } } };
  const cree = ecritureGroupeDepuisDevis(devis, { menuDe });
  assert.equal(cree.champs.menuNumero, 1);
  assert.equal(cree.champs.typeGroupe, 'groupe');
  assert.equal(cree.champs.nbPax, 30, 'adultes + enfants, sans les prestataires');
  assert.equal(cree.champs.nbEnfants, 2);
  assert.equal(cree.champs.nbVegetariens, 3);
  assert.equal(cree.champs.menuPersonnalise.devisId, 'd1');

  // Groupe relié qui porte déjà tout : rien à écrire, il ne repasse pas en rouge.
  const groupe = { typeGroupe: 'groupe', menuNumero: 1, nbPax: 30, nbEnfants: 2, nbVegetariens: 3, menuPersonnalise: cree.champs.menuPersonnalise };
  assert.deepEqual(ecritureGroupeDepuisDevis(devis, { menuDe, groupe }).champs, {});

  // Copie identique au modèle : nul écrit seulement si le groupe portait un
  // menu ajusté de ce même devis.
  const intact = blocDepuisMenu(MODELE, { convives: { adultes: 30 } });
  const devisIntact = { ...devis, contenu: normaliser({ convives: { adultes: 30 }, blocs: [intact] }) };
  assert.equal(ecritureGroupeDepuisDevis(devisIntact, { menuDe, groupe }).champs.menuPersonnalise, null);
  const autre = { ...groupe, menuPersonnalise: { ...groupe.menuPersonnalise, devisId: 'autre' } };
  assert.ok(!('menuPersonnalise' in ecritureGroupeDepuisDevis(devisIntact, { menuDe, groupe: autre }).champs));
  assert.ok(!('menuPersonnalise' in ecritureGroupeDepuisDevis(devisIntact, { menuDe, groupe: { ...groupe, menuPersonnalise: null } }).champs));
});

test('suppléments d’un groupe relié : sans la ligne de menu ni la ligne enfant', () => {
  const groupe = {
    ...groupeCas1(), nbPax: 30, nbEnfants: 4,
    choix: { emprunts: [{ id: 'emp-1', section: 'plat', libelle: 'Filet de bœuf', supplement: 12, source: { typeGroupe: 'groupe', numero: 9, ligneId: 'e1' } }] },
  };
  const lignes = lignesSupplements({ groupe, menu: MODELE, complements: COMPLEMENTS, menus: MENUS });
  assert.deepEqual(lignes.map((l) => [l.libelle, l.prixUnitaire, l.quantiteLien]), [['Supplément, Filet de bœuf', 12, 'adultes']]);
  assert.equal(lignes[0].detail, '');
  assert.deepEqual(lignesSupplements({ groupe: groupeCas1(), menu: MODELE, complements: COMPLEMENTS, menus: MENUS }), []);
});

test('TVA et nettoyage d’un bloc menu : le taux se pose sur le bloc, la quantité suit les convives', () => {
  const bloc = blocDepuisMenu(MODELE, { convives: { adultes: 30 } });
  let c = avecBloc(bloc);
  assert.deepEqual(G.lignesSansTaux(c), [bloc.id]);
  assert.equal(calculer(c, ctx).erreurs[0].motif, 'tva_a_choisir');
  const r = G.appliquerTauxSansTaux(c, 'CH-NORMAL', ctx);
  assert.equal(r.n, 1);
  assert.equal(r.contenu.blocs[0].tvaTaux, 8.1);
  c = G.choisirTaux(c, bloc.id, 'code:CH-NORMAL', ctx);
  assert.equal(c.blocs[0].tvaCode, 'CH-NORMAL');
  assert.equal(G.choisirTaux(c, bloc.id, 'genre:taxe', ctx), c, 'un menu ne devient pas une taxe');
  assert.equal(G.mettreAJourTaux({ ...c, blocs: [{ ...c.blocs[0], tvaTaux: 7.7 }] }, ctx).n, 1);
  c = G.majConvives(retirerPlat(c, bloc.id, dessert(bloc)), { adultes: 32 });
  const propre = G.nettoyer(c);
  assert.equal(propre.blocs[0].quantite.valeur, 32);
  assert.equal(propre.blocs[0].plats.find((p) => p.section === 'dessert').retire, true);
  assert.equal(calculer(c, ctx).total, 32 * 65);
});

test('gestes de lignes à côté d’un bloc menu : jamais de ligne dans le bloc menu', () => {
  const menu = blocDepuisMenu(MODELE);
  const lignes = { id: 'b-l', type: 'lignes', titre: 'Boissons', lignes: [{ id: 'l1', libelle: 'Vin', quantite: 1, prixUnitaire: 30 }] };
  // Le menu en dernier : « Ajouter une ligne » va dans le dernier bloc de lignes.
  let c = normaliser({ convives: {}, blocs: [lignes, menu] });
  const r = G.ajouterLigne(c, null);
  assert.equal(r.contenu.blocs[0].lignes.length, 2);
  assert.equal(r.contenu.blocs[1].lignes, undefined);
  assert.equal(G.ajouterLigne(c, menu.id).contenu.blocs[0].lignes.length, 2);
  // Que des blocs menu : un bloc de lignes naît.
  const seul = G.ajouterLigne(normaliser({ blocs: [menu] }), null).contenu;
  assert.deepEqual(seul.blocs.map((b) => b.type), ['menu', 'lignes']);
  // Descendre au bord saute le bloc menu ; passer dans le bloc menu est refusé.
  c = normaliser({ convives: {}, blocs: [lignes, menu, { id: 'b-2', type: 'lignes', titre: 'Salle', lignes: [] }] });
  const d = G.deplacerLigne(c, 'l1', 1);
  assert.deepEqual(d.blocs.map((b) => (b.lignes || []).length), [0, 0, 1]);
  assert.equal(G.passerDansBloc(c, 'l1', menu.id), c);
  assert.equal(G.retirerLigne(c, 'l1').blocs[1].lignes, undefined);
  const dup = G.dupliquerBloc(c, menu.id);
  assert.equal(dup.contenu.blocs[2].type, 'menu');
  assert.equal(dup.contenu.blocs[2].lignes, undefined);
  assert.equal(dup.contenu.blocs[2].plats.length, 3);
});

test('un devis relié qui change de menu : numéro, type et type du groupe partent ensemble', () => {
  const vendre = (typeVendu, numero, groupe) => {
    const bloc = blocDepuisMenu({ ...MODELE, id: `${typeVendu}-${numero}`, typeGroupe: typeVendu, numero }, { convives: { adultes: 40 } });
    const { champs } = ecritureGroupeDepuisDevis({ id: 'd9', numero: 'D', typeGroupe: 'anniversaire', contenu: normaliser({ convives: { adultes: 40 }, blocs: [bloc] }) }, { menuDe, groupe: { typeGroupe: 'anniversaire', nbPax: 40, nbEnfants: 0, nbVegetariens: 0, menuPersonnalise: null, ...groupe } });
    return ['menuNumero', 'typeGroupe', 'menuType'].map((k) => (k in champs ? champs[k] : 'rien'));
  };
  assert.deepEqual(vendre('groupe', 3, { menuNumero: 3, menuType: null }), [3, 'anniversaire', 'groupe']);
  assert.deepEqual(vendre('groupe', 2, { menuNumero: 3, menuType: 'groupe' }), [2, 'anniversaire', 'groupe']);
  assert.deepEqual(vendre('anniversaire', 3, { menuNumero: 3, menuType: 'groupe' }), [3, 'anniversaire', null]);
  assert.deepEqual(vendre('groupe', 3, { menuNumero: 3, menuType: 'groupe' }), ['rien', 'rien', 'rien']);
});

test('suppléments : ni le nom de la fête ni le menu d’un autre type n’ajoutent une ligne à zéro', () => {
  [{ occasion: 'Baptême' }, { typeGroupe: 'anniversaire', menuType: 'groupe' }].forEach((plus) => {
    assert.deepEqual(lignesSupplements({ groupe: { ...groupeCas1(), ...plus }, menu: MODELE, complements: COMPLEMENTS, menus: MENUS }), []);
  });
});
