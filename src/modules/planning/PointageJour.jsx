import React from 'react';
import { LIBELLE_CLOS_D_OFFICE, aVerifier, closDOffice, heuresPointees } from './pointageRegles.js';
import { BlocPrevu } from './PrevuPointe.jsx';
import { MarqueAVerifier } from './PointageAVerifier.jsx';
import { Btn, NavPeriode, SegmentedTabs } from '../../components/ui/index.jsx';
import { activable } from './ShiftCell.jsx';
import { calcHeures } from './soldesHeures.js';
import { userDisplay } from '../../utils/userDisplay.js';

// Écran « L'équipe aujourd'hui » (lot E : sorti de Planning.jsx) : les
// pointages du jour choisi, en tableau à bandes à l'ordinateur et à la
// tablette, une fiche par personne au téléphone (planning.css, .pj-* et .pt-*).
// Deux côtés, nommés en tête : l'horaire prévu, sur le fond de son service, et
// ce qui a été pointé, sans fond.
// Toucher une ligne ou une fiche ouvre le détail de l'horaire, où un pointage
// se corrige ou s'efface.

const decaler = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const nomDuJour = (iso) => {
  const t = new Date(`${iso}T12:00:00`).toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

// Où en est un pointage : un point de couleur et son mot.
function EtatPointage({ shift }) {
  const enPoste = shift.pointageDebut && !shift.pointageFin;
  const clos = closDOffice(shift);
  const couleur = enPoste ? 'var(--success-strong)' : shift.pointageFin && !clos ? 'var(--info-strong)' : 'var(--warning-strong)';
  return (
    <span className="pt-etat">
      <span className="pg-point" style={{ color: couleur }} aria-hidden="true" />
      {enPoste ? 'En poste' : clos ? "Clos d'office" : shift.pointageFin ? 'Terminé' : 'Non pointé'}
    </span>
  );
}

export default function PointageJour({ aujourdhui, canPointShift, dureeLisible, enSections, filtreEffectif, isMobile, jourDemande, onJour, ongletsGroupes, passeFiltre, planningVisible, pointageDate, pointerArrivee, pointerDepart, setGroupeFiltre, setSelectedShift, setShowDetailModal }) {
  const allShifts = planningVisible
    .filter(s => s.date === pointageDate && passeFiltre(s.userId))
    .sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
  const sections = enSections(allShifts, s => s.userId);

  const ouvrirDetail = (shift) => { setSelectedShift(shift); setShowDetailModal(true); };
  const equipes = ongletsGroupes && <SegmentedTabs size="sm" active={filtreEffectif} onChange={setGroupeFiltre} tabs={ongletsGroupes} />;
  const barre = (
    <NavPeriode
      className={isMobile ? 'pt-jour' : ''}
      titre={nomDuJour(pointageDate)}
      precedent="Jour précédent"
      suivant="Jour suivant"
      onPrecedent={() => onJour(decaler(jourDemande, -1))}
      onSuivant={() => onJour(decaler(jourDemande, 1))}
      date={jourDemande}
      onDate={onJour}
      libelleDate="Jour affiché"
      onAujourdhui={jourDemande === aujourdhui ? null : () => onJour(aujourdhui)}
    >
      {equipes && !isMobile && <span className="pj-groupes no-print">{equipes}</span>}
    </NavPeriode>
  );
  const nomSection = (sec) => sec.nom && <h3 className="pt-groupe">{sec.nom} <small data-no-translate>{new Set(sec.items.map(s => s.userId)).size}</small></h3>;

  if (isMobile) {
    return (
      <div>
        {equipes && <div className="ligne-choix no-print">{equipes}</div>}
        {barre}
        <div id="pointage-print">
          {allShifts.length === 0 && <p className="pt-dit">Vous n’avez pas d’horaire prévu à cette date.</p>}
          {sections.map(sec => (
            <React.Fragment key={sec.id || 'tous'}>
              {nomSection(sec)}
              <div className="grille">
                {sec.items.map(shift => {
                  const heuresReel = heuresPointees(shift);
                  const clos = closDOffice(shift);
                  return (
                    <div key={shift.id} className="pt-fiche pt-fiche--ouvre" onClick={() => ouvrirDetail(shift)}>
                      <div className="pt-haut" {...activable(() => ouvrirDetail(shift))}>
                        <span className="pt-nom" data-no-translate>{userDisplay(shift.userId).name}</span>
                        <EtatPointage shift={shift} />
                      </div>
                      <div className="pt-cotes">
                        <div className="pt-cote"><span className="pt-mot">Prévu</span><BlocPrevu shift={shift} poste /></div>
                        <div className="pt-cote">
                          <span className="pt-mot">Pointé</span>
                          <span className="pt-trois">
                            <span><small>Arrivée</small>{shift.pointageDebut || '-'}</span>
                            <span><small>Départ</small>{shift.pointageFin || '-'}</span>
                            <span><small>Durée</small>{heuresReel ? dureeLisible(heuresReel) : '-'}</span>
                          </span>
                        </div>
                      </div>
                      {clos && <div style={{ color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}</div>}
                      {aVerifier(shift) && <MarqueAVerifier />}
                      {canPointShift(shift) && !(shift.pointageDebut && shift.pointageFin) && (
                        <div className="pt-gestes no-print" onClick={(e) => e.stopPropagation()}>
                          {!shift.pointageDebut
                            ? <Btn variant="success" onClick={() => pointerArrivee(shift)}>Arrivée</Btn>
                            : <Btn variant="success" onClick={() => pointerDepart(shift)}>Départ</Btn>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {barre}
      {allShifts.length === 0 ? <p className="pt-dit">Vous n’avez aucun horaire pour cette date.</p> : (
        <div className="pj">
          <div className="pj-rang pj-tete">
            <strong className="pj-cote-prevu">Prévu</strong><strong className="pj-cote-pointe">Pointé</strong>
            <span>Employé</span><span>Horaire</span><span>Arrivée</span><span>Départ</span><span>Durée</span><span>Statut</span><span />
          </div>
          {sections.map(sec => (
            <React.Fragment key={sec.id || 'tous'}>
              {nomSection(sec)}
              <div>
                {sec.items.map(shift => {
                  const heuresPrev = calcHeures(shift.debut, shift.fin, shift.pause);
                  const heuresReel = heuresPointees(shift);
                  // Écart à la minute près ; rien d'affiché sous la minute.
                  const ecartMin = heuresPrev && heuresReel ? Math.round((heuresReel - heuresPrev) * 60) : 0;
                  const enPoste = shift.pointageDebut && !shift.pointageFin;
                  const clos = closDOffice(shift);
                  return (
                    <div key={shift.id} className="pj-rang" onClick={() => ouvrirDetail(shift)}>
                      <span {...activable(() => ouvrirDetail(shift))}><strong data-no-translate>{userDisplay(shift.userId).name}</strong>{shift.poste && <small>{shift.poste}</small>}</span>
                      <span><BlocPrevu shift={shift} /></span>
                      <span className="pj-heure">{shift.pointageDebut || '-'}</span>
                      <span className="pj-heure">{shift.pointageFin || (enPoste ? <span className="pj-encours">En cours</span> : '-')}{clos && <small style={{ color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}</small>}</span>
                      <span className="pj-heure">{heuresReel ? dureeLisible(heuresReel) : '-'}{ecartMin !== 0 && <small style={{ color: ecartMin > 0 ? 'var(--success-text)' : 'var(--danger-text)' }} data-no-translate>{ecartMin > 0 ? '+' : '-'}{dureeLisible(Math.abs(ecartMin) / 60)}</small>}</span>
                      <span className="pj-statut"><EtatPointage shift={shift} />{aVerifier(shift) && <MarqueAVerifier />}</span>
                      {/* Pointage en un geste depuis la liste (iPad du restaurant, compte partagé) */}
                      <span className="pj-geste no-print" onClick={e => e.stopPropagation()}>
                        {canPointShift(shift) && !shift.pointageDebut && <Btn variant="success" onClick={() => pointerArrivee(shift)}>Arrivée</Btn>}
                        {canPointShift(shift) && enPoste && <Btn variant="success" onClick={() => pointerDepart(shift)}>Départ</Btn>}
                      </span>
                    </div>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
