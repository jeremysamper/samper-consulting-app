// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : la carte de la démo.
//
// Une seule source pour les deux usages : la démo publique de l'app (/demo,
// tables cartes_graphiques*) et la page publique /carte/demo, qui ne touche
// jamais la base. La « vraie carte » est une page dessinée en SVG depuis les
// plats d'une carte de la démo ; les zones tombent sur ses lignes.
//
// Lot 3 : une seconde carte, « Menu de midi » (adresse demo-midi), et des
// plages qui se partagent la journée (midi de 11 h à 15 h, l'automne le reste
// du temps) : à toute heure, l'une des deux adresses sert l'autre carte. Les
// deux gestes de la table sont allumés ; l'appel est simulé.
//
// Lot 4 : la carte d'automne a sa version anglaise (adresse demo-en, même
// groupe). Son image est dessinée en anglais ; le nom et la description des
// plats viennent des traductions de la démo, comme la base les lirait dans
// la table carte_traductions.
// ─────────────────────────────────────────────────────────────────────────────
import { ETAB, ETABLISSEMENT } from '../demo/donnees/base.js';
import { PLATS, PLAT_RECETTES, RECETTES, CARTE_PLATS, FICHES_SALLE } from '../demo/donnees/cuisine.js';
import { tableDemoDuJeton } from '../demo/donnees/salle.js';
import { carteServie } from './regles.js';
import { zurichNowMinutes } from '../utils/zurichTime.js';

const L = 1200;
const H = 1700;
const QUAND = '2026-11-20T08:00:00Z';
export const GROUPE_AUTOMNE_DEMO = 'b6f3c2a1-4d5e-4f60-9a7b-8c9d0e1f2a3b';

// Les cartes graphiques de la démo, dans l'ordre de la maison.
const CARTES_DEMO = [
  {
    adresse: 'demo', id: 'cg-demo-automne', page: 'cgp-demo-automne-1', carteId: 'carte-automne',
    nom: 'Carte d\'automne', plages: [{ de: '15:00', a: '11:00' }], quand: QUAND, langue: 'fr', groupe: GROUPE_AUTOMNE_DEMO,
  },
  {
    adresse: 'demo-midi', id: 'cg-demo-midi', page: 'cgp-demo-midi-1', carteId: 'carte-midi',
    nom: 'Menu de midi', plages: [{ de: '11:00', a: '15:00' }], quand: '2026-11-21T08:00:00Z', langue: 'fr', groupe: null,
  },
  {
    adresse: 'demo-en', id: 'cg-demo-automne-en', page: 'cgp-demo-automne-en-1', carteId: 'carte-automne',
    nom: 'Autumn menu', plages: [{ de: '15:00', a: '11:00' }], quand: '2026-11-22T08:00:00Z', langue: 'en', groupe: GROUPE_AUTOMNE_DEMO,
  },
];

// Les traductions anglaises de la démo : nom puis description, par plat.
const ANGLAIS_DEMO = {
  'pl-veloute': ['Butternut squash velouté, hazelnut cream', 'Butternut squash, roasted hazelnuts, chives.'],
  'pl-salade': ['Autumn salad, warm goat cheese', 'Lamb\'s lettuce, mesclun, grilled goat cheese toasts, apple and walnuts.'],
  'pl-tartare': ['Valais trout tartare', 'Hand-cut trout, green apple, capers.'],
  'pl-terrine': ['Country terrine, pickles', 'House terrine, pickled vegetables, rye bread.'],
  'pl-boeuf': ['Beef fillet, pepper sauce', 'Swiss beef fillet, pepper sauce, potato gratin.'],
  'pl-volaille': ['Chicken supreme, risotto', 'Free-range chicken, rich jus, mushroom risotto.'],
  'pl-fera': ['Féra fillet, beurre blanc', 'Lake Geneva féra meunière, beurre blanc, glazed vegetables.'],
  'pl-croute': ['Cheese croûte', 'Rye bread, Fendant wine, Valais raclette cheese, fried egg.'],
  'pl-risotto': ['Porcini risotto', 'Carnaroli rice, porcini and mushrooms, parmesan. Vegetarian.'],
  'pl-burger': ['Swiss beef burger, fries', 'Swiss ground beef, raclette cheese, bacon, slow-cooked onions, house fries.'],
  'pl-rosti': ['Rösti, fried egg and bacon', 'Butter-golden rösti, fried egg, grilled bacon.'],
  'pl-tarte': ['Thin apple tart', 'Puff pastry, Valais apples, vanilla ice cream.'],
  'pl-mousse': ['Dark chocolate mousse', 'Dark chocolate 64%, whipped cream.'],
  'pl-creme-brulee': ['Vanilla crème brûlée', 'Madagascar vanilla, caramelised brown sugar.'],
  'pl-meringues': ['Meringues, Gruyère double cream', 'House meringues, double cream, red berries.'],
};
const RUBRIQUES_EN = { Entrées: 'Starters', Plats: 'Mains', Desserts: 'Desserts' };

