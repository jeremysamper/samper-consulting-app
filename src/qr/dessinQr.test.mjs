// Lancer : node --test src/qr/dessinQr.test.mjs
// Chaque export est relu par un décodeur (jsQR) et doit rendre l'adresse
// exacte ; deux exports successifs sont identiques à l'octet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import jsQR from 'jsqr';
import { jsPDF } from 'jspdf';
import {
  adressePermanente, contraste, couleursQr, imageQr, intituleParDefaut, lireCouleur, matriceQr,
  mesuresPng, nomFichierQr, pdfQr, pngQr, rangeesQr, svgQr,
} from './dessinQr.js';

const CARTE = adressePermanente('woodland', 'carte');
const RESA = adressePermanente('woodland', 'reservation');

// Image RGBA d'une liste de rectangles noirs sur fond blanc.
function raster(largeur, hauteur, rectangles) {
  const rgba = new Uint8ClampedArray(largeur * hauteur * 4).fill(255);
  rectangles.forEach(([x, y, l, h]) => {
    for (let j = Math.round(y); j < Math.round(y + h); j += 1) {
      for (let i = Math.round(x); i < Math.round(x + l); i += 1) {
        const p = (j * largeur + i) * 4;
        rgba[p] = 0; rgba[p + 1] = 0; rgba[p + 2] = 0;
      }
    }
  });
  return rgba;
}

