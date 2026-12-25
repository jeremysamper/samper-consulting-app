import React from 'react';
import { useApparenceCompte } from '../apparence/ContexteApparence.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { mouvementReduit, reglages } from '../../utils/mouvement.js';
import { fenetresVisibles } from './fenetreOuverte.js';
import Portail from './Portail.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Fenêtres d'actions (Planning, puis tous les modules) : centrées sur
// ordinateur, tiroir du bas sur téléphone
// (modal-sheet). Rendues dans <body> : sur téléphone la barre d'actions défile
// et couperait tout ce qui est posé dedans. Se ferment par ×, Échap, un tap à
// côté ou le geste retour.
//
// Dans la page des réglages (EnSection), la fenêtre d'un réglage devient une
// section : même corps, même pied, posés dans la page, sans voile, sans portail
// et sans entrée d'historique. Seule l'enveloppe change. Une fenêtre ouverte
// depuis la section (un formulaire, une confirmation) reste une vraie fenêtre.
// ─────────────────────────────────────────────────────────────────────────────

const ContexteSection = React.createContext(false);

export function EnSection({ children }) {
  return <ContexteSection.Provider value>{children}</ContexteSection.Provider>;
}

export function useEnSection() {
  return React.useContext(ContexteSection);
}

// brut : le titre est un nom (une personne, une table), jamais traduit.
// titreMasque : le titre nomme la fenêtre (aria-label) sans être affiché, quand
// le corps pose son propre titre (note de mise à jour).
// zIndex : pour une fenêtre ouverte depuis une feuille posée plus haut que les
// fenêtres (l'encaissement de la caisse est à 1200).
export function Fenetre({ id, titre, sousTitre, onClose, largeur = 460, children, pied = null, titreMasque = false, zIndex = null, brut = false }) {
  const enSection = React.useContext(ContexteSection);
  // Un nom, ou un titre fait de plusieurs nœuds, nomme la fenêtre par ce qui est
  // affiché : son texte ne part pas au traducteur.
  const idTitre = React.useId();
  const parNoeud = !titreMasque && (brut || typeof titre !== 'string');
  const apparence = useApparenceCompte();
  const verre = apparence?.choix?.image && apparence.choix.mode !== 'opaque' ? apparence.choix.mode : undefined;
  useBackLayer(!enSection, onClose, id);
  const voileRef = React.useRef(null);
  // Sortie : fermée par son voile, sa croix ou Échap, la fenêtre s'efface
  // (data-sortie, app.css) puis onClose est appelé, après un délai court et
  // borné, jamais à la fin d'une animation que le navigateur peut figer. Une
  // fermeture décidée par l'appelant (après un enregistrement, par le geste
  // retour) reste immédiate. Animations réduites : aucune attente.
  const [sortie, setSortie] = React.useState(false);
  const minuteur = React.useRef(null);
  const onCloseRef = React.useRef(onClose);
  React.useEffect(() => { onCloseRef.current = onClose; });
  React.useEffect(() => () => clearTimeout(minuteur.current), []);
  const fermer = React.useCallback(() => {
    if (minuteur.current) return;
    if (mouvementReduit()) { onCloseRef.current?.(); return; }
    let delai = 140;
    try { delai = Math.min(200, reglages(voileRef.current).d1); } catch { /* délai d'origine */ }
    setSortie(true);
    minuteur.current = setTimeout(() => {
      minuteur.current = null;
      onCloseRef.current?.();
      // L'appelant peut garder la fenêtre ouverte (fermeture refusée) : elle
      // revient à l'écran.
      setSortie(false);
    }, delai);
  }, []);
  React.useEffect(() => {
    if (enSection) return undefined;
    // Échap ferme la fenêtre du dessus seulement : une fenêtre ouverte depuis
    // une autre (« Gérer » dans une fiche) ne referme pas les deux d'un coup.
    const echap = (e) => {
      if (e.key !== 'Escape') return;
      if (fenetresVisibles('[data-fenetre]').pop() !== voileRef.current) return;
      fermer();
    };
    document.addEventListener('keydown', echap);
    return () => document.removeEventListener('keydown', echap);
  }, [fermer, enSection]);
  if (enSection) {
    return (
      <ContexteSection.Provider value={false}>
        <div data-section-fenetre={id || ''} style={{ ...st.enSection, maxWidth: Math.max(largeur, 560) }}>
          {sousTitre && <div style={{ ...st.sousTitre, marginTop: 0 }}>{sousTitre}</div>}
          <div style={st.corps}>{children}</div>
          {pied && <div style={st.pied}>{pied}</div>}
        </div>
      </ContexteSection.Provider>
    );
  }
  return (
    <Portail><div ref={voileRef} data-fenetre="" data-jouanet-verre-fenetre={verre} data-sortie={sortie ? '' : undefined} className="modal-sheet-overlay" style={zIndex ? { ...st.voile, zIndex } : st.voile} onClick={(e) => { if (e.target === e.currentTarget) fermer(); }}>
      <div className="modal-sheet fenetre" style={{ ...st.fenetre, width: `min(${largeur}px, 100%)` }} role="dialog" aria-modal="true" aria-label={parNoeud ? undefined : titre} aria-labelledby={parNoeud ? idTitre : undefined}>
        {/* Le titre et la croix en haut, les gestes en bas : ils restent en vue
            quand un long formulaire défile (app.css, .fenetre-tete). */}
        <div className="fenetre-tete">
          <button type="button" onClick={fermer} aria-label="Fermer" style={st.fermer}>×</button>
          {!titreMasque && <div id={parNoeud ? idTitre : undefined} data-no-translate={brut ? '' : undefined} style={st.titre}>{titre}</div>}
          {sousTitre && <div style={{ ...st.sousTitre, marginTop: 4 }}>{sousTitre}</div>}
        </div>
        <div style={st.corps}>{children}</div>
        {pied && <div className="fenetre-pied" style={st.pied}>{pied}</div>}
      </div>
    </div></Portail>
  );
}

