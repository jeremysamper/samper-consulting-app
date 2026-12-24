import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aDesPlats, accorder, ajouterMoment, deplacerRepas, derouleDepuisBase, derouleEcrit, derouleVersBase, heureDeFin, heurePrincipale, lieuxConnus, lireMoments, menuEcrit,
  momentEnClair, nouveauMoment, platsDuMoment, postesDuDeroule, relierDeroule, relierPlat, sansLiensPerdus,
} from './deroule.js';
import { libelleDuGroupe, libelleMenuDuGroupe, motMenu, typeMenu } from './typesGroupe.js';
import { menuEffectif, productionEffective } from './devis/menuPersonnalise.js';
import { calculerSynthese } from './calculSynthese.js';
import { payloadFicheGroupe } from './pdfGroupe.js';

const m = (heure, titre, reste = {}) => nouveauMoment({ heure, titre, ...reste });
const JOURNEE = [m('17:00', 'Apéritif', { lieu: 'Terrasse', nb: 120 }), m('19:30', 'Repas'), m('', 'Soirée', { fin: '02:00' }), m('00:00', 'En-cas'), m('10:00', 'Brunch du lendemain')];

test('la journée se range dans son ordre, minuit et le lendemain à la fin', () => {
  const melange = [JOURNEE[4], JOURNEE[1], JOURNEE[2], JOURNEE[3], JOURNEE[0]];
  assert.deepEqual(derouleEcrit(melange).map((x) => x.titre), ['Apéritif', 'Repas', 'Soirée', 'En-cas', 'Brunch du lendemain']);
  // Une ligne laissée vide ne s'écrit pas.
  assert.equal(derouleEcrit([...JOURNEE, nouveauMoment()]).length, 5);
});

test('ce que la base contient se relit sans jamais casser', () => {
  assert.deepEqual(lireMoments(null), []);
  assert.deepEqual(lireMoments({ a: 1 }), []);
  const [x] = lireMoments([{ heure: '19:30:00', fin: '25:00', titre: ' Repas ', nb: '80', liens: [], plats: null }, null, 'x', {}]);
  assert.deepEqual({ ...x }, { id: 'm-1', heure: '19:30', fin: '', titre: 'Repas', lieu: '', nb: 80, plats: '', liens: {} });
});

test("l'heure du groupe est celle de son repas, et l'une suit l'autre", () => {
  assert.equal(heurePrincipale(JOURNEE), '19:30');
  assert.equal(heurePrincipale(JOURNEE, 'seminaire'), '17:00');
  assert.equal(heurePrincipale([m('18:00', 'Apéritif')], 'apero_dinatoire'), '18:00');
  assert.equal(heurePrincipale([m('18:00', 'Apéritif')]), '');
  assert.equal(heureDeFin(JOURNEE), '02:00');
  const d = { type: 'mariage', heure: '19:30', deroule: JOURNEE };
  assert.equal(accorder(d, { heure: '20:00' }).deroule[1].heure, '20:00');
  assert.equal(accorder(d, { deroule: deplacerRepas(JOURNEE, '19:30', '20:15') }).heure, '20:15');
  // Une heure de groupe choisie à part ne bouge pas.
  assert.equal('heure' in accorder({ ...d, heure: '18:00' }, { deroule: deplacerRepas(JOURNEE, '19:30', '20:15') }), false);
  // Ni en passant par une heure de repas effacée puis retapée.
  const efface = JOURNEE.map((x) => (x.titre === 'Repas' ? { ...x, heure: '' } : x));
  assert.equal('heure' in accorder({ ...d, heure: '18:00', deroule: efface }, { deroule: deplacerRepas(JOURNEE, '19:30', '20:15') }), false);
  // Un repas posé dans un déroulé qui n'en avait pas donne son heure au groupe.
  assert.equal(accorder({ ...d, heure: '18:00', deroule: [JOURNEE[0]] }, { deroule: JOURNEE }).heure, '19:30');
  // Un café posé avant midi : l'heure du groupe reste celle du repas de midi.
  const journee = [m('08:30', "Café d'accueil"), m('12:00', 'Repas de midi')];
  assert.deepEqual(deplacerRepas(journee, '12:00', '12:30', 'seminaire').map((x) => x.heure), ['08:30', '12:30']);
  assert.deepEqual(deplacerRepas(journee, '08:30', '09:00', 'seminaire').map((x) => x.heure), ['09:00', '12:00']);
  assert.equal(deplacerRepas(journee, '07:00', '09:00', 'seminaire'), journee);
  assert.equal(deplacerRepas([m('17:00', 'Apéritif')], '17:00', '18:00')[0].heure, '17:00');
  assert.deepEqual(accorder(d, { nom: 'X' }), { nom: 'X' });
});

