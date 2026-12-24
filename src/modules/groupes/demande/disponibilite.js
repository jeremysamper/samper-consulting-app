// ─────────────────────────────────────────────────────────────────────────────
// « C'est libre le 12 juin ? » : l'état d'une date pour un groupe, d'après ce
// que l'app sait déjà (groupes, dates gardées, réservations, fermetures,
// capacité). Fonctions pures : l'écran et les essais les lisent.
//
// L'état ne porte jamais le nom d'un autre client : l'écran se montre à celui
// qui demande.
// ─────────────────────────────────────────────────────────────────────────────

import { maisonFermee, periodeDe } from '../../../utils/reglagesMaison.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { dateIso, jourSemaine } from './jours.js';

// Midi ou soir : la règle du déclencheur qui pose le groupe dans Réservations
// (avant 16 h midi, sinon soir ; sans heure, le soir).
export const serviceDe = (heure, moment = '') => {
  if (heure) return heure < '16:00' ? 'midi' : 'soir';
  return moment === 'midi' ? 'midi' : 'soir';
};

const jourDeLaDemande = (d, date) => (d.dates || []).some((x) => (x.fin ? date >= x.date && date <= x.fin : x.date === date));

// Une date gardée ne bloque plus rien une fois son délai passé. Un rendez-vous
// la garde aussi, jusqu'au jour où le client vient.
export const optionValable = (d, aujourdhui) => (d.statut === 'option' || (d.statut === 'a_rappeler' && Boolean(d.rdv)))
  && (!d.echeanceDate || d.echeanceDate >= aujourdhui);

// Couverts d'un service, la capacité de ce jour et ce qui reste.
function chiffresService(couverts, capacite, nb) {
  const pris = couverts || 0;
  const reste = capacite ? Math.max(0, capacite - pris) : null;
  return { couverts: pris, capacite: capacite || null, reste, manque: reste !== null && nb ? Math.max(0, nb - reste) : 0 };
}

// L'état d'une date.
//   service   : 'midi' | 'soir', celui de la demande
//   options   : les autres demandes dont la date est gardée
//   couverts  : { [date]: { midi, soir } } lus dans Réservations, ou null (pas lus)
//   capacite  : (date, service) => nombre ou null
// etat : 'passee' | 'ferme' | 'complet' | 'juste' | 'option' | 'occupe' | 'libre'
export function etatDuJour({ date, service = 'soir', nb = 0, aujourdhui, groupes = [], options = [], couverts = null, capacite = null, fermetures = null }) {
  const lesGroupes = groupes.filter((g) => !g.annule && g.dateEvenement === date)
    .map((g) => ({ service: serviceDe(g.heure), type: g.typeGroupe, nb: g.nbPax }));
  const gardees = options.filter((d) => optionValable(d, aujourdhui) && jourDeLaDemande(d, date))
    .map((d) => ({ service: serviceDe(d.heure, d.moment), type: d.type || '', nb: d.nbMax || null, jusquau: d.echeanceDate || null }));
  const chiffres = Object.fromEntries(['midi', 'soir'].map((s) => [
    s, chiffresService(couverts?.[date]?.[s], capacite ? capacite(date, s) : null, nb),
  ]));
  const jour = {
    date, service, groupes: lesGroupes, options: gardees, midi: chiffres.midi, soir: chiffres.soir,
    ferme: null, connu: Boolean(couverts),
  };
  if (date < aujourdhui) return { ...jour, etat: 'passee' };
  if (maisonFermee(fermetures, date)) {
    const periode = periodeDe(fermetures, date);
    return { ...jour, etat: 'ferme', ferme: { motif: periode?.motif || '', periode: Boolean(periode), service: false } };
  }
  if (maisonFermee(fermetures, date, service)) return { ...jour, etat: 'ferme', ferme: { motif: '', periode: false, service: true } };
  const vise = chiffres[service];
  if (couverts && vise.capacite && vise.reste === 0) return { ...jour, etat: 'complet' };
  // `grand` : le groupe dépasse la maison, vide ce jour-là. Aucune autre date
  // n'y changerait rien.
  if (couverts && vise.manque > 0) return { ...jour, etat: 'juste', grand: !vise.couverts };
  if (gardees.length) return { ...jour, etat: 'option' };
  if (lesGroupes.length) return { ...jour, etat: 'occupe' };
  return { ...jour, etat: 'libre' };
}

// Un état que l'on peut proposer sans réserve.
export const sansReserve = (etat) => etat === 'libre' || etat === 'occupe';

// Le mois montre ce qui est pris : un groupe plus grand que la maison ne marque
// pas chaque jour.
export const etatAuCalendrier = (jour) => (jour.grand ? (jour.options.length ? 'option' : 'libre') : jour.etat);

