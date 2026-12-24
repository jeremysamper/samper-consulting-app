import { normalizeSearch } from '../../utils/searchText.js';

// ─────────────────────────────────────────────────────────────────────────────
// Une ligne de commande écrite comme sur le papier : « 5 kg oignons »,
// « oignons 5 kg », « deux bottes de persil ». Fonctions pures (ni React ni
// DOM, aucun appel à l'IA) : lire une ligne, l'écrire, choisir une unité.
//
// L'unité est un mot libre en base (commande_items.unite). Celle qui est écrite
// ou touchée est gardée telle quelle, jamais convertie.
// ─────────────────────────────────────────────────────────────────────────────

// Unité, puis ses façons de s'écrire (sans accent).
const FORMES = [
  ['kg', 'kg', 'kgs', 'kilo', 'kilos'],
  ['g', 'g', 'gr', 'gramme', 'grammes'],
  ['L', 'l', 'lt', 'litre', 'litres'],
  ['dl', 'dl'],
  ['cl', 'cl'],
  ['pièce', 'piece', 'pieces', 'pce', 'pces', 'pcs', 'pc'],
  ['carton', 'carton', 'cartons', 'ct'],
  ['botte', 'botte', 'bottes'],
  ['caisse', 'caisse', 'caisses'],
  ['cageot', 'cageot', 'cageots', 'cagette', 'cagettes'],
  ['barquette', 'barquette', 'barquettes'],
  ['sachet', 'sachet', 'sachets'],
  ['sac', 'sac', 'sacs'],
  ['bouteille', 'bouteille', 'bouteilles', 'btl'],
  ['boîte', 'boite', 'boites'],
  ['paquet', 'paquet', 'paquets'],
  ['pot', 'pot', 'pots'],
  ['bidon', 'bidon', 'bidons'],
  ['seau', 'seau', 'seaux'],
  ['fût', 'fut', 'futs'],
  ['plaque', 'plaque', 'plaques'],
  ['plateau', 'plateau', 'plateaux'],
  ['bac', 'bac', 'bacs'],
  ['rouleau', 'rouleau', 'rouleaux'],
  ['douzaine', 'douzaine', 'douzaines'],
];
const PAR_FORME = new Map(FORMES.flatMap(([unite, ...formes]) => formes.map(f => [f, unite])));

export const UNITES = FORMES.map(([unite]) => unite);
// Celles qui restent sous le pouce ; les autres s'ouvrent par « Autre ».
export const UNITES_COURANTES = ['kg', 'pièce', 'carton', 'botte', 'L'];

const MESURES = new Set(['kg', 'g', 'L', 'dl', 'cl']);
const PLURIELS = { seau: 'seaux', plateau: 'plateaux', rouleau: 'rouleaux' };
const LETTRES = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6,
  sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
};

