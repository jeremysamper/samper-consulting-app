import React from 'react';
import '../reglages.css';

// ─────────────────────────────────────────────────────────────────────────────
// Pièces des sections de réglage (Apparence, Langue, Démarrage, Horaires...) :
// une ligne (titre, aide, contrôle) et un choix parmi des mots, celui qui vaut
// étant souligné (.mots, app.css). Le choix garde la sémantique d'un groupe de
// boutons radio : on choisit une valeur, on ne change pas d'onglet. Feuille :
// compte/reglages.css (.regl-ligne).
// ─────────────────────────────────────────────────────────────────────────────

// ancre : repère que la page des réglages atteint depuis une recherche ou une
// ligne précise (data-reglage-ancre, utils/ancreReglage.js).
export function Ligne({ titre, aide, children, colonne = false, ancre }) {
  return (
    <div className={`regl-ligne${colonne ? ' regl-ligne--colonne' : ''}`} data-reglage-ancre={ancre || undefined}>
      <div className="regl-ligne-texte">
        <div className="regl-ligne-titre">{titre}</div>
        {aide && <div className="regl-ligne-aide">{aide}</div>}
      </div>
      <div className="regl-ligne-controle">{children}</div>
    </div>
  );
}

export function ChoixPilules({ label, valeur, options, onChange }) {
  return (
    <div className="mots" role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const choisie = option.id === valeur;
        return (
          <button key={option.id} type="button" role="radio" aria-checked={choisie} onClick={() => { if (!choisie) onChange(option.id); }}>
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
// Styles lus par les sections qui composent elles-mêmes leur contenu.
export const ui = {
  liste: { display: 'flex', flexDirection: 'column', maxWidth: 760, minWidth: 0 },
  titre: { fontSize: 'calc(var(--t2) + 1px)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  aide: { fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 3, lineHeight: 1.45 },
  pied: { display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 12 },
  btn44: { minHeight: 44 },
};
