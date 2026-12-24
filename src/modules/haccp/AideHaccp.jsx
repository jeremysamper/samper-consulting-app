import React from 'react';
import { X } from 'lucide-react';
import { readText, writeText } from '../../utils/storage.js';
import { Btn, Panneau } from '../../components/ui/index.jsx';
import { AIDE_HACCP_CLE } from './HACCP.constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// Aide « Premiers pas » : à quoi sert le registre, les deux gestes
// courants et la conduite à tenir hors plage, pour qui ouvre HACCP sans
// formation. Sous la carte « Maintenant », jamais au-dessus : le gros bouton
// reste visible sans défiler, même à la première visite.
//
// Refermée par « Fermer » ou « x », mémorisée par personne et par
// appareil (clé sc_haccp_aide_vue_<id>, valeur '1') ; « Revoir l'aide » en bas
// de l'accueil la rouvre. Crochet du banc : data-haccp-aide.
// ─────────────────────────────────────────────────────────────────────────────

export function useAideHaccp(userId) {
  const cle = AIDE_HACCP_CLE + (userId || 'anonyme');
  const [visible, setVisible] = React.useState(() => readText(cle, '') !== '1');
  const fermer = React.useCallback(() => { writeText(cle, '1'); setVisible(false); }, [cle]);
  const revoir = React.useCallback(() => setVisible(true), []);
  return { visible, fermer, revoir };
}

export default function AideHaccp({ onFermer }) {
  return (
    <aside data-haccp-aide="" style={{ minWidth: 0 }}>
      <Panneau className="doux" style={st.aide}>
        <div style={st.tete}>
          <div style={st.encadre}>
            <h3 style={st.titre}>Premiers pas</h3>
            <p style={st.texte}>Le registre HACCP sert de preuve en cas de contrôle.</p>
            <ol style={st.liste}>
              <li>Relevez la température des frigos aux heures indiquées en haut de l&apos;écran.</li>
              <li>Imprimez une étiquette pour chaque préparation mise en boîte.</li>
            </ol>
            <p style={st.texte}>Température anormale : choisissez l&apos;action faite et prévenez le chef.</p>
          </div>
          <button type="button" data-cadre="" aria-label="Fermer l'aide" style={st.fermer} onClick={onFermer}>
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div style={st.pied}>
          <Btn variant="ghost" onClick={onFermer} style={st.compris}>Fermer</Btn>
        </div>
      </Panneau>
    </aside>
  );
}

const st = {
  aide: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, color: 'var(--text)' },
  tete: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  encadre: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--t2)', maxWidth: 780 },
  titre: { margin: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', lineHeight: 1.3 },
  fermer: {
    width: 44, height: 44, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    border: 'none', borderRadius: 'var(--r)', background: 'transparent', color: 'var(--text2)', cursor: 'pointer',
  },
  texte: { margin: 0, fontSize: 'var(--t2)', lineHeight: 1.4 },
  liste: { margin: 0, paddingLeft: 20, fontSize: 'var(--t2)', lineHeight: 1.4, display: 'flex', flexDirection: 'column', gap: 3 },
  pied: { display: 'flex' },
  compris: { minHeight: 44, fontSize: 'var(--t2)' },
};
