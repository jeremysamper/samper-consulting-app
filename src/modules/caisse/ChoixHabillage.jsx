import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { GROUPES_COULEURS, GROUPES_PICTOS, LIBELLES_COULEURS } from './boutons.js';
import './choixHabillage.css';

// ─────────────────────────────────────────────────────────────────────────────
// Choix d'une couleur et d'un picto pour un bouton produit (BoutonFiche) ou une
// catégorie (réglages de la caisse). Les couleurs se lisent comme un nuancier :
// une bande par famille, ses teintes l'une contre l'autre, la choisie cerclée.
// « Aucune » et « Aucun » en tête rendent le bouton neutre. Cibles de 44 px.
// ─────────────────────────────────────────────────────────────────────────────

export function ChoixCouleur({ valeur, onChange }) {
  return (
    <div className="nuancier">
      <div><Btn choisi={valeur == null} onClick={() => onChange(null)}>Aucune</Btn></div>
      {GROUPES_COULEURS.map((g) => (
        <div key={g.titre} role="group" aria-label={g.titre}>
          <div className="nuancier-titre" aria-hidden="true">{g.titre}</div>
          <div className="nuancier-bande">
            {g.cles.map((c) => (
              <button
                key={c} type="button" aria-label={LIBELLES_COULEURS[c]} title={LIBELLES_COULEURS[c]}
                aria-pressed={valeur === c} onClick={() => onChange(c)} style={{ background: `var(--caisse-${c})` }}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ChoixPicto({ valeur, onChange }) {
  return (
    <div className="nuancier">
      <div><Btn choisi={valeur == null} onClick={() => onChange(null)}>Aucun</Btn></div>
      {GROUPES_PICTOS.map((g) => (
        <div key={g.titre} role="group" aria-label={g.titre}>
          <div className="nuancier-titre" aria-hidden="true">{g.titre}</div>
          <div className="nuancier-pictos">
            {g.pictos.map((p) => (
              <Btn key={p.id} choisi={valeur === p.id} onClick={() => onChange(p.id)} ariaLabel={p.libelle} title={p.libelle}>
                <p.Icone size={22} strokeWidth={1.75} aria-hidden="true" />
              </Btn>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
