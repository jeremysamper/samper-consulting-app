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
