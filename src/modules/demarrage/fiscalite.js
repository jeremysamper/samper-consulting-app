import { tauxEnVigueur } from '../groupes/devis/tauxTva.js';
import { centimes, tvaComprise } from '../caisse/tva.js';

// ─────────────────────────────────────────────────────────────────────────────
// TVA et taxes de l'établissement (22.12.2026), la part pure.
//
// Rien n'est inventé : un taux vient du référentiel daté (table tva_taux) ou
// de la main de la personne, avec sa date. Un taux inconnu reste inconnu, il
// ne vaut jamais zéro. Chaque pays garde ses propres lignes : changer de pays
// ne reporte rien.
//
//   { v, parPays: { CH: { statut, taux: { sur_place: { taux, depuis, code } }, taxes: [...] } } }
//
// Ce bloc est une fiche de référence. Les calculs restent où ils sont : la
// caisse applique ses catégories et la base fige le taux à l'encaissement, un
// devis garde son taux, une note de séjour garde ses lignes. Seuls les montants
// de « Tarifs et taxes » de l'hôtel peuvent être reportés, sur demande.
// ─────────────────────────────────────────────────────────────────────────────

export const VERSION_FISCALITE = 1;
export const STATUTS_TVA = [
  { id: 'assujetti', label: 'Assujetti' },
  { id: 'non_assujetti', label: 'Non assujetti' },
  { id: 'a_verifier', label: 'À vérifier' },
];
export const PRESTATIONS = [
  { id: 'sur_place', label: 'Repas sur place' },
  { id: 'emporter', label: 'Vente à emporter' },
  { id: 'alcool', label: 'Boissons alcoolisées' },
  { id: 'hebergement', label: 'Hébergement' },
];
// Le code du référentiel pour chaque prestation, pays par pays. Un pays absent
// n'a pas de proposition : la personne saisit ses taux.
const CODES = {
  CH: { sur_place: 'CH-NORMAL', emporter: 'CH-REDUIT', alcool: 'CH-NORMAL', hebergement: 'CH-HEBERGEMENT' },
};
export const paysAvecReferentiel = (pays) => Boolean(CODES[pays]);

export const UNITES_TAXE = [
  { id: 'personne_nuit', label: 'par personne et par nuit' },
  { id: 'chambre_nuit', label: 'par chambre et par nuit' },
  { id: 'sejour', label: 'par séjour' },
  { id: 'pourcent', label: '% du prix de la nuit' },
];
export const GENRES_TAXE = [
  { id: 'sejour', label: 'Taxe de séjour' },
  { id: 'hebergement', label: "Taxe d'hébergement" },
  { id: 'autre', label: 'Autre taxe' },
];

export const fiscaliteVide = () => ({ v: VERSION_FISCALITE, parPays: {} });
export function lireFiscalite(valeur) {
  if (!valeur || typeof valeur !== 'object' || typeof valeur.parPays !== 'object' || !valeur.parPays) return fiscaliteVide();
  return { ...valeur, v: VERSION_FISCALITE };
}
export function volet(fiscalite, pays) {
  const v = lireFiscalite(fiscalite).parPays[pays] || {};
  return { statut: STATUTS_TVA.some((s) => s.id === v.statut) ? v.statut : 'a_verifier', taux: v.taux || {}, taxes: Array.isArray(v.taxes) ? v.taxes : [] };
}
export function changerVolet(fiscalite, pays, changement) {
  const f = lireFiscalite(fiscalite);
  return { ...f, parPays: { ...f.parPays, [pays]: { ...volet(f, pays), ...changement } } };
}

