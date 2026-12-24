// ─────────────────────────────────────────────────────────────────────────────
// Heures pointées retenues (18.11.2026) : la seule mesure des heures pointées
// de l'app. Soldes, relevé CCNT, exports, Comptabilité et Statistiques la
// lisent toutes ; le pointage brut n'est jamais réécrit et reste affiché, le
// module Points lit toujours le brut.
//
// Règles (Réglages > Planning > Pointage, reglages_maison.pointage) :
//   avance      'pointee' : l'arrivée compte dès le pointage (calcul d'avant) ;
//               'prevue'  : une arrivée pointée avant l'heure prévue compte
//               dès l'heure prévue (jamais l'inverse : un retard reste) ;
//   arrondiMin  0, 5 ou 15 : arrivée et départ arrondis au plus proche, dans
//               les deux sens, donc juste en moyenne.
// Un départ clos d'office (clore_pointages_oublies, réglage clotureAutoH)
// compte comme un départ à l'heure de fin prévue ; closDOffice le signale à
// l'écran jusqu'au départ réel ou à la correction.
// Sans règle connue pour l'établissement (réglages pas encore lus, ou jamais
// touchés) : les défauts, soit le calcul d'avant à la minute près.
//
// Les règles de l'établissement sont retenues par useReglagesMaison à chaque
// lecture (retenirReglesPointage, utils/reglagesMaison.js) : un écran qui
// affiche des heures pointées monte ce hook, et se redessine quand elles
// arrivent. Pur, testé par pointageRegles.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

import { dureeMinutes } from './dureeHoraire.js';
import { reglesPointagePour } from '../../utils/reglagesMaison.js';

