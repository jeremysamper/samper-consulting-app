import React from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useLanguage } from '../hooks/useLanguage.js';
import { notify } from './toast/index.js';

const DEGRADED_MSG = 'Traduction partielle : le service de traduction est injoignable. '
  + "Seuls les libellés courants sont traduits, le contenu des fiches reste en français.";

// Chaque mode s'annonce dans sa propre langue : un cuisinier hispanophone doit
// reconnaître « Español », un germanophone « Deutsch », un italophone
// « Italiano », un lusophone « Português », sans lire le français.
export const MODES_LANGUE = [
  { id: 'fr', label: 'Original', code: 'FR', title: 'Afficher le texte original, tel que saisi' },
  { id: 'en', label: 'English', code: 'EN', title: 'Translate this app to English' },
  { id: 'es', label: 'Español', code: 'ES', title: 'Traducir la aplicación al español' },
  { id: 'de', label: 'Deutsch', code: 'DE', title: 'App auf Deutsch übersetzen' },
  { id: 'it', label: 'Italiano', code: 'IT', title: "Tradurre l'app in italiano" },
  { id: 'pt', label: 'Português', code: 'PT', title: 'Traduzir a aplicação para português' },
];

// Sélecteur de langue d'affichage : Original (français, tel que saisi),
// English, Español, Deutsch, Italiano ou Português (traduction à la volée du DOM). Le composant porte
// data-no-translate : ses propres libellés ne doivent jamais être traduits,
// sinon on ne sait plus dans quel mode on est.
//
// Header (desktop et mobile) : variante compacte, un bouton 44×44 comme le
// thème et la cloche, qui déroule la liste des six modes. Les segments
// explicites (non compacts) restent disponibles pour d'autres écrans.
// Langue de la coque : la langue en cours, l'alerte du mode dégradé et le
// titre de chaque mode. Partagée par ce sélecteur et par le menu d'affichage
// du téléphone (MenuAffichage), qui regroupe la langue et le thème.
export function useLangueCoque(etablissementId) {
  const { lang, translating, degraded, setLang } = useLanguage(etablissementId);
  const current = MODES_LANGUE.find((m) => m.id === lang) || MODES_LANGUE[0];
  const translated = current.id !== 'fr';

  // Alerte une seule fois par bascule en dégradé : sans ce signal, l'app a
  // l'air à moitié traduite sans qu'on sache pourquoi.
  const wasDegraded = React.useRef(false);
  React.useEffect(() => {
    if (degraded && !wasDegraded.current) notify(DEGRADED_MSG, 'warning');
    wasDegraded.current = degraded;
  }, [degraded]);

  const titleFor = (mode) => (mode.id === lang && translated && degraded
    ? 'Traduction partielle : service injoignable'
    : mode.title);
  return { lang, current, translated, translating, degraded, setLang, titleFor };
}

// enMot : le globe, le code et son chevron, écrits comme un geste de texte
// (page de connexion). versLeHaut : la liste s'ouvre au-dessus du bouton.
export default function LanguageToggle({ compact = false, enMot = false, versLeHaut = false, etablissementId = null }) {
  const { lang, current, translated, translating, degraded, setLang, titleFor } = useLangueCoque(etablissementId);

  if (compact) {
    return <CompactPicker current={current} translating={translating} degraded={degraded} onPick={setLang} titleFor={titleFor} enMot={enMot} versLeHaut={versLeHaut} />;
  }

  return (
    <div className="mots" data-no-translate="" role="group" aria-label="Langue d'affichage">
      {MODES_LANGUE.map((mode) => {
        const active = mode.id === lang;
        return (
          <button
            key={mode.id}
            type="button"
            lang={mode.id}
            style={active && translated && degraded ? s.motDegrade : undefined}
            onClick={(e) => { e.stopPropagation(); setLang(mode.id); }}
            aria-pressed={active}
            title={titleFor(mode)}
          >
            {mode.label}
            {active && translated && translating && <span style={s.dot} />}
          </button>
        );
      })}
    </div>
  );
}

