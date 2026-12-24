import React from 'react';
import { Btn, encadreStyle } from '../../components/ui/index.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Remplacer un absent (lot RH-R1) : le seul point d'entrée posé dans le
// Planning, dans le détail et dans la fiche d'un horaire. Rendu par l'appelant
// seulement quand peutRemplacer (regles.js) le permet.
// ─────────────────────────────────────────────────────────────────────────────

export default function BandeauRemplacer({ onClick }) {
  return (
    <div style={s.bandeau} data-remplacer-entree="">
      <span style={s.texte}>Absence imprévue : proposez ce service à l’équipe.</span>
      <Btn onClick={onClick} style={s.bouton}>Remplacer</Btn>
    </div>
  );
}

const s = {
  bandeau: { ...encadreStyle('info'), display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0 12px', paddingBlock: 4 },
  texte: { flex: '1 1 220px', fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.4, minWidth: 0 },
  bouton: { flexShrink: 0, minHeight: 44, marginInline: -8 },
};
