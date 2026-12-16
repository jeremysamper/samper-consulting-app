import { ajouterJours as ajouterJoursIso } from './planningModeles.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { besoinReprendre } from './fenetreHoraires.js';

// Ouverture des fenêtres de la barre de l'écran et du mode sélection (lot E :
// sortie de Planning.jsx) : saisie groupée, « Dupliquer vers… », Dupliquer et
// relevé CCNT.
export function ouvertureFenetres({
  assurerHoraires, batchOuvertureRef, ecran, equipe, isMobile, lectureEchec, mobileDate, modeles,
  planningEtab, selectedDate, selectedIds, setBatchConflictMode, setBatchDebut, setBatchEnd,
  setBatchFin, setBatchModele, setBatchPause, setBatchPoste, setBatchStart, setBatchTypeShift,
  setBatchUserIds, setBatchWeekdays, setCcntEmployeeId, setCcntMonth, setDemultSources, setEcran,
  setMobileDate, setSelectedDate, setShowBatchModal, setShowCCNTModal, setShowDupliquer, todayStr
}) {
  // ═══════════════ SAISIE GROUPÉE (Axe 3) ═══════════════

  const openBatchModal = () => {
    const premier = modeles.find(m => m.segments.length === 1) || null;
    const seg = premier?.segments[0];
    setBatchUserIds(new Set());
    setBatchStart(selectedDate);
    setBatchEnd(ajouterJoursIso(selectedDate, 6));
    setBatchWeekdays(new Set([0, 1, 2, 3, 4, 5, 6]));
    setBatchTypeShift(seg?.typeShift || 'simple');
    setBatchDebut(seg?.debut || '09:00');
    setBatchFin(seg?.fin || '17:00');
    setBatchPause(seg?.pause ?? 30);
    setBatchModele(null);
    setBatchPoste('');
    setBatchConflictMode('skip');
    batchOuvertureRef.current += 1;
    setShowBatchModal(true);
  };

  // ─── « Dupliquer vers… » depuis le mode sélection ───
  // Les horaires sélectionnés vers N employés × N jours cochés
  // (DupliquerVersModal, plan planCopieVers : un horaire pointé n'est jamais remplacé).
  const openDuplicateSelection = () => {
    const sources = planningEtab.filter(s => selectedIds.has(s.id));
    if (sources.length === 0) { notifyLegacy('Sélectionnez au moins un horaire.', 'warning'); return; }
    setDemultSources(sources);
  };

  // Après une duplication de la fenêtre Dupliquer encore ouverte : la grille
  // montre le résultat (semaine suivante après « Copier sur la suivante »),
  // et l'accueil ouvre « Faire le planning ».
  const apresDuplication = (action) => {
    if (action === 'suivante') {
      if (isMobile) setMobileDate(d => ajouterJoursIso(d, 7));
      else setSelectedDate(d => ajouterJoursIso(d, 7));
    }
    if (ecran !== 'planning') setEcran('planning');
  };
  // Sur téléphone, la semaine de la fenêtre est celle du jour affiché.
  const lundiDe = (iso) => ajouterJoursIso(iso, -((new Date(iso + 'T12:00:00').getDay() + 6) % 7));
  // « Dupliquer » s'ouvre une fois lues les huit semaines que « Reprendre la
  // semaine du … » propose (lot E). Lecture en échec : la fenêtre s'ouvre et
  // le dit (nonActualise).
  const ouvrirDupliquer = () => {
    if (lectureEchec) { setShowDupliquer(true); return; }
    assurerHoraires(besoinReprendre(isMobile ? lundiDe(mobileDate) : selectedDate)).then(() => setShowDupliquer(true));
  };

  // ═══════════════ EXPORT CCNT ═══════════════
  // Conforme aux art. 15 et 21 CCNT hôtellerie-restauration suisse

  const openCCNTModal = () => {
    setCcntEmployeeId(equipe[0]?.id || null);
    setCcntMonth(todayStr.slice(0, 7));
    setShowCCNTModal(true);
  };
  return {
    apresDuplication, lundiDe, openBatchModal, openCCNTModal, openDuplicateSelection,
    ouvrirDupliquer
  };
}
