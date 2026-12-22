import React from 'react';
import usePiluleGlissante from '../../hooks/usePiluleGlissante.js';
import useOngletEnVue from '../../hooks/useOngletEnVue.js';
import { idPageEspace } from '../../utils/espaces.js';

// Le bandeau des espaces : Cuisine, Salle, Chambres, Administratif, dans cet
// ordre, seulement ceux qui servent à la personne. Un toucher ouvre l'accueil
// de l'espace. Un seul espace : rien à choisir, pas de bandeau.
export default function BandeauEspaces({ espaces, courant, onPage, dessous = false }) {
  const rangee = React.useRef(null);
  const pilule = React.useRef(null);
  usePiluleGlissante(rangee, pilule, { selecteur: '.sc-espace[aria-current]', cle: courant, forme: `${espaces.map((e) => e.id).join(',')}|${dessous}` });
  useOngletEnVue(rangee, `${courant}|${espaces.length}|${dessous}`);
  if (espaces.length < 2) return null;
  return (
    <nav ref={rangee} className="sc-espaces" data-dessous={dessous ? '' : undefined} aria-label="Espaces de travail">
      <span ref={pilule} className="mvt-pilule" aria-hidden="true" />
      {espaces.map((espace) => (
        <button
          key={espace.id}
          type="button"
          className="sc-espace"
          data-espace={espace.id}
          aria-current={espace.id === courant ? 'true' : undefined}
          onClick={(e) => { e.stopPropagation(); onPage(idPageEspace(espace.id)); }}
        >
          {espace.label}
        </button>
      ))}
    </nav>
  );
}
