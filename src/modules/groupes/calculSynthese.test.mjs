// node --test : synthèse des plats du module Groupes (calculSynthese.js).
// Dates fixes : le 17.12.2026 est un jeudi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mentionPoste } from './choixMenu.js';
import {
  calculerSynthese, datePlausible, formatNombre, mesurePoste, motMesure, periodeAvecDate, periodeDuType,
  periodeParDefaut,
} from './calculSynthese.js';

const JOUR = '2026-12-17';

// ── Période ────────────────────────────────────────────────────────────────
test('à l\'ouverture : le mois en cours', () => {
  assert.deepEqual(periodeParDefaut(JOUR), { type: 'mois', debut: '2026-12-01', fin: '2026-12-31' });
});

test('changer de type : on reste autour d\'aujourd\'hui, sinon au début de la période', () => {
  const decembre = periodeParDefaut(JOUR);
  assert.deepEqual(periodeDuType('semaine', decembre, JOUR), { type: 'semaine', debut: '2026-12-14', fin: '2026-12-20' });
  const mars = { type: 'mois', debut: '2027-03-01', fin: '2027-03-31' };
  assert.deepEqual(periodeDuType('semaine', mars, JOUR), { type: 'semaine', debut: '2027-03-01', fin: '2027-03-07' });
  assert.deepEqual(periodeDuType('mois', { type: 'semaine', debut: '2027-03-29', fin: '2027-04-04' }, JOUR), mars);
  assert.deepEqual(periodeDuType('libre', mars, JOUR), { type: 'libre', debut: '2027-03-01', fin: '2027-03-31' });
  assert.deepEqual(periodeDuType('mois', { type: 'libre', debut: '2026-12-10', fin: '2026-12-19' }, JOUR), decembre);
  // Type inconnu : rien ne bouge.
  assert.equal(periodeDuType('annee', mars, JOUR), mars);
});

test('date plausible : complète, réelle, de ce siècle', () => {
  assert.equal(datePlausible('2026-12-17'), true);
  assert.equal(datePlausible('0002-01-01'), false);
  assert.equal(datePlausible('1999-12-31'), false);
  assert.equal(datePlausible('2000-01-01'), true);
  assert.equal(datePlausible('2100-12-31'), true);
  assert.equal(datePlausible('2101-01-01'), false);
  assert.equal(datePlausible('2026-02-30'), false);
  assert.equal(datePlausible('2026-1-5'), false);
  assert.equal(datePlausible(''), false);
  assert.equal(datePlausible(undefined), false);
});

test('une date change : l\'autre suit plutôt que de s\'inverser', () => {
  const p = { type: 'libre', debut: '2026-12-10', fin: '2026-12-19' };
  assert.deepEqual(periodeAvecDate(p, 'debut', '2026-12-12'), { type: 'libre', debut: '2026-12-12', fin: '2026-12-19' });
  assert.deepEqual(periodeAvecDate(p, 'debut', '2026-12-25'), { type: 'libre', debut: '2026-12-25', fin: '2026-12-25' });
  assert.deepEqual(periodeAvecDate(p, 'fin', '2026-12-05'), { type: 'libre', debut: '2026-12-05', fin: '2026-12-05' });
  assert.deepEqual(periodeAvecDate(p, 'fin', '2027-01-05'), { type: 'libre', debut: '2026-12-10', fin: '2027-01-05' });
  // Année en cours de frappe : la période ne bouge pas.
  assert.equal(periodeAvecDate(p, 'fin', '0002-12-05'), p);
  // Depuis un mois : les dates tapées font des dates choisies.
  assert.deepEqual(periodeAvecDate(periodeParDefaut(JOUR), 'debut', '2026-12-08'), { type: 'libre', debut: '2026-12-08', fin: '2026-12-31' });
});

// ── Mesures ────────────────────────────────────────────────────────────────
test('mesure d\'un poste : dit la même chose que la fiche (mentionPoste)', () => {
  const postes = [
    { quantite: 3, unite: 'douzaine', portions: 36, parPersonne: 1 },
    { quantite: 1, unite: 'plateau', portions: 1, parPersonne: 1 },
    { quantite: 2.5, unite: 'douzaine', portions: 30, parPersonne: 1 },
    { quantite: 2, unite: '', portions: 2, parPersonne: 1 },
    { quantite: 4, unite: 'pièces', portions: 4, parPersonne: 1 },
    { parPersonne: 3, portions: 90, couverts: 30 },
    { parPersonne: 1, portions: 30, couverts: 30 },
    { parPersonne: 1, portions: 1, couverts: 1 },
    { parPersonne: 1, portions: 10, couverts: 10, estimation: true },
    { parPersonne: 1, portions: 3, couverts: 3, vege: true },
    { parPersonne: 0.5, portions: 15, couverts: 30 },
    { parPersonne: 1, portions: 12 },
  ];
  postes.forEach((p) => {
    const m = mesurePoste(p);
    const mot = motMesure(m.sorte, m.nombre, m.unite);
    const phrase = `${m.estimation ? 'environ ' : ''}${formatNombre(m.nombre)}${mot ? ` ${mot}` : ''}${m.vege ? ', végétariens' : ''}`;
    assert.equal(phrase, mentionPoste(p));
  });
});

test('nombres : milliers à l\'espace fine, décimales à la virgule', () => {
  assert.equal(formatNombre(62), '62');
  assert.equal(formatNombre(1250), `1${String.fromCharCode(0x202f)}250`);
  assert.equal(formatNombre(5.5), '5,5');
  assert.equal(formatNombre(0.1 + 0.2), '0,3');
  assert.equal(motMesure('portions', 1), 'portion');
  assert.equal(motMesure('couverts', 0), 'couvert');
});

