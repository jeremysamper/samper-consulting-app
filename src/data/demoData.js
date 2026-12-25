import { readLegacyGlobal } from '../legacy/legacyApi.js';
import { defaultPermissions, getDefaultManageRoles, rolesEcritureBase, roles } from '../modules/moduleConfig.js';
import { fermerHorsDuPole } from '../utils/poles.js';
import { removeStorageKeys } from '../utils/storage.js';

const emptyDemoData = {
  permissions: defaultPermissions,
  roles,
  etablissements: [],
  utilisateurs: [],
  planning: [],
  pertes: [],
  inventaires: [],
  recettes: [],
  cartes: []
};

export function getDemoData() {
  return readLegacyGlobal('DEMO_DATA') || emptyDemoData;
}

// Droits d'un rôle : ceux enregistrés en base, complétés par les défauts du
// code pour les modules que la ligne du rôle ne mentionne pas (module ajouté
// après son dernier enregistrement). Sans ce complément, une clé absente
// valait « visible » dans le menu mais « défaut » dans Rôles & accès : le KDS
// apparaissait au patron, puis refusait de s'ouvrir.
// Un rôle n'ouvre d'office que les modules de son pôle (utils/poles.js), même
// quand la base garde un droit enregistré avant les quatre espaces.
export function getRolePermissions(role, enregistres = getDemoData()?.permissions) {
  return fermerHorsDuPole(role, { ...(defaultPermissions[role] || {}), ...(enregistres?.[role] || {}) });
}

// Droits de la personne connectée. Les appelants passent tous le rôle de la
// personne connectée : ses écarts personnels (table permissions_utilisateurs,
// chargés à la connexion) s'ajoutent à ceux de son rôle.
export function getPermissionsForRole(role) {
  const base  = getRolePermissions(role);
  const perso = getDemoData()?.permissionsPerso;
  if (perso && perso.role === role && perso.perms) return { ...base, ...perso.perms };
  return base;
}

// Droit « gérer » (modifier + supprimer) d'un module pour un rôle.
// Lit la clé `manage:<moduleId>` dans les permissions du rôle ; à défaut
// de droit explicite, les rôles par défaut du module s'appliquent
// (cf. manageableModules / defaultManageRoles dans moduleConfig).
// Un module dont la base réserve l'écriture à certains rôles (voir
// rolesEcritureBase) n'est jamais « gérable » hors de ces rôles : afficher des
// boutons que la RLS refuserait ferait croire à une panne.
export function canManageModule(role, moduleId) {
  const ecriture = rolesEcritureBase[moduleId];
  if (ecriture && !ecriture.includes(role)) return false;
  const perms = getPermissionsForRole(role);
  const key = 'manage:' + moduleId;
  if (perms && Object.prototype.hasOwnProperty.call(perms, key)) return !!perms[key];
  return getDefaultManageRoles(moduleId).includes(role);
}

export function getRoleInfo(role) {
  return getDemoData()?.roles?.[role] || {
    label: role || 'Utilisateur',
    couleur: '#003042'
  };
}

export function getLegacyEtablissements() {
  return getDemoData()?.etablissements || [];
}

// Clé où Rôles et accès rangeait la liste des comptes sur l'appareil, jusqu'au
// correctif D12 (B1-QA) : elle survivait à la déconnexion et se relisait dans
// la session du compte suivant.
export const CLE_COMPTES_APPAREIL = 'sc_utilisateurs';

// Liste des comptes lue par une session : oubliée quand la session se ferme
// (déconnexion, session fermée ailleurs). La clé de l'appareil est retirée et
// la liste en mémoire est vidée : le compte suivant ne retombe pas sur celle
// du précédent si sa propre relecture échoue (la déconnexion ne recharge pas
// la page). Rien d'autre n'est retiré.
export function oublierComptesSession() {
  removeStorageKeys([CLE_COMPTES_APPAREIL]);
  const data = readLegacyGlobal('DEMO_DATA');
  if (data) data.utilisateurs = [];
}
