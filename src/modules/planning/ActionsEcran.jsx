import React from 'react';
import { BoutonActions } from './planningUi.jsx';
import { pls } from './Planning.styles.js';
import { estDirectionPlanning } from './gardesPlanning.js';
import { libelleModele } from './planningModeles.js';

// Barre de l'écran de tâche (lot E : sortie de Planning.jsx), sur la ligne du
// titre : Ajouter, Dupliquer, Exporter, « À traiter » quand une demande
// attend, puis Gérer.
export default function ActionsEcran({
  activeTab, canExport, canWrite, choixAbsences, choixContrats, choixReglages, isMobile,
  masquesEtab, mobileDate, modeles, nbATraiter, openBatchModal, openNouvelHoraire, ouvrirDupliquer,
  selectedDate, selectionMode, setATraiterOuvert, setExportOuvert, setRemplissage, setSelectedIds,
  setSelectionMode, setShowMasques, toggleSelectionMode, user
}) {
  return (
    <>
      {canWrite && activeTab === 'planning' && (
        <BoutonActions
          id="planning-ajouter"
          label="Ajouter"
          style={pls.addBtn}
          titre="Ajouter des horaires"
          sousTitre="Ou touche directement une case du planning."
          sections={[
            { items: [
              { titre: 'Un horaire', detail: 'Une personne, un jour, heures au choix.', onClick: () => openNouvelHoraire('', isMobile ? mobileDate : selectedDate) },
              { titre: 'Plusieurs personnes ou plusieurs jours', detail: 'Le même horaire pour toute une équipe ou toute une semaine.', onClick: openBatchModal },
            ] },
            !isMobile && {
              titre: 'Remplir la grille avec un modèle',
              items: modeles.map(m => ({ titre: `Remplir avec « ${m.nom} »`, detail: `${libelleModele(m)}. Touchez ensuite chaque case à remplir.`, onClick: () => { setSelectionMode(false); setSelectedIds(new Set()); setRemplissage(m); } })),
            },
          ].filter(Boolean)}
        />
      )}
      {canWrite && activeTab === 'planning' && (
        <button style={pls.exportBtn} onClick={ouvrirDupliquer}>Dupliquer</button>
      )}
      {canExport && (
        <button style={pls.exportBtn} onClick={() => setExportOuvert(true)}>Exporter</button>
      )}
      {/* Demandes de congé et échanges repris : la pilule n'est là que si
          quelque chose attend ; le bloc entier reste sur l'accueil du module. */}
      {activeTab === 'planning' && nbATraiter > 0 && (
        <button type="button" style={pls.exportBtn} onClick={() => setATraiterOuvert(true)} aria-haspopup="dialog" data-a-traiter-pilule="">
          <span>À traiter</span> <span style={pls.compteTraiter} data-no-translate>{nbATraiter}</span>
        </button>
      )}
      {/* « Gérer » à l'écart des actions qui créent (Ajouter, Dupliquer) : il
          ne se touche pas par erreur. */}
      <BoutonActions
        id="planning-gerer"
        label="Gérer"
        style={pls.gererBtn}
        titre="Gérer le planning"
        sections={[{ items: [
          canWrite && activeTab === 'planning' && { titre: 'Sélectionner plusieurs horaires', detail: 'Pour les supprimer ou les recopier ailleurs.', onClick: () => { setRemplissage(null); if (!selectionMode) toggleSelectionMode(); } },
          activeTab === 'planning' && choixAbsences,
          activeTab === 'planning' && estDirectionPlanning(user?.role) && masquesEtab.status !== 'absent' && { titre: 'Personnes masquées', detail: "Retirer quelqu'un de l'affichage du planning.", onClick: () => setShowMasques(true) },
          choixContrats,
          choixReglages,
        ] }]}
      />
    </>
  );
}
