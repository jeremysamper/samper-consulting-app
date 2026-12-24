import React from 'react';
import { Etat } from '../../../components/ui/index.jsx';
import { LIBELLES_STATUTS } from '../../../carteDigitale/statuts.js';
import { zurichDateHeure } from '../../../utils/zurichTime.js';

// Statut d'une version : un point de couleur et son mot. Un statut ne se dit
// jamais par la seule couleur.
const TON = { publiee: 'success', programmee: 'info' };

export function PastilleStatut({ statut }) {
  return <Etat ton={TON[statut] || 'neutre'}>{LIBELLES_STATUTS[statut] || statut}</Etat>;
}

const leA = (iso) => {
  const { date, heure } = zurichDateHeure(iso);
  return `le ${date} à ${heure}`;
};

// Quand, en mots, à l'heure de Zurich.
export function quandVersion(v) {
  if (!v) return '';
  if (v.statut === 'programmee') return `En ligne ${leA(v.mise_en_ligne_le)}`;
  if (v.statut === 'publiee') return `En ligne depuis ${leA(v.mise_en_ligne_le)}`;
  if (v.statut === 'archivee') return `Mise en ligne ${leA(v.mise_en_ligne_le)}`;
  return v.modifie_le ? `Modifiée ${leA(v.modifie_le)}` : '';
}
