import React from 'react';
import { Fenetre } from './planningUi.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { fen } from '../../components/ui/Fenetres.jsx';
import { pls } from './Planning.styles.js';
import { TYPES_HORAIRE } from './planningModeles.js';
import { calcHeures } from './soldesHeures.js';
import { metaMotif } from '../../utils/absences.js';
import { BandeauRemplacer } from '../remplacements/index.js';
import { alertLegacy, confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { controleHoraire } from './controleHoraire.js';
import { champsModifies } from './saisieHoraire.js';
import { aVerifier } from './pointageRegles.js';
import { DetailAVerifier, GarderPointage } from './PointageAVerifier.jsx';
import { LignePointe } from './PrevuPointe.jsx';

// Fenêtre « Nouvel horaire » ou « Modifier l'horaire » (lot E : sortie de
// Planning.jsx) : la saisie, son contrôle (chevauchement, règles CCNT),
// l'enregistrement et la suppression. Son état reste au parent.
// Les champs sont l'horaire prévu. Ce qui a été pointé se lit au-dessus, à part,
// et se corrige dans la fenêtre du détail, jamais ici.
// Pointage à vérifier (lot D) : en tête, la raison, « Garder le pointage » et
// la correction manuelle (fenêtre du détail), sous la condition de la
// correction. Lus sur l'horaire enregistré, pas sur la saisie en cours.
export default function FenetreHoraire({
  absencesVisibles, canPointShift, canWrite, confirmerCcnt, controleSaisie, demoData, dureeLisible, editForm,
  editionPrete, employees, etabId, idPl, isMobile, legacySB, modeles, moi, ouvrirCorrection, peutRemplacerShift,
  planningEtab, setEditForm, setPlanning, setRemplacerShiftId, setShowDetailModal, setShowEditModal, surGarde
}) {
  const enregistre = editForm.id ? planningEtab.find(s => s.id === editForm.id) || null : null;
  // L'horaire tel qu'à l'ouverture de la fenêtre : « Enregistrer » n'écrit que
  // ce qui a changé depuis, jamais les heures pointées (saisieHoraire.js).
  const [ouverture] = React.useState(editForm);
  const deleteShift = async (id) => {
    if (!canWrite || !confirmLegacy('Voulez-vous supprimer cet horaire ?')) return;
    if (legacySB) {
      try {
        await legacySB.db.deleteShift(id);
        // Optimistic update local (realtime fera aussi le refresh)
        setPlanning(prev => prev.filter(s => s.id !== id));
      } catch (err) {
        notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'planning')}`, 'error');
        return;
      }
    } else {
      setPlanning(prev => prev.filter(s => s.id !== id));
    }
    setShowDetailModal(false);
  };
  const saveShift = async () => {
    if (!editForm.userId || !editForm.date || !editForm.debut || !editForm.fin) {
      alertLegacy('Choisissez l’employé et la date, puis indiquez les heures de début et de fin.');
      return;
    }
    // Un horaire existant : seuls les champs changés partent. Un pointage fait
    // pendant que la fenêtre est ouverte n'est donc jamais réécrit. Rien de
    // changé : la fenêtre se ferme sans écrire.
    const changes = editForm.id ? champsModifies(ouverture, editForm) : null;
    if (changes && Object.keys(changes).length === 0) {
      setShowEditModal(false);
      setEditForm(null);
      return;
    }
    // Chevauchement : la règle de la saisie groupée (controleHoraire.js). La
    // fenêtre reste ouverte et le dit sous les champs.
    if (controleHoraire({ horaire: editForm, existants: planningEtab, absences: absencesVisibles }).conflit) {
      notifyLegacy('Chevauche un autre horaire de cette personne.', 'warning');
      return;
    }
    // Revenir sans enregistrer : la fenêtre de saisie reste ouverte.
    const conforme = confirmerCcnt({ ajouts: [{ ...editForm, etablissementId: editForm.etablissementId || etabId }] });
    if (conforme !== true && !(await conforme)) return;
    if (legacySB) {
      try {
        if (editForm.id) {
          const updated = await legacySB.db.updateShift(editForm.id, changes);
          const mapped = legacySB.db.mapShiftFromDB(updated);
          setPlanning(prev => prev.map(s => s.id === mapped.id ? mapped : s));
        } else {
          const created = await legacySB.db.createShift({ ...editForm, etablissementId: etabId });
          const mapped = legacySB.db.mapShiftFromDB(created);
          setPlanning(prev => [...prev, mapped]);
        }
      } catch (err) {
        notifyLegacy(`Vos modifications n’ont pas été enregistrées. ${messageErreur(err, 'planning')}`, 'error');
        return;
      }
    } else {
      // fallback local
      if (editForm.id) {
        setPlanning(prev => prev.map(s => s.id === editForm.id ? { ...s, ...changes } : s));
      } else {
        setPlanning(prev => [...prev, { ...editForm, id: 's' + Date.now(), etablissementId: etabId }]);
      }
    }
    setShowEditModal(false);
    setEditForm(null);
  };
  return (
    <Fenetre id="planning-horaire" titre={editForm.id ? 'Modifier l\'horaire' : 'Nouvel horaire'} onClose={() => setShowEditModal(false)} largeur={460}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {enregistre?.pointageDebut && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-horaire-pointe="" data-horaire-a-verifier={aVerifier(enregistre) ? '' : undefined}>
              <DetailAVerifier shift={enregistre} />
              <div style={{ ...pls.pied, marginTop: 0 }}>
                <span style={{ marginRight: 'auto' }}><LignePointe shift={enregistre} dejaDit /></span>
                {canWrite && canPointShift(enregistre) && (
                  <>
                    <GarderPointage shift={enregistre} moi={moi} onGarde={surGarde} />
                    <Btn onClick={() => ouvrirCorrection(enregistre)}>Corriger manuellement</Btn>
                  </>
                )}
              </div>
              <h3 style={{ ...fen.rubrique, margin: '6px 0 0' }}>Prévu</h3>
            </div>
          )}
          {/* Chaque champ est relié à son libellé (lot B de l'audit du planning). */}
          <div>
            <label htmlFor={`${idPl}h-employe`} style={pls.fieldLabel}>Employé</label>
            <select id={`${idPl}h-employe`} style={pls.fieldInput} value={editForm.userId} onChange={e => setEditForm({ ...editForm, userId: e.target.value })}>
              <option value="">Sélectionner…</option>
              {employees.map(e => <option key={e.id} value={e.id} data-no-translate>{e.prenom} {e.nom}{demoData.roles[e.role]?.label ? ` (${demoData.roles[e.role].label})` : ''}</option>)}
            </select>
          </div>
          <div>
            <label id={`${idPl}h-type`} style={pls.fieldLabel}>Type de service</label>
            {/* Le type règle aussi les heures, d'après le premier modèle de ce
                type de l'établissement ; elles restent modifiables dessous. */}
            <div role="group" aria-labelledby={`${idPl}h-type`} className="mots">
              {Object.entries(TYPES_HORAIRE).map(([id, t]) => {
                const actif = (editForm.typeShift || 'simple') === id;
                return (
                  <button key={id} type="button" aria-pressed={actif}
                    onClick={() => {
                      const seg = modeles.flatMap(m => m.segments).find(s => s.typeShift === id);
                      setEditForm({ ...editForm, typeShift: id, ...(seg && !editForm.id ? { debut: seg.debut, fin: seg.fin, pause: seg.pause } : null) });
                    }}>
                    <span className="pg-point" style={{ color: t.teinte }} aria-hidden="true" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr', gap: 10 }}>
            <div><label htmlFor={`${idPl}h-date`} style={pls.fieldLabel}>Date</label><input id={`${idPl}h-date`} type="date" style={pls.fieldInput} value={editForm.date} onChange={e => setEditForm({ ...editForm, date: e.target.value })} /></div>
            <div><label htmlFor={`${idPl}h-debut`} style={pls.fieldLabel}>Début</label><input id={`${idPl}h-debut`} type="time" style={pls.fieldInput} value={editForm.debut} onChange={e => setEditForm({ ...editForm, debut: e.target.value })} /></div>
            <div><label htmlFor={`${idPl}h-fin`} style={pls.fieldLabel}>Fin</label><input id={`${idPl}h-fin`} type="time" style={pls.fieldInput} value={editForm.fin} onChange={e => setEditForm({ ...editForm, fin: e.target.value })} /></div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div><label htmlFor={`${idPl}h-pause`} style={pls.fieldLabel}>Pause (min)</label><input id={`${idPl}h-pause`} type="number" min="0" step="5" style={pls.fieldInput} value={editForm.pause} onChange={e => setEditForm({ ...editForm, pause: Number(e.target.value) })} /></div>
            <div><label htmlFor={`${idPl}h-statut`} style={pls.fieldLabel}>Statut</label><select id={`${idPl}h-statut`} style={pls.fieldInput} value={editForm.statut} onChange={e => setEditForm({ ...editForm, statut: e.target.value })}>
              <option value="confirmé">Confirmé</option><option value="modifié">Modifié</option><option value="en attente">En attente</option>
            </select></div>
          </div>
          <div><label htmlFor={`${idPl}h-poste`} style={pls.fieldLabel}>Poste / Tâche</label><input id={`${idPl}h-poste`} type="text" style={pls.fieldInput} value={editForm.poste} placeholder="Ex : Cuisine, Salle…" onChange={e => setEditForm({ ...editForm, poste: e.target.value })} /></div>
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text)' }}>Durée : <strong>{dureeLisible(calcHeures(editForm.debut, editForm.fin, editForm.pause))}</strong></div>
          {/* Contrôle de la saisie (controleHoraire.js) : un chevauchement est
              refusé à l'enregistrement, une absence est dite avant. */}
          {controleSaisie?.conflit && (
            <div style={pls.saisieConflit} role="status" data-saisie-conflit="">
              <span>Chevauche un autre horaire de cette personne.</span>{' '}
              <span data-no-translate>{controleSaisie.conflit.debut}-{controleSaisie.conflit.fin}</span>
            </div>
          )}
          {controleSaisie?.absence && !controleSaisie.conflit && (
            <div style={pls.saisieAbsence} role="status" data-saisie-absence="">
              <span>{metaMotif(controleSaisie.absence.motif).label}</span>{' '}
              <span>ce jour-là : l’horaire ira dans « À pourvoir ».</span>
            </div>
          )}
          {editForm.id && peutRemplacerShift(editForm) && (
            <BandeauRemplacer onClick={() => { setShowEditModal(false); setRemplacerShiftId(editForm.id); }} />
          )}
          <div style={pls.pied}>
            {/* Suppression contextuelle de l'horaire en cours d'édition (pas un raccourci grille) */}
            {editForm.id && canWrite && (
              <Btn variant="danger" style={{ marginRight: 'auto' }} onClick={() => { setShowEditModal(false); deleteShift(editForm.id); }}>Supprimer</Btn>
            )}
            <Btn onClick={() => setShowEditModal(false)}>Annuler</Btn>
            <Btn variant="primary" onClick={saveShift} disabled={!editionPrete}>{controleSaisie?.absence && !controleSaisie.conflit ? 'Enregistrer quand même' : editForm.id ? 'Enregistrer' : 'Créer'}</Btn>
          </div>
        </div>
    </Fenetre>
  );
}
