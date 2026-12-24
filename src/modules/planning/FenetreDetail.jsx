import React from 'react';
import { Fenetre } from './planningUi.jsx';
import { fen } from '../../components/ui/Fenetres.jsx';
import { closDOffice, LIBELLE_CLOS_D_OFFICE } from './pointageRegles.js';
import { departLendemain, refusCorrection } from './saisieHoraire.js';
import { DetailAVerifier, GarderPointage } from './PointageAVerifier.jsx';
import { pls } from './Planning.styles.js';
import { BandeauRemplacer } from '../remplacements/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { alertLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { userDisplay } from '../../utils/userDisplay.js';
import PhoneLink from '../../components/PhoneLink.jsx';

// Fiche d'un horaire (lot E : sortie de Planning.jsx) : la personne et son jour
// en titre, l'horaire, le pointage et sa correction à la main par qui gère le
// planning, le remplacement d'un absent. Son état reste au parent, qui la ferme.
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

  const { debut, fin, poste, pause, pointageDebut: arrivee, pointageFin: depart } = selectedShift;
  const tel = phones[selectedShift.userId];
  const pied = pointageEditMode ? (
    <>
      <Btn onClick={cancelPointageEdit} disabled={pointageEditSaving}>Annuler</Btn>
      <Btn variant="primary" onClick={savePointageEdit} disabled={pointageEditSaving}>
        {pointageEditSaving ? 'Enregistrement…' : 'Enregistrer la correction'}
      </Btn>
    </>
  ) : canPointShift(selectedShift) && (canWrite || !depart) && (
    <>
      {canWrite && <Btn onClick={() => openPointageEdit(selectedShift)} title="Modifier manuellement les heures (oubli de pointage)">Corriger manuellement</Btn>}
      {canWrite && (arrivee || depart) && <Btn onClick={() => resetPointage(selectedShift)}>Effacer le pointage</Btn>}
      {canWrite && <GarderPointage shift={selectedShift} moi={moi} onGarde={surGarde} />}
      {!arrivee && <Btn variant="primary" style={{ marginLeft: 'auto' }} onClick={() => pointerArrivee(selectedShift)}>Pointer l'arrivée</Btn>}
      {arrivee && !depart && <Btn variant="primary" style={{ marginLeft: 'auto' }} onClick={() => pointerDepart(selectedShift)}>Pointer le départ</Btn>}
    </>
  );

  return (
    <Fenetre
      id="planning-detail" brut titre={userDisplay(selectedShift.userId).name} sousTitre={formatDateLongue(selectedShift.date)} largeur={460}
      onClose={() => { setShowDetailModal(false); setPointageEditMode(false); }} pied={pied || null}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <dl className="donnees">
          <dt>Horaire</dt><dd>{debut} à {fin}</dd>
          {poste && <><dt>Poste</dt><dd>{poste}</dd></>}
          <dt>Pauses</dt><dd>{pause || 0} min</dd>
          {!pointageEditMode && (
            <>
              <dt>Arrivée</dt><dd>{arrivee || 'Non pointée'}</dd>
              <dt>Départ</dt><dd>{depart || (arrivee ? 'En cours' : 'Non pointé')}</dd>
            </>
          )}
          {tel && <><dt>Téléphone</dt><dd><PhoneLink tel={tel} /></dd></>}
        </dl>
        {!pointageEditMode ? (
          <>
            {closDOffice(selectedShift) && (
              <div style={{ color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}. Corrigez ou confirmez l&apos;heure avec « Corriger manuellement ».</div>
            )}
            <DetailAVerifier shift={selectedShift} />
            {peutRemplacerShift(selectedShift) && (
              <BandeauRemplacer onClick={() => { setShowDetailModal(false); setRemplacerShiftId(selectedShift.id); }} />
            )}
          </>
        ) : (
          <section aria-labelledby="planning-correction" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h3 id="planning-correction" style={fen.rubrique}>Correction manuelle du pointage</h3>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              {[['debut', 'Arrivée'], ['fin', 'Départ']].map(([cle, mot]) => (
                <label key={cle} style={{ flex: '1 1 120px' }}>
                  <span style={pls.fieldLabel}>{mot}</span>
                  <input
                    type="time" style={pls.fieldInput} value={pointageEditForm[cle]}
                    onChange={(e) => setPointageEditForm((avant) => ({ ...avant, [cle]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            {departLendemain(pointageEditForm.debut, pointageEditForm.fin) && (
              <div style={{ fontSize: 'var(--t2)', color: 'var(--text)' }} role="status" data-depart-lendemain="">
                Le départ est compté le lendemain, après minuit.
              </div>
            )}
            <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 }}>
              En cas d&apos;oubli de pointage. Laissez vide pour effacer une heure.
            </div>
          </section>
        )}
      </div>
    </Fenetre>
  );
}
