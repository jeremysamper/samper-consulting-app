import { isModuleActiveForEtab, navItems } from '../modules/moduleConfig.js';
import { voitUneAnalyse } from '../modules/statistiques/gardesStatistiques.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les modules qu'une personne voit dans un établissement : activation, puis
// droits, puis les gardes dures. Seule règle du menu (useVisibleNav) et de
// l'aperçu par équipe de la première configuration.
//
//   perms        droits de la personne ; une clé absente prend `defauts` (ceux
//                de son rôle), et sans défaut non plus le module se montre
//   voitPoints   l'entrée Points & boutique (pointsEtat, lu en base)
//   ordre        navItems, dans l'ordre voulu
// ─────────────────────────────────────────────────────────────────────────────
export function modulesVisibles({ role, perms = {}, defauts = {}, etablissement = null, voitPoints = false, ordre = navItems }) {
  return ordre.filter((item) => {
    // IA / assistant / outils consultant : réservés au consultant culinaire,
    // même si la table permissions accorde le module à un autre rôle.
    if ((item.id === 'faq' || item.id === 'consultant_tools') && role !== 'consultant') return false;
    // KDS : rôles cuisine uniquement (miroir de la RLS kds_orders), la clé kds
    // n'existant pas encore dans la table permissions en BDD.
    if (item.id === 'kds' && !['consultant', 'resp_cuisine', 'cuisinier'].includes(role)) return false;
    // Journal d'activité : consultant et patron (miroir de la RLS journal_activite).
    if (item.id === 'journal' && !['consultant', 'patron'].includes(role)) return false;
    // Points & boutique : qui gère toujours ; un employé seulement si le
    // système est allumé pour l'établissement et qu'il y participe.
    if (item.id === 'points' && !voitPoints) return false;
    // Statistiques : aussi pour qui voit une analyse venue d'un module (rapport
    // des réservations, analyses des dépenses, rapports de caisse). Ces
    // analyses n'ont plus d'entrée dans leur module : sans cette ligne, la
    // personne les perdrait (clé absente, ou module hors de la liste de la maison).
    if (item.id === 'statistiques' && voitUneAnalyse({ role }, perms, etablissement)) return true;
    // Modules choisis pour l'établissement courant (Paramètres), pour tous les
    // rôles consultant compris : le menu montre ce que l'équipe utilise.
    if (!isModuleActiveForEtab(etablissement, item.permKey)) return false;
    const droit = perms[item.permKey];
    if (droit === false) return false;
    if (droit === true) return true;
    return defauts[item.permKey] !== false;
  });
}
