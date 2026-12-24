import React from 'react';
import { navItems as NAV_ITEMS, isPageActiveForEtab, peutOuvrirPage } from '../modules/moduleConfig.js';
import { getDemoData } from '../data/demoData.js';
import { applyNavOrder, useNavOrder } from './useNavOrder.js';
import { useMenuConfig } from './useMenuConfig.js';
import { modulesVisibles } from '../utils/modulesVisibles.js';
import { visibleDepuisEspaces } from '../utils/espaces.js';
import { useEspaces } from './useEspaces.js';
import { useUnreadPrivateMessages } from './useUnreadPrivateMessages.js';
import { useGroupesAlerte } from './useGroupesAlerte.js';
import { useSignalementsAlerte } from '../modules/signalements/signalementsService.js';
import { canManageModule } from '../data/demoData.js';
import { usePointsEtat } from '../modules/points/pointsEtat.js';
import { entreeMenuVisible } from '../modules/points/bareme.js';

// ─────────────────────────────────────────────────────────────────────────────
// Modules visibles par l'utilisateur dans l'établissement courant, rangés par
// espace, avec leurs badges : la seule source de la barre latérale, du bandeau
// des espaces et de la palette. Un module qui manque à l'un manquerait à
// l'autre.
//
// Filtre (utils/modulesVisibles.js) : on cache TOUT module dont la permission est explicitement false.
// Permission absente (undefined) : valeur par défaut du rôle dans DEMO_DATA ;
// absente aussi : affiché (nouveau module ajouté côté code).
// Rangement : celui de la personne dans cet établissement, sinon celui de
// l'établissement, sinon celui du code. visibleNav suit l'ordre affiché
// (raccourcis Alt + chiffre, palette).
// Quatre espaces (utils/espaces.js), partout depuis le 24.12.2026 : les mêmes
// modules, déjà filtrés ici, rangés par espace (`espaces`). visibleNav suit
// l'espace affiché, chaque module une fois : un badge, un abonnement et une
// page par module, où qu'il se montre.
// ─────────────────────────────────────────────────────────────────────────────

const AUCUN_DEFAUT = {};

export function useVisibleNav({ user, etablissement, perms, page = null, pret = true }) {
  const DEMO_DATA = getDemoData();
  const { order: navOrder } = useNavOrder();
  const menuConfig = useMenuConfig({ etabId: etablissement?.id, userId: user?.id });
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

  const ouvrable = (p) => visibles.some((item) => item.id === p) || (peutOuvrirPage(p, user, perms) && isPageActiveForEtab(etablissement, p));
  const espaces = useEspaces({ modules: visibles, menuConfig, navOrder, user, etabId: etablissement?.id, page, pret, ouvrable });
  const visibleNav = React.useMemo(() => visibleDepuisEspaces(espaces.menu, espaces.courant), [espaces.menu, espaces.courant]);

  // Badge messages privés non lus (reçus, tous expéditeurs).
  const unreadMessages = useUnreadPrivateMessages(user?.id);
  // Groupes des 14 prochains jours pas encore prêts et demandes à suivre : cela
  // doit se voir depuis n'importe quel module, sinon personne n'est prévenu.
  // Aucune requête pour un rôle qui n'a pas le module dans son menu.
  const groupesAPreparer = useGroupesAlerte(etablissement?.id, {
    enabled: visibleNav.some((item) => item.id === 'groupes'),
  });
  // Bugs et idées : ce que le consultant n'a pas encore lu ; chez les autres,
  // les réponses reçues depuis leur dernière visite.
  const signalements = useSignalementsAlerte(user);
  const badges = React.useMemo(() => ({ messages: unreadMessages, groupes: groupesAPreparer, signalements }), [unreadMessages, groupesAPreparer, signalements]);

  return { visibleNav, espaces, badges, points };
}