// ── Synthèse ───────────────────────────────────────────────────────────────
// Type « groupe » sans règle : entrée et plat au choix de la table, avec une
// version végétarienne quand le plat retenu est une viande ou un poisson.
const MENU_1 = {
  id: 'm1', typeGroupe: 'groupe', numero: 1, nom: 'Menu des Mélèzes', regles: {},
  lignes: [
    { id: 'e1', section: 'entree', platId: 'p-veloute', libelle: 'Velouté de courge', parPersonne: 1 },
    { id: 'e2', section: 'entree', platId: 'p-terrine', libelle: 'Terrine de campagne', parPersonne: 1, regime: 'viande' },
    { id: 'p1', section: 'plat', platId: 'p-volaille', libelle: 'Suprême de volaille', parPersonne: 1, regime: 'viande' },
    { id: 'p2', section: 'plat', platId: 'p-risotto', libelle: 'Risotto aux champignons', parPersonne: 1, regime: 'vegetarien' },
    { id: 'd1', section: 'dessert', platId: 'p-tarte', libelle: 'Tarte fine aux pommes', parPersonne: 1 },
  ],
};
// Le même velouté, écrit autrement dans un autre menu, relié à la même fiche.
const MENU_2 = {
  id: 'm2', typeGroupe: 'groupe', numero: 2, nom: 'Menu valaisan', regles: {},
  lignes: [
    { id: 'x1', section: 'entree', platId: 'p-veloute', libelle: 'Velouté de courge, crème de noisette', parPersonne: 1 },
    { id: 'x2', section: 'plat', platId: 'p-croute', libelle: 'Croûte au fromage', parPersonne: 1 },
    { id: 'x3', section: 'dessert', platId: 'p-meringue', libelle: 'Meringues', parPersonne: 1 },
  ],
};
const MENUS = [MENU_1, MENU_2];

const un = (id, libelle) => ({ items: [{ id, libelle, quantite: null }], vege: null });
const groupe = (champs) => ({
  typeGroupe: 'groupe', menuNumero: 1, heure: '19:00', statut: 'a_lire', annule: false,
  choix: {}, nbVegetariens: null, nbEnfants: null, menuPersonnalise: null, ...champs,
});

const A = groupe({
  id: 'A', dateEvenement: '2026-12-05', nom: 'Amis du vin', nbPax: 12,
  choix: { sections: { entree: un('e1', 'Velouté de courge'), plat: un('p1', 'Suprême de volaille'), dessert: un('d1', 'Tarte fine aux pommes') } },
});
const B = groupe({
  id: 'B', dateEvenement: '2026-12-11', nom: 'Atelier Nord', nbPax: 34, nbVegetariens: 3,
  choix: { sections: {
    entree: un('e1', 'Velouté de courge'),
    plat: { items: [{ id: 'p1', libelle: 'Suprême de volaille', quantite: null }], vege: { id: 'p2', libelle: 'Risotto aux champignons' } },
    dessert: un('d1', 'Tarte fine aux pommes'),
  } },
});
const C_ANNULE = groupe({ ...A, id: 'C', dateEvenement: '2026-12-08', nom: 'Annulé', nbPax: 20, annule: true });
const D_JANVIER = groupe({ ...A, id: 'D', dateEvenement: '2027-01-10', nom: 'Janvier', nbPax: 50 });
const E_SANS_MENU = groupe({ id: 'E', dateEvenement: '2026-12-12', nom: 'Sans menu', nbPax: 39, menuNumero: null });
const F_SANS_CHOIX = groupe({ id: 'F', dateEvenement: '2026-12-19', nom: 'Sans choix', nbPax: 18 });
const G_PARTIEL = groupe({
  id: 'G', dateEvenement: '2026-12-23', nom: 'Choix partiels', nbPax: 24, nbVegetariens: 3,
  choix: { sections: { entree: un('e2', 'Terrine de campagne'), dessert: un('d1', 'Tarte fine aux pommes') } },
});
const TOUS = [A, B, C_ANNULE, D_JANVIER, E_SANS_MENU, F_SANS_CHOIX, G_PARTIEL];
const DECEMBRE = { debut: '2026-12-01', fin: '2026-12-31' };

const plat = (s, rubrique, libelle) => s.rubriques.find((r) => r.id === rubrique)?.plats.find((p) => p.libelle === libelle);
const totaux = (s) => Object.fromEntries(s.rubriques.flatMap((r) => r.plats.map((p) => [`${r.id}/${p.libelle}`, p.nombre])));
const rub = (rubrique, vege = false) => ({ rubrique, vege });

