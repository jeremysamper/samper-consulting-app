import React from 'react';
import { Download } from 'lucide-react';
import { ajouterJours, formatDuree, heuresSegment, typeHoraire } from './planningModeles.js';
import { jourLong, libellePeriode } from './planningExport.js';
import { formatSolde, heuresFaites } from './soldesHeures.js';
import { Btn, NavPeriode } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import MesConges from './MesConges.jsx';
import { EtatPublicationEmploye, MarqueChangement } from './PublicationSemaine.jsx';
import { aVerifier, heuresPointees } from './pointageRegles.js';
import { sansHorairePrevu } from './prevuPointe.js';
import { LignePointe } from './PrevuPointe.jsx';
import { PhraseAVerifier } from './PointageAVerifier.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Mon planning : ce qu'un employé veut savoir en ouvrant le module. Quand est
// mon prochain service, quels jours je travaille cette semaine, combien
// d'heures. Une semaine à la fois, un jour par ligne, sans grille.
//
// conges (lot L5) : { lignes, demander, retirer } pour demander un congé et
// suivre ses demandes (MesConges.jsx) ; null sans la table des absences.
//
// publication (lot C de l'audit) : (lundi) => etatEmploye, ou null sans la
// table des publications. Rien tant que la maison n'a jamais publié ; ensuite
// « Horaire provisoire » ou « Publié le … » sous la semaine, et la marque
// d'un horaire changé depuis la publication.
//
// Prévu et pointé : l'horaire prévu sur le fond de son service, ce qui a été
// pointé à côté, sans fond (LignePointe). Le total de la semaine dit les deux.
//
// Pointage à vérifier (lot D) : une phrase sous l'horaire de la personne ;
// son solde compte alors l'horaire prévu (soldesHeures.js).
// ─────────────────────────────────────────────────────────────────────────────

const parHeure = (a, b) => (a.debut || '').localeCompare(b.debut || '');

// Durée pointée, écrite après les heures ; rien sans départ.
const dureePointee = (x) => {
  const h = heuresPointees(x);
  return h ? formatDuree(h) : null;
};

const quand = (date, aujourdhui) => {
  if (date === aujourdhui) return 'aujourd\'hui';
  if (date === ajouterJours(aujourdhui, 1)) return 'demain';
  return jourLong(date).toLowerCase();
};

