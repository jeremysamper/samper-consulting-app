// ─────────────────────────────────────────────────────────────────────────────
// Ce qui est ouvert à la réservation d'une table en ligne, à une date donnée.
// Fonctions pures, sans réseau : la fonction spa-mailer les lit pour la page
// publique, l'app pour ses écrans et ses essais. La base applique la même règle
// au moment de réserver (migration 20261224_resa_ouvertures_exceptionnelles).
//
// `p` : une ligne de reservation_en_ligne_parametres, telle que la base la rend.
//   horaires                  { "3": { "midi": { de, a } } }, par jour ISO
//   jours_fermes              dates fermées toute la journée
//   services_fermes           { "2026-12-31": ["soir"] }
//   ouvertures_exceptionnelles
//                             { "2026-12-28": { "soir": { de, a, couverts } } }
//
// La règle : une ouverture exceptionnelle l'emporte, pour sa date et son
// service, sur les heures de la semaine et sur toute fermeture. Sans elle, un
// jour fermé ou un service fermé ne propose rien ; sinon la semaine s'applique.
// ─────────────────────────────────────────────────────────────────────────────

export const SERVICES_TABLE = ['midi', 'soir', 'brunch'];

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const plageValide = (x) => (estObjet(x) && HEURE.test(x.de || '') && HEURE.test(x.a || '') && x.de <= x.a ? x : null);

export function jourIsoTable(date) {
  const [a, m, j] = String(date).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j)).getUTCDay() || 7;
}

/**
 * L'ouverture exceptionnelle d'un service à une date : { de, a, couverts }, ou
 * null. couverts null : le nombre habituel de ce jour.
 */
export function ouvertureLe(ouvertures, date, service) {
  const x = estObjet(ouvertures) && estObjet(ouvertures[date]) ? plageValide(ouvertures[date][service]) : null;
  if (!x) return null;
  return { de: x.de, a: x.a, couverts: Number.isInteger(x.couverts) && x.couverts > 0 ? x.couverts : null };
}

/** Les services ouverts par exception à une date, dans l'ordre habituel. */
export const servicesExceptionnels = (ouvertures, date) => SERVICES_TABLE.filter((s) => ouvertureLe(ouvertures, date, s));

/** Couverts au plus, d'ordinaire, pour ce service ce jour de la semaine. */
export function plafondHabituel(p, date, service) {
  const propre = p?.capacite_jours?.[String(jourIsoTable(date))]?.[service];
  return typeof propre === 'number' ? propre : p?.capacite_service;
}

/** Couverts au plus à cette date : ceux de l'ouverture exceptionnelle d'abord. */
export const plafondLe = (p, date, service) => ouvertureLe(p?.ouvertures_exceptionnelles, date, service)?.couverts
  ?? plafondHabituel(p, date, service);

/** Les services ouverts à une date : [{ service, de, a, exceptionnel }]. */
export function servicesOuvertsLe(p, date) {
  const jourFerme = (p?.jours_fermes || []).includes(date);
  const fermes = Array.isArray(p?.services_fermes?.[date]) ? p.services_fermes[date] : [];
  const semaine = p?.horaires?.[String(jourIsoTable(date))] || {};
  return SERVICES_TABLE.map((service) => {
    const ouverture = ouvertureLe(p?.ouvertures_exceptionnelles, date, service);
    if (ouverture) return { service, de: ouverture.de, a: ouverture.a, exceptionnel: true };
    if (jourFerme || fermes.includes(service)) return null;
    const plage = plageValide(semaine[service]);
    return plage && { service, de: plage.de, a: plage.a, exceptionnel: false };
  }).filter(Boolean);
}

/** Jours de la semaine (ISO) qui ouvrent au moins un service. */
export const joursOuvertsSemaine = (p) => Object.keys(p?.horaires || {}).map(Number)
  .filter((j) => SERVICES_TABLE.some((s) => plageValide(p.horaires[String(j)]?.[s])));

/** Dates ouvertes par exception, à partir de `depuis`. */
export const datesOuvertes = (p, depuis) => Object.keys(p?.ouvertures_exceptionnelles || {})
  .filter((d) => DATE.test(d) && d >= depuis && servicesExceptionnels(p.ouvertures_exceptionnelles, d).length > 0).sort();

/**
 * Dates sans aucun service, à partir de `depuis` : fermées toute la journée, ou
 * dont chaque service du jour est fermé un par un.
 */
export const datesFermees = (p, depuis) => [...new Set([
  ...(p?.jours_fermes || []),
  ...Object.keys(p?.services_fermes || {}),
])].filter((d) => DATE.test(d) && d >= depuis && !servicesOuvertsLe(p, d).length).sort();
