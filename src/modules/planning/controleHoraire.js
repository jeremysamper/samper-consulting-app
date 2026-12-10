// ─────────────────────────────────────────────────────────────────────────────
// Contrôle d'un horaire saisi dans la fenêtre « Un horaire » (Planning.jsx,
// saveShift), relu à chaque rendu de la fenêtre et rejoué à l'enregistrement.
//
// Règle :
//   - chevauchement : la règle de la saisie groupée et du glisser (chevauche,
//     planningModeles.js) ; deux créneaux de la même personne le même jour ne
//     se recouvrent pas, un service coupé reste permis ; l'horaire modifié ne
//     se compare pas à lui-même. Il est refusé ;
//   - absence acceptée de la personne ce jour-là : permise, mais dite avant
//     d'enregistrer, comme au glisser (regleDepot) ; l'horaire ira dans
//     « À pourvoir ». Un refus bloquerait la reprise d'un horaire à pourvoir,
//     qui passe par cette fenêtre.
// Pur, testé par controleHoraire.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

import { chevauche } from './planningModeles.js';
import { absenceDe } from '../../utils/absences.js';

export function controleHoraire({ horaire, existants, absences }) {
  if (!horaire?.userId || !horaire?.date || !horaire?.debut || !horaire?.fin) return { conflit: null, absence: null };
  const conflit = (existants || []).find((s) => (
    s.userId === horaire.userId
    && s.date === horaire.date
    && (!horaire.id || s.id !== horaire.id)
    && chevauche(s.debut, s.fin, horaire.debut, horaire.fin)
  )) || null;
  return { conflit, absence: absenceDe(absences, horaire.userId, horaire.date) };
}
