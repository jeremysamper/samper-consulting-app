import {
  SERVICES_TABLE, jourIsoTable, ouvertureLe, servicesExceptionnels, servicesOuvertsLe,
} from '../../../supabase/functions/spa-mailer/joursEnLigne.js';

// ─────────────────────────────────────────────────────────────────────────────
// Ouvertures et fermetures exceptionnelles de la réservation en ligne : la
// partie pure (DatesExceptionnelles.jsx), sans React ni base.
//
// `p` est une ligne de reservation_en_ligne_parametres telle que la base la
// rend. Chaque geste rend les seules colonnes qui changent : un écran ouvert
// depuis longtemps n'écrase pas les autres réglages. La règle qui dit ce qui
// est ouvert vit dans joursEnLigne.js, que lit aussi la page publique.
// ─────────────────────────────────────────────────────────────────────────────

const trier = (liste) => SERVICES_TABLE.filter((s) => liste.includes(s));
const fermesLe = (p, date) => (Array.isArray(p?.services_fermes?.[date]) ? p.services_fermes[date] : []);

// La colonne avec cette date remplacée, ou retirée quand elle n'a plus rien.
function avecDate(objet, date, valeur) {
  const { [date]: _avant, ...reste } = objet || {};
  const vide = !valeur || !Object.keys(valeur).length;
  return vide ? reste : { ...reste, [date]: valeur };
}

function sansFermetures(p, date, services) {
  const avant = fermesLe(p, date);
  const reste = avant.filter((s) => !services.includes(s));
  return reste.length === avant.length ? {} : { services_fermes: avecDate(p.services_fermes, date, reste) };
}

function sansOuvertures(p, date, services) {
  const avant = p?.ouvertures_exceptionnelles?.[date] || {};
  const reste = Object.fromEntries(Object.entries(avant).filter(([s]) => !services.includes(s)));
  if (Object.keys(reste).length === Object.keys(avant).length) return {};
  return { ouvertures_exceptionnelles: avecDate(p.ouvertures_exceptionnelles, date, reste) };
}

/** Ferme une date : toute la journée (service null), ou un seul service. */
export function fermerDate(p, date, service = null) {
  const jourFerme = (p.jours_fermes || []).includes(date);
  if (!service) {
    return {
      ...(jourFerme ? {} : { jours_fermes: [...(p.jours_fermes || []), date].sort() }),
      ...sansFermetures(p, date, fermesLe(p, date)),
      ...sansOuvertures(p, date, Object.keys(p.ouvertures_exceptionnelles?.[date] || {})),
    };
  }
  const deja = fermesLe(p, date);
  return {
    // Une journée déjà fermée n'a pas besoin du service en plus.
    ...(jourFerme || deja.includes(service) ? {} : { services_fermes: avecDate(p.services_fermes, date, trier([...deja, service])) }),
    ...sansOuvertures(p, date, [service]),
  };
}

/** Retire une fermeture : la journée (service null), ou un seul service. */
export function retirerFermeture(p, date, service = null) {
  if (service) return sansFermetures(p, date, [service]);
  return (p.jours_fermes || []).includes(date) ? { jours_fermes: p.jours_fermes.filter((d) => d !== date) } : {};
}

/**
 * Ouvre des services à une date : { soir: { de, a, couverts } }. Les autres
 * ouvertures de la date restent ; un jour fermé le reste pour ses autres
 * services. `ancienne` : { date, services }, l'ouverture que celle-ci remplace.
 */
export function ouvrirDate(p, date, plages, ancienne = null) {
  const services = trier(Object.keys(plages));
  const base = ancienne ? { ...p, ...sansOuvertures(p, ancienne.date, ancienne.services) } : p;
  const propres = Object.fromEntries(services.map((s) => [s, {
    de: plages[s].de, a: plages[s].a, couverts: plages[s].couverts || null,
  }]));
  return {
    ouvertures_exceptionnelles: avecDate(base.ouvertures_exceptionnelles, date, { ...(base.ouvertures_exceptionnelles?.[date] || {}), ...propres }),
    ...sansFermetures(p, date, services),
  };
}

export const retirerOuverture = (p, date, services) => sansOuvertures(p, date, services);

/**
 * Les dates à montrer, d'aujourd'hui en avant, dans l'ordre :
 *   { sens: 'ferme', date, services: null }        toute la journée
 *   { sens: 'ferme', date, services: ['soir'] }
 *   { sens: 'ouvert', date, services: [...] }      midi et soir font une ligne
 * `parLaMaison(date)` : fermée dans Horaires et fermetures, montrée à part.
 */
export function datesExceptionnelles(p, aujourdhui, parLaMaison = () => false) {
  const aVenir = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= aujourdhui;
  const jours = (p.jours_fermes || []).filter((d) => aVenir(d) && !parLaMaison(d))
    .map((date) => ({ sens: 'ferme', date, services: null }));
  const services = Object.keys(p.services_fermes || {}).filter(aVenir)
    .flatMap((date) => trier(fermesLe(p, date)).map((s) => ({ sens: 'ferme', date, services: [s] })));
  const ouvertures = Object.keys(p.ouvertures_exceptionnelles || {}).filter(aVenir).flatMap((date) => {
    const ouverts = servicesExceptionnels(p.ouvertures_exceptionnelles, date);
    const journee = ouverts.includes('midi') && ouverts.includes('soir') ? [['midi', 'soir']] : [];
    const seuls = ouverts.filter((s) => !journee.length || s === 'brunch').map((s) => [s]);
    return [...journee, ...seuls].map((liste) => ({ sens: 'ouvert', date, services: liste }));
  });
  const rang = (x) => (x.services ? SERVICES_TABLE.indexOf(x.services[0]) : -1);
  return [...jours, ...services, ...ouvertures]
    .sort((x, y) => x.date.localeCompare(y.date) || x.sens.localeCompare(y.sens) || rang(x) - rang(y));
}

/** Rien n'est à fermer : la journée, ou ce service, ne propose déjà rien. */
export function dejaFerme(p, date, service = null) {
  const ouverts = servicesOuvertsLe(p, date).map((x) => x.service);
  return service ? !ouverts.includes(service) : !ouverts.length;
}

/**
 * Heures proposées pour ouvrir un service : l'ouverture déjà posée, sinon les
 * heures de ce jour de la semaine, sinon celles d'un autre jour, sinon `defaut`.
 */
export function heuresPourOuvrir(p, date, service, defaut) {
  const posee = date ? ouvertureLe(p.ouvertures_exceptionnelles, date, service) : null;
  const semaine = p.horaires || {};
  const candidates = [
    posee, date ? semaine[String(jourIsoTable(date))]?.[service] : null, ...Object.values(semaine).map((j) => j?.[service]),
  ];
  const plage = candidates.find((x) => x?.de && x?.a && x.de <= x.a) || defaut;
  return { de: plage.de, a: plage.a };
}