// Nombre saisi à la suisse ou à la française ; null si vide ou illisible.
export function nombreSaisi(texte) {
  const t = String(texte ?? '').trim().replace(/['’\s]/g, '').replace(',', '.');
  if (t === '' || !/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

export function tauxPropose(liste, pays, prestation, jour) {
  const code = CODES[pays]?.[prestation];
  const t = code ? tauxEnVigueur(liste, code, jour) : null;
  return t ? { taux: t.taux, depuis: t.valableDu, code: t.code } : null;
}

// L'état de chaque prestation au jour donné.
//   verifie   gardé, et d'accord avec le référentiel quand il en a un
//   propose   le référentiel propose, rien n'est encore gardé
//   a_revoir  gardé, mais le référentiel dit autre chose ce jour-là
//   inconnu   ni l'un ni l'autre : jamais 0 %
export function lignesTaux(fiscalite, pays, liste, jour) {
  const v = volet(fiscalite, pays);
  return PRESTATIONS.map((p) => {
    const garde = v.taux[p.id];
    const propose = tauxPropose(liste, pays, p.id, jour);
    const aGarde = garde && typeof garde.taux === 'number' && Number.isFinite(garde.taux);
    if (!aGarde) return { ...p, taux: propose?.taux ?? null, depuis: propose?.depuis || null, code: propose?.code || null, propose, etat: propose ? 'propose' : 'inconnu' };
    const ecart = Boolean(garde.code) && propose && propose.taux !== garde.taux;
    return { ...p, ...garde, propose, etat: ecart ? 'a_revoir' : 'verifie' };
  });
}
// Garder les taux proposés d'un coup ; ce qui est déjà saisi reste.
export function garderProposes(fiscalite, pays, liste, jour) {
  const taux = { ...volet(fiscalite, pays).taux };
  lignesTaux(fiscalite, pays, liste, jour).forEach((l) => {
    if (l.etat === 'propose' || l.etat === 'a_revoir') taux[l.id] = { taux: l.propose.taux, depuis: l.propose.depuis, code: l.propose.code };
  });
  return changerVolet(fiscalite, pays, { taux });
}

// Aperçu d'un prix TVA comprise, au centime, comme la caisse.
export const apercuTva = (ttc, taux) => (taux == null ? null : { ttc, taux, tva: tvaComprise(ttc, taux) });

// ── Taxes locales ───────────────────────────────────────────────────────────

export function taxeNeuve(genre = 'sejour', commune = '') {
  return { id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, genre, nom: GENRES_TAXE.find((g) => g.id === genre)?.label || '', commune, unite: 'personne_nuit', montant: null, montantEnfant: null, exonereAvant: null, reduitAvant: null, exemptions: '', depuis: '' };
}

// Ce que coûterait un séjour, taxe par taxe. Un montant inconnu donne une
// ligne inconnue et un total incomplet, jamais zéro.
export function apercuTaxes(taxes, { nuits = 1, chambres = 1, adultes = 2, enfants = 0, prixNuit = null } = {}) {
  let total = 0;
  let complet = true;
  const lignes = (taxes || []).map((t) => {
    let c = null;
    if (t.montant != null) {
      if (t.unite === 'personne_nuit') {
        const enfant = t.montantEnfant == null ? (t.reduitAvant || t.exonereAvant ? null : t.montant) : t.montantEnfant;
        c = enfants > 0 && enfant == null ? null : nuits * (adultes * centimes(t.montant) + enfants * centimes(enfant || 0));
      } else if (t.unite === 'chambre_nuit') c = nuits * chambres * centimes(t.montant);
      else if (t.unite === 'sejour') c = centimes(t.montant);
      else if (t.unite === 'pourcent') c = prixNuit == null ? null : Math.round((nuits * chambres * centimes(prixNuit) * t.montant) / 100);
    }
    if (c == null) complet = false; else total += c;
    return { id: t.id, nom: t.nom, montant: c == null ? null : c / 100 };
  });
  return { lignes, total: complet ? total / 100 : null };
}

// Report vers « Tarifs et taxes » de l'hôtel (hotel_reglages), qui calcule les
// notes de séjour. Rien que ce qui y a sa place : une taxe de séjour et une
// taxe d'hébergement par personne et par nuit, et le taux de l'hébergement. Le
// reste est rendu dans `ailleurs`, à saisir sur la note.
export function reportHotel(fiscalite, pays, actuel = null) {
  const v = volet(fiscalite, pays);
  const valeurs = {};
  const parNuit = (genre) => v.taxes.find((t) => t.genre === genre && t.unite === 'personne_nuit' && t.montant != null);
  const sejour = parNuit('sejour');
  const heberg = parNuit('hebergement');
  if (sejour) {
    if (sejour.commune) valeurs.commune = sejour.commune;
    valeurs.taxe_sejour_adulte = sejour.montant;
    if (sejour.montantEnfant != null) valeurs.taxe_sejour_enfant = sejour.montantEnfant;
    if (sejour.exonereAvant != null) valeurs.age_enfant_exonere = sejour.exonereAvant;
    if (sejour.reduitAvant != null) valeurs.age_enfant_reduit = sejour.reduitAvant;
  }
  if (heberg) valeurs.taxe_hebergement = heberg.montant;
  const tva = v.statut === 'assujetti' ? v.taux.hebergement?.taux : null;
  if (tva != null) valeurs.tva_taux = tva;
  const lu = { commune: actuel?.commune, taxe_sejour_adulte: actuel?.taxeSejourAdulte, taxe_sejour_enfant: actuel?.taxeSejourEnfant, age_enfant_exonere: actuel?.ageEnfantExonere, age_enfant_reduit: actuel?.ageEnfantReduit, taxe_hebergement: actuel?.taxeHebergement, tva_taux: actuel?.tvaTaux };
  const ecarts = Object.keys(valeurs).filter((cle) => !actuel || valeurs[cle] !== lu[cle]).map((cle) => ({ cle, avant: actuel ? lu[cle] : null, apres: valeurs[cle] }));
  const repris = new Set([sejour?.id, heberg?.id]);
  return { valeurs, ecarts, ailleurs: v.taxes.filter((t) => !repris.has(t.id)) };
}
