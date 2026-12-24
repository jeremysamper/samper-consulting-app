import React from 'react';
import { ZONES_PRINCIPALES } from './zones.js';

// Zones d'un produit : un toucher range, un second toucher retire. Plusieurs
// zones peuvent être choisies (le même produit au froid positif et au froid
// négatif). Remplace la liste déroulante du mode « Ranger » : deux gestes et un
// défilement de moins par produit.
//
// Les quatre zones du tour sont toujours là ; une autre zone déjà portée par le
// produit (Réserve, Bar...) s'affiche à la suite, cochée, pour pouvoir la retirer.

// `libelleIds` : identifiants du nom composé du groupe (aria-labelledby), à la
// place de « Zones - nom » assemblé, qui partirait au traducteur pour chaque produit.
export default function CasesZones({ zones, onChange, nom, disabled = false, libelleIds = null }) {
  const actives = zones || [];
  const liste = [...ZONES_PRINCIPALES, ...actives.filter(z => !ZONES_PRINCIPALES.includes(z))];
  const basculer = (z) => {
    const suite = actives.includes(z) ? actives.filter(x => x !== z) : [...actives, z];
    // Ordre du tour, pas ordre des taps : la première zone est celle des exports.
    onChange(liste.filter(x => suite.includes(x)));
  };
  return (
    <div role="group" {...(libelleIds ? { 'aria-labelledby': libelleIds } : { 'aria-label': `Zones - ${nom}` })} className="mots cpt-zones">
      {liste.map(z => {
        const on = actives.includes(z);
        return (
          <button
            key={z}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => basculer(z)}
          >
            {z}
          </button>
        );
      })}
    </div>
  );
}
