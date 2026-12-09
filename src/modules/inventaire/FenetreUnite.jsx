import React from 'react';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { UNITES_INVENTAIRE } from './inventaireLignes.js';

// Unité d'un produit hors catalogue (lot A, A4). Un nom que le catalogue ne
// connaît pas n'a pas d'unité : la fenêtre la demande avant que la ligne
// existe. Un toucher sur une unité crée le produit dans cette unité ;
// Annuler, la croix ou Échap ne créent rien.
// Props : nom, onChoisir(unite), onAnnuler().

const N = ({ children }) => <span data-no-translate>{children}</span>;

export default function FenetreUnite({ nom, onChoisir, onAnnuler }) {
  return (
    <Fenetre
      id="inventaire-unite-produit"
      titre="Choisir l'unité"
      onClose={onAnnuler}
      largeur={440}
      pied={<Btn onClick={() => onAnnuler()}>Annuler</Btn>}
    >
      <p style={st.phrase}>
        <span>Le produit</span> « <N>{nom}</N> » <span>n'est pas dans le catalogue.</span>
        {' '}<span>Choisissez l'unité dans laquelle il sera compté.</span>
      </p>
      <div role="group" aria-label="Unités" style={st.unites}>
        {UNITES_INVENTAIRE.map(u => (
          <Btn key={u} onClick={() => onChoisir(u)}>{u}</Btn>
        ))}
      </div>
    </Fenetre>
  );
}

const st = {
  phrase: { margin: 0, color: 'var(--text)', fontSize: 'var(--t2)', lineHeight: 1.5 },
  unites: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, marginTop: 16 },
};
