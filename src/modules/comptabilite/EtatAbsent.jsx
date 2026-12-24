import React from 'react';
import { MESSAGE_ABSENTE } from './comptaService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Migration 20261030_comptabilite pas encore appliquée (D7) : l'écran le dit
// en une phrase, jamais une liste vide ni un plantage. `bandeau` : la version
// longue en tête de l'accueil, qui dit aussi ce qui se lit déjà.
// ─────────────────────────────────────────────────────────────────────────────

export default function EtatAbsent({ bandeau = false, children }) {
  return (
    <div role="status" data-compta-absente="" className="phrase" data-ton="warning">
      <span>{MESSAGE_ABSENTE}</span>
      {bandeau && (
        <>
          {' '}
          <span>Les achats et les marges sont déjà disponibles.</span>
        </>
      )}
      {children ? <> {children}</> : null}
    </div>
  );
}
