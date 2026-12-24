import { useState, useEffect } from 'react';
import { Btn, NavPeriode, Panneau } from '../../components/ui/index.jsx';
import { usePrevisionsSemaine } from '../../hooks/usePrevisionsSemaine.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import {
  addDays, formatJourSemaine,
  formatDateCourte, isAujourdhui, isoDate,
} from '../../utils/dateHelpers.js';
import { SERVICE_META, SERVICES_AFFICHES, teintesService } from './statutsReservation.js';
import BandeauNonActualise from './BandeauNonActualise.jsx';
import { libelleTagAllergene } from '../../utils/allergenes.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { maisonFermee } from '../../utils/reglagesMaison.js';
import { servicesExceptionnels } from '../../../supabase/functions/spa-mailer/joursEnLigne.js';
import { useParametresEnLigne } from './reservationEnLigne.js';

// Un jour sans couvert : « Fermé » quand la maison est fermée ce jour-là
// (Réglages > Horaires et fermetures), « Libre » sinon. Un jour ouvert en ligne
// par exception reste « Libre » : les clients peuvent le réserver.
const etatJourVide = (ferme) => (ferme ? 'Fermé' : 'Libre');

// ═══════════════════════════════════════════════════════════════════════════
// Planning de la semaine : les réservations par NOM, service par service.
//
// Il affichait « Midi 24, Soir 40 » : juste pour la cuisine, muet pour la
// salle qui veut savoir QUI vient. Chaque jour montre désormais ses
// réservations dans la case de leur service, chacune dans son cadre, à la
// couleur du service (midi orange, soir bleu). Le brunch est dans la case du
// midi : c'est le midi du dimanche. Un cadre ouvre sa fiche, le jour ouvre la
// vue jour. On lit d'abord le jour et ses couverts, puis le service et les
// siens, puis l'heure, le nom et la tablée, toujours à la même place.
//
// Les sept jours partent d'aujourd'hui (lot 3) : un dimanche, la semaine du
// lundi était presque passée. Les flèches avancent de sept jours. Au doigt,
// chaque réservation est une cible de 44 px (classe touch-target d'app.css).
// ═══════════════════════════════════════════════════════════════════════════

// Début du jour local : premier des sept jours affichés à l'ouverture.
function debutDuJour() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Injection de l'animation skeleton une seule fois dans le DOM
let skeletonStyleInjected = false;
function ensureSkeletonStyle() {
  if (skeletonStyleInjected) return;
  const s = document.createElement('style');
  s.textContent = '@keyframes skeletonPulse{0%,100%{opacity:.35}50%{opacity:.75}}';
  document.head.appendChild(s);
  skeletonStyleInjected = true;
}

function SkeletonRow() {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 12,
      padding: '12px 16px', borderBottom: '1px solid var(--border)',
    }}>
      <div style={{ width: 52, height: 32, borderRadius: 'var(--r)', background: 'var(--border)', animation: 'skeletonPulse 1.4s ease-in-out infinite' }} />
      <div style={{ flex: 1, height: 13, borderRadius: 'var(--r)', background: 'var(--border)', animation: 'skeletonPulse 1.4s ease-in-out infinite 0.1s' }} />
      <div style={{ flex: 1, height: 13, borderRadius: 'var(--r)', background: 'var(--border)', animation: 'skeletonPulse 1.4s ease-in-out infinite 0.2s' }} />
    </div>
  );
}

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

// ── Une réservation dans le planning ─────────────────────────────────────
// Son cadre : l'heure, le nom, la tablée.
function CadreResa({ resa, onOpen }) {
  const demande   = resa.statut === 'demande';
  const noShow    = resa.statut === 'no_show';
  const passeport = !!resa.passeport_gourmand;
  const allergies = (Array.isArray(resa.reservation_tags) ? resa.reservation_tags : [])
    .filter((t) => t.type_tag === 'allergene' && t.valeur)
    .map((t) => libelleTagAllergene(t.valeur));
  const heure = (resa.heure_arrivee || '').slice(0, 5);
  const titre = [
    `${heure} ${resa.nom}, ${pluriel(resa.nb_couverts || 0, 'couvert')}`,
    resa.service === 'brunch' ? 'brunch' : null,
    demande ? 'demande en ligne à confirmer' : null,
    passeport ? 'Passeport gourmand' : null,
    noShow ? 'no-show' : null,
    allergies.length ? `allergies : ${allergies.join(', ')}` : null,
  ].filter(Boolean).join(' ; ');

  return (
    <button
      type="button"
      data-no-translate
      title={titre}
      aria-label={titre}
      onClick={(e) => { e.stopPropagation(); onOpen?.(resa); }}
      className="sem-resa touch-target"
      data-etat={noShow ? 'absent' : demande ? 'demande' : undefined}
      data-passeport={passeport ? '' : undefined}
    >
      <span className="sem-heure">{heure}</span>
      <span className="sem-qui" data-groupe={resa.est_groupe ? '' : undefined}>
        {allergies.length > 0 && <span aria-hidden="true" className="sem-point" />}
        <span>{resa.nom}</span>
      </span>
      <span className="sem-nb">{resa.nb_couverts}</span>
    </button>
  );
}

