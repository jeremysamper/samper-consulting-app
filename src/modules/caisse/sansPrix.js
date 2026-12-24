// ─────────────────────────────────────────────────────────────────────────────
// Produits sans prix à la caisse. La base impose le prix du plat et vend à
// CHF 0 un plat dont le prix manque : rien ne l'arrête, donc l'écran le dit,
// sur la case, sur la ligne du ticket et avant d'encaisser. Un prix à zéro
// compte comme un prix manquant : c'est la valeur que l'app écrit quand le
// champ est vide. Aucun blocage : une boisson d'accueil se vend bien à 0.
// Fonctions pures (essais : sansPrix.test.mjs).
// ─────────────────────────────────────────────────────────────────────────────

import { prixAffiche } from '../../utils/formatsBoisson.js';

const positif = (v) => Number(v) > 0;

// Une case de la grille : le prix du plat, ou le plus petit de ses formats.
export const articleSansPrix = (article) => !positif(prixAffiche(article).prix);

// Une ligne du ticket. Offerte, remisée ou prise dans une formule, son zéro
// est voulu.
export const ligneSansPrix = (ligne) => Boolean(ligne)
  && !positif(ligne.prix_unitaire) && !ligne.offert && ligne.prix_origine == null && !ligne.formule_groupe;

// Combien d'articles du ticket comptent pour zéro.
export const nombreSansPrix = (lignes) => (lignes || [])
  .filter(ligneSansPrix).reduce((n, l) => n + (Number(l.quantite) || 0), 0);