export default function MonPlanning({ userId, shifts, horairesCouvrent = null, assurerHoraires = null, absenceDe, semaineInitiale, aujourdhui, maintenant, solde, onExporter, echanges = null, nomDe = () => '', conges = null, publication = null }) {
  // Échanges de services (lot C2) : sans la migration, echanges.statut vaut
  // 'absent' et rien ne change à l'écran.
  const avecEchanges = echanges?.statut === 'pret';
  const ouverts = avecEchanges ? echanges.echanges : [];
  const parShift = new Map(ouverts.map((e) => [e.shift_id, e]));
  const shiftParId = new Map(shifts.map((x) => [x.id, x]));
  const aReprendre = ouverts.filter((e) => e.demandeur !== userId && (e.statut === 'propose' || e.repreneur === userId))
    .map((e) => ({ e, x: shiftParId.get(e.shift_id) })).filter(({ x }) => x && x.date >= aujourdhui);
  const [enCours, setEnCours] = React.useState(null);
  const agir = async (cle, action, succes) => {
    setEnCours(cle);
    const err = await action();
    setEnCours(null);
    notify(err || succes, err ? 'error' : 'success');
  };
  // Lot E de l'audit : la semaine demandée est lue avant d'être montrée
  // (lecture des horaires par fenêtre, useHorairesPlanning.js) ; la semaine
  // d'avant reste à l'écran en attendant.
  const [semaineDemandee, setSemaine] = React.useState(semaineInitiale);
  React.useEffect(() => { if (assurerHoraires) assurerHoraires(semaineDemandee); }, [semaineDemandee, assurerHoraires]);
  const lue = !horairesCouvrent || horairesCouvrent(semaineDemandee);
  const [semaineVue, setSemaineVue] = React.useState(semaineDemandee);
  if (lue && semaineVue !== semaineDemandee) setSemaineVue(semaineDemandee);
  const semaine = lue ? semaineDemandee : semaineVue;
  const mesShifts = shifts.filter(s => s.userId === userId);
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(semaine, i));
  const deLaSemaine = mesShifts.filter(s => s.date >= jours[0] && s.date <= jours[6]);
  const totalSemaine = deLaSemaine.reduce((t, s) => t + heuresSegment(s), 0);
  const pointeesSemaine = heuresFaites(deLaSemaine);
  const etatPublication = publication ? publication(semaine) : null;
  const marques = etatPublication?.marques || null;

  // Prochain service : le premier qui n'est pas encore terminé.
  const prochain = mesShifts
    .filter(s => s.date > aujourdhui || (s.date === aujourdhui && (s.fin || '') > maintenant))
    .sort((a, b) => a.date.localeCompare(b.date) || parHeure(a, b))[0] || null;

  return (
    <div className="mh">
      <div className="paire">
        <section className="bandeau">
          {prochain ? (
            <>
              <h3>Prochain service</h3>
              <div className="mh-quand">
                {quand(prochain.date, aujourdhui).replace(/^./, c => c.toUpperCase())}, {typeHoraire(prochain.typeShift).label.toLowerCase()}
              </div>
              <div className="mh-heures">{prochain.debut} à {prochain.fin}{prochain.pause ? `, pause ${prochain.pause} min` : ''}</div>
            </>
          ) : (
            <div className="mh-quand">Vous n’avez aucun service prévu pour l’instant.</div>
          )}
        </section>

        {solde && <LigneSolde solde={solde} />}

        {aReprendre.length > 0 && (
          <section className="bandeau" data-echanges-a-reprendre="">
            <h3 className="mh-titre">Services à reprendre</h3>
            <div className="mh-liste">
              {aReprendre.map(({ e, x }) => (
                <div key={e.id}>
                  <span style={{ minWidth: 0, flex: '1 1 220px' }}>
                    {e.repreneur === userId
                      ? <>Vous reprenez le service de <span data-no-translate>{nomDe(e.demandeur)}</span>, {jourLong(x.date).toLowerCase()} de <span data-no-translate>{x.debut} à {x.fin}</span>. La personne qui gère le planning doit encore valider.</>
                      : <><span data-no-translate>{nomDe(e.demandeur)}</span> propose son service du {jourLong(x.date).toLowerCase()}, de <span data-no-translate>{x.debut} à {x.fin}</span>.</>}
                  </span>
                  {e.repreneur === userId
                    ? <Btn small disabled={enCours === e.id} onClick={() => agir(e.id, () => echanges.retirer(e.id), 'La reprise a été annulée.')}>Me retirer</Btn>
                    : <Btn small disabled={enCours === e.id} onClick={() => agir(e.id, () => echanges.reprendre(e.id), 'Demande envoyée. La personne qui gère le planning va valider.')}>Reprendre ce service</Btn>}
                </div>
              ))}
            </div>
          </section>
        )}

        {conges && (
          <MesConges userId={userId} aujourdhui={aujourdhui} lignes={conges.lignes} onDemander={conges.demander} onRetirer={conges.retirer} />
        )}
      </div>

      <section className="mh-semaine">
        <NavPeriode
          titre={<>Semaine {libellePeriode(jours[0], jours[6]).replace(` ${aujourdhui.slice(0, 4)}`, '')}</>}
          precedent="Semaine précédente"
          suivant="Semaine suivante"
          onPrecedent={() => setSemaine(x => ajouterJours(x, -7))}
          onSuivant={() => setSemaine(x => ajouterJours(x, 7))}
          onAujourdhui={semaine !== semaineInitiale ? () => setSemaine(semaineInitiale) : null}
          aujourdhui="Revenir à cette semaine"
        />
        <div className="mh-doux">
          <span>{totalSemaine ? `${formatDuree(totalSemaine)} prévues` : 'Vous n’avez aucun horaire.'}</span>
          {pointeesSemaine > 0 && <span data-semaine-pointee=""><span data-no-translate>{formatDuree(pointeesSemaine)}</span> <span>pointées</span></span>}
          <EtatPublicationEmploye etat={etatPublication} />
          {onExporter && (
            <Btn small ariaLabel="Télécharger mon planning" onClick={() => onExporter(semaine)} style={{ marginLeft: 'auto', fontSize: 'var(--t2)' }}>
              <Download size={18} strokeWidth={1.75} aria-hidden="true" />Télécharger
            </Btn>
          )}
        </div>

        <div className="mh-jours">
          {jours.map(d => {
            const duJour = mesShifts.filter(x => x.date === d).sort(parHeure);
            const abs = absenceDe ? absenceDe(userId, d) : null;
            const estAujourdhui = d === aujourdhui;
            return (
              <div key={d} className="mh-jour" data-aujourdhui={estAujourdhui ? '' : undefined}>
                <div className="mh-nom"><span>{jourLong(d)}{estAujourdhui ? ', aujourd\'hui' : ''}</span></div>
                <div>
                  {abs && <div style={{ color: 'var(--warning-text)', fontWeight: 'var(--g2)' }}>{abs}</div>}
                  {duJour.length === 0 && !abs && <div>Repos</div>}
                  {duJour.map(x => {
                    const t = typeHoraire(x.typeShift);
                    return (
                      <div key={x.id} className="mh-horaire" style={{ '--bloc': t.bloc, '--teinte': t.teinte }}>
                        {sansHorairePrevu(x)
                          ? <span className="mh-prevu">Hors planning</span>
                          : (
                            <span className="mh-prevu">
                              <span className="mh-service">{x.debut} à {x.fin}</span>
                              <span><span className="pg-type">{t.label}</span>, <span data-no-translate>{formatDuree(heuresSegment(x))}</span></span>
                            </span>
                          )}
                        <LignePointe shift={x} duree={dureePointee(x)} dejaDit />
                        {avecEchanges && x.date >= aujourdhui && (() => {
                          const e = parShift.get(x.id);
                          if (!e) return <Btn small className="mh-geste" disabled={enCours === x.id} onClick={() => agir(x.id, () => echanges.proposer(x.id), "Service proposé à l’équipe. Vous restez au planning jusqu’à la validation.")}>Proposer l'échange</Btn>;
                          return (
                            <span className="mh-ligne">
                              {e.statut === 'repris'
                                ? <><span data-no-translate>{nomDe(e.repreneur)}</span> reprend ce service, en attente de validation.</>
                                : "Proposé à l’équipe."}
                              {' '}<Btn small disabled={enCours === e.id} onClick={() => agir(e.id, () => echanges.retirer(e.id), 'L’échange a été annulé.')}>Annuler l’échange</Btn>
                            </span>
                          );
                        })()}
                        {marques?.get(x.id) && <span className="mh-ligne"><MarqueChangement type={marques.get(x.id)} /></span>}
                        {aVerifier(x) && <span className="mh-ligne"><PhraseAVerifier /></span>}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// Solde du mois (du 1er à hier) et retards, en une ligne. Nombres et mots dans
// des nœuds séparés : les libellés restent des entrées du glossaire.
function LigneSolde({ solde }) {
  const { retards } = solde;
  return (
    <section className="bandeau" data-solde="">
      <h3>{solde.periode.complet ? 'Solde du mois dernier' : 'Solde du mois, à hier'}</h3>
      <div className="mh-quand" style={solde.avecContrat && solde.solde < 0 ? { color: 'var(--warning-text)' } : undefined}>
        {solde.avecContrat ? formatSolde(solde.solde) : <span>Pas de contrat</span>}
      </div>
      <div className="mh-doux">
        {retards.nombre > 0
          ? <span><span data-no-translate>{retards.nombre}</span> <span>{retards.nombre > 1 ? 'retards' : 'retard'}</span>, <span data-no-translate>{retards.minutes}</span> <span>min</span></span>
          : <span>Vous n’avez aucun retard.</span>}
        {/* Horaires passés sans pointage complet : comptés sur leurs heures
            prévues (soldesHeures.js), et dits comme tels. */}
        {solde.avecContrat && solde.horairesNonPointes > 0 && (
          <span data-solde-prevues="">
            <span>Heures prévues, non pointées</span> <span data-no-translate>{formatDuree(solde.heuresPrevuesNonPointees)}</span>
          </span>
        )}
      </div>
    </section>
  );
}