test('un moment ajouté prend sa place dans la journée', () => {
  let d = [];
  ['Repas', 'Apéritif', 'Soirée', 'Cérémonie'].forEach((titre) => { d = ajouterMoment(d, titre); });
  assert.deepEqual(d.map((x) => x.titre), ['Cérémonie', 'Apéritif', 'Repas', 'Soirée']);
  assert.equal(ajouterMoment(d, 'Feu d’artifice').at(-1).titre, 'Feu d’artifice');
});

test("un menu collé se lit plat par plat, avec ses rubriques et ses nombres", () => {
  const plats = platsDuMoment(m('19:30', 'Repas', { plats: `Entrée : Truite fumée
Plats
- 45 x Filet de bœuf
* Risotto (12)
Dessert:
Tarte aux abricots : 60
Mini éclair, 3 par personne

Fromages` }));
  assert.deepEqual(plats.map((p) => [p.section, p.libelle, p.nombre, p.parPersonne]), [
    ['entree', 'Truite fumée', null, 1], ['plat', 'Filet de bœuf', 45, 1], ['plat', 'Risotto', 12, 1],
    ['dessert', 'Tarte aux abricots', 60, 1], ['dessert', 'Mini éclair', null, 3], ['fromage', 'Fromages', null, 1],
  ]);
  assert.equal(platsDuMoment(m('17:00', 'Apéritif', { plats: 'Croûtes au fromage' }))[0].section, 'aperitif');
  assert.deepEqual(platsDuMoment(m('', 'Repas')), []);
});

const lire = (plats, titre = 'Repas') => platsDuMoment(m('19:30', titre, { plats }));

test('un plat qui porte un nom de service reste un plat', () => {
  assert.deepEqual(lire('Amuse-bouche\nFoie gras mi-cuit\nTrou normand\nFilet de bœuf Rossini\nFromages\nPièce montée (60)\nMignardises').map((p) => [p.section, p.libelle, p.nombre]), [
    ['aperitif', 'Amuse-bouche', null], ['plat', 'Foie gras mi-cuit', null], ['trou', 'Trou normand', null], ['plat', 'Filet de bœuf Rossini', null],
    ['fromage', 'Fromages', null], ['gateau', 'Pièce montée', 60], ['mignardises', 'Mignardises', null],
  ]);
  assert.deepEqual(lire('Pièce montée', 'Gâteau').map((p) => [p.section, p.libelle]), [['gateau', 'Pièce montée']]);
  // Suivi de deux points, c'est un titre ; sans rien derrière, un plat.
  assert.deepEqual(lire('Mignardises :\nMacaron\nCannelé\nPièce montée :').map((p) => [p.section, p.libelle]), [['mignardises', 'Macaron'], ['mignardises', 'Cannelé'], ['gateau', 'Pièce montée']]);
  assert.deepEqual(lire('Plat\nTruite\nTrou normand : sorbet pomme\nFilet de bœuf').map((p) => [p.section, p.libelle]), [['plat', 'Truite'], ['trou', 'Sorbet pomme'], ['plat', 'Filet de bœuf']]);
});

test('un plat végétarien se fait pour les végétariens', () => {
  const postes = (plats, reste = {}) => postesDuDeroule({ nbPax: 45, nbVegetariens: 4, deroule: [m('19:30', 'Repas', { plats })], ...reste }).map((p) => [p.libelle, p.portions, p.vege]);
  const attendu = [['Filet de bœuf', 45, false], ['Risotto', 4, true], ['Tarte', 45, false]];
  assert.deepEqual(postes('Plat : filet de bœuf\nVégétarien : risotto\nTarte'), attendu);
  assert.deepEqual(postes('Filet de bœuf\nOption végétarienne\nRisotto\nTarte'), attendu);
  assert.deepEqual(postes('Filet de bœuf\n6 végétariens : risotto\nTarte'), [attendu[0], ['Risotto', 6, true], attendu[2]]);
  assert.deepEqual(postes('Filet de bœuf\nVégétariens (6) :\nRisotto\nTarte'), [attendu[0], ['Risotto', 6, true], attendu[2]]);
  // Sans leur nombre, le nom du plat le dit.
  assert.deepEqual(postes('Végétarien : risotto', { nbVegetariens: null }), [['Risotto, végétarien', 45, false]]);
  // Un compte seul ne prend pas le plat d'après.
  assert.deepEqual(postes('Filet de bœuf\n4 végétariens\nTarte'), [attendu[0], ['Végétariens', 4, false], attendu[2]]);
  assert.deepEqual(postes('Végétariens : 5 personnes'), [['Végétariens', 5, false]]);
  assert.deepEqual(postes('Tarte\nVégétarien'), [attendu[2], ['Végétarien', 45, false]]);
});

