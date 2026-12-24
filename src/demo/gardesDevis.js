// Gardes des devis de groupes imitées par la démo (src/demo/fauxSupabase.js).
// Reflet de groupe_devis_garde (migration 20261202_devis_moteur_tva) : un devis
// v2 (contenu non nul) ne voit pas ses lignes changer sans son contenu. Un
// ancien bundle, qui ne connaît que les lignes, reçoit ce refus.

export const REFUS_ANCIEN_BUNDLE = "Mettez Jouanet à jour pour modifier ce devis.";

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

// ── Lot 6a : mode de prix par document (migration 20261205_devis_prix_ht) ────
// Reflet de groupe_lignes_total(jsonb, text) et de ce que les deux gardes en
// font. Calcul exact en centimes (BigInt) sur le nombre tel que le JSON
// l'écrit, comme le numeric de la base : arrondi demi loin de zéro.
//   ttc : somme des round(quantite x prixUnitaire, 2) ;
//   ht  : par taux, base = somme des round(quantite x prixUnitaire, 2) des
//         lignes du taux, TVA = round(base x taux / 100, 2) sur cette somme ;
//         total = bases + TVA. Ligne sans tvaTaux numérique : refus 23514.
// Le total rendu est toujours le total TTC dû.

export const MODES_PRIX = ['ttc', 'ht'];
export const REFUS_TAUX_MANQUANT = 'Choisissez le taux de TVA pour continuer.';
export const REFUS_MODE_FACTURE = "La facture reprend le mode de prix de votre devis.";
// Messages des gardes quand le mode d'un document figé change.
export const REFUS_DEVIS_ACCEPTE = 'Votre devis a été accepté. Pour le modifier, rouvrez-le d’abord.';
export const REFUS_FACTURE_EMISE = "Cette facture a déjà été émise. Pour la corriger, annulez-la et émettez-en une autre.";
export const REFUS_FACTURE_ANNULEE = 'Cette facture est annulée. Vous ne pouvez plus la modifier.';

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);

// Fraction exacte n / d du nombre tel que JSON.stringify l'écrit.
function decimal(x) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(x));
  if (!m) return { n: 0n, d: 1n };
  const [, signe, ent, dec = '', exp = '0'] = m;
  let n = BigInt(ent + dec);
  let d = 10n ** BigInt(dec.length);
  const e = Number(exp);
  if (e > 0) n *= 10n ** BigInt(e);
  if (e < 0) d *= 10n ** BigInt(-e);
  return { n: signe ? -n : n, d };
}

// Arrondi demi loin de zéro de n / d (d > 0).
function arrondi(n, d) {
  const a = n < 0n ? -n : n;
  const q = (2n * a + d) / (2n * d);
  return n < 0n ? -q : q;
}

// round(quantite x prixUnitaire, 2) en centimes ; un champ qui n'est pas un
// nombre vaut 0, comme dans la base.
function brutCentimes(l) {
  const q = estNombre(l?.quantite) ? decimal(l.quantite) : { n: 0n, d: 1n };
  const p = estNombre(l?.prixUnitaire) ? decimal(l.prixUnitaire) : { n: 0n, d: 1n };
  return arrondi(q.n * p.n * 100n, q.d * p.d);
}

/**
 * Total TTC dû des lignes selon le mode, en francs. Lève comme la base :
 * 23514 pour une ligne sans taux en ht, 22023 pour un mode inconnu.
 */
export function totalLignesDemo(lignes, mode) {
  const liste = Array.isArray(lignes) ? lignes : [];
  let centimes = 0n;
  if (mode === 'ttc') {
    for (const l of liste) centimes += brutCentimes(l);
  } else if (mode === 'ht') {
    if (liste.some((l) => !estNombre(l?.tvaTaux))) {
      throw Object.assign(new Error(REFUS_TAUX_MANQUANT), { code: '23514' });
    }
    const parTaux = new Map();
    for (const l of liste) {
      const cle = String(l.tvaTaux);
      const b = parTaux.get(cle) || { taux: decimal(l.tvaTaux), base: 0n };
      b.base += brutCentimes(l);
      parTaux.set(cle, b);
    }
    for (const { taux, base } of parTaux.values()) centimes += base + arrondi(base * taux.n, taux.d * 100n);
  } else {
    throw Object.assign(new Error(`Mode de prix inconnu : ${mode ?? 'nul'}`), { code: '22023' });
  }
  return Number(centimes) / 100;
}

// Un document sans prix_mode (base de démo d'avant le lot 6a) est en TTC,
// comme le défaut de la colonne.
export const modePrix = (ligne) => ligne?.prix_mode ?? 'ttc';

// Le total de la garde, puis la contrainte de la colonne : refus ou null.
function refusTotal(nouvelle) {
  try {
    totalLignesDemo(nouvelle?.lignes, modePrix(nouvelle));
  } catch (e) {
    return { message: e.message, code: e.code };
  }
  return null;
}

/**
 * Refus de groupe_devis_garde lié au mode de prix, ou null.
 * Le mode d'un devis accepté (qui le reste) est figé avec son contenu.
 */
export function refusDevisPrix(type, nouvelle, ancienne) {
  if (type === 'UPDATE' && ancienne?.statut === 'accepte' && nouvelle?.statut === 'accepte'
      && modePrix(nouvelle) !== modePrix(ancienne)) {
    return { message: REFUS_DEVIS_ACCEPTE, code: '42501' };
  }
  return refusTotal(nouvelle);
}

/**
 * Refus de groupe_factures_garde lié au mode de prix, ou null.
 * @param {(id: string) => object|undefined} devisDe  lit un devis par son id
 */
export function refusFacturePrix(type, nouvelle, ancienne, devisDe) {
  if (type === 'UPDATE' && modePrix(nouvelle) !== modePrix(ancienne)) {
    if (ancienne?.statut === 'emise') return { message: REFUS_FACTURE_EMISE, code: '42501' };
    if (ancienne?.statut === 'annulee') return { message: REFUS_FACTURE_ANNULEE, code: '42501' };
  }
  const devisId = nouvelle?.devis_id;
  if (devisId != null && (type === 'INSERT' || devisId !== ancienne?.devis_id || modePrix(nouvelle) !== modePrix(ancienne))) {
    const devis = devisDe(devisId);
    if (devis && modePrix(devis) !== modePrix(nouvelle)) return { message: REFUS_MODE_FACTURE, code: '23514' };
  }
  // Le montant est recalculé à la création, en prévue et en émise.
  if (type === 'INSERT' || ancienne?.statut !== 'annulee') return refusTotal(nouvelle);
  return null;
}
