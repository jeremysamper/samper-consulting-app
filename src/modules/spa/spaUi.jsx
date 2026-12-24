import { useEffect, useId, useRef } from 'react';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { st as fenetres } from '../../components/ui/Fenetres.jsx';
import { fenetresVisibles } from '../../components/ui/fenetreOuverte.js';
import Portail from '../../components/ui/Portail.jsx';
import './spa.css';

// ─────────────────────────────────────────────────────────────────────────────
// Pièces partagées du module Spa : fenêtres (au centre, ou en volet à droite
// pour une fiche), mentions, encarts, états vides, statuts des rendez-vous.
// Tout le reste vient de src/components/ui/ et des classes communes d'app.css ;
// les couleurs sont des jetons de l'app.
// ─────────────────────────────────────────────────────────────────────────────

export * from './calculsSpa.js';

// ton : le point de couleur de l'état (Etat). fond : le bloc du planning.
export const STATUTS_RDV = {
  // Demande venue du site du client, en attente de la réception.
  demande: { label: 'À confirmer', ton: 'warning', fond: 'var(--warning-bg)' },
  prevue: { label: 'Prévu', ton: 'info', fond: 'var(--info-bg)' },
  confirmee: { label: 'Confirmé', ton: 'success', fond: 'var(--success-bg)' },
  terminee: { label: 'Terminé', ton: 'neutre', fond: 'var(--selection)' },
  annulee: { label: 'Annulé', ton: 'neutre', fond: 'var(--selection)' },
  absent: { label: 'Absent', ton: 'danger', fond: 'var(--danger-bg)' },
};
export const metaStatutRdv = (s) => STATUTS_RDV[s] || STATUTS_RDV.prevue;

