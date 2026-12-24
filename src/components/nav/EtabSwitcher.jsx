import React from 'react';
import { Check, ChevronDown } from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// Titre de la page + établissement courant, en haut de l'écran au téléphone
// (à l'ordinateur et à la tablette, l'établissement est dans BarreEspaces).
//
//   ligne 1 : titre du module
//   ligne 2 : l'établissement, à même la barre ; sa couleur et un chevron
//             s'il y en a plusieurs
//
//   - un seul établissement : simple repère, rien à choisir ;
//   - plusieurs : le bloc entier est un bouton qui ouvre la liste (même modèle
//     que le sélecteur de langue compact : fermeture au tap extérieur et sur
//     Échap). Le bloc entier et non la seule ligne 2 : une ligne de 12 px
//     serait une cible trop petite au doigt, et la règle tactile globale
//     (min-height 44 px) l'aurait fait gonfler le header.
//
// Les noms d'établissement sont des noms propres : data-no-translate. Pas
// d'aria-label composé avec le nom non plus (le moteur traduit aria-label) :
// le nom accessible du bouton est son texte, l'action est dans title.
// ─────────────────────────────────────────────────────────────────────────────

export default function EtabSwitcher({ etabs = [], current, onSelect, title, beta = false }) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef(null);
  const triggerRef = React.useRef(null);
  const multiple = Boolean(current) && etabs.length > 1;

  React.useEffect(() => {
    if (!open) return undefined;
    // Capture : le tap ne doit pas d'abord déclencher ce qu'il vise sous la liste.
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    // preventDefault : l'Échap global de la coque (qui referme le tiroir et
    // les panneaux) ignore une touche déjà traitée.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Un changement d'établissement (ici, par la palette ou ailleurs) referme la liste.
  React.useEffect(() => { setOpen(false); }, [current?.id]);

  const dot = (etab) => <span data-couleur-maison="" style={{ ...s.dot, background: etab.couleur || 'var(--accent)' }} aria-hidden="true" />;

  const body = (
    <>
      {/* Le titre arrive à chaque changement de page (.sc-titre-page, app.css). */}
      <span key={title} className="sc-titre-page" style={s.title}>
        <span>{title}</span>{beta && <span className="sc-badge-beta">Bêta</span>}
      </span>
      {current && (
        <span style={s.line}>
          {multiple && dot(current)}
          <span style={s.etabName} data-no-translate="">{current.nom}</span>
          {multiple && <ChevronDown size={13} aria-hidden="true" style={s.chevron} />}
        </span>
      )}
    </>
  );

  // Le titre du module est le <h1> de la page (un seul par écran : les
  // modules ne répètent plus leur nom). Le bouton reste dans le titre, seul
  // contenu admis par un <h1> avec le texte ; la liste en sort.
  return (
    <div ref={rootRef} style={s.wrap}>
      <h1 style={s.h1}>
        {multiple ? (
          <button
            ref={triggerRef}
            type="button"
            className="sc-title-switch"
            style={{ ...s.block, ...s.button }}
            onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
            aria-haspopup="menu"
            aria-expanded={open}
            title="Changer d’établissement"
          >
            {body}
          </button>
        ) : (
          <span style={s.block}>{body}</span>
        )}
      </h1>
      {open && (
        <div style={s.menu} role="menu" aria-label="Établissement">
          <div style={s.menuHeader} aria-hidden="true">Établissement</div>
          {etabs.map((etab) => {
            const active = etab.id === current.id;
            return (
              <button
                key={etab.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className="sc-pop-item"
                style={{ ...s.item, ...(active ? s.itemActive : null) }}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  if (!active) onSelect?.(etab);
                }}
              >
                {dot(etab)}
                <span style={s.itemName} data-no-translate="">{etab.nom}</span>
                {active && <Check size={15} aria-hidden="true" style={s.chevron} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const s = {
  // position static : la liste se cale alors sur le header entier (sticky,
  // donc bloc conteneur) et non sur le titre, décentré par le hamburger à
  // gauche et les trois boutons à droite ; centrée sur lui, elle sortait de
  // l'écran par la gauche.
  wrap: { position: 'static', flex: 1, justifyContent: 'center', minWidth: 0, display: 'flex' },
  // Rendu inchangé : le <h1> ne porte ni marge, ni taille, ni graisse propres.
  h1: {
    margin: 0, padding: 0, display: 'flex', justifyContent: 'center', minWidth: 0, maxWidth: '100%',
    fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 'inherit', lineHeight: 'inherit', color: 'inherit',
  },
  block: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, textAlign: 'center',
    minWidth: 0, maxWidth: '100%', padding: '3px 8px', fontFamily: 'var(--font)', color: 'var(--text)',
  },
  button: { background: 'none', border: 'none', borderRadius: 'var(--r)', cursor: 'pointer' },
  title: {
    display: 'block', maxWidth: '100%', fontSize: 16, fontWeight: 'var(--g3)', fontFamily: 'var(--font)',
    color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.25,
  },
  line: {
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, minWidth: 0,
    fontSize: 12, fontWeight: 500, color: 'var(--text2)', lineHeight: 1.35, whiteSpace: 'nowrap',
    maxWidth: '100%',
  },
  etabName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  dot: { width: 8, height: 8, borderRadius: '50%', flexShrink: 0 },
  chevron: { flexShrink: 0, opacity: 0.8 },

  // Sous le header, pleine largeur avec une marge, centrée au-delà de 420 px.
  menu: {
    position: 'absolute', top: '100%', left: 10, right: 10, margin: '4px auto 0', maxWidth: 420,
    maxHeight: '60vh', overflowY: 'auto', padding: 4,
    background: 'var(--surface)', border: '1px solid var(--rule-soft)', borderRadius: 'var(--r-lg)',
    boxShadow: 'var(--sh-lg)', zIndex: 210, display: 'flex', flexDirection: 'column',
  },
  menuHeader: {
    padding: '8px 10px 6px', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text3)',
  },
  // flexShrink 0 : colonne flex défilante + min-height tactile = lignes écrasées sinon.
  item: {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 40, flexShrink: 0,
    padding: '0 10px', background: 'transparent', border: 'none', borderRadius: 'var(--r)',
    color: 'var(--text)', fontFamily: 'var(--font)', fontSize: 14, fontWeight: 'var(--g2)',
    textAlign: 'left', cursor: 'pointer',
  },
  itemActive: { background: 'var(--selection)', color: 'var(--text)', fontWeight: 'var(--g3)' },
  itemName: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
};
