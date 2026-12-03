// ─────────────────────────────────────────────────────────────────────────────
// Démo de l'app : le PDF de la carte d'automne, pour « Relire le PDF » (lot 4).
//
// Le PDF d'une carte n'est pas gardé à l'import : en vrai, la maison le
// choisit à nouveau. Le visiteur de la démo n'a pas de PDF ; celui-ci est écrit
// à la demande par jsPDF, avec la mise en page de l'image de la carte de démo
// (src/carte/demo.js : mêmes rubriques, mêmes lignes, même taille de page),
// pour que les zones proposées tombent sur les plats. Un prix y est imprimé
// différent de celui de l'app : la démo montre ainsi une alerte de prix.
// ─────────────────────────────────────────────────────────────────────────────
import { ETABLISSEMENT } from './donnees/base.js';
import { PLATS, CARTE_PLATS } from './donnees/cuisine.js';

const L = 1200;
const H = 1700;
const CARTE_ID = 'carte-automne';
export const PLAT_PRIX_ANCIEN = 'pl-boeuf';
const ECART_PRIX = 2;

function platsDeLaCarte() {
  const ids = CARTE_PLATS.filter((cp) => cp.carte_id === CARTE_ID).sort((a, b) => a.ordre - b.ordre).map((cp) => cp.plat_id);
  return ids.map((id) => PLATS.find((p) => p.id === id)).filter((p) => p && p.actif !== false);
}

const prix = (p) => {
  const v = Number(p.prix_vente) + (p.id === PLAT_PRIX_ANCIEN ? ECART_PRIX : 0);
  return v > 0 ? v.toFixed(2) : '';
};

// Lignes de la carte, aux positions de l'image de démo : rubriques, puis un
// plat toutes les 104 unités (nom à gauche, prix à droite, description dessous).
export function lignesCarteDemo() {
  const lignes = [];
  let y = 340;
  let rubrique = null;
  for (const p of platsDeLaCarte()) {
    const nouvelle = p.categorie !== rubrique;
    if (y + (nouvelle ? 70 : 0) + 104 > 1580) break;
    if (nouvelle) {
      rubrique = p.categorie;
      lignes.push({ type: 'rubrique', texte: String(rubrique).toUpperCase(), y });
      y += 70;
    }
    lignes.push({ type: 'plat', platId: p.id, nom: p.nom, prix: prix(p), description: p.description || '', y });
    y += 104;
  }
  return lignes;
}

export async function fichierCarteDemo() {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: [L, H], orientation: 'portrait' });
  doc.setTextColor(43, 33, 24);
  doc.setFont('times', 'normal');
  doc.setFontSize(64);
  doc.text(ETABLISSEMENT.nom, L / 2, 160, { align: 'center' });
  doc.setFont('times', 'italic');
  doc.setFontSize(34);
  doc.text('Carte d\'automne', L / 2, 222, { align: 'center' });
  for (const l of lignesCarteDemo()) {
    if (l.type === 'rubrique') {
      doc.setFont('times', 'normal');
      doc.setFontSize(30);
      doc.text(l.texte, L / 2, l.y, { align: 'center' });
      continue;
    }
    doc.setFont('times', 'normal');
    doc.setFontSize(31);
    doc.text(l.nom, 90, l.y);
    if (l.prix) doc.text(l.prix, 1110, l.y, { align: 'right' });
    if (l.description) {
      doc.setFont('times', 'italic');
      doc.setFontSize(22);
      doc.text(l.description, 90, l.y + 38);
    }
  }
  doc.setFont('times', 'normal');
  doc.setFontSize(20);
  doc.text('Prix en CHF, service compris.', L / 2, 1640, { align: 'center' });
  return new File([doc.output('arraybuffer')], 'carte-automne-demo.pdf', { type: 'application/pdf' });
}
