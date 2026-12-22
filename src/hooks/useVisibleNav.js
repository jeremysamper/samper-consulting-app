import React from 'react';
import { navItems as NAV_ITEMS, isPageActiveForEtab, peutOuvrirPage, regrouperEntreesHotel } from '../modules/moduleConfig.js';
import { getDemoData } from '../data/demoData.js';
import { applyNavOrder, useNavOrder } from './useNavOrder.js';
import { useMenuConfig } from './useMenuConfig.js';
import { aplatirMenu, construireMenu } from '../utils/menuConfig.js';
import { modulesVisibles } from '../utils/modulesVisibles.js';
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
// Filtre (utils/modulesVisibles.js) : on cache TOUT module dont la permission est explicitement false.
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

  const visibles = React.useMemo(() => modulesVisibles({
    role, perms, defauts: defautsRole, etablissement, voitPoints, ordre: applyNavOrder(NAV_ITEMS, navOrder),
  }), [perms, role, navOrder, etablissement, defautsRole, voitPoints]);

  // Entrée « Chambres et séjours » (refonte Hôtel, D1) : le menu montre une
  // entrée pour quatre pages ; les trois autres suivent l'entrée dans
  // visibleNav (palette, nouveautés, raccourcis du tableau de bord), sans
  // chiffre Alt.
  const { entrees, rattachees } = React.useMemo(() => regrouperEntreesHotel(visibles), [visibles]);
  const menu = React.useMemo(() => construireMenu(entrees, configMenu, { telephone }), [entrees, configMenu, telephone]);
  const ouvrable = (p) => visibles.some((item) => item.id === p) || (peutOuvrirPage(p, user, perms) && isPageActiveForEtab(etablissement, p));
  const espaces = useEspaces({ modules: visibles, menuConfig, navOrder, user, etabId: etablissement?.id, page, pret, ouvrable });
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
