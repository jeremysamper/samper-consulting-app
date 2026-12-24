import React from 'react';
import { X } from 'lucide-react';
import { ecrireQuantite } from './lireLigne.js';
import { uniteDe } from './gestes.js';
import { N, QuantiteDe } from './pieces.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// La feuille : ce qui est commandé, une ligne par produit, la dernière écrite en
// haut. Toucher la quantité ouvre son réglage au pied de l'écran ; toucher le
// nom récrit la ligne en toutes lettres, comme on la corrige sur le papier.
// ─────────────────────────────────────────────────────────────────────────────

function LigneRecrite({ ligne, onFin }) {
  const [texte, setTexte] = React.useState(() => `${ecrireQuantite(ligne.quantite, ligne.quantite == null ? '' : uniteDe(ligne))} ${ligne.nom}`.trim());
  const champ = React.useRef(null);
  const annule = React.useRef(false);
  React.useEffect(() => {
    const el = champ.current;
    el.focus();
    // La quantité est ce que l'on corrige le plus souvent.
    if (ligne.quantite != null) el.setSelectionRange(0, el.value.indexOf(' '));
  }, []);
  return (
    <div className="commande-ligne">
      <input
        ref={champ} className="commande-champ" enterKeyHint="done" autoComplete="off" spellCheck={false} aria-label="Ligne à corriger"
        value={texte} onChange={e => setTexte(e.target.value)}
        onBlur={() => onFin(annule.current ? null : texte)}
        onKeyDown={e => {
          if (e.key === 'Escape') annule.current = true;
          if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
        }}
      />
    </div>
  );
}

export default function FeuilleCommande({ lignes, actifId, onRegler, onRecrire, onRetirer }) {
  const [recrite, setRecrite] = React.useState(null);
  return (
    <section className="commande-feuille" aria-labelledby="commande-titre-feuille">
      <h2 id="commande-titre-feuille" className="commande-feuille-titre">Ma commande{lignes.length > 0 && <> <N>{lignes.length}</N></>}</h2>
      <div className="bandes">
        {lignes.length === 0 && (
          <div className="commande-vide">
            <p>Vous n’avez rien à commander pour le moment.</p>
            <p className="phrase">Touchez les produits de la carte, ou écrivez-les : un produit et sa quantité.</p>
          </div>
        )}
        {lignes.map(l => (recrite === l.id ? (
          <LigneRecrite key={l.id} ligne={l} onFin={(texte) => { setRecrite(null); if (texte != null) onRecrire(l, texte); }} />
        ) : (
          <div key={l.id} className="commande-ligne" data-actif={l.id === actifId ? '' : undefined}>
            <button type="button" className="commande-ligne-quantite" aria-expanded={l.id === actifId} aria-describedby={`commande-nom-${l.id}`} onClick={() => onRegler(l)}>
              {l.quantite == null ? <span className="commande-a-dire">Quantité</span> : <QuantiteDe ligne={l} />}
            </button>
            <button type="button" className="commande-ligne-nom" id={`commande-nom-${l.id}`} onClick={() => setRecrite(l.id)}>{l.nom}</button>
            <button type="button" className="picto picto--danger" aria-label="Retirer" aria-describedby={`commande-nom-${l.id}`} onClick={() => onRetirer(l)}><X size={18} aria-hidden="true" /></button>
          </div>
        )))}
      </div>
    </section>
  );
}
