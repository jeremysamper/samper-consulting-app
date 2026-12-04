// ─────────────────────────────────────────────────────────────────────────────
// Suppression d'horaires du Planning par le serveur (lot P0-B-E3, E3-05,
// étape 1). planning_supprimer (migration 20261204_planning_supprimer) efface
// tout ou rien, droits relus, sous verrou. Un horaire déjà effacé ou d'une
// autre maison est ignoré ; un horaire changé depuis sa lecture (majLe) fait
// refuser la demande, et rien n'est effacé.
//
// Sans la fonction en base (front livré avant la migration), rien n'est
// effacé et la raison est dite. Jamais de repli sur la suppression directe :
// l'étape 2 doit pouvoir la fermer sans casser ce front.
//
// `db` : le pont (bridge.db) ou un objet qui a planningSupprimer.
// ─────────────────────────────────────────────────────────────────────────────

export const MESSAGE_SUPPRESSION_INDISPONIBLE = 'La suppression est indisponible : la base n\'est pas encore à jour. Rien n\'a été supprimé.';

// Fonction absente de la base (PostgREST).
const estAbsente = (err) => Boolean(err) && (err.code === 'PGRST202' || err.code === '42883');

// Ce que le serveur reçoit : chaque horaire une fois, avec la version lue par
// l'écran.
export function demandeSuppression(horaires) {
  const vus = new Map();
  for (const h of horaires || []) {
    if (h && h.id && !vus.has(h.id)) vus.set(h.id, { id: h.id, maj: h.majLe || null });
  }
  return [...vus.values()];
}

// Rend { supprimes: [ids], ignores: n }. Une erreur garde le code stable de
// la base dans err.details (PLANNING_APERCU_PERIME, PLANNING_NON_AUTORISE…).
export async function supprimerHoraires(db, { etablissementId, horaires }) {
  const demande = demandeSuppression(horaires);
  if (!demande.length) return { supprimes: [], ignores: 0 };
  try {
    const r = await db.planningSupprimer({ etablissementId, horaires: demande });
    return { supprimes: Array.isArray(r?.supprimes) ? r.supprimes : [], ignores: Number(r?.ignores) || 0 };
  } catch (err) {
    if (estAbsente(err)) {
      throw Object.assign(new Error(MESSAGE_SUPPRESSION_INDISPONIBLE), { code: err.code, details: 'PLANNING_INDISPONIBLE', cause: err });
    }
    throw err;
  }
}
