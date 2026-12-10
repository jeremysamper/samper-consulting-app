// ─────────────────────────────────────────────────────────────────────────────
// Règles pures du lot B de l'inventaire (« Un comptage simple », 10.12.2026).
// Sans React ni service : chaque valeur vit ici une seule fois.
// ─────────────────────────────────────────────────────────────────────────────

import { estCompte } from './inventaireLignes.js';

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
