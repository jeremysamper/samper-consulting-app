import React from 'react';
import { ChevronDown } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import './fenetres.css';

// Les listes où l'on coche des cartes, des plats ou des fiches (exporter,
// rattacher à des plats). Elles se posent dans un .cocher, qui défile seul : le
// champ de recherche et le pied de la fenêtre restent en vue.

// Un titre, son nombre, « Tout cocher », et le dépli quand la liste est longue.
//   pli  : { ouvert, basculer }
//   tout : { coche, basculer, eteint }
//   sous : titre de second rang (une rubrique dans une carte)
export function TeteACocher({ titre, n, brut = false, sous = false, pli = null, tout = null }) {
  const nom = (
    <span className="cocher-nom">
      <span data-no-translate={brut ? '' : undefined}>{titre}</span> <span className="cocher-compte" data-no-translate="">{n}</span>
    </span>
  );
  return (
    <div className="cocher-tete" data-sous={sous ? '' : undefined}>
      {pli ? (
        <button type="button" className="cocher-pli" aria-expanded={pli.ouvert} onClick={pli.basculer}>
          {nom}
          <ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : nom}
      {tout && <Btn onClick={tout.basculer} disabled={tout.eteint}>{tout.coche ? 'Tout décocher' : 'Tout cocher'}</Btn>}
    </div>
  );
}

// Une ligne : la case, le nom, son détail dessous, ce qui se compte à droite.
//   fige : cochée d'office, ne se décoche pas ; vide : rien à prendre
//   geste : un bouton à part, au bout de la ligne
export function LigneACocher({ nom, detail = null, droite = null, coche, fige = false, vide = false, onBasculer, geste = null }) {
  return (
    <div className="cocher-ligne" data-vide={vide ? '' : undefined}>
      <label>
        <input type="checkbox" checked={coche} disabled={fige || vide} onChange={onBasculer} />
        <span className="rangee-corps">
          <span>{nom}</span>
          {detail && <span className="rangee-detail">{detail}</span>}
        </span>
        {droite != null && <span className="rangee-droite rangee-detail">{droite}</span>}
      </label>
      {geste}
    </div>
  );
}
