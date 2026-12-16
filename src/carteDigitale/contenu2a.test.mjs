// Cas de l'essai du lot 2a (supabase/essais/20261216_carte_digitale.sql,
// section 8) rejoués sur validerContenu : la règle JS doit rendre la même
// réponse que carte_digitale_contenu_valide de la base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validerContenu, tailleContenu, photoNormalisee, longueur } from './contenu.js';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const article = (plus = {}) => ({
  id: uuid(), plat_id: null, nom: 'Tartare de bœuf', description: 'Couteau, câpres, frites maison',
  prix: [{ libelle: '', chf: 34.5 }, { libelle: 'Grande', chf: 42 }],
  photo: 'https://example.ch/photo.jpg', regimes: [], en_avant: false, ...plus,
});
const rubrique = (articles, plus = {}) => ({ id: uuid(), titre: 'Plats', articles, ...plus });
const volet = (rubriques, plus = {}) => ({ id: uuid(), titre: 'La carte', du: null, au: null, rubriques, ...plus });
const contenu = (volets) => ({ volets });
const avecArticle = (a) => contenu([volet([rubrique([a])])]);
const sans = (o, k) => { const c = { ...o }; delete c[k]; return c; };
const fois = (k, f) => Array.from({ length: k }, f);
const valide = (c) => validerContenu(c).ok;

test('2a : les cinq formes acceptées', () => {
  assert.equal(valide(avecArticle(article())), true);
  assert.equal(valide({ volets: [] }), true);
  assert.equal(valide(contenu([volet([rubrique([article({ prix: [], photo: null, description: null, regimes: ['vegetarien', 'sans_gluten'], en_avant: true })])], { du: '2027-02-14', au: '2027-02-14' })])), true);
  assert.equal(valide(avecArticle(article({ prix: [
    { libelle: 'x'.repeat(40), chf: 0 }, { libelle: 'b', chf: 10000 }, { libelle: 'c', chf: 1.5 },
    { libelle: 'd', chf: 2.25 }, { libelle: 'e', chf: 3 }, { libelle: 'f', chf: 4 }] }))), true);
  assert.equal(valide(contenu(fois(12, () => volet([])))) && valide(contenu([volet(fois(40, () => rubrique([])))]))
    && valide(contenu([volet([rubrique(fois(150, () => article()))])])), true);
});