test('totaux par plat sur la période : annulés et hors période exclus', () => {
  const s = calculerSynthese({ groupes: TOUS, menus: MENUS, ...DECEMBRE });
  assert.deepEqual(s.rubriques.map((r) => [r.id, r.label]), [['entree', 'Entrées'], ['plat', 'Plats'], ['dessert', 'Desserts']]);
  assert.deepEqual(totaux(s), {
    'entree/Velouté de courge': 46,        // 12 + 34
    'entree/Terrine de campagne': 21,      // 24 moins 3 végétariens
    'plat/Suprême de volaille': 43,        // 12 + 31
    'plat/Risotto aux champignons': 3,     // version végétarienne
    'dessert/Tarte fine aux pommes': 70,   // 12 + 34 + 24
  });
  assert.deepEqual(s.compte, { groupes: 5, couverts: 127, enfants: 0, plats: 5, aCompleter: 3, estimes: 0, annules: 1 });
  assert.equal(plat(s, 'entree', 'Velouté de courge').mesure, 'couverts');
  assert.equal(plat(s, 'entree', 'Velouté de courge').nbGroupes, 2);
  // Rien d'un groupe annulé ou d'un autre mois dans le détail.
  const noms = new Set(s.rubriques.flatMap((r) => r.plats.flatMap((p) => p.details.map((d) => d.nom))));
  assert.deepEqual([...noms].sort(), ['Amis du vin', 'Atelier Nord', 'Choix partiels']);
});

test('le total d\'un plat est la somme de son détail', () => {
  const s = calculerSynthese({ groupes: TOUS, menus: MENUS, debut: '2026-01-01', fin: '2027-12-31' });
  let vus = 0;
  s.rubriques.forEach((r) => r.plats.forEach((p) => {
    assert.equal(p.details.reduce((n, d) => n + d.nombre, 0), p.nombre, p.libelle);
    assert.equal(new Set(p.details.map((d) => d.groupeId)).size, p.nbGroupes, p.libelle);
    vus += 1;
  }));
  assert.equal(vus, s.compte.plats);
  assert.ok(vus > 0);
});

test('bornes comprises : le premier et le dernier jour comptent', () => {
  const pile = calculerSynthese({ groupes: TOUS, menus: MENUS, debut: '2026-12-05', fin: '2026-12-11' });
  assert.equal(pile.compte.groupes, 2);
  assert.equal(pile.compte.annules, 1);
  assert.equal(plat(pile, 'entree', 'Velouté de courge').nombre, 46);
  const dedans = calculerSynthese({ groupes: TOUS, menus: MENUS, debut: '2026-12-06', fin: '2026-12-10' });
  assert.deepEqual(dedans.compte, { groupes: 0, couverts: 0, enfants: 0, plats: 0, aCompleter: 0, estimes: 0, annules: 1 });
  assert.deepEqual(dedans.rubriques, []);
  const unJour = calculerSynthese({ groupes: TOUS, menus: MENUS, debut: '2026-12-11', fin: '2026-12-11' });
  assert.equal(unJour.compte.groupes, 1);
  assert.equal(unJour.compte.couverts, 34);
});

test('à compléter : ce qui manque est nommé et jamais compté', () => {
  const s = calculerSynthese({ groupes: TOUS, menus: MENUS, ...DECEMBRE });
  assert.deepEqual(s.aCompleter.map((g) => [g.id, g.raison, g.manque]), [
    ['E', 'menu_a_definir', []],
    ['F', 'choix_a_cocher', [rub('Entrées'), rub('Plats'), rub('Desserts')]],
    ['G', 'choix_a_finir', [rub('Entrées', true), rub('Plats')]],
  ]);
  assert.deepEqual(s.aCompleter[0], {
    id: 'E', date: '2026-12-12', heure: '19:00', nom: 'Sans menu', typeGroupe: 'groupe', menuNumero: null, nbPax: 39,
    raison: 'menu_a_definir', manque: [],
  });
  // Le groupe sans choix ne pèse dans aucun plat.
  assert.ok(s.rubriques.every((r) => r.plats.every((p) => p.details.every((d) => d.groupeId !== 'F'))));
});

test('menu introuvable, menu sans rubrique, menu hors saison', () => {
  const ancien = { id: 'm9', typeGroupe: 'groupe', numero: 9, regles: {}, lignes: [{ type: 'entree', texte: 'Velouté' }] };
  const ete = { id: 'm8', typeGroupe: 'groupe', numero: 8, regles: {}, lignes: [{ id: 't1', section: 'dessert', libelle: 'Tarte aux abricots', saison: 'ete' }] };
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'H', dateEvenement: '2026-12-02', nom: 'Menu supprimé', nbPax: 10, menuNumero: 7 }),
      groupe({ id: 'I', dateEvenement: '2026-12-03', nom: 'Ancien format', nbPax: 10, menuNumero: 9 }),
      groupe({ id: 'J', dateEvenement: '2026-12-04', nom: 'Menu d\'été', nbPax: 10, menuNumero: 8 }),
    ],
    menus: [...MENUS, ancien, ete],
    ...DECEMBRE,
  });
  assert.deepEqual(s.aCompleter.map((g) => [g.id, g.raison]), [['H', 'menu_a_composer'], ['I', 'menu_a_composer'], ['J', 'aucun_plat']]);
  assert.deepEqual(s.rubriques, []);
  assert.equal(s.compte.groupes, 3);
});

test('même fiche, deux écritures : un seul plat, au libellé le plus servi', () => {
  const H = groupe({
    id: 'H', dateEvenement: '2026-12-20', nom: 'Menu valaisan', nbPax: 40, menuNumero: 2,
    choix: { sections: { entree: un('x1', 'Velouté de courge, crème de noisette'), plat: un('x2', 'Croûte au fromage'), dessert: un('x3', 'Meringues') } },
  });
  const s = calculerSynthese({ groupes: [A, B, H], menus: MENUS, ...DECEMBRE });
  const entrees = s.rubriques.find((r) => r.id === 'entree').plats;
  assert.equal(entrees.length, 1);
  assert.equal(entrees[0].libelle, 'Velouté de courge');
  assert.equal(entrees[0].nombre, 86);
  assert.equal(entrees[0].nbGroupes, 3);
  assert.deepEqual(entrees[0].details.map((d) => [d.groupeId, d.libelle, d.nombre]), [
    ['A', 'Velouté de courge', 12], ['B', 'Velouté de courge', 34], ['H', 'Velouté de courge, crème de noisette', 40],
  ]);
  // Plats de la rubrique : du plus servi au moins servi.
  assert.deepEqual(s.rubriques.find((r) => r.id === 'plat').plats.map((p) => p.libelle), ['Suprême de volaille', 'Croûte au fromage', 'Risotto aux champignons']);
});

