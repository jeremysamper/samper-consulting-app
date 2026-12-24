// Déclencheur groupe_evenements_avant_maj imité par la démo
// (src/demo/fauxSupabase.js). Reflet de la fonction en base, migrations
// 20261028_groupes_droit_modifier, 20261202_groupes_menu_personnalise et
// 20261224_groupes_deroule :
// changer le contenu d'un groupe demande le droit Modifier des groupes, ce que
// la brigade doit relire repasse le groupe à « à lire », et l'état est
// horodaté par le serveur, jamais par l'appareil.
import { memeJson } from './gardesDevis.js';

// Tout ce qui n'est pas l'état de préparation (contenu_change, 20 colonnes).
export const COLONNES_CONTENU = [
  'date_evenement', 'heure', 'type_groupe', 'menu_numero', 'nom',
  'contact', 'nb_pax', 'allergenes_ids', 'allergies_note',
  'modifications', 'commentaires', 'annule',
  'choix', 'nb_vegetariens', 'nb_enfants', 'menu_personnalise',
  'occasion', 'menu_type', 'menu_type_numero', 'deroule',
];

// Ce que la brigade doit relire (a_relire, 17 colonnes). Le nom et le contact
// du client n'en font pas partie ; le menu ajusté au devis, si.
export const COLONNES_A_RELIRE = [
  'date_evenement', 'heure', 'type_groupe', 'menu_numero', 'nb_pax',
  'allergenes_ids', 'allergies_note', 'modifications', 'commentaires',
  'choix', 'nb_vegetariens', 'nb_enfants', 'menu_personnalise',
  'occasion', 'menu_type', 'menu_type_numero', 'deroule',
];

// Rôles par défaut de l'appel user_peut_gerer('groupes', ...) du déclencheur.
// La démo ne relit pas les cases Modifier de Rôles & accès.
export const ROLES_GERER_GROUPES = ['consultant', 'patron', 'resp_cuisine', 'hote', 'cuisinier'];

export const REFUS_GROUPES = "Pour gérer les groupes, demandez au patron ou au consultant le droit « Modifier » dans Rôles & accès.";
export const REFUS_ETABLISSEMENT = "Vous ne pouvez pas transférer un groupe vers un autre établissement.";

const ENTIERS = new Set(['menu_numero', 'menu_type_numero', 'nb_pax', 'nb_vegetariens', 'nb_enfants']);

// Valeur comparée comme la base la compare : une heure « 19:00 » vaut
// « 19:00:00 », un entier envoyé en texte vaut l'entier.
function valeur(colonne, v) {
  if (v === undefined || v === null || v === '') return null;
  if (colonne === 'heure') return /^\d{2}:\d{2}$/.test(String(v)) ? `${v}:00` : String(v);
  if (ENTIERS.has(colonne)) return Number(v);
  return v;
}

const change = (colonnes, nouvelle, ancienne) =>
  colonnes.some((c) => !memeJson(valeur(c, nouvelle?.[c]), valeur(c, ancienne?.[c])));

/**
 * Message du refus, ou null si la mise à jour passe.
 * @param {object} nouvelle  la ligne telle qu'elle serait écrite (ancienne + corps)
 * @param {object} ancienne  la ligne en base
 * @param {{ connecte: boolean, peutGerer: boolean }} session
 */
export function refusMajGroupe(nouvelle, ancienne, { connecte, peutGerer }) {
  if (!ancienne) return null;
  if (nouvelle?.etablissement_id !== ancienne.etablissement_id) return REFUS_ETABLISSEMENT;
  if (!change(COLONNES_CONTENU, nouvelle, ancienne)) return null;
  return connecte && !peutGerer ? REFUS_GROUPES : null;
}

/**
 * Pose sur la ligne ce que le déclencheur pose après une mise à jour acceptée.
 * @param {object} ligne  la ligne en mémoire, valeurs neuves déjà copiées (modifiée sur place)
 * @param {object} avant  la ligne avant la mise à jour
 * @param {{ uid: string|null, maintenant: string }} contexte
 */
export function poserEtatGroupe(ligne, avant, { uid, maintenant }) {
  const contenuChange = change(COLONNES_CONTENU, ligne, avant);
  // Rétablir un groupe annulé : la case ne revient pas verte.
  const aRelire = contenuChange
    && (change(COLONNES_A_RELIRE, ligne, avant) || (Boolean(avant.annule) && !ligne.annule));

  if (aRelire) {
    Object.assign(ligne, { statut: 'a_lire', lu_par: null, lu_at: null, pret_par: null, pret_at: null, modifie_at: maintenant });
  } else if (ligne.statut !== avant.statut) {
    const lu = avant.lu_at ? { lu_par: avant.lu_par ?? null, lu_at: avant.lu_at } : { lu_par: uid, lu_at: maintenant };
    if (ligne.statut === 'lu') Object.assign(ligne, lu, { pret_par: null, pret_at: null });
    else if (ligne.statut === 'pret') Object.assign(ligne, lu, { pret_par: uid, pret_at: maintenant });
    else Object.assign(ligne, { lu_par: null, lu_at: null, pret_par: null, pret_at: null });
  } else {
    // État inchangé : les horodatages ne sont pas modifiables à la main.
    Object.assign(ligne, { lu_par: avant.lu_par ?? null, lu_at: avant.lu_at ?? null, pret_par: avant.pret_par ?? null, pret_at: avant.pret_at ?? null });
  }

  // Colonnes système : jamais modifiables par une mise à jour.
  ligne.id = avant.id;
  ligne.created_by = avant.created_by ?? null;
  ligne.created_at = avant.created_at;
  if (!aRelire) ligne.modifie_at = avant.modifie_at ?? null;
  ligne.updated_at = maintenant;
  return ligne;
}
