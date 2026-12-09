// ─────────────────────────────────────────────────────────────────────────────
// Lot A « Des chiffres justes » : les seuils que les écrans lisent, réunis ici
// (décisions D1 à D4 du brief du 09.12.2026). Ce sont des alertes, jamais des
// blocages : la personne lit le signal et décide.
//
// Les règles de la base (date posée au premier comptage, conversion des
// unités) ne sont pas ici : elles vivent dans la migration 20261209 et, pour
// leur copie du front, dans unitesInventaire.js.
// ─────────────────────────────────────────────────────────────────────────────

// D1 : un inventaire en cours, déjà compté en partie, propose la date du jour
// à son ouverture quand il date de plus de trois jours.
export const JOURS_AVANT_PROPOSITION_DATE = 3;

// D2 : une ligne est signalée quand sa valeur dépasse trois fois celle du
// dernier inventaire validé ET que l'écart dépasse CHF 50. Les deux au sens
// strict : trois fois pile, ou CHF 50 pile, ne signalent rien.
export const FACTEUR_VALEUR_INHABITUELLE = 3;
export const ECART_MIN_VALEUR_INHABITUELLE = 50;

// D3 : un produit nouveau, ou à CHF 0 au dernier inventaire validé, est
// signalé quand sa valeur dépasse 10 % du total de ce dernier inventaire.
export const PART_MAX_PRODUIT_NOUVEAU = 0.10;

// D4 : le total est signalé quand il s'écarte de plus de 30 % du dernier
// inventaire validé du même périmètre. 30 % pile ne signale rien.
export const ECART_MAX_TOTAL = 0.30;
