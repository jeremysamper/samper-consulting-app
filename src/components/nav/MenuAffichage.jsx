import React from 'react';
import { Check, ChevronDown, Languages, MoreHorizontal, Moon, Sun } from 'lucide-react';
import { MODES_LANGUE, useLangueCoque } from '../LanguageToggle.jsx';

// Menu secondaire de la barre du haut du téléphone (02.12.2026) : la langue
// d'affichage et le thème, rangés derrière un seul bouton pour laisser la
// place au titre du module et au nom de l'établissement. Accueil, Messages et
// Alertes restent en vue dans la barre.
//
// Clavier : flèches haut et bas, Début et Fin entre les entrées ; Échap ferme
// et rend le focus au bouton ; Tab ferme. Un toucher hors du menu le ferme.
// Une pastille au coin du bouton dit la langue quand l'app est traduite.

// Dans la coque des espaces, il s'appelle « Plus d'options » et réunit, dans cet
// ordre : les gestes du module ouvert (`lireGestes`, lus à l'ouverture :
// gestesCoque.js), ceux de la coque (`entrees` : [{ id, label, Icone, onClick }]),
// puis la langue, repliée sur une ligne, et le thème.
export default function MenuAffichage({ etablissementId = null, isDark, onToggleTheme, style, entrees: gestes = [], lireGestes = null, page = null }) {
  const complet = gestes.length > 0;
  const nom = complet ? "Plus d'options" : 'Langue et thème';
  const { lang, current, translated, translating, degraded, setLang, titleFor } = useLangueCoque(etablissementId);
  const [ouvert, setOuvert] = React.useState(false);
  const [langues, setLangues] = React.useState(false);
  const racineRef = React.useRef(null);
  const boutonRef = React.useRef(null);
  const menuRef = React.useRef(null);

  const entrees = () => Array.from(menuRef.current?.querySelectorAll('[role^="menuitem"]:not(:disabled)') || []);

  const fermer = React.useCallback((rendreFocus) => {
    setOuvert(false);
    if (rendreFocus) boutonRef.current?.focus();
  }, []);

  React.useEffect(() => {
    if (!ouvert) { setLangues(false); return undefined; }
    // Le focus va à la langue en cours, comme une liste de choix ; quand elle
    // est repliée, à la première entrée.
    const choisie = menuRef.current?.querySelector('[aria-checked="true"]') || entrees()[0];
    choisie?.focus();
    const auToucher = (e) => {
      if (racineRef.current && !racineRef.current.contains(e.target)) setOuvert(false);
    };
    document.addEventListener('pointerdown', auToucher, true);
    return () => document.removeEventListener('pointerdown', auToucher, true);
  }, [ouvert]);

  // Le retour du téléphone change de page sans toucher au menu : il se ferme.
  React.useEffect(() => { setOuvert(false); }, [page]);

  const auClavier = (e) => {
    const liste = entrees();
    const i = liste.indexOf(document.activeElement);
    let cible = null;
    if (e.key === 'ArrowDown') cible = liste[(i + 1) % liste.length];
    else if (e.key === 'ArrowUp') cible = liste[(i - 1 + liste.length) % liste.length];
    else if (e.key === 'Home') cible = liste[0];
    else if (e.key === 'End') cible = liste[liste.length - 1];
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(true); return; }
    else if (e.key === 'Tab') { setOuvert(false); return; }
    if (cible) { e.preventDefault(); cible.focus(); }
  };

  // Un geste rend d'abord le focus au « … » : la fenêtre qu'il ouvre le lui
  // rendra à sa fermeture.
  const entree = (cle, label, Icone, agir, { disabled = false, danger = false } = {}) => (
    <button
      key={cle} type="button" role="menuitem" tabIndex={-1} className="menu-affichage-entree" disabled={disabled}
      style={{ ...s.entree, ...(danger ? s.danger : null), ...(disabled ? s.eteint : null) }}
      onClick={(e) => { e.stopPropagation(); fermer(true); agir(); }}
    >
      <span style={s.picto} aria-hidden="true">{Icone ? <Icone size={18} strokeWidth={2} /> : null}</span>
      <span style={s.libelle}>{label}</span>
    </button>
  );
  const duModule = ouvert && lireGestes ? lireGestes() : [];
  const filet = <div role="separator" style={s.filet} />;

  return (
    <div ref={racineRef} style={s.racine}>
      <button
        ref={boutonRef}
        type="button"
        className="app-bar-btn"
        style={style}
        onClick={(e) => { e.stopPropagation(); setOuvert((v) => !v); }}
        aria-haspopup="menu"
        aria-expanded={ouvert}
        aria-label={nom}
        title={nom}
      >
        <MoreHorizontal size={20} strokeWidth={2} aria-hidden="true" />
        {translated ? (
          <span style={degraded ? s.pastilleDegradee : s.pastille} data-no-translate="" aria-hidden="true">
            {current.code}
          </span>
        ) : null}
        {translating ? <span style={s.point} aria-hidden="true" /> : null}
      </button>
      {ouvert ? (
        <div ref={menuRef} role="menu" aria-label={nom} style={s.menu} onKeyDown={auClavier}>
          {duModule.map((g) => entree(g.titre, g.titre, g.Icone, g.onClick, g))}
          {duModule.length ? filet : null}
          {gestes.map((g) => entree(g.id, g.label, g.Icone, g.onClick))}
          {complet ? (
            <>
              {filet}
              <button type="button" role="menuitem" tabIndex={-1} aria-expanded={langues} className="menu-affichage-entree" style={s.entree} onClick={(e) => { e.stopPropagation(); setLangues((v) => !v); }}>
                <span style={s.picto} aria-hidden="true"><Languages size={18} strokeWidth={2} /></span>
                <span style={s.libelle}>Langue d&apos;affichage</span>
                <span style={s.valeur} data-no-translate="">{current.label}</span>
                <ChevronDown size={16} strokeWidth={2} aria-hidden="true" style={langues ? s.retourne : undefined} />
              </button>
            </>
          ) : null}
          {complet && !langues ? null : (
            <div role="group" aria-label="Langue d'affichage" data-no-translate="">
              {MODES_LANGUE.map((mode) => {
                const actif = mode.id === lang;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={actif}
                    lang={mode.id}
                    tabIndex={-1}
                    className="menu-affichage-entree"
                    style={s.entree}
                    title={titleFor(mode)}
                    onClick={(e) => { e.stopPropagation(); setLang(mode.id); fermer(true); }}
                  >
                    <span style={s.code}>{mode.code}</span>
                    <span style={s.libelle}>{mode.label}</span>
                    {actif ? <Check size={16} strokeWidth={2} aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          )}
          {complet ? null : filet}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="menu-affichage-entree"
            style={s.entree}
            onClick={(e) => { e.stopPropagation(); onToggleTheme(); fermer(true); }}
          >
            <span style={s.picto} aria-hidden="true">
              {isDark ? <Sun size={18} strokeWidth={2} /> : <Moon size={18} strokeWidth={2} />}
            </span>
            <span style={s.libelle}>{isDark ? 'Mode clair' : 'Mode sombre'}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

const s = {
  racine: { position: 'relative', flexShrink: 0 },
  // Ancré au bord droit du bouton : il s'ouvre vers la gauche et reste dans
  // l'écran du téléphone le plus étroit.
  menu: {
    position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 120,
    display: 'flex', flexDirection: 'column', minWidth: 200, width: 'max-content', maxWidth: 'calc(100vw - 24px)', padding: 4, boxSizing: 'border-box',
    // Il défile plutôt que de passer sous le bas de l'écran.
    maxHeight: 'calc(100dvh - 84px - env(safe-area-inset-bottom, 0px))', overflowY: 'auto', overscrollBehavior: 'contain',
    background: 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border)',
    borderRadius: 'var(--r)', boxShadow: 'var(--sh-lg)',
  },
  entree: {
    display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, width: '100%', minHeight: 44, padding: '0 12px',
    background: 'transparent', border: 'none', borderRadius: 'var(--r-sm)', color: 'var(--text)',
    fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', textAlign: 'left', cursor: 'pointer',
  },
  code: { width: 24, fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text3)' },
  picto: { display: 'flex', width: 24, color: 'var(--text2)' },
  libelle: { flex: 1, minWidth: 0 },
  valeur: { color: 'var(--text2)', fontWeight: 'var(--g1)' },
  retourne: { transform: 'rotate(180deg)' },
  danger: { color: 'var(--danger-strong)' },
  eteint: { opacity: 0.65, cursor: 'default' },
  filet: { flexShrink: 0, height: 1, margin: '4px 8px', background: 'var(--border)' },
  pastille: {
    position: 'absolute', bottom: 2, right: 0, minWidth: 20, height: 16, padding: '0 4px', boxSizing: 'border-box',
    display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--r-full)',
    background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', lineHeight: 1,
  },
  point: {
    position: 'absolute', top: 6, right: 6, width: 6, height: 6, borderRadius: '50%',
    background: 'currentColor', opacity: 0.75, animation: 'scLangPulse 1s ease-in-out infinite',
  },
};
// Traduction partielle : l'ambre dit « ça marche, mais pas complètement ».
s.pastilleDegradee = { ...s.pastille, background: 'var(--warning-bg-soft)', color: 'var(--warning-text)' };
