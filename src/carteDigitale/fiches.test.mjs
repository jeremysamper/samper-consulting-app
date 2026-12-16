// Lancer : node --test src/carteDigitale/fiches.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contenuDepuisCartes, prixDuPlat, ecartsAvecFiches, reprendreEcarts, articlesAuPrixDifferent,
  contradictionsDuContenu, allergenesContraires, preparationsAVerifier, phraseContradiction,
} from './fiches.js';
import { validerContenu, articlesDe } from './contenu.js';

const compteur = () => {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
};

const PLATS = [
  { id: 'p-tartare', nom: 'Tartare', description: 'Frites', categorie: 'Plats', prixVente: 34.5, photoUrl: 'https://x.ch/t.jpg', actif: true, notes: 'secret', recettes: [{ recetteId: 'r-sauce', ordre: 2 }, { recetteId: 'r-tartare', ordre: 1, role: 'principal' }] },
  { id: 'p-soupe', nom: 'Soupe', description: '', categorie: 'Entrées', prixVente: 12, photoUrl: null, actif: true, recettes: [{ recetteId: 'r-fond', ordre: 0 }] },
  { id: 'p-tarte', nom: 'Tarte', description: 'Pommes', categorie: 'Desserts', prixVente: 0, photoUrl: 'http://x.ch/a.jpg', actif: true, recettes: [] },
  { id: 'p-vieux', nom: 'Vieux plat', categorie: 'Plats', prixVente: 20, actif: false, recettes: [] },
  { id: 'p-vin', nom: 'Cornalin', description: null, categorie: 'Boissons', prixVente: 9, actif: true, recettes: [] },
  { id: 'p-cache', nom: 'Plat caché', categorie: 'Plats', prixVente: 18, actif: true, recettes: [] },
];
const CARTES = [
  { id: 'c-midi', nom: 'Carte de midi', masquee: false },
  { id: 'c-vins', nom: 'Les vins', masquee: false },
  { id: 'c-cachee', nom: 'Carte d\'essai', masquee: true },
];
const LIENS = [
  { carte_id: 'c-midi', plat_id: 'p-tarte', ordre: 3 },
  { carte_id: 'c-midi', plat_id: 'p-tartare', ordre: 2 },
  { carte_id: 'c-midi', plat_id: 'p-soupe', ordre: 1 },
  { carte_id: 'c-midi', plat_id: 'p-vieux', ordre: 0 },
  { carte_id: 'c-vins', plat_id: 'p-vin', ordre: 0 },
  { carte_id: 'c-cachee', plat_id: 'p-cache', ordre: 0 },
];
const FORMATS = [
  { plat_id: 'p-vin', libelle: '75 cl', prix: 58, ordre: 2 },
  { plat_id: 'p-vin', libelle: '1 dl', prix: '9.00', ordre: 1 },
];

test('créer depuis une carte : volets, rubriques dans l\'ordre de service, articles dans l\'ordre de la carte', () => {
  const c = contenuDepuisCartes({ cartes: CARTES, carteIds: ['c-midi', 'c-vins'], plats: PLATS, cartePlats: LIENS, formats: FORMATS, role: 'patron', nouvelId: compteur() });
  assert.equal(validerContenu(c).ok, true, JSON.stringify(validerContenu(c).erreurs));
  assert.deepEqual(c.volets.map((v) => v.titre), ['Carte de midi', 'Les vins']);
  assert.deepEqual(c.volets[0].rubriques.map((r) => r.titre), ['Entrées', 'Plats', 'Desserts']);
  assert.deepEqual(c.volets[0].rubriques.map((r) => r.articles.map((a) => a.nom)), [['Soupe'], ['Tartare'], ['Tarte']]);
  const tartare = c.volets[0].rubriques[1].articles[0];
  assert.deepEqual(tartare, { id: tartare.id, plat_id: 'p-tartare', nom: 'Tartare', description: 'Frites', prix: [{ libelle: '', chf: 34.5 }], photo: 'https://x.ch/t.jpg', regimes: [], en_avant: false });
  // Ni notes, ni recettes, ni coûts : la forme de l'article est fermée.
  assert.equal(JSON.stringify(c).includes('secret'), false);
  // Tarte : sans prix (0) ; photo http écartée ; description vide = null.
  assert.deepEqual(c.volets[0].rubriques[2].articles[0].prix, []);
  assert.equal(c.volets[0].rubriques[2].articles[0].photo, null);
  assert.equal(c.volets[0].rubriques[0].articles[0].description, null);
  // Formats dans leur ordre.
  assert.deepEqual(c.volets[1].rubriques[0].articles[0].prix, [{ libelle: '1 dl', chf: 9 }, { libelle: '75 cl', chf: 58 }]);
  // Identifiants neufs et uniques.
  const ids = [...c.volets.map((v) => v.id), ...articlesDe(c).map((x) => x.article.id)];
  assert.equal(new Set(ids).size, ids.length);
});

test('carte cachée : consultant seulement', () => {
  const patron = contenuDepuisCartes({ cartes: CARTES, carteIds: ['c-cachee'], plats: PLATS, cartePlats: LIENS, role: 'patron', nouvelId: compteur() });
  assert.equal(patron.volets.length, 0);
  const consultant = contenuDepuisCartes({ cartes: CARTES, carteIds: ['c-cachee'], plats: PLATS, cartePlats: LIENS, role: 'consultant', nouvelId: compteur() });
  assert.equal(consultant.volets[0].rubriques[0].articles[0].nom, 'Plat caché');
});

