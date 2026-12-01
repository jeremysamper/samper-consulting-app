// Gardes des devis de groupes imitées par la démo (src/demo/fauxSupabase.js).
// Reflet de groupe_devis_garde (migration 20261202_devis_moteur_tva) : un devis
// v2 (contenu non nul) ne voit pas ses lignes changer sans son contenu. Un
// ancien bundle, qui ne connaît que les lignes, reçoit ce refus.

export const REFUS_ANCIEN_BUNDLE = "Mettez l'app à jour pour modifier ce devis";

// Égalité au sens de jsonb : l'ordre des clés d'un objet ne compte pas,
// celui d'un tableau compte. Une valeur absente vaut NULL.
function canonique(v) {
  if (Array.isArray(v)) return v.map(canonique);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonique(v[k])]));
  }
  return v;
}

export function memeJson(a, b) {
  return JSON.stringify(canonique(a ?? null)) === JSON.stringify(canonique(b ?? null));
}

/**
 * Message du refus, ou null si l'écriture passe.
 * @param {object} nouvelle  la ligne telle qu'elle serait écrite (ancienne + corps)
 * @param {object|null} ancienne  la ligne en base, null à l'insertion
 */
export function refusDevisAncienBundle(nouvelle, ancienne) {
  if (!ancienne || ancienne.contenu == null) return null;
  if (memeJson(nouvelle?.lignes, ancienne.lignes)) return null;
  if (!memeJson(nouvelle?.contenu, ancienne.contenu)) return null;
  return REFUS_ANCIEN_BUNDLE;
}
