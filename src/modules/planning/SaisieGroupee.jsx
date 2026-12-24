import React from 'react';
import { accord, casesAbsentes } from './planningDuplication.js';
import { alertLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { cleCase } from './planningGlisser.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { Fenetre } from './planningUi.jsx';
import { pls } from './Planning.styles.js';
import { chevauche, libelleModele, TYPES_HORAIRE } from './planningModeles.js';
import { Btn, Compte, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { fen } from '../../components/ui/fenetreStyles.js';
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
    if (dates.length === 0) { alertLegacy('Aucune date ne correspond à vos critères. Vérifiez la période et les jours choisis.'); return; }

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
        notifyLegacy(skipped > 0 ? `Aucun horaire n’a été créé. Le nombre de conflits ignorés est de ${skipped}.` : 'Vous n’avez aucun horaire à créer.', 'warning');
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

      let msg = `Horaires créés : ${createdShifts.length}.`;
      if (idsToRemove.size > 0) msg += ` Horaires remplacés : ${idsToRemove.size}.`;
      if (skipped > 0) msg += ` Conflits ignorés : ${skipped}.`;
      if (absents.size > 0) msg += ` Jours d’absence sautés : ${absents.size}.`;
      notifyLegacy(msg, 'success');
      if (batchOuvertureRef.current === ouverture) setShowBatchModal(false);
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu enregistrer les données en une fois. ${messageErreur(err, 'planning')}`, 'error');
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
    <Fenetre id="planning-saisie-groupee" titre="Plusieurs horaires" onClose={() => setShowBatchModal(false)} largeur={720}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

          {/* ── Employés ── */}
          <div>
            <div style={pls.tete}>
              <h3 style={{ ...fen.rubrique, margin: 0 }}><Compte titre="Personnes" n={batchUserIds.size} /></h3>
              <Btn onClick={() => setBatchUserIds(allEmpSelected ? new Set() : new Set(employees.map(e => e.id)))}>
                {allEmpSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
              </Btn>
            </div>
            {/* Sélection d'un groupe entier (ajoute ses membres, ou les retire s'ils sont tous cochés) */}
            {groupesActifs && (
              <div className="mots">
                {groupesEtab.groupes.map(g => {
                  const ids = employees.filter(e => groupeDeId(e.id) === g.id).map(e => e.id);
                  if (!ids.length) return null;
                  const tousCoches = ids.every(id => batchUserIds.has(id));
                  return (
                    <button key={g.id} type="button" aria-pressed={tousCoches}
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
            <div className="cases" style={{ maxHeight: 210, overflowY: 'auto' }}>
              {employees.map(emp => (
                <label key={emp.id}>
                  <input type="checkbox" checked={batchUserIds.has(emp.id)} onChange={() => toggleBatchUser(emp.id)} />
                  <span>
                    <span data-no-translate>{emp.prenom} {emp.nom}</span>
                    <span className="cases-aide">{demoData.roles[emp.role]?.label}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* ── Plage de dates ── */}
          <div>
            <h3 style={fen.rubrique}><Compte titre="Jours" n={dates.length} /></h3>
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
              <div className="mots">
                {WEEKDAY_LABELS.map((lbl, idx) => {
                  const checked = batchWeekdays.has(idx);
                  return (
                    <button key={lbl} type="button" aria-pressed={checked} onClick={() => toggleBatchWeekday(idx)}>
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ── Créneau ── */}
          <div>
            <h3 style={fen.rubrique}>Horaire</h3>
            <div className="mots" style={{ marginBottom: 10 }}>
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
                    }}>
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
                <div className="mots" style={{ marginBottom: 8 }}>
                  {Object.entries(TYPES_HORAIRE).map(([id, t]) => (
                    <button key={id} type="button" aria-pressed={batchTypeShift === id} onClick={() => setBatchTypeShift(id)}>
                      <span className="pg-point" style={{ color: t.teinte }} aria-hidden="true" />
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
            <div style={{ fontSize: 'var(--t2)', color: 'var(--text)', marginTop: 10 }}>Durée par horaire : <strong>{heuresCreneau ? dureeLisible(heuresCreneau) : '-'}</strong></div>
          </div>

          {/* ── Gestion des conflits ── */}
          {conflictCount > 0 && (
            <div style={{ ...encadreStyle('alerte') }}>
              <div style={{ fontSize: 'var(--t1)', ...encadreTitreStyle('alerte'), marginBottom: 8 }}>
                {conflictCount > 1 ? `${conflictCount} créneaux en chevauchent un autre` : `${conflictCount} créneau en chevauche un autre`}
              </div>
              <div className="cases cases--une">
                {[
                  { v: 'skip', label: 'Ignorer', desc: 'Les créneaux qui en chevauchent d’autres ne seront pas créés.' },
                  { v: 'replace', label: 'Écraser', desc: 'Seul le créneau qui chevauche le nouveau sera remplacé.' },
                ].map(opt => (
                  <label key={opt.v}>
                    <input type="radio" name="batchConflictMode" value={opt.v} checked={batchConflictMode === opt.v} onChange={() => setBatchConflictMode(opt.v)} />
                    <span>{opt.label}<span className="cases-aide">{opt.desc}</span></span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* ── Footer + aperçu ── */}
          <div style={pls.pied}>
            <span style={pls.apercu}>
              {willCreate > 0
                ? <><span>Aperçu :</span> <strong>{willCreate}</strong> <span>{willCreate > 1 ? 'horaires seront créés' : 'horaire sera créé'}</span>{conflictCount > 0 && batchConflictMode === 'skip' && <>, <span>{conflictCount > 1 ? `${conflictCount} ignorés` : `${conflictCount} ignoré`}</span></>}{sautes && <>, {sautes}</>}</>
                : sautes ? <>Aucun horaire à créer&nbsp;: {sautes}.</> : 'Configuration incomplète'}
            </span>
            <Btn onClick={() => setShowBatchModal(false)}>{batchSaving ? 'Fermer' : 'Annuler'}</Btn>
            <Btn variant="primary" onClick={doBatchCreate} disabled={willCreate === 0 || batchSaving || !groupeePrete}>
              {batchSaving ? 'Création…' : `Créer (${willCreate})`}
            </Btn>
          </div>
        </div>
    </Fenetre>
  );
}
