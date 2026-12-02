// node --test : planche des chevalets de table (lot 2 de la carte par QR).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAGE, MARGE, PAR_PAGE, PHRASE_CHEVALET, cadresPage, reperesDeCoupe, tablesDesChevalets, pagesChevalets,
  nomFichierChevalets,
} from './chevalets.js';

const J = (n) => `jeton-de-test-${n}`.padEnd(24, 'x');

const salles = [
  { id: 's-ter', nom: 'Terrasse', ordre: 1, actif: true },
  { id: 's-sal', nom: 'Salle', ordre: 0, actif: true },
  { id: 's-off', nom: 'Fermée', ordre: 2, actif: false },
];

test('quatre emplacements par page, dans la page et sans chevauchement', () => {
  const c = cadresPage();
  assert.equal(c.length, PAR_PAGE);
  c.forEach((a) => {
    assert.ok(a.x >= MARGE && a.y >= MARGE);
    assert.ok(a.x + a.largeur <= PAGE.largeur - MARGE + 1e-9);
    assert.ok(a.y + a.hauteur <= PAGE.hauteur - MARGE + 1e-9);
  });
  for (let i = 0; i < c.length; i += 1) {
    for (let j = i + 1; j < c.length; j += 1) {
      const a = c[i];
      const b = c[j];
      const separes = a.x + a.largeur <= b.x || b.x + b.largeur <= a.x || a.y + a.hauteur <= b.y || b.y + b.hauteur <= a.y;
      assert.ok(separes, `emplacements ${i} et ${j}`);
    }
  }
});

test('repères de coupe : hors de tout chevalet, dans la feuille, aux coins', () => {
  const c = cadresPage();
  const dedans = (x, y, a) => x > a.x + 1e-9 && x < a.x + a.largeur - 1e-9 && y > a.y + 1e-9 && y < a.y + a.hauteur - 1e-9;
  c.forEach((a) => {
    const r = reperesDeCoupe(a);
    assert.equal(r.length, 8);
    r.forEach((t) => {
      // Un trait est horizontal ou vertical, posé dans le prolongement d'un bord.
      assert.ok(t.x1 === t.x2 || t.y1 === t.y2);
      [[t.x1, t.y1], [t.x2, t.y2], [(t.x1 + t.x2) / 2, (t.y1 + t.y2) / 2]].forEach(([x, y]) => {
        assert.ok(x >= 0 && x <= PAGE.largeur && y >= 0 && y <= PAGE.hauteur);
        c.forEach((b) => assert.ok(!dedans(x, y, b), 'repère dans un chevalet'));
      });
    });
  });
});

test('tables : actives, salle active, sans tabouret ni jeton illisible, rangées par salle puis par nom', () => {
  const tables = [
    { id: 't12', nom: '12', salle_id: 's-sal', jeton_qr: J(12) },
    { id: 't2', nom: '2', salle_id: 's-sal', jeton_qr: J(2) },
    { id: 'ter1', nom: 'T1', salle_id: 's-ter', jeton_qr: J('t1') },
    { id: 'tab', nom: 'B1', forme: 'tabouret', salle_id: 's-sal', jeton_qr: J('b1') },
    { id: 'off', nom: '9', salle_id: 's-off', jeton_qr: J(9) },
    { id: 'ina', nom: '8', actif: false, salle_id: 's-sal', jeton_qr: J(8) },
    { id: 'sansjeton', nom: '7', salle_id: 's-sal', jeton_qr: null },
    { id: 'court', nom: '6', salle_id: 's-sal', jeton_qr: 'trop-court' },
    { id: 'vide', nom: '  ', salle_id: 's-sal', jeton_qr: J('v') },
    { id: 'libre', nom: 'Comptoir', salle_id: null, jeton_qr: J('c') },
  ];
  const r = tablesDesChevalets(tables, salles);
  assert.deepEqual(r.map((t) => t.id), ['t2', 't12', 'ter1', 'libre']);
  assert.deepEqual(r[0], { id: 't2', nom: '2', salle: 'Salle', jeton: J(2) });
  assert.equal(r[3].salle, null);
});

test('pages : quatre chevalets par page, adresse avec le jeton, textes neutres', () => {
  const entrees = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, nom: String(i + 1), jeton: J(i) }));
  const pages = pagesChevalets(entrees, { maison: ' Brasserie Démo ', adresse: 'demo', origine: 'https://jouanet.com/' });
  assert.equal(pages.length, 2);
  assert.equal(pages[0].chevalets.length, 4);
  assert.equal(pages[1].chevalets.length, 2);
  assert.equal(pages[1].reperes.length, 16);
  const c = pages[0].chevalets[0];
  assert.equal(c.maison, 'Brasserie Démo');
  assert.equal(c.table, 'Table 1');
  assert.equal(c.url, `https://jouanet.com/carte/demo?t=${J(0)}`);
  assert.equal(c.phrase, PHRASE_CHEVALET);
  // Aucun titre en capitales, aucune marque de l'outil.
  const textes = pages.flatMap((p) => p.chevalets.flatMap((x) => [x.maison, x.table, x.phrase])).join(' ');
  assert.ok(!/jouanet|samper/i.test(textes));
  assert.notEqual(c.table, c.table.toUpperCase());
});

test('une seule table : une page, son chevalet en haut à gauche', () => {
  const pages = pagesChevalets([{ id: 'a', nom: 'Table du chef', jeton: J('a') }], { maison: 'M', adresse: 'm-carte', origine: 'https://jouanet.com' });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].chevalets[0].table, 'Table du chef');
  assert.equal(pages[0].chevalets[0].x, MARGE);
  assert.equal(pages[0].chevalets[0].y, MARGE);
  assert.equal(nomFichierChevalets('m-carte'), 'chevalets-m-carte.pdf');
  assert.equal(pagesChevalets([], { maison: 'M', adresse: 'x', origine: '' }).length, 0);
});
