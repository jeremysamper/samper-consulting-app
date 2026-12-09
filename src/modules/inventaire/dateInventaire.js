// ─────────────────────────────────────────────────────────────────────────────
// Date d'un inventaire (lot A, A1), sans React.
//
// La date d'un inventaire est le jour du comptage. La base la pose elle-même
// à la première quantité d'un inventaire créé un autre jour (migration
// 20261209) : le front ne refait pas ce travail. Il reste au front à proposer
// la date du jour quand on rouvre un inventaire ancien déjà compté en partie
// (D1), et à laisser la personne la changer tant que rien n'est validé.
// ─────────────────────────────────────────────────────────────────────────────

import { dateCH, estCompte } from './inventaireLignes.js';
import { JOURS_AVANT_PROPOSITION_DATE } from './reglesLotA.js';

// Nombre de jours entre deux dates « aaaa-mm-jj » (b moins a). NaN si illisible.
export function joursEntre(a, b) {
  const lire = (d) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  };
  return Math.round((lire(b) - lire(a)) / 86400000);
}

// Complément C3 : quand une quantité fait poser la date par la base, la
// réponse la rend dans `datePosee`. La copie de l'appareil la prend : sans
// cela, la validation, qui récrit l'inventaire entier depuis l'appareil,
// remettrait l'ancienne date. Rend la date à prendre, ou null. Sans les règles
// du lot A dans la réponse (base d'avant la migration), rien n'est posé.
export function datePoseeDe(reponse) {
  if (!reponse || !(Number(reponse.regles) >= 2) || !reponse.datePosee) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(reponse.datePosee)) ? String(reponse.datePosee) : null;
}

// Complément C6 : la phrase dite quand la base a posé la date, en ligne comme
// au rejeu de la file.
export const phraseDatePosee = (date) => `La date de l'inventaire devient le ${dateCH(date)}, jour du premier comptage. Vous pouvez la changer.`;

// D1 : à l'ouverture d'un inventaire en cours, faut-il proposer la date du
// jour ? Oui s'il est déjà compté en partie et date de plus de trois jours.
// Un inventaire sans aucune quantité n'est pas concerné : la base pose sa date
// à la première quantité.
export function proposerDateDuJour(inventaire, aujourdhui) {
  if (!inventaire || inventaire.statut === 'validé' || !inventaire.date) return false;
  if (!(inventaire.lignes || []).some(estCompte)) return false;
  const jours = joursEntre(inventaire.date, aujourdhui);
  return Number.isFinite(jours) && jours > JOURS_AVANT_PROPOSITION_DATE;
}
