import { besoinsFondsDeCuisine, cleProduit } from './besoinsParCarte.js';
import { classerProduit, trierRayons } from './classerProduit.js';
import { cleSouple, majuscule } from './lireLigne.js';
import { produitDe, produitEcrit } from './gestes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Ce que la carte à toucher montre : les produits d'une liste (une carte, les
// fonds de cuisine), par rayon ou par plat, puis ceux de toutes les autres
// cartes, et tous les produits connus de la maison, que le champ reconnaît quand
// on les écrit. Fonctions pures.
// ─────────────────────────────────────────────────────────────────────────────

const enProduit = (l) => ({ cle: l.cle, nom: majuscule(l.nom), rayon: l.rayon, manuel: false });
const lignesDe = (groupe) => groupe.sections.flatMap(s => s.lignes);
// « Échalote » d'une fiche et « échalotes » d'une autre : un seul produit.
const sansDoublon = (lignes) => {
  const vus = new Map();
  lignes.forEach(l => { const cle = cleSouple(l.nom); if (!vus.has(cle)) vus.set(cle, l); });
  return [...vus.values()];
};

// Par rayon : chaque produit une seule fois, quel que soit le nombre de plats.
export function produitsParRayon(groupes) {
  const rayons = new Map();
  sansDoublon((groupes || []).flatMap(lignesDe).filter(l => !l.preparation)).forEach(l => {
    if (!rayons.has(l.rayon)) rayons.set(l.rayon, []);
    rayons.get(l.rayon).push(enProduit(l));
  });
  return [...rayons.keys()].sort(trierRayons).map(rayon => ({
    id: rayon, titre: rayon, produits: rayons.get(rayon).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
  }));
}

// La seconde partie de l'écran : les produits de toutes les autres cartes, par
// rayon. Un produit que la première partie montre déjà n'y revient pas : une
// seule touche par produit à l'écran.
export function produitsDesAutres(groupesAutres, groupesMontres) {
  const montres = new Set((groupesMontres || []).flatMap(lignesDe).filter(l => !l.preparation).map(l => cleSouple(l.nom)));
  return produitsParRayon(groupesAutres)
    .map(r => ({ ...r, produits: r.produits.filter(p => !montres.has(cleSouple(p.nom))) }))
    .filter(r => r.produits.length > 0);
}

// Par plat, dans l'ordre de la carte et par catégorie. Les plats sans fiche (les
// bouteilles d'une carte des vins) se commandent tels quels : ils tiennent dans
// un seul bloc par catégorie, déjà ouvert.
export function platsParCategorie(groupes) {
  const categories = [];
  (groupes || []).forEach(g => {
    let c = categories[categories.length - 1];
    if (!c || c.titre !== g.categorie) { c = { id: `${categories.length}:${g.categorie}`, titre: g.categorie, blocs: [] }; categories.push(c); }
    const lignes = sansDoublon(lignesDe(g));
    const produits = lignes.filter(l => !l.preparation).map(enProduit);
    const dernier = c.blocs[c.blocs.length - 1];
    if (g.sansFiche && dernier?.sansFiche) { dernier.produits.push(...produits); return; }
    c.blocs.push({
      id: g.id, titre: g.sansFiche ? '' : g.titre, sansFiche: g.sansFiche, produits,
      preparations: lignes.filter(l => l.preparation).map(l => l.nom),
    });
  });
  return categories;
}

const poserDans = (connus) => (p) => {
  const cle = cleSouple(p.nom);
  if (cle && !connus.has(cle)) connus.set(cle, p);
};

// Tous les produits que la maison connaît : Map(écriture souple -> produit).
// Le premier trouvé donne son nom : les cartes, les fonds de cuisine, puis le
// catalogue.
export function produitsConnus({ groupes = [], catalogue = [] }) {
  const connus = new Map();
  const poser = poserDans(connus);
  [...groupes, ...besoinsFondsDeCuisine().groupes].flatMap(lignesDe).filter(l => !l.preparation).forEach(l => poser(enProduit(l)));
  catalogue.forEach(p => { if (p?.nom) poser({ cle: cleProduit(p.nom), nom: p.nom.trim(), rayon: classerProduit(p.nom, null, p.categorie), manuel: false }); });
  return connus;
}

// Et ceux des commandes d'avant, ajoutés à la main compris. À part : les lignes
// changent à chaque toucher, les cartes presque jamais.
export function avecLignes(connus, lignes) {
  const tous = new Map(connus);
  const poser = poserDans(tous);
  lignes.forEach(l => poser(produitDe(l)));
  return tous;
}

export const trouverDans = (connus) => (nom) => connus.get(cleSouple(nom)) || produitEcrit(nom);
