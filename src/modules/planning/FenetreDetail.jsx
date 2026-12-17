import React from 'react';
import { Fenetre } from './planningUi.jsx';
import { closDOffice, LIBELLE_CLOS_D_OFFICE } from './pointageRegles.js';
import { departLendemain, refusCorrection } from './saisieHoraire.js';
import { DetailAVerifier, GarderPointage } from './PointageAVerifier.jsx';
import { pls } from './Planning.styles.js';
import { BandeauRemplacer } from '../remplacements/index.js';
import { encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { alertLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { userDisplay } from '../../utils/userDisplay.js';
import PhoneLink from '../../components/PhoneLink.jsx';

// Fenêtre « Détail de l'horaire » (lot E : sortie de Planning.jsx) : l'horaire,
// le pointage et sa correction à la main par qui gère le planning, le
// remplacement d'un absent. Son état reste au parent, qui la ferme.
// Pointage à vérifier (lot D) : la raison sous les heures pointées, et
// « Garder le pointage » à côté de la correction, sous la même condition.
export default function FenetreDetail({
  canPointShift, canWrite, legacySB, moi, peutRemplacerShift, phones, pointageEditForm, pointageEditMode,
  pointageEditSaving, pointerArrivee, pointerDepart, resetPointage, selectedShift, setPlanning,
  setPointageEditForm, setPointageEditMode, setPointageEditSaving, setRemplacerShiftId,
  setSelectedShift, setShowDetailModal, surGarde
}) {
  // ─── Correction manuelle du pointage (manager seulement) ───
  // Permet de saisir les heures à la main quand un employé a oublié de pointer.
  // Contrairement au pointage RPC (heure générée côté serveur), c'est ici une action
  // de manager qui écrit directement les champs pointage_debut / pointage_fin.
  const openPointageEdit = (shift) => {
    setPointageEditForm({
      debut: shift.pointageDebut || '',
      fin: shift.pointageFin || '',
    });
    setPointageEditMode(true);
  };

  const cancelPointageEdit = () => {
    setPointageEditMode(false);
    setPointageEditForm({ debut: '', fin: '' });
  };

  const savePointageEdit = async () => {
    if (!selectedShift) return;
    const newDebut = pointageEditForm.debut?.trim() || null;
    const newFin = pointageEditForm.fin?.trim() || null;
    // Un départ avant l'arrivée tombe le lendemain (service fini après
    // minuit) ; seul un départ sans arrivée est refusé (saisieHoraire.js).
    const refus = refusCorrection(newDebut, newFin);
    if (refus) {
      alertLegacy(refus);
      return;
    }
    setPointageEditSaving(true);
    try {
      if (legacySB) {
        const row = await legacySB.db.updateShift(selectedShift.id, {
          pointageDebut: newDebut,
          pointageFin: newFin,
          // Une correction confirme ou remplace un départ clos d'office.
          ...(selectedShift.pointageFinAuto ? { pointageFinAuto: false } : {}),
        });
        const mapped = legacySB.db.mapShiftFromDB(row);
        setPlanning(prev => prev.map(s => s.id === selectedShift.id ? mapped : s));
        setSelectedShift(mapped);
      } else {
        setPlanning(prev => prev.map(s => s.id === selectedShift.id ? { ...s, pointageDebut: newDebut, pointageFin: newFin, pointageFinAuto: false } : s));
        setSelectedShift(prev => prev ? { ...prev, pointageDebut: newDebut, pointageFin: newFin, pointageFinAuto: false } : prev);
      }
      setPointageEditMode(false);
      notifyLegacy('Pointage corrigé manuellement', 'success');
    } catch (err) {
      notifyLegacy(messageErreur(err, 'planning'), 'error');
    } finally {
      setPointageEditSaving(false);
    }
  };
  return (
    <Fenetre id="planning-detail" titre="Détail de l'horaire" onClose={() => { setShowDetailModal(false); setPointageEditMode(false); }} largeur={460}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(() => {
            const emp = userDisplay(selectedShift.userId);
            return (
              <>
                <div><strong>Employé :</strong> <span data-no-translate>{emp.name}</span></div>
                {phones[selectedShift.userId] && (
                  <div><strong>Téléphone :</strong> <PhoneLink tel={phones[selectedShift.userId]} /></div>
                )}
              </>
            );
          })()}
          <div><strong>Date :</strong> {selectedShift.date}</div>
          <div><strong>Horaire :</strong> {selectedShift.debut} à {selectedShift.fin}</div>
          <div><strong>Poste :</strong> {selectedShift.poste || '-'}</div>
          <div><strong>Pause :</strong> {selectedShift.pause} min</div>
          {!pointageEditMode ? (
            <>
              <div><strong>Arrivée :</strong> {selectedShift.pointageDebut || '-'}</div>
              <div><strong>Départ :</strong> {selectedShift.pointageFin || '-'}</div>
              {closDOffice(selectedShift) && (
                <div style={{ color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}. Corrigez l'heure si besoin, ou confirmez-la par « Corriger manuellement ».</div>
              )}
              <DetailAVerifier shift={selectedShift} />

              {canPointShift(selectedShift) && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
                  {!selectedShift.pointageDebut && <button style={pls.pointBtn} onClick={() => pointerArrivee(selectedShift)}>Pointer arrivée</button>}
                  {selectedShift.pointageDebut && !selectedShift.pointageFin && <button style={pls.pointBtn} onClick={() => pointerDepart(selectedShift)}>Pointer départ</button>}
                  {(selectedShift.pointageDebut || selectedShift.pointageFin) && canWrite && <button style={pls.ghostBtn} onClick={() => resetPointage(selectedShift)}>Réinit.</button>}
                  {canWrite && <GarderPointage shift={selectedShift} moi={moi} onGarde={surGarde} boutonStyle={pls.ghostBtn} />}
                  {canWrite && <button style={pls.ghostBtn} onClick={() => openPointageEdit(selectedShift)} title="Modifier manuellement les heures (oubli de pointage)">Corriger manuellement</button>}
                </div>
              )}
              {peutRemplacerShift(selectedShift) && (
                <BandeauRemplacer onClick={() => { setShowDetailModal(false); setRemplacerShiftId(selectedShift.id); }} />
              )}
            </>
          ) : (
            <div style={{ ...encadreStyle('alerte'), marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 'var(--t1)', ...encadreTitreStyle('alerte') }}>
                Correction manuelle du pointage
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 120px' }}>
                  <label style={pls.fieldLabel}>Arrivée (HH:MM)</label>
                  <input type="time" style={pls.fieldInput} value={pointageEditForm.debut}
                    onChange={e => setPointageEditForm(prev => ({ ...prev, debut: e.target.value }))} />
                </div>
                <div style={{ flex: '1 1 120px' }}>
                  <label style={pls.fieldLabel}>Départ (HH:MM)</label>
                  <input type="time" style={pls.fieldInput} value={pointageEditForm.fin}
                    onChange={e => setPointageEditForm(prev => ({ ...prev, fin: e.target.value }))} />
                </div>
              </div>
              {departLendemain(pointageEditForm.debut, pointageEditForm.fin) && (
                <div style={{ fontSize: 'var(--t1)', color: 'var(--text)' }} role="status" data-depart-lendemain="">
                  Le départ est compté le lendemain, après minuit.
                </div>
              )}
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', fontStyle: 'italic', lineHeight: 1.4 }}>
                Pour la direction : utilisez ce mode quand un équipier a oublié de pointer. Laissez vide pour effacer une heure. Le pointage normal reste prioritaire.
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button style={pls.exportBtn} onClick={cancelPointageEdit} disabled={pointageEditSaving}>Annuler</button>
                <button style={{ ...pls.addBtn, opacity: pointageEditSaving ? 0.5 : 1 }} onClick={savePointageEdit} disabled={pointageEditSaving}>
                  {pointageEditSaving ? 'Enregistrement…' : 'Enregistrer la correction'}
                </button>
              </div>
            </div>
          )}
        </div>
    </Fenetre>
  );
}
