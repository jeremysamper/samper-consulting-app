import { useEffect, useMemo, useState } from 'react';
import { HeartPulse, Plus } from 'lucide-react';
import { Btn, Etat, NavPeriode } from '../../components/ui/index.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { formatJourSemaine, getLundiSemaine, isoDate, parseLocalDate } from '../../utils/dateHelpers.js';
import {
  Encart, EtatVide, decalerJour, dureeLisible, heureFin, hhmm, jourComplet,
  metaStatutRdv, minutes, nomClient,
} from './spaUi.jsx';
import { ACTIF_SPA, minutesSpa } from './serieSpa.js';

// ─────────────────────────────────────────────────────────────────────────────
// Agenda du spa.
//
// Grand écran : planning de la journée, UNE COLONNE PAR PRATICIEN. Chaque
// rendez-vous est un bloc aussi haut que sa durée ; un créneau libre se
// réserve d'un clic, avec l'heure et le praticien déjà remplis. Une ligne
// marque l'heure qu'il est. Les heures se suivent par deux tons, sans trait.
//
// Téléphone (ou vue « Liste ») : la journée en bandes, avec les fenêtres
// libres entre deux soins, ce que la réception cherche au téléphone.
// ─────────────────────────────────────────────────────────────────────────────

// 1 minute = 1,2 px (1 heure = 72 px, créneau de 36 px) à la souris ; 1,5 px au
// doigt, pour un créneau de 45 px, au-dessus de la cible de 44 px (lot 6b).
const PX_MIN_SOURIS = 1.2;
const PX_MIN_DOIGT = 1.5;
const REQUETE_DOIGT = '(pointer: coarse)';
function usePxMin() {
  const lire = () => (typeof window !== 'undefined' && window.matchMedia?.(REQUETE_DOIGT).matches ? PX_MIN_DOIGT : PX_MIN_SOURIS);
  const [px, setPx] = useState(lire);
  useEffect(() => {
    const mq = window.matchMedia?.(REQUETE_DOIGT);
    if (!mq) return undefined;
    const suivre = () => setPx(lire());
    mq.addEventListener?.('change', suivre);
    return () => mq.removeEventListener?.('change', suivre);
  }, []);
  return px;
}
const PAS_CRENEAU = 30;       // créneaux cliquables toutes les 30 min
const SANS_PRATICIEN = '__sans__';