// Plusieurs jours de suite valent ce que vaut le plus difficile.
const DU_PIRE = ['passee', 'ferme', 'complet', 'juste', 'option', 'occupe', 'libre'];
export const lePire = (jours) => jours.reduce((p, x) => (DU_PIRE.indexOf(x.etat) < DU_PIRE.indexOf(p.etat) ? x : p));

const SANS_COUVERT = new Set(['annule', 'no_show', 'refuse']);

// Couverts par date et par service, d'après les lignes de Réservations. Un
// groupe y est déjà : il ne se compte pas deux fois. Le brunch va à midi.
export function couvertsParJour(reservations = []) {
  const par = {};
  reservations.forEach((r) => {
    if (SANS_COUVERT.has(r.statut)) return;
    const jour = (par[r.date_service] ||= { midi: 0, soir: 0 });
    jour[r.service === 'soir' ? 'soir' : 'midi'] += Number(r.nb_couverts) || 0;
  });
  return par;
}

// Le groupe que l'on déplace est déjà dans Réservations : ses couverts ne
// prennent pas la place qu'il demande.
export function sansSaPlace(couverts, { date, service, nb }) {
  const jour = couverts?.[date];
  if (!jour) return couverts;
  return { ...couverts, [date]: { ...jour, [service]: Math.max(0, (jour[service] || 0) - (nb || 0)) } };
}

// Capacité d'un service : le plafond réglé pour la réservation en ligne (le
// jour d'abord, puis le service), sinon les places du plan de salle.
export function lireCapacite(parametres, tables) {
  const places = (tables || []).filter((t) => t.actif !== false).reduce((n, t) => n + (Number(t.nb_places) || 0), 0);
  return (date, service) => {
    const parJour = parametres?.capacite_jours?.[String(jourSemaine(date))]?.[service];
    const v = Number(parJour ?? parametres?.capacite_service);
    if (Number.isFinite(v) && v > 0) return v;
    return places || null;
  };
}

// ── D'autres dates ─────────────────────────────────────────────────────────
// Le client a dit « samedi 13 juin », et le 13 est un dimanche : les dates qu'il
// a pu vouloir dire, la date dite d'abord.
export function datesVoulues(date, jourDit) {
  if (!jourDit || jourSemaine(date) === jourDit) return [];
  const ecart = ((jourDit - jourSemaine(date) + 10) % 7) - 3;
  const [a, m, j] = date.split('-').map(Number);
  const memeQuantieme = [1, 2].map((n) => dateIso(a + n, m, j)).find((d) => d && jourSemaine(d) === jourDit);
  return [date, zurichAjouterJours(date, ecart), memeQuantieme].filter(Boolean);
}

// Près d'une date prise : la veille, le lendemain, le même jour des semaines
// voisines. Seulement celles que l'on peut proposer, la plus proche d'abord.
export function datesVoisines(date, etatDe, { max = 4, aujourdhui }) {
  const ecarts = [-1, 1, -7, 7, -14, 14, -2, 2, 21, 28];
  return ecarts.map((n) => zurichAjouterJours(date, n))
    .filter((d) => d > aujourdhui)
    .map((d) => ({ date: d, ...etatDe(d) }))
    .filter((d) => sansReserve(d.etat))
    .sort((x, y) => (x.etat === 'libre' ? 0 : 1) - (y.etat === 'libre' ? 0 : 1))
    .slice(0, max)
    .sort((x, y) => x.date.localeCompare(y.date));
}

// Les jours d'un mois (« 2027-06 »), pour la grille : les cases vides du début,
// puis chaque date.
export function joursDuMois(mois) {
  const [a, m] = mois.split('-').map(Number);
  const nombre = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const dates = Array.from({ length: nombre }, (_, i) => dateIso(a, m, i + 1));
  return { vides: jourSemaine(dates[0]) - 1, dates };
}

export const moisDecale = (mois, n) => {
  const [a, m] = mois.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

// « Un samedi de juin » : les dates que cette période contient, dans l'ordre.
// Sans jour de semaine dit, la grille du mois suffit : la liste reste vide.
export function datesDeLaPeriode(periode, aujourdhui) {
  if (!periode?.jours?.length) return [];
  const bornes = { debut: [1, 10], milieu: [11, 20], fin: [21, 31] }[periode.partie] || [1, 31];
  return periode.mois.flatMap((mois) => joursDuMois(mois).dates)
    .filter((d) => d >= aujourdhui && periode.jours.includes(jourSemaine(d)) && Number(d.slice(8)) >= bornes[0] && Number(d.slice(8)) <= bornes[1]);
}

// Tous les jours d'une demande : un séminaire de trois jours en a trois.
export function joursDe({ date, fin }) {
  const jours = [date];
  while (fin && jours[jours.length - 1] < fin && jours.length < 31) jours.push(zurichAjouterJours(jours[jours.length - 1], 1));
  return jours;
}
