// Cas de devis du chantier « devis Groupes et Mariages » (plan du 01.12.2026,
// section 4), au centime. Données seulement : ni React, ni DOM, ni base.
//
// Ces cas servent deux fois.
//   - moteur.test.mjs les rejoue avec le totaux() actuel de
//     facturation/calculs.js sur la projection plate (lignes au format de la
//     base). Cela prouve les attendus sur ce que l'existant sait déjà calculer.
//   - Ils sont aussi les tests de moteur.js (lot 1), qui calcule depuis la
//     saisie et doit retrouver les mêmes attendus et la même projection.
//
// Ce qui est contractuel : `attendu` et `projection`. `saisie` suit la forme du
// contenu v2 du plan (2.2) pour illustrer ; le lot 1 peut la renommer sans
// toucher aux attendus, en ne changeant que `lire()` dans moteur.test.mjs.
//
// Règles de calcul (plan 2.3), toutes en centimes entiers : brut = quantité x
// prix, arrondi au centime, demi loin de zéro ; TVA incluse par taux = arrondi
// de base x t / (100 + t) sur la somme des lignes du taux ; la remise globale
// se répartit sur les taux au prorata des bases nettes, jamais sur les taxes ni
// les débours ; pas d'arrondi à 5 centimes sur le total.

// Taux suisses au format du contrat commun du lot 1 (ce que rend listerTaux()
// de src/services/tva.js), avec leurs périodes. Les cas sont datés du
// 12.06.2027 : normal 8,1, réduit 2,6, hébergement 3,8, exclu 0.
const tauxCh = (code, libelle, nature, avant, depuis) => [
  { code, pays: 'CH', libelle, taux: avant, nature, valableDu: '2018-01-01', valableAu: '2023-12-31' },
  { code, pays: 'CH', libelle, taux: depuis, nature, valableDu: '2024-01-01', valableAu: null },
];
export const TAUX = [
  ...tauxCh('CH-NORMAL', 'Taux normal', 'imposable', 7.7, 8.1),
  ...tauxCh('CH-REDUIT', 'Taux réduit', 'imposable', 2.5, 2.6),
  ...tauxCh('CH-HEBERGEMENT', 'Hébergement', 'imposable', 3.7, 3.8),
  { code: 'CH-EXONERE', pays: 'CH', libelle: 'Exonéré', taux: 0, nature: 'exonere', valableDu: '2018-01-01', valableAu: null },
  { code: 'CH-EXCLU', pays: 'CH', libelle: 'Exclu du champ', taux: 0, nature: 'exclu', valableDu: '2018-01-01', valableAu: null },
];
export const DATE_CAS = '2027-06-12';
// Taux d'un code à la date des cas, figé dans la ligne comme à l'ajout.
const tauxA = (code) => TAUX.find((t) => t.code === code && t.valableDu <= DATE_CAS
  && (t.valableAu === null || DATE_CAS <= t.valableAu)).taux;

// ── Briques de saisie ──────────────────────────────────────────────────────
const prestation = (id, libelle, quantite, prixUnitaire, tvaCode, extra = {}) => ({
  id, genre: 'prestation', libelle, detail: '', quantite, unite: 'personne', prixUnitaire,
  remise: null, offert: false, option: null, tvaCode, tvaTaux: tauxA(tvaCode), ...extra,
});
const taxe = (id, libelle, quantite, prixUnitaire) => ({
  id, genre: 'taxe', libelle, detail: '', quantite, unite: 'nuit', prixUnitaire,
  remise: null, offert: false, option: null, tvaCode: null, tvaTaux: 0,
});
const blocLignes = (id, titre, lignes) => ({ id, type: 'lignes', titre, lignes });
const blocMenu = (id, titre, menu, parPersonne, quantite, extra = {}) => ({
  id, type: 'menu', titre, source: { menuId: menu.id },
  prix: { mode: 'global', parPersonne },
  quantite: { lien: 'adultes', valeur: quantite },
  tvaCode: 'CH-NORMAL', remise: null,
  plats: menu.plats.map((p) => ({ ...p, prix: null, retire: false })),
  ...extra,
});
const contenu = (blocs, extra = {}) => ({
  v: 2,
  prixMode: 'ttc',
  convives: {},
  variantes: [{ id: 'v1', nom: 'Proposition', blocs: blocs.map((b) => b.id) }],
  varianteRetenue: 'v1',
  blocs,
  remiseGlobale: null,
  ...extra,
});
// Ligne de la projection plate : le format que la base totalise et que les
// factures reprennent (groupe_lignes_total ne lit que quantite et prixUnitaire).
const plate = (libelle, quantite, prixUnitaire, tvaTaux) => ({ libelle, quantite, prixUnitaire, tvaTaux });

