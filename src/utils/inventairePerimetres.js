// ─────────────────────────────────────────────────────────────────────────────
// PÉRIMÈTRES D'INVENTAIRE
//
// Un établissement tient plusieurs inventaires en parallèle : la cuisine compte
// son économat une fois par mois, le bar ses bouteilles chaque semaine, le
// matériel une fois par trimestre. Chaque inventaire porte donc un périmètre
// (colonne `inventaires.nom`, migration 20260810).
//
// Source unique de la règle de repli : tant que la migration n'est pas
// appliquée - ou pour les lignes créées par un bundle antérieur - `nom` est
// vide et l'inventaire appartient au périmètre « Général ».
// ─────────────────────────────────────────────────────────────────────────────

export const PERIMETRE_DEFAUT = 'Général';

// Proposés à la création, librement remplaçables : chaque maison a son
// découpage (une brasserie sépare cave et bar, un hôtel ajoute le room service).
export const PERIMETRES_SUGGERES = [
  'Cuisine',
  'Boissons',
  'Cave',
  'Économat sec',
  'Surgelés',
  'Matériel',
  'Consommables',
];

/** Périmètre d'un inventaire, replié sur « Général » si non renseigné. */
export const perimetreOf = (inv) => (inv?.nom || '').trim() || PERIMETRE_DEFAUT;

/**
 * Périmètres présents dans une liste d'inventaires, dédupliqués.
 * « Général » d'abord (c'est l'historique), le reste par ordre alphabétique.
 */
export const listePerimetres = (inventaires) => {
  const noms = Array.from(new Set((inventaires || []).map(perimetreOf)));
  return noms.sort((a, b) => {
    if (a === PERIMETRE_DEFAUT) return -1;
    if (b === PERIMETRE_DEFAUT) return 1;
    return a.localeCompare(b, 'fr');
  });
};

const estValide = (inv) => inv?.statut === 'validé';

// Instant de création d'un inventaire, pour départager deux dates égales.
// La colonne `created_at` d'abord ; à défaut l'identifiant, que l'app écrit
// « inv-<horodatage> ».
const instantCreation = (inv) => {
  const t = Date.parse(inv?.createdAt || inv?.created_at || '');
  if (Number.isFinite(t)) return t;
  const m = /(\d{10,})/.exec(String(inv?.id || ''));
  return m ? Number(m[1]) : 0;
};

// Vrai si `a` passe devant `b` : date la plus récente, puis, à date égale,
// le dernier créé (décision D11 du lot A).
const plusRecent = (a, b) => {
  const da = String(a.date || '');
  const db = String(b.date || '');
  if (da !== db) return da > db;
  return instantCreation(a) > instantCreation(b);
};

/**
 * Dernier inventaire VALIDÉ de chaque périmètre (lot A, A5) : le plus récent
 * par date et, à date égale, le dernier créé. C'est la photo du stock à un
 * instant t : additionner toute la liste compterait plusieurs fois le même
 * stock d'un mois sur l'autre. Un inventaire en cours n'y entre jamais : un
 * comptage commencé ce matin ferait tomber le stock de la maison à zéro.
 * Un périmètre sans inventaire validé est absent du résultat.
 */
export const derniersParPerimetre = (inventaires) => {
  const parPerimetre = new Map();
  (inventaires || []).filter(estValide).forEach(inv => {
    const cle = perimetreOf(inv);
    const courant = parPerimetre.get(cle);
    if (!courant || plusRecent(inv, courant)) {
      parPerimetre.set(cle, inv);
    }
  });
  return Array.from(parPerimetre.values());
};

/** Valeur de stock consolidée : somme du dernier inventaire validé de chaque périmètre. */
export const valeurStockConsolidee = (inventaires) =>
  derniersParPerimetre(inventaires).reduce((total, inv) => total + (Number(inv.valeurTotale ?? inv.valeur_totale) || 0), 0);

/**
 * Dernier inventaire validé d'un périmètre, hors l'inventaire `sauf`.
 * `avant` : ne garder que ceux qui précèdent cet inventaire (date, puis
 * création). Sert de référence au contrôle avant validation et à la
 * comparaison de l'écran des écarts. Rend null s'il n'y en a pas.
 */
export const dernierValideDuPerimetre = (inventaires, perimetre, { sauf = null, avant = null } = {}) => {
  let retenu = null;
  (inventaires || []).forEach((inv) => {
    if (!estValide(inv) || perimetreOf(inv) !== perimetre) return;
    if (sauf && inv.id === sauf) return;
    if (avant && !plusRecent(avant, inv)) return;
    if (!retenu || plusRecent(inv, retenu)) retenu = inv;
  });
  return retenu;
};