test('sans fiche reliée : même libellé et même saison seulement', () => {
  const carte = (numero, lignes) => ({ id: `s${numero}`, typeGroupe: 'groupe', numero, regles: {}, lignes });
  const menus = [
    carte(3, [
      { id: 'ete', section: 'dessert', libelle: 'Compotée de fruits de saison', saison: 'ete' },
      { id: 'hiv', section: 'dessert', libelle: 'Compotée de fruits de saison', saison: 'hiver' },
    ]),
    carte(4, [{ id: 'z', section: 'dessert', libelle: 'Compotée de fruits  de saison', saison: 'hiver' }]),
  ];
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'K', dateEvenement: '2026-07-10', nom: 'Été', nbPax: 10, menuNumero: 3, choix: { sections: { dessert: un('ete', 'Compotée de fruits de saison') } } }),
      groupe({ id: 'L', dateEvenement: '2026-12-10', nom: 'Hiver', nbPax: 20, menuNumero: 3, choix: { sections: { dessert: un('hiv', 'Compotée de fruits de saison') } } }),
      groupe({ id: 'M', dateEvenement: '2026-11-20', nom: 'Hiver aussi', nbPax: 5, menuNumero: 4, choix: { sections: { dessert: un('z', 'Compotée de fruits  de saison') } } }),
    ],
    menus,
    debut: '2026-07-01', fin: '2026-12-31',
  });
  const desserts = s.rubriques.find((r) => r.id === 'dessert').plats;
  assert.deepEqual(desserts.map((p) => [p.libelle, p.precision, p.nombre]), [
    ['Compotée de fruits de saison', ['Hiver'], 25],
    ['Compotée de fruits de saison', ['Été'], 10],
  ]);
});

test('même libellé, deux fiches selon la saison : deux plats, la saison les nomme', () => {
  const menu = {
    id: 's5', typeGroupe: 'groupe', numero: 5, regles: {},
    lignes: [
      { id: 'te', section: 'dessert', platId: 'p-abricot', libelle: 'Mini tartelette de saison', saison: 'ete' },
      { id: 'th', section: 'dessert', platId: 'p-poire', libelle: 'Mini tartelette de saison', saison: 'hiver' },
    ],
  };
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'N', dateEvenement: '2026-06-10', nom: 'Juin', nbPax: 30, menuNumero: 5, choix: { sections: { dessert: un('te', 'Mini tartelette de saison') } } }),
      groupe({ id: 'O', dateEvenement: '2026-10-10', nom: 'Octobre', nbPax: 8, menuNumero: 5, choix: { sections: { dessert: un('th', 'Mini tartelette de saison') } } }),
    ],
    menus: [menu],
    debut: '2026-06-01', fin: '2026-10-31',
  });
  assert.deepEqual(s.rubriques[0].plats.map((p) => [p.cle, p.precision, p.nombre]), [
    ['plat:p-abricot', ['Été'], 30], ['plat:p-poire', ['Hiver'], 8],
  ]);
  // Sur une seule saison, rien à préciser.
  const juin = calculerSynthese({ groupes: [groupe({ id: 'N', dateEvenement: '2026-06-10', nom: 'Juin', nbPax: 30, menuNumero: 5, choix: { sections: { dessert: un('te', 'Mini tartelette de saison') } } })], menus: [menu], debut: '2026-06-01', fin: '2026-06-30' });
  assert.deepEqual(juin.rubriques[0].plats[0].precision, []);
  // Deux fiches au même libellé servies la même saison : la saison ne les
  // distingue pas, elle n'est pas écrite.
  const memeSaison = calculerSynthese({
    groupes: [
      groupe({ id: 'N', dateEvenement: '2026-06-10', nom: 'Juin', nbPax: 30, menuNumero: 5, choix: { sections: { dessert: un('te', 'Mini tartelette de saison') } } }),
      groupe({ id: 'O', dateEvenement: '2026-07-10', nom: 'Juillet', nbPax: 8, menuNumero: 7, choix: { sections: { dessert: un('tx', 'Mini tartelette de saison') } } }),
    ],
    menus: [menu, { id: 's7', typeGroupe: 'groupe', numero: 7, regles: {}, lignes: [{ id: 'tx', section: 'dessert', platId: 'p-autre', libelle: 'Mini tartelette de saison' }] }],
    debut: '2026-06-01', fin: '2026-07-31',
  });
  assert.deepEqual(memeSaison.rubriques[0].plats.map((p) => [p.cle, p.precision, p.nombre]), [
    ['plat:p-abricot', [], 30], ['plat:p-autre', [], 8],
  ]);
  // Servi aux deux saisons face à un homonyme d'hiver : les deux saisons sont dites.
  const deuxSaisons = calculerSynthese({
    groupes: [
      groupe({ id: 'N', dateEvenement: '2026-06-10', nom: 'Juin', nbPax: 30, menuNumero: 7, choix: { sections: { dessert: un('tx', 'Mini tartelette de saison') } } }),
      groupe({ id: 'O', dateEvenement: '2026-10-10', nom: 'Octobre', nbPax: 8, menuNumero: 7, choix: { sections: { dessert: un('tx', 'Mini tartelette de saison') } } }),
      groupe({ id: 'P', dateEvenement: '2026-10-11', nom: 'Octobre aussi', nbPax: 5, menuNumero: 5, choix: { sections: { dessert: un('th', 'Mini tartelette de saison') } } }),
    ],
    menus: [menu, { id: 's7', typeGroupe: 'groupe', numero: 7, regles: {}, lignes: [{ id: 'tx', section: 'dessert', platId: 'p-autre', libelle: 'Mini tartelette de saison' }] }],
    debut: '2026-06-01', fin: '2026-10-31',
  });
  assert.deepEqual(deuxSaisons.rubriques[0].plats.map((p) => [p.cle, p.precision, p.nombre]), [
    ['plat:p-autre', ['Été', 'Hiver'], 38], ['plat:p-poire', ['Hiver'], 5],
  ]);
});

