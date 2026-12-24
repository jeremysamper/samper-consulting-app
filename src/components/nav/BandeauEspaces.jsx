import React from 'react';
import usePiluleGlissante from '../../hooks/usePiluleGlissante.js';
import useOngletEnVue from '../../hooks/useOngletEnVue.js';
import { idPageEspace } from '../../utils/espaces.js';
import { ICONES_ESPACES } from './iconesEspaces.js';

// Le bandeau des espaces : Cuisine, Salle, Chambres, Administratif, dans cet
// ordre, seulement ceux qui servent à la personne. Un toucher ouvre l'accueil
// de l'espace. Un seul espace : rien à choisir, pas de bandeau.
//   place  : 'tete', dans la barre du haut ; 'dessous', sur sa propre ligne ;
//            'bas', au pied du téléphone, un picto au-dessus de chaque nom
//   aLire  : un message ou une alerte attend sur l'accueil de l'espace ouvert
//            (la barre du haut, qui le dit d'habitude, est cachée)
export default function BandeauEspaces({ espaces, courant, onPage, place = 'tete', aLire = false }) {
  const rangee = React.useRef(null);
  const pilule = React.useRef(null);
  usePiluleGlissante(rangee, pilule, { selecteur: '.sc-espace[aria-current]', cle: courant, forme: `${espaces.map((e) => e.id).join(',')}|${place}` });
  useOngletEnVue(rangee, `${courant}|${espaces.length}|${place}`);
  if (espaces.length < 2) return null;
  return (
    <nav ref={rangee} className="sc-espaces" data-place={place} aria-label="Espaces de travail">
      <span ref={pilule} className="mvt-pilule" aria-hidden="true" />
      {espaces.map((espace) => {
        const Icone = place === 'bas' ? ICONES_ESPACES[espace.icone || espace.id] : null;
        const ouvert = espace.id === courant;
        return (
          <button
            key={espace.id}
            type="button"
            className="sc-espace"
            data-espace={espace.id}
            aria-current={ouvert ? 'true' : undefined}
            onClick={(e) => { e.stopPropagation(); onPage(idPageEspace(espace.id)); }}
          >
            {Icone && <Icone size={24} strokeWidth={1.75} aria-hidden="true" />}
            <span>{espace.label}</span>
            {ouvert && aLire && <span className="sc-espace-point" role="img" aria-label="Un message ou une alerte à lire" />}
          </button>
        );
      })}
    </nav>
  );
}
