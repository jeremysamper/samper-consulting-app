// node --test : règles de la carte interactive publique.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adresseDepuisChemin, estAdresseDemo, ficheClient, platsEnOrdre, AUCUN_ALLERGENE,
  jetonDepuisRecherche, modeDepuisRecherche, lienCommande,
} from './regles.js';
import { carteDemoPublique } from './demo.js';
import { jetonDemoTable } from '../demo/donnees/salle.js';

test('adresse lue dans le chemin', () => {
  assert.equal(adresseDepuisChemin('/carte/woodland-village'), 'woodland-village');
  assert.equal(adresseDepuisChemin('/carte/Woodland/'), 'woodland');
  assert.equal(adresseDepuisChemin('/carte/ab'), '');
  assert.equal(adresseDepuisChemin('/commande/woodland'), '');
  assert.ok(estAdresseDemo('demo'));
  assert.ok(!estAdresseDemo('woodland'));
});

const recettes = [
  { id: 'r1', allergenes: ['gluten', 'lactose'] },
  { id: 'r2', allergenes: ['lactose', 'sulfites'] },
  { id: 'r3', allergenes: [] },
];

test('fiche : allergènes de toutes les recettes, une seule fois, libellés du référentiel', () => {
  const f = ficheClient({ id: 'p', nom: ' Gratin ', prix: 24, recettes: ['r1', 'r2'] }, recettes, {}, null);
  assert.equal(f.nom, 'Gratin');
  assert.equal(f.prix, '24.00');
  // La fiche porte déjà le titre « Allergènes » : la ligne n'en garde que la liste.
  assert.doesNotMatch(f.allergenes, /^Allergènes/);
  assert.equal((f.allergenes.match(/Lait/g) || []).length, 1);
  assert.match(f.allergenes, /Gluten/);
  assert.match(f.allergenes, /Sulfites/i);
  assert.equal(f.sansFiche, false);
});

