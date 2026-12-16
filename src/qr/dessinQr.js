import QRCode from 'qrcode';

// ─────────────────────────────────────────────────────────────────────────────
// QR permanents (lot 1b) : le dessin d'un QR, sans navigateur. Un QR imprimé
// ne change jamais : le texte codé est l'adresse permanente et le dessin est
// déterministe, chaque export se retélécharge identique à l'octet.
//
// Correction Q (25 %, des cartes qui se tachent), zone de silence de 4
// modules réglable jusqu'à 8, aucune image dans le code.
//
// Formats : SVG (le code en un seul tracé), PNG de 3 000 px de large (opaque
// ou transparent), PDF vectoriel (carrés tracés, dessinés par pdfQr à partir
// des mêmes rangées). Testé dans dessinQr.test.mjs, chaque export relu par un
// décodeur.
// ─────────────────────────────────────────────────────────────────────────────

export const CORRECTION = 'Q';
export const MARGE_MIN = 4;
export const MARGE_MAX = 8;
export const LARGEUR_PNG = 3000;
// Bande de l'intitulé sous le code, hors de la zone de silence, en part de la
// largeur du dessin ; la taille du texte en part de la largeur aussi.
export const BANDE_INTITULE = 0.16;
export const TEXTE_INTITULE = 0.075;
// Niveaux de mélange du texte de l'intitulé dans un PNG (lissage).
const NIVEAUX = 16;

export const INTITULES = {
  carte: 'Découvrez notre carte',
  reservation: 'Réservez votre table',
};
export const intituleParDefaut = (code) => INTITULES[code] || '';

export const TAILLES_CONSEILLEES = [
  { taille: '2 cm', usage: 'au plus petit, lu de près' },
  { taille: '3 cm', usage: 'sur une carte ou un chevalet, lu à 30 cm' },
  { taille: '10 cm', usage: 'sur une affiche A3, lue à 1 m' },
];

export const VARIANTES = [
  { id: 'noir', libelle: 'Noir sur blanc' },
  { id: 'inverse', libelle: 'Blanc sur fond sombre' },
  { id: 'couleur', libelle: 'Couleur choisie' },
];

export const borneMarge = (m) => Math.min(MARGE_MAX, Math.max(MARGE_MIN, Math.round(Number(m) || MARGE_MIN)));

// La matrice du code : { taille, noir(x, y) }. Version la plus petite qui
// tient l'adresse ; masque choisi par la bibliothèque, toujours le même pour
// le même texte.
export function matriceQr(texte) {
  const qr = QRCode.create(String(texte), { errorCorrectionLevel: CORRECTION });
  const taille = qr.modules.size;
  const donnees = qr.modules.data;
  return { taille, version: qr.version, noir: (x, y) => Boolean(donnees[y * taille + x]) };
}

// Les modules noirs en rangées horizontales : [x, y, longueur], en modules,
// zone de silence comprise. Partagées par le SVG et le PDF.
export function rangeesQr(matrice, marge = MARGE_MIN) {
  const m = borneMarge(marge);
  const rangees = [];
  for (let y = 0; y < matrice.taille; y += 1) {
    let x = 0;
    while (x < matrice.taille) {
      if (!matrice.noir(x, y)) { x += 1; continue; }
      let fin = x;
      while (fin < matrice.taille && matrice.noir(fin, y)) fin += 1;
      rangees.push([x + m, y + m, fin - x]);
      x = fin;
    }
  }
  return rangees;
}

// ─── Couleurs et contraste ──────────────────────────────────────────────────

