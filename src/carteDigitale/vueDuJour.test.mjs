// Lancer : node --test src/carteDigitale/vueDuJour.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { vueDuJour, prixTexte, voletVisible, MENTION_SANS_FICHE } from './vueDuJour.js';

const art = (id, plat, champs = {}) => ({ id, plat_id: plat, nom: id, description: null, prix: [{ libelle: '', chf: 20 }], photo: null, regimes: [], en_avant: false, ...champs });
const VERSION = {
  titre: 'Carte d\'hiver',
  contenu: { volets: [
    { id: 'v-carte', titre: 'La carte', du: null, au: null, rubriques: [
      { id: 'r-plats', titre: 'Plats', articles: [art('Tartare', 'p-tartare'), art('Soupe', 'p-soupe', { regimes: ['vegetarien'] }), art('Libre', null)] },
      { id: 'r-desserts', titre: 'Desserts', articles: [art('Tarte', 'p-tarte')] },
    ] },
    { id: 'v-valentin', titre: 'Saint-Valentin', du: '2027-02-13', au: '2027-02-14', rubriques: [
      { id: 'r-menu', titre: 'Menu', articles: [art('Homard', 'p-homard', { prix: [{ libelle: 'Pour deux', chf: 1290 }] })] },
    ] },
  ] },
};
const ALLERGENES = new Map([
  ['p-tartare', { ids: ['oeufs', 'moutarde'], libres: [], sansFiche: false }],
  ['p-soupe', { ids: [], libres: [], sansFiche: false }],
  ['p-tarte', { ids: ['gluten'], libres: ['Cannelle'], sansFiche: false }],
  ['p-homard', { ids: ['crustaces'], libres: [], sansFiche: false }],
]);
const ids = (vue) => vue.volets.map((v) => `${v.titre}:${v.rubriques.map((r) => r.articles.map((a) => a.nom).join(',')).join('|')}`);

test('jour ordinaire : volet daté caché, allergènes et régimes joints', () => {
  const vue = vueDuJour(VERSION, [], {}, [], ALLERGENES, '2026-12-16');
  assert.deepEqual(ids(vue), ['La carte:Tartare,Soupe,Libre|Tarte']);
  const [tartare, soupe, libre] = vue.volets[0].rubriques[0].articles;
  assert.equal(tartare.allergenes.texte, 'Allergènes : Œufs, Moutarde');
  assert.equal(soupe.allergenes.texte, '');
  assert.deepEqual(soupe.regimes, [{ id: 'vegetarien', libelle: 'Végétarien' }]);
  assert.equal(libre.allergenes.texte, MENTION_SANS_FICHE);
  assert.equal(vue.volets[0].rubriques[1].articles[0].allergenes.texte, 'Allergènes : Gluten, Cannelle');
  assert.equal(tartare.prix[0].texte, '20.00');
});

test('volet daté : visible entre ses jours de Zurich, bornes comprises', () => {
  assert.equal(ids(vueDuJour(VERSION, [], {}, [], ALLERGENES, '2027-02-13')).length, 2);
  assert.equal(ids(vueDuJour(VERSION, [], {}, [], ALLERGENES, '2027-02-14')).length, 2);
  assert.equal(ids(vueDuJour(VERSION, [], {}, [], ALLERGENES, '2027-02-15')).length, 1);
  assert.equal(voletVisible({ du: null, au: null }, '2027-01-01'), true);
  assert.equal(vueDuJour(VERSION, [], {}, [], ALLERGENES, '2027-02-14').volets[1].rubriques[0].articles[0].prix[0].texte, '1 290.00');
});

test('épuisé à la main : le jour même seulement', () => {
  const etats = [{ article_id: 'Tartare', plat_id: 'p-tartare', epuise_le: '2026-12-16', masque: false }];
  const auj = vueDuJour(VERSION, etats, {}, [], ALLERGENES, '2026-12-16').volets[0].rubriques[0].articles[0];
  assert.equal(auj.epuise, true);
  assert.equal(auj.epuiseSource, 'main');
  assert.equal(vueDuJour(VERSION, etats, {}, [], ALLERGENES, '2026-12-17').volets[0].rubriques[0].articles[0].epuise, false, 'tombé le lendemain');
});

test('épuisé par la caisse : rupture du jour, épuisé durable, compteur à zéro', () => {
  const jour = '2026-12-16';
  const epuise = (bouton) => vueDuJour(VERSION, [], { 'p-tartare': bouton }, [], ALLERGENES, jour).volets[0].rubriques[0].articles[0];
  assert.equal(epuise({ rupture_le: jour }).epuise, true);
  assert.equal(epuise({ rupture_le: jour }).epuiseSource, 'caisse');
  assert.equal(epuise({ rupture_le: '2026-12-15' }).epuise, false);
  assert.equal(epuise({ epuise_durable: true }).epuise, true);
  assert.equal(epuise({ portions_le: jour, portions_restantes: 0 }).epuise, true);
  assert.equal(epuise({ portions_le: jour, portions_restantes: 3 }).epuise, false);
  // Les boutons peuvent venir en liste (lecture brute de caisse_boutons).
  assert.equal(vueDuJour(VERSION, [], [{ plat_id: 'p-tartare', rupture_le: jour }], [], ALLERGENES, jour).volets[0].rubriques[0].articles[0].epuise, true);
});

test('masqué : retiré ; rubrique et volet vidés retirés', () => {
  const etats = [{ article_id: 'Tarte', masque: true, epuise_le: null }];
  assert.deepEqual(ids(vueDuJour(VERSION, etats, {}, [], ALLERGENES, '2026-12-16')), ['La carte:Tartare,Soupe,Libre']);
  const tout = ['Tartare', 'Soupe', 'Libre', 'Tarte'].map((a) => ({ article_id: a, masque: true }));
  assert.deepEqual(vueDuJour(VERSION, tout, {}, [], ALLERGENES, '2026-12-16').volets, []);
});

test('suggestions du moment en tête, dans leur ordre, jours de Zurich', () => {
  const suggestions = [
    { id: 's2', titre: 'Truffe blanche', description: 'Sur les pâtes', prix_chf: '18.00', du: '2026-12-10', au: '2026-12-20', ordre: 2, plat_id: null },
    { id: 's1', titre: 'Bolets', description: null, prix_chf: null, du: '2026-12-16', au: '2026-12-16', ordre: 1, plat_id: 'p-soupe' },
    { id: 's3', titre: 'Passée', du: '2026-12-01', au: '2026-12-15', ordre: 0 },
  ];
  const vue = vueDuJour(VERSION, [], { 'p-soupe': { rupture_le: '2026-12-16' } }, suggestions, ALLERGENES, '2026-12-16');
  assert.deepEqual(vue.suggestions.map((s) => s.titre), ['Bolets', 'Truffe blanche']);
  assert.equal(vue.suggestions[0].epuise, true);
  assert.equal(vue.suggestions[0].prix, null);
  assert.deepEqual(vue.suggestions[1].prix, { chf: 18, texte: '18.00' });
  assert.equal(vue.suggestions[1].allergenes.texte, MENTION_SANS_FICHE);
  assert.deepEqual(vueDuJour(VERSION, [], {}, suggestions, ALLERGENES, '2026-12-21').suggestions, []);
});

test('entrées absentes ou mal formées', () => {
  assert.equal(vueDuJour(null, [], {}, [], ALLERGENES, '2026-12-16'), null);
  assert.equal(vueDuJour(VERSION, [], {}, [], ALLERGENES, '16.12.2026'), null);
  assert.equal(prixTexte(0), '0.00');
  assert.equal(prixTexte(null), '');
});