export default function AgendaSpa({
  date, setDate, aujourdhui, maintenant, reservations, clientsParId, praticiens: praticiensConnus,
  status, peutCreer, onNouveau, onOuvrir,
}) {
  const mobile = useIsMobile();
  const [vue, setVue] = useState('planning');
  const [voirAnnules, setVoirAnnules] = useState(false);
  const planning = !mobile && vue === 'planning';

  const semaine = useMemo(() => {
    const lundi = getLundiSemaine(parseLocalDate(date));
    return Array.from({ length: 7 }, (_, i) => isoDate(new Date(lundi.getFullYear(), lundi.getMonth(), lundi.getDate() + i)));
  }, [date]);

  const parJour = useMemo(() => {
    const m = new Map();
    for (const r of reservations) if (ACTIF_SPA(r)) m.set(r.dateRdv, (m.get(r.dateRdv) || 0) + 1);
    return m;
  }, [reservations]);

  const duJour = useMemo(
    () => reservations
      .filter((r) => r.dateRdv === date)
      .sort((a, b) => a.heureDebut.localeCompare(b.heureDebut) || (a.praticien || '').localeCompare(b.praticien || '')),
    [reservations, date]
  );
  const actifs = duJour.filter(ACTIF_SPA);
  const annules = duJour.filter((r) => !ACTIF_SPA(r));
  const estAujourdhui = date === aujourdhui;

  return (
    <div className="spa-agenda">
      <NavPeriode
        titre={<span data-no-translate>{capitaliser(jourComplet(date))}</span>}
        precedent="Jour précédent" suivant="Jour suivant"
        onPrecedent={() => setDate(decalerJour(date, -1))} onSuivant={() => setDate(decalerJour(date, 1))}
        date={date} onDate={setDate} libelleDate="Choisir une date"
        onAujourdhui={estAujourdhui ? null : () => setDate(aujourdhui)}
      >
        {/* Le jour même, la rangée de couleur dit déjà le nombre de soins et le
            temps en cabine : le résumé n'est rendu que pour un autre jour. */}
        {status === 'loading' && !reservations.length && <span className="spa-agenda-resume">Chargement…</span>}
        {status !== 'loading' && !estAujourdhui && (
          <span className="spa-agenda-resume">
            {actifs.length ? (
              <>
                <span data-no-translate>{actifs.length}</span> <span>{actifs.length > 1 ? 'soins' : 'soin'}</span><span>, </span>
                <span data-no-translate>{dureeLisible(minutesSpa(actifs))}</span> <span>en cabine</span>
              </>
            ) : <span>Vous n’avez aucun soin prévu.</span>}
          </span>
        )}
        {!mobile && (
          <div role="group" aria-label="Affichage" className="mots spa-agenda-vue">
            <button type="button" aria-pressed={vue === 'planning'} onClick={() => setVue('planning')}>Planning</button>
            <button type="button" aria-pressed={vue === 'liste'} onClick={() => setVue('liste')}>Liste</button>
          </div>
        )}
      </NavPeriode>

      <div className="spa-semaine" role="group" aria-label="Jours de la semaine">
        {semaine.map((iso) => {
          const n = parJour.get(iso) || 0;
          return (
            <button
              key={iso} type="button"
              aria-pressed={iso === date}
              data-aujourdhui={iso === aujourdhui ? '' : undefined}
              aria-label={`${jourComplet(iso)}, ${n} soin${n > 1 ? 's' : ''}`}
              onClick={() => setDate(iso)}
            >
              <span className="spa-jour"><span>{formatJourSemaine(iso)}</span><b data-no-translate>{Number(iso.slice(8))}</b></span>
              {n > 0 && <span className="spa-jour-soins"><b data-no-translate>{n}</b> <span>{n > 1 ? 'soins' : 'soin'}</span></span>}
            </button>
          );
        })}
      </div>

      {status === 'error' && (
        <div style={{ paddingBlock: 16 }}><Encart ton="danger">Nous n’avons pas pu récupérer l’agenda. Nouvel essai en cours.</Encart></div>
      )}

      {planning ? (
        <Planning
          date={date}
          estAujourdhui={estAujourdhui}
          maintenant={maintenant}
          actifs={actifs}
          praticiensConnus={praticiensConnus}
          clientsParId={clientsParId}
          peutCreer={peutCreer}
          onNouveau={onNouveau}
          onOuvrir={onOuvrir}
        />
      ) : (
        <FilDuJour
          date={date}
          estAujourdhui={estAujourdhui}
          maintenant={maintenant}
          actifs={actifs}
          status={status}
          clientsParId={clientsParId}
          peutCreer={peutCreer}
          onNouveau={onNouveau}
          onOuvrir={onOuvrir}
        />
      )}

      {annules.length > 0 && (
        <div style={{ paddingTop: 12 }}>
          <Btn onClick={() => setVoirAnnules((v) => !v)} aria-expanded={voirAnnules} style={{ marginLeft: -8, marginRight: 0 }}>
            <span>{voirAnnules ? 'Masquer les annulés et absents' : 'Voir les annulés et absents'}</span> <span data-no-translate>({annules.length})</span>
          </Btn>
          {voirAnnules && (
            <div className="bandes" style={{ marginTop: 8 }}>
              {annules.map((r) => <LigneRdv key={r.id} r={r} client={clientsParId.get(r.clientId)} onClick={() => onOuvrir(r)} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Planning par praticien ─────────────────────────────────────────────────
function Planning({ date, estAujourdhui, maintenant, actifs, praticiensConnus, clientsParId, peutCreer, onNouveau, onOuvrir }) {
  // Colonnes : les praticiens du jour, sinon ceux qu'on connaît ; une colonne
  // « À attribuer » pour les rendez-vous sans praticien.
  const colonnes = useMemo(() => {
    const duJour = [...new Set(actifs.map((r) => r.praticien).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
    const base = duJour.length ? duJour : praticiensConnus.slice(0, 4);
    const liste = base.length ? [...base] : [SANS_PRATICIEN];
    if (base.length && actifs.some((r) => !r.praticien)) liste.push(SANS_PRATICIEN);
    return liste;
  }, [actifs, praticiensConnus]);

  const PX_MIN = usePxMin();
  // Amplitude : 9 h - 20 h au minimum, élargie aux soins qui débordent.
  const debut = Math.min(9 * 60, ...actifs.map((r) => Math.floor(minutes(r.heureDebut) / 60) * 60));
  const fin = Math.max(20 * 60, ...actifs.map((r) => Math.ceil((minutes(r.heureDebut) + r.dureeMin) / 60) * 60));
  const hauteur = (fin - debut) * PX_MIN;
  const heures = [];
  for (let m = debut; m < fin; m += 60) heures.push(m);
  const creneaux = [];
  for (let m = debut; m < fin; m += PAS_CRENEAU) creneaux.push(m);
  const ligneMaintenant = estAujourdhui && maintenant >= debut && maintenant <= fin ? (maintenant - debut) * PX_MIN : null;

  return (
    <>
      <div className="spa-planning">
        <div className="spa-planning-grille" style={{ '--colonnes': colonnes.length }}>
          <span aria-hidden="true" />
          {colonnes.map((p) => {
            const siens = actifs.filter((r) => (p === SANS_PRATICIEN ? !r.praticien : r.praticien === p));
            return (
              <div key={p} className="spa-praticien">
                {p === SANS_PRATICIEN
                  ? <b>{colonnes.length === 1 ? 'Planning du jour' : 'À attribuer'}</b>
                  : <b data-no-translate>{p}</b>}
                {siens.length ? (
                  <span><span data-no-translate>{siens.length}</span> <span>{siens.length > 1 ? 'soins' : 'soin'}</span><span>, </span><span data-no-translate>{dureeLisible(minutesSpa(siens))}</span></span>
                ) : <span>Disponible</span>}
              </div>
            );
          })}

          {/* Gouttière des heures */}
          <div className="spa-colonne" style={{ height: hauteur }}>
            {heures.map((m) => (
              <span key={m} className="spa-heure" data-no-translate style={{ top: (m - debut) * PX_MIN + 6 }}>{hhmm(m)}</span>
            ))}
            {ligneMaintenant !== null && (
              <span className="spa-heure spa-heure--maintenant" data-no-translate style={{ top: ligneMaintenant - 9 }}>{hhmm(maintenant)}</span>
            )}
          </div>

          {colonnes.map((p, colonne) => {
            const nomP = p === SANS_PRATICIEN ? '' : p;
            const siens = actifs.filter((r) => (p === SANS_PRATICIEN ? !r.praticien : r.praticien === p));
            return (
              <div key={p} className="spa-colonne" style={{ height: hauteur }}>
                {heures.map((m) => (
                  <span key={m} aria-hidden="true" className="spa-case-heure" style={{ top: (m - debut) * PX_MIN, height: 60 * PX_MIN }} />
                ))}
                {/* Créneaux libres : un bouton par demi-heure, sous les blocs */}
                {peutCreer && creneaux.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="spa-creneau"
                    data-no-translate
                    aria-label={`Réserver à ${hhmm(m)}${nomP ? ` avec ${nomP}` : ''}`}
                    onClick={() => onNouveau({ date, heure: hhmm(m), praticien: nomP })}
                    style={{ top: (m - debut) * PX_MIN, height: PAS_CRENEAU * PX_MIN }}
                  >
                    <span><Plus size={16} strokeWidth={1.75} aria-hidden="true" /> {hhmm(m)}</span>
                  </button>
                ))}
                {siens.map((r) => (
                  <BlocRdv
                    key={r.id}
                    r={r}
                    client={clientsParId.get(r.clientId)}
                    top={(minutes(r.heureDebut) - debut) * PX_MIN}
                    hauteur={Math.max(r.dureeMin * PX_MIN, 30)}
                    onClick={() => onOuvrir(r)}
                  />
                ))}
                {ligneMaintenant !== null && <span aria-hidden="true" className="spa-maintenant" style={{ top: ligneMaintenant }} />}
              </div>
            );
          })}
        </div>
      </div>
      {!actifs.length && (
        <p className="spa-agenda-resume" style={{ margin: 0, paddingTop: 12 }}>
          {peutCreer ? 'Journée libre : touchez un créneau pour réserver.' : 'Journée libre.'}
        </p>
      )}
    </>
  );
}

// Un soin court tient sur une ligne (l'heure et le nom), un soin plus long
// écrit aussi son état, puis le soin et la cabine.
function BlocRdv({ r, client, top, hauteur, onClick }) {
  const m = metaStatutRdv(r.statut);
  const nom = (
    <span className="spa-rdv-nom">
      <span>{nomClient(client)}</span>
      {client?.notesSante && <HeartPulse size={15} strokeWidth={1.75} aria-label="Note santé" />}
    </span>
  );
  return (
    <button
      type="button"
      onClick={onClick}
      className="spa-rdv"
      data-no-translate
      data-court={hauteur < 50 ? '' : undefined}
      aria-label={`${r.heureDebut} à ${heureFin(r.heureDebut, r.dureeMin)}, ${nomClient(client)}, ${r.soinLibelle || 'soin'}, ${m.label}`}
      style={{ top: top + 2, height: hauteur - 4, '--fond': m.fond }}
    >
      {hauteur < 50 ? <><span className="spa-rdv-heure">{r.heureDebut}</span>{nom}</> : (
        <>
          <span className="spa-rdv-heure"><span>{r.heureDebut} à {heureFin(r.heureDebut, r.dureeMin)}</span><span>{m.label}</span></span>
          {nom}
          {hauteur >= 70 && <span className="spa-rdv-detail">{[r.soinLibelle, r.cabine].filter(Boolean).join(', ') || 'Soin à préciser'}</span>}
        </>
      )}
    </button>
  );
}

// ── La journée en bandes (téléphone, vue liste) ────────────────────────────
function FilDuJour({ date, estAujourdhui, maintenant, actifs, status, clientsParId, peutCreer, onNouveau, onOuvrir }) {
  if (!actifs.length) {
    if (status !== 'ready') return null;
    return (
      <EtatVide
        texte={estAujourdhui ? "Vous n’avez aucun soin prévu aujourd’hui." : 'Vous n’avez pas de soin prévu à cette date.'}
        action={peutCreer && (
          <Btn onClick={() => onNouveau({ date })} style={{ marginLeft: -8 }}>
            <Plus size={18} strokeWidth={1.75} aria-hidden="true" /> <span>Réserver un soin</span>
          </Btn>
        )}
      />
    );
  }

  // Les fenêtres libres d'au moins 30 min entre deux soins (tous praticiens
  // confondus : c'est la disponibilité de l'accueil).
  const elements = [];
  let finPrecedente = null;
  for (const r of actifs) {
    const d = minutes(r.heureDebut);
    if (finPrecedente !== null && d - finPrecedente >= 30) elements.push({ libre: true, de: finPrecedente, a: d });
    elements.push({ r });
    finPrecedente = Math.max(finPrecedente ?? 0, d + r.dureeMin);
  }

  return (
    <div className="bandes">
      {elements.map((e) => {
        if (e.libre) {
          return (
            <div key={`libre-${e.de}`} className="spa-ligne">
              <span className="spa-ligne-heure"><span data-no-translate>{hhmm(e.de)}</span></span>
              <span className="spa-ligne-detail"><span>Libre jusqu'à</span> <span data-no-translate>{hhmm(e.a)}</span></span>
              <span className="spa-ligne-fin">
                {peutCreer && (
                  <Btn onClick={() => onNouveau({ date, heure: hhmm(e.de) })} style={{ marginLeft: -8 }}>
                    <Plus size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Réserver</span>
                  </Btn>
                )}
              </span>
            </div>
          );
        }
        const { r } = e;
        const enCours = estAujourdhui && minutes(r.heureDebut) <= maintenant && maintenant < minutes(r.heureDebut) + r.dureeMin;
        return <LigneRdv key={r.id} r={r} client={clientsParId.get(r.clientId)} enCours={enCours} onClick={() => onOuvrir(r)} />;
      })}
    </div>
  );
}

function LigneRdv({ r, client, enCours = false, onClick }) {
  const m = metaStatutRdv(r.statut);
  return (
    <button type="button" className="spa-ligne" data-clos={r.statut === 'annulee' ? '' : undefined} onClick={onClick}>
      <span className="spa-ligne-heure" data-no-translate>
        <span>{r.heureDebut}</span>
        <span>{heureFin(r.heureDebut, r.dureeMin)}</span>
      </span>
      <span className="spa-ligne-corps">
        <span className="spa-ligne-nom">
          <span data-no-translate>{nomClient(client)}</span>
          {client?.notesSante && <HeartPulse size={16} strokeWidth={1.75} aria-label="Note santé" />}
        </span>
        <span className="spa-ligne-detail">
          <span>{r.soinLibelle || 'Soin à préciser'}</span>
          {r.praticien && <span data-no-translate>, {r.praticien}</span>}
          {r.cabine && <span>, {r.cabine}</span>}
        </span>
      </span>
      <span className="spa-ligne-fin"><Etat ton={enCours ? 'success' : m.ton}>{enCours ? 'En cabine' : m.label}</Etat></span>
    </button>
  );
}

const capitaliser = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
