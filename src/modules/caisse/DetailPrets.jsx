import React from 'react';
import { libelleMode } from './reglages.js';
import { quantiteLisible } from './alertesPretes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Détail des plats prêts d'une tablée (02.12.2026) : un rang par tour, le nom
// du mode, puis chaque plat avec sa quantité. Lit etatTicket(...).groupesPrets
// (alertesPretes.js). Aucun geste ici : servir reste facultatif, la clôture du
// ticket retire les alertes.
// ─────────────────────────────────────────────────────────────────────────────

export default function DetailPrets({ groupes, reglages = null, style = null }) {
  if (!groupes?.length) return null;
  return (
    <span style={{ ...st.liste, ...style }} data-prets-detail="">
      {groupes.map((g) => (
        <span key={g.suite ?? 0} style={st.rang} data-prets-tour={g.suite ?? ''}>
          <span style={st.mode}>{libelleMode(reglages, g.suite || 1)}</span>
          {g.articles.map((a, i) => (
            <span key={a.libelle + i} style={st.article}>
              <span style={st.num}>{quantiteLisible(a.quantite)}</span>{' '}
              <span data-no-translate>{a.libelle}</span>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

const st = {
  liste: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  rang: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8, rowGap: 0, fontSize: 'var(--t1)', color: 'var(--text2)', minWidth: 0 },
  mode: { color: 'var(--text)', fontWeight: 'var(--g2)' },
  // Un nom long passe à la ligne dans sa colonne : sur une seule ligne, il sortait de la liste.
  article: { minWidth: 0 },
  num: { fontFamily: 'var(--font-num)' },
};
