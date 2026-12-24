import React from 'react';
import { Btn } from './index.jsx';

// Barre d'outils du mode sélection multiple.
// S'affiche au-dessus d'une liste quand le mode sélection est actif.
//
// Props :
//   count        : nombre d'éléments sélectionnés
//   total        : nombre total d'éléments sélectionnables
//   allSelected  : tous les éléments sont-ils sélectionnés
//   onToggleAll  : () => void - tout sélectionner / tout désélectionner
//   onDelete     : () => void - supprimer la sélection (masqué si absent)
//   onExport     : () => void - exporter la sélection (masqué si absent)
//   exportLabel  : libellé du bouton d'export (défaut « Exporter »)
//   onCancel     : () => void - quitter le mode sélection
//   busy         : booléen - désactive les actions pendant un traitement
//   children     : actions supplémentaires propres au module, rendues avant Exporter
export function SelectionToolbar({
  count = 0, total = 0, allSelected = false, onToggleAll,
  onDelete, onExport, exportLabel = 'Exporter', onCancel, busy = false, children,
}) {
  return (
    <div className="no-print bandeau-geste">
      <span>
        <span>Sélection</span>{' '}
        <strong style={{ fontWeight: 'var(--g3)' }} data-no-translate="">{count}</strong>
        <span data-no-translate="" style={{ color: 'var(--text2)' }}> / {total}</span>
      </span>
      {onToggleAll && (
        <Btn onClick={onToggleAll} disabled={busy}>{allSelected ? 'Tout désélectionner' : 'Tout sélectionner'}</Btn>
      )}
      <span style={{ flex: '1 1 0' }} />
      <Btn onClick={onCancel} disabled={busy}>Annuler</Btn>
      {onDelete && (
        <Btn variant="danger" onClick={onDelete} disabled={count === 0 || busy}>
          <span><span>Supprimer</span> <span data-no-translate="">({count})</span></span>
        </Btn>
      )}
      {children}
      {onExport && (
        <Btn variant={children ? 'ghost' : 'primary'} onClick={onExport} disabled={count === 0 || busy}>
          <span><span>{exportLabel}</span> <span data-no-translate="">({count})</span></span>
        </Btn>
      )}
    </div>
  );
}

export default SelectionToolbar;
