import { punchOnlineOrQueue } from '../../services/offline/punchSync.js';
import { generateUuid } from '../../services/offline/offlineNet.js';
import { zurichClock } from '../../utils/zurichTime.js';
import { gesteDuJour } from './gestePointage.js';

// ─────────────────────────────────────────────────────────────────────────────
// Pointage du jour, partagé par le tableau de bord (« Mon service du jour ») et le
// module Planning (tuile « Pointer l'arrivée » / « Pointer le départ »).
//
// Arrivée sans horaire prévu : l'horaire du jour est créé au nom de
// l'équipier (RPC pointer_hors_planning), identifiant généré ici pour que la
// file hors-ligne et un double tap retombent sur le même horaire. L'appelant
// affiche l'horaire provisoire, puis le remplace par la réponse du serveur.
// ─────────────────────────────────────────────────────────────────────────────

// Ce que fait le pointage de la personne aujourd'hui (ses horaires du jour),
// par la règle de la carte (gestePointage.js) : le départ de l'horaire en
// cours, ou l'arrivée de l'horaire suivant une fois la bascule passée (avec
// `maintenant`, minutes du jour), sinon l'arrivée du prochain horaire non
// pointé, sinon une arrivée hors planning (aucun horaire, ou tous terminés).
// precedents : les horaires restés ouverts derrière le geste, dont le départ
// reste un geste secondaire.
export function pointageDuJour(shifts, maintenant = null) {
  const { principal, precedents } = gesteDuJour(shifts, maintenant);
  if (principal) return { action: principal.action, shift: principal.shift, precedents };
  return { action: 'horsPlanning', shift: null, termine: (shifts || []).length > 0, precedents };
}

export function horaireHorsPlanning({ etablissementId, userId, date }) {
  const heure = zurichClock();
  return {
    id: generateUuid(), etablissementId, userId, date,
    debut: heure, fin: heure, pointageDebut: heure, pointageFin: null, typeShift: 'simple', note: 'Pointage hors planning',
  };
}

export function envoyerHorsPlanning(bridge, horaire) {
  return punchOnlineOrQueue({
    call: () => bridge.db.pointerHorsPlanning(horaire.id, horaire.etablissementId),
    shiftId: horaire.id,
    type: 'arrivee',
    userId: horaire.userId || null,
    etablissementId: horaire.etablissementId,
    horsPlanning: true,
  });
}