test('sans fiche : le plat emprunté et le menu servi rejoignent la ligne de même saison', () => {
  const carte = (numero, lignes) => ({ id: `q${numero}`, typeGroupe: 'groupe', numero, regles: {}, lignes });
  const menus = [
    carte(3, [{ id: 'd3', section: 'dessert', libelle: 'Compotée de fruits de saison', saison: 'hiver' }]),
    carte(4, [{ id: 'd4', section: 'dessert', libelle: 'Soupe de fraises' }]),
  ];
  const emprunt = { id: 'emp1', section: 'dessert', source: { typeGroupe: 'groupe', numero: 3, ligneId: 'd3' }, libelle: 'Compotée de fruits de saison' };
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'V', dateEvenement: '2026-12-02', nom: 'Menu 3', nbPax: 10, menuNumero: 3, choix: { sections: { dessert: un('d3', 'Compotée de fruits de saison') } } }),
      groupe({ id: 'W', dateEvenement: '2026-12-03', nom: 'Emprunt', nbPax: 20, menuNumero: 4, choix: { sections: {}, emprunts: [emprunt] } }),
      groupe({
        id: 'X', dateEvenement: '2026-12-04', nom: 'Menu servi', nbPax: 30, menuNumero: 4,
        choix: { sections: { dessert: un('d4', 'Soupe de fraises') } },
        menuPersonnalise: {
          v: 1, devisId: 'd2', devisNumero: 'DEV-2026-002', source: { typeGroupe: 'groupe', numero: 4 },
          menus: [
            { id: 'b1', nom: 'Menu 4', role: 'principal', nombre: 26, regles: {}, lignes: [{ id: 'd4', section: 'dessert', libelle: 'Soupe de fraises', retire: false, origine: 'modele' }] },
            { id: 'b2', nom: 'Menu enfant', role: 'servi', nombre: 4, regles: {}, lignes: [{ id: 'k9', section: 'dessert', libelle: 'Compotée de fruits de saison', saison: 'hiver' }] },
          ],
        },
      }),
    ],
    menus,
    ...DECEMBRE,
  });
  assert.deepEqual(s.rubriques[0].plats.map((p) => [p.libelle, p.nombre, p.nbGroupes]), [
    ['Compotée de fruits de saison', 34, 3], ['Soupe de fraises', 30, 1],
  ]);
  assert.deepEqual(plat(s, 'dessert', 'Compotée de fruits de saison').details.map((d) => [d.groupeId, d.nombre, d.menuServi]), [
    ['V', 10, ''], ['W', 20, ''], ['X', 4, 'Menu enfant'],
  ]);
  assert.deepEqual(s.aCompleter, []);
});

test('stations commandées sans menu : comptées, et le groupe reste à compléter', () => {
  const complements = { id: 'ma0', typeGroupe: 'mariage', numero: 0, regles: {}, lignes: [{ id: 'st1', section: 'stations', platId: 'p-huitre', libelle: 'Huîtres', unite: 'douzaine', portionsParUnite: 12 }] };
  const s = calculerSynthese({
    groupes: [groupe({
      id: 'Y', dateEvenement: '2026-12-06', nom: 'Mariage sans menu', nbPax: 80, typeGroupe: 'mariage', menuNumero: null,
      choix: { sections: { stations: { items: [{ id: 'st1', libelle: 'Huîtres', quantite: 4 }], vege: null } } },
    })],
    menus: [complements],
    ...DECEMBRE,
  });
  assert.deepEqual(totaux(s), { 'stations/Huîtres': 4 });
  assert.deepEqual(s.aCompleter.map((g) => [g.id, g.raison]), [['Y', 'menu_a_definir']]);
});

test('date lue avec une heure : le jour seul compte', () => {
  const s = calculerSynthese({ groupes: [{ ...A, dateEvenement: '2026-12-31T00:00:00+00:00' }], menus: MENUS, ...DECEMBRE });
  assert.equal(s.compte.groupes, 1);
  assert.equal(plat(s, 'entree', 'Velouté de courge').details[0].date, '2026-12-31');
});

