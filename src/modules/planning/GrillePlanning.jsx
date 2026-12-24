import React from 'react';
import { heuresDues, heuresParJour, lignesDuJour, nombreAPourvoir, servicesAPourvoir, teinteHeures } from './grillePlanning.js';
import { pls } from './Planning.styles.js';
import { NavPeriode, SegmentedTabs } from '../../components/ui/index.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import { chfEntier, pctJour, ServiceAPourvoir } from './planningAides.jsx';
import { BarrePublication } from './PublicationSemaine.jsx';
import { heuresContractuelles } from './gardesPlanning.js';
import PhoneLink from '../../components/PhoneLink.jsx';
import { cleCase } from './planningGlisser.js';
import ShiftCell from './ShiftCell.jsx';
import { calcHeures } from './soldesHeures.js';
import { heuresPointeesPar } from './prevuPointe.js';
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
  // Heures pointées des jours affichés, à côté des heures prévues : la mesure
  // du solde (heuresFaites). Rien ne s'écrit tant que personne n'a pointé.
  const pointeesPersonne = heuresPointeesPar('userId', shiftsGrille, joursGrille);
  const pointeesJour = heuresPointeesPar('date', shiftsGrille, joursGrille);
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
  const celluleGrille = canWrite ? 'gridcell' : 'cell';
  const aujourdhui = zurichToday();
  return (
    <div className="pg" style={{ '--jours': DAYS.length }}>
      {/* En-tête : la semaine, puis ce qu'on affiche (une à trois semaines, le
          groupe). Le libellé de la semaine reste à l'impression. */}
      <div className="pg-barre" data-entete-grille="">
        <NavPeriode
          titre={<>Semaine du {weekRangeLabel}</>}
          titreId={`${idPl}semaine`}
          precedent="Semaine précédente"
          suivant="Semaine suivante"
          onPrecedent={() => shiftWeek(-1)}
          onSuivant={() => shiftWeek(1)}
          date={semaineDemandee}
          onDate={setSelectedDate}
          libelleDate="Semaine affichée"
          onAujourdhui={goToCurrentWeek}
        />
        <div className="pg-choix no-print">
          <SegmentedTabs size="sm" active={horizon} onChange={setHorizon} tabs={[1, 2, 3].map(n => ({ id: n, label: `${n} sem.` }))} />
          {ongletsGroupes && <SegmentedTabs size="sm" active={filtreEffectif} onChange={setGroupeFiltre} tabs={ongletsGroupes} />}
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
      <div className="pg-defil" ref={glisser.zoneRef}>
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
          className="pg-grille"
        >
          <div role="row" className="pg-rang pg-tete">
          <div role="columnheader" className="pg-nom"><span style={pls.horsEcran}>Équipe</span></div>
          {DAYS.map(d => {
            const ferme = libelleFermeture(d.date);
            return (
              <div key={d.date} role="columnheader" className="pg-jour" data-jour-ferme={ferme ? '' : undefined} data-aujourdhui={d.date === aujourdhui ? '' : undefined}>
                <span id={`${idPl}jour-${d.date}`}>{d.label}</span>
                {ferme && <small>{ferme}</small>}
              </div>
            );
          })}
          </div>
          {/* À pourvoir : services d'une personne absente ce jour-là, ou
              proposés à l'échange et pas encore repris. Toucher un
              service ouvre sa fiche pour le donner à quelqu'un d'autre. */}
          {(canWrite || nbAPourvoir > 0) && (
            <div role="row" className="pg-rang pg-lignes">
              <div role="rowheader" className="pg-nom" data-a-pourvoir="">
                <strong>À pourvoir</strong>
                <span>
                  {nbAPourvoir
                    ? <><span data-no-translate>{nbAPourvoir}</span> <span>{nbAPourvoir > 1 ? 'horaires' : 'horaire'}</span></>
                    : <span>Aucun horaire</span>}
                </span>
              </div>
              {DAYS.map(d => (
                <div key={d.date} role={celluleGrille} className="pg-case" data-aujourdhui={d.date === aujourdhui ? '' : undefined} data-a-pourvoir-jour={d.date}>
                  {Object.entries(lignesDuJour(aPourvoir[d.date], x => x.shift)).map(([service, liste]) => (
                    <div key={service} className="pg-ligne" data-service={service}>
                      {liste.map(({ shift, raison }) => (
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
              ))}
            </div>
          )}
          {enSections(lignesGrille, e => e.id).map(sec => (
            <React.Fragment key={sec.id || 'tous'}>
            {sec.nom && (
              <div role="row" className="pg-rang pg-groupe">
                <div role={celluleGrille} aria-colspan={DAYS.length + 1}>{sec.nom} <small>{sec.items.length}</small></div>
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
              <div key={emp.id} role="row" className="pg-rang pg-lignes">
                <div role="rowheader" className="pg-nom">
                  <strong id={`${idPl}nom-${emp.id}`} data-no-translate>{emp.prenom} {emp.nom}</strong>
                  <span className="pg-contrat" data-heures-contrat={dues?.base || ''}>
                    <small>Prévu</small>{' '}<b style={{ color: teinteHeures(totalHours, dues?.heures) }} data-no-translate>{dureeLisible(totalHours)}</b>
                    {dues && (
                      <> <span>sur</span> <span data-no-translate>{dureeLisible(dues.heures)}</span>{dues.base === 'ccnt' && <> <span data-no-translate>CCNT</span></>}</>
                    )}
                  </span>
                  {pointeesPersonne[emp.id] > 0 && (
                    <span className="pg-contrat" data-heures-pointees=""><small>Pointé</small>{' '}<b data-no-translate>{dureeLisible(pointeesPersonne[emp.id])}</b></span>
                  )}
                  {role?.label && <span>{role.label}</span>}
                  <span title={`Total ${currentMonthLabel}`}>
                    <span data-no-translate>{dureeLisible(monthHours)}</span> <span>prévues ce mois</span>
                  </span>
                  <PhoneLink tel={phones[emp.id]} style={pls.phoneLink} />
                </div>
                {DAYS.map(d => {
                  // Case visée par un glisser : état de la règle (crochet data-etat-depot du banc).
                  const cle = cleCase(emp.id, d.date);
                  const vise = glisser.glisse && glisser.glisse.cle === cle ? glisser.glisse.etat : null;
                  return (
                    <div key={d.date} role={celluleGrille} data-planning-case={cle} data-etat-depot={vise || undefined} data-aujourdhui={d.date === aujourdhui ? '' : undefined} className="pg-case" style={vise ? pls.caseVisee[vise] : undefined}>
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
          <div role="row" className="pg-rang pg-pied">
          <div role="rowheader" className="pg-nom" data-pied-grille=""><strong>Total du jour</strong></div>
          {DAYS.map(d => {
            const c = voitCoutPersonnel && coutJours ? coutJours[d.date] : null;
            return (
              <div key={d.date} role={celluleGrille} data-pied-jour={d.date}>
                {c && c.minutes > 0 && (
                  <div className="pg-cout no-print" data-pied-cout="" data-no-translate>CHF {chfEntier(c.cout)}</div>
                )}
                <div>
                  <span>Prévu</span>{' '}<span data-no-translate>{dureeLisible(heuresGrilleJour[d.date] || 0)}</span>
                  {c && c.part != null && (
                    <span className="no-print">, <span data-no-translate>{pctJour(c.part)}</span> <span>des ventes</span></span>
                  )}
                </div>
                {pointeesJour[d.date] > 0 && (
                  <div data-pied-pointe=""><span>Pointé</span>{' '}<span data-no-translate>{dureeLisible(pointeesJour[d.date])}</span></div>
                )}
                {c && c.minutesSansTaux > 0 && (
                  <div style={{ color: 'var(--warning-text)' }} className="no-print">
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
            ? 'Glissez un horaire pour le déplacer, avec Alt ou Ctrl pour le copier.'
            : 'Gardez le doigt sur un horaire, puis glissez-le pour le déplacer.'}
        </div>
      )}
    </div>
  );
}
