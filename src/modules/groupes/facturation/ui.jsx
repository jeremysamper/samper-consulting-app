import { Etat, encadreStyle } from '../../../components/ui/index.jsx';
import { st } from '../../../components/ui/Fenetres.jsx';

// Pièces communes des écrans de devis et de factures (jetons d'app.css). Un
// statut se dit par un point de couleur et son texte.

const TONS = { neutre: 'neutre', info: 'info', succes: 'success', alerte: 'warning', danger: 'danger' };
const ENCADRES = { info: 'info', succes: 'succes', alerte: 'alerte', danger: 'erreur' };

export const TON_DEVIS = { brouillon: 'neutre', envoye: 'info', accepte: 'succes', refuse: 'neutre', expire: 'alerte' };
export const TON_FACTURE = { prevue: 'neutre', a_payer: 'info', partiel: 'alerte', payee: 'succes', en_retard: 'danger', annulee: 'neutre' };

export const Pastille = ({ ton = 'neutre', children }) => <Etat ton={TONS[ton] || 'neutre'}>{children}</Etat>;

export function Champ({ label, children, style }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, ...style }}>
      <span style={st.label}>{label}</span>
      {children}
    </label>
  );
}

export const sf = {
  champ: st.champ,
  // Champ d'un document figé (devis accepté) : sur la piste, sans contour,
  // pour qu'il ne se lise pas comme modifiable.
  // Ce qui est figé se lit comme un texte : ni fond ni contour, et l'encre
  // entière (Safari pâlit un champ désactivé).
  champFige: {
    ...st.champ, padding: '6px 0', background: 'transparent', borderColor: 'transparent', color: 'var(--text)',
    WebkitTextFillColor: 'var(--text)', opacity: 1, appearance: 'none', cursor: 'default',
  },
  zone: { ...st.champ, minHeight: 72, resize: 'vertical', lineHeight: 1.45 },
  petit: { ...st.champ, minHeight: 40, padding: '8px 10px' },
  nombre: { ...st.champ, minHeight: 40, padding: '8px 10px', textAlign: 'right', fontFamily: 'var(--font-num)', fontVariantNumeric: 'tabular-nums' },
  chiffre: { fontFamily: 'var(--font-num)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  titreBloc: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  remarque: st.remarque,
  ligneTotal: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12,
    fontSize: 'var(--t2)', color: 'var(--text2)',
  },
  total: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12,
    fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)',
  },
  encart: (ton) => ({ ...encadreStyle(ENCADRES[ton] || 'info'), fontSize: 'var(--t2)', lineHeight: 1.5 }),
  // Un picto seul, sans case, dans sa cible.
  suppr: {
    width: 40, height: 40, padding: 0, borderWidth: 0, background: 'transparent', color: 'var(--text2)', cursor: 'pointer',
    fontSize: 'var(--t4)', lineHeight: 1, fontFamily: 'var(--font)',
  },
};
