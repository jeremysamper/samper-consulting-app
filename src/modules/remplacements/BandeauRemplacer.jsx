import React from 'react';
import { Btn } from '../../components/ui/index.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Remplacer un absent (lot RH-R1) : le seul point d'entrée posé dans le
// Planning, dans le détail et dans la fiche d'un horaire. Rendu par l'appelant
// seulement quand peutRemplacer (regles.js) le permet.
// ─────────────────────────────────────────────────────────────────────────────

export default function BandeauRemplacer({ onClick }) {
  return (
    <div style={s.bandeau} data-remplacer-entree="">
      <span style={s.texte}>Absence imprévue : proposez ce service à l'équipe.</span>
      <Btn onClick={onClick} style={s.bouton}>Remplacer</Btn>
    </div>
  );
}

const s = {
  bandeau: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    background: 'var(--piste)', borderRadius: 'var(--r)', padding: '10px 12px',
  },
  texte: { flex: '1 1 auto', fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.4, minWidth: 0 },
  bouton: { flexShrink: 0, minHeight: 40, fontSize: 'var(--t2)' },
};
