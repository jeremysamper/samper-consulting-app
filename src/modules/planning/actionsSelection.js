import { notifyLegacy } from '../../legacy/legacyApi.js';
import { messageErreur } from '../../utils/messageErreur.js';

// Sélection multiple de la grille et suppression des horaires choisis (lot E :
// sorties de Planning.jsx).
export function actionsSelection({
  DAYS, isMobile, legacySB, mobileDate, planningVisible, selectedIds, setBulkDeleting, setPlanning,
  setSelectedIds, setSelectionMode, setShowBulkDeleteConfirm
}) {
  // ═══════════════ SUPPRESSION MULTIPLE (Axe 2) ═══════════════

  // Horaires actuellement visibles dans la vue planning - base du « tout sélectionner ».
  // En mobile, l'unité affichée est le jour ; en desktop, la plage de jours de la grille.
  const visibleShifts = isMobile
    ? planningVisible.filter(s => s.date === mobileDate)
    : planningVisible.filter(s => DAYS.some(d => d.date === s.date));

  const toggleSelectionMode = () => {
    setSelectionMode(prev => {
      if (prev) setSelectedIds(new Set()); // on quitte → on vide la sélection
      return !prev;
    });
  };

  const toggleShiftSelected = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = visibleShifts.length > 0 && visibleShifts.every(s => selectedIds.has(s.id));
  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(visibleShifts.map(s => s.id)));
  };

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
      setSelectedIds(new Set());
      setSelectionMode(false);
      setShowBulkDeleteConfirm(false);
    } catch (err) {
      notifyLegacy('Suppression impossible. ' + messageErreur(err, 'planning'), 'error');
    } finally {
      setBulkDeleting(false);
    }
  };
  return {
    allVisibleSelected, doBulkDelete, toggleSelectAllVisible, toggleSelectionMode,
    toggleShiftSelected
  };
}
