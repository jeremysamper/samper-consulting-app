// ─────────────────────────────────────────────────────────────────────────────
// Le prévu d'un côté, le pointé de l'autre : ce que chaque écran du Planning
// montre de l'un et de l'autre. Aucun calcul neuf : les heures pointées d'un
// jour ou d'une personne sont celles du solde et du relevé CCNT (heuresFaites),
// les heures prévues restent celles de la grille (calcHeures). Pur, testé par
// prevuPointe.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

import { closDOffice } from './pointageRegles.js';
import { heuresFaites } from './soldesHeures.js';

// Un horaire né d'un pointage hors planning : fin égale au début, donc aucune
// heure prévue à montrer (même lecture que servicesAPourvoir et dureeHoraire).
export const sansHorairePrevu = (s) => Boolean(s?.debut) && s.debut === s.fin;

// Où en est le pointage d'un horaire : null (rien de pointé), 'enPoste'
// (arrivée sans départ), 'clos' (départ posé d'office) ou 'pointe'.
export function etatPointage(s) {
  if (!s?.pointageDebut) return null;
  if (!s.pointageFin) return 'enPoste';
  return closDOffice(s) ? 'clos' : 'pointe';
}

// Heures pointées par valeur d'un champ ('userId' ou 'date') : { [valeur]: heures }.
// Seuls les horaires pointés en entier comptent, comme dans le solde. dates : les
// jours affichés ; l'écran garde en mémoire bien plus d'horaires qu'il n'en
// montre, un total sans cette borne les compterait tous.
export function heuresPointeesPar(champ, shifts, dates) {
  const jours = new Set(dates || []);
  const groupes = new Map();
  for (const s of shifts || []) {
    if (!s || !jours.has(s.date)) continue;
    groupes.set(s[champ], [...(groupes.get(s[champ]) || []), s]);
  }
  return Object.fromEntries([...groupes].map(([cle, liste]) => [cle, heuresFaites(liste)]));
}