test('les nombres se lisent comme la brigade les écrit', () => {
  const lu = (ligne) => { const [p, ...reste] = lire(ligne); assert.equal(reste.length, 0, ligne); return [p.libelle, p.nombre, p.parPersonne]; };
  [
    'Bœuf x 45', 'Bœuf x45', 'Bœuf, x 45', 'Bœuf x 45 personnes', '45 x bœuf', '45x Bœuf', 'Bœuf : 45', 'Bœuf : 45 personnes', 'Bœuf : 45 pers.', 'Bœuf: 45 couverts',
    'Bœuf (45)', 'Bœuf (x45)', 'Bœuf (45 personnes)', 'Bœuf, 45 personnes', 'Bœuf 45 personnes',
  ].forEach((ligne) => assert.deepEqual(lu(ligne), ['Bœuf', 45, 1], ligne));
  assert.deepEqual(lu('Viande : 45 personnes'), ['Viande', 45, 1]);
  assert.deepEqual(lu('Menu 1 : 45'), ['Menu 1', 45, 1]);
  assert.deepEqual(lu('Choux 40'), ['Choux 40', null, 1]);
  assert.deepEqual(lu('Croûtes x 2 par personne'), ['Croûtes', null, 2]);
  assert.deepEqual(lu('Croûtes : 3 pièces par personne'), ['Croûtes', null, 3]);
  assert.deepEqual(lu('Choux 2 par personne'), ['Choux', null, 2]);
  assert.deepEqual(lu('Mignardises : 3 par personne'), ['Mignardises', null, 3]);
  assert.deepEqual(lu('Côte de bœuf, 0,25 par personne'), ['Côte de bœuf', null, 0.25]);
  // Un prix, une heure ou un millésime n'en est pas un.
  [
    'Menu à 65 par personne', 'CHF 85 par personne', 'Menu à 125 par personne', 'Menu à 12 par personne', 'Fondue à 32.50 par personne', 'Vin 12.50/pers', 'Prix : 65',
    'Service à 19:30', 'Service : 19:30', 'Petite Arvine (2022)', 'Fendant : 2021',
  ].forEach((ligne) => assert.deepEqual(lu(ligne), [ligne, null, 1], ligne));
  // Un homard pour deux : la fiche dit vingt, comme les courses.
  const [homard] = postesDuDeroule({ nbPax: 40, deroule: [m('19:30', 'Repas', { plats: 'Homard, 0,5 par personne' })] });
  assert.deepEqual([homard.portions, homard.couverts], [20, 20]);
});

test("le menu est écrit quand le repas l'est", () => {
  const g = (type, ...moments) => ({ typeGroupe: type, deroule: moments });
  const apero = m('17:00', 'Apéritif', { plats: 'Croûtes' });
  assert.equal(menuEcrit(g('mariage', apero, m('19:30', 'Repas'))), false);
  assert.equal(menuEcrit(g('mariage', apero, m('19:30', 'Repas', { plats: 'Raclette' }))), true);
  assert.equal(menuEcrit(g('groupe', apero)), false);
  assert.equal(menuEcrit(g('apero_dinatoire', apero)), true);
  assert.equal(menuEcrit(g('groupe', m('11:00', 'Brunch', { plats: 'Œufs' }))), true);
  assert.equal(menuEcrit(g('groupe')), false);
  assert.equal(menuEcrit({}), false);
});