export function lireCouleur(hex) {
  const t = String(hex || '').trim().replace(/^#/, '');
  const plein = /^[0-9a-f]{3}$/i.test(t) ? t.split('').map((c) => c + c).join('') : t;
  if (!/^[0-9a-f]{6}$/i.test(plein)) return null;
  return [0, 2, 4].map((i) => parseInt(plein.slice(i, i + 2), 16));
}
export const versHex = ([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const SOMBRE_PAR_DEFAUT = '#003042';

// Couleurs d'un export et avis sur leur lecture :
//   statut 'ok' | 'avertir' (lu par la plupart des lecteurs) | 'refuse'.
// noir : noir sur blanc ; inverse : blanc sur le fond sombre choisi ;
// couleur : encre choisie sur fond choisi, modules plus foncés que le fond.
export function couleursQr({ variante = 'noir', encre, fond } = {}) {
  let e = [0, 0, 0];
  let f = [255, 255, 255];
  if (variante === 'inverse') {
    e = [255, 255, 255];
    f = lireCouleur(fond) || lireCouleur(SOMBRE_PAR_DEFAUT);
  } else if (variante === 'couleur') {
    e = lireCouleur(encre);
    f = lireCouleur(fond) || [255, 255, 255];
    if (!e) return { statut: 'refuse', message: 'Choisissez une couleur pour les modules.', encre: null, fond: versHex(f) };
  }
  const ratio = contraste(e, f);
  const base = { encre: versHex(e), fond: versHex(f), ratio };
  if (variante === 'couleur' && luminance(e) >= luminance(f)) {
    return { ...base, statut: 'refuse', message: 'Les modules doivent être plus foncés que le fond. Pour un code clair sur fond sombre, prenez la variante « Blanc sur fond sombre ».' };
  }
  if (ratio < 4.5) {
    return { ...base, statut: 'refuse', message: 'Le contraste est trop faible : le code ne serait pas lu par tous les téléphones. Choisissez une couleur plus foncée.' };
  }
  if (variante === 'inverse') {
    return { ...base, statut: 'avertir', message: 'Certains lecteurs anciens lisent mal un code clair sur fond sombre. Faites un essai avec plusieurs téléphones avant d’imprimer.' };
  }
  if (ratio < 7) {
    return { ...base, statut: 'avertir', message: 'Le contraste est juste suffisant. Faites un essai avec plusieurs téléphones avant d’imprimer.' };
  }
  return { ...base, statut: 'ok', message: '' };
}

// ─── SVG ────────────────────────────────────────────────────────────────────

const echapperXml = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Le code en un seul tracé, unité = un module. fond null : transparent.
// L'intitulé, s'il y en a un, vient dessous, hors de la zone de silence.
export function svgQr(matrice, { marge = MARGE_MIN, encre = '#000000', fond = '#FFFFFF', intitule = '', police = "'IBM Plex Sans', Arial, sans-serif" } = {}) {
  const m = borneMarge(marge);
  const cote = matrice.taille + 2 * m;
  const texte = String(intitule || '').trim();
  const bande = texte ? Math.round(cote * BANDE_INTITULE * 100) / 100 : 0;
  const hauteur = cote + bande;
  const trace = rangeesQr(matrice, m).map(([x, y, l]) => `M${x} ${y}h${l}v1h-${l}z`).join('');
  const parties = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cote} ${hauteur}" width="${cote * 10}" height="${Math.round(hauteur * 10)}" shape-rendering="crispEdges">`,
    fond ? `<rect width="${cote}" height="${hauteur}" fill="${fond}"/>` : '',
    `<path fill="${encre}" d="${trace}"/>`,
    texte
      ? `<text x="${cote / 2}" y="${Math.round((cote + bande * 0.45) * 100) / 100}" text-anchor="middle" dominant-baseline="middle" font-family="${echapperXml(police)}" font-size="${Math.round(cote * TEXTE_INTITULE * 100) / 100}" font-weight="500" fill="${encre}">${echapperXml(texte)}</text>`
      : '',
    '</svg>',
  ];
  return parties.join('');
}

// ─── PNG ────────────────────────────────────────────────────────────────────

// Mesures du PNG : largeur fixe, module entier, le reste des pixels va à la
// zone de silence (le code reste centré).
export function mesuresPng(matrice, { marge = MARGE_MIN, intitule = '', largeur = LARGEUR_PNG } = {}) {
  const m = borneMarge(marge);
  const cote = matrice.taille + 2 * m;
  const module = Math.floor(largeur / cote);
  const depart = Math.floor((largeur - module * matrice.taille) / 2);
  const bande = String(intitule || '').trim() ? Math.round(largeur * BANDE_INTITULE) : 0;
  return { largeur, hauteur: largeur + bande, module, depart, bande, cote };
}

// Image en couleurs indexées : 0 le fond, 1 l'encre, puis les niveaux de
// lissage du texte. masqueIntitule (facultatif) : Uint8Array de
// largeur x bande, opacité 0 à 255 du texte, dessinée par le navigateur.
export function imageQr(matrice, { marge = MARGE_MIN, encre = '#000000', fond = '#FFFFFF', intitule = '', masqueIntitule = null, largeur = LARGEUR_PNG } = {}) {
  const me = mesuresPng(matrice, { marge, intitule, largeur });
  const pixels = new Uint8Array(me.largeur * me.hauteur);
  for (let y = 0; y < matrice.taille; y += 1) {
    for (let x = 0; x < matrice.taille; x += 1) {
      if (!matrice.noir(x, y)) continue;
      const px = me.depart + x * me.module;
      const py = me.depart + y * me.module;
      for (let j = 0; j < me.module; j += 1) pixels.fill(1, (py + j) * me.largeur + px, (py + j) * me.largeur + px + me.module);
    }
  }
  if (me.bande && masqueIntitule && masqueIntitule.length === me.largeur * me.bande) {
    const debut = me.largeur * me.largeur;
    for (let i = 0; i < masqueIntitule.length; i += 1) {
      const niveau = Math.round((masqueIntitule[i] / 255) * NIVEAUX);
      if (niveau) pixels[debut + i] = niveau >= NIVEAUX ? 1 : niveau + 1;
    }
  }
  const e = lireCouleur(encre) || [0, 0, 0];
  const f = fond ? lireCouleur(fond) || [255, 255, 255] : null;
  const palette = [f ? [...f, 255] : [0, 0, 0, 0], [...e, 255]];
  for (let n = 1; n < NIVEAUX; n += 1) {
    const a = n / NIVEAUX;
    palette.push(f ? [...e.map((v, i) => Math.round(f[i] + (v - f[i]) * a)), 255] : [...e, Math.round(255 * a)]);
  }
  return { largeur: me.largeur, hauteur: me.hauteur, pixels, palette };
}

const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(octets) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < octets.length; i += 1) c = TABLE_CRC[(c ^ octets[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function bloc(type, donnees) {
  const sortie = new Uint8Array(12 + donnees.length);
  const vue = new DataView(sortie.buffer);
  vue.setUint32(0, donnees.length);
  for (let i = 0; i < 4; i += 1) sortie[4 + i] = type.charCodeAt(i);
  sortie.set(donnees, 8);
  vue.setUint32(8 + donnees.length, crc32(sortie.subarray(4, 8 + donnees.length)));
  return sortie;
}

// Compression zlib par le flux standard du navigateur et de Node.
export async function deflate(octets) {
  const flux = new Blob([octets]).stream().pipeThrough(new globalThis.CompressionStream('deflate'));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

// PNG 8 bits indexé, sans filtre, d'une image de imageQr.
export async function pngQr(image) {
  const { largeur, hauteur, pixels, palette } = image;
  const brut = new Uint8Array((largeur + 1) * hauteur);
  for (let y = 0; y < hauteur; y += 1) brut.set(pixels.subarray(y * largeur, (y + 1) * largeur), y * (largeur + 1) + 1);
  const entete = new Uint8Array(13);
  const vue = new DataView(entete.buffer);
  vue.setUint32(0, largeur);
  vue.setUint32(4, hauteur);
  entete.set([8, 3, 0, 0, 0], 8);
  const plte = new Uint8Array(palette.length * 3);
  palette.forEach((c, i) => plte.set(c.slice(0, 3), i * 3));
  const morceaux = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    bloc('IHDR', entete),
    bloc('PLTE', plte),
  ];
  if (palette.some((c) => c[3] < 255)) morceaux.push(bloc('tRNS', new Uint8Array(palette.map((c) => c[3]))));
  morceaux.push(bloc('IDAT', await deflate(brut)), bloc('IEND', new Uint8Array(0)));
  const total = morceaux.reduce((n, m) => n + m.length, 0);
  const sortie = new Uint8Array(total);
  let pos = 0;
  morceaux.forEach((m) => { sortie.set(m, pos); pos += m.length; });
  return sortie;
}

// ─── PDF ────────────────────────────────────────────────────────────────────

// PDF vectoriel : un module = 1 mm, chaque rangée tracée en rectangle plein.
// jsPDF est passé par l'appelant (chargé à la demande). Date et identifiant
// fixés : deux exports du même code sont identiques à l'octet.
export function pdfQr(jsPDF, matrice, { marge = MARGE_MIN, encre = '#000000', fond = '#FFFFFF', intitule = '' } = {}) {
  const m = borneMarge(marge);
  const cote = matrice.taille + 2 * m;
  const texte = String(intitule || '').trim();
  const bande = texte ? cote * BANDE_INTITULE : 0;
  const doc = new jsPDF({ unit: 'mm', format: [cote, cote + bande], orientation: 'portrait', compress: true });
  doc.setCreationDate(new Date(Date.UTC(2026, 11, 16)));
  doc.setFileId('00000000000000000000000000000000');
  doc.setDocumentProperties({ title: 'QR code', creator: 'Jouanet' });
  if (fond) {
    doc.setFillColor(fond);
    doc.rect(0, 0, cote, cote + bande, 'F');
  }
  doc.setFillColor(encre);
  rangeesQr(matrice, m).forEach(([x, y, l]) => doc.rect(x, y, l, 1, 'F'));
  if (texte) {
    doc.setTextColor(encre);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize((cote * TEXTE_INTITULE) / 0.3528);
    doc.text(texte, cote / 2, cote + bande * 0.45, { align: 'center', baseline: 'middle' });
  }
  return doc;
}

// Nom du fichier : qr-<espace>-<code>-<variante>[-transparent].<ext>
export function nomFichierQr({ espace, code, variante, transparent = false, extension }) {
  return `qr-${espace}-${code}-${variante}${transparent ? '-transparent' : ''}.${extension}`;
}

export const adressePermanente = (espace, code) => `https://jouanet.com/q/${espace}/${code}`;
