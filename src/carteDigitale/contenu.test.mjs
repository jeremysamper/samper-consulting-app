// Lancer : node --test src/carteDigitale/contenu.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { validerContenu, LIMITES, chfValide, photoValide, jourValide, nouvelArticle, contenuVide, articlesDe } from './contenu.js';

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function article(champs = {}) {
  return { id: U(100), plat_id: 'plat-1', nom: 'Tartare de bœuf', description: 'Frites maison', prix: [{ libelle: '', chf: 34.5 }], photo: 'https://exemple.ch/t.jpg', regimes: [], en_avant: false, ...champs };
}
function contenu({ art = article(), volet = {}, rubrique = {} } = {}) {
  return { volets: [{ id: U(1), titre: 'La carte', du: null, au: null, rubriques: [{ id: U(2), titre: 'Plats', articles: [art], ...rubrique }], ...volet }] };
}
const refuse = (c, motif) => {
  const r = validerContenu(c);
  assert.equal(r.ok, false, JSON.stringify(c).slice(0, 200));
  if (motif) assert.ok(r.erreurs.some((e) => motif.test(e.chemin) || motif.test(e.message)), JSON.stringify(r.erreurs));
};

test('contenu juste accepté, contenu vide accepté', () => {
  assert.deepEqual(validerContenu(contenu()), { ok: true, erreurs: [] });
  assert.equal(validerContenu(contenuVide()).ok, true);
  assert.equal(validerContenu(contenu({ art: article({ plat_id: null, description: null, photo: null, prix: [], regimes: ['vegetarien', 'sans_gluten'], en_avant: true }) })).ok, true);
  assert.equal(validerContenu(contenu({ volet: { du: '2027-02-14', au: '2027-02-14' } })).ok, true);
});

test('clé inconnue refusée à chaque niveau', () => {
  refuse({ volets: [], version: 2 }, /version/);
  refuse(contenu({ volet: { couleur: 'rouge' } }), /couleur/);
  refuse(contenu({ rubrique: { image: 'x' } }), /image/);
  refuse(contenu({ art: article({ cout: 4.2 }) }), /cout/);
  refuse(contenu({ art: article({ notes: 'fond de volaille' }) }), /notes/);
  refuse(contenu({ art: article({ prix: [{ libelle: '', chf: 12, marge: 3 }] }) }), /marge/);
});

test('champ manquant refusé', () => {
  const a = article();
  delete a.en_avant;
  refuse(contenu({ art: a }), /en_avant/);
  refuse({}, /volets/);
  refuse(null);
  refuse([]);
});

test('identifiants, titres et noms', () => {
  refuse(contenu({ volet: { id: 'volet-1' } }), /id/);
  refuse(contenu({ volet: { titre: '   ' } }), /titre/);
  refuse(contenu({ volet: { titre: 'x'.repeat(81) } }), /80/);
  assert.equal(validerContenu(contenu({ volet: { titre: 'x'.repeat(80) } })).ok, true);
  refuse(contenu({ art: article({ nom: '' }) }), /nom/);
  refuse(contenu({ art: article({ nom: 'x'.repeat(121) }) }), /120/);
  refuse(contenu({ art: article({ description: 'x'.repeat(601) }) }), /600/);
  refuse(contenu({ art: article({ plat_id: 12 }) }), /plat/);
});

test('dates des volets : les deux ou aucune, fin après début', () => {
  refuse(contenu({ volet: { du: '2027-02-14', au: null } }), /deux dates/);
  refuse(contenu({ volet: { du: '2027-02-15', au: '2027-02-14' } }), /précède/);
  refuse(contenu({ volet: { du: '2027-02-30', au: '2027-03-01' } }), /invalide/);
  refuse(contenu({ volet: { du: '14.02.2027', au: '15.02.2027' } }), /invalide/);
  assert.equal(jourValide('2028-02-29'), true);
  assert.equal(jourValide('2027-02-29'), false);
});

