import React from 'react';
import { zurichClock, zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';
import { pointageDuJour } from './pointageDuJour.js';
import { equipeParEtat, heuresDe, heuresPrevues, serviceDeHoraire, serviceDuJour } from './accueilPlanning.js';
import { ajouterJours as ajouterJoursIso } from './planningModeles.js';
import { absencesDuJour } from '../../utils/absences.js';
import AccueilPlanning from './AccueilPlanning.jsx';
import { CarteRemplacements } from '../remplacements/index.js';
import { heuresPointees } from './pointageRegles.js';
import { useMaintenantZurich } from '../../hooks/useMaintenantZurich.js';

// Accueil du module (lot E : sorti de Planning.jsx) : la personne (pointage du
// jour, prochain service), l'équipe du jour, la semaine et « Gérer ». Les
// calculs partent des horaires déjà lus par le parent.
//
// Lot D : le geste du jour suit la règle de la carte du tableau de bord
// (gestePointage.js), bascule comprise, sur l'heure relue toutes les 30 s ; un
// horaire resté ouvert derrière le geste garde sa ligne et son départ. Les
// pointages à vérifier rejoignent « À traiter ».
export default function PlanningAccueil({
  absencesEtab, absencesVisibles, aVerifier = [], canExport, canWrite, choixAbsences, choixContrats, choixReglages,
  dernierGesteRef, dureeLisible, echanges, echangesRepris, employees, enCoursAccueil,
  estComptePoste, groupeDeId, groupesActifs, horaires, isMobile, mesGroupesPoste, nomDe,
  planningEtab, planningVisible, pointePourMoi, pointerArrivee, pointerDepart, pointerHorsPlanning,
  remplacements, setEcran, setEnCoursAccueil, setExportOuvert, setRemplacerShiftId,
  setShowDupliquer, surGarde, ouvrirPointage, user
}) {
  const { minutes: maintenantMin } = useMaintenantZurich();
  // ─── Accueil du module : la personne, l'équipe du jour, la semaine ───
  const aujourdhuiZ = zurichToday();
  const maintenantZ = zurichClock();
  const mesHoraires = planningEtab.filter(s => s.userId === user.id);
  const mesHorairesDuJour = mesHoraires.filter(s => s.date === aujourdhuiZ);
  const dureePointee = mesHorairesDuJour.reduce((t, s) => t + (heuresPointees(s) || 0), 0);
  const jour = pointePourMoi ? { ...pointageDuJour(mesHorairesDuJour, maintenantMin), duree: dureeLisible(dureePointee), enCours: enCoursAccueil } : null;
  // Prochain service : le premier qui n'est pas encore terminé (même règle que MonPlanning).
  const prochainService = mesHoraires
    .filter(s => s.date > aujourdhuiZ || (s.date === aujourdhuiZ && (s.fin || '') > maintenantZ))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.debut || '').localeCompare(b.debut || ''))[0] || null;
  // L'équipe du jour se compte en personnes : arrivées sur prévues, parmi
  // celles que l'écran montre (un compte partagé ne voit que ses groupes).
  const duJour = planningVisible.filter(s => s.date === aujourdhuiZ
    && (!(groupesActifs && estComptePoste && !canWrite) || mesGroupesPoste.has(groupeDeId(s.userId))));
  // Un seul service à la fois (celui en cours, sinon le prochain) : la carte
  // et les chiffres de l'équipe parlent du même, nommé dans le titre.
  const serviceEquipe = serviceDuJour(duJour, zurichNowMinutes());
  const duService = serviceEquipe ? duJour.filter(s => serviceDeHoraire(s) === serviceEquipe) : duJour;
  const equipeDuJour = { pointes: new Set(duJour.filter(s => s.pointageDebut).map(s => s.userId)).size, total: new Set(duJour.map(s => s.userId)).size };
  const lundiZ = ajouterJoursIso(aujourdhuiZ, -((new Date(aujourdhuiZ + 'T12:00:00').getDay() + 6) % 7));
  const horairesSemaine = planningVisible.filter(s => s.date >= lundiZ && s.date <= ajouterJoursIso(lundiZ, 6)).length;
  // Repères et carte de l'accueil (direction Galet) : mêmes horaires que les
  // tuiles, absences du jour sous la garde de la grille (absencesVisibles).
  const etatsEquipe = { ...equipeParEtat(duService, zurichNowMinutes()), service: serviceEquipe };
  const heuresSemaine = dureeLisible(heuresPrevues(planningVisible.filter(s => s.date >= lundiZ && s.date <= ajouterJoursIso(lundiZ, 6))));
  // Le total de l'équipe est un chiffre de direction (audit du planning 5.4) :
  // qui ne gère pas le planning voit ses propres heures de la semaine, celles
  // de Mes horaires ; un compte de pointage partagé n'en voit aucune.
  const mesHeuresSemaine = !canWrite && pointePourMoi ? heuresDe(planningEtab, user.id, lundiZ, ajouterJoursIso(lundiZ, 6)) : null;
  const absentsDuJour = absencesDuJour(absencesVisibles, aujourdhuiZ).map(a => nomDe(a.userId));

  // Un geste, une action : le départ en cours, l'arrivée prévue, ou l'arrivée
  // hors planning ; un second toucher dans la foulée est ignoré. Le départ
  // d'un horaire resté ouvert passe par le même temps mort.
  const unGeste = async (geste) => {
    const t = performance.now();
    if (enCoursAccueil || t - dernierGesteRef.current < 1500) return;
    dernierGesteRef.current = t;
    setEnCoursAccueil(true);
    try {
      await geste();
    } finally {
      setEnCoursAccueil(false);
    }
  };
  const pointerDepuisAccueil = () => unGeste(() => {
    if (jour.action === 'depart') return pointerDepart(jour.shift);
    if (jour.action === 'arrivee') return pointerArrivee(jour.shift);
    return pointerHorsPlanning();
  });
  const pointerPrecedent = (shift) => unGeste(() => pointerDepart(shift));
  return (
    <AccueilPlanning
      jour={jour}
      prochain={prochainService}
      equipe={equipeDuJour}
      semaine={horairesSemaine}
      etats={etatsEquipe}
      heures={canWrite ? heuresSemaine : null}
      mesHeures={mesHeuresSemaine}
      absents={absentsDuJour}
      canWrite={canWrite}
      sansEquipe={canWrite && !employees.some(u => !['consultant', 'patron'].includes(u.role))}
      aValider={canWrite ? echangesRepris : []}
      carteRemplacements={(
        <CarteRemplacements service={remplacements} userId={user.id} chef={canWrite} nomDe={nomDe}
          onValide={() => horaires.relire()} onOuvrir={setRemplacerShiftId} style={{ marginBottom: 24 }} />
      )}
      demandes={canWrite ? absencesEtab.demandes : []}
      aVerifier={canWrite ? aVerifier : []}
      moi={user.id}
      onGarde={surGarde}
      onOuvrirPointage={ouvrirPointage}
      onPointerPrecedent={pointerPrecedent}
      absences={absencesVisibles}
      onDeciderDemande={absencesEtab.decider}
      shifts={planningEtab}
      nomDe={nomDe}
      onDecider={echanges.decider}
      gerer={[
        // Sur téléphone, les cartes du pointage n'ouvrent pas le détail : pas de correction.
        !isMobile && { titre: 'Corriger un pointage', detail: 'Touchez ensuite la ligne de la personne.', onClick: () => setEcran('equipe') },
        choixAbsences,
        { titre: 'Dupliquer la semaine', onClick: () => setShowDupliquer(true) },
        canExport && { titre: 'Exporter', onClick: () => setExportOuvert(true) },
        choixContrats,
        choixReglages,
      ]}
      onPointer={pointerDepuisAccueil}
      onHoraires={() => setEcran('horaires')}
      onEquipe={() => setEcran('equipe')}
      onPlanning={() => setEcran('planning')}
    />
  );
}
