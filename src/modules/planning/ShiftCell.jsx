import React from 'react';
import { pls } from './Planning.styles.js';
import { metaMotif } from '../../utils/absences.js';
import { filetType, fondMoment, formatDuree, typeHoraire } from './planningModeles.js';
import { aVerifier, closDOffice } from './pointageRegles.js';
import { LIBELLES_CHANGEMENT, PointChangement } from './PublicationSemaine.jsx';
import { PointAVerifier } from './PointageAVerifier.jsx';

// Absence (congé, formation, absence) posée en tête de case.
const PuceAbsence = ({ absence }) => {
  const m = metaMotif(absence.motif);
  return (
    <div style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: m.texte, textAlign: 'center' }}>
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

// Case de la grille : les horaires du jour écrits en clair (« Midi », puis les
// heures), sur fond neutre avec le filet gauche du type. En mode remplissage, toucher la case pose le
// modèle choisi au lieu d'ouvrir la saisie.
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
// Pointage à vérifier (lot D) : un point ambré dans la ligne du type, image
// nommée « Pointage à vérifier », lue avec le nom de l'horaire.
const ShiftCell = ({ userId, date, getShiftsDay, canWrite, openAddPrefill, openEditShift, calcHeures, selectionMode = false, selectedIds, toggleShiftSelected, absence = null, onRemplir = null, glisser = null, pied = null, idNom, idJour, libelles, marques = null }) => {
  const contexte = `${idNom} ${idJour}`;
  const shifts = getShiftsDay(userId, date);
  const remplir = (e) => { e.stopPropagation(); onRemplir(userId, date); };
  if (shifts.length === 0) {
    const ajouter = onRemplir ? remplir : () => !selectionMode && canWrite && openAddPrefill(userId, date);
    const actif = Boolean(onRemplir) || (canWrite && !selectionMode);
    return (
      <div
        style={{ ...pls.emptyCell, ...(absence ? { flexDirection: 'column', gap: 2, justifyContent: 'center' } : null), ...(onRemplir ? { background: 'var(--selection)' } : null) }}
        onClick={ajouter}
        {...(actif ? { ...activable(ajouter), 'aria-labelledby': `${libelles.ajouter} ${contexte}` } : null)}
      >
        {absence && <PuceAbsence absence={absence} />}
        {canWrite && !selectionMode && !absence && <span style={pls.addHint} aria-hidden="true">+</span>}
      </div>
    );
  }
  const ordered = [...shifts].sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, height: '100%' }}>
      {absence && <PuceAbsence absence={absence} />}
      {ordered.map(shift => {
        const heures = calcHeures(shift.debut, shift.fin, shift.pause);
        const enPoste = shift.pointageDebut && !shift.pointageFin;
        const selected = selectionMode && selectedIds?.has(shift.id);
        const t = typeHoraire(shift.typeShift);
        // Le fond dit le moment du jour (matin jusqu'à 15 h, soir ensuite) ; la
        // sélection et le pointage en cours passent devant. Le type se lit au
        // filet gauche.
        const bg = selected ? 'var(--selection)' : enPoste ? 'var(--success-bg)' : (fondMoment(shift.debut) || 'var(--surface2)');
        const etat = enPoste ? 'en poste' : closDOffice(shift) ? "clos d'office" : shift.pointageFin ? 'pointé' : null;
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
            style={{
              ...pls.shiftCell, background: bg, boxShadow: souleve ? `${filetType(t)}, var(--sh)` : filetType(t), cursor: attrapable ? 'grab' : 'pointer', padding: '4px 6px 4px 8px', border: selected ? '1px solid var(--onglet)' : 'none', display: 'flex', alignItems: 'flex-start', gap: 4,
              ...(attrapable ? pls.horaireAttrapable : null), ...(origine ? pls.horaireOrigine : null), ...(souleve ? pls.horaireSouleve : null),
            }}
            onClick={onClick}
            {...(attrapable ? { 'data-planning-horaire': shift.id, onPointerDown: (e) => glisser.surPointerDown(e, shift), onContextMenu: (e) => e.preventDefault() } : null)}
            {...(modifiable ? { ...activable(onClick), 'aria-labelledby': `${libelles.modifier} ${contexte} shift-h-${shift.id} shift-t-${shift.id}${nomMarque}` } : null)}
          >
            {selectionMode && (
              <input type="checkbox" checked={!!selected} onChange={() => toggleShiftSelected?.(shift.id)} onClick={(e) => e.stopPropagation()} style={{ marginTop: 1 }} aria-labelledby={`${libelles.selection} ${contexte} shift-h-${shift.id}${nomMarque}`} />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div id={`shift-t-${shift.id}`} style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text2)' }}>{t.label}{etat ? `, ${etat}` : ''}{marque && <PointChangement type={marque} style={{ marginLeft: 5, verticalAlign: 'middle' }} />}{aVerifier(shift) && <PointAVerifier style={{ marginLeft: 5, verticalAlign: 'middle' }} />}</div>
              <div id={`shift-h-${shift.id}`} style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text)', whiteSpace: 'nowrap' }}>{shift.debut}-{shift.fin}</div>
              {(shift.poste || heures) && (
                <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>{[heures > 0 && formatDuree(heures), shift.poste].filter(Boolean).join(', ')}</div>
              )}
            </div>
          </div>
        );
      })}
      {pied}
      {canWrite && !selectionMode && !onRemplir && shifts.length < 2 && (
        <div
          style={{ ...pls.emptyCell, minHeight: 22, padding: '2px', fontSize: 'var(--t1)' }}
          onClick={(e) => { e.stopPropagation(); openAddPrefill(userId, date); }}
          {...activable((e) => { e.stopPropagation(); openAddPrefill(userId, date); })}
          aria-labelledby={`${libelles.second} ${contexte}`}
        >
          <span style={{ ...pls.addHint, fontSize: 'var(--t2)' }} aria-hidden="true">+</span>
        </div>
      )}
    </div>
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
      <span id={libelles.ajoute}>{LIBELLES_CHANGEMENT.ajoute}</span>
      <span id={libelles.modifie}>{LIBELLES_CHANGEMENT.modifie}</span>
    </div>
  );
}

export default ShiftCell;
