import { useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';
import { jouer } from '../../utils/mouvement.js';

const TOUCHES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', null, '0', 'effacer'];

// Pavé d'un code à 4 chiffres, validé au quatrième chiffre.
// onComplet(code) : rend true quand la suite est prise en main par l'appelant
// (le pavé reste plein et verrouillé), false quand le code est refusé (les
// points se secouent et le pavé se vide). Le clavier physique marche aussi.
export default function PaveChiffres({ onComplet, longueur = 4, etiquette = 'Code à 4 chiffres', occupe = false }) {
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
    <>
      <div ref={pointsRef} className="cx-points" role="img" aria-label={etiquette}>
        {Array.from({ length: longueur }, (_, i) => <span key={i} data-plein={i < chiffres.length ? '' : undefined} />)}
      </div>
      <div className="cx-pave">
        {TOUCHES.map((t, i) => {
          if (t === null) return <span key={i} aria-hidden="true" />;
          if (t === 'effacer') {
            return (
              <button key={i} type="button" data-touche="effacer" aria-label="Effacer" onClick={effacer} disabled={occupe || !chiffres}>
                <Delete size={24} strokeWidth={1.75} aria-hidden="true" />
              </button>
            );
          }
          return <button key={i} type="button" onClick={() => ajouter(t)} disabled={occupe} data-no-translate="">{t}</button>;
        })}
      </div>
    </>
  );
}
