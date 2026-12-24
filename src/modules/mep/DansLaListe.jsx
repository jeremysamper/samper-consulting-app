import React from 'react';
import { X } from 'lucide-react';
import { Btn, Compte } from '../../components/ui/index.jsx';
import { st } from '../../components/ui/Fenetres.jsx';
import { jouer } from '../../utils/mouvement.js';
import { ecrireQuantite, lireQuantite } from './choixParCarte.js';

// ─────────────────────────────────────────────────────────────────────────────
// La liste que l'on remplit, la dernière préparation en haut : son moment
// (urgent, au plus près du service, ou grosse production, en avance), sa
// quantité, son unité. Tout s'écrit au geste, il n'y a rien à enregistrer.
// « Ajouter autre chose » prend ce qui n'est sur aucune carte.
// ─────────────────────────────────────────────────────────────────────────────

function Moment({ valeur, onChange }) {
  return (
    <span className="mots" role="group" aria-label="Moment de préparation">
      <button type="button" aria-pressed={valeur === false} onClick={() => onChange(false)}>Urgent</button>
      <button type="button" aria-pressed={valeur === true} onClick={() => onChange(true)}>Grosse production</button>
    </span>
  );
}

// Un champ qui s'écrit pendant la frappe. Ce qui ne se lit pas (lire rend
// undefined) ne part pas : le champ se secoue et reprend sa dernière valeur.
function Champ({ valeur, lire, onChange, ...props }) {
  const [texte, setTexte] = React.useState(null);
  const champ = React.useRef(null);
  return (
    <input
      ref={champ} style={st.champ} data-saisie-libre="" autoComplete="off" {...props}
      value={texte ?? valeur}
      onChange={(e) => {
        setTexte(e.target.value);
        const lue = lire(e.target.value);
        if (lue !== undefined) onChange(lue);
      }}
      onBlur={() => {
        if (texte !== null && lire(texte) === undefined) jouer(champ.current, 'secousse');
        setTexte(null);
      }}
    />
  );
}

const lireUnite = (texte) => texte.trim() || null;

const Ligne = React.memo(function Ligne({ ligne, onRegler, onRetirer }) {
  const regler = (suite) => onRegler(ligne.id, suite);
  return (
    <div className="mep-item mvt-naissance" data-fait={ligne.fait ? '' : undefined}>
      <span className="rangee-titre">{ligne.label}</span>
      <button type="button" className="picto mep-retirer" title="Retirer de la liste" aria-label="Retirer de la liste" onClick={() => onRetirer(ligne)}>
        <X size={18} strokeWidth={2} aria-hidden="true" />
      </button>
      {!ligne.fait && (
        <div className="mep-item-suite">
          <Moment valeur={ligne.congelable} onChange={(congelable) => regler({ congelable })} />
          <span className="mep-item-quantite">
            <Champ valeur={ecrireQuantite(ligne.quantite)} lire={lireQuantite} onChange={(quantite) => regler({ quantite })} placeholder="Quantité" aria-label="Quantité" inputMode="decimal" />
            <Champ valeur={ligne.unite || ''} lire={lireUnite} onChange={(unite) => regler({ unite })} placeholder="Unité" aria-label="Unité" />
          </span>
        </div>
      )}
    </div>
  );
});

//   neuve     : id de la dernière ligne ajoutée, amenée en vue
//   onAjouter : (nom) => vrai si la préparation est entrée dans la liste
export default function DansLaListe({ lignes, statut, neuve, onAjouter, onRegler, onRetirer, onRelancer }) {
  const [texte, setTexte] = React.useState('');
  const champ = React.useRef(null);
  const bandes = React.useRef(null);
  React.useEffect(() => { if (neuve && bandes.current) bandes.current.scrollTop = 0; }, [neuve]);

  const ecrire = (e) => {
    e.preventDefault();
    if (onAjouter(texte)) setTexte('');
    else jouer(champ.current, 'secousse');
    champ.current?.focus();
  };

  return (
    <section className="mep-feuille" aria-labelledby="mep-dans-la-liste">
      <form className="mep-autre" onSubmit={ecrire}>
        <h3 className="groupe-titre" id="mep-autre">Ajouter autre chose</h3>
        <div>
          <input
            ref={champ} style={st.champ} type="text" enterKeyHint="enter" autoComplete="off" value={texte}
            placeholder="Nom de la préparation" aria-labelledby="mep-autre" onChange={(e) => setTexte(e.target.value)}
          />
          <Btn type="submit" onMouseDown={(e) => e.preventDefault()}>Ajouter</Btn>
        </div>
      </form>
      <h3 className="groupe-titre" id="mep-dans-la-liste"><Compte titre="Dans la liste" n={statut === 'ready' ? lignes.length : ''} /></h3>
      {statut === 'error' ? (
        <div className="bandeau-alerte">
          <span>Les préparations n'ont pas pu être lues.</span>
          <Btn onClick={onRelancer}>Réessayer</Btn>
        </div>
      ) : (
        <div className="bandes" ref={bandes}>
          {lignes.length === 0 && <p>{statut === 'loading' ? 'Nous chargeons les préparations…' : "Touchez une recette pour l'ajouter à la liste."}</p>}
          {[...lignes].reverse().map((l) => <Ligne key={l.id} ligne={l} onRegler={onRegler} onRetirer={onRetirer} />)}
        </div>
      )}
    </section>
  );
}
