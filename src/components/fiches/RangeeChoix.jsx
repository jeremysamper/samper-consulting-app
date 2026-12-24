import React from 'react';
import usePiluleGlissante from '../../hooks/usePiluleGlissante.js';
import useOngletEnVue from '../../hooks/useOngletEnVue.js';
import './colonnes.css';

// ─── RangeeChoix : un choix écrit à même la page ────────────────────────────
// Les catégories d'une carte, les sous-recettes d'un plat : des mots, sans
// cadre autour. Le choisi se lit à son encre pleine et au trait court sous
// lui, comme l'espace ouvert dans la barre du haut.
//   items    : [{ id, label, nombre? }]
//   surLignes: les choix passent à la ligne au lieu de défiler (toutes les
//              sous-recettes restent sous les yeux)
export default function RangeeChoix({ items, choisi, onChoisir, nom, surLignes = false }) {
  const rangee = React.useRef(null);
  const trait = React.useRef(null);
  const forme = `${items.map((i) => `${i.id}:${i.label}`).join('|')}|${surLignes}`;
  usePiluleGlissante(rangee, trait, { selecteur: '[aria-pressed="true"]', cle: choisi, forme });
  useOngletEnVue(rangee, `${choisi}|${forme}`);
  return (
    <div ref={rangee} className="rg no-print" role="group" aria-label={nom} data-lignes={surLignes ? '' : undefined}>
      <span ref={trait} className="mvt-pilule" aria-hidden="true" />
      {items.map((i) => (
        <button key={i.id} type="button" className="rg-choix" aria-pressed={i.id === choisi} onClick={() => onChoisir(i.id)}>
          <span>{i.label}</span>
          {i.nombre != null && <span className="rg-nombre" data-no-translate="">{i.nombre}</span>}
        </button>
      ))}
    </div>
  );
}