// ── Cas 1 : groupe classique ───────────────────────────────────────────────
// 30 personnes, menu à 65 CHF (8,1 %), dessert retiré. Le menu modèle reste
// à 65 CHF avec son dessert (le devis travaille sur une copie).
export const MENU_MODELE_CAS1 = {
  id: 'modele-groupe-1',
  libelle: 'Menu du groupe',
  prixParPersonne: 65,
  plats: [
    { id: 'p1', section: 'entree', libelle: 'Salade de saison' },
    { id: 'p2', section: 'plat', libelle: 'Suprême de volaille' },
    { id: 'p3', section: 'dessert', libelle: 'Tarte du jour' },
  ],
};
const sansDessert = (bloc) => ({
  ...bloc,
  plats: bloc.plats.map((p) => (p.section === 'dessert' ? { ...p, retire: true } : p)),
});

const cas1A = {
  id: 'cas1A',
  cas: 1,
  titre: 'Groupe classique, A : dessert retiré, prix renégocié à 58 CHF',
  saisie: contenu([sansDessert(blocMenu('b1', 'Menu du groupe', MENU_MODELE_CAS1, 58, 30))]),
  attendu: {
    total: 1740.0, tva: 130.38,
    parTaux: [{ taux: 8.1, base: 1740.0, tva: 130.38 }],
    exclu: 0, taxesEtDebours: 0, remiseGlobale: 0, optionsHorsTotal: [],
  },
  projection: [plate('Menu du groupe', 30, 58, 8.1)],
};

const cas1B = {
  id: 'cas1B',
  cas: 1,
  titre: 'Groupe classique, B : dessert retiré, prix gardé à 65 CHF, remise de 10 %',
  saisie: contenu([
    sansDessert(blocMenu('b1', 'Menu du groupe', MENU_MODELE_CAS1, 65, 30, { remise: { type: 'pct', valeur: 10 } })),
  ]),
  attendu: {
    total: 1755.0, tva: 131.5,
    parTaux: [{ taux: 8.1, base: 1755.0, tva: 131.5 }],
    exclu: 0, taxesEtDebours: 0, remiseGlobale: 0, optionsHorsTotal: [],
    // Brut 1'950.00, remise de ligne moins 195.00.
    brut: 1950.0, remiseLignes: -195.0,
  },
  projection: [
    plate('Menu du groupe', 30, 65, 8.1),
    plate('Remise 10 % sur Menu du groupe', 1, -195, 8.1),
  ],
};

// ── Cas 2 : groupe avec suppléments ────────────────────────────────────────
// 45 personnes, menu 65, forfait boissons 35 par personne, droit de bouchon
// 12 bouteilles à 20, salle 500 au forfait. Le taux de la salle vient du
// catalogue de l'établissement (code de TVA), jamais du nom de la ligne.
const saisieCas2 = (codeSalle) => contenu([
  blocLignes('b1', 'Repas', [
    prestation('l1', 'Menu', 45, 65, 'CH-NORMAL'),
    prestation('l2', 'Forfait boissons', 45, 35, 'CH-NORMAL'),
    prestation('l3', 'Droit de bouchon', 12, 20, 'CH-NORMAL', { unite: 'bouteille' }),
  ]),
  blocLignes('b2', 'Salle', [
    prestation('l4', 'Location de la salle', 1, 500, codeSalle, { unite: 'forfait' }),
  ]),
]);

