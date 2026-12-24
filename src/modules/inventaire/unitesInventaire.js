// ─────────────────────────────────────────────────────────────────────────────
// Règle des unités d'une ligne d'inventaire (lot A, A2), sans React.
//
// C'est la règle de la fonction inventaire_modifier_ligne de la base
// (migration 20261209), écrite une seule fois côté front : la fenêtre
// « Modifier le produit » la lit pour dire ce que deviennent la quantité et le
// prix, le miroir modifsLignes.js l'applique sur l'appareil, la démo la rejoue.
//
// Changer l'unité dans la même famille (kg et g, L et ml) convertit les
// quantités et le prix : la valeur de la ligne ne bouge pas. Changer de
// famille garde les quantités et vide le prix, sauf s'il est ressaisi.
// ─────────────────────────────────────────────────────────────────────────────

// Taille de chaque unité dans la plus petite de sa famille. Écriture exacte,
// casse comprise : « btl », « cs », « cc » et toute autre écriture sont seules.
const FAMILLES = {
  kg: ['masse', 1000], g: ['masse', 1],
  L: ['volume', 1000], l: ['volume', 1000], ml: ['volume', 1],
  pcs: ['piece', 1], pce: ['piece', 1],
};

// Ce que la base garde d'une quantité ou d'un prix convertis : douze
// décimales, zéros de fin retirés.
export const arrondi12 = (x) => Number(Number(x).toFixed(12));

export const familleUnite = (unite) => (FAMILLES[unite] ? FAMILLES[unite][0] : null);

// null : pas de conversion entre les deux unités (autre famille, ou unité
// hors des familles). Sinon [facteur des quantités, facteur du prix].
export function facteursUnite(avant, apres) {
  const a = FAMILLES[avant];
  const b = FAMILLES[apres];
  if (!a || !b || a[0] !== b[0]) return null;
  return [a[1] / b[1], b[1] / a[1]];
}

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);
const estObjet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Suite d'une « maj » qui touche l'unité. `avant` : la ligne d'avant la maj.
// `suite` : la même ligne, les clés de la maj déjà posées. `valeurs` : les
// clés de la maj (un prix donné avec l'unité est pris tel quel, dans la
// nouvelle unité). Rend la ligne, convertie ou non.
// Une ligne sans unité qui en reçoit une, ou qui perd la sienne, ne change pas.
export function convertirLigne(avant, suite, valeurs = {}) {
  const uniteAvant = avant?.unite || null;
  const uniteApres = suite?.unite || null;
  if (!uniteAvant || !uniteApres || uniteAvant === uniteApres) return suite;
  const prixDonne = 'prixUnit' in valeurs;
  const facteurs = facteursUnite(uniteAvant, uniteApres);
  if (!facteurs) return prixDonne ? suite : { ...suite, prixUnit: 0 };
  const [fq, fp] = facteurs;
  if (fq === 1) return suite;
  const ligne = { ...suite };
  ['stockReel', 'stockTheo', 'precedent'].forEach((cle) => {
    if (estNombre(ligne[cle])) ligne[cle] = arrondi12(ligne[cle] * fq);
  });
  if (estObjet(ligne.parZone)) {
    ligne.parZone = Object.fromEntries(Object.entries(ligne.parZone).map(([zone, v]) => (
      [zone, estObjet(v) && estNombre(v.q) ? { ...v, q: arrondi12(v.q * fq) } : v]
    )));
  }
  if (estObjet(ligne.precedentParZone)) {
    ligne.precedentParZone = Object.fromEntries(Object.entries(ligne.precedentParZone).map(([zone, v]) => (
      [zone, estNombre(v) ? arrondi12(v * fq) : v]
    )));
  }
  if (!prixDonne && estNombre(ligne.prixUnit)) ligne.prixUnit = arrondi12(ligne.prixUnit * fp);
  return ligne;
}

// Prix à envoyer avec un changement d'unité. Le front envoie toujours le prix
// avec l'unité (complément C7) : converti dans la même famille, ressaisi ou
// zéro dans une autre. `prixSaisi` : le prix tapé par la personne, ou null.
export function prixPourUnite(ligne, unite, prixSaisi = null) {
  const prixAvant = Number(ligne?.prixUnit) || 0;
  if (!ligne?.unite || !unite || ligne.unite === unite) return prixSaisi != null ? arrondi12(prixSaisi) : prixAvant;
  if (prixSaisi != null) return arrondi12(prixSaisi);
  const facteurs = facteursUnite(ligne.unite, unite);
  return facteurs ? arrondi12(prixAvant * facteurs[1]) : 0;
}

// Ce que la fenêtre dit avant d'enregistrer : la quantité et le prix d'avant,
// ceux d'après. `memeFamille` faux : la quantité reste, le prix est à ressaisir.
export function apercuChangementUnite(ligne, unite) {
  const uniteAvant = ligne?.unite || '';
  if (!uniteAvant || !unite || uniteAvant === unite) return null;
  const facteurs = facteursUnite(uniteAvant, unite);
  const compte = estNombre(ligne.stockReel);
  const prixAvant = Number(ligne.prixUnit) || 0;
  return {
    uniteAvant,
    uniteApres: unite,
    memeFamille: !!facteurs,
    quantiteAvant: compte ? ligne.stockReel : null,
    quantiteApres: compte ? (facteurs ? arrondi12(ligne.stockReel * facteurs[0]) : ligne.stockReel) : null,
    prixAvant,
    prixApres: facteurs ? arrondi12(prixAvant * facteurs[1]) : 0,
  };
}

// Complément C7 : la suite d'un changement d'unité selon la réponse de la base.
// Avec les règles du lot A (`regles` à 2 ou plus), la ligne rendue par la base
// est prise. Sans elles (base d'avant la migration), l'unité et le prix sont
// écrits sans que les quantités soient converties : dans la même famille, le
// front remet l'unité et le prix d'avant par une « maj » ; dans une autre
// famille, il n'y a rien à défaire (les quantités devaient rester).
// `avant` et `envoye` : { unite, prixUnit } d'avant le geste et envoyés.
export function suiteChangementUnite({ reponse, avant, envoye }) {
  if (!reponse || (reponse.status && reponse.status !== 'applied')) return { action: 'rien' };
  if (Number(reponse.regles) >= 2) return reponse.ligne ? { action: 'prendre', ligne: reponse.ligne } : { action: 'rien' };
  const facteurs = facteursUnite(avant?.unite, envoye?.unite);
  if (!facteurs || facteurs[0] === 1) return { action: 'rien' };
  return { action: 'remettre', valeurs: { unite: avant.unite, prixUnit: Number(avant.prixUnit) || 0 } };
}

// Phrase du complément C7, dite en ligne comme au rejeu de la file.
export const PHRASE_UNITE_REMISE = "Vous ne pouvez pas changer d’unité pour le moment. Nous avons rétabli l’unité précédente.";

// Écriture d'un nombre pour une phrase : douze décimales au plus, sans zéro
// de fin, sans notation scientifique.
export const ecrireNombre = (x) => {
  const n = arrondi12(x);
  if (!Number.isFinite(n)) return '';
  return n.toFixed(12).replace(/\.?0+$/, '');
};

// Écriture d'un prix : deux décimales au moins (24.00), plus quand le prix
// d'une petite unité en demande (0.024 le gramme).
export const ecrirePrix = (x) => {
  const n = arrondi12(x);
  if (!Number.isFinite(n)) return '';
  const centimes = arrondi12(n * 100);
  return Number.isInteger(centimes) ? n.toFixed(2) : ecrireNombre(n);
};
