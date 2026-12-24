import { matchIngredient } from '../../../services/recipeProductMatching.js';
import { applyProductToIngredient, convertPrix } from '../../../services/prixResolution.js';
import { convertFactor } from '../../consultant-tools/ConsultantTools.constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// Gestes d'une ligne d'ingrédient dans l'éditeur de fiches : nom, produit,
// unité. Fonctions pures, sans écran, pour qu'un prix ne change jamais d'unité
// ni de produit sans qu'un essai le voie (lignesLogic.test.mjs).
//
// `memoire` (Map, ligne -> { prix, unite, ancien }) vit le temps d'une séance
// d'édition. Elle garde le prix que la ligne portait avant un lien ou une unité
// qui ne se convertit pas, avec son unité. `ancien` : ce prix venait d'un produit
// lié avant, il ne vaut rien pour un autre. Sous la clé `unite:<ligne>`, le prix
// d'une ligne liée que son produit ne donne pas (supprimé, ou d'une autre unité).
// ─────────────────────────────────────────────────────────────────────────────

const nombre = (v) => Number(v) || 0;

const retenir = (ligne, memoire, ancien = null) =>
  memoire.set(ligne.id, { prix: nombre(ligne.prixUnit), unite: ligne.unite, ancien });

// Le prix d'avant le lien, dans l'unité d'aujourd'hui ; rien si la ligne était
// déjà liée à l'ouverture (elle garde alors son prix de repli).
function prixRendu(ligne, memoire) {
  const garde = memoire.get(ligne.id);
  if (!garde) return {};
  memoire.delete(ligne.id);
  return { prixUnit: convertPrix(garde.prix, garde.unite, ligne.unite) ?? 0 };
}

const produitDe = (ligne, catalogue) => (catalogue || []).find(p => p.id === ligne.produitId) || null;

// Prix saisi à la main dans le Chiffrage : le produit lié ne se convertit pas
// dans l'unité de la ligne, il n'a donc pas pu donner ce prix.
function prixALaMain(ligne, catalogue) {
  const produit = produitDe(ligne, catalogue);
  return !!produit && convertFactor(produit.uniteRef || 'g', ligne.unite) === null;
}

// Une ligne neuve naît en « g » avant que rien ne soit écrit : elle prend l'unité
// d'un produit qui se compte ou se verse. Une quantité écrite garde la sienne.
function uniteLibre(ligne, produit) {
  const vierge = ligne.unite === 'g' && ligne.quantite != null && nombre(ligne.quantite) === 0;
  return vierge && convertFactor('g', produit.uniteRef || 'g') === null ? { ...ligne, unite: '' } : ligne;
}

export function poserProduit(ligne, produit, memoire, catalogue) {
  const garde = memoire.get(ligne.id);
  let base = uniteLibre(ligne, produit);
  if (ligne.produitId) {
    // Produit remplacé sous le même nom : un prix saisi à la main vaut encore.
    if (prixALaMain(ligne, catalogue)) base = { ...base, produitId: null };
  } else if (garde?.ancien) {
    base = { ...base, produitId: garde.ancien };
    memoire.delete(ligne.id);
  } else if (!garde || nombre(ligne.prixUnit) > 0) {
    retenir(ligne, memoire);
  }
  return applyProductToIngredient(base, produit);
}

export function delierLigne(ligne, memoire, catalogue) {
  const next = { ...ligne, produitId: null };
  if (memoire.has(ligne.id)) return { ...next, ...prixRendu(ligne, memoire) };
  if (ligne.produitId && !prixALaMain(ligne, catalogue)) retenir(ligne, memoire, ligne.produitId);
  return next;
}

// Un nom voisin d'un produit se propose, il ne se lie pas.
export function signalerDoute(ligne, catalogue) {
  const next = { ...ligne };
  delete next.needsReview;
  delete next.matchSuggestions;
  const r = matchIngredient(ligne.nom, catalogue);
  if (r.status === 'ambiguous') {
    next.needsReview = true;
    next.matchSuggestions = r.suggestions.map(s => ({ produitId: s.product.id, nom: s.product.nom, confidence: s.confidence }));
  }
  return next;
}

