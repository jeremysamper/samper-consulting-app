import React from 'react';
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

function Liste({ children }) {
  return <div style={st.liste} data-cadre="">{children}</div>;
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
        <div style={st.bloc}>
          <p style={st.phrase}>
            <span>{zeros.length}</span> {zeros.length > 1 ? 'produits sont à zéro aux deux derniers comptages.' : 'produit est à zéro aux deux derniers comptages.'}
            {' '}<span>{zeros.length > 1 ? 'Voulez-vous les retirer de ce comptage ?' : 'Voulez-vous le retirer de ce comptage ?'}</span>
          </p>
          <div style={st.rangee}>
            <SegmentedTabs tabs={CHOIX_ZEROS} active={choixZeros} onChange={onChoixZeros} />
            <button type="button" style={st.lien} onClick={() => setVoirZeros((v) => !v)} aria-expanded={voirZeros}>
              {voirZeros ? 'Masquer la liste' : 'Voir la liste'}
            </button>
          </div>
          {voirZeros && (
            <Liste>
              {zeros.map((l) => {
                const cle = cleProduit(l.produit);
                return (
                  <label key={cle} style={{ ...st.ligne, ...(choixZeros === 'garder' ? st.eteinte : null) }}>
                    <input type="checkbox" style={st.case} checked={!decochesZeros.includes(cle)} disabled={choixZeros === 'garder'} onChange={() => onBasculerZero(cle)} />
                    <span data-no-translate style={st.nom}>{l.produit}</span>
                  </label>
                );
              })}
            </Liste>
          )}
        </div>
      )}
      {pieces.length > 0 && (
        <div style={st.bloc}>
          <p style={st.phrase}>
            <span>{pieces.length}</span> {pieces.length > 1 ? 'produits maison se comptent au poids.' : 'produit maison se compte au poids.'}
            {' '}<span>{pieces.length > 1 ? 'Voulez-vous les compter en pièces, une pièce par portion de la fiche ?' : 'Voulez-vous le compter en pièces, une pièce par portion de la fiche ?'}</span>
          </p>
          <div style={st.rangee}>
            <span style={st.compte}>
              <span>{pieces.length - decochesPieces.length}</span> / <span>{pieces.length}</span> en pièces
            </span>
            <button type="button" style={st.lien} onClick={() => setVoirPieces((v) => !v)} aria-expanded={voirPieces}>
              {voirPieces ? 'Masquer la liste' : 'Voir la liste'}
            </button>
          </div>
          {voirPieces && (
            <Liste>
              {pieces.map(({ ligne, converti }) => {
                const cle = cleProduit(ligne.produit);
                const compte = ligne.precedent != null;
                return (
                  <label key={cle} style={st.ligne}>
                    <input type="checkbox" style={st.case} checked={!decochesPieces.includes(cle)} onChange={() => onBasculerPiece(cle)} />
                    <span style={st.texte}>
                      <span data-no-translate style={st.nom}>{ligne.produit}</span>
                      <span style={st.detail}>
                        {compte ? (
                          <>
                            <span data-no-translate>{nombre(ligne.precedent)} {ligne.unite}</span>
                            {' '}{Number(ligne.precedent) < 2 ? 'devient' : 'deviennent'}{' '}
                            <span data-no-translate>{nombre(converti.precedent)}</span>
                            {' '}{Number(converti.precedent) < 2 ? 'pièce' : 'pièces'}
                          </>
                        ) : 'Pas de dernier comptage'}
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

const st = {
  bloc: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--rule-soft)' },
  phrase: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.45 },
  rangee: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  compte: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  lien: { background: 'transparent', border: 'none', padding: '0 4px', minHeight: 44, color: 'var(--lien)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', cursor: 'pointer' },
  liste: { display: 'flex', flexDirection: 'column', maxHeight: 240, overflowY: 'auto', background: 'var(--zone)', borderRadius: 'var(--r)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', padding: '0 12px' },
  ligne: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 'var(--ligne)', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', cursor: 'pointer', padding: '4px 0' },
  eteinte: { opacity: 0.65, cursor: 'default' },
  case: { width: 20, height: 20, flexShrink: 0, cursor: 'pointer' },
  texte: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  nom: { fontSize: 'var(--t2)', color: 'var(--text)', minWidth: 0, wordBreak: 'break-word' },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)' },
};
