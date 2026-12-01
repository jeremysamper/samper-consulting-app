import React from 'react';
import { categorieDePage } from '../modules/moduleConfig.js';
import { readText, writeText } from '../utils/storage.js';

// ─────────────────────────────────────────────────────────────────────────────
// Catégorie dépliée du menu (refonte de la navigation, 01.12.2026). Une seule
// à la fois, pour que le menu reste court et tienne sans défiler : arriver sur
// un module déplie sa catégorie et replie les autres ; un toucher sur le titre
// d'une catégorie la déplie ou la replie.
//
// Gardée sur le poste (sc_nav_categorie), comme le menu déplié de l'ordinateur
// (sc_menu_deplie) : l'accueil du téléphone se rouvre sur la catégorie du
// dernier module ouvert. Une préférence d'affichage, jamais une donnée.
// ─────────────────────────────────────────────────────────────────────────────

const CLE = 'sc_nav_categorie';

function garder(id) {
  writeText(CLE, id || '');
}

export function useCategorieOuverte(currentPage) {
  const [ouverte, setOuverte] = React.useState(() => readText(CLE, '') || null);
  const active = categorieDePage(currentPage);

  // Arrivée sur un module : sa catégorie se déplie. Rejoué à chaque page, pas
  // seulement au changement de catégorie : une catégorie repliée à la main
  // reste repliée tant qu'on reste sur la page, se rouvre à la suivante.
  React.useEffect(() => {
    if (!active) return;
    setOuverte(active);
    garder(active);
  }, [active, currentPage]);

  const basculer = React.useCallback((id) => {
    setOuverte((avant) => {
      const suivante = avant === id ? null : id;
      garder(suivante);
      return suivante;
    });
  }, []);

  return { ouverte, active, basculer };
}