const cas2Taxee = {
  id: 'cas2T',
  cas: 2,
  titre: 'Groupe avec suppléments, salle imposée à 8,1 %',
  saisie: saisieCas2('CH-NORMAL'),
  attendu: {
    total: 5240.0, tva: 392.64,
    parTaux: [{ taux: 8.1, base: 5240.0, tva: 392.64 }],
    exclu: 0, taxesEtDebours: 0, remiseGlobale: 0, optionsHorsTotal: [],
  },
  projection: [
    plate('Menu', 45, 65, 8.1),
    plate('Forfait boissons', 45, 35, 8.1),
    plate('Droit de bouchon', 12, 20, 8.1),
    plate('Location de la salle', 1, 500, 8.1),
  ],
};

const cas2Exclue = {
  id: 'cas2E',
  cas: 2,
  titre: 'Groupe avec suppléments, salle exclue du champ de la TVA',
  saisie: saisieCas2('CH-EXCLU'),
  attendu: {
    total: 5240.0, tva: 355.17,
    parTaux: [{ taux: 8.1, base: 4740.0, tva: 355.17 }],
    exclu: 500.0, taxesEtDebours: 0, remiseGlobale: 0, optionsHorsTotal: [],
  },
  projection: [
    plate('Menu', 45, 65, 8.1),
    plate('Forfait boissons', 45, 35, 8.1),
    plate('Droit de bouchon', 12, 20, 8.1),
    plate('Location de la salle', 1, 500, 0),
  ],
};

// ── Cas 3 : mariage complexe ───────────────────────────────────────────────
// 92 adultes et 8 enfants.
const cas3 = {
  id: 'cas3',
  cas: 3,
  titre: 'Mariage complexe : 8,1 %, 3,8 % et taxe de séjour',
  saisie: contenu([
    blocLignes('b1', 'Vin d\'honneur', [
      prestation('l1', 'Cocktail', 100, 28, 'CH-NORMAL'),
    ]),
    blocLignes('b2', 'Repas', [
      prestation('l2', 'Menu gastronomique', 92, 145, 'CH-NORMAL'),
      prestation('l3', 'Menu enfant', 8, 45, 'CH-NORMAL'),
      prestation('l4', 'Forfait boissons', 92, 65, 'CH-NORMAL'),
    ]),
    blocLignes('b3', 'Organisation', [
      prestation('l5', 'Privatisation', 1, 2500, 'CH-NORMAL', { unite: 'forfait' }),
      prestation('l6', 'Coordination', 1, 1200, 'CH-NORMAL', { unite: 'forfait' }),
      prestation('l7', 'Prolongation horaire', 2, 300, 'CH-NORMAL', { unite: 'heure' }),
    ]),
    blocLignes('b4', 'Hébergement', [
      prestation('l8', 'Chambre double', 10, 260, 'CH-HEBERGEMENT', { unite: 'chambre' }),
      taxe('l9', 'Taxe de séjour', 20, 3.5),
    ]),
  ], { convives: { adultes: 92, enfants: 8 } }),
  attendu: {
    total: 29450.0, tva: 2101.82,
    parTaux: [
      { taux: 8.1, base: 26780.0, tva: 2006.64 },
      { taux: 3.8, base: 2600.0, tva: 95.18 },
    ],
    exclu: 0, taxesEtDebours: 70.0, remiseGlobale: 0, optionsHorsTotal: [],
  },
  projection: [
    plate('Cocktail', 100, 28, 8.1),
    plate('Menu gastronomique', 92, 145, 8.1),
    plate('Menu enfant', 8, 45, 8.1),
    plate('Forfait boissons', 92, 65, 8.1),
    plate('Privatisation', 1, 2500, 8.1),
    plate('Coordination', 1, 1200, 8.1),
    plate('Prolongation horaire', 2, 300, 8.1),
    plate('Chambre double', 10, 260, 3.8),
    plate('Taxe de séjour', 20, 3.5, 0),
  ],
};