// Le plat tel que la carte le montre dans sa langue : la traduction, sinon le français.
function platEnLangue(p, langue) {
  const en = langue === 'en' ? ANGLAIS_DEMO[p.id] : null;
  return { ...p, nom: en?.[0] || p.nom, description: en?.[1] || p.description || null };
}

// Lignes de la table carte_traductions pour la démo de l'app : la clé est le texte
// français sans ses blancs de bord, comme carte_publique la cherche.
export function traductionsDemo() {
  const lignes = [];
  Object.entries(ANGLAIS_DEMO).forEach(([id, [nom, description]]) => {
    const p = PLATS.find((x) => x.id === id);
    if (!p) return;
    lignes.push({ id: `tr-demo-${id}-nom`, etablissement_id: ETAB, langue: 'en', source: String(p.nom).trim(), cible: nom, created_at: QUAND });
    if (p.description) {
      lignes.push({ id: `tr-demo-${id}-desc`, etablissement_id: ETAB, langue: 'en', source: String(p.description).trim(), cible: description, created_at: QUAND });
    }
  });
  return lignes;
}

// Le plat épuisé de la démo, pour montrer la mention. La commande de la démo
// ne le propose pas, comme la base.
export const PLAT_EPUISE_DEMO = 'pl-tartare';

const echapper = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const prix = (v) => (Number(v) > 0 ? Number(v).toFixed(2) : '');

function platsDeLaCarte(carteId) {
  const ids = CARTE_PLATS.filter((cp) => cp.carte_id === carteId).sort((a, b) => a.ordre - b.ordre).map((cp) => cp.plat_id);
  return ids.map((id) => PLATS.find((p) => p.id === id)).filter((p) => p && p.actif !== false);
}

// Mise en page : rubriques dans l'ordre de la carte, lignes de 104 px.
function miseEnPage(carte = CARTES_DEMO[0]) {
  const lignes = [];
  const zones = [];
  let y = 340;
  let rubrique = null;
  const anglais = carte.langue === 'en';
  for (const original of platsDeLaCarte(carte.carteId)) {
    const p = platEnLangue(original, carte.langue);
    const nouvelle = p.categorie !== rubrique;
    const besoin = (nouvelle ? 70 : 0) + 104;
    if (y + besoin > 1580) break;
    if (nouvelle) {
      rubrique = p.categorie;
      const titre = anglais ? RUBRIQUES_EN[rubrique] || rubrique : rubrique;
      lignes.push(`<text x="600" y="${y}" text-anchor="middle" font-size="30" letter-spacing="6" fill="#7a5a2f">${echapper(String(titre).toUpperCase())}</text>`);
      y += 70;
    }
    lignes.push(`<text x="90" y="${y}" font-size="31" fill="#2b2118">${echapper(p.nom)}</text>`);
    lignes.push(`<text x="1110" y="${y}" text-anchor="end" font-size="31" fill="#2b2118">${prix(p.prix_vente)}</text>`);
    if (p.description) lignes.push(`<text x="90" y="${y + 38}" font-size="22" font-style="italic" fill="#6d6257">${echapper(p.description)}</text>`);
    const fiche = FICHES_SALLE.find((f) => f.nom === original.nom);
    zones.push({
      id: carte.adresse === 'demo' ? `cgz-demo-${p.id}` : `cgz-${carte.adresse}-${p.id}`,
      x: 0.06, y: Number(((y - 40) / H).toFixed(4)), largeur: 0.88, hauteur: Number((92 / H).toFixed(4)),
      plat: p.id, fiche: fiche ? fiche.id : null,
    });
    y += 104;
  }
  // Le commentaire porte le nom de la version, comme l'adresse d'une image
  // envoyée en production (« carte-<id>- ») : l'éditeur reconnaît ainsi la
  // carte imprimée de chaque langue et ne la prend pas pour une copie.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${H}" viewBox="0 0 ${L} ${H}" font-family="Georgia, 'Times New Roman', serif">`
    + `<!--carte-${carte.id}-1-->`
    + `<rect width="${L}" height="${H}" fill="#f7f1e6"/>`
    + `<rect x="40" y="40" width="${L - 80}" height="${H - 80}" fill="none" stroke="#c9b48f" stroke-width="2"/>`
    + `<text x="600" y="160" text-anchor="middle" font-size="64" fill="#2b2118">${echapper(ETABLISSEMENT.nom)}</text>`
    + `<text x="600" y="222" text-anchor="middle" font-size="34" font-style="italic" fill="#7a5a2f">${echapper(carte.nom)}</text>`
    + '<line x1="480" y1="262" x2="720" y2="262" stroke="#c9b48f" stroke-width="2"/>'
    + lignes.join('')
    + `<text x="600" y="1640" text-anchor="middle" font-size="20" fill="#6d6257">${anglais ? 'Prices in CHF, service included.' : 'Prix en CHF, service compris.'}</text>`
    + '</svg>';
  return { image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, zones };
}

