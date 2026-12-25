import { defaultEtabModuleKeys, etabToggleableModules, fonctionsActivables } from '../moduleConfig.js';
import { rangerModules } from '../roles/rangement.js';

// ─────────────────────────────────────────────────────────────────────────────
// Établissement, la part pure (26.12.2026) : l'ordre des cases et celui des
// modules. Rien ici ne lit ni n'écrit la base.
// ─────────────────────────────────────────────────────────────────────────────

// Les modules de l'établissement, dans l'ordre de la fiche d'une personne : tous
// les pôles, puis chaque pôle. Un module partagé n'y est qu'une fois.
export const GROUPES_MODULES = [
  ...rangerModules('consultant', etabToggleableModules).groupes,
  { id: 'fonctions', label: 'Fonctions', modules: fonctionsActivables },
];

// null : jamais réglé, donc les modules de départ.
export const modulesAllumes = (modulesActifs) => (Array.isArray(modulesActifs) ? modulesActifs : defaultEtabModuleKeys);

// Les fonctions n'y comptent pas : ce ne sont pas des entrées du menu.
export const nombreModules = (modulesActifs) => {
  const allumes = modulesAllumes(modulesActifs);
  return etabToggleableModules.filter((m) => allumes.includes(m.permKey)).length;
};

export const nombrePersonnes = (etabId, utilisateurs) => (
  (utilisateurs || []).filter((u) => u.actif !== false && (u.etablissementIds || []).includes(etabId)).length
);

// Les établissements désactivés à la fin, puis l'ordre des noms.
export const trierEtablissements = (etablissements) => [...etablissements].sort((a, b) => (
  Number(a.actif === false) - Number(b.actif === false) || String(a.nom || '').localeCompare(String(b.nom || ''), 'fr')
));
