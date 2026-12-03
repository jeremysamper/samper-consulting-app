// ─────────────────────────────────────────────────────────────────────────────
// L'étiquette d'un bon cadeau, pour l'imprimante d'étiquettes de la maison
// (Brother QL-820NWB) : le QR du bon, seul, centré sur une étiquette carrée
// prédécoupée DK-11221 de 23 x 23 mm. Une page = une étiquette. Le QR porte le
// lien du bon (lienDuBon) : l'appareil photo d'un téléphone, le lecteur de la
// caisse ou une douchette ouvrent le bon.
//
// Rien d'autre n'est imprimé (demande de Jérémy, 17.12.2026) : ni texte, ni
// cadre, ni marge ajoutée. Le QR va jusqu'au bord de ce que la tête sait
// imprimer ; le blanc qui reste autour est celui que l'imprimante laisse
// elle-même sur chaque étiquette prédécoupée, et il sert de zone calme au
// lecteur.
//
// Encre noire pleine : le rouleau est monochrome, une couleur sortirait en
// trame grise.
//
// La construction est synchrone une fois préchargée : iOS n'ouvre la feuille
// de partage que dans la tâche du geste (cf. haccp/impressionEtiquettes.jsx).
// La fiche du bon précharge donc jsPDF et la matrice du QR à son ouverture.
// ─────────────────────────────────────────────────────────────────────────────

import { PDF } from '../../../design/brandTokens.js';
import { matriceQr } from '../../../services/qrFacture.js';
import { lienDuBon } from './codeBon.js';

// Rouleau DK-11221, d'après le Raster Command Reference de Brother
// (QL-800/810W/820NWB, § 2.3.2, étiquettes prédécoupées, ligne « 23 mm x 23 mm ») :
//   largeur  23,0 mm (272 dots) → zone imprimable 20,0 mm (236 dots),
//                                 décalage 1,5 mm (18 dots) de chaque côté
//   longueur 23,0 mm (272 dots) → zone imprimable 17,1 mm (202 dots),
//                                 décalage 3,0 mm (35 dots) en tête et en pied
// Le QR, carré, est donc borné par la longueur. Les marges sont la zone morte
// elle-même, sans tolérance ajoutée : un QR plus grand serait rogné en tête et
// en pied.
const POINT_TETE = 25.4 / 300;  // un point de la tête d'impression (300 dpi)

export const ETIQUETTE_BON_MEDIA = {
  ref: 'DK-11221',
  formatAirPrint: '23 × 23 mm',  // libellé à choisir dans la feuille d'impression iOS
  widthMm: 23,
  heightMm: 23,
  marginXMm: 18 * POINT_TETE,
  marginYMm: 35 * POINT_TETE,
};

let jsPdf = null;
const matrices = new Map();

// À appeler à l'ouverture d'un écran qui peut imprimer l'étiquette. Ne lève
// jamais : sans préchargement, l'impression passe par l'onglet.
export function prechargerEtiquetteBon(code) {
  if (!code) return Promise.resolve(false);
  return Promise.all([
    jsPdf ? null : import('jspdf').then((m) => { jsPdf = m.jsPDF; }),
    matrices.has(code) ? null : matriceQr(lienDuBon(code)).then((m) => { matrices.set(code, m); }),
  ]).then(() => true).catch(() => false);
}

export const etiquetteBonPrete = (code) => !!jsPdf && matrices.has(code);

export const nomFichierEtiquette = (bon) => `etiquette-bon-${bon.code}.pdf`;

// Rend le document, ou null si le préchargement n'a pas eu lieu.
export function construireEtiquetteBonSync({ bon }) {
  const m = bon && matrices.get(bon.code);
  if (!jsPdf || !m) return null;
  const { widthMm: W, heightMm: H, marginXMm: mx, marginYMm: my } = ETIQUETTE_BON_MEDIA;
  const doc = new jsPdf({ unit: 'mm', format: [W, H], orientation: 'portrait', compress: true });
  doc.setProperties({ title: `Bon cadeau ${bon.code}` });
  doc.setFillColor(...PDF.thermalInk);

  // Le QR prend toute la zone imprimable dans le sens le plus court : aucun
  // blanc n'est ajouté à celui que l'imprimante laisse.
  const qrCote = Math.min(W - 2 * mx, H - 2 * my);
  const pas = qrCote / m.taille;
  const qx = (W - qrCote) / 2;
  const qy = (H - qrCote) / 2;
  // Une barre par suite de modules noirs d'une rangée, qui déborde d'un
  // demi-point sur la rangée suivante : aucun filet blanc entre deux modules
  // voisins, qu'un lecteur pourrait prendre pour une frontière. Pas sur la
  // dernière rangée, qui resterait sinon plus épaisse que les autres.
  for (let l = 0; l < m.taille; l += 1) {
    const recouvre = l < m.taille - 1 ? POINT_TETE / 2 : 0;
    let c = 0;
    while (c < m.taille) {
      if (!m.estNoir(l, c)) { c += 1; continue; }
      const debut = c;
      while (c < m.taille && m.estNoir(l, c)) c += 1;
      doc.rect(qx + debut * pas, qy + l * pas, (c - debut) * pas, pas + recouvre, 'F');
    }
  }
  return doc;
}