test('mesures : pièces, unité d\'une station, portions quand elles se mêlent', () => {
  const apero = {
    id: 'ap1', typeGroupe: 'apero_dinatoire', numero: 1, regles: {},
    lignes: [
      { id: 'g1', section: 'pieces_froides', platId: 'p-gougere', libelle: 'Gougères', parPersonne: 3 },
      { id: 'g2', section: 'pieces_froides', platId: 'p-verrine', libelle: 'Verrine de saison', parPersonne: 1 },
    ],
  };
  const apero2 = {
    id: 'ap2', typeGroupe: 'apero_dinatoire', numero: 2, regles: {},
    lignes: [{ id: 'g3', section: 'pieces_froides', platId: 'p-verrine', libelle: 'Verrine de saison', parPersonne: 2 }],
  };
  const mariage = { id: 'ma1', typeGroupe: 'mariage', numero: 1, regles: { sections: { plat: { mode: 'servi' } } }, lignes: [{ id: 'mp', section: 'plat', platId: 'p-veau', libelle: 'Quasi de veau', parPersonne: 1 }] };
  const complements = { id: 'ma0', typeGroupe: 'mariage', numero: 0, regles: {}, lignes: [{ id: 'st1', section: 'stations', platId: 'p-huitre', libelle: 'Huîtres', unite: 'douzaine', portionsParUnite: 12 }] };
  const station = (q) => ({ sections: { stations: { items: [{ id: 'st1', libelle: 'Huîtres', quantite: q }], vege: null } } });
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'P', dateEvenement: '2026-12-02', nom: 'Apéro 20', nbPax: 20, typeGroupe: 'apero_dinatoire' }),
      groupe({ id: 'Q', dateEvenement: '2026-12-03', nom: 'Apéro 10', nbPax: 10, typeGroupe: 'apero_dinatoire', menuNumero: 2 }),
      groupe({ id: 'R', dateEvenement: '2026-12-04', nom: 'Mariage 1', nbPax: 60, typeGroupe: 'mariage', choix: station(3) }),
      groupe({ id: 'S', dateEvenement: '2026-12-05', nom: 'Mariage 2', nbPax: 40, typeGroupe: 'mariage', choix: station(2.5) }),
    ],
    menus: [apero, apero2, mariage, complements],
    ...DECEMBRE,
  });
  const lu = (rubrique, libelle) => { const p = plat(s, rubrique, libelle); return [p.mesure, p.nombre, p.unite, p.portions]; };
  assert.deepEqual(lu('pieces_froides', 'Gougères'), ['pieces', 60, '', 60]);
  // La verrine : une par personne chez l'un, deux chez l'autre.
  assert.deepEqual(lu('pieces_froides', 'Verrine de saison'), ['portions', 40, '', 40]);
  assert.deepEqual(lu('stations', 'Huîtres'), ['unite', 5.5, 'douzaine', 66]);
  assert.equal(motMesure('unite', 5.5, 'douzaine'), 'douzaines');
  assert.deepEqual(lu('plat', 'Quasi de veau'), ['couverts', 100, '', 100]);
  assert.deepEqual(s.rubriques.map((r) => r.id), ['stations', 'pieces_froides', 'plat']);
  assert.deepEqual(s.aCompleter, []);
});

test('carte sans quantités : répartition estimée, dite sur le plat et au compte', () => {
  const menu = {
    id: 'c1', typeGroupe: 'groupe', numero: 6, regles: { sections: { entree: { mode: 'carte', retenir: 2, dontVege: 0 } } },
    lignes: [
      { id: 'c-a', section: 'entree', platId: 'p-a', libelle: 'Tartare de féra' },
      { id: 'c-b', section: 'entree', platId: 'p-b', libelle: 'Salade de chèvre chaud' },
    ],
  };
  const choisi = (qa, qb) => ({ sections: { entree: { items: [{ id: 'c-a', libelle: 'Tartare de féra', quantite: qa }, { id: 'c-b', libelle: 'Salade de chèvre chaud', quantite: qb }], vege: null } } });
  const estime = calculerSynthese({
    groupes: [groupe({ id: 'T', dateEvenement: '2026-12-09', nom: 'Sans plan de table', nbPax: 21, menuNumero: 6, choix: choisi(null, null) })],
    menus: [menu], ...DECEMBRE,
  });
  assert.deepEqual(estime.rubriques[0].plats.map((p) => [p.nombre, p.estimation]), [[11, true], [11, true]]);
  assert.equal(estime.compte.estimes, 1);
  assert.equal(estime.rubriques[0].plats[0].details[0].estimation, true);
  const saisi = calculerSynthese({
    groupes: [groupe({ id: 'T', dateEvenement: '2026-12-09', nom: 'Avec plan de table', nbPax: 21, menuNumero: 6, choix: choisi(13, 8) })],
    menus: [menu], ...DECEMBRE,
  });
  assert.deepEqual(saisi.rubriques[0].plats.map((p) => [p.libelle, p.nombre, p.estimation]), [['Tartare de féra', 13, false], ['Salade de chèvre chaud', 8, false]]);
  assert.equal(saisi.compte.estimes, 0);
});