test('fiche : plat sans recette = demander à l\'équipe, jamais « aucun »', () => {
  const f = ficheClient({ id: 'p', nom: 'Plat du jour', prix: null, recettes: [] }, recettes, {}, null);
  assert.equal(f.sansFiche, true);
  assert.match(f.allergenes, /^Demandez à l'équipe/);
  assert.equal(f.prix, '');
  // Recette archivée : la base ne la rend pas, le plat est donc sans fiche.
  const g = ficheClient({ id: 'q', nom: 'X', recettes: ['r-archivee'] }, recettes, {}, null);
  assert.equal(g.sansFiche, true);
});

test('fiche : recettes sans allergène = aucun allergène déclaré', () => {
  const f = ficheClient({ id: 'p', nom: 'Salade', recettes: ['r3'] }, recettes, {}, null);
  assert.equal(f.allergenes, AUCUN_ALLERGENE);
});

test('fiche : accords de la fiche salle liée seulement', () => {
  const accords = { fs1: [{ type: 'vin', nom: 'Fendant', region: 'Valais' }, { type: 'vin', nom: '' }] };
  const f = ficheClient({ id: 'p', nom: 'Filet', recettes: [] }, [], accords, 'fs1');
  assert.deepEqual(f.accords, [{ type: 'Vin', nom: 'Fendant', region: 'Valais' }]);
  assert.deepEqual(ficheClient({ id: 'p', nom: 'Filet', recettes: [] }, [], accords, null).accords, []);
});

test('ordre de lecture : page par page, chaque plat une fois, plats absents écartés', () => {
  const donnees = {
    pages: [
      { zones: [{ plat: 'a' }, { plat: 'b' }, { plat: null }] },
      { zones: [{ plat: 'a' }, { plat: 'c' }, { plat: 'inconnu' }] },
    ],
    plats: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  };
  assert.deepEqual(platsEnOrdre(donnees).map((x) => x.plat.id), ['a', 'b', 'c']);
});

test('démo : même forme que carte_publique, chaque zone tombe sur un plat', () => {
  const d = carteDemoPublique();
  assert.ok(d.pages.length === 1 && d.pages[0].zones.length >= 6);
  const ids = new Set(d.plats.map((p) => p.id));
  d.pages[0].zones.forEach((z) => {
    assert.ok(ids.has(z.plat));
    assert.ok(z.x >= 0 && z.y >= 0 && z.x + z.largeur <= 1 && z.y + z.hauteur <= 1);
  });
  assert.match(d.pages[0].image, /^data:image\/svg\+xml/);
  const f = ficheClient(d.plats[0], d.recettes, d.accords, d.pages[0].zones[0].fiche);
  assert.ok(f.nom && f.allergenes);
});

// ── Lot 2 : la table, le widget du site, la commande ──

const JETON = 'Ab3_-xY9Ab3_-xY9Ab3_-xY9';

test('mode demandé par le widget : modal, integre, sinon la page', () => {
  assert.equal(modeDepuisRecherche('?mode=modal'), 'modal');
  assert.equal(modeDepuisRecherche('?mode=integre&t=x'), 'integre');
  assert.equal(modeDepuisRecherche('?mode=autre'), 'page');
  assert.equal(modeDepuisRecherche(''), 'page');
  assert.equal(jetonDepuisRecherche(`?t=${JETON}&mode=page`), JETON);
});

test('« Commander » : la commande de la maison, avec le jeton quand il est lisible', () => {
  assert.equal(lienCommande('bar-du-lac-k3x9z', JETON), `/commande/bar-du-lac-k3x9z?t=${JETON}`);
  assert.equal(lienCommande('bar-du-lac-k3x9z', ''), '/commande/bar-du-lac-k3x9z');
  assert.equal(lienCommande('bar-du-lac-k3x9z', 'court'), '/commande/bar-du-lac-k3x9z');
  assert.equal(lienCommande('demo', JETON), `/commande/demo?t=${JETON}`);
  assert.equal(lienCommande(null, JETON), '');
  assert.equal(lienCommande('../admin', JETON), '');
  assert.equal(lienCommande('Majuscules', JETON), '');
});

test('démo : le jeton d\'une table la nomme, un autre jeton ne nomme rien', () => {
  const avec = carteDemoPublique(jetonDemoTable('7'));
  assert.equal(avec.table, '7');
  assert.equal(avec.commande, 'demo');
  assert.equal(carteDemoPublique().table, null);
  assert.equal(carteDemoPublique(JETON).table, null);
  // Sans jeton de table (site du restaurant), l'adresse de la commande ne sort pas.
  assert.equal(carteDemoPublique().commande, null);
  assert.equal(carteDemoPublique(JETON).commande, null);
  assert.equal(carteDemoPublique('court').table, null);
  assert.equal(carteDemoPublique(jetonDemoTable('21')).table, '21');
});

// ── Lot 3 ──
import {
  articlesDuPlat, carteServie, gestesPermis, produitsParPlat, reponseAppel, GESTES,
} from './regles.js';
import { appelDemo, PLAT_EPUISE_DEMO } from './demo.js';
import { carteDemo } from '../commande/demo.js';

const CARTES = [
  { adresse: 'midi', plages: [{ de: '11:00', a: '15:00' }] },
  { adresse: 'soir', plages: [{ de: '18:00', a: '23:00' }] },
  { adresse: 'boissons', plages: [] },
];
const h = (hh, mm = 0) => hh * 60 + mm;

test('carte servie : celle dont une plage couvre l\'heure', () => {
  assert.equal(carteServie({ demandee: 'soir', cartes: CARTES, minutes: h(12) }), 'midi');
  assert.equal(carteServie({ demandee: 'midi', cartes: CARTES, minutes: h(19, 30) }), 'soir');
  assert.equal(carteServie({ demandee: 'midi', cartes: CARTES, minutes: h(12) }), 'midi');
});

test('carte servie : la carte demandée sans plage, ou quand aucune plage ne couvre', () => {
  assert.equal(carteServie({ demandee: 'boissons', cartes: CARTES, minutes: h(12) }), 'boissons');
  assert.equal(carteServie({ demandee: 'midi', cartes: CARTES, minutes: h(16) }), 'midi');
  assert.equal(carteServie({ demandee: 'soir', cartes: CARTES, minutes: h(9) }), 'soir');
  assert.equal(carteServie({ demandee: 'inconnue', cartes: CARTES, minutes: h(12) }), 'inconnue');
  assert.equal(carteServie({ demandee: 'midi', cartes: null, minutes: h(12) }), 'midi');
});

test('carte servie : une plage qui passe minuit, la première carte de la maison d\'abord', () => {
  const cartes = [
    { adresse: 'nuit', plages: [{ de: '22:00', a: '02:00' }] },
    { adresse: 'tard', plages: [{ de: '23:00', a: '03:00' }] },
    { adresse: 'jour', plages: [{ de: '08:00', a: '20:00' }] },
  ];
  assert.equal(carteServie({ demandee: 'jour', cartes, minutes: h(1) }), 'nuit');
  assert.equal(carteServie({ demandee: 'jour', cartes, minutes: h(2, 30) }), 'tard');
  assert.equal(carteServie({ demandee: 'nuit', cartes, minutes: h(23, 30) }), 'nuit');
});

test('produits par plat et articles d\'un plat : un par format', () => {
  const m = produitsParPlat([
    { id: 'p1', nom: 'Velouté', prix: 14, formats: [] },
    { id: 'p2', nom: 'Cornalin', prix: 9, formats: [{ id: 'f1', libelle: '1 dl', prix: 9 }, { id: 'f2', libelle: '75 cl', prix: 58 }] },
    null,
  ]);
  assert.equal(m.size, 2);
  assert.deepEqual(articlesDuPlat(m.get('p1')).map((a) => [a.id, a.prix]), [['p1', 14]]);
  assert.deepEqual(articlesDuPlat(m.get('p2')).map((a) => [a.id, a.format, a.prix]), [['p2~f1', '1 dl', 9], ['p2~f2', '75 cl', 58]]);
  assert.deepEqual(articlesDuPlat(m.get('absent')), []);
});

test('gestes permis : avec une table et la réponse de la base seulement', () => {
  assert.deepEqual(gestesPermis({ table: '7', appels: { serveur: true, addition: true } }), ['serveur', 'addition']);
  assert.deepEqual(gestesPermis({ table: '7', appels: { serveur: false, addition: true } }), ['addition']);
  assert.deepEqual(gestesPermis({ table: null, appels: { serveur: true, addition: true } }), []);
  assert.deepEqual(gestesPermis({ table: '7', appels: null }), []);
  assert.deepEqual(gestesPermis(null), []);
});

test('réponse d\'un appel : prévenu, déjà prévenu, refus en phrase', () => {
  assert.deepEqual(reponseAppel('serveur', { ok: true }), { ok: true, texte: GESTES.serveur.fait });
  assert.deepEqual(reponseAppel('addition', { ok: true, deja: true }), { ok: true, texte: GESTES.addition.deja });
  assert.equal(reponseAppel('serveur', { erreur: 'indisponible' }).ok, false);
  assert.match(reponseAppel('serveur', { erreur: 'trop_vite' }).texte, /Patientez/);
  assert.match(reponseAppel('serveur', null).texte, /connexion/);
  assert.equal(GESTES.serveur.question('Table 7'), 'Voulez-vous appeler le serveur à la table 7 ?');
});

test('démo : la carte selon l\'heure, les gestes avec une table, l\'appel déjà prévenu', async () => {
  const sept = jetonDemoTable('7');
  assert.equal(carteDemoPublique(sept, 'demo', h(12)).servir, 'demo-midi');
  assert.equal(carteDemoPublique(sept, 'demo', h(20)).servir, 'demo');
  assert.equal(carteDemoPublique('', 'demo-midi', h(23)).servir, 'demo');
  assert.equal(carteDemoPublique('', 'demo-midi', h(12)).nom, 'Menu de midi');
  assert.deepEqual(carteDemoPublique(sept, 'demo', h(20)).appels, { serveur: true, addition: true });
  assert.equal(carteDemoPublique('', 'demo', h(20)).appels, null);
  assert.equal(carteDemoPublique('', 'demo', h(20)).cartes.length, 2);
  assert.deepEqual(await appelDemo({ jeton: sept, type: 'serveur' }), { ok: true });
  assert.deepEqual(await appelDemo({ jeton: sept, type: 'serveur' }), { ok: true, deja: true });
  assert.deepEqual(await appelDemo({ jeton: 'faux', type: 'serveur' }), { erreur: 'indisponible' });
});

test('démo : les plats de la carte se commandent, sauf le plat épuisé', () => {
  const d = carteDemoPublique(jetonDemoTable('7'), 'demo', h(20));
  const ids = new Set(carteDemo().produits.map((p) => p.id));
  const plats = d.plats.map((p) => p.id);
  assert.ok(plats.includes(PLAT_EPUISE_DEMO));
  assert.ok(!ids.has(PLAT_EPUISE_DEMO));
  assert.ok(plats.filter((id) => id !== PLAT_EPUISE_DEMO).every((id) => ids.has(id)));
});
