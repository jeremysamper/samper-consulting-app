import { useEffect, useRef, useState } from 'react';
import { jouer } from '../../utils/mouvement.js';

const TOUCHES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', null, '0', 'effacer'];

// Pavé d'un code à 4 chiffres, validé au quatrième chiffre.
// onComplet(code) : rend true quand la suite est prise en main par l'appelant
// (le pavé reste plein et verrouillé), false quand le code est refusé (les
// points se secouent et le pavé se vide). Le clavier physique marche aussi.
export default function PaveChiffres({ onComplet, longueur = 4, etiquette = 'Votre code à 4 chiffres', occupe = false }) {
  const [chiffres, setChiffres] = useState('');
  const chiffresRef = useRef('');
  // Verrou posé au quatrième chiffre : un double toucher n'envoie pas deux fois.
  const verrou = useRef(false);
  const monte = useRef(true);
  const pointsRef = useRef(null);
  const onCompletRef = useRef(onComplet);
  useEffect(() => { onCompletRef.current = onComplet; });
  useEffect(() => () => { monte.current = false; }, []);

  const poser = (valeur) => {
    chiffresRef.current = valeur;
    setChiffres(valeur);
  };

  const ajouter = async (chiffre) => {
    if (verrou.current || occupe) return;
    const suite = (chiffresRef.current + chiffre).slice(0, longueur);
    poser(suite);
    if (suite.length < longueur) return;
    verrou.current = true;
    let pris = false;
    try { pris = await onCompletRef.current?.(suite); } catch { pris = false; }
    if (!monte.current || pris) return;
    jouer(pointsRef.current, 'secousse');
    poser('');
    verrou.current = false;
  };

  const effacer = () => {
    if (verrou.current || occupe) return;
    poser(chiffresRef.current.slice(0, -1));
  };

  const ajouterRef = useRef(ajouter);
  const effacerRef = useRef(effacer);
  useEffect(() => { ajouterRef.current = ajouter; effacerRef.current = effacer; });
  useEffect(() => {
    const surTouche = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const cible = e.target;
      if (cible && (cible.tagName === 'INPUT' || cible.tagName === 'TEXTAREA' || cible.isContentEditable)) return;
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); ajouterRef.current(e.key); }
      else if (e.key === 'Backspace') { e.preventDefault(); effacerRef.current(); }
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, []);

  return (
    <div style={s.pave}>
      <div ref={pointsRef} style={s.points} role="img" aria-label={etiquette}>
        {Array.from({ length: longueur }, (_, i) => (
          <span key={i} style={{ ...s.point, ...(i < chiffres.length ? s.pointPlein : null) }} />
        ))}
      </div>
      <div style={s.grille}>
        {TOUCHES.map((t, i) => {
          if (t === null) return <span key={i} aria-hidden="true" />;
          if (t === 'effacer') {
            return (
              <button key={i} type="button" className="pin-touche" style={{ ...s.effacer, opacity: chiffres ? 1 : 0.65 }} onClick={effacer} disabled={occupe || !chiffres}>
                Effacer
              </button>
            );
          }
          return (
            <button key={i} type="button" className="pin-touche" style={s.touche} onClick={() => ajouter(t)} disabled={occupe} data-no-translate="">
              {t}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const s = {
  pave: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 },
  points: { display: 'flex', gap: 16, justifyContent: 'center', minHeight: 16 },
  point: { width: 14, height: 14, borderRadius: 'var(--r-full)', borderWidth: 2, borderStyle: 'solid', borderColor: 'var(--champ-bord)', background: 'transparent', boxSizing: 'border-box' },
  pointPlein: { background: 'var(--text)', borderColor: 'var(--text)' },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(3, 72px)', gap: 14, justifyContent: 'center' },
  touche: {
    width: 72,
    height: 72,
    borderRadius: 'var(--r-full)',
    borderWidth: 0,
    borderStyle: 'solid',
    borderColor: 'transparent',
    background: 'var(--piste)',
    color: 'var(--text)',
    fontFamily: 'var(--font-num)',
    fontSize: 'var(--t5)',
    fontWeight: 'var(--g-chiffre)',
    cursor: 'pointer',
    transition: 'background var(--mvt-1) var(--courbe), scale var(--mvt-1) var(--courbe-ressort)',
  },
  effacer: {
    width: 72,
    height: 72,
    borderRadius: 'var(--r-full)',
    borderWidth: 0,
    borderStyle: 'solid',
    borderColor: 'transparent',
    background: 'transparent',
    color: 'var(--text2)',
    fontFamily: 'var(--font)',
    fontSize: 'var(--t1)',
    fontWeight: 'var(--g2)',
    cursor: 'pointer',
    transition: 'background var(--mvt-1) var(--courbe), scale var(--mvt-1) var(--courbe-ressort)',
  },
};
