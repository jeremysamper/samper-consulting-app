import React from 'react';
import { accord, casesAbsentes } from './planningDuplication.js';
import { alertLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { cleCase } from './planningGlisser.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { Fenetre } from './planningUi.jsx';
import { pls } from './Planning.styles.js';
import { chevauche, filetType, libelleModele, TYPES_HORAIRE } from './planningModeles.js';
import { encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { calcHeures } from './soldesHeures.js';

// Saisie groupée (lot E : sortie de Planning.jsx) : plusieurs personnes, une
// plage de dates filtrée par jours de semaine et un créneau commun (ou un
// modèle à plusieurs créneaux), en une seule écriture. Ses choix restent au
// parent, qui ouvre la fenêtre déjà remplie.
export default function SaisieGroupee({
  batchConflictMode, batchDebut, batchEnd, batchFin, batchModele, batchOuvertureRef, batchPause,
  batchPoste, batchSaving, batchStart, batchTypeShift, batchUserIds, batchWeekdays, confirmerCcnt,
  demoData, dureeLisible, employees, estAbsent, etabId, groupeDeId, groupeePrete, groupesActifs,
  groupesEtab, indexEtab, legacySB, modeles, setBatchConflictMode, setBatchDebut, setBatchEnd,
  setBatchFin, setBatchModele, setBatchPause, setBatchPoste, setBatchSaving, setBatchStart,
  setBatchTypeShift, setBatchUserIds, setBatchWeekdays, setPlanning, setShowBatchModal
}) {
  // Créneaux posés par la saisie groupée : ceux du modèle à plusieurs créneaux
  // choisi, sinon le créneau saisi.
  const batchSegments = () => (batchModele
    ? batchModele.segments
    : [{ typeShift: batchTypeShift, debut: batchDebut, fin: batchFin, pause: batchPause }]);

  const toggleBatchUser = (uid) => {
    setBatchUserIds(prev => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid); else next.add(uid);
      return next;
    });
  };

  const toggleBatchWeekday = (idx) => {
    setBatchWeekdays(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  // Construit les dates de la plage [batchStart, batchEnd] filtrées par jours de semaine.
  // Indice ISO : 0=lundi … 6=dimanche. Garde-fou : 366 jours max.
  const buildBatchDates = () => {
    if (!batchStart || !batchEnd) return [];
    const start = new Date(batchStart + 'T12:00:00');
    const end = new Date(batchEnd + 'T12:00:00');
    if (end < start) return [];
    const dates = [];
    const cursor = new Date(start);
    for (let i = 0; i < 366 && cursor <= end; i++) {
      const jsDay = cursor.getDay(); // 0=dim … 6=sam
      const isoDay = jsDay === 0 ? 6 : jsDay - 1; // 0=lun … 6=dim
      if (batchWeekdays.has(isoDay)) dates.push(cursor.toISOString().slice(0, 10));
      cursor.setDate(cursor.getDate() + 1);
    }
    return dates;
  };

  const doBatchCreate = async () => {
    if (batchUserIds.size === 0) { alertLegacy('Sélectionnez au moins une personne.'); return; }
    const segments = batchSegments();
    if (segments.some(s => !s.debut || !s.fin)) { alertLegacy('Renseignez le créneau (début et fin).'); return; }
    const dates = buildBatchDates();
    if (dates.length === 0) { alertLegacy('Aucune date valide (vérifie la plage et les jours sélectionnés).'); return; }

    const ouverture = batchOuvertureRef.current;
    setBatchSaving(true);
    const toCreate = [];
    const idsToRemove = new Set();
    let skipped = 0;
    // Jour d'absence (congé, formation, absence acceptée) : sauté et compté,
    // comme dans la duplication.
    const absents = casesAbsentes(batchUserIds, dates, estAbsent);
    try {
      for (const uid of batchUserIds) {
        for (const date of dates) {
          if (absents.has(cleCase(uid, date))) continue;
          for (const seg of segments) {
            // Conflit = chevauchement horaire uniquement (chevauche, la règle de
            // la pose d'un modèle et du glisser : une fin après minuit compte
            // jusqu'au lendemain). Un horaire existant qui ne chevauche pas le
            // nouveau créneau (ex. midi déjà posé, on ajoute le soir) est
            // conservé : le service coupé reste possible. Un horaire déjà
            // pointé n'est jamais remplacé.
            const overlapping = indexEtab.duJour(uid, date).filter(s => chevauche(s.debut, s.fin, seg.debut, seg.fin));
            if (overlapping.length > 0) {
              if (batchConflictMode === 'skip' || overlapping.some(ex => ex.pointageDebut || ex.pointageFin)) { skipped += 1; continue; }
              // 'replace' : on ne supprime que les horaires qui se chevauchent
              overlapping.forEach(ex => idsToRemove.add(ex.id));
            }
            toCreate.push({
              etablissementId: etabId,
              userId: uid,
              date,
              debut: seg.debut,
              fin: seg.fin,
              pause: seg.pause || 0,
              poste: batchPoste || '',
              typeShift: seg.typeShift || 'simple',
              statut: 'confirmé',
              pointageDebut: null,
              pointageFin: null,
            });
          }
        }
      }

      if (toCreate.length === 0) {
        notifyLegacy(skipped > 0 ? `Aucun horaire créé - ${skipped} conflit(s) ignoré(s).` : 'Aucun horaire à créer.', 'warning');
        setBatchSaving(false);
        return;
      }

      // Revenir sans enregistrer : la fenêtre de saisie groupée reste ouverte.
      const conforme = confirmerCcnt({ ajouts: toCreate, retraits: Array.from(idsToRemove) });
      if (conforme !== true && !(await conforme)) return;

      let createdShifts = [];
      if (legacySB) {
        // 'replace' : suppression en masse des conflits (1 requête) avant l'insert en masse
        if (idsToRemove.size > 0) await legacySB.db.deleteShifts(Array.from(idsToRemove));
        const rows = await legacySB.db.createShifts(toCreate);
        createdShifts = (rows || []).map(r => legacySB.db.mapShiftFromDB(r));
      } else {
        createdShifts = toCreate.map((s, i) => ({ ...s, id: 'sb' + Date.now() + '-' + i }));
      }

      setPlanning(prev => [...prev.filter(s => !idsToRemove.has(s.id)), ...createdShifts]);

      const empCount = batchUserIds.size;
      let msg = `${createdShifts.length} horaire${createdShifts.length > 1 ? 's' : ''} créé${createdShifts.length > 1 ? 's' : ''} pour ${empCount} employé${empCount > 1 ? 's' : ''} sur ${dates.length} jour${dates.length > 1 ? 's' : ''}`;
      if (idsToRemove.size > 0) msg += ` (${idsToRemove.size} remplacé${idsToRemove.size > 1 ? 's' : ''})`;
      if (skipped > 0) msg += ` - ${skipped} conflit${skipped > 1 ? 's' : ''} ignoré${skipped > 1 ? 's' : ''}`;
      if (absents.size > 0) msg += `, ${absents.size} ${accord(absents.size, 'jour d\'absence sauté', 'jours d\'absence sautés')}`;
      notifyLegacy(msg, 'success');
      if (batchOuvertureRef.current === ouverture) setShowBatchModal(false);
    } catch (err) {
      notifyLegacy('Saisie groupée impossible. ' + messageErreur(err, 'planning'), 'error');
    } finally {
      setBatchSaving(false);
    }
  };
  const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  const allEmpSelected = employees.length > 0 && employees.every(e => batchUserIds.has(e.id));
  const dates = buildBatchDates();
  // Conflits = couples (employé, date) dont un horaire existant CHEVAUCHE le créneau
  // (un midi déjà posé n'est pas un conflit quand on ajoute un soir → service coupé).
  const segs = batchSegments();
  // Jours d'absence : sautés et comptés, comme dans la duplication.
  const absents = casesAbsentes(batchUserIds, dates, estAbsent);
  let conflictCount = 0;
  let pointesBloquants = 0;
  batchUserIds.forEach(uid => {
    dates.forEach(date => {
      if (absents.has(cleCase(uid, date))) return;
      segs.forEach(seg => {
        const chev = indexEtab.duJour(uid, date).filter(s => chevauche(s.debut, s.fin, seg.debut, seg.fin));
        if (chev.length) {
          conflictCount++;
          if (chev.some(s => s.pointageDebut || s.pointageFin)) pointesBloquants++;
        }
      });
    });
  });
  const totalPairs = (batchUserIds.size * dates.length - absents.size) * segs.length;
  const sautes = absents.size > 0 && <><span>{absents.size}</span> {accord(absents.size, 'jour d\'absence sauté', 'jours d\'absence sautés')}</>;
  const willCreate = batchConflictMode === 'skip' ? totalPairs - conflictCount : totalPairs - pointesBloquants;
  const heuresCreneau = segs.reduce((t, s) => t + (calcHeures(s.debut, s.fin, s.pause) || 0), 0);
  return (
    <Fenetre id="planning-saisie-groupee" titre="Saisie groupée d'horaires" onClose={() => setShowBatchModal(false)} largeur={720}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

          {/* ── Employés ── */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label style={pls.fieldLabel}>Employés ({batchUserIds.size} sélectionné{batchUserIds.size > 1 ? 's' : ''})</label>
              <button type="button" style={{ ...pls.exportBtn, fontSize: 'var(--t1)', padding: '4px 8px' }}
                onClick={() => setBatchUserIds(allEmpSelected ? new Set() : new Set(employees.map(e => e.id)))}>
                {allEmpSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
              </button>
            </div>
            {/* Sélection d'un groupe entier (ajoute ses membres, ou les retire s'ils sont tous cochés) */}
            {groupesActifs && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {groupesEtab.groupes.map(g => {
                  const ids = employees.filter(e => groupeDeId(e.id) === g.id).map(e => e.id);
                  if (!ids.length) return null;
                  const tousCoches = ids.every(id => batchUserIds.has(id));
                  return (
                    <button key={g.id} type="button"
                      style={{ ...pls.exportBtn, fontSize: 'var(--t1)', padding: '4px 10px', ...(tousCoches ? { background: 'var(--selection)', borderColor: 'var(--onglet)', color: 'var(--lien)' } : {}) }}
                      onClick={() => setBatchUserIds(prev => {
                        const next = new Set(prev);
                        ids.forEach(id => (tousCoches ? next.delete(id) : next.add(id)));
                        return next;
                      })}>
                      {g.nom} ({ids.length})
                    </button>
                  );
                })}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
              {employees.map(emp => {
                const role = demoData.roles[emp.role];
                const checked = batchUserIds.has(emp.id);
                return (
                  <label key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', border: '1px solid transparent', borderRadius: 'var(--r)', fontSize: 'var(--t1)', cursor: 'pointer', background: checked ? 'var(--selection)' : 'var(--surface)' }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleBatchUser(emp.id)} />
                    <div style={{ ...pls.empAvatar, background: 'var(--surface2)', color: 'var(--text2)', width: 22, height: 22, fontSize: 'var(--t1)' }}>{emp.avatar}</div>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span data-no-translate>{emp.prenom} {emp.nom}</span>
                      <span style={{ fontSize: 'var(--t1)', color: 'var(--text3)', marginLeft: 4 }}>{role?.label}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* ── Plage de dates ── */}
          <div>
            <label style={pls.fieldLabel}>Plage de dates ({dates.length} jour{dates.length > 1 ? 's' : ''})</label>
            {/* base a 200px : le champ date iOS occupe ~192px, il faut
                qu'une colonne trop etroite provoque le passage a la ligne */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                <label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Du</label>
                <input type="date" style={pls.fieldInput} value={batchStart} onChange={e => setBatchStart(e.target.value)} />
              </div>
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                <label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Au</label>
                <input type="date" style={pls.fieldInput} value={batchEnd} onChange={e => setBatchEnd(e.target.value)} />
              </div>
            </div>
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginBottom: 4 }}>Jours concernés :</div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {WEEKDAY_LABELS.map((lbl, idx) => {
                  const checked = batchWeekdays.has(idx);
                  return (
                    <button key={lbl} type="button" onClick={() => toggleBatchWeekday(idx)}
                      style={{ padding: '5px 10px', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', border: '1px solid transparent', background: checked ? 'var(--selection)' : 'var(--surface)', color: checked ? 'var(--text)' : 'var(--text2)', borderRadius: 'var(--r)', cursor: 'pointer', fontFamily: 'var(--font)' }}>
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ── Créneau ── */}
          <div>
            <label style={pls.fieldLabel}>Créneau</label>
            <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
              {modeles.map(m => {
                const seg = m.segments[0];
                const active = m.segments.length > 1
                  ? batchModele === m
                  : !batchModele && batchTypeShift === seg.typeShift && batchDebut === seg.debut && batchFin === seg.fin;
                return (
                  <button key={m.id || m.nom} type="button" aria-pressed={active}
                    onClick={() => {
                      if (m.segments.length > 1) { setBatchModele(m); return; }
                      setBatchModele(null); setBatchTypeShift(seg.typeShift); setBatchDebut(seg.debut); setBatchFin(seg.fin); setBatchPause(seg.pause || 0);
                    }}
                    style={{ flex: '1 1 110px', padding: '10px 8px', minHeight: 44, borderRadius: 'var(--r)', fontSize: 'var(--t2)', background: active ? 'var(--selection)' : 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: active ? 'var(--onglet)' : 'var(--border)', color: active ? 'var(--text)' : 'var(--text2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)' }}>
                    {m.nom}
                  </button>
                );
              })}
            </div>
            {batchModele ? (
              <div style={{ fontSize: 'var(--t2)', color: 'var(--text)' }}>
                {libelleModele(batchModele)} : deux horaires par jour.{' '}
                <button type="button" style={{ background: 'none', border: 'none', color: 'var(--lien)', cursor: 'pointer', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', padding: 0, fontFamily: 'var(--font)' }} onClick={() => setBatchModele(null)}>Saisir d'autres heures</button>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                  {Object.entries(TYPES_HORAIRE).map(([id, t]) => (
                    <button key={id} type="button" aria-pressed={batchTypeShift === id} onClick={() => setBatchTypeShift(id)}
                      style={{ padding: '6px 10px', minHeight: 36, borderRadius: 'var(--r)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)', borderWidth: 1, borderStyle: 'solid', borderColor: batchTypeShift === id ? 'var(--onglet)' : 'transparent', background: batchTypeShift === id ? 'var(--selection)' : 'transparent', boxShadow: filetType(t), color: batchTypeShift === id ? 'var(--text)' : 'var(--text2)' }}>
                      {t.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
                  <div><label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Début</label><input type="time" style={pls.fieldInput} value={batchDebut} onChange={e => setBatchDebut(e.target.value)} /></div>
                  <div><label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Fin</label><input type="time" style={pls.fieldInput} value={batchFin} onChange={e => setBatchFin(e.target.value)} /></div>
                  <div><label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Pause (min)</label><input type="number" min="0" step="5" style={pls.fieldInput} value={batchPause} onChange={e => setBatchPause(Number(e.target.value))} /></div>
                </div>
              </>
            )}
            <div style={{ marginTop: 10 }}>
              <label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Poste / Tâche (optionnel)</label>
              <input type="text" style={pls.fieldInput} value={batchPoste} placeholder="Ex : Cuisine, Salle…" onChange={e => setBatchPoste(e.target.value)} />
            </div>
            <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 8 }}>Durée par horaire : <strong>{heuresCreneau ? dureeLisible(heuresCreneau) : '-'}</strong></div>
          </div>

          {/* ── Gestion des conflits ── */}
          {conflictCount > 0 && (
            <div style={{ ...encadreStyle('alerte') }}>
              <div style={{ fontSize: 'var(--t1)', ...encadreTitreStyle('alerte'), marginBottom: 8 }}>
                {conflictCount} conflit{conflictCount > 1 ? 's' : ''} détecté{conflictCount > 1 ? 's' : ''} (créneau qui en chevauche un autre)
              </div>
              <div style={{ display: 'flex', gap: 14, fontSize: 'var(--t1)', color: 'var(--text)', flexWrap: 'wrap' }}>
                {[
                  { v: 'skip', label: 'Ignorer', desc: 'Ne crée pas les créneaux qui se chevauchent' },
                  { v: 'replace', label: 'Écraser', desc: 'Remplace seulement le créneau chevauché' },
                ].map(opt => (
                  <label key={opt.v} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input type="radio" name="batchConflictMode" value={opt.v} checked={batchConflictMode === opt.v} onChange={() => setBatchConflictMode(opt.v)} />
                    <span><strong>{opt.label}</strong> <span style={{ color: 'var(--text2)', fontSize: 'var(--t1)' }}>- {opt.desc}</span></span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* ── Footer + aperçu ── */}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <span style={{ flex: 1, fontSize: 'var(--t1)', color: willCreate > 0 ? 'var(--text)' : 'var(--text2)' }}>
              {willCreate > 0
                ? <>Aperçu : <strong>{willCreate}</strong> horaire{willCreate > 1 ? 's' : ''} {willCreate > 1 ? 'seront créés' : 'sera créé'}{conflictCount > 0 && batchConflictMode === 'skip' ? ` (${conflictCount} ignoré${conflictCount > 1 ? 's' : ''})` : ''}{sautes && <>, {sautes}</>}</>
                : sautes ? <>Aucun horaire à créer : {sautes}.</> : 'Configuration incomplète'}
            </span>
            <button style={pls.exportBtn} onClick={() => setShowBatchModal(false)}>{batchSaving ? 'Fermer' : 'Annuler'}</button>
            <button style={{ ...pls.addBtn, opacity: willCreate === 0 || batchSaving || !groupeePrete ? 0.5 : 1 }} onClick={doBatchCreate} disabled={willCreate === 0 || batchSaving || !groupeePrete}>
              {batchSaving ? 'Création…' : `Créer (${willCreate})`}
            </button>
          </div>
        </div>
    </Fenetre>
  );
}
