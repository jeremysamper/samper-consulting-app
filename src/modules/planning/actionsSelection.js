import { notifyLegacy } from '../../legacy/legacyApi.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { basculerLot, basculerTout, etatDuLot, lotsDeLaGrille } from './selectionGrille.js';

// Sélection rapide de la grille et suppression des horaires choisis (lot E :
// sorties de Planning.jsx). Les règles des lots sont dans selectionGrille.js.
export function actionsSelection({
  isMobile, joursGrille, legacySB, mobileDate, passeFiltre, planningVisible, quitterModes, selectedIds,
  setBulkDeleting, setPlanning, setSelectedIds, setShowBulkDeleteConfirm, shiftsGrille
}) {
  // Les horaires à l'écran, et eux seuls : le jour lu au téléphone, les jours de
  // la grille sinon, dans la catégorie affichée. « Tout sélectionner » ne prend
  // jamais un horaire que « Supprimer » effacerait sans qu'on l'ait vu.
  const lots = isMobile
    ? lotsDeLaGrille(planningVisible.filter(s => passeFiltre(s.userId)), [mobileDate])
    : lotsDeLaGrille(shiftsGrille, joursGrille);

  const basculerHoraires = (ids) => setSelectedIds(prev => basculerLot(prev, ids));
  const toggleShiftSelected = (id) => basculerHoraires([id]);

  const allVisibleSelected = etatDuLot(selectedIds, lots.tous) === 'tout';
  const toggleSelectAllVisible = () => setSelectedIds(prev => basculerTout(prev, lots.tous));

  const doBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkDeleting(true);
    try {
      if (legacySB) {
        await legacySB.db.deleteShifts(ids); // une seule requête delete().in('id', [...])
      }
      const idSet = new Set(ids);
      setPlanning(prev => prev.filter(s => !idSet.has(s.id)));
      notifyLegacy(`${ids.length} horaire${ids.length > 1 ? 's' : ''} supprimé${ids.length > 1 ? 's' : ''}`, 'success');
      quitterModes();
      setShowBulkDeleteConfirm(false);
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'planning')}`, 'error');
    } finally {
      setBulkDeleting(false);
    }
  };
  return { allVisibleSelected, basculerHoraires, doBulkDelete, lots, toggleSelectAllVisible, toggleShiftSelected };
}