// Lignes des tables cartes_graphiques* pour la base de la démo de l'app.
export function carteDemoGraphique() {
  const pages = CARTES_DEMO.map((c) => ({ c, ...miseEnPage(c) }));
  return {
    cartes_graphiques: CARTES_DEMO.map((c) => ({
      id: c.id, etablissement_id: ETAB, carte_id: c.carteId, nom: c.nom,
      adresse: c.adresse, statut: 'publiee', publiee_le: c.quand, created_at: c.quand, plages: c.plages,
      langue: c.langue, groupe: c.groupe,
    })),
    cartes_graphiques_pages: pages.map(({ c, image }) => ({
      id: c.page, carte_graphique_id: c.id, etablissement_id: ETAB, ordre: 0,
      image_url: image, largeur: L, hauteur: H, created_at: c.quand,
    })),
    cartes_graphiques_zones: pages.flatMap(({ c, zones }) => zones.map((z) => ({
      id: z.id, page_id: c.page, etablissement_id: ETAB, x: z.x, y: z.y,
      largeur: z.largeur, hauteur: z.hauteur, plat_id: z.plat, fiche_salle_id: z.fiche, created_at: c.quand,
    }))),
  };
}

// Les plats posés sur les cartes de la démo, chacun une fois : la commande
// de la démo les propose, sauf le plat épuisé.
export function platsDesCartesDemo() {
  const vus = new Set();
  return CARTES_DEMO.flatMap((c) => miseEnPage(c).zones.map((z) => z.plat))
    .filter((id) => {
      if (vus.has(id)) return false;
      vus.add(id);
      return true;
    })
    .map((id) => PLATS.find((p) => p.id === id))
    .filter(Boolean);
}

// Réponse de carte_publique(adresse, jeton), même forme que la base. La
// commande par QR de la démo (/commande/demo) est toujours ouverte ; comme
// la base, son adresse et les gestes ne sortent qu'avec le jeton d'une table.
// minutes : l'heure de Zurich depuis minuit (les tests la fixent).
export function carteDemoPublique(jeton = '', adresse = 'demo', minutes = zurichNowMinutes()) {
  const carte = CARTES_DEMO.find((c) => c.adresse === adresse) || CARTES_DEMO[0];
  const { image, zones } = miseEnPage(carte);
  const idsPlats = new Set(zones.map((z) => z.plat));
  const plats = PLATS.filter((p) => idsPlats.has(p.id));
  const liens = PLAT_RECETTES.filter((l) => idsPlats.has(l.plat_id));
  const idsRecettes = new Set(liens.map((l) => l.recette_id));
  // Comme la base : une fiche en brouillon ne sort pas.
  const idsFiches = new Set(zones.map((z) => z.fiche).filter((id) => id && FICHES_SALLE.some((f) => f.id === id && f.statut !== 'brouillon')));
  const table = tableDemoDuJeton(jeton);
  return {
    etablissement: ETABLISSEMENT.nom,
    nom: carte.nom,
    adresse: carte.adresse,
    langue: carte.langue,
    groupe: carte.groupe,
    servir: carteServie({ demandee: carte.adresse, cartes: CARTES_DEMO, minutes }),
    cartes: CARTES_DEMO.map((c) => ({ adresse: c.adresse, nom: c.nom, langue: c.langue, groupe: c.groupe })),
    table,
    commande: table ? 'demo' : null,
    appels: table ? { serveur: true, addition: true } : null,
    pages: [{ id: carte.page, image, largeur: L, hauteur: H, zones }],
    plats: plats.map((original) => platEnLangue(original, carte.langue)).map((p) => ({
      id: p.id,
      nom: p.nom,
      description: p.description || null,
      prix: p.prix_vente,
      photo: p.photo_url || null,
      recettes: liens.filter((l) => l.plat_id === p.id).sort((a, b) => a.ordre - b.ordre).map((l) => l.recette_id),
      // Un plat en rupture, pour montrer la mention.
      rupture: p.id === PLAT_EPUISE_DEMO,
    })),
    recettes: RECETTES
      .filter((r) => idsRecettes.has(r.id) && r.statut !== 'archivée')
      .map((r) => ({ id: r.id, allergenes: r.allergenes_ids || [] })),
    accords: Object.fromEntries(FICHES_SALLE
      .filter((f) => idsFiches.has(f.id))
      .map((f) => [f.id, (f.accords || []).map((a) => ({ type: a.type, nom: a.nom, region: a.region || null }))])),
    // Comme la base : la description de service de chaque fiche des zones.
    // Celles de la démo reprennent la description du plat, en français.
    fiches: Object.fromEntries(FICHES_SALLE
      .filter((f) => idsFiches.has(f.id))
      .map((f) => [f.id, { description: carte.langue === 'fr' ? (f.description_service || null) : null }])),
  };
}

// Réponse de carte_appeler pour la démo : la table du jeton, un appel ouvert
// par table et par type le temps de la visite (le second rend « deja »).
const appelsDemo = new Set();
export async function appelDemo({ jeton, type }) {
  await new Promise((r) => setTimeout(r, 500));
  const table = tableDemoDuJeton(jeton);
  if (!table || !['serveur', 'addition'].includes(type)) return { erreur: 'indisponible' };
  const cle = `${table}:${type}`;
  if (appelsDemo.has(cle)) return { ok: true, deja: true };
  appelsDemo.add(cle);
  return { ok: true };
}
