import React from 'react';
import { pls } from './Planning.styles.js';
import { metaMotif } from '../../utils/absences.js';
import { formatDuree, typeHoraire } from './planningModeles.js';
import { lignesDuJour } from './grillePlanning.js';
import { sansHorairePrevu } from './prevuPointe.js';
import { LignePointe } from './PrevuPointe.jsx';
import { LIBELLES_CHANGEMENT, PointChangement } from './PublicationSemaine.jsx';

// Absence (congé, formation, absence) posée en tête de case.
const PuceAbsence = ({ absence }) => {
  const m = metaMotif(absence.motif);
  return (
    <div className="pg-absence" style={{ color: m.texte }}>
      {m.label}
    </div>
  );
};

// Une case qui agit au clic agit aussi au clavier : focusable, Entrée et Espace.
// Reprise par les cartes de la liste du jour (Planning.jsx).
export const activable = (agir) => ({
  role: 'button',
  tabIndex: 0,
  onKeyDown: (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); agir(e); }
  },
});

// Case de la grille : un bloc par horaire, au fond de son moment (midi, soir,
// longue, continue), les heures en grand, puis le type, la durée et le poste
// (planning.css). Le midi tient la ligne du haut et le soir celle du bas
// (lignesDuJour), alignées sur toute la semaine : une ligne libre garde sa
// place, et le « + » du second horaire s'y pose. Une case sans bloc est un jour
// de repos. En mode remplissage, toucher la case pose le modèle choisi au lieu
// d'ouvrir la saisie.
//
// glisser (useGlisserHoraires, null quand le glisser n'est pas permis) : un
// horaire s'attrape à la souris ou par appui long ; il ne sélectionne pas de
// texte et n'ouvre pas le menu d'appui long. origineId : l'horaire traîné
// (pâli, contour pointillé) ; souleveId : l'horaire soulevé par l'appui long.
// pied : posé sous les horaires du jour, dans la case (marque de conformité
// CCNT) ; une case vide n'en reçoit pas, les règles du jour visent un jour
// travaillé.
//
// Noms (lot B de l'audit du planning) : chaque commande se nomme par son
// geste, la personne, le jour, puis les heures, assemblés par aria-labelledby
// sur des nœuds déjà affichés (idNom : le nom dans l'en-tête de ligne ; idJour :
// le jour dans l'en-tête de colonne) et sur les libellés communs de
// LibellesHoraires (libelles), rendus une fois par la grille. Aucune chaîne
// neuve à traduire.
//
// marques (lot C, publication) : Map(id → 'ajoute' | 'modifie') des horaires
// changés depuis la publication de leur semaine ; un point discret, et son
// libellé ajouté au nom de l'horaire pour le lecteur d'écran.
//
// Prévu et pointé : le bloc teinté ne porte que l'horaire prévu ; ce qui a été
// pointé s'écrit dessous, sans fond (LignePointe), avec le point ambré d'un
// pointage à vérifier. Les deux se lisent dans le nom de l'horaire.
const ShiftCell = ({ userId, date, getShiftsDay, canWrite, openAddPrefill, openEditShift, calcHeures, selectionMode = false, selectedIds, toggleShiftSelected, absence = null, onRemplir = null, glisser = null, pied = null, idNom, idJour, libelles, marques = null }) => {
  const contexte = `${idNom} ${idJour}`;
  const shifts = getShiftsDay(userId, date);
  const remplir = (e) => { e.stopPropagation(); onRemplir(userId, date); };
  if (shifts.length === 0) {
    const ajouter = onRemplir ? remplir : () => !selectionMode && canWrite && openAddPrefill(userId, date);
    const actif = Boolean(onRemplir) || (canWrite && !selectionMode);
    return (
      <div
        className="pg-vide"
        data-remplir={onRemplir ? '' : undefined}
        onClick={ajouter}
        {...(actif ? { ...activable(ajouter), 'aria-labelledby': `${libelles.ajouter} ${contexte}` } : null)}
      >
        {absence && <PuceAbsence absence={absence} />}
        {canWrite && !selectionMode && !absence && <span className="pg-plus" aria-hidden="true">+</span>}
      </div>
    );
  }
  const lignes = lignesDuJour(shifts);
  const second = (e) => { e.stopPropagation(); openAddPrefill(userId, date); };
  const bloc = (shift) => {
    const heures = calcHeures(shift.debut, shift.fin, shift.pause);
    const selected = selectionMode && selectedIds?.has(shift.id);
    const t = typeHoraire(shift.typeShift);
    const sansPrevu = sansHorairePrevu(shift);
    const attrapable = Boolean(glisser) && !selectionMode && !onRemplir;
    const origine = attrapable && glisser.origineId === shift.id;
    const souleve = attrapable && glisser.souleveId === shift.id;
    const onClick = (e) => {
      e.stopPropagation();
      // Le lâcher d'un glisser n'ouvre pas « Modifier l'horaire ».
      if (glisser && glisser.clicIgnore()) return;
      if (onRemplir) { onRemplir(userId, date); return; }
      if (selectionMode) { toggleShiftSelected?.(shift.id); return; }
      if (canWrite) openEditShift(shift);
    };
    // Hors sélection (la case à cocher porte alors l'action), l'horaire se
    // modifie au clavier ; son nom, « Modifier l'horaire de Tom Durand,
    // mar 15.12., 16:00-21:00, Soir », est assemblé par aria-labelledby.
    const modifiable = !selectionMode && (canWrite || Boolean(onRemplir));
    const marque = marques?.get(shift.id) || null;
    const nomMarque = marque ? ` ${libelles[marque]}` : '';
    return (
      <div
        key={shift.id}
        className="pg-pose"
        data-choisi={selected ? '' : undefined}
        style={{
          '--bloc': t.bloc, '--teinte': t.teinte,
          cursor: attrapable ? 'grab' : 'pointer',
          ...(attrapable ? pls.horaireAttrapable : null), ...(origine ? pls.horaireOrigine : null), ...(souleve ? pls.horaireSouleve : null),
        }}
        onClick={onClick}
        {...(attrapable ? { 'data-planning-horaire': shift.id, onPointerDown: (e) => glisser.surPointerDown(e, shift), onContextMenu: (e) => e.preventDefault() } : null)}
        {...(modifiable ? { ...activable(onClick), 'aria-labelledby': `${libelles.modifier} ${contexte} shift-h-${shift.id} shift-t-${shift.id}${shift.pointageDebut ? ` shift-p-${shift.id}` : ''}${nomMarque}` } : null)}
      >
        <div className="pg-horaire" data-sans-prevu={sansPrevu ? '' : undefined}>
          {selectionMode && <input type="checkbox" checked={!!selected} onChange={() => toggleShiftSelected?.(shift.id)} onClick={(e) => e.stopPropagation()} aria-labelledby={`${libelles.selection} ${contexte} shift-h-${shift.id}${nomMarque}`} />}
          <span id={`shift-h-${shift.id}`} className="pg-heures">{sansPrevu ? 'Hors planning' : `${shift.debut}-${shift.fin}`}{marque && <PointChangement type={marque} />}</span>
          {(!sansPrevu || shift.poste) && (
            <span className="pg-detail">
              {!sansPrevu && <span id={`shift-t-${shift.id}`} className="pg-type">{t.label}</span>}
              {heures > 0 && <>, <span className="pg-duree" data-no-translate>{formatDuree(heures)}</span></>}
              {shift.poste && <>{!sansPrevu && ', '}<span>{shift.poste}</span></>}
            </span>
          )}
        </div>
        <LignePointe shift={shift} id={`shift-p-${shift.id}`} court />
      </div>
    );
  };
  // Un seul horaire ce jour-là : l'autre ligne est libre, le « + » s'y pose.
  const plus = canWrite && !selectionMode && !onRemplir && shifts.length < 2 ? (
    <div className="pg-second mini" onClick={second} {...activable(second)} aria-labelledby={`${libelles.second} ${contexte}`}>
      <span className="pg-plus" aria-hidden="true">+</span>
    </div>
  ) : null;
  return (
    <>
      <div className="pg-ligne" data-service="midi">
        {absence && <PuceAbsence absence={absence} />}
        {lignes.midi.map(bloc)}
        {!lignes.midi.length && plus}
      </div>
      <div className="pg-ligne" data-service="soir">
        {lignes.soir.map(bloc)}
        {!lignes.soir.length && plus}
        {pied}
      </div>
    </>
  );
};

// Libellés communs des commandes de la grille, rendus une fois et cachés : les
// noms des cases s'y réfèrent par aria-labelledby. prefixe : un useId de la
// grille, pour que deux écrans montés ensemble ne partagent pas leurs ids.
export const libellesHoraires = (prefixe) => ({
  modifier: `${prefixe}modifier`,
  ajouter: `${prefixe}ajouter`,
  second: `${prefixe}second`,
  selection: `${prefixe}selection`,
  tout: `${prefixe}tout`,
  ajoute: `${prefixe}ajoute`,
  modifie: `${prefixe}modifie`,
});

export function LibellesHoraires({ libelles }) {
  return (
    <div hidden>
      <span id={libelles.modifier}>Modifier l'horaire de</span>
      <span id={libelles.ajouter}>Ajouter un horaire</span>
      <span id={libelles.second}>Ajouter un second horaire</span>
      <span id={libelles.selection}>Sélectionner cet horaire</span>
      <span id={libelles.tout}>Sélectionner tous les horaires</span>
      <span id={libelles.ajoute}>{LIBELLES_CHANGEMENT.ajoute}</span>
      <span id={libelles.modifie}>{LIBELLES_CHANGEMENT.modifie}</span>
    </div>
  );
}

export default ShiftCell;