test('2a : les quarante formes refusées', () => {
  const cas = [
    ['nul', null],
    ['tableau au premier niveau', []],
    ['clé inconnue au premier niveau', { volets: [], cout: 1 }],
    ['volets absent', {}],
    ['volets pas un tableau', { volets: {} }],
    ['clé inconnue dans un volet', contenu([volet([], { notes: 'x' })])],
    ['clé absente dans un volet', contenu([sans(volet([]), 'au')])],
    ['clé inconnue dans une rubrique', contenu([volet([rubrique([], { cout: 3 })])])],
    ['clé inconnue dans un article (cout)', avecArticle(article({ cout: 12.5 }))],
    ['clé inconnue dans un article (notes)', avecArticle(article({ notes: 'fournisseur' }))],
    ['clé absente dans un article', avecArticle(sans(article(), 'en_avant'))],
    ['clé inconnue dans un prix', avecArticle(article({ prix: [{ libelle: '', chf: 5, marge: 3 }] }))],
    ['prix sans libellé', avecArticle(article({ prix: [{ chf: 5 }] }))],
    ['prix négatif', avecArticle(article({ prix: [{ libelle: '', chf: -1 }] }))],
    ['prix au-dessus de 10 000', avecArticle(article({ prix: [{ libelle: '', chf: 10000.01 }] }))],
    ['prix à trois décimales', avecArticle(article({ prix: [{ libelle: '', chf: 1.234 }] }))],
    ['prix en texte', avecArticle(article({ prix: [{ libelle: '', chf: '12' }] }))],
    ['libellé de 41 caractères', avecArticle(article({ prix: [{ libelle: 'x'.repeat(41), chf: 1 }] }))],
    ['sept prix', avecArticle(article({ prix: fois(7, () => ({ libelle: '', chf: 1 })) }))],
    ['photo en http://', avecArticle(article({ photo: 'http://example.ch/p.jpg' }))],
    ['photo de 501 caractères', avecArticle(article({ photo: `https://example.ch/${'a'.repeat(482)}` }))],
    ['photo avec une espace', avecArticle(article({ photo: 'https://example.ch/a b.jpg' }))],
    ['régime inconnu', avecArticle(article({ regimes: ['halal'] }))],
    ['régime en double', avecArticle(article({ regimes: ['vegetarien', 'vegetarien'] }))],
    ['en_avant en texte', avecArticle(article({ en_avant: 'oui' }))],
    ['id pas un uuid', avecArticle(article({ id: 'article-1' }))],
    ['nom vide', avecArticle(article({ nom: '   ' }))],
    ['nom de 121 caractères', avecArticle(article({ nom: 'n'.repeat(121) }))],
    ['description de 601 caractères', avecArticle(article({ description: 'd'.repeat(601) }))],
    ['plat_id vide', avecArticle(article({ plat_id: '' }))],
    ['titre de volet de 81 caractères', contenu([volet([], { titre: 't'.repeat(81) })])],
    ['titre de rubrique vide', contenu([volet([rubrique([], { titre: '' })])])],
    ['du sans au', contenu([volet([], { du: '2027-02-14' })])],
    ['au avant du', contenu([volet([], { du: '2027-02-14', au: '2027-02-13' })])],
    ['30 février', contenu([volet([], { du: '2027-02-30', au: '2027-03-01' })])],
    ['date au mauvais format', contenu([volet([], { du: '14.02.2027', au: '15.02.2027' })])],
    ['13 volets', contenu(fois(13, () => volet([])))],
    ['41 rubriques', contenu([volet(fois(41, () => rubrique([])))])],
    ['151 articles', contenu([volet([rubrique(fois(151, () => article()))])])],
    ['plus de 400 Ko', contenu([volet(fois(40, () => rubrique(fois(20, () => article({ description: 'é'.repeat(600) })))))])],
  ];
  assert.equal(cas.length, 40);
  cas.forEach(([nom, c]) => assert.equal(valide(c), false, nom));
});

test('2a : longueurs en caractères, blancs comptés comme la base', () => {
  // Un émoji compte un caractère pour char_length, deux unités UTF-16 en JS.
  assert.equal(longueur('\u{1F37D}'), 1);
  assert.equal(valide(avecArticle(article({ nom: '\u{1F37D}'.repeat(120) }))), true);
  // btrim n'ôte que l'espace : une tabulation seule est un titre pour la base.
  assert.equal(valide(contenu([volet([], { titre: '\t' })])), true);
  assert.equal(valide(contenu([volet([], { titre: '  ' })])), false);
  assert.equal(valide(avecArticle(article({ plat_id: 'p'.repeat(201) }))), false);
  assert.equal(valide(avecArticle(article({ id: '00000000-0000-4000-8000-ABCDEF000001' }))), true);
});

test('2a : montant lu tel qu’il part en JSON', () => {
  assert.equal(valide(avecArticle(article({ prix: [{ libelle: '', chf: 0.1 + 0.2 }] }))), false);
  assert.equal(valide(avecArticle(article({ prix: [{ libelle: '', chf: 19.9 }] }))), true);
});

test('2a : poids mesuré comme octet_length du jsonb', () => {
  // Texte d'un jsonb : une espace après chaque « : » et chaque « , ».
  assert.equal(tailleContenu({ volets: [] }), Buffer.byteLength('{"volets": []}'));
  const c = { a: [1, 2], b: { c: 'é', d: null } };
  assert.equal(tailleContenu(c), Buffer.byteLength('{"a": [1, 2], "b": {"c": "é", "d": null}}'));
});

test('2a : photo saisie ramenée par new URL', () => {
  assert.equal(photoNormalisee(' https://Exemple.ch/a b.jpg '), 'https://exemple.ch/a%20b.jpg');
  assert.equal(photoNormalisee('https://exemple.ch/plat-épicé.jpg'), 'https://exemple.ch/plat-%C3%A9pic%C3%A9.jpg');
  assert.equal(photoNormalisee('http://exemple.ch/a.jpg'), null);
  assert.equal(photoNormalisee(''), null);
});
