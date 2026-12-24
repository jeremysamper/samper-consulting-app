import React from 'react';
import { ServiceAPourvoir, roleFamily } from './planningAides.jsx';
import { BarrePublication, PointChangement } from './PublicationSemaine.jsx';
import PhoneLink from '../../components/PhoneLink.jsx';
import { absencesDuJour, metaMotif, resteAbsence } from '../../utils/absences.js';
import { activable } from './ShiftCell.jsx';
import { aVerifier, closDOffice } from './pointageRegles.js';
import { PointAVerifier } from './PointageAVerifier.jsx';
import { fondMoment, typeHoraire } from './planningModeles.js';
import { pls } from './Planning.styles.js';
import { servicesAPourvoir } from './grillePlanning.js';
import { userDisplay } from '../../utils/userDisplay.js';

// Écran du planning au téléphone (lot E : sorti de Planning.jsx) : agenda par jour.
// Une seule journée à la fois, navigation jour sticky, cartes « heure-héros »,
// bandeau couleur par rôle, résumé de couverture. La grille desktop est inchangée.
export default function PlanningTelephone({ absencesVisibles, barrePub, canWrite, demoData, echanges, enSections, groupesActifs, idPl, jourDemande, libelleFermeture, libelles, marquesPub, mobileDate, openAddPrefill, openEditShift, passeFiltre, phones, planningVisible, prenomDe, publicationsEtab, selectedIds, selectionMode, setMobileDate, todayStr, toggleShiftSelected }) {
  // Navigation d'un jour à l'autre (état du parent : le jour demandé règle
  // la fenêtre de lecture ; mobileDate est le jour montré, jourDemande celui
  // du champ, qui le précède le temps d'une lecture).
  const shiftMobileDay = (delta) => setMobileDate((j) => {
    const d = new Date(j + 'T12:00:00');
    d.setDate(d.getDate() + delta);
    return d.toISOString().slice(0, 10);
  });
  const goToTodayMobile = () => setMobileDate(todayStr);
    const dayShifts = planningVisible
      .filter(s => s.date === mobileDate && passeFiltre(s.userId))
      .sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
    const isToday = mobileDate === todayStr;
    const dayLabel = new Date(mobileDate + 'T12:00:00').toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
    const dayLabelCap = dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1);

    // Résumé de couverture : nb de personnes + répartition par famille de rôle.
    const uniqueEmpIds = [...new Set(dayShifts.map(s => s.userId))];
    const famCount = { cuisine: 0, salle: 0, autre: 0 };
    uniqueEmpIds.forEach(id => {
      const e = demoData.utilisateurs.find(u => u.id === id);
      famCount[roleFamily(e?.role)]++;
    });
    const coverageParts = [];
    if (groupesActifs) {
      // Répartition par groupe (Salle, Cuisine, groupes ajoutés).
      enSections(uniqueEmpIds, id => id).forEach(sec => {
        if (sec.nom) coverageParts.push(`${sec.items.length} ${sec.nom.toLowerCase()}`);
      });
    } else {
      if (famCount.cuisine) coverageParts.push(`${famCount.cuisine} cuisine`);
      if (famCount.salle) coverageParts.push(`${famCount.salle} salle`);
      if (famCount.autre) coverageParts.push(`${famCount.autre} autre${famCount.autre > 1 ? 's' : ''}`);
    }

  return (
    <div style={pls.mobilePlanWrap}>
      {/* En-tête de jour sticky : ‹ jour › + retour à aujourd'hui */}
      <div style={pls.mobileDayNav}>
        <div style={pls.mobileDayNavRow}>
          <button style={pls.mobileNavArrow} onClick={() => shiftMobileDay(-1)} aria-label="Jour précédent">‹</button>
          <div style={pls.mobileDayNavCenter}>
            <span style={{ ...pls.mobileDayName, color: isToday ? 'var(--onglet)' : 'var(--text)' }}>{dayLabelCap}</span>
            {isToday && <span style={pls.mobileTodayChip}>Aujourd'hui</span>}
            {libelleFermeture(mobileDate) && <span style={{ fontSize: 'var(--t1)', color: 'var(--text3)' }}>{libelleFermeture(mobileDate)}</span>}
          </div>
          <button style={pls.mobileNavArrow} onClick={() => shiftMobileDay(1)} aria-label="Jour suivant">›</button>
        </div>
        {/* « Aujourd'hui » et le choix d'un jour, sur une ligne gardée tous
            les jours : la barre collée ne change pas de hauteur. */}
        <div style={pls.mobileJourChoix}>
          <button type="button" style={pls.mobileTodayBtn} onClick={goToTodayMobile} disabled={isToday}>Aujourd'hui</button>
          <input type="date" data-saisie-libre="" aria-label="Choisir un jour" value={jourDemande} onChange={e => { if (e.target.value) setMobileDate(e.target.value); }} style={pls.mobileDateInput} />
        </div>
      </div>

      <div style={pls.mobilePlanList} id="planning-print">
        {/* Publication de la semaine du jour lu (lot C), pour qui gère le
            planning : son état et son bouton, sur une rangée. */}
        <BarrePublication barre={barrePub} onPublier={publicationsEtab.publier} />
        {/* Résumé de couverture du jour : qui / combien / quels postes */}
        {uniqueEmpIds.length > 0 && (
          <div style={pls.mobileCoverage}>
            {`${uniqueEmpIds.length} personne${uniqueEmpIds.length > 1 ? 's' : ''}${coverageParts.length ? ', dont ' + coverageParts.join(', ') : ''}`}
          </div>
        )}

        {/* Absents du jour (congé, formation, absence) */}
        {absencesDuJour(absencesVisibles, mobileDate).map(a => {
          const m = metaMotif(a.motif);
          return (
            <div key={a.id} style={{ ...pls.mobileCoverage, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 12px', borderRadius: 'var(--r)', background: m.fond, color: m.texte }}>
              <strong data-no-translate>{userDisplay(a.userId).name}</strong>
              <span>{m.etat} {resteAbsence(a, mobileDate)}</span>
            </div>
          );
        })}

        {/* À pourvoir du jour (lot L5) : même règle que la ligne de la grille. */}
        {(() => {
          const liste = servicesAPourvoir({
            shifts: planningVisible.filter(s => passeFiltre(s.userId)),
            absences: absencesVisibles,
            echanges: echanges.statut === 'pret' ? echanges.echanges : [],
            dates: [mobileDate],
          })[mobileDate];
          if (!liste.length) return null;
          return (
            <div style={pls.aPourvoirMobile} data-a-pourvoir-mobile="">
              <div style={pls.piedTitre}>À pourvoir</div>
              {liste.map(({ shift, raison }) => (
                <ServiceAPourvoir
                  key={shift.id}
                  shift={shift}
                  raison={raison}
                  qui={prenomDe(shift.userId)}
                  onOuvrir={canWrite && !selectionMode ? openEditShift : null}
                  style={pls.aPourvoirItemMobile}
                />
              ))}
            </div>
          );
        })()}

        {dayShifts.length === 0 ? (
          <div style={pls.mobileEmptyDay}>
            <span style={{ color: 'var(--text2)', fontSize: 'var(--t2)' }}>Repos, aucun horaire planifié.</span>
            {canWrite && <button style={pls.mobileAddRow} onClick={() => openAddPrefill('', mobileDate)}>Ajouter un horaire</button>}
          </div>
        ) : (
          <>
            {enSections(dayShifts, s => s.userId).map(sec => (
              <React.Fragment key={sec.id || 'tous'}>
              {sec.nom && <div style={pls.groupeTitreMobile}>{sec.nom} <span style={pls.groupeCompte}>{new Set(sec.items.map(s => s.userId)).size}</span></div>}
              {sec.items.map(shift => {
              const emp = userDisplay(shift.userId);
              const role = emp.role ? demoData.roles[emp.role] : null;
              const roleColor = role?.couleur || 'var(--text3)';
              const enPoste = shift.pointageDebut && !shift.pointageFin;
              const selected = selectionMode && selectedIds.has(shift.id);
              const onCardClick = selectionMode
                ? () => toggleShiftSelected(shift.id)
                : () => { if (canWrite) openEditShift(shift); };
              const typeLabel = typeHoraire(shift.typeShift).label;
              const clos = closDOffice(shift);
              const statusLabel = enPoste ? 'En poste' : clos ? "Clos d'office" : shift.pointageFin ? 'Terminé' : shift.pointageDebut ? 'Arrivé' : null;
              // Lot B de l'audit du planning : la carte s'ouvre aussi au clavier.
              // Le geste est porté par l'heure et le nom (le lien du téléphone
              // reste à part, hors du bouton) ; nom assemblé par aria-labelledby.
              const ouvrable = !selectionMode && canWrite;
              const idCarte = `${idPl}carte-${shift.id}`;
              // Changé depuis la publication (lot C) : le point, et son
              // libellé ajouté au nom de la carte.
              const marque = marquesPub.get(shift.id) || null;
              const nomMarque = marque ? ` ${libelles[marque]}` : '';
              return (
                <div key={shift.id} style={{ ...pls.mobileCard, ...(fondMoment(shift.debut) ? { background: fondMoment(shift.debut), borderColor: 'transparent' } : null),...(selected ? pls.mobileCardSelected : {}) }} onClick={selectionMode || canWrite ? onCardClick : undefined}>
                  {/* Bandeau de couleur à gauche, codé par rôle → scan des postes d'un coup d'œil */}
                  <div style={{ ...pls.mobileCardBand, background: roleColor }} />
                  <div style={pls.mobileCardBody}>
                    <div style={pls.mobileCardGeste} {...(ouvrable ? { ...activable(onCardClick), 'aria-labelledby': `${libelles.modifier} ${idCarte}-nom ${idCarte}-heure${statusLabel ? ` ${idCarte}-etat` : ''}${nomMarque}` } : null)}>
                    <div style={pls.mobileCardTop}>
                      {/* Heure = élément héros */}
                      <span id={`${idCarte}-heure`} style={pls.mobileHour}>{shift.debut} à {shift.fin}{marque && <PointChangement type={marque} style={{ marginLeft: 8, verticalAlign: 'middle' }} />}{aVerifier(shift) && <PointAVerifier style={{ marginLeft: 8, verticalAlign: 'middle' }} />}</span>
                      {selectionMode
                        ? <input type="checkbox" checked={!!selected} onChange={() => toggleShiftSelected(shift.id)} onClick={(e) => e.stopPropagation()} style={pls.mobileCheckbox} aria-labelledby={`${libelles.selection} ${idCarte}-nom ${idCarte}-heure${nomMarque}`} />
                        : (statusLabel && <span id={`${idCarte}-etat`} style={{ ...pls.mobileStatus, background: enPoste ? 'var(--success-bg)' : shift.pointageFin && !clos ? 'var(--info-bg)' : 'var(--warning-bg)', color: enPoste ? 'var(--success-text)' : shift.pointageFin && !clos ? 'var(--info-text)' : 'var(--warning-text)' }}>{statusLabel}</span>)}
                    </div>
                    <div id={`${idCarte}-nom`} style={pls.mobileName} data-no-translate>{emp.name}</div>
                    </div>
                    <PhoneLink tel={phones[shift.userId]} style={pls.mobilePhone} />
                    <div style={pls.mobileMeta}>
                      <span style={{ ...pls.mobileChip, color: 'var(--text2)', borderColor: roleColor }}>{typeLabel}{shift.poste ? `, ${shift.poste}` : ''}</span>
                      {shift.pause > 0 && <span style={pls.mobilePause}>Pause {shift.pause} min</span>}
                    </div>
                  </div>
                </div>
              );
            })}
              </React.Fragment>
            ))}
            {canWrite && !selectionMode && (
              <button style={pls.mobileAddRow} onClick={() => openAddPrefill('', mobileDate)}>Ajouter un horaire</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