// « Œufs (plein air) » et « oeufs plein air » se comparent mot à mot.
const plat = (s) => normalizeSearch(s).replace(/[’'(),]/g, ' ').trim();
const motsDe = (s) => plat(s).split(/\s+/).filter(Boolean);
const sansPluriel = (m) => (m.length > 3 ? m.replace(/[sx]$/, '') : m);

// Deux écritures d'un même produit : sans accent, sans pluriel.
export const cleSouple = (nom) => motsDe(nom).map(sansPluriel).join(' ');

// L'unité connue d'un mot, sinon vide. « ml » et les anciens codes restent dehors.
export const uniteConnue = (mot) => PAR_FORME.get(plat(mot || '')) || '';

export const accorder = (unite, quantite) => (
  !unite || MESURES.has(unite) || !(Number(quantite) >= 2) ? (unite || '') : (PLURIELS[unite] || unite + 's')
);

export const ecrireNombre = (q) => String(Math.round(Number(q) * 100) / 100).replace('.', ',');

// « 5 kg », « 2 bottes », « 3 » ; vide sans quantité.
export function ecrireQuantite(quantite, unite) {
  if (quantite == null || quantite === '') return '';
  const u = accorder(unite, quantite);
  return ecrireNombre(quantite) + (u ? ' ' + u : '');
}

// Un nombre écrit au clavier : virgule ou point. null si ce n'en est pas un.
export function lireNombre(texte) {
  const t = String(texte ?? '').trim().replace(',', '.');
  return /^\d{1,6}(\.\d*)?$|^\.\d+$/.test(t) ? Math.round(Number(t) * 100) / 100 : null;
}

// Unité d'un produit jamais commandé, d'après son rayon.
const PAR_RAYON = {
  'Fruits & légumes': 'kg',
  'Herbes & fleurs': 'botte',
  Viandes: 'kg',
  'Poissons & fruits de mer': 'kg',
  'Produits laitiers': 'carton',
  'Crèmerie / fromages': 'kg',
  'Boulangerie / pâtisserie': 'carton',
  Surgelés: 'carton',
  'Épicerie sèche': 'kg',
  Alcools: 'bouteille',
  'Condiments / sauces': 'bidon',
};
export const uniteDuRayon = (rayon) => PAR_RAYON[rayon] || 'pièce';

// Unité retenue de la commande d'avant. Les lignes d'une ancienne version
// portent l'unité de la recette (g, ml, pcs) ou rien : personne ne l'a choisie.
export const uniteRetenue = (ligne) => {
  const u = ligne?.unite || '';
  return UNITES.includes(u) && u !== 'g' ? u : '';
};

// ── Lire ──

const SANS_ARTICLE = /^(?:de\s+la\s+|de\s+l['’]\s*|de\s+|du\s+|des\s+|d['’]\s*)/i;
const nettoyer = (nom) => nom.replace(/^[x×]\s+/i, '').replace(SANS_ARTICLE, '').trim();

// Plusieurs produits sur une ligne : virgule, point-virgule, retour à la ligne,
// ou « et » devant un nombre. « 1,5 kg » et « farine, T55 (bio, suisse) » restent
// entiers.
export const couper = (texte) => String(texte || '')
  .split(/\n|;|,(?!\d)(?![^(]*\))|\s+et\s+(?=(?:\d|un\s|une\s|deux\s|trois\s|quatre\s|cinq\s|six\s))/i)
  .map(m => m.trim())
  .filter(Boolean);

// Un morceau : la quantité devant ou derrière le nom. Un nombre suivi de « % »
// appartient au nom (« Crème entière 35 % »), comme un nombre qui n'ouvre ni ne
// ferme la ligne.
export function lireMorceau(texte) {
  const mots = String(texte || '').trim()
    .replace(/(\d)([a-zA-Zàâéèêîôûœ]+)/g, '$1 $2')
    .replace(/(\d)\s*[x×]\s+/g, '$1 ')
    .split(/\s+/).filter(Boolean);
  const nombreEn = (i) => {
    const suite = mots[i + 1] ? plat(mots[i + 1]) : '';
    if (/^\d+([.,]\d+)?$/.test(mots[i])) return suite.startsWith('%') ? null : Number(mots[i].replace(',', '.'));
    const lettres = LETTRES[plat(mots[i])];
    return lettres && (i === 0 || PAR_FORME.has(suite)) ? lettres : null;
  };
  const lus = [];
  let cours = null;
  let nombreDevant = false;
  for (let i = 0; i < mots.length; i++) {
    const quantite = nombreEn(i);
    if (quantite == null) {
      if (!cours) { cours = { nom: [], quantite: null, unite: '' }; lus.push(cours); }
      cours.nom.push(mots[i]);
      continue;
    }
    if (i === 0) nombreDevant = true;
    const brut = [mots[i]];
    const unite = uniteConnue(mots[i + 1]);
    if (unite) { i += 1; brut.push(mots[i]); }
    if (nombreDevant) {
      // « 2 kg farine 550 » : le dernier nombre est la suite du nom.
      if (cours && i === mots.length - 1) cours.nom.push(...brut);
      else { cours = { nom: [], quantite, unite }; lus.push(cours); }
    } else if (cours && !unite && i + 1 < mots.length && nombreEn(i + 1) != null) {
      // « Fendant 2024 6 bouteilles » : le millésime est la suite du nom.
      cours.nom.push(...brut);
    } else if (cours) {
      cours.quantite = quantite;
      cours.unite = unite;
      cours = null;
    }
  }
  return lus.map(l => ({ ...l, nom: nettoyer(l.nom.join(' ')) }));
}

export const lireLignes = (texte) => couper(texte).flatMap(lireMorceau).filter(l => l.nom);

export const majuscule = (nom) => nom.charAt(0).toUpperCase() + nom.slice(1);

// ── Proposer ──

// Les produits connus qui répondent au nom en cours d'écriture, ceux qui
// commencent par lui d'abord. connus : Map(cleSouple -> { nom }).
export function proposer(nom, connus, combien = 4) {
  const cherche = motsDe(nom);
  if (!cherche.length) return [];
  const trouves = [];
  connus.forEach((produit) => {
    const mots = motsDe(produit.nom);
    if (cherche.every(c => mots.some(m => m.startsWith(c) || (c.length > 3 && m.startsWith(sansPluriel(c)))))) {
      trouves.push({ produit, rang: mots[0].startsWith(sansPluriel(cherche[0])) ? 0 : 1 });
    }
  });
  return trouves
    .sort((a, b) => a.rang - b.rang || a.produit.nom.localeCompare(b.produit.nom, 'fr'))
    .slice(0, combien)
    .map(t => t.produit);
}