test('prix : montant, décimales, libellé, nombre de lignes', () => {
  for (const chf of [-1, 10000.01, 12.345, '12', null, Number.NaN, Infinity]) refuse(contenu({ art: article({ prix: [{ libelle: '', chf }] }) }), /Saisissez un prix de 0 à 10 000 CHF/);
  for (const chf of [0, 0.5, 12.35, 10000, 4.1, 0.07]) assert.equal(chfValide(chf), true, String(chf));
  refuse(contenu({ art: article({ prix: [{ libelle: 'x'.repeat(41), chf: 5 }] }) }), /40/);
  refuse(contenu({ art: article({ prix: Array.from({ length: 7 }, (_, i) => ({ libelle: `${i} cl`, chf: 5 })) }) }), /6 prix/);
  assert.equal(validerContenu(contenu({ art: article({ prix: Array.from({ length: 6 }, (_, i) => ({ libelle: `${i} cl`, chf: 5 })) }) })).ok, true);
});

test('photo https seulement, 500 caractères au plus', () => {
  refuse(contenu({ art: article({ photo: 'http://exemple.ch/t.jpg' }) }), /https/);
  refuse(contenu({ art: article({ photo: 'https://exemple.ch/a b.jpg' }) }), /https/);
  refuse(contenu({ art: article({ photo: `https://exemple.ch/${'a'.repeat(490)}` }) }), /https/);
  assert.equal(photoValide('https://xyz.supabase.co/storage/v1/object/public/recette-photos/a.jpg'), true);
  assert.equal(photoValide('javascript:alert(1)'), false);
  assert.equal(photoValide('https://'), false);
});

test('régimes : sous-ensemble connu, sans répétition', () => {
  refuse(contenu({ art: article({ regimes: ['halal'] }) }), /régime/);
  refuse(contenu({ art: article({ regimes: ['vegetarien', 'vegetarien'] }) }), /régime/);
  refuse(contenu({ art: article({ en_avant: 'oui' }) }), /mise en avant/);
});

test('plafonds : volets, rubriques, articles, poids', () => {
  const volet = (i) => ({ id: U(1000 + i), titre: `V${i}`, du: null, au: null, rubriques: [] });
  assert.equal(validerContenu({ volets: Array.from({ length: LIMITES.volets }, (_, i) => volet(i)) }).ok, true);
  refuse({ volets: Array.from({ length: LIMITES.volets + 1 }, (_, i) => volet(i)) }, /12 volets/);
  refuse(contenu({ volet: { rubriques: Array.from({ length: 41 }, (_, i) => ({ id: U(2000 + i), titre: 'R', articles: [] })) } }), /40 rubriques/);
  refuse(contenu({ rubrique: { articles: Array.from({ length: 151 }, (_, i) => article({ id: U(3000 + i) })) } }), /150 articles/);
  // Poids : 12 volets x 40 rubriques x 150 articles tiennent dans la forme, pas dans 400 Ko.
  const lourd = { volets: [{ id: U(1), titre: 'V', du: null, au: null, rubriques: Array.from({ length: 6 }, (_, r) => ({ id: U(5000 + r), titre: 'R', articles: Array.from({ length: 150 }, (_, i) => article({ id: U(10000 + r * 1000 + i), description: 'é'.repeat(300) })) })) }] };
  refuse(lourd, /400 Ko/);
});

test('message nommant le lieu de l\'erreur', () => {
  const r = validerContenu(contenu({ art: article({ nom: 'Tartare', prix: [{ libelle: '', chf: -2 }] }) }));
  assert.match(r.erreurs[0].message, /Volet 1 \(La carte\), rubrique 1 \(Plats\), article 1 \(Tartare\)/);
  assert.equal(r.erreurs[0].chemin, 'volets[0].rubriques[0].articles[0].prix[0].chf');
});

test('article neuf et parcours à plat', () => {
  let n = 0;
  const a = nouvelArticle({ nom: 'Soupe' }, () => U(++n));
  assert.equal(a.id, U(1));
  assert.deepEqual(Object.keys(a).sort(), ['description', 'en_avant', 'id', 'nom', 'photo', 'plat_id', 'prix', 'regimes']);
  assert.equal(articlesDe(contenu()).length, 1);
  assert.equal(articlesDe(null).length, 0);
});
