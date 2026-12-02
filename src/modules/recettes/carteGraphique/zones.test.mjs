// node --test : règles pures de l'éditeur de la carte interactive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ZONE_MIN, adresseValide, proposerAdresse, urlCarte, zoneDepuisPoints, gardee,
  deplacee, agrandie, dupliquee, ficheProposee, bilanZones, platsProposes,
} from './zones.js';

const dansLaPage = (z) => z.x >= 0 && z.y >= 0 && z.x + z.largeur <= 1.0001 && z.y + z.hauteur <= 1.0001;

test('adresse : même forme que la base', () => {
  assert.ok(adresseValide('woodland-village'));
  assert.ok(adresseValide('abc'));
  assert.ok(!adresseValide('ab'));
  assert.ok(!adresseValide('-abc'));
  assert.ok(!adresseValide('abc-'));
  assert.ok(!adresseValide('Abc'));
  assert.ok(!adresseValide('a'.repeat(41)));
  assert.ok(!adresseValide(null));
});

test('adresse proposée : sans accents, valide, 40 signes au plus', () => {
  assert.equal(proposerAdresse('Woodland Village', "Carte d'automne"), 'woodland-village-carte-d-automne');
  assert.equal(proposerAdresse('Le Rucher d’Évolène'), 'le-rucher-d-evolene');
  const longue = proposerAdresse('Un très très long nom de maison', 'et une carte au nom interminable');
  assert.ok(longue.length <= 40 && adresseValide(longue));
  assert.ok(adresseValide(proposerAdresse('A', '')));
  assert.equal(urlCarte('ma-carte', 'https://jouanet.com/'), 'https://jouanet.com/carte/ma-carte');
});

test('zone tracée : ordonnée, bornée, null si le tracé est un simple toucher', () => {
  const z = zoneDepuisPoints({ x: 0.6, y: 0.5 }, { x: 0.2, y: 0.4 });
  assert.deepEqual(z, { x: 0.2, y: 0.4, largeur: 0.4, hauteur: 0.1 });
  assert.equal(zoneDepuisPoints({ x: 0.3, y: 0.3 }, { x: 0.302, y: 0.301 }), null);
  const debord = zoneDepuisPoints({ x: 0.9, y: 0.95 }, { x: 1.4, y: 1.2 });
  assert.ok(dansLaPage(debord));
  const fine = zoneDepuisPoints({ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 });
  assert.equal(fine.hauteur, ZONE_MIN);
});

test('déplacer, agrandir, dupliquer : la zone reste dans la page', () => {
  const z = { x: 0.7, y: 0.8, largeur: 0.25, hauteur: 0.1 };
  assert.ok(dansLaPage(deplacee(z, 0.5, 0.5)));
  assert.deepEqual(deplacee(z, -1, -1), { x: 0, y: 0, largeur: 0.25, hauteur: 0.1 });
  const g = agrandie(z, 0.5, 0.5);
  assert.ok(dansLaPage(g));
  assert.equal(g.x, 0.7);
  assert.equal(agrandie(z, -1, -1).largeur, ZONE_MIN);
  const d = dupliquee({ x: 0.1, y: 0.2, largeur: 0.3, hauteur: 0.05 });
  assert.ok(d.y > 0.25 && dansLaPage(d));
  const enBas = dupliquee({ x: 0.1, y: 0.92, largeur: 0.3, hauteur: 0.06 });
  assert.ok(enBas.y < 0.92 && dansLaPage(enBas));
  assert.ok(dansLaPage(gardee({ x: 2, y: -1, largeur: 3, hauteur: 0 })));
});

test('fiche proposée : même nom seulement', () => {
  const fiches = [{ id: 'f1', nom: 'Tarte au citron' }, { id: 'f2', nom: 'Risotto aux cèpes' }];
  assert.equal(ficheProposee({ nom: 'tarte au  CITRON' }, fiches).id, 'f1');
  assert.equal(ficheProposee({ nom: 'Risotto aux cepes' }, fiches).id, 'f2');
  assert.equal(ficheProposee({ nom: 'Tarte' }, fiches), null);
  assert.equal(ficheProposee({ nom: '' }, fiches), null);
});

test('bilan et plats proposés', () => {
  const plats = [{ id: 'a', nom: 'Velouté' }, { id: 'b', nom: 'Tartare' }, { id: 'c', nom: 'Ancien', actif: false }];
  const b = bilanZones([{ plat_id: 'a' }, { plat_id: null }], plats);
  assert.equal(b.zones, 2);
  assert.equal(b.sansPlat, 1);
  assert.deepEqual(b.platsSansZone.map((p) => p.id), ['b']);
  const maison = [...plats, { id: 'd', nom: 'Tarte' }];
  const contient = (q) => (nom) => nom.toLowerCase().includes(q);
  assert.deepEqual(platsProposes('', plats, maison, contient('')).map((p) => p.id), ['a', 'b']);
  assert.deepEqual(platsProposes('tar', plats, maison, contient('tar')).map((p) => p.id), ['b', 'd']);
});
