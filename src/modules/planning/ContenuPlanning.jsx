import React from 'react';
import MonPlanning from './MonPlanning.jsx';
import { zurichClock, zurichToday } from '../../utils/zurichTime.js';
import { LibellesHoraires } from './ShiftCell.jsx';
import PlanningTelephone from './PlanningTelephone.jsx';
import GrillePlanning from './GrillePlanning.jsx';
import { decaler as decalerCcnt, lundiDe as lundiCcnt } from './conformiteCcnt.js';
import { heuresContractuelles } from './gardesPlanning.js';
import { PanneauCcnt } from './ConformiteCcnt.jsx';
import PointageJour from './PointageJour.jsx';
import { absenceDe, metaMotif } from '../../utils/absences.js';

// Coût du personnel (direction seulement) : chargé à la demande, la lecture de
// la Comptabilité ne part que pour qui voit les salaires.
const CarteCoutPersonnel = React.lazy(() => import('./CarteCoutPersonnel.jsx'));

// Contenu de l'écran de tâche (lot E : sorti de Planning.jsx) : Mes horaires,
// le pointage du jour, le jour au téléphone ou la grille de la semaine.
export default function ContenuPlanning({
  absencesEtab, absencesVisibles, activeTab, assurerHoraires, barrePub, canPointShift, canWrite,
  clavier, constatsCcnt, constatsCcntCase, contratsEtab, coutJours, currentMonthLabel, DAYS,
  debutGrille, demoData, dureeLisible, echanges, enSections, etablissement, filtreEffectif,
  finGrille, getMondayOfCurrentWeek, getShiftsDay, glisse, glisser, glisserActif, groupesActifs,
  horairesCouvrent, horizon, idPl, isMobile, jourMobileDemande, jourPointageDemande, joursGrille, libelleFermeture,
  libelles, lignesGrille, marquesPub, mobileDate, monSolde, monthlyHoursByUser, nomDe,
  ongletsGroupes, openAddPrefill, openEditShift, passeFiltre, phones, planningEtab, planningVisible,
  pointageDate, pointePourMoi, pointerArrivee, pointerDepart, pointsCcntPub, porteeCout, prenomDe,
  publicationEmploye, publicationsEtab, remplirCase, remplissage, selectedDate,
  selectedIds, selectionMode, semaineDemandee, setCoutJours, setExportOuvert, setGroupeFiltre,
  setHorizon, setMobileDate, setPointageDate, setSelectedDate, setSelectedShift, setShowDetailModal, shiftsGrille,
  todayStr, toggleShiftSelected, user, voitCoutPersonnel, weeklyHoursByUser
}) {
  // Coût de la période affichée en une ligne au-dessus de la grille, rendu
  // par la carte du coût (onResume) ; null tant qu'il n'est pas calculé.
  // Lot E : descendu de Planning.jsx ; le contenu reste monté une fois lu.
  const [resumeCout, setResumeCout] = React.useState(null);

  return (
    <>
      {activeTab === 'moi' ? (
        <MonPlanning
          userId={user.id}
          shifts={planningEtab}
          horairesCouvrent={horairesCouvrent}
          assurerHoraires={assurerHoraires}
          absenceDe={(uid, d) => { const a = absenceDe(absencesVisibles, uid, d); return a ? metaMotif(a.motif).label : null; }}
          semaineInitiale={getMondayOfCurrentWeek()}
          aujourdhui={zurichToday()}
          maintenant={zurichClock()}
          solde={monSolde}
          onExporter={() => setExportOuvert(true)}
          echanges={echanges}
          nomDe={nomDe}
          conges={pointePourMoi && absencesEtab.status !== 'absent' ? { lignes: absencesEtab.lignes, demander: absencesEtab.demander, retirer: absencesEtab.supprimer } : null}
          publication={publicationEmploye}
        />
      ) : activeTab === 'planning' ? (
        // Écran de la grille (lot L5, puis lot A de l'audit) : la grille et ses
        // filtres dans une carte, le coût en une ligne au-dessus d'elle, la
        // carte détaillée du coût et la conformité dessous. « À traiter » est
        // une pilule de la barre (fenêtre).
        <div className="pl-planning">
        <LibellesHoraires libelles={libelles} />
        {isMobile ? (
          <PlanningTelephone
            absencesVisibles={absencesVisibles}
            barrePub={barrePub}
            canWrite={canWrite}
            demoData={demoData}
            echanges={echanges}
            enSections={enSections}
            groupesActifs={groupesActifs}
            idPl={idPl}
            libelleFermeture={libelleFermeture}
            libelles={libelles}
            marquesPub={marquesPub}
            jourDemande={jourMobileDemande}
            mobileDate={mobileDate}
            openAddPrefill={openAddPrefill}
            openEditShift={openEditShift}
            passeFiltre={passeFiltre}
            phones={phones}
            planningVisible={planningVisible}
            prenomDe={prenomDe}
            publicationsEtab={publicationsEtab}
            selectedIds={selectedIds}
            selectionMode={selectionMode}
            setMobileDate={setMobileDate}
            todayStr={todayStr}
            toggleShiftSelected={toggleShiftSelected}
          />
        ) : (
          <GrillePlanning
            absencesVisibles={absencesVisibles} barrePub={barrePub} canWrite={canWrite}
            clavier={clavier} constatsCcntCase={constatsCcntCase} contratsEtab={contratsEtab}
            coutJours={coutJours} currentMonthLabel={currentMonthLabel} DAYS={DAYS}
            debutGrille={debutGrille} demoData={demoData} dureeLisible={dureeLisible}
            echanges={echanges} enSections={enSections} etablissement={etablissement}
            filtreEffectif={filtreEffectif} finGrille={finGrille}
            getMondayOfCurrentWeek={getMondayOfCurrentWeek} getShiftsDay={getShiftsDay}
            glisse={glisse} glisser={glisser} glisserActif={glisserActif} horizon={horizon}
            idPl={idPl} joursGrille={joursGrille} libelleFermeture={libelleFermeture}
            libelles={libelles} lignesGrille={lignesGrille} marquesPub={marquesPub}
            monthlyHoursByUser={monthlyHoursByUser} ongletsGroupes={ongletsGroupes}
            openAddPrefill={openAddPrefill} openEditShift={openEditShift} phones={phones}
            prenomDe={prenomDe} publicationsEtab={publicationsEtab} remplirCase={remplirCase}
            remplissage={remplissage} resumeCout={resumeCout} selectedDate={selectedDate}
            selectedIds={selectedIds} selectionMode={selectionMode}
            semaineDemandee={semaineDemandee} setGroupeFiltre={setGroupeFiltre}
            setHorizon={setHorizon} setSelectedDate={setSelectedDate} shiftsGrille={shiftsGrille}
            toggleShiftSelected={toggleShiftSelected} voitCoutPersonnel={voitCoutPersonnel}
            weeklyHoursByUser={weeklyHoursByUser}
          />
        )}
        <div className="paire pl-suites">
        {voitCoutPersonnel && (
          <React.Suspense fallback={null}>
            <CarteCoutPersonnel
              etablissement={etablissement}
              debut={isMobile ? lundiCcnt(mobileDate) : debutGrille}
              fin={isMobile ? decalerCcnt(lundiCcnt(mobileDate), 6) : finGrille}
              shifts={shiftsGrille}
              aujourdhui={zurichToday()}
              nomDe={nomDe}
              heuresEtab={heuresContractuelles(etablissement)}
              onParJour={isMobile ? null : setCoutJours}
              onResume={isMobile ? null : setResumeCout}
              sansJours={!isMobile}
              portee={porteeCout}
            />
          </React.Suspense>
        )}
        {canWrite && <PanneauCcnt constats={constatsCcnt} personnes={lignesGrille} nomDe={nomDe} pointsMaison={pointsCcntPub} />}
        </div>
        </div>
      ) : activeTab === 'pointage' ? (
        <PointageJour
          aujourdhui={todayStr}
          canPointShift={canPointShift}
          dureeLisible={dureeLisible}
          enSections={enSections}
          filtreEffectif={filtreEffectif}
          isMobile={isMobile}
          jourDemande={jourPointageDemande}
          onJour={setPointageDate}
          ongletsGroupes={ongletsGroupes}
          passeFiltre={passeFiltre}
          planningVisible={planningVisible}
          pointageDate={pointageDate}
          setGroupeFiltre={setGroupeFiltre}
          pointerArrivee={pointerArrivee}
          pointerDepart={pointerDepart}
          setSelectedShift={setSelectedShift}
          setShowDetailModal={setShowDetailModal}
        />
      ) : null}
    </>
  );
}
