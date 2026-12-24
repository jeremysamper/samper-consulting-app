import React from 'react';
import { heuresDues, heuresParJour, nombreAPourvoir, servicesAPourvoir, teinteHeures } from './grillePlanning.js';
import { pls } from './Planning.styles.js';
import { Panneau } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { chfEntier, pctJour, ServiceAPourvoir } from './planningAides.jsx';
import { BarrePublication } from './PublicationSemaine.jsx';
import { heuresContractuelles } from './gardesPlanning.js';
import PhoneLink from '../../components/PhoneLink.jsx';
import { cleCase } from './planningGlisser.js';
import ShiftCell from './ShiftCell.jsx';
import { calcHeures } from './soldesHeures.js';
import { absenceDe } from '../../utils/absences.js';
import { MarqueCcnt } from './ConformiteCcnt.jsx';
import { cleCaseCcnt } from './conformiteCcnt.js';

// Grille de la semaine à l'ordinateur (lot E : sortie de Planning.jsx) : en-tête
// (groupes, semaine, horizon), une ligne par personne, la ligne « À pourvoir »
// et le pied des heures et du coût du jour. Les calculs mémorisés restent au
// parent, qui les partage avec le téléphone et la carte du coût.
export default function GrillePlanning({
  absencesVisibles, barrePub, canWrite, clavier, constatsCcntCase, contratsEtab, coutJours,
  currentMonthLabel, DAYS, debutGrille, demoData, dureeLisible, echanges, enSections, etablissement,
  filtreEffectif, finGrille, getMondayOfCurrentWeek, getShiftsDay, glisse, glisser, glisserActif,
  horizon, idPl, joursGrille, libelleFermeture, libelles, lignesGrille, marquesPub,
  monthlyHoursByUser, ongletsGroupes, openAddPrefill, openEditShift, phones, prenomDe,
  publicationsEtab, remplirCase, remplissage, resumeCout, selectedDate, selectedIds, selectionMode,
  semaineDemandee, setGroupeFiltre, setHorizon, setSelectedDate, shiftsGrille, toggleShiftSelected,
  voitCoutPersonnel, weeklyHoursByUser
}) {
  const aPourvoir = servicesAPourvoir({
    shifts: shiftsGrille,
    absences: absencesVisibles,
    echanges: echanges.statut === 'pret' ? echanges.echanges : [],
    dates: joursGrille,
  });
  const nbAPourvoir = nombreAPourvoir(aPourvoir);
  const heuresGrilleJour = heuresParJour({ shifts: shiftsGrille, dates: joursGrille });
  const duesDe = (userId) => heuresDues({
    userId, debut: debutGrille, fin: finGrille, contrats: contratsEtab.contrats, absences: absencesVisibles, heuresSemaineEtab: heuresContractuelles(etablissement),
  });
  // ─── Navigation temporelle (semaine précédente / suivante / aujourd'hui) ───
  const shiftWeek = (delta) => setSelectedDate((s) => {
    const d = new Date(s + 'T12:00:00');
    d.setDate(d.getDate() + delta * 7);
    return d.toISOString().slice(0, 10);
  });
  const goToCurrentWeek = () => setSelectedDate(getMondayOfCurrentWeek());
  // Libellé « Semaine du JJ mois » à partir du premier jour affiché
  const weekRangeLabel = new Date(selectedDate + 'T12:00:00').toLocaleDateString('fr-CH', { day: 'numeric', month: 'long' });
  // Ce que chaque case de la grille reçoit du glisser (null : aucun horaire attrapable).
  const glisserCase = glisserActif ? {
    surPointerDown: glisser.surPointerDown,
    clicIgnore: glisser.clicIgnore,
    origineId: glisse && glisse.phase === 'glisse' ? glisse.horaireId : null,
    souleveId: glisse && glisse.phase === 'arme' ? glisse.horaireId : null,
  } : null;
  // Lignes de la grille de la semaine (lot B) : chacune sa grille CSS, aux
  // mêmes colonnes ; des cases d'un tableau pour qui ne fait que lire.
  const rangeeGrille = { ...pls.grid, gridTemplateColumns: `200px repeat(${DAYS.length}, minmax(90px,1fr))` };
  const celluleGrille = canWrite ? 'gridcell' : 'cell';
  return (
    <Panneau style={pls.panneau}>
      {/* En-tête : les filtres collés à la grille, groupes à gauche,
          semaine à droite. Le libellé de la semaine reste à l'impression. */}
      <div style={pls.enteteGrille} data-entete-grille="">
        {ongletsGroupes && (
          <div style={pls.groupesGrille} className="no-print">
            <SegmentedTabs size="sm" active={filtreEffectif} onChange={setGroupeFiltre} tabs={ongletsGroupes} />
          </div>
        )}
        <div style={pls.semaineGrille}>
          <div style={pls.weekNav}>
            <button className="touch-target no-print" style={pls.navArrow} onClick={() => shiftWeek(-1)} title="Semaine précédente" aria-label="Semaine précédente">‹</button>
            <span id={`${idPl}semaine`} style={pls.weekLabel}>Semaine du {weekRangeLabel}</span>
            <button className="touch-target no-print" style={pls.navArrow} onClick={() => shiftWeek(1)} title="Semaine suivante" aria-label="Semaine suivante">›</button>
          </div>
          <button className="no-print" style={pls.smallBtn} onClick={goToCurrentWeek}>Aujourd'hui</button>
          <input className="no-print" type="date" data-saisie-libre="" aria-label="Semaine affichée" value={semaineDemandee} onChange={e => setSelectedDate(e.target.value)} style={pls.datePicker} />
          <div className="no-print" style={pls.horizonGrille}>
            {[1, 2, 3].map(n => <button key={n} style={{ ...pls.smallBtn, ...(horizon === n ? pls.smallBtnActive : {}) }} onClick={() => setHorizon(n)} aria-pressed={horizon === n}>{n} sem.</button>)}
          </div>
        </div>
      </div>
      {/* Ligne de la période affichée, sous la barre de la semaine : le coût
          en une ligne (carte du coût, onResume ; la carte détaillée reste
          sous la grille), puis à droite la publication des semaines
          affichées (lot C de l'audit). La barre de la semaine est pleine à
          1280 px : la publication y prendrait une ligne de plus. */}
      {((voitCoutPersonnel && resumeCout) || barrePub) && (
        <div style={pls.lignePeriode} className="no-print">
          {voitCoutPersonnel && resumeCout && (
            <div style={pls.ligneCout} data-cout-ligne="">
              <span>{resumeCout.chargesComprises ? 'Coût prévu' : 'Coût brut'}</span>{' '}
              <span style={pls.ligneCoutChiffre} data-no-translate>CHF {chfEntier(resumeCout.cout)}</span>
              {resumeCout.part != null && (
                <>, <span style={pls.ligneCoutChiffre} data-no-translate>{pctJour(resumeCout.part)}</span> <span>des ventes</span></>
              )}
            </div>
          )}
          <BarrePublication barre={barrePub} onPublier={publicationsEtab.publier} style={{ marginLeft: 'auto' }} />
        </div>
      )}
      {/* Zone du glisser : le touchmove y est annulé pendant un glisser au
          doigt. Pas de data-no-edge-swipe : un horaire n'est jamais sous
          la bande du bord (colonne des noms collée à gauche, 200 px), et
          le retour par le bord doit rester possible sur la grille. */}
      <div style={{ overflowX: 'auto', scrollPaddingLeft: 200 }} ref={glisser.zoneRef}>
        {/* Lot B de l'audit du planning : une grille au sens du lecteur
            d'écran (un tableau en lecture seule), une ligne par personne,
            les en-têtes de jour et de personne. Chaque ligne est sa propre
            grille CSS aux mêmes colonnes : le dessin reste celui d'une
            seule grille. Un seul arrêt de tabulation, les flèches d'une
            case à l'autre (useGrilleClavier). */}
        <div
          role={canWrite ? 'grid' : 'table'}
          aria-labelledby={`${idPl}semaine`}
          ref={clavier.ref}
          onKeyDown={clavier.onKeyDown}
          onFocus={clavier.onFocus}
          style={{ minWidth: 200 + DAYS.length * 90 }}
        >
          <div role="row" style={rangeeGrille}>
          <div role="columnheader" style={pls.empColHeader}><span style={pls.horsEcran}>Équipe</span></div>
          {DAYS.map(d => {
            const ferme = libelleFermeture(d.date);
            return (
              <div key={d.date} role="columnheader" style={pls.dayHeader} data-jour-ferme={ferme ? '' : undefined}>
                <div id={`${idPl}jour-${d.date}`} style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)' }}>{d.label}</div>
                {ferme && <div style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g1)', color: 'var(--text3)' }}>{ferme}</div>}
              </div>
            );
          })}
          </div>
          {/* À pourvoir : services d'une personne absente ce jour-là, ou
              proposés à l'échange et pas encore repris. Toucher un
              service ouvre sa fiche pour le donner à quelqu'un d'autre. */}
          {(canWrite || nbAPourvoir > 0) && (
            <div role="row" style={rangeeGrille}>
              <div role="rowheader" style={pls.empCol} data-a-pourvoir="">
                <div style={pls.aPourvoirPicto} aria-hidden="true">+</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={pls.empName}>À pourvoir</div>
                  <div style={pls.ligneSous}>
                    {nbAPourvoir
                      ? <><span data-no-translate>{nbAPourvoir}</span> <span>{nbAPourvoir > 1 ? 'horaires' : 'horaire'}</span></>
                      : <span>Aucun horaire</span>}
                  </div>
                </div>
              </div>
              {DAYS.map(d => (
                <div key={d.date} role={celluleGrille} style={pls.aPourvoirCase} data-a-pourvoir-jour={d.date}>
                  {(aPourvoir[d.date] || []).map(({ shift, raison }) => (
                    <ServiceAPourvoir
                      key={shift.id}
                      shift={shift}
                      raison={raison}
                      qui={prenomDe(shift.userId)}
                      onOuvrir={canWrite && !selectionMode && !remplissage ? openEditShift : null}
                      idJour={`${idPl}jour-${d.date}`}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
          {enSections(lignesGrille, e => e.id).map(sec => (
            <React.Fragment key={sec.id || 'tous'}>
            {sec.nom && (
              <div role="row" style={rangeeGrille}>
                <div role={celluleGrille} aria-colspan={DAYS.length + 1} style={pls.groupeTitreGrille}>{sec.nom} <span style={pls.groupeCompte}>{sec.items.length}</span></div>
              </div>
            )}
            {sec.items.map(emp => {
            const role = demoData.roles[emp.role];
            const totalHours = weeklyHoursByUser[emp.id] || 0;
            const monthHours = monthlyHoursByUser[emp.id] || 0;
            // Heures prévues sur les jours affichés, rapportées aux heures
            // du contrat (sinon à la durée CCNT de l'établissement, dite
            // comme telle) : gris sous 80 %, lien jusqu'à 100 %, alerte
            // au-delà (heures supplémentaires).
            const dues = duesDe(emp.id);
            return (
              <div key={emp.id} role="row" style={rangeeGrille}>
                <div role="rowheader" style={pls.empCol}>
                  <div style={{ ...pls.empAvatar, background: 'var(--surface2)', color: 'var(--text2)' }}>{emp.avatar}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div id={`${idPl}nom-${emp.id}`} style={pls.empName} data-no-translate>{emp.prenom} {emp.nom}</div>
                    {role?.label && <div style={pls.ligneSous}>{role.label}</div>}
                    <div style={pls.ligneHeures} data-heures-contrat={dues?.base || ''}>
                      <span style={{ ...pls.heuresPrevues, color: teinteHeures(totalHours, dues?.heures) }} data-no-translate>{dureeLisible(totalHours)}</span>
                      {dues && (
                        <> <span>sur</span> <span data-no-translate>{dureeLisible(dues.heures)}</span>{dues.base === 'ccnt' && <> <span data-no-translate>CCNT</span></>}</>
                      )}
                    </div>
                    <div style={pls.ligneSous} title={`Total ${currentMonthLabel}`}>
                      <span data-no-translate>{dureeLisible(monthHours)}</span> <span>ce mois</span>
                    </div>
                    <PhoneLink tel={phones[emp.id]} style={pls.phoneLink} />
                  </div>
                </div>
                {DAYS.map(d => {
                  // Case visée par un glisser : état de la règle (crochet data-etat-depot du banc).
                  const cle = cleCase(emp.id, d.date);
                  const vise = glisser.glisse && glisser.glisse.cle === cle ? glisser.glisse.etat : null;
                  return (
                    <div key={d.date} role={celluleGrille} data-planning-case={cle} data-etat-depot={vise || undefined} style={vise ? { ...pls.dayCell, ...pls.caseVisee[vise] } : pls.dayCell}>
                      <ShiftCell key={`${emp.id}-${d.date}`} userId={emp.id} date={d.date} getShiftsDay={getShiftsDay} canWrite={canWrite} openAddPrefill={openAddPrefill} openEditShift={openEditShift} calcHeures={calcHeures} selectionMode={selectionMode} selectedIds={selectedIds} toggleShiftSelected={toggleShiftSelected} absence={absenceDe(absencesVisibles, emp.id, d.date)} onRemplir={remplissage && canWrite ? remplirCase : null} glisser={glisserCase} pied={<MarqueCcnt constats={constatsCcntCase.get(cleCaseCcnt(emp.id, d.date))} />} idNom={`${idPl}nom-${emp.id}`} idJour={`${idPl}jour-${d.date}`} libelles={libelles} marques={marquesPub}/>
                    </div>
                  );
                })}
              </div>
            );
          })}
            </React.Fragment>
          ))}
          {/* Pied : total du jour. Les heures pour tous ; le coût et sa
              part des ventes pour qui voit le coût du personnel, jamais
              imprimés. */}
          <div role="row" style={rangeeGrille}>
          <div role="rowheader" style={pls.piedCol} data-pied-grille="">
            <div style={pls.piedTitre}>Total du jour</div>
          </div>
          {DAYS.map(d => {
            const c = voitCoutPersonnel && coutJours ? coutJours[d.date] : null;
            return (
              <div key={d.date} role={celluleGrille} style={pls.piedCase} data-pied-jour={d.date}>
                {c && c.minutes > 0 && (
                  <div style={pls.piedCout} className="no-print" data-pied-cout="" data-no-translate>CHF {chfEntier(c.cout)}</div>
                )}
                <div style={pls.piedLigne}>
                  <span data-no-translate>{dureeLisible(heuresGrilleJour[d.date] || 0)}</span>
                  {c && c.part != null && (
                    <span className="no-print">, <span data-no-translate>{pctJour(c.part)}</span> <span>des ventes</span></span>
                  )}
                </div>
                {c && c.minutesSansTaux > 0 && (
                  <div style={{ ...pls.piedLigne, color: 'var(--warning-text)' }} className="no-print">
                    <span data-no-translate>{dureeLisible(c.minutesSansTaux / 60)}</span> <span>sans taux</span>
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </div>
      </div>
      {/* Comment déplacer un horaire, sous la grille : la tête de la carte
          reste aux filtres. */}
      {canWrite && (
        <div style={pls.aideGrille} className="no-print" data-aide-grille="">
          {matchMedia('(pointer: fine)').matches
            ? 'Glissez un horaire pour le déplacer. Alt ou Ctrl en le lâchant : il est copié.'
            : 'Gardez le doigt sur un horaire, puis glissez-le pour le déplacer.'}
        </div>
      )}
    </Panneau>
  );
}
