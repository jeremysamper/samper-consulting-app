import React from 'react';
import { Minus } from 'lucide-react';
import { basculerSigne, peutEtreNegatif } from './haccpJour.js';
import './haccp.css';

// ─────────────────────────────────────────────────────────────────────────────
// Un champ de température, avec un bouton « - » posé dans le champ.
//
// Le pavé numérique d'une tablette ou d'un téléphone n'a pas toujours de touche
// moins : sans ce bouton, un congélateur à -18 ne peut pas se saisir. Un
// toucher met le signe, un autre l'enlève, avant ou après les chiffres. Le
// bouton n'est là que si la zone peut descendre sous zéro (peutEtreNegatif).
//
// Le signe n'est jamais mis d'office, même pour un congélateur : un registre
// HACCP contient des mesures, et un congélateur en panne se relève à +2.
//
// Champ vide : type="number" ne sait pas garder un « - » seul. Le signe attend
// alors ici (moinsEnAttente), se montre à la place du texte grisé, et part avec
// le premier chiffre tapé.
//
//   valeur : texte ou nombre ; onValeur(texte)
//   cadre  : style de l'enveloppe ; le reste va au champ
// Crochet du banc : data-haccp-moins.
// ─────────────────────────────────────────────────────────────────────────────

export default function ChampTemperature({ zone, valeur, onValeur, champRef, cadre, style, placeholder, disabled, ...reste }) {
  const champ = React.useRef(null);
  const [moinsEnAttente, setMoinsEnAttente] = React.useState(false);
  const texte = valeur == null ? '' : String(valeur);
  const avecSigne = peutEtreNegatif(zone);
  const attend = avecSigne && texte === '' && moinsEnAttente;
  const negatif = attend || texte.startsWith('-');

  const poser = (el) => {
    champ.current = el;
    if (typeof champRef === 'function') champRef(el);
  };

  const saisir = (e) => {
    const tape = e.target.value;
    onValeur(attend && tape !== '' && !tape.startsWith('-') ? `-${tape}` : tape);
  };

  const basculer = () => {
    if (texte !== '') { onValeur(basculerSigne(texte)); return; }
    // Un « - » tapé au clavier, seul dans le champ, n'a pas de valeur : le
    // bouton l'enlève au lieu d'en ajouter un second.
    if (champ.current?.validity?.badInput) { champ.current.value = ''; setMoinsEnAttente(false); }
    else setMoinsEnAttente(!moinsEnAttente);
    champ.current?.focus();
  };

  return (
    <span className="haccp-temperature" data-signe={avecSigne ? '' : undefined} style={cadre}>
      <input
        {...reste}
        ref={poser}
        type="number"
        style={style}
        disabled={disabled}
        data-moins={attend ? '' : undefined}
        placeholder={attend ? '-' : placeholder}
        value={texte}
        onChange={saisir}
        // onInput part à chaque frappe, même quand la valeur lue reste vide.
        onInput={() => setMoinsEnAttente(false)}
      />
      {avecSigne && (
        <button
          type="button"
          className="haccp-moins"
          data-haccp-moins=""
          // Au clavier d'un ordinateur, la touche « - » suffit : pas d'arrêt de plus.
          tabIndex={-1}
          disabled={disabled}
          aria-pressed={negatif}
          aria-label="Température négative"
          title="Température négative"
          // Le champ garde le focus : le clavier de l'appareil reste ouvert.
          onMouseDown={(e) => e.preventDefault()}
          onClick={basculer}
        >
          <Minus size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