test('prix d\'un plat : formats, sinon prix de vente, sinon aucun', () => {
  assert.deepEqual(prixDuPlat(PLATS[0], FORMATS), [{ libelle: '', chf: 34.5 }]);
  assert.deepEqual(prixDuPlat({ id: 'z', prixVente: 12.345 }, []), [{ libelle: '', chf: 12.35 }]);
  assert.deepEqual(prixDuPlat({ id: 'z', prix_vente: null }, []), []);
});

test('écarts avec les fiches : nom, description, prix, photo, plat retiré', () => {
  const c = contenuDepuisCartes({ cartes: CARTES, carteIds: ['c-midi'], plats: PLATS, cartePlats: LIENS, formats: FORMATS, role: 'patron', nouvelId: compteur() });
  assert.deepEqual(ecartsAvecFiches(c, PLATS, FORMATS), []);
  const fichesChangees = PLATS.map((p) => (p.id === 'p-tartare' ? { ...p, nom: 'Tartare de bœuf', prixVente: 36, photoUrl: null } : p.id === 'p-soupe' ? { ...p, description: 'Courge' } : p.id === 'p-tarte' ? { ...p, actif: false } : p));
  const ecarts = ecartsAvecFiches(c, fichesChangees, FORMATS);
  assert.deepEqual(ecarts.map((e) => `${e.nomArticle}:${e.champ}`).sort(), ['Soupe:description', 'Tartare:nom', 'Tartare:photo', 'Tartare:prix', 'Tarte:plat']);
  const prix = ecarts.find((e) => e.champ === 'prix');
  assert.deepEqual(prix.avant, [{ libelle: '', chf: 34.5 }]);
  assert.deepEqual(prix.apres, [{ libelle: '', chf: 36 }]);
  assert.equal(articlesAuPrixDifferent(c, fichesChangees, FORMATS).has(prix.articleId), true);

  // Reprise ligne par ligne : le prix seul.
  const apres = reprendreEcarts(c, ecarts, [prix.cle]);
  assert.deepEqual(ecartsAvecFiches(apres, fichesChangees, FORMATS).map((e) => e.champ).sort(), ['description', 'nom', 'photo', 'plat']);
  assert.notEqual(apres, c);
  assert.equal(c.volets[0].rubriques[1].articles[0].prix[0].chf, 34.5, 'l\'original ne bouge pas');
  // Tout reprendre : il ne reste que le plat retiré, qui ne se reprend pas.
  const tout = reprendreEcarts(c, ecarts, ecarts.map((e) => e.cle));
  assert.deepEqual(ecartsAvecFiches(tout, fichesChangees, FORMATS).map((e) => e.champ), ['plat']);
  assert.equal(validerContenu(tout).ok, true);
});

test('article sans plat lié : aucun écart', () => {
  const c = { volets: [{ id: 'v', titre: 'V', du: null, au: null, rubriques: [{ id: 'r', titre: 'R', articles: [{ id: 'a', plat_id: null, nom: 'Libre', description: null, prix: [], photo: null, regimes: [], en_avant: false }] }] }] };
  assert.deepEqual(ecartsAvecFiches(c, PLATS, []), []);
});

test('régimes contre allergènes : gluten, lait, œufs, poissons, crustacés, mollusques', () => {
  assert.deepEqual(allergenesContraires('sans_gluten', ['gluten', 'lactose']), ['gluten']);
  assert.deepEqual(allergenesContraires('vegetalien', ['lactose', 'oeufs', 'celeri']), ['lactose', 'oeufs']);
  assert.deepEqual(allergenesContraires('vegetarien', ['lactose', 'oeufs', 'crustaces', 'mollusques', 'poissons']), ['crustaces', 'mollusques', 'poissons']);
  assert.deepEqual(allergenesContraires('vegetarien', ['gluten']), []);

  const art = (id, plat, regimes) => ({ id, plat_id: plat, nom: id, description: null, prix: [], photo: null, regimes, en_avant: false });
  const c = { volets: [{ id: 'v', titre: 'V', du: null, au: null, rubriques: [{ id: 'r', titre: 'R', articles: [
    art('Risotto', 'p1', ['vegetarien', 'sans_gluten']),
    art('Salade', 'p2', ['vegetalien']),
    art('Libre', null, ['vegetalien']),
  ] }] }] };
  const allergenes = new Map([['p1', { ids: ['lactose', 'poissons'] }], ['p2', { ids: ['moutarde'] }]]);
  const cs = contradictionsDuContenu(c, allergenes);
  assert.deepEqual(cs, [{ articleId: 'Risotto', nom: 'Risotto', regime: 'vegetarien', allergenes: ['poissons'] }]);
  assert.equal(phraseContradiction(cs[0], (x) => (x === 'poissons' ? 'Poissons' : x)), '« Risotto » est coché végétarien, mais sa fiche contient : poissons.');
  assert.deepEqual(contradictionsDuContenu(c, { p1: { ids: ['gluten'] } }).map((x) => x.regime), ['sans_gluten']);
});

test('préparations à vérifier : toutes les recettes liées, dans l\'ordre de composition', () => {
  const recettes = [{ id: 'r-tartare', nom: 'Tartare' }, { id: 'r-sauce', nom: 'Sauce au fond de volaille', masquee: true }];
  assert.deepEqual(preparationsAVerifier(PLATS[0], recettes), [{ id: 'r-tartare', nom: 'Tartare' }, { id: 'r-sauce', nom: 'Sauce au fond de volaille' }]);
  assert.deepEqual(preparationsAVerifier(PLATS[1], recettes), []);
});
