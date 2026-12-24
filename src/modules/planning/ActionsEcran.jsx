import React from 'react';
import { CalendarOff, Download, EyeOff, Folder, ListChecks, MoreHorizontal, Plus, SlidersHorizontal } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import MenuAncre from '../../components/ui/MenuAncre.jsx';
import { DessinModele, DessinPlusieurs, DessinSemaine, DessinUnHoraire } from './DessinsPlanning.jsx';
import { pls } from './Planning.styles.js';
import { estDirectionPlanning } from './gardesPlanning.js';

// Demandes de congé et échanges repris : le bouton n'est là que si quelque
// chose attend ; le bloc entier reste sur l'accueil du module. Il se pose à côté
// du choix de l'équipe, au-dessus de la grille ou de la liste du jour.
export function BoutonATraiter({ nombre, onOuvrir }) {
  if (!nombre) return null;
  return (
    <Btn onClick={onOuvrir} aria-haspopup="dialog" data-a-traiter-pilule="">
      <span>À traiter</span> <span style={pls.compteTraiter} data-no-translate>{nombre}</span>
    </Btn>
  );
}

// Barre de l'écran de tâche, sur la ligne du titre : trois gestes et pas un de
// plus. « Sélection rapide » prend des horaires d'un toucher (un second toucher
// la termine) ; « Gérer » range ce qui est rare ; « Ajouter », le seul bouton
// plein, montre en dessins les quatre façons de poser des horaires. Au
// téléphone, la sélection n'est plus que son signe et « Gérer » passe dans le
// « … » de la barre du haut.
export default function ActionsEcran({
  activeTab, aTraiter, canExport, canWrite, choixAbsences, choixContrats, choixReglages, isMobile,
  masquesEtab, mobileDate, modeles, openBatchModal, openNouvelHoraire, ouvrirDupliquer, selectedDate,
  selectionMode, setExportOuvert, setShowMasques, basculerSelection, demarrerRemplissage, user
}) {
  const grille = activeTab === 'planning';
  const ecrit = canWrite && grille;
  const signe = (choix, Icone) => choix && { titre: choix.titre, onClick: choix.onClick, Icone };
  const rares = [
    canExport && { titre: 'Exporter', Icone: Download, onClick: () => setExportOuvert(true) },
    grille && signe(choixAbsences, CalendarOff),
    grille && estDirectionPlanning(user?.role) && masquesEtab.status !== 'absent' && { titre: 'Personnes masquées', Icone: EyeOff, onClick: () => setShowMasques(true) },
    signe(choixContrats, Folder),
    signe(choixReglages, SlidersHorizontal),
  ].filter(Boolean);
  return (
    <>
      {aTraiter}
      {ecrit && (isMobile ? (
        <button type="button" className="picto pl-selection" aria-label="Sélection rapide" aria-pressed={selectionMode} onClick={basculerSelection}>
          <ListChecks size={22} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : (
        <Btn className="pl-selection" aria-pressed={selectionMode} onClick={basculerSelection}>
          <ListChecks size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Sélection rapide</span>
        </Btn>
      ))}
      <GestesTete id="planning-gerer" titre="Gérer le planning" gestes={rares}>
        {rares.length > 1 && (
          <MenuAncre id="planning-gerer" titre="Gérer le planning" gestes={rares} className="pl-gerer">
            <MoreHorizontal size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>Gérer</span>
          </MenuAncre>
        )}
      </GestesTete>
      {ecrit && (
        <MenuAncre
          id="planning-ajouter" titre="Ajouter des horaires" variant="primary" className="pl-ajouter" largeur={460}
          gestes={[
            { titre: 'Nouvel horaire', dessin: <DessinUnHoraire />, onClick: () => openNouvelHoraire('', isMobile ? mobileDate : selectedDate) },
            { titre: 'Plusieurs horaires', dessin: <DessinPlusieurs />, onClick: openBatchModal },
            !isMobile && modeles.length > 0 && { titre: 'Remplir avec un modèle', dessin: <DessinModele />, onClick: () => demarrerRemplissage(modeles[0]) },
            { titre: 'Dupliquer la semaine', dessin: <DessinSemaine />, onClick: ouvrirDupliquer },
          ]}
        >
          <Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter</span>
        </MenuAncre>
      )}
    </>
  );
}
