// ─────────────────────────────────────────────────────────────────────────────
// L'étiquette d'un bon cadeau, pour l'imprimante d'étiquettes de la maison
// (Brother QL-820NWB). Même rouleau et mêmes marges que les étiquettes DLC
// (ETIQUETTE_MEDIA, prédécoupé DK-11209 de 62 x 29 mm) : une page = une
// étiquette. Le QR à gauche, le montant, le code et la validité à droite.
//
// Encre noire pleine : le rouleau est monochrome, une couleur sortirait en
// trame grise. Le téléphone de la personne n'est jamais imprimé, comme sur la
// carte A6 (documentBon.js). Le QR porte le lien du bon (lienDuBon).
//
// La construction est synchrone une fois préchargée : iOS n'ouvre la feuille
// de partage que dans la tâche du geste (cf. haccp/impressionEtiquettes.jsx).
// La fiche du bon précharge donc jsPDF, les polices et la matrice du QR à son
// ouverture.
// ─────────────────────────────────────────────────────────────────────────────

import { PDF } from '../../../design/brandTokens.js';
import { loadBrandFonts, registerBrandFonts, setBrandFont } from '../../../design/registerPdfFonts.js';
import { matriceQr } from '../../../services/qrFacture.js';
import { ETIQUETTE_MEDIA } from '../../../utils/etiquettesDlc.js';
import { dateCH, lienDuBon } from './codeBon.js';

const MM_PAR_PT = 25.4 / 72;
// Un point de la tête d'impression (300 dpi) : le pas du QR est arrondi à un
// nombre entier de points, chaque module sort alors net et de la même taille.
const POINT_TETE = 25.4 / 300;
// Marque de troncature en points ASCII : jsPDF efface l'ellipse Unicode au
// rendu (même choix que les étiquettes DLC).
const COUPE = '...';

let jsPdf = null;
const matrices = new Map();

const chf = (n) => {
  const v = Number(n || 0);
  const [e, d] = Math.abs(v).toFixed(2).split('.');
  return `${e.replace(/\B(?=(\d{3})+(?!\d))/g, "'")}.${d}`;
};

// À appeler à l'ouverture d'un écran qui peut imprimer l'étiquette. Ne lève
// jamais : sans préchargement, l'impression passe par l'onglet.
export function prechargerEtiquetteBon(code) {
  if (!code) return Promise.resolve(false);
  return Promise.all([
    jsPdf ? null : Promise.all([import('jspdf'), loadBrandFonts().catch(() => null)])
      .then(([m]) => { jsPdf = m.jsPDF; }),
    matrices.has(code) ? null : matriceQr(lienDuBon(code)).then((m) => { matrices.set(code, m); }),
  ]).then(() => true).catch(() => false);
}

export const etiquetteBonPrete = (code) => !!jsPdf && matrices.has(code);

export const nomFichierEtiquette = (bon) => `etiquette-bon-${bon.code}.pdf`;

