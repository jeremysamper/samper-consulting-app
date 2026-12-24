import React from 'react';
import { CalendarOff, Copy, Download, EyeOff, Folder, ListChecks, Plus, SlidersHorizontal } from 'lucide-react';
import { BoutonActions } from './planningUi.jsx';
import { Btn } from '../../components/ui/index.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import { pls } from './Planning.styles.js';
import { estDirectionPlanning } from './gardesPlanning.js';
import { libelleModele } from './planningModeles.js';

// Demandes de congé et échanges repris : le bouton n'est là que si quelque
// chose attend ; le bloc entier reste sur l'accueil du module. Au téléphone, il
// se pose à côté du choix de l'équipe (Planning.jsx).
export function BoutonATraiter({ nombre, onOuvrir }) {
  if (!nombre) return null;
  return (
    <Btn onClick={onOuvrir} aria-haspopup="dialog" data-a-traiter-pilule="">
      <span>À traiter</span> <span style={pls.compteTraiter} data-no-translate>{nombre}</span>
    </Btn>
  );
}

// Barre de l'écran de tâche (lot E : sortie de Planning.jsx), sur la ligne du
// titre : Gérer, « À traiter » quand une demande attend, Exporter, Dupliquer,
// puis Ajouter, le seul bouton plein. Au téléphone, la barre tient à côté du
// titre : ce qui est rare passe dans le « … » de la barre du haut (dupliquer et
// exporter compris), « Ajouter » ne garde que son signe.
export default function ActionsEcran({
  activeTab, aTraiterAilleurs = false, canExport, canWrite, choixAbsences, choixContrats, choixReglages, isMobile,
  masquesEtab, mobileDate, modeles, nbATraiter, openBatchModal, openNouvelHoraire, ouvrirDupliquer,
  selectedDate, selectionMode, setATraiterOuvert, setExportOuvert, setRemplissage, setSelectedIds,
  setSelectionMode, setShowMasques, toggleSelectionMode, user
}) {
  const grille = activeTab === 'planning';
  const aTraiter = grille && <BoutonATraiter nombre={nbATraiter} onOuvrir={() => setATraiterOuvert(true)} />;
  const signe = (choix, Icone) => choix && { ...choix, Icone };
  const gestes = [
    isMobile && canWrite && grille && { titre: 'Dupliquer la semaine', Icone: Copy, onClick: ouvrirDupliquer },
    isMobile && canExport && { titre: 'Exporter', Icone: Download, onClick: () => setExportOuvert(true) },
    canWrite && grille && { titre: 'Sélectionner plusieurs horaires', detail: 'Pour les supprimer ou les recopier ailleurs.', Icone: ListChecks, onClick: () => { setRemplissage(null); if (!selectionMode) toggleSelectionMode(); } },
    grille && signe(choixAbsences, CalendarOff),
    grille && estDirectionPlanning(user?.role) && masquesEtab.status !== 'absent' && { titre: 'Personnes masquées', detail: "Retirer quelqu'un de l'affichage du planning.", Icone: EyeOff, onClick: () => setShowMasques(true) },
    signe(choixContrats, Folder),
    signe(choixReglages, SlidersHorizontal),
  ];
  return (
    <>
      {isMobile && !aTraiterAilleurs && aTraiter}
      <GestesTete id="planning-gerer" titre="Gérer le planning" gestes={gestes}>
        <BoutonActions id="planning-gerer" label="Gérer" style={pls.gererBtn} titre="Gérer le planning" sections={[{ items: gestes }]} />
      </GestesTete>
      {!isMobile && aTraiter}
      {canExport && !isMobile && (
        <Btn onClick={() => setExportOuvert(true)}>Exporter</Btn>
      )}
      {canWrite && grille && !isMobile && (
        <Btn onClick={ouvrirDupliquer}>Dupliquer</Btn>
      )}
      {canWrite && grille && (
        <BoutonActions
          id="planning-ajouter"
          className="ui-btn ui-btn--primary"
          label={<><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter</span></>}
          style={pls.addBtn}
          titre="Ajouter des horaires"
          sousTitre="Ou touchez directement une case du planning."
          sections={[
            { items: [
              { titre: 'Nouvel horaire', detail: 'Une personne, un jour, heures au choix.', onClick: () => openNouvelHoraire('', isMobile ? mobileDate : selectedDate) },
              { titre: 'Plusieurs personnes ou plusieurs jours', detail: 'Le même horaire pour toute une équipe ou toute une semaine.', onClick: openBatchModal },
            ] },
            !isMobile && {
              titre: 'Remplir la grille avec un modèle',
              items: modeles.map(m => ({ titre: `Remplir avec « ${m.nom} »`, detail: `${libelleModele(m)}. Touchez ensuite chaque case à remplir.`, onClick: () => { setSelectionMode(false); setSelectedIds(new Set()); setRemplissage(m); } })),
            },
          ].filter(Boolean)}
        />
      )}
    </>
  );
}