test('les plats se relient seuls par leur nom, sans deviner', () => {
  const repas = m('19:30', 'Repas', { plats: 'Filet de bœuf\nRisotto\nSalade' });
  const [x] = relierDeroule([repas], {
    plats: [{ id: 'p1', nom: 'Filet de Bœuf' }, { id: 'p2', nom: 'Salade' }, { id: 'p3', nom: 'salade' }, { id: 'p4', nom: 'Risotto', actif: false }],
    recettes: [{ id: 'r1', nom: 'Risotto' }],
  });
  assert.deepEqual(platsDuMoment(x).map((p) => [p.platId, p.recetteIds, p.relie]), [['p1', [], true], [null, ['r1'], true], [null, [], false]]);
  // Un lien enlevé à la main ne revient pas ; un plat effacé n'en laisse pas.
  const sans = relierPlat(x, 'Risotto', {});
  assert.equal(platsDuMoment(relierDeroule([sans], { recettes: [{ id: 'r1', nom: 'Risotto' }] })[0])[1].relie, false);
  assert.deepEqual(Object.keys(sansLiensPerdus([{ ...x, plats: 'Risotto' }])[0].liens), ['risotto']);
  // Deux plats de la carte au même nom : la fiche du même nom ne tranche pas.
  const [deux] = relierDeroule([repas], { plats: [{ id: 'p2', nom: 'Salade' }, { id: 'p3', nom: 'salade' }], recettes: [{ id: 'r2', nom: 'Salade' }] });
  assert.equal(platsDuMoment(deux)[2].relie, false);
  // Le pâté n'est pas la pâte, avec ou sans s.
  const [pate] = relierDeroule([m('', 'Repas', { plats: 'Pâté\nPâtés\nGrillades' })], { recettes: [{ id: 'r3', nom: 'Pâte' }, { id: 'r4', nom: 'grillade' }] });
  assert.deepEqual(platsDuMoment(pate).map((p) => p.recetteIds), [[], [], ['r4']]);
  const [bon] = relierDeroule([m('', 'Repas', { plats: 'Pâtés' })], { recettes: [{ id: 'r5', nom: 'pâté' }] });
  assert.deepEqual(platsDuMoment(bon)[0].recetteIds, ['r5']);
});

const GROUPE = {
  id: 'g1', nom: 'Dupont', dateEvenement: '2027-06-12', heure: '19:30', typeGroupe: 'mariage', menuNumero: null, menuType: null, occasion: '', nbPax: 80,
  deroule: [m('17:00', 'Apéritif', { nb: 120, plats: 'Croûtes au fromage, 3 par personne' }), m('19:30', 'Repas', { plats: 'Filet de bœuf' })],
};

test('ce que la cuisine produit : chaque moment pour son nombre', () => {
  assert.deepEqual(postesDuDeroule(GROUPE).map((p) => [p.sectionLabel, p.libelle, p.portions]), [['Apéritif', 'Croûtes au fromage', 360], ['Repas', 'Filet de bœuf', 80]]);
  const production = productionEffective({ groupe: GROUPE, menuDe: () => null, menus: [] });
  assert.deepEqual(production.postes.map((p) => p.portions), [360, 80]);
  assert.equal(aDesPlats(GROUPE.deroule), true);
  const synthese = calculerSynthese({ groupes: [GROUPE, { ...GROUPE, id: 'g2', deroule: [] }], menus: [], debut: '2027-06-12', fin: '2027-06-12' });
  assert.deepEqual(synthese.aCompleter.map((x) => x.id), ['g2']);
  assert.equal(synthese.rubriques.flatMap((r) => r.plats).length, 2);
});

