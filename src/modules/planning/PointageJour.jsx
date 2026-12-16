import React from 'react';
import { LIBELLE_CLOS_D_OFFICE, aVerifier, closDOffice, heuresPointees } from './pointageRegles.js';
import { MarqueAVerifier } from './PointageAVerifier.jsx';
import { Panneau } from '../../components/ui/index.jsx';
import { calcHeures } from './soldesHeures.js';
import { pls } from './Planning.styles.js';
import { userDisplay } from '../../utils/userDisplay.js';

// Écran « L'équipe aujourd'hui » (lot E : sorti de Planning.jsx) : les
// pointages du jour choisi, en tableau à l'ordinateur, en liste au téléphone.
export default function PointageJour({ canPointShift, canWrite, demoData, dureeLisible, enSections, isMobile, passeFiltre, planningVisible, pointageDate, pointerArrivee, pointerDepart, resetPointage, setSelectedShift, setShowDetailModal }) {
  const allShifts = planningVisible
    .filter(s => s.date === pointageDate && passeFiltre(s.userId))
    .sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
  const sectionsPointage = enSections(allShifts, s => s.userId);

  // ── VUE MOBILE POINTAGE
  const renderMobilePointage = () => {
    return (
      <div style={pls.mobilePlanList} id="pointage-print">
        <div style={pls.mobileTitle}>Pointages du {new Date(pointageDate + 'T12:00:00').toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        {allShifts.length === 0 && <div style={{ padding: 20, fontSize: 'var(--t2)', color: 'var(--text2)', textAlign: 'center' }}>Aucun horaire ce jour.</div>}
        {sectionsPointage.map(sec => (
          <React.Fragment key={sec.id || 'tous'}>
          {sec.nom && <div style={pls.groupeTitreMobile}>{sec.nom} <span style={pls.groupeCompte}>{new Set(sec.items.map(s => s.userId)).size}</span></div>}
          {sec.items.map(shift => {
          const emp = userDisplay(shift.userId);
          const role = emp.role ? demoData.roles[emp.role] : null;
          const heuresReel = heuresPointees(shift);
          const enPoste = shift.pointageDebut && !shift.pointageFin;
          const clos = closDOffice(shift);
          return (
            <div key={shift.id} style={{ ...pls.mobileShiftCard, flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ ...pls.empAvatar, background: 'var(--surface2)', color: 'var(--text2)' }}>{emp.avatar}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g2)' }} data-no-translate>{emp.name}</div>
                  <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>Prévu de {shift.debut} à {shift.fin}{shift.poste ? `, ${shift.poste}` : ''}</div>
                </div>
                <div style={{ ...pls.mobileBadge, background: 'transparent', paddingLeft: 0, paddingRight: 0, fontSize: 'var(--t1)', color: enPoste ? 'var(--success-text)' : shift.pointageFin && !clos ? 'var(--info-text)' : 'var(--warning-text)' }}>
                  {enPoste ? 'En poste' : clos ? "Clos d'office" : shift.pointageFin ? 'Terminé' : 'Non pointé'}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 10, fontSize: 'var(--t1)' }}>
                <div><div style={{ color: 'var(--text2)' }}>Arrivée</div><div style={{ fontWeight: 'var(--g2)' }}>{shift.pointageDebut || '-'}</div></div>
                <div><div style={{ color: 'var(--text2)' }}>Départ</div><div style={{ fontWeight: 'var(--g2)' }}>{shift.pointageFin || '-'}</div>{clos && <div style={{ color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}</div>}</div>
                <div><div style={{ color: 'var(--text2)' }}>Réel</div><div style={{ fontWeight: 'var(--g2)' }}>{heuresReel ? dureeLisible(heuresReel) : '-'}</div></div>
              </div>
              {aVerifier(shift) && <MarqueAVerifier style={{ marginTop: 8 }} />}
              {canPointShift(shift) && (
                <div style={{ display: 'flex', gap: 6, marginTop: 10 }} className="no-print">
                  {!shift.pointageDebut && <button style={{ ...pls.pointBtn, fontSize: 'var(--t1)', padding: '8px 10px' }} onClick={() => pointerArrivee(shift)}>Arrivée</button>}
                  {shift.pointageDebut && !shift.pointageFin && <button style={{ ...pls.pointBtn, fontSize: 'var(--t1)', padding: '8px 10px' }} onClick={() => pointerDepart(shift)}>Départ</button>}
                  {shift.pointageDebut && shift.pointageFin && canWrite && <button style={{ ...pls.ghostBtn, fontSize: 'var(--t1)', padding: '8px 10px' }} onClick={() => resetPointage(shift)}>Réinit.</button>}
                </div>
              )}
            </div>
          );
        })}
          </React.Fragment>
        ))}
      </div>
    );
  };
  return (
    isMobile ? renderMobilePointage() : (
      <Panneau style={pls.panneau}>
        <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', fontFamily: 'var(--font)', marginBottom: 10 }}>Pointages du {new Date(pointageDate + 'T12:00:00').toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        <div style={pls.ptTable}>
          <div style={pls.ptHead}><span>Employé</span><span>Prévu</span><span>Arrivée</span><span>Départ</span><span>Durée</span><span>Statut</span><span /></div>
          {allShifts.length === 0 && <div style={{ padding: 20, color: 'var(--text2)', fontSize: 'var(--t2)' }}>Aucun horaire pour cette date.</div>}
          {sectionsPointage.map(sec => (
            <React.Fragment key={sec.id || 'tous'}>
            {sec.nom && <div style={pls.groupeTitrePointage}>{sec.nom} <span style={pls.groupeCompte}>{new Set(sec.items.map(s => s.userId)).size}</span></div>}
            {sec.items.map(shift => {
            const emp = userDisplay(shift.userId);
            const role = emp.role ? demoData.roles[emp.role] : null;
            const heuresPrev = calcHeures(shift.debut, shift.fin, shift.pause);
            const heuresReel = heuresPointees(shift);
            // Écart à la minute près ; rien d'affiché sous la minute.
            const ecartMin = heuresPrev && heuresReel ? Math.round((heuresReel - heuresPrev) * 60) : 0;
            const enPoste = shift.pointageDebut && !shift.pointageFin;
            const clos = closDOffice(shift);
            return (
              <div key={shift.id} style={pls.ptRow} onClick={() => { setSelectedShift(shift); setShowDetailModal(true); }}>
                <div style={pls.ptEmp}><div style={{ ...pls.ptAvatar, background: 'var(--surface2)', color: 'var(--text2)' }} data-no-translate>{emp.avatar}</div><div><div style={pls.ptName} data-no-translate>{emp.name}</div><div style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>{shift.poste}</div></div></div>
                <span style={pls.ptCell}>{shift.debut} à {shift.fin}<br /><span style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>{heuresPrev != null && <>{dureeLisible(heuresPrev)} prévues</>}</span></span>
                <span style={pls.ptCell}>{shift.pointageDebut || '-'}</span>
                <span style={pls.ptCell}>{shift.pointageFin || (enPoste ? 'En cours' : '-')}{clos && <><br /><span style={{ fontSize: 'var(--t1)', color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}</span></>}</span>
                <span style={pls.ptCell}>{heuresReel ? <>{dureeLisible(heuresReel)} {ecartMin !== 0 && <span style={{ color: ecartMin > 0 ? 'var(--success-strong)' : 'var(--danger-strong)', fontSize: 'var(--t1)' }}>({ecartMin > 0 ? '+' : '-'}{dureeLisible(Math.abs(ecartMin) / 60)})</span>}</> : '-'}</span>
                <span style={pls.ptCell}><span style={{ ...pls.statusBadge, background: enPoste ? 'var(--success-bg)' : shift.pointageFin && !clos ? 'var(--info-bg)' : 'var(--warning-bg)', color: enPoste ? 'var(--success-text)' : shift.pointageFin && !clos ? 'var(--info-text)' : 'var(--warning-text)' }}>{enPoste ? 'En poste' : clos ? "Clos d'office" : shift.pointageFin ? 'Terminé' : 'Non pointé'}</span>{aVerifier(shift) && <><br /><MarqueAVerifier style={{ marginTop: 4 }} /></>}</span>
                {/* Pointage en un geste depuis la liste (iPad du restaurant, compte partagé) */}
                <span style={pls.ptAction} className="no-print" onClick={e => e.stopPropagation()}>
                  {canPointShift(shift) && !shift.pointageDebut && <button style={pls.ptPointBtn} onClick={() => pointerArrivee(shift)}>Arrivée</button>}
                  {canPointShift(shift) && enPoste && <button style={pls.ptPointBtn} onClick={() => pointerDepart(shift)}>Départ</button>}
                </span>
              </div>
            );
          })}
            </React.Fragment>
          ))}
        </div>
      </Panneau>
    )
  );
}
