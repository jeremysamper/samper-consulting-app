import React from 'react';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { Fenetre } from './Fenetres.jsx';
import Portail from './Portail.jsx';
import { Btn } from './index.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Ce qu'un bouton ouvre sous lui. MenuAncre : quelques gestes, un picto ou un
// petit dessin puis leur nom. PanneauAncre : le panneau seul, pour ce qui se lit.
//
// Le panneau est posé au bout du document, en position fixe : ni un cadre qui
// rogne ni un écran à requêtes de conteneur ne le déplacent. Il s'aligne sur le
// bord de son bouton et tient dans l'écran. Il se referme au toucher hors de lui,
// sur Échap et Tab (le focus revient au bouton), au défilement de la page et quand
// la fenêtre change de taille : les règles de PiluleDeroulante.
// ─────────────────────────────────────────────────────────────────────────────

const MARGE = 8;

//   ancre   : référence du bouton ; largeur : celle du panneau, en pixels
//   onClose : (rendreFocus) => void
//   role et aria-label sont à donner par l'appelant
export function PanneauAncre({ ancre, largeur, onClose, className = '', children, ...props }) {
  const ref = React.useRef(null);
  const [place, setPlace] = React.useState(null);
  const fermer = React.useRef(onClose);
  React.useEffect(() => { fermer.current = onClose; });

  React.useLayoutEffect(() => {
    const b = ancre.current?.getBoundingClientRect();
    if (!b) return;
    const l = Math.min(largeur, window.innerWidth - 2 * MARGE);
    const aDroite = b.left + b.width / 2 > window.innerWidth / 2;
    setPlace({
      left: Math.max(MARGE, Math.min(aDroite ? b.right - l : b.left, window.innerWidth - l - MARGE)),
      top: b.bottom + MARGE,
      width: l,
      maxHeight: window.innerHeight - b.bottom - 2 * MARGE,
      transformOrigin: aDroite ? 'top right' : 'top left',
    });
  }, [ancre, largeur]);

  React.useEffect(() => {
    const el = ref.current;
    if (!place || !el) return undefined;
    (el.querySelector('[role="menuitem"]') || el).focus({ preventScroll: true });
    const dedans = (n) => el.contains(n) || ancre.current?.contains(n);
    const toucher = (e) => { if (!dedans(e.target)) fermer.current(false); };
    const defile = (e) => { if (!el.contains(e.target)) fermer.current(false); };
    const taille = () => fermer.current(false);
    // Échap s'arrête ici : il ne ramène pas aussi à l'accueil du module.
    const clavier = (e) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      e.preventDefault();
      e.stopPropagation();
      fermer.current(true);
    };
    document.addEventListener('pointerdown', toucher, true);
    document.addEventListener('keydown', clavier, true);
    window.addEventListener('scroll', defile, true);
    window.addEventListener('resize', taille);
    return () => {
      document.removeEventListener('pointerdown', toucher, true);
      document.removeEventListener('keydown', clavier, true);
      window.removeEventListener('scroll', defile, true);
      window.removeEventListener('resize', taille);
    };
  }, [place, ancre]);

  if (!place) return null;
  return (
    <Portail>
      <div ref={ref} tabIndex={-1} className={`panneau-ancre no-print${className ? ` ${className}` : ''}`} style={place} {...props}>
        {children}
      </div>
    </Portail>
  );
}

// Le bouton et son menu. Au téléphone, le menu devient une fenêtre (`id`,
// `titre`), qui monte du bas.
//   gestes   : [{ titre, onClick, Icone } ou { titre, onClick, dessin } | null] ;
//              des dessins font des tuiles, deux par rangée
//   children : ce que montre le bouton ; le reste passe à Btn (variant, style)
export default function MenuAncre({ id, titre, gestes, largeur = 270, children, ...bouton }) {
  const telephone = useIsMobile();
  const [ouvert, setOuvert] = React.useState(false);
  const ancre = React.useRef(null);
  const fermer = React.useCallback((rendreFocus) => {
    setOuvert(false);
    if (rendreFocus) ancre.current?.focus();
  }, []);
  const liste = gestes.filter(Boolean);
  if (!liste.length) return null;

  const tuiles = liste.some((g) => g.dessin);
  // Un geste rend d'abord le focus au bouton : la fenêtre qu'il ouvre le lui
  // rendra à sa fermeture.
  const choix = liste.map((g) => (
    <button
      key={g.titre} type="button" className="menu-geste" data-tuile={g.dessin ? '' : undefined}
      {...(telephone ? null : { role: 'menuitem', tabIndex: -1 })}
      onClick={() => { fermer(true); g.onClick(); }}
    >
      {g.dessin || <g.Icone size={20} strokeWidth={1.75} aria-hidden="true" />}
      <span>{g.titre}</span>
    </button>
  ));
  const fleches = (e) => {
    const items = [...e.currentTarget.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    const pas = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: tuiles ? 2 : 1, ArrowUp: tuiles ? -2 : -1 }[e.key];
    const cible = pas ? items[(i + pas + items.length) % items.length] : { Home: items[0], End: items[items.length - 1] }[e.key];
    if (cible) { e.preventDefault(); cible.focus(); }
  };

  return (
    <>
      <Btn
        title={titre}
        {...bouton}
        aria-haspopup={telephone ? 'dialog' : 'menu'}
        aria-expanded={ouvert}
        onClick={(e) => { ancre.current = e.currentTarget; setOuvert((v) => !v); }}
      >
        {children}
      </Btn>
      {ouvert && telephone && (
        <Fenetre id={id} titre={titre} onClose={() => fermer(false)}><div>{choix}</div></Fenetre>
      )}
      {ouvert && !telephone && (
        <PanneauAncre ancre={ancre} largeur={largeur} onClose={fermer} role="menu" aria-label={titre} data-tuiles={tuiles ? '' : undefined} onKeyDown={fleches}>
          {choix}
        </PanneauAncre>
      )}
    </>
  );
}