test("la fiche imprimée suit la journée : l'apéritif, le menu, puis la soirée", () => {
  const menu = { nom: 'Terroir', lignes: [{ id: 'l1', section: 'plat', libelle: 'Raclette', saison: null }] };
  const groupe = { ...GROUPE, menuNumero: 3, menuType: 'groupe', deroule: [m('23:00', 'Soirée', { plats: 'Soupe' }), m('19:30', 'Repas'), m('17:00', 'Apéritif', { plats: 'Croûtes' })] };
  const { payload } = payloadFicheGroupe({ groupe, menu });
  assert.deepEqual(payload.sections.flatMap((s) => s.lignes.map((l) => l.libelle.split(/ +\(/)[0])), ['Croûtes', 'Raclette', 'Soupe']);
  assert.equal(payload.titre, 'Mariage, menu Groupe n°3');
  assert.equal(payload.blocs[0].label, 'Déroulé');
});

test("un menu d'un autre type se lit et se nomme", () => {
  const menu3 = { id: 'x', typeGroupe: 'groupe', numero: 3, nom: 'Terroir', prixPax: 70, regles: {}, lignes: [{ id: 'l1', section: 'plat', libelle: 'Raclette', saison: null }] };
  const menuDe = (t, n) => (t === 'groupe' && Number(n) === 3 ? menu3 : null);
  const g = { typeGroupe: 'anniversaire', menuNumero: 3, menuType: 'groupe', nbPax: 20, occasion: '', dateEvenement: '2027-06-12' };
  assert.equal(typeMenu(g), 'groupe');
  assert.equal(typeMenu({ ...g, menuNumero: null }), 'anniversaire');
  assert.equal(menuEffectif(g, menuDe).principal?.nom, 'Terroir');
  assert.equal(menuEffectif({ ...g, menuType: null }, menuDe).principal, null);
  assert.equal(motMenu(g), 'menu Groupe n°3');
  assert.equal(libelleDuGroupe(g), 'Anniversaire, menu Groupe n°3');
  assert.equal(libelleDuGroupe({ ...g, menuType: null }), 'Anniversaire n°3');
  assert.equal(libelleDuGroupe({ ...g, occasion: 'Baptême', menuType: null }), 'Baptême, menu n°3');
  assert.equal(libelleDuGroupe({ ...g, occasion: 'Baptême', menuNumero: null }), 'Baptême');
  assert.equal(libelleMenuDuGroupe({ typeGroupe: 'groupe', menuNumero: null }), '');
});

test('une ligne pour le PDF, et les lieux de la maison', () => {
  assert.equal(momentEnClair(JOURNEE[0], { nbGroupe: 80 }), '17h00  Apéritif, Terrasse, 120 personnes');
  assert.equal(momentEnClair(m('16:00', 'Apéritif', { fin: '18:00' })), '16h00-18h00  Apéritif');
  assert.deepEqual(lieuxConnus([{ deroule: JOURNEE }, { deroule: [m('', 'x', { lieu: 'Salle' })] }, { deroule: [m('', 'x', { lieu: 'Salle' })] }]), ['Salle', 'Terrasse']);
});

// ── Les plats tels qu'on les écrit ─────────────────────────────────────────
const pour = (plats, plus = {}) => postesDuDeroule({ nbPax: 45, nbEnfants: null, nbVegetariens: 4, deroule: [m('19:30', 'Repas', { plats: plats.join('\n') })], ...plus }).map((p) => `${p.portions} ${p.libelle}${p.vege ? ' (vege)' : ''}`);

test('« Souper » est un repas : son menu compte, et l\'heure du groupe le suit', () => {
  ['Souper', 'Souper de gala', 'Repas et gâteau', 'Dîner et dessert'].forEach((titre) => {
    const g = { nbPax: 80, typeGroupe: 'mariage', deroule: [m('19:30', titre, { plats: 'Filet de bœuf' })] };
    assert.equal(menuEcrit(g), true, titre);
    assert.equal(heurePrincipale(g.deroule, 'mariage'), '19:30', titre);
    assert.equal(deplacerRepas(g.deroule, '19:30', '20:00', 'mariage')[0].heure, '20:00', titre);
  });
  ['Soupe de minuit', 'Buffet de nuit', 'Gâteau', 'Pièce montée', 'Buffet de desserts'].forEach((titre) => assert.equal(heurePrincipale([m('23:00', titre)], 'mariage'), '', titre));
});

test('le plat des enfants se fait pour eux, et les autres sans eux', () => {
  assert.deepEqual(pour(['Bœuf', 'Enfants : nuggets'], { nbEnfants: 10 }), ['35 Bœuf', '10 Nuggets, enfants']);
  assert.deepEqual(pour(['Bœuf', '6 enfants : nuggets'], { nbEnfants: 0 }), ['39 Bœuf', '6 Nuggets, enfants']);
  // Sans plat pour eux, ils mangent celui de tous, et la synthèse ne dit pas le contraire.
  assert.deepEqual(pour(['Raclette'], { nbEnfants: 10 }), ['45 Raclette']);
  const ecrit = { id: 'e', nom: 'E', dateEvenement: '2027-06-12', typeGroupe: 'groupe', nbPax: 45, nbEnfants: 10, deroule: [m('19:30', 'Repas', { plats: 'Raclette' })] };
  assert.equal(calculerSynthese({ groupes: [ecrit], menus: [], debut: '2027-06-12', fin: '2027-06-12' }).compte.enfants, 0);
});

test('un plat à partager, un nombre devant, un prix : rien ne devient une quantité fausse', () => {
  assert.deepEqual(pour(['Planchette valaisanne pour 4 personnes', 'Côte de bœuf pour 2 personnes', 'Fondue dès 2 personnes', 'Fondue chinoise, minimum 2 personnes']), [
    '45 Planchette valaisanne pour 4 personnes', '45 Côte de bœuf pour 2 personnes', '45 Fondue dès 2 personnes', '45 Fondue chinoise, minimum 2 personnes']);
  assert.deepEqual(pour(['Risotto pour 5 personnes', 'Bœuf pour 40 personnes']), ['5 Risotto', '40 Bœuf']);
  assert.deepEqual(pour(['45 filet de bœuf', '45 truites', '120 croûtes au fromage'], { nbPax: 90 }), ['45 Filet de bœuf', '45 Truites', '120 Croûtes au fromage']);
  assert.deepEqual(pour(['6 huîtres', '100 g de beurre', '2022 Fendant', '30 pièces de croûtes']), ['45 6 huîtres', '45 100 g de beurre', '45 2022 Fendant', '45 30 pièces de croûtes']);
  assert.deepEqual(pour(['Forfait boissons 18 par personne', 'Café 4.50 par personne', 'Boissons, 2 par personne', 'Pain, 0,25 par personne']), [
    '45 Forfait boissons 18 par personne', '45 Café 4.50 par personne', '90 Boissons', '12 Pain']);
});

test('un menu végétarien collé en entier reste celui des végétariens', () => {
  assert.deepEqual(pour(['Foie gras', 'Filet de bœuf', 'Menu végétarien :', 'Velouté de courge', 'Risotto']), ['45 Foie gras', '45 Filet de bœuf', '4 Velouté de courge (vege)', '4 Risotto (vege)']);
  assert.deepEqual(pour(['Filet', 'Menu végétarien :', 'Entrée : velouté', 'Plat : risotto', 'Dessert : sorbet']), ['45 Filet', '4 Velouté (vege)', '4 Risotto (vege)', '4 Sorbet (vege)']);
  assert.deepEqual(pour(['Plats végétariens :', 'Risotto', 'Lasagne', '', 'Tarte']), ['4 Risotto (vege)', '4 Lasagne (vege)', '45 Tarte']);
  assert.deepEqual(pour(['Végétariens (6) :', 'Risotto', 'Tarte']), ['6 Risotto (vege)', '45 Tarte']);
});

test('un service écrit sans plat se lit encore en cuisine', () => {
  assert.deepEqual(pour(['Salade', 'Raclette', 'Dessert']), ['45 Salade', '45 Raclette', '45 Dessert']);
  assert.deepEqual(pour(['Foie gras', 'Poisson', 'Viande', 'Fromages', 'Dessert']), ['45 Foie gras', '45 Poisson', '45 Viande', '45 Fromages', '45 Dessert']);
  assert.deepEqual(pour(['Entrée : saumon', 'Plat : filet', 'Dessert : tarte']), ['45 Saumon', '45 Filet', '45 Tarte']);
  assert.deepEqual(pour(['Entrées :', 'Saumon', 'Plat principal :', 'Viande : bœuf']), ['45 Saumon', '45 Bœuf']);
  // Trois titres nus ne font pas un menu.
  assert.equal(menuEcrit({ nbPax: 45, typeGroupe: 'groupe', deroule: [m('19:30', 'Repas', { plats: 'Entrée\nPlat\nDessert' })] }), false);
});

test("l'heure changée sur une ancienne version déplace le moment qui la portait", () => {
  const g = { heure: '19:30', typeGroupe: 'mariage', deroule: [m('17:00', 'Apéritif'), m('19:30', 'Repas', { plats: 'Bœuf' })] };
  const brut = derouleVersBase(g);
  assert.deepEqual(brut.map((x) => x.duGroupe || false), [false, true]);
  assert.deepEqual(derouleDepuisBase(brut, '19:30').map((x) => ['duGroupe' in x, x.heure]), [[false, '17:00'], [false, '19:30']]);
  assert.deepEqual(derouleDepuisBase(brut, '20:30').map((x) => [x.heure, x.plats]), [['17:00', ''], ['20:30', 'Bœuf']]);
  assert.deepEqual(derouleDepuisBase(brut, '').map((x) => x.heure), ['17:00', '19:30']);
  // L'heure du groupe est celle de l'arrivée : le repas garde la sienne.
  assert.deepEqual(derouleDepuisBase(derouleVersBase({ ...g, heure: '18:00' }), '18:30').map((x) => x.heure), ['17:00', '19:30']);
  assert.equal(derouleVersBase({ ...g, deroule: [] }), null);
  assert.deepEqual(derouleDepuisBase(null, '19:30'), []);
});

test('un autre titre ferme le menu des végétariens', () => {
  assert.deepEqual(pour(['Menu végétarien :', 'Velouté', 'Risotto', 'Menu viande :', 'Terrine', 'Bœuf']).slice(-2), ['45 Terrine', '45 Bœuf']);
  assert.deepEqual(pour(['Plats végétariens :', 'Risotto', 'Lasagne', 'Plats de viande :', 'Bœuf']).slice(-1), ['45 Bœuf']);
  assert.deepEqual(pour(['Menu végétarien :', 'Velouté', 'Risotto', 'Pour tous', 'Tarte']).slice(-1), ['45 Tarte']);
  assert.deepEqual(pour(['Menu végétarien :', '1er plat :', 'Velouté', '2e plat :', 'Risotto']).filter((x) => /Vel|Ris/.test(x)), ['4 Velouté (vege)', '4 Risotto (vege)']);
  // Un paragraphe par service, puis le menu des autres.
  assert.deepEqual(pour(['Bœuf', '', 'Menu végétarien', '', 'Entrée', 'Velouté', '', 'Plat', 'Risotto', '', 'Dessert', 'Sorbet']), ['45 Bœuf', '4 Velouté (vege)', '4 Risotto (vege)', '4 Sorbet (vege)']);
  assert.deepEqual(pour(['Menu végétarien', '', 'Entrée', 'Velouté', '', 'Plat', 'Risotto', '', 'Entrée', 'Saumon', '', 'Plat', 'Bœuf']).slice(-2), ['45 Saumon', '45 Bœuf']);
  assert.deepEqual(pour(['Bœuf', '', 'Menu végétarien (4)', 'Velouté', 'Risotto']), ['45 Bœuf', '4 Velouté (vege)', '4 Risotto (vege)']);
  assert.deepEqual(pour(['Bœuf', 'Menu végétarien (4)', 'Tarte']), ['45 Bœuf', '4 Menu végétarien', '45 Tarte']);
});

test("les enfants mangent l'entrée et le dessert de tous", () => {
  const E = { nbEnfants: 10 };
  assert.deepEqual(pour(['Entrée : salade', 'Plat : bœuf', 'Enfants : nuggets', 'Dessert : tarte'], E), ['45 Salade', '35 Bœuf', '10 Nuggets, enfants', '45 Tarte']);
  assert.deepEqual(pour(['Gâteau au chocolat', 'Enfants : sirop'], { nbPax: 12, nbEnfants: 12, deroule: [m('14:00', 'Gâteau', { plats: 'Gâteau au chocolat\nEnfants : sirop' })] }), ['12 Gâteau au chocolat', '12 Sirop, enfants']);
  assert.deepEqual(pour(['Bœuf', '', 'Menu enfant :', 'Nuggets', 'Glace'], E), ['35 Bœuf', '10 Nuggets, enfants', '10 Glace, enfants']);
  assert.deepEqual(pour(['Raclette', '10 enfants'], E), ['45 Raclette', '10 Enfants']);
});

test('un titre qui a son plat à la ligne suivante ne se cuisine pas', () => {
  assert.deepEqual(pour(['Entrée', 'Foie gras', 'Plat', 'Bœuf', 'Dessert', 'Pièce montée']), ['45 Foie gras', '45 Bœuf', '45 Pièce montée']);
  assert.deepEqual(pour(['Entrée : terrine', 'Plat principal :', 'Poisson : perche', 'Dessert : tarte']), ['45 Terrine', '45 Perche', '45 Tarte']);
});

test('« 3 x croûtes par personne », « un saladier pour six »', () => {
  assert.deepEqual(pour(['3 x croûtes au fromage par personne', '45 x bœuf', '12 x menu à 65 par personne']), ['135 Croûtes au fromage', '45 Bœuf', '12 Menu à 65 par personne']);
  assert.deepEqual(pour(['Salade verte, 1 saladier pour 6 personnes', 'Plateau de fromages par table de 8 personnes']), ['45 Salade verte, 1 saladier pour 6 personnes', '45 Plateau de fromages par table de 8 personnes']);
});