function CompactPicker({ current, translating, degraded, onPick, titleFor, enMot, versLeHaut }) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef(null);
  const translated = current.id !== 'fr';

  // Fermeture au tap hors de la liste et sur Échap. Capture : le tap ne doit
  // pas d'abord déclencher le bouton qu'il vise sous la liste.
  React.useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={s.compactWrap} data-no-translate="">
      <button
        type="button"
        // app-bar-btn : même survol que les autres boutons du header ; is-active
        // (mode traduit) garde son fond accent au survol.
        className={enMot ? 'cx-geste cx-geste--doux cx-langue' : `app-bar-btn${translated ? ' is-active' : ''}`}
        style={enMot ? undefined : {
          ...s.compact,
          ...(translated ? s.compactActive : null),
          ...(translated && degraded ? s.compactDegraded : null),
        }}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Langue d'affichage : ${current.label}`}
        title={titleFor(current)}
      >
        {enMot && <Globe size={19} strokeWidth={1.75} aria-hidden="true" />}
        {enMot ? <span>{current.code}</span> : current.code}
        {enMot && <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />}
        {translating && <span style={s.dot} />}
      </button>
      {open && (
        <div style={versLeHaut ? { ...s.menu, ...s.menuHaut } : s.menu} role="menu" aria-label="Langue d'affichage">
          {MODES_LANGUE.map((mode) => {
            const active = mode.id === current.id;
            return (
              <button
                key={mode.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                lang={mode.id}
                style={{ ...s.menuItem, ...(active ? s.menuItemActive : null) }}
                onClick={(e) => { e.stopPropagation(); setOpen(false); onPick(mode.id); }}
                title={titleFor(mode)}
              >
                <span style={s.menuCode}>{mode.code}</span>
                <span style={s.menuLabel}>{mode.label}</span>
                {active && <Check size={16} strokeWidth={2} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const s = {
  // Traduction dégradée : l'ambre dit « ça marche, mais pas complètement ».
  motDegrade: { color: 'var(--warning-text)' },
  compactWrap: { position: 'relative', flexShrink: 0 },
  compact: {
    position: 'relative',
    width: 44,
    height: 44,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    flexShrink: 0,
    background: 'transparent',
    // Sans cadre, comme les autres boutons du header « verre » ; la bordure
    // reste posée (transparente) pour les états traduit / dégradé.
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: 'transparent',
    borderRadius: 'var(--r)',
    color: 'var(--text2)',
    fontFamily: 'var(--font)',
    fontSize: 'var(--t2)',
    fontWeight: 'var(--g3)',
    cursor: 'pointer',
  },
  compactActive: { '--choisi': 1 },
  compactDegraded: {
    background: 'var(--warning-bg-soft)',
    borderColor: 'var(--warning-bd)',
    color: 'var(--warning-text)',
  },
  // Ancrée au bord droit du bouton : elle s'ouvre vers la gauche, donc reste
  // dans l'écran même sur un téléphone étroit.
  menu: {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    right: 0,
    minWidth: 168,
    padding: 4,
    background: 'var(--surface)',
    borderRadius: 'var(--r)',
    boxShadow: 'var(--sh-lg)',
    zIndex: 120,
    display: 'flex',
    flexDirection: 'column',
  },
  menuHaut: { top: 'auto', bottom: 'calc(100% + 6px)', right: 'auto', left: '50%', marginLeft: -84 },
  menuItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    minHeight: 44,
    flexShrink: 0,
    padding: '0 12px',
    background: 'transparent',
    border: 'none',
    borderRadius: 'var(--r-sm)',
    color: 'var(--text)',
    fontFamily: 'var(--font)',
    fontSize: 'var(--t2)',
    fontWeight: 'var(--g1)',
    textAlign: 'left',
    cursor: 'pointer',
  },
  menuItemActive: { background: 'var(--selection)', fontWeight: 'var(--g3)' },
  menuCode: { width: 22, fontSize: 'var(--t1)', color: 'var(--text2)' },
  menuLabel: { flex: 1 },
  dot: {
    width: 6,
    height: 6,
    borderRadius: '50%',
    background: 'currentColor',
    opacity: 0.75,
    position: 'absolute',
    top: 6,
    right: 6,
    animation: 'scLangPulse 1s ease-in-out infinite',
  },
};
