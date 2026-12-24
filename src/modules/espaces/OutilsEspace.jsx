import React from 'react';
import NavBadge from '../../components/nav/NavBadge.jsx';
import { useShell } from '../../layouts/ShellContext.js';
import { getModuleIcon } from '../moduleIcons.js';

// Les modules de l'espace, sur un seul bandeau, dans l'ordre du menu. L'espace
// Administratif montre aussi les outils du consultant, qui n'ont pas d'espace.
export default function OutilsEspace({ espace }) {
  const { getLabelForModule, badges, setPage, espaces } = useShell();
  const outils = espace.id === 'administratif' ? espaces.menu.globaux.filter((i) => i.id === 'consultant_tools') : [];
  const items = [...espace.items, ...outils];
  if (!items.length) return null;
  return (
    <section className="esp-outils" aria-labelledby={`esp-outils-${espace.id}`}>
      <h3 id={`esp-outils-${espace.id}`} className="esp-sous-titre">Modules</h3>
      <div className="accueil-grille">
        {items.map((item) => {
          const Icone = getModuleIcon(item.id);
          return (
            <button key={item.id} type="button" className="accueil-tuile esp-tuile" data-module-id={item.id} onClick={() => setPage(item.id)}>
              <span className="accueil-tuile-picto" aria-hidden="true"><Icone size={22} strokeWidth={1.75} /></span>
              <span>{getLabelForModule(item.id, item.label)}</span>
              <NavBadge itemId={item.id} badges={badges} />
            </button>
          );
        })}
      </div>
    </section>
  );
}
