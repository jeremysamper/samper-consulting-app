import { addDays, isoDate, parseLocalDate } from '../../utils/dateHelpers.js';

// ─────────────────────────────────────────────────────────────────────────────
// Calculs et mots du Spa, sans React : noms, heures, durées, anniversaires,
// dates en toutes lettres, prix. Lus par le module (spaUi.jsx les relaie) et
// par la page publique de réservation (src/reservation/).
// ─────────────────────────────────────────────────────────────────────────────

export function nomClient(c) {
  if (!c) return 'Le client a été supprimé.';
  return [c.prenom, c.nom].filter(Boolean).join(' ') || 'Sans nom';
}

export function initiales(c) {
  const p = (c?.prenom || '').trim()[0] || '';
  const n = (c?.nom || '').trim()[0] || '';
  return (p + n).toUpperCase() || '?';
}

export function heureFin(debut, dureeMin) {
  if (!debut) return '';
  const [h, m] = debut.split(':').map(Number);
  const t = h * 60 + m + (Number(dureeMin) || 0);
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export const minutes = (hhmm) => {
  if (!hhmm) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export function dureeLisible(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

export function age(dateNaissance, aujourdhui) {
  if (!dateNaissance) return null;
  const [a, m, j] = dateNaissance.split('-').map(Number);
  const [ta, tm, tj] = aujourdhui.split('-').map(Number);
  let n = ta - a;
  if (tm < m || (tm === m && tj < j)) n -= 1;
  return n >= 0 && n < 130 ? n : null;
}

const bissextile = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

// Prochain anniversaire (aujourd'hui compris) et nombre de jours d'ici là.
// Un 29 février est fêté le 28 les années non bissextiles, comme le mailer.
export function prochainAnniversaire(dateNaissance, aujourdhui) {
  if (!dateNaissance) return null;
  const [, m, j] = dateNaissance.split('-').map(Number);
  const [ta] = aujourdhui.split('-').map(Number);
  for (const annee of [ta, ta + 1]) {
    const jour = m === 2 && j === 29 && !bissextile(annee) ? 28 : j;
    const iso = `${annee}-${String(m).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
    if (iso >= aujourdhui) {
      const jours = Math.round((parseLocalDate(iso) - parseLocalDate(aujourdhui)) / 86400000);
      return { date: iso, jours };
    }
  }
  return null;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
  'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export function dateLongue(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MOIS[m - 1]} ${y}`;
}
export function jourMois(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MOIS[m - 1]}`;
}
export function jourComplet(iso) {
  if (!iso) return '';
  const d = parseLocalDate(iso);
  return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]}`;
}

export const decalerJour = (iso, n) => isoDate(addDays(parseLocalDate(iso), n));

export function formatPrix(prix) {
  if (prix === null || prix === undefined || prix === '') return '';
  return `CHF ${Number(prix).toFixed(2).replace(/\.00$/, '.-')}`;
}
