// ─────────────────────────────────────────────────────────────────────────────
// Contrôle d'un inventaire avant sa validation (lot A, A3), sans React.
//
// « Terminer le comptage » ouvre un écran qui dit ce qui mérite un regard :
// les produits pas comptés (enregistrés à zéro), les produits comptés sans
// prix (ils comptent pour CHF 0), les lignes à la valeur inhabituelle, et le
// total comparé au dernier inventaire validé du même périmètre.
// Un signal avertit, il ne bloque jamais (D5). Seuils : reglesLotA.js.
// ─────────────────────────────────────────────────────────────────────────────

import { cleProduit, estCompte } from './inventaireLignes.js';
import {
  FACTEUR_VALEUR_INHABITUELLE, ECART_MIN_VALEUR_INHABITUELLE, PART_MAX_PRODUIT_NOUVEAU, ECART_MAX_TOTAL,
} from './reglesLotA.js';

// Tout se compare en centimes entiers : « trois fois pile » et « CHF 50 pile »
// doivent rester sous le seuil, ce qu'un calcul en décimales ne garantit pas.
// Un seuil en part (0.30) lu en pour cent entier (30) : le calcul reste en entiers.
const pourCent = (part) => Math.round(part * 100);

// La valeur d'une ligne est celle que l'écran affiche (recalcInventaire) :
// quantité fois prix, au centime.
const valeurLigne = (l) => (estCompte(l)
  ? Math.round(Number(((Number(l.stockReel) || 0) * (Number(l.prixUnit) || 0)).toFixed(2)) * 100)
  : 0);

// `inventaire` : l'inventaire à valider. `reference` : le dernier inventaire
// validé du même périmètre, ou null s'il n'y en a pas.
export function controleValidation({ inventaire, reference = null }) {
  const lignes = inventaire?.lignes || [];
  const nonComptes = lignes.filter((l) => !estCompte(l)).map((l) => ({ id: l.id, produit: l.produit }));
  // Un produit compté à zéro n'a pas besoin de prix : il ne change pas le total.
  const sansPrix = lignes
    .filter((l) => estCompte(l) && Number(l.stockReel) > 0 && !(Number(l.prixUnit) > 0))
    .map((l) => ({ id: l.id, produit: l.produit, quantite: Number(l.stockReel), unite: l.unite || '' }));
  const totalC = lignes.reduce((s, l) => s + valeurLigne(l), 0);

  if (!reference) {
    return { nonComptes, sansPrix, signalees: [], total: totalC / 100, reference: null, totalReference: null, ecart: null, ecartPct: null, totalSignale: false };
  }

  // Valeur de chaque produit au dernier inventaire validé, par nom.
  const avant = new Map();
  (reference.lignes || []).forEach((l) => {
    const cle = cleProduit(l.produit);
    avant.set(cle, (avant.get(cle) || 0) + valeurLigne(l));
  });
  const refC = (reference.lignes || []).reduce((s, l) => s + valeurLigne(l), 0);

  const signalees = [];
  lignes.forEach((l) => {
    const v = valeurLigne(l);
    if (v <= 0) return;
    const a = avant.get(cleProduit(l.produit)) || 0;
    const base = { id: l.id, produit: l.produit, valeur: v / 100, valeurAvant: a / 100 };
    if (a > 0) {
      // D2 : plus de trois fois la valeur d'avant, et plus de CHF 50 d'écart.
      if (v > FACTEUR_VALEUR_INHABITUELLE * a && (v - a) > ECART_MIN_VALEUR_INHABITUELLE * 100) signalees.push({ ...base, motif: 'hausse' });
    } else if (refC > 0 && v * 100 > pourCent(PART_MAX_PRODUIT_NOUVEAU) * refC) {
      // D3 : produit nouveau, ou à CHF 0 la dernière fois, qui pèse plus de 10 % du total d'avant.
      signalees.push({ ...base, motif: 'nouveau' });
    }
  });

  const ecartC = totalC - refC;
  return {
    nonComptes,
    sansPrix,
    signalees,
    total: totalC / 100,
    reference: { id: reference.id, date: reference.date },
    totalReference: refC / 100,
    ecart: ecartC / 100,
    // Sans total de référence, un pourcentage n'a pas de sens : il n'est pas inventé.
    ecartPct: refC > 0 ? (ecartC * 100) / refC : null,
    // D4 : plus de 30 % d'écart, dans un sens ou dans l'autre.
    totalSignale: refC > 0 && Math.abs(ecartC) * 100 > pourCent(ECART_MAX_TOTAL) * refC,
  };
}
