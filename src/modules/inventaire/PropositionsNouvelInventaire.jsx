import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { cleProduit } from './inventaireLignes.js';

// Lot B, B3 et B4 : ce que la fenêtre « Nouvel inventaire » propose quand
// l'inventaire reprend le dernier du périmètre. Les produits à zéro aux deux
// derniers comptages, à retirer ou à garder (L-7) ; les produits maison
// comptés au poids, à compter en pièces (L-9). Tout est coché ; rien n'est
// écrit avant « Créer », qui applique ces choix aux lignes construites.

const CHOIX_ZEROS = [
  { id: 'retirer', label: 'Les retirer' },
  { id: 'garder', label: 'Les garder' },
];

const nombre = (x) => String(Math.round(Number(x) * 1000) / 1000);

const N = ({ children }) => <span data-no-translate="">{children}</span>;

function Liste({ children }) {
  return <div className="cases cases--une" style={{ maxHeight: 240, overflowY: 'auto' }}>{children}</div>;
}

export default function PropositionsNouvelInventaire({
  zeros, pieces, choixZeros, onChoixZeros, decochesZeros, onBasculerZero, decochesPieces, onBasculerPiece,
}) {
  const [voirZeros, setVoirZeros] = React.useState(false);
  const [voirPieces, setVoirPieces] = React.useState(false);
  if (!zeros.length && !pieces.length) return null;
  return (
    <>
      {zeros.length > 0 && (
        <div>
          <p className="phrase" style={{ color: 'var(--text)', paddingBlock: 0 }}>
            <N>{zeros.length}</N> <span>{zeros.length > 1 ? 'produits étaient à zéro aux deux derniers comptages.' : 'produit était à zéro aux deux derniers comptages.'}</span>
            {' '}<span>{zeros.length > 1 ? 'Les retirer de ce comptage ?' : 'Le retirer de ce comptage ?'}</span>
          </p>
          <div className="pile-tete">
            <SegmentedTabs size="sm" tabs={CHOIX_ZEROS} active={choixZeros} onChange={onChoixZeros} />
            <Btn onClick={() => setVoirZeros((v) => !v)} aria-expanded={voirZeros}>{voirZeros ? 'Masquer la liste' : 'Voir la liste'}</Btn>
          </div>
          {voirZeros && (
            <Liste>
              {zeros.map((l) => {
                const cle = cleProduit(l.produit);
                return (
                  <label key={cle} style={choixZeros === 'garder' ? { opacity: 0.65, cursor: 'default' } : undefined}>
                    <input type="checkbox" checked={!decochesZeros.includes(cle)} disabled={choixZeros === 'garder'} onChange={() => onBasculerZero(cle)} />
                    <span data-no-translate>{l.produit}</span>
                  </label>
                );
              })}
            </Liste>
          )}
        </div>
      )}
      {pieces.length > 0 && (
        <div>
          <p className="phrase" style={{ color: 'var(--text)', paddingBlock: 0 }}>
            <span>Vous pesez</span> <N>{pieces.length}</N> <span>{pieces.length > 1 ? 'produits maison.' : 'produit maison.'}</span>
            {' '}<span>{pieces.length > 1 ? 'Les compter à la pièce, à raison d’une pièce par portion ?' : 'Le compter à la pièce, à raison d’une pièce par portion ?'}</span>
          </p>
          <div className="pile-tete">
            <span className="rangee-detail" style={{ fontSize: 'var(--t2)' }}><N>{pieces.length - decochesPieces.length} / {pieces.length}</N> <span>en pièces</span></span>
            <Btn onClick={() => setVoirPieces((v) => !v)} aria-expanded={voirPieces}>{voirPieces ? 'Masquer la liste' : 'Voir la liste'}</Btn>
          </div>
          {voirPieces && (
            <Liste>
              {pieces.map(({ ligne, converti }) => {
                const cle = cleProduit(ligne.produit);
                const compte = ligne.precedent != null;
                return (
                  <label key={cle}>
                    <input type="checkbox" checked={!decochesPieces.includes(cle)} onChange={() => onBasculerPiece(cle)} />
                    <span>
                      <span data-no-translate>{ligne.produit}</span>
                      <span className="cases-aide">
                        {compte ? (
                          <>
                            <span data-no-translate>{nombre(ligne.precedent)} {ligne.unite}</span>
                            {' '}<span>{Number(ligne.precedent) < 2 ? 'devient' : 'deviennent'}</span>{' '}
                            <span data-no-translate>{nombre(converti.precedent)}</span>
                            {' '}<span>{Number(converti.precedent) < 2 ? 'pièce' : 'pièces'}</span>
                          </>
                        ) : 'C’est votre premier comptage. Vous n’avez pas encore de résultat à comparer.'}
                      </span>
                    </span>
                  </label>
                );
              })}
            </Liste>
          )}
        </div>
      )}
    </>
  );
}