// Rend le document, ou null si le préchargement n'a pas eu lieu.
export function construireEtiquetteBonSync({ bon, maison }) {
  const m = bon && matrices.get(bon.code);
  if (!jsPdf || !m) return null;
  const { widthMm: W, heightMm: H, marginXMm: mx, marginYMm: my } = ETIQUETTE_MEDIA;
  const doc = new jsPdf({ unit: 'mm', format: [W, H], orientation: W > H ? 'landscape' : 'portrait', compress: true });
  registerBrandFonts(doc);
  doc.setProperties({ title: `Bon cadeau ${bon.code}` });
  doc.setTextColor(...PDF.thermalInk);
  doc.setFillColor(...PDF.thermalInk);

  // QR : un carré de la hauteur imprimable. Un module blanc à l'intérieur du
  // carré, plus les marges de l'étiquette, font la zone calme autour.
  const cote = H - 2 * my;
  const pas = Math.max(POINT_TETE, Math.floor(cote / (m.taille + 2) / POINT_TETE) * POINT_TETE);
  const qrCote = pas * (m.taille + 2);
  const qx = mx;
  const qy = my + (cote - qrCote) / 2;
  // Une barre par suite de modules noirs d'une rangée, qui déborde d'un
  // demi-point sur la rangée suivante : aucun filet blanc entre deux modules
  // voisins, qu'un lecteur de QR pourrait prendre pour une frontière.
  for (let l = 0; l < m.taille; l += 1) {
    let c = 0;
    while (c < m.taille) {
      if (!m.estNoir(l, c)) { c += 1; continue; }
      const debut = c;
      while (c < m.taille && m.estNoir(l, c)) c += 1;
      doc.rect(qx + (debut + 1) * pas, qy + (l + 1) * pas, (c - debut) * pas, pas + POINT_TETE / 2, 'F');
    }
  }

  // Colonne de texte.
  const x = qx + qrCote + 2.5;
  const largeur = W - mx - x;
  const haut = my;
  const bas = H - my;
  const police = (role) => (role === 'code' ? doc.setFont('courier', 'normal') : setBrandFont(doc, role));
  const mesure = (t, role, taille) => { police(role); doc.setFontSize(taille); return doc.getTextWidth(t); };
  // Plus grande taille de la liste qui tient en largeur, sinon tronqué à la plus petite.
  const ajuster = (t, role, tailles) => {
    const taille = tailles.find((s) => mesure(t, role, s) <= largeur) ?? tailles[tailles.length - 1];
    let texte = t;
    if (mesure(texte, role, taille) > largeur) {
      while (texte.length > 1 && mesure(texte.trimEnd() + COUPE, role, taille) > largeur) texte = texte.slice(0, -1);
      texte = texte.trimEnd() + COUPE;
    }
    return { texte, role, taille };
  };
  const ecrire = ({ texte, role, taille }, yBase) => {
    police(role);
    doc.setFontSize(taille);
    doc.text(texte, x, yBase);
  };
  const hauteur = (taille, interligne) => taille * MM_PAR_PT * interligne;

  // En haut : ce que c'est, combien, le code.
  const titre = ajuster('Bon cadeau', 'label', [7]);
  const montant = ajuster(`CHF ${chf(bon.montant_initial)}`, 'voice', [14, 13, 12, 11, 10, 9]);
  const code = ajuster(bon.code, 'code', [10, 9, 8]);
  let y = haut + hauteur(titre.taille, 0.8);
  ecrire(titre, y);
  y += hauteur(montant.taille, 1.05);
  ecrire(montant, y);
  y += hauteur(code.taille, 1.1);
  ecrire(code, y);
  const finHaut = y + hauteur(code.taille, 0.25);

  // En bas : pour qui, jusqu'à quand, où. La maison puis le nom cèdent la
  // place si le bloc du haut a pris trop de hauteur.
  const validite = bon.valable_jusqu_au ? `Valable jusqu'au ${dateCH(bon.valable_jusqu_au)}` : 'Sans limite de validité';
  let lignesBas = [
    bon.nom ? ajuster(`pour ${bon.nom}`, 'data', [6.5, 6]) : null,
    ajuster(validite, 'data', [6.5, 6]),
    maison?.nom ? ajuster(maison.nom, 'data', [6.5, 6]) : null,
  ].filter(Boolean);
  const hauteurBas = (lignes) => lignes.reduce((s, l) => s + hauteur(l.taille, 1.2), 0);
  while (lignesBas.length > 1 && bas - hauteurBas(lignesBas) < finHaut) {
    lignesBas = lignesBas.length === 3 ? lignesBas.slice(0, 2) : lignesBas.slice(1);
  }
  let yb = bas - hauteurBas(lignesBas);
  lignesBas.forEach((l) => {
    yb += hauteur(l.taille, 1.2);
    ecrire(l, yb - hauteur(l.taille, 0.25));
  });
  return doc;
}
