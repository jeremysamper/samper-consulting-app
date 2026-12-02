// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : la carte de la démo.
//
// Une seule source pour les deux usages : la démo publique de l'app (/demo,
// tables cartes_graphiques*) et la page publique /carte/demo, qui ne touche
// jamais la base. La « vraie carte » est une page dessinée en SVG depuis les
// plats de la carte d'automne de la démo ; les zones tombent sur ses lignes.
// ─────────────────────────────────────────────────────────────────────────────
import { ETAB, ETABLISSEMENT } from '../demo/donnees/base.js';
import { PLATS, PLAT_RECETTES, RECETTES, CARTE_PLATS, FICHES_SALLE } from '../demo/donnees/cuisine.js';
import { tableDemoDuJeton } from '../demo/donnees/salle.js';

const L = 1200;
const H = 1700;
const CARTE_ID = 'carte-automne';
const CG_ID = 'cg-demo-automne';
const PAGE_ID = 'cgp-demo-automne-1';
const QUAND = '2026-11-20T08:00:00Z';

const echapper = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const prix = (v) => (Number(v) > 0 ? Number(v).toFixed(2) : '');

function platsDeLaCarte() {
  const ids = CARTE_PLATS.filter((cp) => cp.carte_id === CARTE_ID).sort((a, b) => a.ordre - b.ordre).map((cp) => cp.plat_id);
  return ids.map((id) => PLATS.find((p) => p.id === id)).filter((p) => p && p.actif !== false);
}

// Mise en page : rubriques dans l'ordre de la carte, lignes de 104 px.
function miseEnPage() {
  const lignes = [];
  const zones = [];
  let y = 340;
  let rubrique = null;
  for (const p of platsDeLaCarte()) {
    const nouvelle = p.categorie !== rubrique;
    const besoin = (nouvelle ? 70 : 0) + 104;
    if (y + besoin > 1580) break;
    if (nouvelle) {
      rubrique = p.categorie;
      lignes.push(`<text x="600" y="${y}" text-anchor="middle" font-size="30" letter-spacing="6" fill="#7a5a2f">${echapper(String(rubrique).toUpperCase())}</text>`);
      y += 70;
    }
    lignes.push(`<text x="90" y="${y}" font-size="31" fill="#2b2118">${echapper(p.nom)}</text>`);
    lignes.push(`<text x="1110" y="${y}" text-anchor="end" font-size="31" fill="#2b2118">${prix(p.prix_vente)}</text>`);
    if (p.description) lignes.push(`<text x="90" y="${y + 38}" font-size="22" font-style="italic" fill="#6d6257">${echapper(p.description)}</text>`);
    const fiche = FICHES_SALLE.find((f) => f.nom === p.nom);
    zones.push({
      id: `cgz-demo-${p.id}`,
      x: 0.06, y: Number(((y - 40) / H).toFixed(4)), largeur: 0.88, hauteur: Number((92 / H).toFixed(4)),
      plat: p.id, fiche: fiche ? fiche.id : null,
    });
    y += 104;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${H}" viewBox="0 0 ${L} ${H}" font-family="Georgia, 'Times New Roman', serif">`
    + `<rect width="${L}" height="${H}" fill="#f7f1e6"/>`
    + `<rect x="40" y="40" width="${L - 80}" height="${H - 80}" fill="none" stroke="#c9b48f" stroke-width="2"/>`
    + `<text x="600" y="160" text-anchor="middle" font-size="64" fill="#2b2118">${echapper(ETABLISSEMENT.nom)}</text>`
    + `<text x="600" y="222" text-anchor="middle" font-size="34" font-style="italic" fill="#7a5a2f">Carte d&#39;automne</text>`
    + '<line x1="480" y1="262" x2="720" y2="262" stroke="#c9b48f" stroke-width="2"/>'
    + lignes.join('')
    + `<text x="600" y="1640" text-anchor="middle" font-size="20" fill="#6d6257">Prix en CHF, service compris.</text>`
    + '</svg>';
  return { image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, zones };
}

// Lignes des tables cartes_graphiques* pour la base de la démo de l'app.
export function carteDemoGraphique() {
  const { image, zones } = miseEnPage();
  return {
    cartes_graphiques: [{
      id: CG_ID, etablissement_id: ETAB, carte_id: CARTE_ID, nom: 'Carte d\'automne',
      adresse: 'demo', statut: 'publiee', publiee_le: QUAND, created_at: QUAND,
    }],
    cartes_graphiques_pages: [{
      id: PAGE_ID, carte_graphique_id: CG_ID, etablissement_id: ETAB, ordre: 0,
      image_url: image, largeur: L, hauteur: H, created_at: QUAND,
    }],
    cartes_graphiques_zones: zones.map((z) => ({
      id: z.id, page_id: PAGE_ID, etablissement_id: ETAB, x: z.x, y: z.y,
      largeur: z.largeur, hauteur: z.hauteur, plat_id: z.plat, fiche_salle_id: z.fiche, created_at: QUAND,
    })),
  };
}


// Réponse de carte_publique('demo', jeton), même forme que la base. La
// commande par QR de la démo (/commande/demo) est toujours ouverte ; comme
// la base, son adresse ne sort qu'avec le jeton d'une table.
export function carteDemoPublique(jeton = '') {
  const { image, zones } = miseEnPage();
  const idsPlats = new Set(zones.map((z) => z.plat));
  const plats = PLATS.filter((p) => idsPlats.has(p.id));
  const liens = PLAT_RECETTES.filter((l) => idsPlats.has(l.plat_id));
  const idsRecettes = new Set(liens.map((l) => l.recette_id));
  const idsFiches = new Set(zones.map((z) => z.fiche).filter(Boolean));
  const table = tableDemoDuJeton(jeton);
  return {
    etablissement: ETABLISSEMENT.nom,
    nom: 'Carte d\'automne',
    table,
    commande: table ? 'demo' : null,
    pages: [{ id: PAGE_ID, image, largeur: L, hauteur: H, zones }],
    plats: plats.map((p, i) => ({
      id: p.id,
      nom: p.nom,
      description: p.description || null,
      prix: p.prix_vente,
      photo: p.photo_url || null,
      recettes: liens.filter((l) => l.plat_id === p.id).sort((a, b) => a.ordre - b.ordre).map((l) => l.recette_id),
      // Un plat en rupture, pour montrer la mention.
      rupture: i === 2,
    })),
    recettes: RECETTES
      .filter((r) => idsRecettes.has(r.id) && r.statut !== 'archivée')
      .map((r) => ({ id: r.id, allergenes: r.allergenes_ids || [] })),
    accords: Object.fromEntries(FICHES_SALLE
      .filter((f) => idsFiches.has(f.id))
      .map((f) => [f.id, (f.accords || []).map((a) => ({ type: a.type, nom: a.nom, region: a.region || null }))])),
  };
}
