import React from 'react';
import { Mic, SendHorizontal } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';

const HAUTEUR_MAX = 168; // six lignes, puis le champ défile

// La zone de saisie d'un fil, à deux ou d'équipe : le champ, qui grandit avec le
// texte, le micro et l'envoi. À l'étroit (`court` : téléphone, panneau de la
// barre du haut), une seule touche au bout, pour laisser la place au texte : le
// micro tant que le champ est vide, l'envoi dès qu'il y a un texte.
export default function ZoneSaisie({ champRef, texte, onTexte, onEnvoyer, envoi, placeholder, label, max, cible, court = false, onVocal, avant }) {
  const propre = React.useRef(null);
  const ref = champRef || propre;
  const plein = Boolean(texte.trim());

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight) el.style.height = `${Math.min(el.scrollHeight + 2, HAUTEUR_MAX)}px`;
  }, [ref, texte]);

  const carre = { width: cible, minWidth: cible, height: cible, minHeight: cible, padding: 0, flexShrink: 0 };
  return (
    <div className="msg-saisie">
      {avant}
      <div className="msg-saisie-ligne">
        <textarea
          ref={ref} className="msg-champ" value={texte} rows={1} maxLength={max}
          placeholder={placeholder} aria-label={label}
          onChange={(e) => onTexte(e.target.value)}
          onKeyDown={(e) => {
            // Ctrl/⌘ + Entrée envoie ; Entrée seule garde le retour à la ligne.
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onEnvoyer(); }
          }}
        />
        {onVocal && !(court && plein) && (
          <Btn onClick={onVocal} ariaLabel="Enregistrer un message vocal" title="Message vocal" style={carre}>
            <Mic size={20} strokeWidth={1.75} aria-hidden="true" />
          </Btn>
        )}
        {court ? (plein || !onVocal) && (
          <Btn variant="primary" onClick={onEnvoyer} disabled={!plein || envoi} ariaLabel="Envoyer" title="Envoyer" style={carre}>
            <SendHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />
          </Btn>
        ) : (
          <Btn variant="primary" onClick={onEnvoyer} disabled={!plein || envoi} title="Ctrl + Entrée" style={{ flexShrink: 0, minHeight: cible }}>
            {envoi ? 'Envoi…' : 'Envoyer'}
          </Btn>
        )}
      </div>
    </div>
  );
}
