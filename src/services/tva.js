// ─────────────────────────────────────────────────────────────────────────────
// Taux de TVA (table tva_taux, migration 20261202_devis_moteur_tva).
//
//   Taux datés, communs à tous les établissements, lus par tout compte
//   connecté et écrits par migration seulement. Un changement de taux est une
//   ligne de plus dans la table, aucun code.
//
//   listerTaux() rend la liste entière au format du moteur des devis :
//     { code, pays, libelle, taux, nature, valableDu, valableAu }
//   Le choix du taux à une date revient à tauxEnVigueur (fonction pure de
//   src/modules/groupes/devis/tauxTva.js), pas à ce service.
//
//   Lecture stricte : un échec rejette la promesse, et une liste vide aussi,
//   puisque la migration remplit la table. Jamais un [] qui ferait calculer un
//   devis sans taux (mémoire « lecture vide contre lecture en échec »).
//   Lectures en vol partagées, cache court ; une erreur n'est jamais gardée.
// ─────────────────────────────────────────────────────────────────────────────

export const TABLE_TAUX = 'tva_taux';
export const COLONNES_TAUX = 'code, pays, libelle, taux, nature, valable_du, valable_au';

// Les taux changent une fois en plusieurs années : cinq minutes suffisent à
// ne pas relire la table à chaque ouverture d'un devis.
export const DUREE_CACHE_TAUX_MS = 5 * 60 * 1000;

export function tauxDepuisLigne(r) {
  return Object.freeze({
    code: r.code,
    pays: r.pays,
    libelle: r.libelle,
    taux: Number(r.taux),
    nature: r.nature,
    valableDu: r.valable_du,
    valableAu: r.valable_au ?? null,
  });
}

function erreurTaux(message, code, cause) {
  return Object.assign(new Error(message), { code, cause });
}

/**
 * Fabrique la lecture des taux sur un client Supabase donné.
 * @param {() => Promise<object>|object} obtenirClient  rend le client supabase-js
 * @param {{ duree?: number, maintenant?: () => number }} [options]
 * @returns {(() => Promise<ReadonlyArray<object>>) & { oublier: () => void }}
 */
export function creerListerTaux(obtenirClient, { duree = DUREE_CACHE_TAUX_MS, maintenant = () => Date.now() } = {}) {
  let entree = null; // { ts, promesse }

  async function lire() {
    const client = await obtenirClient();
    const { data, error } = await client
      .from(TABLE_TAUX)
      .select(COLONNES_TAUX)
      .order('code')
      .order('valable_du');
    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) {
      throw erreurTaux('Les taux de TVA sont introuvables. Rechargez la page.', 'tva_vide');
    }
    return Object.freeze(data.map(tauxDepuisLigne));
  }

  function listerTaux() {
    if (entree && maintenant() - entree.ts < duree) return entree.promesse;
    const promesse = lire().catch((e) => {
      if (entree?.promesse === promesse) entree = null;
      throw e;
    });
    entree = { ts: maintenant(), promesse };
    return promesse;
  }
  listerTaux.oublier = () => { entree = null; };
  return listerTaux;
}

// Client de src/services/supabase.js, chargé au premier appel : ce fichier se
// teste sous node sans monter le client du navigateur.
export const listerTaux = creerListerTaux(() => import('./supabase.js').then((m) => m.supabase));
