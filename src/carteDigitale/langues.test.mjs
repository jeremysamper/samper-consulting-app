// Lancer : node --test src/carteDigitale/langues.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  couverture, phraseCouverture, suggestionsATraduire, textesATraduire, textesDeSuggestions, textesDeVersion, traduireTexte,
} from './langues.js';

const version = {
  titre: 'Carte d\'hiver',
  contenu: { volets: [{ id: 'v1', titre: 'La carte', du: null, au: null, rubriques: [
    { id: 'r1', titre: 'Entrées', articles: [
      { id: 'a1', nom: 'Cappuccino de cèpes', description: 'Écume au foin.', prix: [{ libelle: '', chf: 16 }] },
      { id: 'a2', nom: ' Caviar suisse ', description: null, prix: [{ libelle: '30 g', chf: 95 }, { libelle: '50 g', chf: 150 }] },
      { id: 'a3', nom: 'Cappuccino de cèpes', description: '', prix: [] },
    ] },
  ] }] },
};

test('textes d’une version : ordre de lecture, sans vide ni doublon, espaces retirés', () => {
  assert.deepEqual(textesDeVersion(version), ['La carte', 'Entrées', 'Cappuccino de cèpes', 'Écume au foin.', 'Caviar suisse', '30 g', '50 g']);
  assert.deepEqual(textesDeVersion(null), []);
});

test('suggestions : du jour et à venir seulement, titre et description', () => {
  const s = [
    { titre: 'Civet', description: 'Chasse', du: '2026-12-10', au: '2026-12-16' },
    { titre: 'Bûche', description: '', du: '2026-12-20', au: '2026-12-26' },
    { titre: 'Passée', description: 'x', du: '2026-12-01', au: '2026-12-15' },
  ];
  const a = suggestionsATraduire(s, '2026-12-16');
  assert.deepEqual(a.map((x) => x.titre), ['Civet', 'Bûche']);
  assert.deepEqual(textesDeSuggestions(a), ['Civet', 'Chasse', 'Bûche']);
  assert.deepEqual(textesATraduire(version, [{ titre: 'Entrées', description: 'Neuf' }]).slice(-2), ['50 g', 'Neuf']);
});

test('couverture : complète seulement quand chaque texte est traduit', () => {
  const textes = textesDeVersion(version);
  const vide = couverture(textes, new Map());
  assert.equal(vide.complete, false);
  assert.equal(vide.traduits, 0);
  assert.equal(phraseCouverture(vide), 'Sur les 7 textes, aucun n’est encore traduit.');
  const presque = new Map(textes.slice(0, 6).map((t) => [t, `EN ${t}`]));
  presque.set('50 g', '   ');
  const p = couverture(textes, presque);
  assert.deepEqual([p.traduits, p.total, p.complete, p.manquants], [6, 7, false, ['50 g']]);
  assert.equal(phraseCouverture(p), '6 textes traduits sur 7.');
  const tout = couverture(textes, Object.fromEntries(textes.map((t) => [t, `EN ${t}`])));
  assert.equal(tout.complete, true);
  assert.equal(phraseCouverture(tout), 'Les 7 textes sont traduits.');
  assert.equal(couverture([], new Map()).complete, false, 'rien à montrer : jamais complète');
  assert.equal(phraseCouverture(couverture([], null)), 'Vous n’avez aucun texte à traduire.');
});

test('compte des textes traduits : singulier pour 0 et 1, pluriel à partir de 2', () => {
  assert.equal(phraseCouverture({ total: 36, traduits: 0 }), 'Sur les 36 textes, aucun n’est encore traduit.');
  assert.equal(phraseCouverture({ total: 36, traduits: 1 }), '1 texte traduit sur 36.');
  assert.equal(phraseCouverture({ total: 36, traduits: 2 }), '2 textes traduits sur 36.');
});

test('traduction d’un texte : la cible, sinon le texte d’origine', () => {
  const paires = new Map([['Entrées', 'Starters']]);
  assert.equal(traduireTexte(' Entrées ', paires), 'Starters');
  assert.equal(traduireTexte('Plats', paires), 'Plats');
  assert.equal(traduireTexte('Plats', null), 'Plats');
});

test('clé source : les blancs de bord retirés comme par la base, pas l’espace insécable', () => {
  assert.deepEqual(textesDeVersion({ titre: 'Hors clé', contenu: { volets: [{ titre: '\t Volet \r\n', rubriques: [] }] } }), ['Volet']);
  assert.equal(traduireTexte('\u00a0Rösti', { '\u00a0Rösti': 'Rosti' }), 'Rosti');
});