// ── Cas 4 : devis avec options ─────────────────────────────────────────────
// 25 personnes, menu 75. Apéritif retenu, animation refusée, vin proposé sans
// réponse : seule l'option retenue entre dans le total contractuel.
const cas4 = {
  id: 'cas4',
  cas: 4,
  titre: 'Devis avec options : une retenue, une refusée, une sans réponse',
  saisie: contenu([
    blocLignes('b1', 'Repas', [prestation('l1', 'Menu', 25, 75, 'CH-NORMAL')]),
    blocLignes('b2', 'Options', [
      prestation('l2', 'Apéritif', 25, 18, 'CH-NORMAL', { option: { etat: 'retenue' } }),
      prestation('l3', 'Animation', 1, 600, 'CH-NORMAL', { unite: 'forfait', option: { etat: 'refusee' } }),
      prestation('l4', 'Vin', 25, 22, 'CH-NORMAL', { option: { etat: 'proposee' } }),
    ]),
  ]),
  attendu: {
    total: 2325.0, tva: 174.21,
    parTaux: [{ taux: 8.1, base: 2325.0, tva: 174.21 }],
    exclu: 0, taxesEtDebours: 0, remiseGlobale: 0,
    // Elles figurent sur le PDF avec leur montant, hors total.
    optionsHorsTotal: [
      { libelle: 'Animation', montant: 600.0, etat: 'refusee' },
      { libelle: 'Vin', montant: 550.0, etat: 'proposee' },
    ],
  },
  projection: [
    plate('Menu', 25, 75, 8.1),
    plate('Apéritif', 25, 18, 8.1),
  ],
};

// ── Cas 5 : TVA mixte et remise globale ────────────────────────────────────
// Menu 40 x 80 (8,1 %), panier à emporter 40 x 15 (2,6 %), 15 chambres x
// 2 nuits x 180 (3,8 %), salle 400 exclue du champ, taxe de séjour 30 nuitées
// x 3.00, remise globale de 5 % sur tout sauf la taxe. La remise de 480.00 se
// répartit : 160.00, 30.00, 270.00, 20.00.
const cas5 = {
  id: 'cas5',
  cas: 5,
  titre: 'TVA mixte et remise globale de 5 %',
  saisie: contenu([
    blocLignes('b1', 'Restauration', [
      prestation('l1', 'Menu', 40, 80, 'CH-NORMAL'),
      prestation('l2', 'Panier à emporter', 40, 15, 'CH-REDUIT'),
    ]),
    blocLignes('b2', 'Hébergement', [
      prestation('l3', 'Chambre, 15 chambres x 2 nuits', 30, 180, 'CH-HEBERGEMENT', { unite: 'nuit' }),
      taxe('l4', 'Taxe de séjour', 30, 3),
    ]),
    blocLignes('b3', 'Salle', [
      prestation('l5', 'Location de la salle', 1, 400, 'CH-EXCLU', { unite: 'forfait' }),
    ]),
  ], { remiseGlobale: { type: 'pct', valeur: 5, libelle: 'Remise globale' } }),
  attendu: {
    total: 9210.0, tva: 430.03,
    parTaux: [
      { taux: 8.1, base: 3040.0, tva: 227.79 },
      { taux: 3.8, base: 5130.0, tva: 187.8 },
      { taux: 2.6, base: 570.0, tva: 14.44 },
    ],
    exclu: 380.0, taxesEtDebours: 90.0,
    remiseGlobale: -480.0,
    // Une part par taux (le taux 0 de la salle exclue compte pour une part).
    repartitionRemise: [
      { taux: 8.1, montant: -160.0 },
      { taux: 2.6, montant: -30.0 },
      { taux: 3.8, montant: -270.0 },
      { taux: 0, montant: -20.0 },
    ],
    optionsHorsTotal: [],
  },
  projection: [
    plate('Menu', 40, 80, 8.1),
    plate('Panier à emporter', 40, 15, 2.6),
    plate('Chambre, 15 chambres x 2 nuits', 30, 180, 3.8),
    plate('Taxe de séjour', 30, 3, 0),
    plate('Location de la salle', 1, 400, 0),
    plate('Remise globale, part à 8,1 %', 1, -160, 8.1),
    plate('Remise globale, part à 2,6 %', 1, -30, 2.6),
    plate('Remise globale, part à 3,8 %', 1, -270, 3.8),
    plate('Remise globale, part hors TVA', 1, -20, 0),
  ],
};

export const CAS = [cas1A, cas1B, cas2Taxee, cas2Exclue, cas3, cas4, cas5];

