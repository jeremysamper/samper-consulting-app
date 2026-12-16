// Fenêtre de lecture des horaires du planning (lot E de l'audit du 09.12.2026).
// Le planning ne lit plus tous les horaires depuis le premier jour : il lit à
// partir de la date la plus ancienne dont un écran ou une fenêtre ouverte a
// besoin, et sans borne vers l'avenir. Fonctions pures, testées dans
// fenetreHoraires.test.mjs ; la lecture elle-même est dans useHorairesPlanning.js.
import { decaler, lundiDe } from './conformiteCcnt.js';

// Premier jour du mois d'une date ISO.
export const debutDuMois = (iso) => `${iso.slice(0, 8)}01`;

// La plus ancienne des dates ISO données (les vides sont ignorées), ou null.
export const plusAncienne = (...dates) => dates.reduce((a, b) => (b && (!a || b < a) ? b : a), null);

// Ce que les règles CCNT relisent avant une écriture qui commence le jour
// `iso` (infractionsCreees : analyse à partir du lundi de iso moins 8 jours,
// avec deux semaines de contexte avant).
export const contexteEcriture = (iso) => decaler(lundiDe(decaler(iso, -8)), -14);

// Ce que relisent les constats CCNT d'une période qui commence le jour `iso`
// (analyserEquipe : deux semaines de contexte avant le lundi du début).
export const contexteConstats = (iso) => decaler(lundiDe(iso), -14);

// Besoin des écrans du planning. La grille : sa semaine, le mois de la
// semaine (heures du mois) et, pour qui gère, le contexte des constats CCNT et
// des écritures. Le jour lu au téléphone, avec le même contexte. Le jour du
// pointage. L'accueil : aujourd'hui, la semaine en cours, le solde du mois.
// Les demandes de congé en attente : leurs jours (« À traiter » montre les
// services qu'elles touchent). Pour qui gère, le début des pointages à
// vérifier d'« À traiter » (verifierDepuis, lot D : 1er du mois précédent).
export function besoinPlanning({ semaine, jourMobile, jourPointage, aujourdhui, lundi, debutSolde, ecrit, demandes = [], verifierDepuis = null }) {
  return plusAncienne(
    semaine, debutDuMois(semaine), jourMobile, jourPointage, aujourdhui, lundi, debutSolde, ecrit && verifierDepuis,
    ecrit && contexteConstats(semaine), ecrit && contexteEcriture(semaine),
    ecrit && contexteConstats(jourMobile), ecrit && contexteEcriture(jourMobile),
    ...demandes.map((d) => d && d.dateDebut),
  );
}

// Semaines que « Reprendre la semaine du … » propose (semainesAReprendre,
// huit semaines avant la semaine affichée).
export const besoinReprendre = (semaine) => decaler(semaine, -7 * 8);