export { fen } from './fenetreStyles.js';

// Liste de choix d'une fenêtre : un titre en gras, une ligne d'explication.
export function Choix({ titre, detail, onClick, danger = false, actif = false, disabled = false }) {
  return (
    <button
      type="button"
      style={{ ...st.choix, ...(disabled ? { opacity: 0.65, cursor: 'default' } : null) }}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      aria-current={actif ? 'true' : undefined}
    >
      <span style={{ ...st.choixTitre, ...(danger ? { color: 'var(--danger-strong)' } : null), ...(actif ? st.choixActif : null) }}>{titre}</span>
      {detail && <span style={st.choixDetail}>{detail}</span>}
    </button>
  );
}

// Bouton nommé qui ouvre une fenêtre de choix rangés par sections.
// sections = [{ titre?, items: [{ titre, detail?, onClick, danger? } | null] }]
// disabled : le bouton déclencheur reste visible mais inactif (export en cours).
// ariaLabel : nom accessible quand le bouton ne porte qu'un picto.
export function BoutonActions({ id, label, ariaLabel, className, style, disabled = false, titre, sousTitre, brut = false, sections }) {
  const [ouvert, setOuvert] = React.useState(false);
  const fermer = React.useCallback(() => setOuvert(false), []);
  const visibles = sections
    .map(s => ({ ...s, items: (s.items || []).filter(Boolean) }))
    .filter(s => s.items.length);
  if (!visibles.length) return null;
  return (
    <>
      <button type="button" data-geste={id} className={className} style={style} disabled={disabled} onClick={() => setOuvert(true)} aria-haspopup="dialog" aria-expanded={ouvert} aria-label={ariaLabel} title={ariaLabel}>
        {label}
      </button>
      {ouvert && (
        <Fenetre id={id} titre={titre} sousTitre={sousTitre} brut={brut} onClose={fermer}>
          {visibles.map((s, i) => (
            <div key={s.titre || i} style={st.section}>
              {s.titre && <div style={st.sectionTitre}>{s.titre}</div>}
              {s.items.map(it => (
                <Choix key={it.titre} {...it} onClick={() => { fermer(); it.onClick(); }} />
              ))}
            </div>
          ))}
        </Fenetre>
      )}
    </>
  );
}

