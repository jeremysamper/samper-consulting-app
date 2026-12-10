// ─────────────────────────────────────────────────────────────────────────────
// Catégories de l'équipe (les groupes du planning, table planning_groupes),
// en fonctions pures : testées par node --test (categoriesEquipe.test.mjs),
// lues par usePlanningGroupes et par la section des réglages.
//
// Une seule règle d'appartenance, ici, en base (planning_groupe_de, migration
// 20261211_categories_equipe_bascule) et dans la démo (src/demo/rpc.js) :
// l'affectation de la personne, sinon la catégorie de son rôle (ses « rôles
// d'office », table planning_groupe_roles), sinon aucune (« Sans catégorie »).
//
// Avant la migration, la table des rôles d'office n'existe pas : les rôles
// d'office se déduisent alors de la famille de Salle et de Cuisine, comme le
// faisait le front d'avant (ROLES_DES_FAMILLES). La reprise de la migration
// pose exactement ces lignes : le rangement ne change pas à la bascule.
// ─────────────────────────────────────────────────────────────────────────────

export const ROLES_DES_FAMILLES = {
  salle: ['serveur', 'hote', 'receptionniste'],
  cuisine: ['cuisinier', 'resp_cuisine'],
};

// Rôles jamais planifiés (equipeDuPlanning) : pas de rôle d'office à leur donner.
export const ROLES_HORS_PLANNING = ['consultant', 'patron'];

// Rôles d'office déduits des familles : Map(role → id de catégorie).
export function rolesOfficeDepuisFamilles(groupes) {
  const map = new Map();
  (groupes || []).forEach((g) => {
    (ROLES_DES_FAMILLES[g?.famille] || []).forEach((role) => {
      if (!map.has(role)) map.set(role, g.id);
    });
  });
  return map;
}

// Rôles d'office lus en base : Map(role → id de catégorie), sans les lignes
// d'une catégorie qui n'existe plus.
export function rolesOfficeDepuisLignes(lignes, groupes) {
  const ids = new Set((groupes || []).map((g) => g.id));
  const map = new Map();
  (lignes || []).forEach((r) => {
    if (r && r.role && ids.has(r.groupe_id)) map.set(r.role, r.groupe_id);
  });
  return map;
}

// Catégorie d'une personne : id, ou null (« Sans catégorie »).
export function categorieDe(personne, { affectations, rolesOffice, groupes }) {
  if (!personne) return null;
  const ids = new Set((groupes || []).map((g) => g.id));
  const explicite = affectations?.get(personne.id);
  if (explicite && ids.has(explicite)) return explicite;
  const parRole = personne.role ? rolesOffice?.get(personne.role) : null;
  return parRole && ids.has(parRole) ? parRole : null;
}

// Rôles d'office d'une catégorie, dans l'ordre de la liste des rôles connus
// (ordreRoles), les autres ensuite par ordre alphabétique.
export function rolesDeCategorie(rolesOffice, groupeId, ordreRoles = []) {
  const roles = [];
  (rolesOffice || new Map()).forEach((gid, role) => { if (gid === groupeId) roles.push(role); });
  const rang = (r) => { const i = ordreRoles.indexOf(r); return i < 0 ? ordreRoles.length : i; };
  return roles.sort((a, b) => (rang(a) - rang(b)) || a.localeCompare(b));
}

// Ce que les rôles cochés pour une catégorie changent :
//   poser    : rôles à rattacher à la catégorie (dont ceux qui quittent une autre) ;
//   retirer  : rôles qui la quittent (ils n'entrent plus nulle part d'office) ;
//   quittent : [{ role, depuis }] parmi poser, ceux qui étaient ailleurs.
export function changementsRoles(rolesOffice, groupeId, coches) {
  const voulus = new Set(coches || []);
  const poser = [];
  const quittent = [];
  voulus.forEach((role) => {
    const actuel = rolesOffice?.get(role) || null;
    if (actuel === groupeId) return;
    poser.push(role);
    if (actuel) quittent.push({ role, depuis: actuel });
  });
  const retirer = [];
  (rolesOffice || new Map()).forEach((gid, role) => {
    if (gid === groupeId && !voulus.has(role)) retirer.push(role);
  });
  return { poser: poser.sort(), retirer: retirer.sort(), quittent: quittent.sort((a, b) => a.role.localeCompare(b.role)) };
}

// La règle de partage des pourboires de la caisse (lireReglePourboires de
// src/modules/caisse/pourboires.js) cite-t-elle cette catégorie ?
export function regleCiteCategorie(regle, groupeId) {
  return Array.isArray(regle?.groupes) && regle.groupes.some((g) => String(g?.id) === String(groupeId));
}

// Ce que la suppression d'une catégorie touche, pour la fenêtre qui la
// confirme. personnes : l'équipe planifiée ; comptes : les comptes de
// pointage partagés (id → Set des catégories).
//   affectees : personnes placées à la main dans la catégorie ;
//   parRole   : personnes qui y entrent par leur rôle ;
//   roles     : ses rôles d'office ;
//   comptes   : ids des comptes partagés qui la pointent ;
//   pourboires: la règle des pourboires la cite ;
//   vide      : rien de tout cela.
export function bilanSuppression({ groupeId, personnes, affectations, rolesOffice, groupes, postesParCompte, reglePourboires = null, ordreRoles = [] }) {
  const affectees = [];
  const parRole = [];
  (personnes || []).forEach((p) => {
    if (categorieDe(p, { affectations, rolesOffice, groupes }) !== groupeId) return;
    if (affectations?.get(p.id) === groupeId) affectees.push(p);
    else parRole.push(p);
  });
  const roles = rolesDeCategorie(rolesOffice, groupeId, ordreRoles);
  const comptes = [];
  (postesParCompte || new Map()).forEach((ids, compteId) => { if (ids?.has(groupeId)) comptes.push(compteId); });
  const pourboires = regleCiteCategorie(reglePourboires, groupeId);
  return {
    affectees,
    parRole,
    roles,
    comptes,
    pourboires,
    vide: !affectees.length && !parRole.length && !roles.length && !comptes.length && !pourboires,
  };
}

// Ordre des catégories après un déplacement d'un cran (sens -1 : monter,
// +1 : descendre). Rend la liste des ids dans le nouvel ordre, ou null si la
// catégorie est déjà au bord ou introuvable.
export function ordreApresDeplacement(groupes, id, sens) {
  const ids = (groupes || []).map((g) => g.id);
  const i = ids.indexOf(id);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return ids;
}

// Les écritures d'ordre à faire pour poser un ordre : [{ id, ordre }] pour les
// seules catégories dont le rang change (ordre 1, 2, 3...).
export function ecrituresOrdre(groupes, ids) {
  const actuel = new Map((groupes || []).map((g) => [g.id, g.ordre]));
  return (ids || [])
    .map((id, i) => ({ id, ordre: i + 1 }))
    .filter((e) => actuel.has(e.id) && actuel.get(e.id) !== e.ordre);
}
