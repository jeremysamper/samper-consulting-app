import React from 'react';
import { Plus } from 'lucide-react';
import { ServiceAPourvoir, roleFamily } from './planningAides.jsx';
import { BarrePublication, PointChangement } from './PublicationSemaine.jsx';
import PhoneLink from '../../components/PhoneLink.jsx';
import { absencesDuJour, metaMotif, resteAbsence } from '../../utils/absences.js';
import { activable } from './ShiftCell.jsx';
import { aVerifier, closDOffice } from './pointageRegles.js';
import { PointAVerifier } from './PointageAVerifier.jsx';
import { typeHoraire } from './planningModeles.js';
import { Btn, NavPeriode } from '../../components/ui/index.jsx';
import { pls } from './Planning.styles.js';
import { servicesAPourvoir } from './grillePlanning.js';
import { userDisplay } from '../../utils/userDisplay.js';

// Écran du planning au téléphone (lot E : sorti de Planning.jsx) : agenda par jour.
// Une seule journée à la fois : la barre du jour reste en haut, puis une fiche
// par horaire, l'heure d'abord (planning.css, .pt-*).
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
    const sections = enSections(dayShifts, s => s.userId);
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
    // Par équipe nommée, chaque titre porte déjà son nombre : rien à répartir ici.
    const repartition = groupesActifs ? [] : [['cuisine', 'en cuisine'], ['salle', 'en salle'], ['autre', famCount.autre > 1 ? 'autres' : 'autre']].filter(([cle]) => famCount[cle]);

  return (
    <div>
      <NavPeriode
        className="pt-jour"
        titre={<>{dayLabelCap}{libelleFermeture(mobileDate) && <><br /><small>{libelleFermeture(mobileDate)}</small></>}</>}
        precedent="Jour précédent"
        suivant="Jour suivant"
        onPrecedent={() => shiftMobileDay(-1)}
        onSuivant={() => shiftMobileDay(1)}
        date={jourDemande}
        onDate={setMobileDate}
        onAujourdhui={isToday ? null : goToTodayMobile}
      />

      <div id="planning-print">
        {/* Publication de la semaine du jour lu (lot C), pour qui gère le
            planning : son état et son bouton, sur une rangée. */}
        <BarrePublication barre={barrePub} onPublier={publicationsEtab.publier} courte />
        {/* Combien de personnes ce jour-là. Quand la liste est rangée par
            équipe, le titre de chaque équipe porte déjà son nombre. */}
        {uniqueEmpIds.length > 0 && !sections.some((sec) => sec.nom) && (
          <div className="pt-dit">
            <span data-no-translate="">{uniqueEmpIds.length}</span> <span>{uniqueEmpIds.length > 1 ? 'personnes' : 'personne'}</span>
            {repartition.length > 1
              ? repartition.map(([cle, mot], i) => <React.Fragment key={cle}>{i ? ', ' : ' : '}<span data-no-translate="">{famCount[cle]}</span> <span>{mot}</span></React.Fragment>)
              : repartition.map(([cle, mot]) => (cle === 'autre' ? null : <React.Fragment key={cle}> <span>{mot}</span></React.Fragment>))}
          </div>
        )}

        {/* Absents du jour (congé, formation, absence) */}
        {absencesDuJour(absencesVisibles, mobileDate).map(a => {
          const m = metaMotif(a.motif);
          return (
            <div key={a.id} className="pt-dit">
              <strong data-no-translate>{userDisplay(a.userId).name}</strong>{' '}
              <span style={{ color: m.texte }}>{m.etat} {resteAbsence(a, mobileDate)}</span>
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
            <div data-a-pourvoir-mobile="">
              <h3 className="pt-groupe">À pourvoir</h3>
              <div className="grille">
              {liste.map(({ shift, raison }) => (
                <ServiceAPourvoir
                  key={shift.id}
                  shift={shift}
                  raison={raison}
                  qui={prenomDe(shift.userId)}
                  onOuvrir={canWrite && !selectionMode ? openEditShift : null}
                />
              ))}
              </div>
            </div>
          );
        })()}

        {dayShifts.length === 0 ? (
          <div style={{ padding: '18px 0' }}>
            <p className="pt-dit">Repos, aucun horaire planifié.</p>
            {canWrite && <Btn onClick={() => openAddPrefill('', mobileDate)}><Plus size={18} strokeWidth={1.75} aria-hidden="true" />Ajouter un horaire</Btn>}
          </div>
        ) : (
          <>
            {sections.map(sec => (
              <React.Fragment key={sec.id || 'tous'}>
              {sec.nom && <h3 className="pt-groupe">{sec.nom} <small>{new Set(sec.items.map(s => s.userId)).size}</small></h3>}
              <div className="grille">
              {sec.items.map(shift => {
              const emp = userDisplay(shift.userId);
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
                <div key={shift.id} className="pt-fiche" data-choisi={selected ? '' : undefined} onClick={selectionMode || canWrite ? onCardClick : undefined}>
                  <div className="pt-geste" {...(ouvrable ? { ...activable(onCardClick), 'aria-labelledby': `${libelles.modifier} ${idCarte}-nom ${idCarte}-heure${statusLabel ? ` ${idCarte}-etat` : ''}${nomMarque}` } : null)}>
                    <div className="pt-haut">
                      <span id={`${idCarte}-heure`} className="pt-heures">{shift.debut} à {shift.fin}{marque && <PointChangement type={marque} style={{ marginLeft: 8, verticalAlign: 'middle' }} />}{aVerifier(shift) && <PointAVerifier style={{ marginLeft: 8, verticalAlign: 'middle' }} />}</span>
                      {selectionMode
                        ? <input type="checkbox" checked={!!selected} onChange={() => toggleShiftSelected(shift.id)} onClick={(e) => e.stopPropagation()} style={pls.mobileCheckbox} aria-labelledby={`${libelles.selection} ${idCarte}-nom ${idCarte}-heure${nomMarque}`} />
                        : (statusLabel && <span id={`${idCarte}-etat`} className="pt-etat"><span className="pg-point" style={{ color: enPoste ? 'var(--success-strong)' : shift.pointageFin && !clos ? 'var(--info-strong)' : 'var(--warning-strong)' }} aria-hidden="true" />{statusLabel}</span>)}
                    </div>
                    <div id={`${idCarte}-nom`} className="pt-nom" data-no-translate>{emp.name}</div>
                  </div>
                  <div className="pt-ligne">
                    <span><span className="pg-point" style={{ color: typeHoraire(shift.typeShift).teinte }} aria-hidden="true" />{typeLabel}{shift.poste ? `, ${shift.poste}` : ''}</span>
                    {shift.pause > 0 && <span>{`Pause ${shift.pause} min`}</span>}
                    <PhoneLink tel={phones[shift.userId]} style={pls.mobilePhone} />
                  </div>
                </div>
              );
            })}
              </div>
              </React.Fragment>
            ))}
            {canWrite && !selectionMode && (
              <Btn onClick={() => openAddPrefill('', mobileDate)} style={{ marginTop: 14, marginLeft: -8 }}><Plus size={18} strokeWidth={1.75} aria-hidden="true" />Ajouter un horaire</Btn>
            )}
          </>
        )}
      </div>
    </div>
  );
}
