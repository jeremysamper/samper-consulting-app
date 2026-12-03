// Paramètres des données synthétiques (lot P0-A.1, ticket 05).
//
// Deux usages, deux jeux de paramètres :
// - les tests automatiques (npm run db:reset:tests, test:all, reproductibilité)
//   remettent la base à zéro avec PARAMETRES_TESTS, figés ici : même référence,
//   même graine, même taille, donc mêmes données quel que soit le jour ;
// - la démonstration (npm run db:reset:local) garde des données vivantes,
//   calées sur le lundi de la semaine en cours.
// Un test qui dépend de la date du jour (pointage, absences en cours) ne lit
// pas les données générées : il pose sa propre fixture, datée par le serveur.
export const PARAMETRES_TESTS = Object.freeze({ reference: '2026-12-07', graine: 20261202, taille: 8 });

export const GRAINE_DEMO = 20261202;

/** Lundi de la semaine en cours, heure locale du poste (AAAA-MM-JJ). */
export function lundiCourant(maintenant = new Date()) {
  const d = new Date(maintenant);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
