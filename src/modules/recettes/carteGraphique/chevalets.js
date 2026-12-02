// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive, lot 2 : la planche des chevalets de table, en règles pures.
//
// A4 portrait, quatre chevalets par page (deux sur deux), en millimètres.
// Chaque chevalet porte le nom de la maison, le nom de la table, le QR de la
// table (/carte/<adresse>?t=<jeton>) et une phrase. Les repères de coupe sont
// posés hors des chevalets, dans les marges et les gouttières : un trait coupé
// au cutter ne laisse aucune trace sur la carte. Le dessin lui-même vit dans
// le service PDF partagé (pdfUtils.exportChevaletsTablesPdf).
//
// Tables : celles du plan de salle, actives, d'une salle active, rangées par
// salle (ordre du plan) puis par nom (12 après 2). Les places de bar
// (tabourets) n'ont pas de chevalet : leur QR existe, il ne s'imprime pas ici.
// ─────────────────────────────────────────────────────────────────────────────
import { jetonValide, libelleTable, urlCarteTable } from './zones.js';

export const PAGE = { largeur: 210, hauteur: 297 };
export const MARGE = 10;
export const GOUTTIERE = 10;
export const PAR_PAGE = 4;
export const CHEVALET = {
  largeur: (PAGE.largeur - 2 * MARGE - GOUTTIERE) / 2,
  hauteur: (PAGE.hauteur - 2 * MARGE - GOUTTIERE) / 2,
};
// Un repère commence à 1,5 mm du coin et mesure 3 mm : les repères de deux
// chevalets voisins restent séparés d'un millimètre dans la gouttière.
export const REPERE = { ecart: 1.5, longueur: 3 };
export const PHRASE_CHEVALET = 'Scannez pour voir la carte.';

// Les quatre emplacements d'une page, de gauche à droite puis de haut en bas.
export function cadresPage() {
  const cadres = [];
  for (let rang = 0; rang < 2; rang += 1) {
    for (let col = 0; col < 2; col += 1) {
      cadres.push({
        x: MARGE + col * (CHEVALET.largeur + GOUTTIERE),
        y: MARGE + rang * (CHEVALET.hauteur + GOUTTIERE),
        largeur: CHEVALET.largeur,
        hauteur: CHEVALET.hauteur,
      });
    }
  }
  return cadres;
}

// Huit traits par chevalet, deux par coin, tournés vers l'extérieur.
export function reperesDeCoupe(c) {
  const { ecart: e, longueur: n } = REPERE;
  const g = c.x;
  const d = c.x + c.largeur;
  const h = c.y;
  const b = c.y + c.hauteur;
  return [
    { x1: g - e - n, y1: h, x2: g - e, y2: h }, { x1: g, y1: h - e - n, x2: g, y2: h - e },
    { x1: d + e, y1: h, x2: d + e + n, y2: h }, { x1: d, y1: h - e - n, x2: d, y2: h - e },
    { x1: g - e - n, y1: b, x2: g - e, y2: b }, { x1: g, y1: b + e, x2: g, y2: b + e + n },
    { x1: d + e, y1: b, x2: d + e + n, y2: b }, { x1: d, y1: b + e, x2: d, y2: b + e + n },
  ];
}

const comparer = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'fr', { numeric: true, sensitivity: 'base' });

// Tables qui reçoivent un chevalet, dans l'ordre d'impression.
export function tablesDesChevalets(tables, salles) {
  const parSalle = new Map((salles || []).map((s) => [s.id, s]));
  return (tables || [])
    .filter((t) => t && t.actif !== false && t.forme !== 'tabouret' && String(t.nom ?? '').trim() && jetonValide(t.jeton_qr))
    .map((t) => ({ t, s: t.salle_id ? parSalle.get(t.salle_id) || null : null }))
    .filter(({ s }) => !s || s.actif !== false)
    .sort((a, b) => {
      // Les salles dans l'ordre du plan ; les tables sans salle à la fin.
      const oa = a.s ? Number(a.s.ordre) || 0 : Number.MAX_SAFE_INTEGER;
      const ob = b.s ? Number(b.s.ordre) || 0 : Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return comparer(a.s?.nom, b.s?.nom) || comparer(a.s?.id, b.s?.id) || comparer(a.t.nom, b.t.nom);
    })
    .map(({ t, s }) => ({ id: t.id, nom: String(t.nom).trim(), salle: s?.nom || null, jeton: t.jeton_qr }));
}

// Pages de la planche : chaque chevalet avec sa place, ses textes et son
// adresse ; les repères de coupe des emplacements occupés seulement.
export function pagesChevalets(entrees, { maison, adresse, origine }) {
  const cadres = cadresPage();
  const pages = [];
  (entrees || []).forEach((e, i) => {
    if (i % PAR_PAGE === 0) pages.push({ chevalets: [], reperes: [] });
    const page = pages[pages.length - 1];
    const cadre = cadres[i % PAR_PAGE];
    page.chevalets.push({
      ...cadre,
      maison: String(maison ?? '').trim(),
      table: libelleTable(e.nom),
      url: urlCarteTable(adresse, origine, e.jeton),
      phrase: PHRASE_CHEVALET,
    });
    page.reperes.push(...reperesDeCoupe(cadre));
  });
  return pages;
}

export const nomFichierChevalets = (adresse) => `chevalets-${adresse || 'carte'}.pdf`;
