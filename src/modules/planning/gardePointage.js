// ─────────────────────────────────────────────────────────────────────────────
// Garder un pointage à vérifier (lot D de l'audit du planning, 16.12.2026).
//
// La direction garde le pointage tel quel par la fonction de base
// pointage_garder, appelée par le pont du pointage (legacySupabase.js,
// pointageGarder). Elle est réservée à qui peut modifier les horaires de la
// maison, refuse la propre ligne de l'appelant et un horaire sans arrivée ou
// sans départ, et note qui a gardé et quand (pointage_garde_par,
// pointage_garde_le). Un horaire déjà gardé est rendu tel quel. Tout
// changement d'heure d'arrivée ou de départ, par qui que ce soit, efface la
// garde (déclencheur de la base).
// Refus par message, dans l'ordre de la base : HORAIRE_INTROUVABLE,
// DROIT_REFUSE, PROPRE_POINTAGE, POINTAGE_INCOMPLET.
// ─────────────────────────────────────────────────────────────────────────────

import { dbService } from '../../services/dbService.js';
import { messageErreur } from '../../utils/messageErreur.js';

export const SUCCES_GARDE = 'Pointage gardé.';
export const PHRASE_PROPRE_POINTAGE = 'Une autre personne de la direction doit vérifier votre pointage.';
export const REFUS_GARDE = {
  HORAIRE_INTROUVABLE: "Cet horaire n’existe plus.",
  DROIT_REFUSE: "Votre profil ne vous permet pas de conserver ce pointage.",
  PROPRE_POINTAGE: PHRASE_PROPRE_POINTAGE,
  POINTAGE_INCOMPLET: "Ce pointage n’a pas encore d’arrivée et de départ.",
};

// Phrase d'un refus de la base ; une autre erreur (réseau, fonction absente)
// passe par messageErreur.
export function messageRefusGarde(err) {
  const texte = String(err?.message || '');
  const code = Object.keys(REFUS_GARDE).find((c) => texte.includes(c));
  return code ? REFUS_GARDE[code] : messageErreur(err, 'pointage');
}

// Garde un pointage. → { shift (forme du front), error (phrase) }
export async function garderPointage(shiftId) {
  const bridge = dbService.getBridge();
  if (!bridge?.db?.pointageGarder) return { shift: null, error: 'Nous n’arrivons pas à joindre la base de données pour le moment.' };
  try {
    const row = await bridge.db.pointageGarder(shiftId);
    return { shift: bridge.db.mapShiftFromDB(row), error: null };
  } catch (err) {
    return { shift: null, error: messageRefusGarde(err) };
  }
}