// Les réservations d'un service pour un jour, dans l'ordre des heures, de
// gauche à droite puis de haut en bas : un samedi à trente tables reste lisible
// sans faire défiler la case.
function ListeService({ resas, onOpen }) {
  if (!resas.length) return null;
  return <div className="sem-liste">{resas.map((r) => <CadreResa key={r.id} resa={r} onOpen={onOpen} />)}</div>;
}

// Couverts d'un service ce jour-là : la cuisine s'en sert.
function couvertsService(jour, svc) {
  return jour[`couverts_${svc}`] || 0;
}

// Les couverts d'un service en grand. Son nom, dans sa couleur, n'est écrit
// qu'au téléphone : ailleurs, la colonne le porte.
function TeteService({ svc = null, n }) {
  return (
    <span className="sem-couverts">
      {svc && <b>{SERVICE_META[svc].label}</b>}
      {n > 0
        ? <><strong data-no-translate="">{n}</strong> <span>{n > 1 ? 'couverts' : 'couvert'}</span></>
        : <span>Aucune réservation</span>}
    </span>
  );
}

// Le jour, sa date, puis ses couverts en grand ; aujourd'hui se dit en toutes lettres.
function TeteJour({ jour, auj, ferme }) {
  const total = jour.total_couverts || 0;
  return (
    <>
      <span className="q-jour">{formatJourSemaine(jour.date_service)} <span>{formatDateCourte(jour.date_service)}</span></span>
      {auj && <span className="sem-auj">Aujourd'hui</span>}
      {total > 0
        ? <span className="sem-total"><strong data-no-translate="">{total}</strong> <span>{total > 1 ? 'couverts' : 'couvert'}</span></span>
        : <span>{etatJourVide(ferme)}</span>}
    </>
  );
}

function Allergenes({ tags, max = 3 }) {
  if (!tags.length) return null;
  return <span className="sem-allergies">{tags.slice(0, max).join(', ')}{tags.length > max ? ` +${tags.length - max}` : ''}</span>;
}

// ── Ordinateur, tablette : une colonne pour les jours, une orange pour le
// midi, une bleue pour le soir ; leurs noms restent en vue au défilement ───
function TeteColonnes({ services }) {
  return (
    <div className="q-tete sem-noms">
      <div>Jour</div>
      {services.map((svc) => <div key={svc} style={teintesService(svc)}>{SERVICE_META[svc].label}</div>)}
    </div>
  );
}

function LigneJour({ jour, services, auj, onDayClick, onOpen, ferme = false }) {
  const tags  = Array.isArray(jour.tags_critiques) ? jour.tags_critiques : [];
  return (
    <div className="q-rang" data-aujourdhui={auj ? '' : undefined}>
      {/* La case entière ouvre la journée : le clic du bouton remonte jusqu'à elle.
          Le bouton, lui, suit le défilement et garde le jour en vue. */}
      <div className="q-case sem-jour" onClick={() => onDayClick(jour.date_service)}>
        <button type="button" className="sem-date" title="Ouvrir la journée">
          <TeteJour jour={jour} auj={auj} ferme={ferme} />
          <Allergenes tags={tags} />
        </button>
      </div>
      {services.map((svc) => {
        const n = couvertsService(jour, svc);
        return (
          <div key={svc} role="group" aria-label={SERVICE_META[svc].label} className="q-case sem-service" style={teintesService(svc)} onClick={() => onDayClick(jour.date_service)}>
            <TeteService n={n} />
            <ListeService resas={jour.resas[svc] || []} onOpen={onOpen} />
          </div>
        );
      })}
    </div>
  );
}

// ── Téléphone : un bandeau par jour, les services l'un sous l'autre ──────
function CarteJour({ jour, services, auj, onDayClick, onOpen, ferme = false }) {
  const tags  = Array.isArray(jour.tags_critiques) ? jour.tags_critiques : [];
  const avecResas = services.filter((svc) => (jour.resas[svc] || []).length > 0);
  return (
    <div className="bandeau sem-telephone" data-aujourdhui={auj ? '' : undefined} style={{ '--pan-haut': '12px' }}>
      <button type="button" className="sem-telephone-tete" onClick={() => onDayClick(jour.date_service)}>
        <TeteJour jour={jour} auj={auj} ferme={ferme} />
      </button>
      <Allergenes tags={tags} max={6} />
      {avecResas.map((svc) => (
        <div key={svc} className="sem-bloc" style={teintesService(svc)}>
          <TeteService svc={svc} n={couvertsService(jour, svc)} />
          <ListeService resas={jour.resas[svc]} onOpen={onOpen} />
        </div>
      ))}
    </div>
  );
}

// ── Composant principal ────────────────────────────────────
export default function VueSemaine({ etablissementId, onDayClick, onOpenResa, refreshKey, onNouvelle = null }) {
  const isMobile = useIsMobile();
  const [dateDebut, setDateDebut] = useState(debutDuJour);
  const { semaine, loading, error, nonActualise, fetchSemaine } = usePrevisionsSemaine(etablissementId);
  const maison = useReglagesMaison(etablissementId);
  const { parametres } = useParametresEnLigne(etablissementId);
  const depuisAujourdhui = isoDate(dateDebut) === isoDate(debutDuJour());

  useEffect(() => { ensureSkeletonStyle(); }, []);

  useEffect(() => {
    fetchSemaine(dateDebut);
  }, [dateDebut, refreshKey, fetchSemaine]);

  const totalSemaine = (semaine || []).reduce((s, j) => s + (j.total_couverts || 0), 0);
  const semaineVide  = semaine !== null && semaine.every((j) => !Object.values(j.resas).some((l) => l.length));
  const services   = SERVICES_AFFICHES;

  return (
    <div style={{ marginTop: 16 }}>

      {/* ── Navigation semaine ── */}
      <NavPeriode
        titre={`${formatDateCourte(dateDebut)} au ${formatDateCourte(addDays(dateDebut, 6))}`}
        precedent="Semaine précédente"
        suivant="Semaine suivante"
        onPrecedent={() => setDateDebut((d) => addDays(d, -7))}
        onSuivant={() => setDateDebut((d) => addDays(d, 7))}
        onAujourdhui={depuisAujourdhui ? null : () => setDateDebut(debutDuJour())}
        style={{ marginBottom: 12 }}
      >
        {/* Masqué pendant un changement de semaine : ce total-là, sans date
            à côté, serait encore celui de la semaine précédente. */}
        {totalSemaine > 0 && !loading && (
          <span style={{ marginLeft: 'auto', fontSize: 'var(--t2)', color: 'var(--text2)' }}>
            <span>{`${totalSemaine} ${totalSemaine > 1 ? 'couverts' : 'couvert'}`}</span> <span>{depuisAujourdhui ? 'sur les sept prochains jours' : 'sur la semaine'}</span>
          </span>
        )}
      </NavPeriode>

      {/* ── Erreur ── */}
      {error && (
        <div style={{
          padding: '10px 0', color: 'var(--danger-text)', fontSize: 'var(--t2)',
          marginBottom: 12, display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', gap: 12,
        }}>
          <span>{error}</span>
          <Btn small variant="danger" onClick={() => fetchSemaine(dateDebut)}>Réessayer</Btn>
        </div>
      )}

      {/* ── Relecture en échec : la semaine affichée reste en place ── */}
      {nonActualise && <BandeauNonActualise onRetry={() => fetchSemaine(dateDebut)} />}

      {/* ── Skeleton (premier chargement uniquement) ── */}
      {loading && semaine === null && (
        <Panneau>
          {[...Array(7)].map((_, i) => <SkeletonRow key={i} />)}
        </Panneau>
      )}

      {/* ── État vide ── */}
      {!loading && semaineVide && (
        <div style={{ textAlign: 'center', padding: '48px 24px' }}>
          <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)', fontFamily: 'var(--font)', marginBottom: 6 }}>
            Aucune réservation cette semaine
          </div>
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)' }}>
            {onNouvelle
              ? <Btn variant="ghost" onClick={onNouvelle} style={{ marginTop: 6 }}>Nouvelle réservation</Btn>
              : 'Les réservations de la semaine apparaîtront ici.'}
          </div>
        </div>
      )}

      {/* ── Planning 7 jours ── */}
      {semaine !== null && !semaineVide && (
        <div className={isMobile ? undefined : 'sem-colonnes'}>
          {!isMobile && <TeteColonnes services={services} />}
          <div className={isMobile ? 'bandeaux' : 'quadrille'}>
            {semaine.map((jour) => {
              const Jour = isMobile ? CarteJour : LigneJour;
              return (
                <Jour
                  key={jour.date_service}
                  jour={jour}
                  services={services}
                  auj={isAujourdhui(jour.date_service)}
                  ferme={maisonFermee(maison.fermetures, jour.date_service) && !servicesExceptionnels(parametres?.ouvertures, jour.date_service).length}
                  onDayClick={onDayClick}
                  onOpen={onOpenResa}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* ── Légende ── */}
      {semaine !== null && !semaineVide && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px', marginTop: 12, fontSize: 'var(--t2)', color: 'var(--text2)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span aria-hidden="true" className="sem-point" />
            allergie signalée
          </span>
          <span className="sem-legende-demande">demande à confirmer</span>
        </div>
      )}
    </div>
  );
}
