// ─────────────────────────────────────────────────────────────────────────────
// Passage d'une ligne de la table shifts (snake_case) à l'horaire de l'écran
// (camelCase), et retour. Pur, sans client : le pont (legacySupabase.js) et les
// tests de la base locale lisent et écrivent les horaires avec ces mêmes
// fonctions.
// ─────────────────────────────────────────────────────────────────────────────

export function horaireDepuisLigne(row) {
  if (!row) return null;
  return {
    id: row.id,
    etablissementId: row.etablissement_id,
    userId: row.user_id,
    date: row.date,
    debut: row.debut ? row.debut.slice(0, 5) : '',
    fin: row.fin ? row.fin.slice(0, 5) : '',
    pause: row.pause || 0,
    poste: row.poste || '',
    typeShift: row.type_shift || 'simple',
    statut: row.statut || 'confirmé',
    pointageDebut: row.pointage_debut ? row.pointage_debut.slice(0, 5) : null,
    pointageFin: row.pointage_fin ? row.pointage_fin.slice(0, 5) : null,
    // Départ clos d'office (clore_pointages_oublies) ; absent = false.
    pointageFinAuto: row.pointage_fin_auto === true,
    note: row.note || '',
    // Version de la ligne (updated_at) : le serveur refuse d'effacer un
    // horaire qui a changé depuis l'aperçu (planning_appliquer, P0-B-22).
    majLe: row.updated_at || null,
  };
}

// Ligne à insérer pour un horaire de l'écran ; `id` : celui de l'horaire, ou
// celui que le pont a fabriqué.
export const ligneDepuisHoraire = (shift, id) => ({
  id,
  etablissement_id: shift.etablissementId,
  user_id: shift.userId,
  date: shift.date,
  debut: shift.debut,
  fin: shift.fin,
  pause: shift.pause ?? 0,
  poste: shift.poste || null,
  type_shift: shift.typeShift || 'simple',
  statut: shift.statut || 'confirmé',
  pointage_debut: shift.pointageDebut || null,
  pointage_fin: shift.pointageFin || null,
  note: shift.note || null,
});