// Nom en cours de frappe : l'ancien lien tombe, aucun nouveau ne se pose.
export function renommerLigne(ligne, nom, memoire, catalogue) {
  const next = { ...ligne, nom, produitId: null };
  if (ligne.produitId) {
    if (memoire.has(ligne.id)) Object.assign(next, prixRendu(ligne, memoire));
    else retenir(ligne, memoire, ligne.produitId);
  }
  return signalerDoute(next, catalogue);
}

// Le produit du même nom que la ligne se lie. Rend { ligne, produit } ou null.
export function lierParNom(ligne, memoire, catalogue) {
  if (!ligne || ligne.produitId) return null;
  const unite = nombre(ligne.quantite) ? ligne.unite : '';
  const r = matchIngredient(ligne.nom, catalogue, { unite });
  if (r.status !== 'matched') return null;
  return { ligne: poserProduit(ligne, r.product, memoire, catalogue), produit: r.product };
}

// Sortie du champ du nom ; `entree` : { nom, produitId, retape } relevés en y
// entrant, `retape` posé dès que le nom a bougé. Un nom changé cherche son
// produit. Un nom retapé à l'identique aussi, et retrouve celui qu'il avait si
// c'est le même nom, ou si le catalogue n'a pas mieux. Un nom intact ne lie rien :
// une ligne déliée exprès ne se relie pas en passant dessus.
export function finirNom(ligne, entree, memoire, catalogue) {
  if (!ligne || !entree || ligne.produitId) return null;
  const memeNom = ligne.nom === entree.nom;
  if (memeNom && !entree.produitId && !entree.retape) return null;
  const ancien = memeNom && entree.produitId ? produitDe(entree, catalogue) : null;
  const juste = !!ancien && matchIngredient(ligne.nom, [ancien]).status === 'matched';
  const lie = juste ? null : lierParNom(ligne, memoire, catalogue);
  return lie || (ancien ? { ligne: poserProduit(ligne, ancien, memoire, catalogue), produit: ancien } : null);
}

// Changer d'unité convertit la quantité, et le prix de repli en sens inverse
// (grandeur par unité). Quand rien ne se convertit (pièces vers grammes), la
// quantité reste et l'ancien prix tombe : 200 g ne coûtent pas 200 pièces. Il
// revient avec son unité.
export function changerUniteLigne(ligne, unite, memoire, catalogue) {
  const f = convertFactor(ligne.unite, unite);
  if (f === 1) return { ...ligne, unite };
  if (f !== null) {
    return {
      ...ligne,
      unite,
      quantite: Math.round(nombre(ligne.quantite) * f * 10000) / 10000,
      prixUnit: Math.round((nombre(ligne.prixUnit) / f) * 100000) / 100000,
    };
  }
  if (ligne.produitId) {
    const produit = produitDe(ligne, catalogue);
    const cle = `unite:${ligne.id}`;
    if (nombre(ligne.prixUnit) > 0 && (!produit || prixALaMain(ligne, catalogue))) {
      memoire.set(cle, { prix: nombre(ligne.prixUnit), unite: ligne.unite, produitId: ligne.produitId });
    }
    const saisi = memoire.get(cle);
    const rendu = saisi?.produitId === ligne.produitId ? convertPrix(saisi.prix, saisi.unite, unite) : null;
    const next = { ...ligne, unite, prixUnit: rendu ?? 0 };
    return produit ? applyProductToIngredient(next, produit) : next;
  }
  const garde = memoire.get(ligne.id);
  if (nombre(ligne.prixUnit) > 0) retenir(ligne, memoire, garde?.ancien);
  const rendu = garde ? convertPrix(garde.prix, garde.unite, unite) : null;
  return { ...ligne, unite, prixUnit: rendu ?? 0 };
}