test('menu ajusté au devis : plat retiré absent, plat ajouté et menu servi à part comptés', () => {
  const servi = { sections: { entree: { mode: 'servi' }, plat: { mode: 'servi' }, dessert: { mode: 'servi' } } };
  const U = groupe({
    id: 'U', dateEvenement: '2026-12-15', nom: 'Devis accepté', nbPax: 36, nbEnfants: 6,
    menuPersonnalise: {
      v: 1, devisId: 'd1', devisNumero: 'DEV-2026-001', source: { typeGroupe: 'groupe', numero: 1 },
      menus: [
        {
          id: 'b1', nom: 'Menu des Mélèzes', role: 'principal', quantiteLien: 'adultes', nombre: 30, regles: servi,
          lignes: [
            { ...MENU_1.lignes[0], retire: true, origine: 'modele' },
            { id: 'n1', section: 'entree', platId: 'p-salade', libelle: 'Salade de chèvre chaud', parPersonne: 1, retire: false, origine: 'ajout' },
            { ...MENU_1.lignes[2], retire: false, origine: 'modele' },
            { ...MENU_1.lignes[4], retire: false, origine: 'modele' },
          ],
        },
        { id: 'b2', nom: 'Menu enfant', role: 'servi', quantiteLien: 'enfants', nombre: 6, regles: {}, lignes: [{ id: 'k1', section: 'plat', platId: 'p-nuggets', libelle: 'Nuggets maison' }] },
      ],
    },
  });
  const s = calculerSynthese({ groupes: [U], menus: MENUS, ...DECEMBRE });
  assert.deepEqual(totaux(s), {
    'entree/Salade de chèvre chaud': 30,
    'plat/Suprême de volaille': 30,
    'plat/Nuggets maison': 6,
    'dessert/Tarte fine aux pommes': 30,
  });
  assert.equal(plat(s, 'plat', 'Nuggets maison').details[0].menuServi, 'Menu enfant');
  // 36 convives dont 6 enfants : les plats du menu sont comptés pour 30.
  assert.equal(s.compte.couverts, 36);
  assert.equal(s.compte.enfants, 6);
  assert.deepEqual(s.aCompleter, []);
  // Le même groupe sans son menu ajusté : le modèle, donc des choix à cocher.
  const modele = calculerSynthese({ groupes: [{ ...U, menuPersonnalise: null }], menus: MENUS, ...DECEMBRE });
  assert.deepEqual(modele.aCompleter.map((g) => g.raison), ['choix_a_cocher']);
});

test('menuDe fourni : il est lu à la place de la liste', () => {
  const appels = [];
  const menuDe = (type, numero) => { appels.push(`${type}:${numero}`); return MENUS.find((m) => m.typeGroupe === type && m.numero === Number(numero)) || null; };
  const s = calculerSynthese({ groupes: [A], menus: [], menuDe, ...DECEMBRE });
  assert.equal(plat(s, 'entree', 'Velouté de courge').nombre, 12);
  assert.ok(appels.includes('groupe:1'));
});

test('sans groupe : une synthèse vide, des zéros', () => {
  assert.deepEqual(calculerSynthese({ groupes: undefined, ...DECEMBRE }), {
    ...DECEMBRE, rubriques: [], aCompleter: [],
    compte: { groupes: 0, couverts: 0, enfants: 0, plats: 0, aCompleter: 0, estimes: 0, annules: 0 },
  });
});

// ── Cas relevés à la relecture ─────────────────────────────────────────────
const SERVI = {
  id: 'sv', typeGroupe: 'groupe', numero: 10, regles: { sections: { plat: { mode: 'servi' } } },
  lignes: [{ id: 'sp', section: 'plat', platId: 'p-veau', libelle: 'Quasi de veau', parPersonne: 1 }],
};

test('enfants sans menu ajusté : ils ont leur menu, les plats comptent les autres convives', () => {
  const s = calculerSynthese({
    groupes: [groupe({ id: 'EN', dateEvenement: '2026-12-07', nom: 'Avec enfants', nbPax: 20, nbEnfants: 5, menuNumero: 10 })],
    menus: [SERVI], ...DECEMBRE,
  });
  assert.deepEqual(totaux(s), { 'plat/Quasi de veau': 15 });
  assert.equal(s.compte.couverts, 20);
  assert.equal(s.compte.enfants, 5);
  assert.deepEqual(s.aCompleter, []);
});

test('nombre de couverts en texte ou absent : lu comme un nombre', () => {
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'T1', dateEvenement: '2026-12-07', nom: 'En texte', nbPax: '12', menuNumero: 10 }),
      groupe({ id: 'T2', dateEvenement: '2026-12-08', nom: 'Sans nombre', nbPax: null, menuNumero: 10 }),
    ],
    menus: [SERVI], ...DECEMBRE,
  });
  assert.equal(s.compte.couverts, 12);
  assert.deepEqual(totaux(s), { 'plat/Quasi de veau': 12 });
  // Sans couvert, rien n'est produit : le groupe est signalé, et un plat servi
  // à tous n'attend aucun choix.
  assert.deepEqual(s.aCompleter.map((g) => [g.id, g.raison, g.nbPax]), [['T2', 'aucun_plat', 0]]);
});

test('rien de produit, rien d\'exigé : des choix à cocher tant que rien n\'est saisi', () => {
  const menu = {
    id: 'f1', typeGroupe: 'groupe', numero: 11,
    regles: { sections: { entree: { mode: 'table', facultatif: true }, stations: { mode: 'quantites', facultatif: true } } },
    lignes: [
      { id: 'fe', section: 'entree', libelle: 'Velouté de courge' },
      { id: 'fs', section: 'stations', libelle: 'Huîtres', unite: 'douzaine', portionsParUnite: 12 },
    ],
  };
  const zero = { sections: { stations: { items: [{ id: 'fs', libelle: 'Huîtres', quantite: 0 }], vege: null } } };
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'FA', dateEvenement: '2026-12-07', nom: 'Rien de saisi', nbPax: 10, menuNumero: 11 }),
      groupe({ id: 'FB', dateEvenement: '2026-12-08', nom: 'Zéro saisi', nbPax: 10, menuNumero: 11, choix: zero }),
    ],
    menus: [menu], ...DECEMBRE,
  });
  assert.deepEqual(s.aCompleter.map((g) => [g.id, g.raison, g.manque]), [['FA', 'choix_a_cocher', []], ['FB', 'aucun_plat', []]]);
  assert.deepEqual(s.rubriques, []);
});