// Une mention : un picto nu et un mot. ton : neutre, bien, alerte, danger.
export function Mention({ icone: Icone, ton = 'neutre', children, ...props }) {
  return (
    <span className="spa-mention" data-ton={ton} {...props}>
      {Icone && <Icone size={16} strokeWidth={1.75} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

// Ce qu'il faut lire avant d'agir : la santé d'un client, une demande à
// confirmer, une préférence. Un ton doux, sans cadre.
export function Encart({ icone: Icone, ton = 'neutre', children, ...props }) {
  return (
    <div className="spa-encart" data-ton={ton} {...props}>
      {Icone && <Icone size={18} strokeWidth={1.75} aria-hidden="true" />}
      <div>{children}</div>
    </div>
  );
}

// Rien à montrer : une phrase, posée à la place de la liste, et le geste qui la
// remplit quand il existe.
export function EtatVide({ titre, texte, action }) {
  return (
    <div className="spa-vide">
      {titre && <h2 className="groupe-titre">{titre}</h2>}
      {texte && <p>{texte}</p>}
      {action}
    </div>
  );
}

export function TitreSection({ children, action }) {
  return (
    <div className="spa-section-tete">
      <h3 className="groupe-titre">{children}</h3>
      {action}
    </div>
  );
}

// ── Fenêtres ──────────────────────────────────────────────────────────────
// Au centre, ou en volet à droite (volet) pour une fiche, qui laisse l'agenda
// en vue. L'en-tête et le pied restent en place, le corps défile. Au téléphone,
// plein écran, ou feuille du bas quand le contenu est court (feuille). Rendue
// dans <body> : la page du Spa est un conteneur de requêtes, une fenêtre fixe
// ne s'y poserait pas sur l'écran.
// La fermeture n'est jamais désactivée, même pendant un enregistrement.
// brut : le titre est une donnée (le nom d'un client), jamais traduite.
// Le geste retour (iPad, Android) referme la fenêtre au lieu de quitter le
// module. Échap ferme la fenêtre du dessus seulement.
export function Modale({ titre, sousTitre = null, brut = false, onClose, children, pied = null, largeur = 560, volet = false, feuille = false }) {
  const mobile = useIsMobile();
  const idTitre = useId();
  useBackLayer(true, onClose, 'spa-fenetre');
  const voileRef = useRef(null);
  const fermerRef = useRef(onClose);
  useEffect(() => { fermerRef.current = onClose; });
  useEffect(() => {
    const echap = (e) => {
      if (e.key !== 'Escape') return;
      if (fenetresVisibles('[data-fenetre]').pop() !== voileRef.current) return;
      fermerRef.current?.();
    };
    document.addEventListener('keydown', echap);
    return () => document.removeEventListener('keydown', echap);
  }, []);
  const aDroite = volet && !mobile;
  const plein = mobile && !feuille;
  return (
    <Portail><div
      ref={voileRef}
      data-fenetre=""
      className={`spa-fenetre-voile${aDroite ? ' spa-fenetre-voile--volet' : ''} ${plein ? 'modal-full-overlay' : 'modal-sheet-overlay'}`}
      style={fenetres.voile}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className={`spa-fenetre${aDroite ? ' spa-fenetre--volet' : ''} ${plein ? 'modal-full' : 'modal-sheet'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        style={{ width: `min(${largeur}px, 100%)` }}
      >
        <div className="spa-fenetre-tete">
          <div style={{ minWidth: 0 }}>
            <h2 id={idTitre} className="spa-fenetre-titre" data-no-translate={brut ? '' : undefined}>{titre}</h2>
            {sousTitre && <div className="spa-fenetre-sous">{sousTitre}</div>}
          </div>
          <button type="button" className="picto" onClick={onClose} aria-label="Fermer" style={{ fontSize: 24, lineHeight: 1 }}>×</button>
        </div>
        <div className="spa-fenetre-corps">{children}</div>
        {pied && <div className="spa-fenetre-pied">{pied}</div>}
      </div>
    </div></Portail>
  );
}

export function Champ({ label, htmlFor, aide, children }) {
  return (
    <div style={{ minWidth: 0 }}>
      {label && <label style={st.label} htmlFor={htmlFor}>{label}</label>}
      {children}
      {aide && <div style={st.aide}>{aide}</div>}
    </div>
  );
}

// Boutons écrits à la main dans les réglages du Spa : un seul plein, les autres
// à même la page (les écrans neufs passent par Btn).
const bouton = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxSizing: 'border-box',
  minHeight: 44, padding: '10px 18px', borderWidth: 0, borderRadius: 'var(--r-full)', cursor: 'pointer',
  fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', lineHeight: 1.25, textDecoration: 'none',
};
const texte = { ...bouton, padding: '10px 8px', background: 'transparent', color: 'var(--lien)' };
const encart = {
  display: 'flex', gap: 10, alignItems: 'flex-start', overflowWrap: 'anywhere', padding: '12px 14px',
  borderRadius: 'var(--r)', color: 'var(--text)', fontSize: 'var(--t2)', lineHeight: 1.5,
};

export const st = {
  label: { display: 'block', marginBottom: 6, color: 'var(--text2)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)' },
  aide: { marginTop: 6, color: 'var(--text2)', fontSize: 'var(--t2)', lineHeight: 1.45 },
  champ: fenetres.champ,
  zone: { ...fenetres.champ, minHeight: 84, padding: '11px 12px', lineHeight: 1.5, resize: 'vertical' },
  grille2: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 14 },
  principal: { ...bouton, background: 'var(--accent)', color: 'var(--on-accent)' },
  secondaire: texte,
  discret: { ...texte, color: 'var(--text2)' },
  danger: { ...texte, color: 'var(--danger-text)' },
  lien: { ...texte, padding: '6px 0', minHeight: 36 },
  encartAttention: { ...encart, background: 'var(--warning-bg-soft)' },
  encartInfo: { ...encart, background: 'var(--zone-demi)' },
  encartDanger: { ...encart, background: 'var(--danger-bg-soft)', color: 'var(--danger-text)' },
  caseLabel: { display: 'flex', alignItems: 'flex-start', gap: 12, minHeight: 44, cursor: 'pointer', color: 'var(--text)', fontSize: 'var(--t2)', lineHeight: 1.5 },
  case: { width: 20, height: 20, margin: '2px 0 0', flexShrink: 0, accentColor: 'var(--accent)' },
};
