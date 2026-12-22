import React from 'react';
import { navItems as NAV_ITEMS, isModuleActiveForEtab, isPageActiveForEtab, peutOuvrirPage, regrouperEntreesHotel } from '../modules/moduleConfig.js';
import { voitUneAnalyse } from '../modules/statistiques/gardesStatistiques.js';
import { getDemoData } from '../data/demoData.js';
import { applyNavOrder, useNavOrder } from './useNavOrder.js';
import { useMenuConfig } from './useMenuConfig.js';
import { aplatirMenu, construireMenu } from '../utils/menuConfig.js';
import { visibleDepuisEspaces } from '../utils/espaces.js';
import { useEspaces } from './useEspaces.js';
import { useUnreadPrivateMessages } from './useUnreadPrivateMessages.js';
import { useGroupesAlerte } from './useGroupesAlerte.js';
import { canManageModule } from '../data/demoData.js';
import { usePointsEtat } from '../modules/points/pointsEtat.js';
import { entreeMenuVisible } from '../modules/points/bareme.js';

// ─────────────────────────────────────────────────────────────────────────────
// Modules visibles par l'utilisateur dans l'établissement courant, rangés par
// catégorie, avec leurs badges : la seule source du menu de l'ordinateur, de
// la barre de la tablette et de la page d'accueil tactile. Un module qui
// manque à l'un manquerait à l'autre.
//
// Filtre : on cache TOUT module dont la permission est explicitement false.
// Permission absente (undefined) : valeur par défaut du rôle dans DEMO_DATA ;
// absente aussi : affiché (nouveau module ajouté côté code).
// Rangement (utils/menuConfig.js, 02.12.2026) : le menu de la personne dans
// cet établissement, sinon celui de l'établissement, sinon les catégories de
// moduleConfig (CATEGORIES_MENU) dans l'ancien ordre global
// (app_settings.nav_order). visibleNav suit l'ordre affiché (raccourcis Alt +
// chiffre, palette) ; menu = { tete, categories } pour les coques.
// Quatre espaces (22.12.2026, utils/espaces.js), établissement par
// établissement : les mêmes modules, déjà filtrés ici, rangés par espace
// (`espaces`). visibleNav suit alors l'espace affiché, chaque module une fois :
// un badge, un abonnement et une page par module, où qu'il se montre.
// ─────────────────────────────────────────────────────────────────────────────

const AUCUN_DEFAUT = {};

export function useVisibleNav({ user, etablissement, perms, telephone = false, page = null, pret = true }) {
  const DEMO_DATA = getDemoData();
  const { order: navOrder } = useNavOrder();
  const menuConfig = useMenuConfig({ etabId: etablissement?.id, userId: user?.id });
  const configMenu = menuConfig.perso || menuConfig.maison;
  const role = user?.role;
  // Défauts du rôle (DEMO_DATA, hydraté depuis Supabase) : même objet d'un
  // rendu à l'autre tant que rien n'est rechargé, la mémo tient.
  const defautsRole = (DEMO_DATA.permissions && DEMO_DATA.permissions[role]) || AUCUN_DEFAUT;
  // Points & boutique : l'entrée suit l'état lu en base (actif, participant,
  // gère), une lecture par personne et par établissement ; avant la réponse,
  // seul qui gère (droit du front) la voit.
  const points = usePointsEtat(etablissement?.id, user?.id, {
    gereFront: canManageModule(role, 'points'),
    role,
    enabled: perms.points !== false,
  });
  const voitPoints = entreeMenuVisible(points);

  const modulesVisibles = React.useMemo(() => applyNavOrder(NAV_ITEMS, navOrder).filter((item) => {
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
    const permVal = perms[item.permKey];
    if (permVal === false) return false;
    if (permVal === true) return true;
    // permVal undefined : fallback sur les défauts du rôle
    if (defautsRole[item.permKey] === false) return false;
    return true;
  }), [perms, role, navOrder, etablissement, defautsRole, voitPoints]);

  // Entrée « Chambres et séjours » (refonte Hôtel, D1) : le menu montre une
  // entrée pour quatre pages ; les trois autres suivent l'entrée dans
  // visibleNav (palette, nouveautés, raccourcis du tableau de bord), sans
  // chiffre Alt.
  const { entrees, rattachees } = React.useMemo(() => regrouperEntreesHotel(modulesVisibles), [modulesVisibles]);
  const menu = React.useMemo(() => construireMenu(entrees, configMenu, { telephone }), [entrees, configMenu, telephone]);
  const ouvrable = (p) => modulesVisibles.some((item) => item.id === p) || (peutOuvrirPage(p, user, perms) && isPageActiveForEtab(etablissement, p));
  const espaces = useEspaces({ modules: modulesVisibles, menuConfig, navOrder, user, etabId: etablissement?.id, page, pret, ouvrable });
  const visibleNav = React.useMemo(() => {
    if (espaces.actif) return visibleDepuisEspaces(espaces.menu, espaces.courant);
    const liste = aplatirMenu(menu);
    if (rattachees.length === 0) return liste;
    const at = liste.findIndex((item) => item.id === rattachees[0].rattacheA);
    return at < 0 ? [...liste, ...rattachees] : [...liste.slice(0, at + 1), ...rattachees, ...liste.slice(at + 1)];
  }, [menu, rattachees, espaces.actif, espaces.menu, espaces.courant]);

  // Badge messages privés non lus (reçus, tous expéditeurs).
  const unreadMessages = useUnreadPrivateMessages(user?.id);
  // Groupes des 14 prochains jours pas encore prêts : l'alerte d'anticipation
  // doit se voir depuis n'importe quel module, sinon elle ne prévient personne.
  // Aucune requête pour un rôle qui n'a pas le module dans son menu.
  const groupesAPreparer = useGroupesAlerte(etablissement?.id, {
    enabled: visibleNav.some((item) => item.id === 'groupes'),
  });
  const badges = React.useMemo(() => ({ messages: unreadMessages, groupes: groupesAPreparer }), [unreadMessages, groupesAPreparer]);

  return { visibleNav, menu, espaces, navOrder, menuConfig, badges, points };
}