// Groupe d'options exclusives (radio), en lignes lisibles au doigt.
export function Options({ nom, valeur, onChange, options }) {
  return (
    <div style={st.options} role="radiogroup" aria-label={nom}>
      {options.filter(Boolean).map(o => (
        <label key={o.v} style={{ ...st.option, ...(valeur === o.v ? st.optionActive : null) }}>
          <input type="radio" name={nom} checked={valeur === o.v} onChange={() => onChange(o.v)} style={st.radio} />
          <span style={{ display: 'flex', flex: '1 1 auto', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span style={st.optionTitre}>{o.label}</span>
            {o.detail && <span style={st.optionDetail}>{o.detail}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

// Styles partagés des fenêtres et de leurs formulaires, écrits par les jetons
// de la direction Galet (.claude/rules/direction-galet.md) : fenêtre à rayon
// --r-xl et ombre --sh-lg, titre sans serif en --g3, champ à rayon --r et à
// contour --champ-bord sur fond --surface, boutons en pilule, le secondaire
// par les jetons --btn-*, l'aplat sombre pour l'action principale. Un contour
// s'écrit en borderWidth, borderStyle et borderColor : un appelant peut en
// changer la seule couleur (npm run lint:borders).
export const st = {
  voile: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 },
  enSection: { display: 'flex', flexDirection: 'column', gap: 12, width: '100%', minWidth: 0, boxSizing: 'border-box' },
  // Une fenêtre flotte : c'est elle, avec les menus, qui porte une ombre.
  fenetre: { position: 'relative', maxHeight: '88vh', overflowY: 'auto', background: 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-xl)', boxShadow: 'var(--sh-lg)', padding: '20px 18px 18px', display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box' },
  fermer: { position: 'absolute', top: 6, right: 8, width: 44, height: 44, border: 'none', background: 'transparent', color: 'var(--text2)', fontSize: 24, cursor: 'pointer', lineHeight: 1 },
  titre: { fontSize: 'var(--t4)', fontWeight: 'var(--g2)', lineHeight: 1.25, paddingRight: 36, color: 'var(--text)', fontFamily: 'var(--font)' },
  sousTitre: { fontSize: 'var(--t2)', lineHeight: 1.45, color: 'var(--text2)', marginTop: -8 },
  corps: { display: 'flex', flexDirection: 'column', gap: 14 },
  pied: { display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', paddingTop: 4 },
  section: { display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 },
  sectionTitre: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)', marginTop: 2 },
  // Un choix est une ligne de liste, sans cadre ni filet : son titre en gras
  // suffit à le séparer du précédent.
  choix: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3, width: '100%', textAlign: 'left', padding: '12px 0', minHeight: 52, background: 'transparent', borderWidth: 0, borderRadius: 0, cursor: 'pointer', fontFamily: 'var(--font)', flexShrink: 0, boxSizing: 'border-box' },
  choixActif: { textDecoration: 'underline', textDecorationThickness: 3, textUnderlineOffset: 6, textDecorationColor: 'var(--accent-encre)' },
  choixTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  choixDetail: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.4, whiteSpace: 'normal' },
  options: { display: 'flex', flexDirection: 'column', gap: 2 },
  option: { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 2px', cursor: 'pointer', minHeight: 44, boxSizing: 'border-box' },
  optionActive: {},
  radio: { width: 18, height: 18, marginTop: 1, flexShrink: 0, accentColor: 'var(--accent)' },
  optionTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' },
  optionDetail: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.4 },
  label: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)' },
  champ: { width: '100%', padding: '10px 12px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'var(--surface)', color: 'var(--text)', fontFamily: 'var(--font)', fontSize: 'var(--t2)', boxSizing: 'border-box', minHeight: 44 },
  primaire: { padding: '11px 18px', background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 'var(--r-full)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', cursor: 'pointer', fontFamily: 'var(--font)', minHeight: 44 },
  // L'état éteint du bouton secondaire (texte et contour effacés) vit dans
  // app.css, accroché au contour --btn-bord écrit ici.
  secondaire: { padding: '11px 16px', background: 'var(--btn-fond)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', color: 'var(--btn-texte)', borderRadius: 'var(--r-full)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)', minHeight: 44 },
  apercu: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  remarque: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.5 },
};