const enMinutes = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const versHeure = (min) => {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const arrondir = (min, pas) => (pas ? Math.round(min / pas) * pas : min);

// Départ posé par la clôture d'office, pas pointé (shifts.pointage_fin_auto).
export const LIBELLE_CLOS_D_OFFICE = "Départ non pointé. Horaire clos automatiquement.";
export const closDOffice = (s) => Boolean(s?.pointageFin && s?.pointageFinAuto === true);

// Arrivée et départ retenus d'un horaire pointé, ou null s'il manque un
// pointage. Une avance de plus de 6 h n'est pas une avance (horaire de nuit
// mal lu) : elle reste telle quelle.
export function bornesRetenues(s, regles = reglesPointagePour(s?.etablissementId)) {
  if (!s?.pointageDebut || !s?.pointageFin) return null;
  let debut = enMinutes(s.pointageDebut);
  let fin = enMinutes(s.pointageFin);
  if (debut == null || fin == null) return null;
  const prevu = enMinutes(s.debut);
  if (regles?.avance === 'prevue' && prevu != null && debut < prevu && prevu - debut <= 360) debut = prevu;
  debut = arrondir(debut, regles?.arrondiMin || 0);
  fin = arrondir(fin, regles?.arrondiMin || 0);
  return { debut: versHeure(debut), fin: versHeure(fin) };
}

// Heures pointées retenues, pause déduite ; null s'il manque un pointage.
// Valeur brute de l'horaire, pour l'affichage : un total, un solde ou un
// export ne la compte que si l'horaire est pointé en entier (pointeEnEntier).
export function heuresPointees(s, regles) {
  const b = bornesRetenues(s, regles === undefined ? reglesPointagePour(s?.etablissementId) : regles);
  if (!b) return null;
  const m = dureeMinutes(b.debut, b.fin, s.pause);
  return m == null ? null : m / 60;
}

// ── Pointage à vérifier (lot D de l'audit du planning, 16.12.2026) ──
// Un horaire qui a une arrivée et un départ pointés, et que la direction n'a
// pas gardé, est à vérifier quand :
//   - la durée pointée fait moins de 15 minutes ;
//   - ou l'arrivée ou le départ pointé s'écarte de plus de 2 heures de l'heure
//     prévue.
// Mesures brutes : les heures pointées telles quelles, sans arrondi ni règle
// d'avance ; la durée par dureeHoraire.js, sans la pause (une fin égale au
// début vaut 0) ; l'écart sur le cadran de 24 heures, au plus court, pour
// qu'un service après minuit ne se lise pas faux. Bornes strictes : 15 minutes
// tout juste et 2 heures tout juste ne marquent pas. Un horaire sans durée
// prévue (début égal à la fin, comme un pointage hors planning) n'a pas
// d'heure prévue : seule la règle des 15 minutes s'y applique. Un départ clos
// d'office se lit comme les autres.
// Effet : pointeEnEntier est le seul prédicat « pointé en entier » de l'app.
// Un horaire à vérifier se lit partout comme un horaire non pointé en entier :
// le solde compte le prévu, la Comptabilité le range dans les heures prévues
// non pointées, l'export et les pourboires ne comptent pas ses heures
// pointées. Les heures brutes restent affichées, et le module Points lit
// toujours le brut. Garder le pointage (fonction pointage_garder, qui pose
// pointage_garde_le) ou corriger une heure pointée (la base efface alors la
// garde) lève la marque.
export const SEUIL_POINTAGE_COURT_MIN = 15;
export const SEUIL_ECART_PREVU_MIN = 120;

// Écart de deux heures du jour (minutes), au plus court sur le cadran.
export const ecartCadran = (a, b) => {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
};

// Pointage gardé par la direction : lu sur l'heure de la garde, qui reste
// quand le compte qui a gardé disparaît (clé en on delete set null).
export const pointageGarde = (s) => Boolean(s?.pointageGardeLe);

// Raisons qui rendent un horaire à vérifier, dans l'ordre d'affichage ; []
// s'il ne l'est pas. Chaque raison : { type: 'court' } ou
// { type: 'arrivee' | 'depart', pointe: 'HH:MM', prevu: 'HH:MM' }.
export function raisonsAVerifier(s) {
  if (!s?.pointageDebut || !s?.pointageFin || pointageGarde(s)) return [];
  const arrivee = enMinutes(s.pointageDebut);
  const depart = enMinutes(s.pointageFin);
  if (arrivee == null || depart == null) return [];
  const raisons = [];
  if (dureeMinutes(s.pointageDebut, s.pointageFin, 0) < SEUIL_POINTAGE_COURT_MIN) raisons.push({ type: 'court' });
  const debut = enMinutes(s.debut);
  const fin = enMinutes(s.fin);
  if (debut != null && fin != null && debut !== fin) {
    if (ecartCadran(arrivee, debut) > SEUIL_ECART_PREVU_MIN) raisons.push({ type: 'arrivee', pointe: versHeure(arrivee), prevu: versHeure(debut) });
    if (ecartCadran(depart, fin) > SEUIL_ECART_PREVU_MIN) raisons.push({ type: 'depart', pointe: versHeure(depart), prevu: versHeure(fin) });
  }
  return raisons;
}

export const aVerifier = (s) => raisonsAVerifier(s).length > 0;

// Le seul prédicat « pointé en entier » : arrivée et départ pointés, et pas à
// vérifier. Soldes, Comptabilité, exports, Statistiques et pourboires de la
// caisse passent tous par lui.
export const pointeEnEntier = (s) => Boolean(s?.pointageDebut && s?.pointageFin) && !aVerifier(s);

// Horaires à vérifier d'une période [depuis, jusqua] (jours ISO inclus), du
// plus ancien au plus récent : la liste « À traiter » de qui gère le planning.
export const horairesAVerifier = (shifts, depuis, jusqua) => (shifts || [])
  .filter((s) => s?.date && s.date >= depuis && s.date <= jusqua && aVerifier(s))
  .sort((a, b) => a.date.localeCompare(b.date) || (a.debut || '').localeCompare(b.debut || ''));

// Période de cette liste pour le jour ISO `aujourdhui` : du 1er du mois
// précédent à hier.
export function periodeAVerifier(aujourdhui) {
  const [a, m, j] = String(aujourdhui).split('-').map(Number);
  const iso = (d) => d.toISOString().slice(0, 10);
  return { depuis: iso(new Date(Date.UTC(a, m - 2, 1))), jusqua: iso(new Date(Date.UTC(a, m - 1, j - 1))) };
}
