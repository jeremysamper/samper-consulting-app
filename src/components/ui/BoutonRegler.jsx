import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Btn } from './index.jsx';
import { getPermissionsForRole } from '../../data/demoData.js';
import { useShell } from '../../layouts/ShellContext.js';
import { useGestesCoque } from '../../layouts/gestesCoque.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { SECTIONS } from '../../modules/compte/registreReglages.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Régler » : le raccourci d'un module vers sa section de la page des
// réglages, en une touche (plan 15, lot 2). Rendu seulement pour qui ouvre
// cette section : la garde est celle du registre, jamais recopiée. Le geste
// retour ramène au module. parDessus : depuis un écran de travail, pour que
// cet écran garde son entrée d'historique.
// Au téléphone, la coque des espaces le prend dans son menu « … » (« Régler ce
// module », gestesCoque.js), au même endroit pour tous les modules.
// ─────────────────────────────────────────────────────────────────────────────

export function peutOuvrirSection(sectionId, { user, etablissement, shellMode }) {
  const section = SECTIONS.find((s) => s.id === sectionId);
  if (!section || !user) return false;
  try {
    return section.garde({ user, permissions: getPermissionsForRole(user.role), etablissement, shellMode }) === true;
  } catch {
    return false;
  }
}

// Une rangée qui ne porte que « Régler » : rendue seulement si le bouton
// l'est, pour ne pas laisser un vide qui repousse l'écran chez qui ne règle pas.
export function LigneRegler({ section, user, etablissement, className = 'module-actions no-print', style }) {
  const shell = useShell();
  if (!peutOuvrirSection(section, { user, etablissement, shellMode: shell?.mode || 'ordinateur' })) return null;
  const bouton = <BoutonRegler section={section} user={user} etablissement={etablissement} />;
  return shell?.poserGestes ? bouton : <div className={className} style={style}>{bouton}</div>;
}

export default function BoutonRegler({ section, user, etablissement, parDessus = false, style }) {
  const shell = useShell();
  const permis = peutOuvrirSection(section, { user, etablissement, shellMode: shell?.mode || 'ordinateur' });
  const ouvrir = () => ouvrirCompte(section, { parDessus });
  const dansLaCoque = useGestesCoque('regler', permis ? [{ titre: 'Régler ce module', Icone: SlidersHorizontal, onClick: ouvrir }] : null);
  if (!permis || dansLaCoque) return null;
  return (
    <Btn
      variant="ghost"
      onClick={ouvrir}
      style={{ minHeight: 44, flexShrink: 0, ...style }}
    >
      Régler
    </Btn>
  );
}
