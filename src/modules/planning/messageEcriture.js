// Refus d'une écriture du planning en phrase claire (lot P0-B-E3, suite c du
// Lead, 04.12.2026).
//
// Un verrou mortel (40P01) reste possible dans un cas étroit : une mise à jour
// directe d'un horaire que le moteur remplace au même moment, sous la garde de
// chevauchement. PostgreSQL annule alors l'une des deux instructions en
// entier : rien n'est écrit, rien n'est perdu. Le message brut (« deadlock
// detected ») ne dit rien à l'équipe, et la phrase générique de messageErreur
// ne dit pas que rien n'a été enregistré.
//
// Les autres refus suivent messageErreur : la garde de chevauchement lève un
// message déjà rédigé en français (23P01, « Cet horaire chevauche un autre
// horaire de la même personne. »), qui passe tel quel.
import { messageErreur } from '../../utils/messageErreur.js';

export const MESSAGE_CONCURRENCE = "Une autre modification du planning était en cours au même moment : rien n'a été enregistré. Relisez le planning puis réessayez.";

export function messageEcriturePlanning(err, parDefaut) {
  const code = err && typeof err === 'object' ? String(err.code ?? '') : '';
  if (code === '40P01') {
    console.error('[planning]', err);
    return MESSAGE_CONCURRENCE;
  }
  return messageErreur(err, 'planning', parDefaut);
}