test('une unité écrite au singulier et au pluriel : une seule mesure', () => {
  const stationDe = (numero, unite) => ({
    id: `u${numero}`, typeGroupe: 'groupe', numero, regles: { sections: { stations: { mode: 'quantites', facultatif: true } } },
    lignes: [{ id: 'h', section: 'stations', platId: 'p-huitre', libelle: 'Huîtres', unite, portionsParUnite: 12 }],
  });
  const commande = (q) => ({ sections: { stations: { items: [{ id: 'h', libelle: 'Huîtres', quantite: q }], vege: null } } });
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'U1', dateEvenement: '2026-12-07', nom: 'Pluriel', nbPax: 30, menuNumero: 12, choix: commande(3) }),
      groupe({ id: 'U2', dateEvenement: '2026-12-08', nom: 'Singulier', nbPax: 30, menuNumero: 13, choix: commande(2.5) }),
    ],
    menus: [stationDe(12, 'Douzaines'), stationDe(13, 'douzaine')], ...DECEMBRE,
  });
  const huitres = plat(s, 'stations', 'Huîtres');
  assert.deepEqual([huitres.mesure, huitres.nombre, huitres.unite, huitres.portions], ['unite', 5.5, 'douzaine', 66]);
  // Le détail garde l'écriture de chaque menu.
  assert.deepEqual(huitres.details.map((d) => [d.groupeId, d.nombre, d.unite]), [['U1', 3, 'Douzaines'], ['U2', 2.5, 'douzaine']]);
  // Deux unités vraiment différentes : le total retombe en portions.
  const autre = calculerSynthese({
    groupes: [
      groupe({ id: 'U1', dateEvenement: '2026-12-07', nom: 'Douzaines', nbPax: 30, menuNumero: 12, choix: commande(3) }),
      groupe({ id: 'U3', dateEvenement: '2026-12-08', nom: 'Bourriches', nbPax: 30, menuNumero: 14, choix: commande(1) }),
    ],
    menus: [stationDe(12, 'douzaine'), stationDe(14, 'bourriche')], ...DECEMBRE,
  });
  assert.deepEqual([plat(autre, 'stations', 'Huîtres').mesure, plat(autre, 'stations', 'Huîtres').nombre], ['portions', 48]);
  // Une abréviation de deux lettres n'est pas un pluriel : « cs » ne rejoint pas « c ».
  const courtes = calculerSynthese({
    groupes: [
      groupe({ id: 'U4', dateEvenement: '2026-12-07', nom: 'Cuillères', nbPax: 30, menuNumero: 17, choix: commande(2) }),
      groupe({ id: 'U5', dateEvenement: '2026-12-08', nom: 'Autre', nbPax: 30, menuNumero: 18, choix: commande(1) }),
    ],
    menus: [stationDe(17, 'cs'), stationDe(18, 'c')], ...DECEMBRE,
  });
  assert.equal(plat(courtes, 'stations', 'Huîtres').mesure, 'portions');
});

test('ligne sans libellé ni fiche : la même ligne du même menu, jamais celle d\'un autre menu', () => {
  const menu = (numero) => ({
    id: `v${numero}`, typeGroupe: 'groupe', numero, regles: { sections: { entree: { mode: 'servi' } } },
    lignes: [{ id: 'e1', section: 'entree', libelle: '' }],
  });
  const s = calculerSynthese({
    groupes: [
      groupe({ id: 'V1', dateEvenement: '2026-12-07', nom: 'Menu 15', nbPax: 10, menuNumero: 15 }),
      groupe({ id: 'V2', dateEvenement: '2026-12-08', nom: 'Menu 16', nbPax: 20, menuNumero: 16 }),
      groupe({ id: 'V3', dateEvenement: '2026-12-09', nom: 'Menu 15 aussi', nbPax: 5, menuNumero: 15 }),
    ],
    menus: [menu(15), menu(16)], ...DECEMBRE,
  });
  assert.deepEqual(s.rubriques[0].plats.map((p) => [p.cle, p.nombre, p.nbGroupes]), [
    ['ligne:groupe:16:e1', 20, 1], ['ligne:groupe:15:e1', 15, 2],
  ]);
});

test('un plat écrit à l\'apéritif ne remplace pas le menu du repas', () => {
  const m = (titre, plats) => ({ id: titre, heure: '', fin: '', titre, lieu: '', nb: null, plats, liens: {} });
  const raisons = (champs, menus = MENUS) => calculerSynthese({ groupes: [groupe({ id: 'Z', dateEvenement: '2026-12-12', nom: 'Z', nbPax: 40, ...champs })], menus, ...DECEMBRE }).aCompleter.map((g) => g.raison);
  const amuse = m('Apéritif', 'Croûtes au fromage');
  assert.deepEqual(raisons({ menuNumero: null, deroule: [amuse, m('Repas', '')] }), ['menu_a_definir']);
  assert.deepEqual(raisons({ menuNumero: null, deroule: [amuse, m('Repas', 'Raclette')] }), []);
  // Un menu choisi mais vide se signale encore.
  assert.deepEqual(raisons({ menuNumero: 1, deroule: [amuse, m('Repas', '')] }, [{ ...MENU_1, lignes: [] }]), ['menu_a_composer']);
});
