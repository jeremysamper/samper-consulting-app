import { isModuleActiveForEtab, navItems, roles } from '../moduleConfig.js';
import { ESPACES, MODULES_GLOBAUX, espacesDuModule, libelleEspace } from '../../utils/espaces.js';
import { estDeTousLesPoles, horsDuPole, polesDuRole, travaillePartout } from '../../utils/poles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Rôles et accès, la part pure (25.12.2026) : dans quel ordre l'équipe et les
// modules d'une personne se rangent. Rien ici ne lit ni n'écrit la base, et rien
// n'ouvre un droit.
// ─────────────────────────────────────────────────────────────────────────────

// Modules réglables : ceux du menu. Les outils du consultant (et ses pages
// Factures, Établissements, Rôles & accès) sont réservés à son rôle par
// LegacyModuleHost : aucune case ne pourrait les ouvrir à quelqu'un d'autre.
// Une entrée rattachée (Factures & achats) suit la ligne de son module.
export const MODULES = navItems.filter((n) => n.permKey !== 'consultant_tools' && !n.rattacheA);

// Les modules qu'au moins un établissement de la personne utilise : une ligne
// pour un module éteint se règlerait sans effet. Sans établissement connu, tous.
export function modulesDeLaPersonne(etablissements = []) {
  if (!etablissements.length) return MODULES;
  return MODULES.filter((m) => etablissements.some((e) => isModuleActiveForEtab(e, m.permKey)));
}

// Les modules d'une personne, chacun une fois :
//   sonPole   son pôle d'abord ; la direction a les quatre, l'un après l'autre
//   partout   ce qui sert dans tous les pôles
//   autres    ce que son rôle n'ouvre pas, pôle par pôle, avec le nom du pôle
export function rangerModules(role, modules) {
  const partout = modules.filter((m) => MODULES_GLOBAUX.includes(m.id) || estDeTousLesPoles(m.permKey));
  const restants = modules.filter((m) => !partout.includes(m));
  const autres = restants.filter((m) => horsDuPole(role, m.permKey));
  const siens = restants.filter((m) => !autres.includes(m));
  const poles = polesDuRole(role);
  const premier = (m) => espacesDuModule(m).find((e) => poles.includes(e));
  const parPole = ESPACES.filter((e) => poles.includes(e.id))
    .map((e) => ({ id: e.id, label: e.label, modules: siens.filter((m) => premier(m) === e.id) }));
  const tous = { id: 'partout', label: 'Tous les pôles', modules: partout };
  return {
    groupes: (travaillePartout(role) ? [tous, ...parPole] : [...parPole, tous]).filter((g) => g.modules.length),
    autres: ESPACES.flatMap((e) => autres.filter((m) => espacesDuModule(m)[0] === e.id).map((m) => ({ ...m, pole: libelleEspace(e.id) }))),
  };
}

// L'équipe, rangée sous le premier pôle de chacun ; la direction en tête.
const LABEL_EQUIPE = { chambres: 'Chambres et spa' };
export function rangerEquipe(personnes) {
  const ordre = Object.keys(roles);
  const rang = (u) => { const r = ordre.indexOf(u.role); return r < 0 ? ordre.length : r; };
  const tri = (a, b) => Number(a.actif === false) - Number(b.actif === false)
    || rang(a) - rang(b)
    || `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`, 'fr');
  const de = (u) => (travaillePartout(u.role) ? 'direction' : polesDuRole(u.role)[0]);
  return [{ id: 'direction', label: 'Direction' }, ...ESPACES]
    .map((g) => ({ id: g.id, label: LABEL_EQUIPE[g.id] || g.label, personnes: personnes.filter((u) => de(u) === g.id).sort(tri) }))
    .filter((g) => g.personnes.length);
}
