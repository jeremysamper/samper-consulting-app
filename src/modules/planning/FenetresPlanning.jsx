import React from 'react';
import FenetreDetail from './FenetreDetail.jsx';
import { Fenetre } from './planningUi.jsx';
import ATraiter from './ATraiter.jsx';
import FenetreHoraire from './FenetreHoraire.jsx';
import { FenetreRemplacer } from '../remplacements/index.js';
import ReleveCcnt from './ReleveCcnt.jsx';
import DupliquerVersModal from './DupliquerVersModal.jsx';
import { pls } from './Planning.styles.js';
import { ConfirmationCcnt } from './ConformiteCcnt.jsx';
import SaisieRapide from './SaisieRapide.jsx';
import DupliquerModal from './DupliquerModal.jsx';
import FantomeHoraire from './FantomeHoraire.jsx';
import BandeauAnnuler from './BandeauAnnuler.jsx';
import ExportModal from './ExportModal.jsx';
import MasquesModal from './MasquesModal.jsx';
import AbsencesModal from './AbsencesModal.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import SaisieGroupee from './SaisieGroupee.jsx';
import { absenceDe, metaMotif } from '../../utils/absences.js';

// Fenêtres du module (lot E : sorties de Planning.jsx), dans l'ordre du rendu
// d'avant. Chacune s'ouvre sur un état que le parent garde.
export default function FenetresPlanning({
  absencesEtab, absencesVisibles, activeTab, allVisibleSelected, apresDuplication, assurerHoraires,
  aTraiterOuvert, aTraiterVisible, aVerifier = [], batchConflictMode, batchDebut, batchEnd, batchFin, batchModele,
  batchOuvertureRef, batchPause, batchPoste, batchSaving, batchStart, batchTypeShift, batchUserIds,
  batchWeekdays, bulkDeleting, canExport, canPointShift, canWrite, ccntEmployeeId, ccntMonth,
  confirmationCcnt, confirmerCcnt, contratsEtab, controleSaisie, DAYS, demoData, demultSources,
  doBulkDelete, dureeLisible, echanges, ecritures, editForm, editionPrete, employees, equipe,
  estAbsent, etabId, etablissement, exportOuvert, getMondayOfCurrentWeek, glisse, glisser,
  groupeDeId, groupeePrete, groupesActifs, groupesEtab, horaires, horairesCouvrent, horizon, idPl,
  indexEtab, isMobile, lectureEchec, legacySB, lundiDe, masquesEtab, mobileDate, modeles, nomDe,
  openCCNTModal, openDuplicateSelection, openNouvelHoraire, peutRemplacerShift, phones, planning,
  planningEtab, planningVisible, pointageEditForm, pointageEditMode, pointageEditSaving,
  pointerArrivee, pointerDepart, releveCcntPret, remplacements, remplacerShiftId, repondreCcnt,
  resetPointage, saisieRapide, selectedDate, selectedIds, selectedShift, selectionMode,
  setATraiterOuvert, setBatchConflictMode, setBatchDebut, setBatchEnd, setBatchFin, setBatchModele,
  setBatchPause, setBatchPoste, setBatchSaving, setBatchStart, setBatchTypeShift, setBatchUserIds,
  setBatchWeekdays, setCcntEmployeeId, setCcntMonth, setDemultSources, setEditForm, setExportOuvert,
  setPlanning, setPointageEditForm, setPointageEditMode, setPointageEditSaving, setRemplacerShiftId,
  setSaisieRapide, setSelectedIds, setSelectedShift, setSelectionMode, setShowAbsences,
  setShowBatchModal, setShowBulkDeleteConfirm, setShowCCNTModal, setShowDetailModal,
  setShowDupliquer, setShowEditModal, setShowMasques, showAbsences, showBatchModal,
  showBulkDeleteConfirm, showCCNTModal, showDetailModal, showDupliquer, showEditModal, showMasques,
  toggleSelectAllVisible, toggleSelectionMode, user, ouvrirCorrection, ouvrirPointage, surGarde
}) {
  return (
    <>
      {/* Modale détail */}
      {/* Fenêtres sur Fenetre : portail, rôle de dialogue, Échap, « × » nommé,
          geste retour ; ouvertes depuis un menu, elles restent ouvertes. */}
      {showDetailModal && selectedShift && (
        <FenetreDetail
          canPointShift={canPointShift} canWrite={canWrite} legacySB={legacySB} moi={user.id}
          peutRemplacerShift={peutRemplacerShift} phones={phones} surGarde={surGarde}
          pointageEditForm={pointageEditForm} pointageEditMode={pointageEditMode}
          pointageEditSaving={pointageEditSaving} pointerArrivee={pointerArrivee}
          pointerDepart={pointerDepart} resetPointage={resetPointage} selectedShift={selectedShift}
          setPlanning={setPlanning} setPointageEditForm={setPointageEditForm}
          setPointageEditMode={setPointageEditMode} setPointageEditSaving={setPointageEditSaving}
          setRemplacerShiftId={setRemplacerShiftId} setSelectedShift={setSelectedShift}
          setShowDetailModal={setShowDetailModal}
        />
      )}

      {/* « À traiter » de la grille : les cartes de l'accueil du module
          (Accepter, Refuser, Garder le pointage), sans leur cadre ; la
          fenêtre se ferme quand plus rien n'attend (effet resteATraiter).
          Le détail d'un horaire, ouvert depuis une ligne, monte par-dessus
          (monté après elle) et y ramène à sa fermeture. */}
      {aTraiterOuvert && aTraiterVisible && (
        <Fenetre id="planning-a-traiter" titre="À traiter" onClose={() => setATraiterOuvert(false)} largeur={600}>
          <ATraiter
            demandes={absencesEtab.demandes}
            echanges={echanges.statut === 'pret' ? echanges.echanges : []}
            absences={absencesVisibles}
            shifts={planningEtab}
            nomDe={nomDe}
            onDeciderDemande={absencesEtab.decider}
            onDeciderEchange={echanges.decider}
            aVerifier={aVerifier}
            moi={user.id}
            onGarde={surGarde}
            onOuvrirPointage={ouvrirPointage}
            sansCadre
          />
        </Fenetre>
      )}

      {/* Modale ajout/édition. Une clé par horaire : la fenêtre garde l'état
          de son ouverture, celui d'un autre horaire ne passe jamais. */}
      {showEditModal && editForm && (
        <FenetreHoraire key={editForm.id || 'nouvel-horaire'}
          absencesVisibles={absencesVisibles} canPointShift={canPointShift} canWrite={canWrite} confirmerCcnt={confirmerCcnt}
          controleSaisie={controleSaisie} demoData={demoData} dureeLisible={dureeLisible}
          editForm={editForm} editionPrete={editionPrete} employees={employees} etabId={etabId}
          idPl={idPl} isMobile={isMobile} legacySB={legacySB} modeles={modeles} moi={user.id}
          ouvrirCorrection={ouvrirCorrection} surGarde={surGarde}
          peutRemplacerShift={peutRemplacerShift} planningEtab={planningEtab}
          setEditForm={setEditForm} setPlanning={setPlanning}
          setRemplacerShiftId={setRemplacerShiftId} setShowDetailModal={setShowDetailModal}
          setShowEditModal={setShowEditModal}
        />
      )}

      {/* Remplacer un absent (lot RH-R1) */}
      {remplacerShiftId && (
        <FenetreRemplacer shiftId={remplacerShiftId} service={remplacements} nomDe={nomDe}
          onClose={() => setRemplacerShiftId(null)} onValide={() => horaires.relire()} />
      )}

      <ReleveCcnt
        ccntEmployeeId={ccntEmployeeId} ccntMonth={ccntMonth} demoData={demoData} equipe={equipe}
        etabId={etabId} etablissement={etablissement} planning={planning}
        releveCcntPret={releveCcntPret} setCcntEmployeeId={setCcntEmployeeId}
        setCcntMonth={setCcntMonth} setShowCCNTModal={setShowCCNTModal}
        showCCNTModal={showCCNTModal}
      />

      {/* ═══ « Dupliquer vers… » (depuis le mode sélection) ═══ */}
      {demultSources && (
        <DupliquerVersModal
          sources={demultSources}
          jours={DAYS}
          employees={employees}
          existants={planningEtab}
          estAbsent={estAbsent}
          etablissementId={etabId}
          onAppliquer={(plan) => ecritures.appliquerDuplication(plan, { mode: 'toast' })}
          onFait={() => { setDemultSources(null); setSelectionMode(false); setSelectedIds(new Set()); }}
          onClose={() => setDemultSources(null)}
        />
      )}
      {/* ═════════ BARRE D'ACTION SÉLECTION MULTIPLE (Axe 2) ═════════ */}
      {selectionMode && activeTab === 'planning' && (
        <div className="no-print barre-selection-planning" style={pls.selectionBar}>
          <button style={pls.selectionGhostBtn} onClick={toggleSelectAllVisible}>
            {allVisibleSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
          </button>
          <span style={pls.selectionCount}>{selectedIds.size} sélectionné{selectedIds.size > 1 ? 's' : ''}</span>
          <div style={{ flex: 1 }} />
          <button style={pls.selectionGhostBtn} onClick={toggleSelectionMode}>Annuler</button>
          <button
            style={{ ...pls.selectionGhostBtn, opacity: selectedIds.size === 0 ? 0.5 : 1 }}
            disabled={selectedIds.size === 0}
            onClick={openDuplicateSelection}
          >Dupliquer vers…</button>
          <button
            style={{ ...pls.selectionDeleteBtn, opacity: selectedIds.size === 0 ? 0.5 : 1 }}
            disabled={selectedIds.size === 0}
            onClick={() => setShowBulkDeleteConfirm(true)}
          >Supprimer ({selectedIds.size})</button>
        </div>
      )}

      {/* Confirmation CCNT : ouverte par confirmerCcnt avant une écriture qui
          crée une infraction, au-dessus de la fenêtre qui écrit. */}
      {confirmationCcnt && (
        <ConfirmationCcnt infractions={confirmationCcnt.infractions} nomDe={nomDe} onRepondre={repondreCcnt} />
      )}

      {saisieRapide && canWrite && (
        <SaisieRapide
          date={saisieRapide.date}
          userId={saisieRapide.userId}
          employees={employees}
          nomDe={nomDe}
          modeles={modeles}
          existants={planningEtab}
          onPoser={(m, uid, d) => ecritures.poserModele(m, uid, d)}
          onAutre={openNouvelHoraire}
          onClose={() => setSaisieRapide(null)}
        />
      )}

      {showDupliquer && canWrite && (
        <DupliquerModal
          semaine={isMobile ? lundiDe(mobileDate) : selectedDate}
          existants={planningEtab}
          employees={employees}
          estAbsent={estAbsent}
          nonActualise={lectureEchec}
          etablissementId={etabId}
          onDupliquer={(plan) => ecritures.appliquerDuplication(plan)}
          onFait={apresDuplication}
          onClose={() => setShowDupliquer(false)}
        />
      )}

      {/* Glisser-déposer : le fantôme qui suit le pointeur, puis le bandeau du
          dernier geste (Annuler, Copier plutôt, Copier ici). */}
      <FantomeHoraire glisse={glisse} refRacine={glisser.fantomeRef} nomDe={nomDe} />
      <BandeauAnnuler
        bandeau={ecritures.bandeau}
        nomDe={nomDe}
        pendantGlisser={Boolean(glisse)}
        onAnnuler={ecritures.annulerDernier}
        onCopierPlutot={ecritures.copierPlutot}
        onCopierIci={ecritures.copierIci}
        onFermer={ecritures.fermerMessage}
      />

      {exportOuvert && (
        <ExportModal
          semaine={activeTab === 'moi' ? getMondayOfCurrentWeek() : selectedDate}
          horizon={activeTab === 'moi' ? 1 : horizon}
          user={user}
          peutExporterEquipe={canExport}
          personnes={canExport ? employees : equipe.filter(u => u.id === user.id)}
          groupes={groupesActifs ? groupesEtab.groupes : []}
          groupeDe={groupeDeId}
          groupeNomDe={(uid) => groupesEtab.groupes.find(g => g.id === groupeDeId(uid))?.nom || ''}
          shifts={canExport ? planningVisible : planningEtab.filter(s => s.userId === user.id)}
          horairesCouvrent={horairesCouvrent}
          assurerHoraires={assurerHoraires}
          absenceDe={(uid, d) => { const a = absenceDe(absencesVisibles, uid, d); return a ? metaMotif(a.motif).label : null; }}
          nomDe={nomDe}
          etablissement={etablissement}
          contrats={contratsEtab.status === 'ready' ? contratsEtab.contrats : null}
          onCCNT={openCCNTModal}
          onClose={() => setExportOuvert(false)}
        />
      )}

      {/* Modèles d'horaires, groupes et contrats : dans la page des réglages
          (SectionsPlanning.jsx). Les personnes masquées restent ici. */}
      {showMasques && (
        <Fenetre id="planning-masques" titre="Personnes masquées" onClose={() => setShowMasques(false)} largeur={520}>
          {masquesEtab.status === 'loading'
            ? <p style={{ margin: 0, padding: 18, fontSize: 'var(--t2)', color: 'var(--text2)' }}>Chargement…</p>
            : (
              <MasquesModal
                employees={equipe}
                masques={masquesEtab.masques}
                masquer={masquesEtab.masquer}
                afficher={masquesEtab.afficher}
                roles={demoData.roles}
              />
            )}
        </Fenetre>
      )}

      {/* ═════════ MODALE CONFIRMATION SUPPRESSION MULTIPLE ═════════ */}
      {showAbsences && (
        <AbsencesModal
          onClose={() => setShowAbsences(false)}
          employees={employees}
          absences={absencesVisibles}
          status={absencesEtab.status}
          canWrite={canWrite}
          creer={absencesEtab.creer}
          supprimer={absencesEtab.supprimer}
          aujourdhui={zurichToday()}
        />
      )}

      {showBulkDeleteConfirm && (
        <Fenetre id="planning-supprimer-selection" titre="Supprimer les horaires sélectionnés ?" onClose={() => setShowBulkDeleteConfirm(false)} largeur={420}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 }}>
                Cette action est <strong>définitive</strong>. {selectedIds.size} horaire{selectedIds.size > 1 ? 's' : ''} {selectedIds.size > 1 ? 'seront supprimés' : 'sera supprimé'} en une seule opération.
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button style={pls.exportBtn} onClick={() => setShowBulkDeleteConfirm(false)}>{bulkDeleting ? 'Fermer' : 'Annuler'}</button>
                <button
                  style={{ ...pls.addBtn, background: 'var(--danger-fill)', borderColor: 'var(--danger-fill)', color: 'var(--on-danger)', opacity: bulkDeleting ? 0.5 : 1 }}
                  onClick={doBulkDelete}
                  disabled={bulkDeleting}
                >{bulkDeleting ? 'Suppression…' : `Supprimer (${selectedIds.size})`}</button>
              </div>
            </div>
        </Fenetre>
      )}

      {/* ═════════ MODALE SAISIE GROUPÉE (Axe 3) ═════════ */}
      {showBatchModal && (
        <SaisieGroupee
          batchConflictMode={batchConflictMode} batchDebut={batchDebut} batchEnd={batchEnd}
          batchFin={batchFin} batchModele={batchModele} batchOuvertureRef={batchOuvertureRef}
          batchPause={batchPause} batchPoste={batchPoste} batchSaving={batchSaving}
          batchStart={batchStart} batchTypeShift={batchTypeShift} batchUserIds={batchUserIds}
          batchWeekdays={batchWeekdays} confirmerCcnt={confirmerCcnt} demoData={demoData}
          dureeLisible={dureeLisible} employees={employees} estAbsent={estAbsent} etabId={etabId}
          groupeDeId={groupeDeId} groupeePrete={groupeePrete} groupesActifs={groupesActifs}
          groupesEtab={groupesEtab} indexEtab={indexEtab} legacySB={legacySB} modeles={modeles}
          setBatchConflictMode={setBatchConflictMode} setBatchDebut={setBatchDebut}
          setBatchEnd={setBatchEnd} setBatchFin={setBatchFin} setBatchModele={setBatchModele}
          setBatchPause={setBatchPause} setBatchPoste={setBatchPoste} setBatchSaving={setBatchSaving}
          setBatchStart={setBatchStart} setBatchTypeShift={setBatchTypeShift}
          setBatchUserIds={setBatchUserIds} setBatchWeekdays={setBatchWeekdays}
          setPlanning={setPlanning} setShowBatchModal={setShowBatchModal}
        />
      )}
    </>
  );
}
