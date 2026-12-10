// ─────────────────────────────────────────────────────────────────────────────
// Règles pures du lot B de l'inventaire (« Un comptage simple », 10.12.2026).
// Sans React ni service : chaque valeur vit ici une seule fois.
// ─────────────────────────────────────────────────────────────────────────────

import { estCompte, cleProduit } from './inventaireLignes.js';
import { masseRecette, coutUnitaireRecette } from './produitsMaison.js';
import { arrondi12 } from './unitesInventaire.js';

// B5. Le dernier comptage d'une ligne : la quantité comptée à l'inventaire
// dont celui-ci est repris (`stockTheo`, que la conversion d'unité du lot A
// suit). Absent (null) quand la ligne ne vient d'aucun comptage : reprise
// d'un produit pas compté (`precedent` posé à null), ou ligne née du
// catalogue, d'un nom tapé ou d'une fiche (pas de `precedent`, `stockTheo`
// à 0). « Dernier comptage : 0 » serait faux pour elles : il s'écrit « - ».
export const dernierComptage = (ligne) => {
  if (!ligne) return null;
  if (ligne.precedent != null) {
    const theo = Number(ligne.stockTheo);
    return Number.isFinite(theo) ? theo : Number(ligne.precedent);
  }
  if ('precedent' in ligne) return null;
  const theo = Number(ligne.stockTheo);
  return Number.isFinite(theo) && theo !== 0 ? theo : null;
};

// Différence entre la quantité comptée et le dernier comptage, en quantité
// et en CHF. null tant que la ligne n'est pas comptée ou qu'elle n'a pas de
// dernier comptage.
export const difference = (ligne) => {
  if (!estCompte(ligne) || dernierComptage(ligne) == null) return null;
  return { quantite: Number(ligne.ecart) || 0, valeur: Number(ligne.ecartValeur) || 0 };
};

// Synthèse des différences d'un inventaire : produits en baisse, en hausse,
// sans changement, et leur valeur. Seules les lignes qui ont une différence
// comptent.
export const syntheseDifferences = (lignes) => {
  const s = { baisse: 0, hausse: 0, egal: 0, avecDifference: 0, valeurBaisse: 0, valeurHausse: 0 };
  (lignes || []).forEach((l) => {
    const d = difference(l);
    if (!d) return;
    s.avecDifference += 1;
    if (d.quantite < 0) s.baisse += 1;
    else if (d.quantite > 0) s.hausse += 1;
    else s.egal += 1;
    if (d.valeur < 0) s.valeurBaisse += d.valeur;
    else if (d.valeur > 0) s.valeurHausse += d.valeur;
  });
  s.valeurBaisse = +s.valeurBaisse.toFixed(2);
  s.valeurHausse = +s.valeurHausse.toFixed(2);
  return s;
};

// B3 (L-7). Produits à zéro aux deux derniers inventaires validés du
// périmètre : présents dans les deux (même produit par cleProduit), à zéro ou
// non comptés dans les deux. Rend les lignes de lignesSource concernées. Moins
// de deux inventaires validés : rien. Un inventaire en cours passé dans la
// liste est ignoré : la règle ne lit que les validés.
const quantitesParProduit = (inventaire) => {
  const m = new Map();
  (inventaire?.lignes || []).forEach((l) => {
    const cle = cleProduit(l?.produit);
    if (!cle) return;
    const q = estCompte(l) ? Number(l.stockReel) || 0 : 0;
    m.set(cle, (m.get(cle) || 0) + Math.abs(q));
  });
  return m;
};
export const aZeroDeuxFois = (lignesSource, inventairesValidesDuPerimetre) => {
  const valides = (inventairesValidesDuPerimetre || [])
    .filter((i) => i && i.statut === 'validé')
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  if (valides.length < 2) return [];
  const [dernier, avant] = valides.map(quantitesParProduit);
  return (lignesSource || []).filter((l) => {
    const cle = cleProduit(l?.produit);
    return !!cle && dernier.get(cle) === 0 && avant.get(cle) === 0;
  });
};

// B4 (L-9). Une préparation maison comptée au poids (kg, g, L, ml) passe en
// pièces, une pièce par portion de la fiche. Le dernier comptage est converti
// par le poids d'une pièce (poids de la fiche divisé par ses portions, à 1 kg
// par litre comme masseRecette), arrondi à une décimale ; le prix devient le
// coût d'une portion, à 12 décimales (sans coût chiffrable, le prix au poids
// ramené à la pièce). Rend null quand la conversion n'est pas
// sûre : fiche absente, poids ou portions inconnus, ligne déjà à la pièce.
const GRAMMES_LIGNE = { kg: 1000, g: 1, l: 1000, dl: 100, cl: 10, ml: 1 };
const uneDecimale = (x) => Math.round(Number(x) * 10) / 10;
export const enPieces = (ligne, recette, refs) => {
  if (!ligne || !recette) return null;
  const parUnite = GRAMMES_LIGNE[String(ligne.unite || '').toLowerCase()];
  if (!parUnite) return null;
  const portions = Number(recette.portions) || 0;
  const { grammes } = masseRecette(recette);
  if (portions <= 0 || !(grammes > 0)) return null;
  const grammesPiece = grammes / portions;
  const versPieces = (q) => uneDecimale((Number(q) || 0) * parUnite / grammesPiece);
  const { prix } = coutUnitaireRecette(recette, 'pcs', refs);
  const prixPiece = prix > 0 ? prix : (Number(ligne.prixUnit) || 0) * grammesPiece / parUnite;
  const converti = {
    ...ligne,
    unite: 'pcs',
    stockTheo: versPieces(ligne.stockTheo),
    prixUnit: arrondi12(prixPiece),
  };
  if (ligne.precedent != null) converti.precedent = versPieces(ligne.precedent);
  if (ligne.stockReel != null) converti.stockReel = versPieces(ligne.stockReel);
  if (ligne.precedentParZone) {
    converti.precedentParZone = Object.fromEntries(Object.entries(ligne.precedentParZone).map(([z, q]) => [z, versPieces(q)]));
  }
  return converti;
};

// B1. La zone à proposer à la fin d'une zone : la suivante dans l'ordre du
// tour (avancementZones : zones principales, autres, « Sans zone » en
// dernier) qui reste à compter, sinon la première qui reste avant elle. Null
// quand tout est compté.
export const zoneSuivante = (avancement, zone) => {
  const liste = (avancement || []).filter((a) => a && a.total > 0);
  const i = liste.findIndex((a) => a.zone === zone);
  const ordre = i < 0 ? liste : [...liste.slice(i + 1), ...liste.slice(0, i)];
  return ordre.find((a) => a.comptes < a.total) || null;
};
