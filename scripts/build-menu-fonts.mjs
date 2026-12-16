// Polices de la page publique de la carte (lot 3, D-8) : public/fonts/menu/.
//
// Lance : node scripts/build-menu-fonts.mjs
//
// - Lora (public/fonts/Lora-*.ttf, licence OFL, déjà réduite au latin) :
//   U+202F (espace fine insécable, celle que met toLocaleString('fr-CH')) y
//   manque. Le script l'ajoute au cmap sur le glyphe de U+2009 (espace fine)
//   s'il existe, sinon sur celui de U+00A0, puis écrit un woff2 (compression
//   brotli de Node, tables sans transformation : version 3 pour glyf et loca).
// - IBM Plex Sans (public/fonts/ui/, déjà en woff2 latin avec U+202F) : copié.
// - Licences OFL copiées à côté.
// Aucun appel réseau, aucune dépendance. Le rendu se vérifie au navigateur
// (identite.test.mjs vérifie la présence des fichiers et de U+202F).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = (...p) => path.join(racine, 'public', 'fonts', ...p);
const dest = (...p) => path.join(racine, 'public', 'fonts', 'menu', ...p);

// ─── Lecture et écriture d'un sfnt (TrueType) ───────────────────────────────
function lireSfnt(buf) {
  const n = buf.readUInt16BE(4);
  const tables = new Map();
  for (let i = 0; i < n; i += 1) {
    const o = 12 + i * 16;
    const tag = buf.toString('latin1', o, o + 4);
    const off = buf.readUInt32BE(o + 8);
    const len = buf.readUInt32BE(o + 12);
    tables.set(tag, Buffer.from(buf.subarray(off, off + len)));
  }
  return { version: buf.readUInt32BE(0), tables };
}

const somme = (b) => {
  const p = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let s = 0;
  for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0;
  return s;
};

function ecrireSfnt({ version, tables }) {
  const tags = [...tables.keys()].sort();
  const n = tags.length;
  let puissance = 1;
  let log = 0;
  while (puissance * 2 <= n) { puissance *= 2; log += 1; }
  const tete = Buffer.alloc(12 + n * 16);
  tete.writeUInt32BE(version, 0);
  tete.writeUInt16BE(n, 4);
  tete.writeUInt16BE(puissance * 16, 6);
  tete.writeUInt16BE(log, 8);
  tete.writeUInt16BE(n * 16 - puissance * 16, 10);
  const head = tables.get('head');
  head.writeUInt32BE(0, 8);
  let off = tete.length;
  const corps = [];
  tags.forEach((tag, i) => {
    const t = tables.get(tag);
    const o = 12 + i * 16;
    tete.write(tag, o, 'latin1');
    tete.writeUInt32BE(somme(t), o + 4);
    tete.writeUInt32BE(off, o + 8);
    tete.writeUInt32BE(t.length, o + 12);
    const pad = (4 - (t.length % 4)) % 4;
    corps.push(t, Buffer.alloc(pad));
    off += t.length + pad;
  });
  const fichier = Buffer.concat([tete, ...corps]);
  const ajust = (0xb1b0afba - somme(fichier)) >>> 0;
  fichier.writeUInt32BE(ajust, tete.length + corps.slice(0, tags.indexOf('head') * 2).reduce((s, b) => s + b.length, 0) + 8);
  return fichier;
}

// ─── cmap format 4 ──────────────────────────────────────────────────────────
function lireCmap4(cmap) {
  const nsub = cmap.readUInt16BE(2);
  for (let i = 0; i < nsub; i += 1) {
    const pid = cmap.readUInt16BE(4 + i * 8);
    const eid = cmap.readUInt16BE(6 + i * 8);
    const off = cmap.readUInt32BE(8 + i * 8);
    if (pid === 3 && eid === 1 && cmap.readUInt16BE(off) === 4) {
      const segX2 = cmap.readUInt16BE(off + 6);
      const ends = off + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const ranges = deltas + segX2;
      const carte = new Map();
      for (let k = 0; k < segX2 / 2; k += 1) {
        const fin = cmap.readUInt16BE(ends + k * 2);
        const debut = cmap.readUInt16BE(starts + k * 2);
        const delta = cmap.readInt16BE(deltas + k * 2);
        const ro = cmap.readUInt16BE(ranges + k * 2);
        for (let c = debut; c <= fin && c !== 0xffff; c += 1) {
          let g;
          if (ro === 0) g = (c + delta) & 0xffff;
          else {
            const a = ranges + k * 2 + ro + (c - debut) * 2;
            g = cmap.readUInt16BE(a);
            if (g) g = (g + delta) & 0xffff;
          }
          if (g) carte.set(c, g);
        }
      }
      return carte;
    }
  }
  throw new Error('cmap 3/1 format 4 absent');
}