// Les cas sans remise ni option non retenue : leur projection est la saisie
// elle-même, ce que le totaux() actuel calcule déjà.
export const CAS_SANS_REMISE_NI_OPTION = ['cas1A', 'cas2T', 'cas2E', 'cas3', 'cas4'];
// Les cas dont la projection porte des lignes négatives (remise de ligne ou
// globale) : le totaux() actuel les somme, c'est le moteur qui les produira.
export const CAS_AVEC_REMISE = ['cas1B', 'cas5'];

// Total que groupe_lignes_total(projection) a rendu en production, lu en
// lecture seule le 01.12.2026 (voir docs/LOT0-DEVIS-GROUPES-2026-12-01.md).
// Un select de la fonction sur les lignes de chaque projection, rien d'écrit.
export const TOTAL_BASE_PAR_CAS = {
  cas1A: 1740.0, cas1B: 1755.0, cas2T: 5240.0, cas2E: 5240.0, cas3: 29450.0, cas4: 2325.0, cas5: 9210.0,
};

// ── Documents de production ────────────────────────────────────────────────
// Les 3 devis et les 3 factures de la base au 01.12.2026 21:36 UTC, tous sur
// l'établissement Démo. `stocke` est le total posé par la base (total ou
// montant), `totalBase` le rendu de groupe_lignes_total(lignes) au même
// instant. Les factures émises sont figées : leur total ne doit jamais bouger.
const l = (id, libelle, quantite, prixUnitaire, tvaTaux, extra = {}) => ({
  id, detail: '', libelle, tvaTaux, quantite, prixUnitaire, ...extra,
});
export const DOCUMENTS_PROD = [
  {
    genre: 'devis', numero: 'DEV-2026-0001', statut: 'accepte', stocke: 3040.0, totalBase: 3040.0,
    lignes: [
      l('d1-l1', 'Menu n°1', 32, 68, 8.1),
      l('d1-l2', 'Apéritif, trois pièces par personne', 32, 12, 8.1),
      l('d1-l3', 'Vins, forfait', 1, 480, 8.1),
    ],
  },
  {
    genre: 'devis', numero: 'DEV-2026-0002', statut: 'envoye', stocke: 10144.0, totalBase: 10144.0,
    lignes: [
      l('d2-l1', 'Menu Prestige', 76, 119, 8.1, { detail: 'Mariage n°3' }),
      l('d2-l2', 'Menu enfant', 4, 35, 8.1),
      l('d2-l3', 'Location de la salle', 1, 600, 8.1),
      l('d2-l4', 'Chambres des mariés, une nuit', 2, 180, 3.8),
    ],
  },
  {
    genre: 'devis', numero: 'DEV-2026-0003', statut: 'accepte', stocke: 1606.0, totalBase: 1606.0,
    lignes: [
      l('d3-l1', 'Menu n°2', 24, 54, 8.1),
      l('d3-l2', 'Boissons', 1, 310, 8.1),
    ],
  },
  {
    genre: 'facture', numero: 'FAC-2026-0001', statut: 'emise', stocke: 1606.0, totalBase: 1606.0,
    lignes: [
      l('f3-d3-l1', 'Menu n°2', 24, 54, 8.1),
      l('f3-d3-l2', 'Boissons', 1, 310, 8.1),
    ],
  },
  {
    genre: 'facture', numero: 'FAC-2026-0002', statut: 'emise', stocke: 912.0, totalBase: 912.0,
    lignes: [l('f1-l1', 'Acompte 30 % sur devis DEV-2026-0001', 1, 912, 8.1)],
  },
  {
    genre: 'facture', numero: null, statut: 'prevue', stocke: 2128.0, totalBase: 2128.0,
    lignes: [
      l('f2-d1-l1', 'Menu n°1', 32, 68, 8.1),
      l('f2-d1-l2', 'Apéritif, trois pièces par personne', 32, 12, 8.1),
      l('f2-d1-l3', 'Vins, forfait', 1, 480, 8.1),
      l('f2-d1', 'Acompte FAC-2026-0002 déduit', 1, -912, 8.1, { deduction: 'fa-1-vitrine' }),
    ],
  },
];