// Lecture du tracé du SVG : M x y h l v1 h-l z, un module = une unité.
function lireSvg(svg, echelle = 6) {
  const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const d = svg.match(/<path fill="[^"]+" d="([^"]+)"/)[1];
  const rects = [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map((m) => [m[1] * echelle, m[2] * echelle, m[3] * echelle, echelle]);
  const l = Math.ceil(Number(vb[1]) * echelle);
  const h = Math.ceil(Number(vb[2]) * echelle);
  return jsQR(raster(l, h, rects), l, h);
}

// Lecture d'un PNG indexé : IHDR, PLTE, tRNS, IDAT inflaté, filtre 0.
function lirePng(octets, fondSiTransparent = [255, 255, 255]) {
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  let pos = 8;
  let largeur = 0; let hauteur = 0; let palette = []; let alpha = []; const idat = [];
  while (pos < octets.length) {
    const n = vue.getUint32(pos);
    const type = String.fromCharCode(...octets.subarray(pos + 4, pos + 8));
    const d = octets.subarray(pos + 8, pos + 8 + n);
    if (type === 'IHDR') { largeur = vue.getUint32(pos + 8); hauteur = vue.getUint32(pos + 12); }
    if (type === 'PLTE') for (let i = 0; i < n; i += 3) palette.push([d[i], d[i + 1], d[i + 2]]);
    if (type === 'tRNS') alpha = [...d];
    if (type === 'IDAT') idat.push(Buffer.from(d));
    pos += 12 + n;
  }
  const brut = inflateSync(Buffer.concat(idat));
  const rgba = new Uint8ClampedArray(largeur * hauteur * 4);
  for (let y = 0; y < hauteur; y += 1) {
    assert.equal(brut[y * (largeur + 1)], 0);
    for (let x = 0; x < largeur; x += 1) {
      const idx = brut[y * (largeur + 1) + 1 + x];
      const a = (alpha[idx] ?? 255) / 255;
      const c = palette[idx].map((v, k) => Math.round(v * a + fondSiTransparent[k] * (1 - a)));
      rgba.set([...c, 255], (y * largeur + x) * 4);
    }
  }
  return { largeur, hauteur, rgba, palette, alpha };
}

// Lecture du PDF : flux de contenu inflaté, rectangles « re f » en points.
function lirePdf(octets, echelle = 2) {
  const texte = Buffer.from(octets).toString('latin1');
  const page = texte.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  const l = Math.ceil(Number(page[1]) * echelle);
  const h = Math.ceil(Number(page[2]) * echelle);
  const rects = [];
  for (const m of texte.matchAll(/stream\r?\n/g)) {
    const debut = m.index + m[0].length;
    const fin = texte.indexOf('endstream', debut);
    let contenu;
    try { contenu = inflateSync(Buffer.from(octets.slice(debut, fin))).toString('latin1'); } catch { continue; }
    let couleurNoire = false;
    for (const ligne of contenu.split('\n')) {
      const c = ligne.match(/^([\d.]+)(?: [\d.]+ [\d.]+ rg| g)$/);
      if (c) couleurNoire = Number(c[1]) < 0.5;
      const r = ligne.match(/^([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re$/);
      if (r && couleurNoire) {
        const [x, y, w, hh] = r.slice(1).map(Number);
        const y0 = Math.min(y, y + hh);
        rects.push([x * echelle, (Number(page[2]) - y0 - Math.abs(hh)) * echelle, w * echelle, Math.abs(hh) * echelle]);
      }
    }
  }
  return jsQR(raster(l, h, rects), l, h);
}

test('les deux adresses tiennent en version 4 à la correction Q', () => {
  for (const a of [CARTE, RESA]) {
    const m = matriceQr(a);
    assert.equal(m.version, 4, a);
    assert.equal(m.taille, 33);
  }
  assert.equal(rangeesQr(matriceQr(CARTE), 4)[0][0] >= 4, true);
});

test('SVG : un seul tracé, relu à l\'adresse exacte, identique à l\'octet', () => {
  for (const a of [CARTE, RESA]) {
    const m = matriceQr(a);
    const svg = svgQr(m, { intitule: intituleParDefaut('carte') });
    assert.equal((svg.match(/<path/g) || []).length, 1);
    assert.equal(lireSvg(svg).data, a);
    assert.equal(svgQr(matriceQr(a), { intitule: intituleParDefaut('carte') }), svg);
    assert.match(svg, /viewBox="0 0 41 /);
    assert.equal(lireSvg(svgQr(m, { marge: 8 })).data, a);
    assert.match(svgQr(m, { marge: 8 }), /viewBox="0 0 49 49"/);
  }
  assert.doesNotMatch(svgQr(matriceQr(CARTE), { fond: null }), /<rect/);
});

test('SVG : intitulé échappé, posé sous la zone de silence', () => {
  const svg = svgQr(matriceQr(CARTE), { intitule: 'Carte <du> "jour" & vins' });
  assert.match(svg, /Carte &lt;du&gt; &quot;jour&quot; &amp; vins/);
  const y = Number(svg.match(/<text x="[\d.]+" y="([\d.]+)"/)[1]);
  assert.ok(y > 41);
});

test('PNG : 3 000 px de large, relu à l\'adresse exacte, identique à l\'octet', async () => {
  const m = matriceQr(RESA);
  const png = await pngQr(imageQr(m));
  const deuxieme = await pngQr(imageQr(matriceQr(RESA)));
  assert.deepEqual(Buffer.from(deuxieme), Buffer.from(png));
  const lu = lirePng(png);
  assert.equal(lu.largeur, 3000);
  assert.equal(lu.hauteur, 3000);
  assert.equal(jsQR(lu.rgba, lu.largeur, lu.hauteur).data, RESA);
});

test('PNG transparent et PNG en couleur relus', async () => {
  const m = matriceQr(CARTE);
  const transparent = lirePng(await pngQr(imageQr(m, { fond: null, largeur: 600 })));
  assert.equal(transparent.alpha[0], 0);
  assert.equal(jsQR(transparent.rgba, transparent.largeur, transparent.hauteur).data, CARTE);
  const couleur = lirePng(await pngQr(imageQr(m, { encre: '#003042', fond: '#F4EFE6', largeur: 600 })));
  assert.deepEqual(couleur.palette[1], [0, 48, 66]);
  assert.equal(jsQR(couleur.rgba, couleur.largeur, couleur.hauteur).data, CARTE);
  const inverse = lirePng(await pngQr(imageQr(m, { encre: '#FFFFFF', fond: '#003042', largeur: 600 })));
  // jsQR lit aussi un code inversé quand on le lui demande.
  assert.equal(jsQR(inverse.rgba, inverse.largeur, inverse.hauteur, { inversionAttempts: 'attemptBoth' }).data, CARTE);
});

test('PNG : intitulé dans une bande sous le code, lissé par niveaux', async () => {
  const m = matriceQr(CARTE);
  const me = mesuresPng(m, { intitule: 'Découvrez notre carte', largeur: 600 });
  assert.equal(me.bande, 96);
  const masque = new Uint8Array(600 * me.bande);
  masque.fill(255, 600 * 40 + 100, 600 * 40 + 500);
  masque.fill(128, 600 * 41 + 100, 600 * 41 + 500);
  const image = imageQr(m, { intitule: 'Découvrez notre carte', masqueIntitule: masque, largeur: 600 });
  assert.equal(image.hauteur, 696);
  assert.equal(image.pixels[600 * (600 + 40) + 100], 1);
  assert.equal(image.pixels[600 * (600 + 41) + 100], 9);
  const lu = lirePng(await pngQr(image));
  assert.equal(jsQR(lu.rgba, lu.largeur, lu.hauteur).data, CARTE);
});

test('PDF vectoriel : carrés tracés, relu à l\'adresse exacte, identique à l\'octet', () => {
  for (const a of [CARTE, RESA]) {
    const un = pdfQr(jsPDF, matriceQr(a), { intitule: intituleParDefaut('reservation') }).output('arraybuffer');
    const deux = pdfQr(jsPDF, matriceQr(a), { intitule: intituleParDefaut('reservation') }).output('arraybuffer');
    assert.deepEqual(Buffer.from(deux), Buffer.from(un));
    const lu = lirePdf(new Uint8Array(un));
    assert.equal(lu?.data, a);
    assert.doesNotMatch(Buffer.from(un).toString('latin1'), /\/Subtype \/Image/);
  }
});

test('contraste : refus sous 4,5:1, avertissement sous 7:1', () => {
  assert.ok(Math.abs(contraste([0, 0, 0], [255, 255, 255]) - 21) < 0.01);
  assert.equal(couleursQr({ variante: 'noir' }).statut, 'ok');
  assert.equal(couleursQr({ variante: 'couleur', encre: '#003042', fond: '#FFFFFF' }).statut, 'ok');
  assert.equal(couleursQr({ variante: 'couleur', encre: '#777777', fond: '#FFFFFF' }).statut, 'refuse');
  const juste = couleursQr({ variante: 'couleur', encre: '#5F5F5F', fond: '#FFFFFF' });
  assert.ok(juste.ratio >= 4.5 && juste.ratio < 7, String(juste.ratio));
  assert.equal(juste.statut, 'avertir');
  assert.equal(couleursQr({ variante: 'couleur', encre: '#FFFFFF', fond: '#000000' }).statut, 'refuse');
  assert.equal(couleursQr({ variante: 'couleur', encre: 'pas une couleur' }).statut, 'refuse');
  const inverse = couleursQr({ variante: 'inverse' });
  assert.equal(inverse.statut, 'avertir');
  assert.equal(inverse.encre, '#FFFFFF');
  assert.equal(couleursQr({ variante: 'inverse', fond: '#BBBBBB' }).statut, 'refuse');
  assert.deepEqual(lireCouleur('#abc'), [170, 187, 204]);
});

test('nom de fichier', () => {
  assert.equal(nomFichierQr({ espace: 'woodland', code: 'carte', variante: 'noir', extension: 'svg' }), 'qr-woodland-carte-noir.svg');
  assert.equal(nomFichierQr({ espace: 'woodland', code: 'reservation', variante: 'couleur', transparent: true, extension: 'png' }), 'qr-woodland-reservation-couleur-transparent.png');
});
