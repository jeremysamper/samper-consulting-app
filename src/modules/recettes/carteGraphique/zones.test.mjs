// node --test : règles pures de l'éditeur de la carte interactive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ZONE_MIN, adresseValide, proposerAdresse, urlCarte, zoneDepuisPoints, gardee,
  deplacee, agrandie, dupliquee, ficheProposee, bilanZones, platsProposes,
  jetonValide, jetonDepuisRecherche, urlCarteTable, codeWidgetCarte, libelleTable, ORIGINE_PUBLIQUE,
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
  // Jamais un brouillon ; entre fiches du même nom, celle de la carte.
  const doubles = [
    { id: 'b', nom: 'Burger', statut: 'brouillon', carteIds: ['c1'] },
    { id: 'a1', nom: 'Burger', statut: 'active', carteIds: [] },
    { id: 'a2', nom: 'Burger', statut: 'active', carteIds: ['c1'] },
    { id: 'seul', nom: 'Fromages', statut: 'brouillon' },
  ];
  assert.equal(ficheProposee({ nom: 'Burger' }, doubles, 'c1').id, 'a2');
  assert.equal(ficheProposee({ nom: 'Burger' }, doubles).id, 'a1');
  assert.equal(ficheProposee({ nom: 'Fromages' }, doubles), null);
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

// ── Lot 2 : QR des tables, widget du site ──

const JETON = 'Ab3_-xY9Ab3_-xY9Ab3_-xY9';

test('jeton : même forme que la contrainte de la base', () => {
  assert.ok(jetonValide(JETON));
  assert.ok(jetonValide('a'.repeat(22)) && jetonValide('a'.repeat(64)));
  assert.ok(!jetonValide('a'.repeat(21)) && !jetonValide('a'.repeat(65)));
  assert.ok(!jetonValide('abc+def/ghi=jklmnopqrstu'));
  assert.ok(!jetonValide('') && !jetonValide(null) && !jetonValide(undefined));
});

test('jeton lu dans l\'adresse : seulement s\'il a la forme d\'un jeton', () => {
  assert.equal(jetonDepuisRecherche(`?t=${JETON}`), JETON);
  assert.equal(jetonDepuisRecherche(`?mode=modal&t=${JETON}`), JETON);
  assert.equal(jetonDepuisRecherche('?t=court'), '');
  assert.equal(jetonDepuisRecherche('?t=%27%3Bselect%201%3B--aaaaaaaaaaaa'), '');
  assert.equal(jetonDepuisRecherche(''), '');
  assert.equal(jetonDepuisRecherche(null), '');
});

test('adresse du QR d\'une table : la carte et le jeton, rien d\'autre', () => {
  assert.equal(urlCarteTable('woodland', 'https://jouanet.com/', JETON), `https://jouanet.com/carte/woodland?t=${JETON}`);
  assert.equal(urlCarteTable('woodland', 'https://jouanet.com', 'court'), 'https://jouanet.com/carte/woodland');
  assert.equal(ORIGINE_PUBLIQUE, 'https://jouanet.com');
});

test('code du site : le widget de la carte, servi par jouanet.com', () => {
  assert.equal(codeWidgetCarte('woodland'), '<script src="https://jouanet.com/widget-carte.js" data-carte="woodland" async></script>');
});

test('libellé d\'une table : « Table 12 », un nom qui dit déjà « table » reste tel quel', () => {
  assert.equal(libelleTable('12'), 'Table 12');
  assert.equal(libelleTable(' 12 '), 'Table 12');
  assert.equal(libelleTable('Table du chef'), 'Table du chef');
  assert.equal(libelleTable('table 4'), 'table 4');
  assert.equal(libelleTable('Tablette'), 'Table Tablette');
  assert.equal(libelleTable(''), '');
});
