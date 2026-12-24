import React from 'react';
import { heuresDues, heuresParJour, lignesDuJour, nombreAPourvoir, servicesAPourvoir, teinteHeures } from './grillePlanning.js';
import { pls } from './Planning.styles.js';
import { SegmentedTabs } from '../../components/ui/index.jsx';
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
import { CaseLot, toucherLot } from './BandeauxGrille.jsx';
import { LibelleSemaine } from './SemaineGrille.jsx';

// Grille de la semaine à l'ordinateur (lot E : sortie de Planning.jsx) : une
// rangée au-dessus d'elle (ce qu'on affiche à gauche, ce qui attend à droite),
// une ligne par personne, la ligne « À pourvoir » et le pied des heures et du
// coût du jour. La semaine et les gestes sont dans la barre de l'écran
// (SemaineGrille, ActionsEcran). Les calculs mémorisés restent au parent, qui
// les partage avec le téléphone et la carte du coût.
//
// bandeau : celui du mode en cours (sélection rapide, remplissage), ou null.
// aTraiter : le bouton des demandes en attente. semaine : la semaine affichée,
// quand la barre de l'écran n'a pas la place de la porter. lots,
// basculerHoraires : ce qu'un nom, un jour ou une catégorie prend d'un toucher
// (selectionGrille.js).
export default function GrillePlanning({
  absencesVisibles, aTraiter, bandeau, barrePub, basculerHoraires, canWrite, clavier, constatsCcntCase,
  contratsEtab, coutJours, currentMonthLabel, DAYS, debutGrille, demoData, dureeLisible, echanges,
  enSections, etablissement, filtreEffectif, finGrille, getShiftsDay, glisse, glisser, glisserActif,
  horizon, idPl, joursGrille, libelleFermeture, libelles, lignesGrille, lots, marquesPub,
  monthlyHoursByUser, ongletsGroupes, openAddPrefill, openEditShift, phones, prenomDe,
  publicationsEtab, remplirCase, remplissage, resumeCout, selectedDate, selectedIds, selectionMode,
  semaine, setGroupeFiltre, setHorizon, shiftsGrille, toggleShiftSelected, voitCoutPersonnel, weeklyHoursByUser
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
  // Sélection rapide : la case à cocher d'un lot, et le toucher de sa cellule.
  const caseLot = (ids, idNom) => selectionMode && (
    <CaseLot ids={ids} choisis={selectedIds} onBasculer={basculerHoraires} labelledby={`${libelles.tout} ${idNom}`} />
  );
  const lot = (ids) => (selectionMode ? toucherLot(ids, basculerHoraires) : null);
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
    <div className="pg" data-selection={selectionMode ? '' : undefined} style={{ '--jours': DAYS.length }}>
      {/* La semaine se lit dans la barre de l'écran, qui ne s'imprime pas : sur
          le papier, elle s'écrit ici. */}
      <div className="pg-imprime"><LibelleSemaine debut={selectedDate} /></div>
      {semaine && <div className="pg-barre no-print">{semaine}{aTraiter}</div>}
      {/* Ce qu'on affiche (la catégorie, une à trois semaines), puis ce qui
          attend : les demandes à traiter et la publication (lot C de l'audit). */}
      <div className="pg-barre no-print" data-entete-grille="">
        <div className="pg-choix">
          {ongletsGroupes && <SegmentedTabs size="sm" active={filtreEffectif} onChange={setGroupeFiltre} tabs={ongletsGroupes} />}
          <div className="mots pg-horizon" role="group" aria-label="Semaines affichées">
            {[1, 2, 3].map(n => (
              <button key={n} type="button" aria-pressed={horizon === n} onClick={() => setHorizon(n)} data-no-translate>{n}</button>
            ))}
            <span>semaines</span>
          </div>
        </div>
        <div className="pg-attend">
          {!semaine && aTraiter}
          <BarrePublication barre={barrePub} onPublier={publicationsEtab.publier} courte style={{ justifyContent: 'flex-end' }} />
        </div>
      </div>
      {bandeau}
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
          {/* Le coin vide porte le coût de la période (carte du coût, onResume ;
              la carte détaillée reste sous la grille). */}
          <div role="columnheader" className="pg-nom" aria-labelledby={`${idPl}equipe`}>
            <span id={`${idPl}equipe`} style={pls.horsEcran}>Équipe</span>
            {voitCoutPersonnel && resumeCout && (
              <div className="pg-coin no-print" data-cout-ligne="">
                <div><span>{resumeCout.chargesComprises ? 'Coût prévu' : 'Coût brut'}</span>{' '}<b data-no-translate>CHF {chfEntier(resumeCout.cout)}</b></div>
                {resumeCout.part != null && <div><b data-no-translate>{pctJour(resumeCout.part)}</b>{' '}<span>des ventes</span></div>}
              </div>
            )}
          </div>
          {DAYS.map(d => {
            const ferme = libelleFermeture(d.date);
            const ids = lots.parJour[d.date] || [];
            return (
              <div key={d.date} role="columnheader" className="pg-jour" data-jour-ferme={ferme ? '' : undefined} data-aujourdhui={d.date === aujourdhui ? '' : undefined} {...lot(ids)}>
                {caseLot(ids, `${idPl}jour-${d.date}`)}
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
                    : <span>Vous n’avez aucun horaire.</span>}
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
          {enSections(lignesGrille, e => e.id).map(sec => {
            const idsGroupe = sec.items.flatMap(e => lots.parPersonne[e.id] || []);
            return (
            <React.Fragment key={sec.id || 'tous'}>
            {sec.nom && (
              <div role="row" className="pg-rang pg-groupe">
                <div role={celluleGrille} aria-colspan={DAYS.length + 1} {...lot(idsGroupe)}>
                  {caseLot(idsGroupe, `${idPl}groupe-${sec.id}`)}
                  <span id={`${idPl}groupe-${sec.id}`}>{sec.nom}</span> <small>{sec.items.length}</small>
                </div>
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
            const idsPersonne = lots.parPersonne[emp.id] || [];
            return (
              <div key={emp.id} role="row" className="pg-rang pg-lignes">
                <div role="rowheader" className="pg-nom" {...lot(idsPersonne)}>
                  <strong>{caseLot(idsPersonne, `${idPl}nom-${emp.id}`)}<span id={`${idPl}nom-${emp.id}`} data-no-translate>{emp.prenom} {emp.nom}</span></strong>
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
            );
          })}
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
    </div>
  );
}
