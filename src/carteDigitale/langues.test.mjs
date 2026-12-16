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
  assert.deepEqual(textesDeVersion(version), ['Carte d\'hiver', 'La carte', 'Entrées', 'Cappuccino de cèpes', 'Écume au foin.', 'Caviar suisse', '30 g', '50 g']);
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
  assert.equal(phraseCouverture(vide), 'Aucun des 8 textes n\'est traduit.');
  const presque = new Map(textes.slice(0, 7).map((t) => [t, `EN ${t}`]));
  presque.set('50 g', '   ');
  const p = couverture(textes, presque);
  assert.deepEqual([p.traduits, p.total, p.complete, p.manquants], [7, 8, false, ['50 g']]);
  assert.equal(phraseCouverture(p), '7 textes traduits sur 8.');
  const tout = couverture(textes, Object.fromEntries(textes.map((t) => [t, `EN ${t}`])));
  assert.equal(tout.complete, true);
  assert.equal(phraseCouverture(tout), 'Les 8 textes sont traduits.');
  assert.equal(couverture([], new Map()).complete, false, 'rien à montrer : jamais complète');
  assert.equal(phraseCouverture(couverture([], null)), 'Aucun texte à traduire.');
});

test('traduction d’un texte : la cible, sinon le texte d’origine', () => {
  const paires = new Map([['Entrées', 'Starters']]);
  assert.equal(traduireTexte(' Entrées ', paires), 'Starters');
  assert.equal(traduireTexte('Plats', paires), 'Plats');
  assert.equal(traduireTexte('Plats', null), 'Plats');
});
