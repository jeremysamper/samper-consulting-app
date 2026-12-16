import React from 'react';
import { LIBELLES_STATUTS } from '../../../carteDigitale/statuts.js';
import { zurichDateHeure } from '../../../utils/zurichTime.js';

// Statut d'une version : un point de couleur et son mot. Un statut ne se dit
// jamais par la seule couleur.
const ENCRE = {
  publiee: 'var(--success-text)',
  programmee: 'var(--info-text)',
  brouillon: 'var(--text2)',
  archivee: 'var(--text3)',
};

export function PastilleStatut({ statut }) {
  const encre = ENCRE[statut] || 'var(--text2)';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t1)', color: encre, whiteSpace: 'nowrap' }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 'var(--r-full)', background: encre, flexShrink: 0 }} />
      {LIBELLES_STATUTS[statut] || statut}
    </span>
  );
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