// Un cmap neuf : un seul sous-tableau format 4 (segments à delta), servi aux
// enregistrements 0/3 et 3/1.
function ecrireCmap4(carte) {
  const codes = [...carte.keys()].filter((c) => c < 0xffff).sort((a, b) => a - b);
  const segs = [];
  codes.forEach((c) => {
    const g = carte.get(c);
    const d = segs[segs.length - 1];
    if (d && c === d.fin + 1 && g === carte.get(d.fin) + 1) d.fin = c;
    else segs.push({ debut: c, fin: c, delta: (g - c) & 0xffff });
  });
  segs.push({ debut: 0xffff, fin: 0xffff, delta: 1 });
  const n = segs.length;
  let puissance = 1;
  let log = 0;
  while (puissance * 2 <= n) { puissance *= 2; log += 1; }
  const long = 16 + n * 8;
  const s = Buffer.alloc(long);
  s.writeUInt16BE(4, 0);
  s.writeUInt16BE(long, 2);
  s.writeUInt16BE(0, 4);
  s.writeUInt16BE(n * 2, 6);
  s.writeUInt16BE(puissance * 2, 8);
  s.writeUInt16BE(log, 10);
  s.writeUInt16BE(n * 2 - puissance * 2, 12);
  segs.forEach((g, k) => {
    s.writeUInt16BE(g.fin, 14 + k * 2);
    s.writeUInt16BE(g.debut, 16 + n * 2 + k * 2);
    s.writeUInt16BE(g.delta, 16 + n * 4 + k * 2);
    s.writeUInt16BE(0, 16 + n * 6 + k * 2);
  });
  const tete = Buffer.alloc(4 + 2 * 8);
  tete.writeUInt16BE(0, 0);
  tete.writeUInt16BE(2, 2);
  [[0, 3], [3, 1]].forEach(([pid, eid], i) => {
    tete.writeUInt16BE(pid, 4 + i * 8);
    tete.writeUInt16BE(eid, 6 + i * 8);
    tete.writeUInt32BE(tete.length, 8 + i * 8);
  });
  return Buffer.concat([tete, s]);
}

// ─── WOFF2, tables sans transformation ──────────────────────────────────────
const TAGS_CONNUS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

function base128(n) {
  const octets = [];
  do { octets.unshift(n & 0x7f); n = Math.floor(n / 128); } while (n > 0);
  return Buffer.from(octets.map((o, i) => (i < octets.length - 1 ? o | 0x80 : o)));
}

function versWoff2(sfnt) {
  const { version, tables } = lireSfnt(sfnt);
  const tags = [...tables.keys()].sort();
  const dir = [];
  const donnees = [];
  tags.forEach((tag) => {
    const t = tables.get(tag);
    const idx = TAGS_CONNUS.indexOf(tag);
    const transfo = tag === 'glyf' || tag === 'loca' ? 3 : 0;
    dir.push(Buffer.from([(transfo << 6) | (idx >= 0 ? idx : 63)]));
    if (idx < 0) dir.push(Buffer.from(tag, 'latin1'));
    dir.push(base128(t.length));
    donnees.push(t);
  });
  const repertoire = Buffer.concat(dir);
  const flux = zlib.brotliCompressSync(Buffer.concat(donnees), {
    params: { [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_FONT, [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  });
  const tailleSfnt = 12 + tags.length * 16 + tags.reduce((s, t) => s + tables.get(t).length + ((4 - (tables.get(t).length % 4)) % 4), 0);
  const tete = Buffer.alloc(48);
  const corps = Buffer.concat([repertoire, flux]);
  const total = 48 + corps.length + ((4 - (corps.length % 4)) % 4);
  tete.write('wOF2', 0, 'latin1');
  tete.writeUInt32BE(version, 4);
  tete.writeUInt32BE(total, 8);
  tete.writeUInt16BE(tags.length, 12);
  tete.writeUInt16BE(0, 14);
  tete.writeUInt32BE(tailleSfnt, 16);
  tete.writeUInt32BE(flux.length, 20);
  tete.writeUInt16BE(1, 24);
  tete.writeUInt16BE(0, 26);
  return Buffer.concat([tete, corps, Buffer.alloc(total - 48 - corps.length)]);
}

export function loraAvecEspaceFine(ttf) {
  const f = lireSfnt(ttf);
  const carte = lireCmap4(f.tables.get('cmap'));
  if (!carte.has(0x202f)) carte.set(0x202f, carte.get(0x2009) || carte.get(0x00a0));
  f.tables.set('cmap', ecrireCmap4(carte));
  return ecrireSfnt(f);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(dest(), { recursive: true });
  [['Lora-Regular.ttf', 'Lora-latin-400.woff2'], ['Lora-Italic.ttf', 'Lora-latin-400-italique.woff2']].forEach(([de, vers]) => {
    const woff2 = versWoff2(loraAvecEspaceFine(fs.readFileSync(src(de))));
    fs.writeFileSync(dest(vers), woff2);
    console.log(vers, woff2.length, 'octets');
  });
  fs.copyFileSync(src('ui', 'IBMPlexSans-latin-wght.woff2'), dest('IBMPlexSans-latin-wght.woff2'));
  fs.copyFileSync(src('OFL-Lora.txt'), dest('OFL-Lora.txt'));
  fs.copyFileSync(src('ui', 'OFL-IBMPlex.txt'), dest('OFL-IBMPlex.txt'));
  console.log('IBMPlexSans-latin-wght.woff2 copié, licences copiées');
}
