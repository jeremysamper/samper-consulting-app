import React from 'react';
import { Btn, Compte, Rangee } from '../../../components/ui/index.jsx';
import { Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import { fmtQte } from '../../../utils/echelleRecette.js';
import { lireListe } from './collerListe.js';

// « Coller une liste » : une ligne par ingrédient, lue en direct. Rien n'est
// écrit dans la fiche avant « Ajouter » ; Annuler ne laisse aucune ligne.

export default function ColleListe({ onAjouter, onClose }) {
  const [texte, setTexte] = React.useState('');
  const lignes = lireListe(texte);
  return (
    <Fenetre
      id="fiche-coller"
      titre="Coller une liste"
      sousTitre="Un ingrédient par ligne, avec sa quantité."
      onClose={onClose}
      largeur={520}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={!lignes.length} onClick={() => onAjouter(lignes)}>
            {lignes.length > 1 ? <span>Ajouter <span data-no-translate="">{lignes.length}</span> ingrédients</span> : 'Ajouter'}
          </Btn>
        </>
      )}
    >
      <textarea
        autoFocus
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        rows={7}
        placeholder={'200 g farine\n3 œufs\nlait 25 cl\nsel'}
        aria-label="Liste d’ingrédients"
        style={{ ...st.champ, minHeight: 150, resize: 'vertical' }}
      />
      {lignes.length > 0 && (
        <div className="fenetre-bandes">
          <h3 className="groupe-titre" style={{ paddingBlock: '6px 4px' }}><Compte titre="Lignes lues" n={lignes.length} /></h3>
          <div className="bandes">
            {lignes.map((l, i) => (
              <Rangee
                key={i}
                titre={l.nom}
                droite={l.quantite > 0
                  ? <span style={{ color: 'var(--text2)' }}><span data-no-translate="">{fmtQte(l.quantite)}</span> <span>{l.unite}</span></span>
                  : <span style={{ color: 'var(--text2)' }}>quantité à saisir</span>}
              />
            ))}
          </div>
        </div>
      )}
    </Fenetre>
  );
}
