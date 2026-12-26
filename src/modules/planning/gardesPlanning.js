import { canManageModule, getPermissionsForRole } from '../../data/demoData.js';

// ─────────────────────────────────────────────────────────────────────────────
// Gardes et équipe du Planning, rangées à part de Planning.jsx pour que la
// page des réglages (modèles d'horaires, groupes, personnes masquées,
// contrats) lise les mêmes règles sans charger tout le module.
// ─────────────────────────────────────────────────────────────────────────────

// Qui écrit le planning : le module dans ses droits et le droit « Modifier »
// (même règle que user_peut_gerer('planning') en base). Modèles d'horaires,
// groupes et contrats en dépendent.
export function peutEcrirePlanning(role) {
  const perms = getPermissionsForRole(role);
  return !!perms.planning && canManageModule(role, 'planning');
}

// La direction : comptes de pointage partagés, personnes masquées, exports
// (RLS de pointage_postes et de planning_masques : consultant et patron).
export const ROLES_DIRECTION_PLANNING = ['consultant', 'patron'];
export const estDirectionPlanning = (role) => ROLES_DIRECTION_PLANNING.includes(role);

// Qui ouvre les catégories de l'équipe : qui écrit le planning (affecter une
// personne), ou la direction (les comptes de pointage partagés).
export const peutOuvrirGroupes = (role) => peutEcrirePlanning(role) || estDirectionPlanning(role);

// Qui crée, renomme, ordonne et supprime les catégories et règle leurs rôles
// d'office : « Modifier » du planning et le droit d'action categories_equipe
// (même règle que peut_gerer_categories_equipe() en base, migration
// 20261211_categories_equipe_schema).
export const peutGererCategories = (role) => peutEcrirePlanning(role) && canManageModule(role, 'categories_equipe');

// Équipe d'un établissement. equipeEtab : les comptes actifs, hors consultant
// et patron (qui ne sont pas planifiés). equipe : les personnes, sans les
// comptes de pointage partagés (l'iPad du restaurant n'est pas une personne).
export function equipeDuPlanning(utilisateurs, etabId, postesParCompte) {
  const equipeEtab = (utilisateurs || []).filter((u) => (
    u.etablissementIds?.includes(etabId)
    && !['consultant', 'patron'].includes(u.role)
    && u.actif !== false
  ));
  const equipe = equipeEtab.filter((u) => !postesParCompte?.has(u.id));
  return { equipeEtab, equipe };
}

// Durée contractuelle hebdomadaire (CCNT) : celle de l'établissement, sinon
// 42 h standard, 43,5 h saisonnier, 45 h petit établissement.
export function heuresContractuelles(etablissement) {
  if (etablissement?.ccntHeuresSemaine) return etablissement.ccntHeuresSemaine;
  if (etablissement?.type === 'saisonnier') return 43.5;
  if (etablissement?.type === 'petit') return 45;
  return 42;
}

// Établissement saisonnier (CCNT art. 15 ch. 1) : la durée de 43,5 heures ne vaut
// que pour lui. Un jour de repos manqué s'y compense en 12 semaines, pas en 4.
export const estSaisonnier = (etablissement) => Number(heuresContractuelles(etablissement)) === 43.5;
