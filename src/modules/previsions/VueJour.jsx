import { useMemo, useState } from 'react';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { Btn, Etat, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { libelleTagAllergene } from '../../utils/allergenes.js';
import { metaStatut, estPresent, SERVICES_AFFICHES, SERVICE_META, serviceAffiche, teintesService } from './statutsReservation.js';
import { useLargeur } from '../caisse/mesures.js';
import { useReservationsJour } from './useReservationsJour.js';
import BandeauNonActualise from './BandeauNonActualise.jsx';
import ReservationDetailModal from './ReservationDetailModal.jsx';
import ReservationForm from './ReservationForm.jsx';
import PlanSalle, { VOLETS_SOUS } from './PlanSalle.jsx';
import { dateResumee } from './SaisieMobile.jsx';
import './reservations.css';

const N = ({ children }) => <span data-no-translate="">{children}</span>;
const couverts = (n) => (n > 1 ? 'couverts' : 'couvert');
const TON_STATUT = { demande: 'warning', arrive: 'success', no_show: 'danger' };

// ── Une réservation du jour ────────────────────────────────
// Dans son cadre, à la couleur du service, comme dans la semaine. L'heure, le
// nom, la tablée, puis ce que la salle doit savoir : l'allergie en rouge avant
// tout. À droite, un seul geste : la confirmer si elle vient du
// site, l'installer si elle est attendue. Le reste des états vit dans sa fiche.
function LigneResa({ resa, onOuvrir, onStatut, onTraiter, canEdit }) {
  const statut = resa.statut || 'confirme';
  const passeport = !!resa.passeport_gourmand;
  const tags = (Array.isArray(resa.reservation_tags) ? resa.reservation_tags : []).filter((t) => t.valeur);
  const allergies = tags.filter((t) => t.type_tag === 'allergene').map((t) => libelleTagAllergene(t.valeur));
  const autres = tags.filter((t) => t.type_tag !== 'allergene').map((t) => String(t.valeur).replace(/_/g, ' '));
  const nb = Number(resa.nb_couverts) || 0;

  let geste = null;
  if (canEdit && statut === 'demande' && onTraiter) geste = <Btn variant="success" onClick={() => onTraiter(resa, 'confirmation')}>Confirmer</Btn>;
  else if (canEdit && statut === 'confirme') geste = <Btn variant="success" onClick={() => onStatut?.(resa, 'arrive')}>Arrivé</Btn>;

  const details = [
    allergies.length > 0 && <span key="al" className="resa-allergie">{allergies.join(', ')}</span>,
    passeport && <span key="pg" className="resa-passeport">Passeport gourmand</span>,
    resa.est_groupe && <span key="gr">Groupe</span>,
    autres.length > 0 && <span key="tg">{autres.join(', ')}</span>,
    resa.notes_libres && <span key="no" data-no-translate="">{resa.notes_libres}</span>,
  ].filter(Boolean);

  return (
    <Rangee
      className="resa-ligne" data-etat={statut} data-passeport={passeport ? '' : undefined}
      avant={<span className="resa-heure" data-no-translate="">{(resa.heure_arrivee || '').slice(0, 5)}</span>}
      titre={<><N>{resa.nom}</N> <span className="resa-nb"><b><N>{nb}</N></b> <span>{couverts(nb)}</span></span></>}
      detail={details.length > 0 && <span className="resa-details">{details}</span>}
      droite={statut !== 'confirme' && !geste ? <Etat ton={TON_STATUT[statut]}>{metaStatut(statut).court}</Etat> : null}
      geste={geste}
      onClick={onOuvrir}
    />
  );
}

// ── Composant principal ────────────────────────────────────
// vueInitiale : « plan » pour l'écran Plan du jour, qui s'ouvre
// sur le plan du jour. retour : le mot du bouton qui en sort.
// onNouvelle : l'état vide propose une réservation ; ailleurs l'écran hôte porte
// déjà « Nouvelle réservation ».
// compact (écran Plan du jour) : au téléphone, la barre bascule
// du plan à ses réservations, et la liste du plan remplace la liste du jour.
export default function VueJour({
  etablissementId, date, onBack = null, retour, onResaUpdated, refreshKey, canEdit = true, onNouvelle = null,
  vueInitiale = 'liste', compact = false, onOuvrirGroupe = null,
}) {
  const {
    resas, loading, error, nonActualise, load, changerStatut, traiter: traiterJour,
  } = useReservationsJour(etablissementId, date, { refreshKey, onChange: onResaUpdated });
  const [selectedResa, setSelectedResa] = useState(null);
  const [editingResa,  setEditingResa]  = useState(null);
  const [vue,          setVue]          = useState(vueInitiale); // 'liste' | 'plan'
  const [volet,        setVolet]        = useState('plan');      // écran étroit : 'plan' | 'liste'
  const [infoPlan,     setInfoPlan]     = useState(null);        // { vide, aPlacer }
  const [racine,       setRacine]       = useState(null);
  const largeur = useLargeur(useMemo(() => ({ current: racine }), [racine]));
  const parVolets = compact && vue === 'plan' && largeur > 0 && largeur < VOLETS_SOUS && !infoPlan?.vide;

  // Une demande refusée ferme la fiche qui la montrait, par identité : une
  // autre fiche ouverte entre-temps reste ouverte.
  async function traiter(resa, evenement) {
    const ok = await traiterJour(resa, evenement);
    if (ok && evenement === 'refus') setSelectedResa((cur) => (cur?.id === resa.id ? null : cur));
  }

  const actives       = resas || [];
  // Un no-show n'est pas un couvert : le trigger l'exclut déjà de
  // previsions_jour, donc de la vue semaine. Le compter ici afficherait 14 au
  // jour et 10 à la semaine pour le même service. Les no-shows restent
  // visibles dans la liste - c'est le total qui les ignore.
  const comptees      = actives.filter((r) => r.statut !== 'no_show');
  const somme = (liste) => liste.reduce((s, r) => s + (r.nb_couverts || 0), 0);
  const totalCouverts = somme(comptees);
  const totalGroupes  = comptees.filter((r) => r.est_groupe).length;
  const attables      = somme(actives.filter((r) => r.statut === 'arrive'));
  const resteAVenir   = somme(actives.filter((r) => r.statut === 'confirme'));
  const serviceEnCours = actives.some((r) => !estPresent(r.statut) || r.statut === 'arrive');

  // Une seule barre : le jour et ses chiffres, puis la liste ou le plan.
  const onglets = parVolets ? (
    <SegmentedTabs
      tabs={[
        { id: 'plan', label: 'Plan' },
        { id: 'liste', label: infoPlan?.aPlacer ? <><span>Liste</span> <N>{`(${infoPlan.aPlacer})`}</N></> : 'Liste' },
      ]}
      active={volet} onChange={setVolet} deroulant={false}
    />
  ) : (
    <SegmentedTabs
      tabs={[{ id: 'liste', label: 'Liste' }, { id: 'plan', label: 'Plan de salle' }]}
      active={vue} onChange={setVue} deroulant={false}
    />
  );
  // Au téléphone, le jour s'écrit court pour tenir à côté des onglets.
  const jour = parVolets && largeur < 560 ? dateResumee(date) : formatDateLongue(date);

  return (
    <div ref={setRacine}>
      <EcranTache
        titre={<span className="resa-jour">{jour}</span>} onRetour={onBack} retour={retour} actions={onglets}
        etat={!loading && actives.length > 0 && (
          <span className="resa-jour-etat">
            <N>{totalCouverts}</N> <span>{couverts(totalCouverts)}</span>
            {totalGroupes > 0 && <>, <N>{totalGroupes}</N> <span>{totalGroupes > 1 ? 'groupes' : 'groupe'}</span></>}
            {serviceEnCours && attables > 0 && <>, <strong><N>{attables}</N> <span>à table</span></strong></>}
            {serviceEnCours && attables > 0 && resteAVenir > 0 && <>, <N>{resteAVenir}</N> <span>{resteAVenir > 1 ? 'attendus' : 'attendu'}</span></>}
          </span>
        )}
      />

      {error && (
        <div className="bandeau-alerte" role="alert">
          <span>{error}</span>
          <Btn onClick={load}>Réessayer</Btn>
        </div>
      )}

      {/* Relecture en échec : la liste affichée reste en place. En vue plan,
          c'est PlanSalle qui porte l'unique bandeau. */}
      {nonActualise && vue !== 'plan' && <BandeauNonActualise onRetry={load} />}

      {loading && <p className="phrase">Chargement…</p>}

      {/* ── Plan de salle ── */}
      {vue === 'plan' && !loading && !error && (
        <PlanSalle
          etablissementId={etablissementId}
          date={date}
          resas={actives}
          canEdit={canEdit}
          onOpenResa={setSelectedResa}
          onOuvrirGroupe={onOuvrirGroupe}
          resasNonActualisees={nonActualise}
          onRelireResas={load}
          onStatut={canEdit ? changerStatut : undefined}
          onTraiter={canEdit ? traiter : undefined}
          onResasModifiees={() => { load(); onResaUpdated?.(); }}
          volet={volet}
          onVolet={parVolets ? setVolet : null}
          onInfo={setInfoPlan}
        />
      )}

      {/* ── État vide ── */}
      {vue === 'liste' && !loading && !error && actives.length === 0 && (
        <div className="bandes">
          <p>
            <span>Vous n’avez pas de réservation pour cette date.</span>
            {onNouvelle && canEdit && <> <Btn onClick={onNouvelle}>Nouvelle réservation</Btn></>}
          </p>
        </div>
      )}

      {/* ── Les réservations, service par service ── */}
      {vue === 'liste' && !loading && SERVICES_AFFICHES.map((svc) => {
        const groupe = actives
          // Le brunch est listé avec le midi : c'est le midi du dimanche.
          .filter((r) => serviceAffiche(r.service) === svc)
          .sort((a, b) => (a.heure_arrivee || '').localeCompare(b.heure_arrivee || ''));
        if (!groupe.length) return null;
        // Même règle que le total du jour : le no-show ne compte pas.
        const sub  = somme(groupe.filter((r) => r.statut !== 'no_show'));
        return (
          <GroupeListe
            key={svc} style={teintesService(svc)}
            titre={<span className="sem-couverts"><b>{SERVICE_META[svc].label}</b><strong><N>{sub}</N></strong> <span>{couverts(sub)}</span></span>}
          >
            <div className="resa-cadres">
              {groupe.map((resa) => (
                <LigneResa
                  key={resa.id} resa={resa} canEdit={canEdit}
                  onStatut={changerStatut} onTraiter={traiter}
                  onOuvrir={() => setSelectedResa(resa)}
                />
              ))}
            </div>
          </GroupeListe>
        );
      })}

      {/* ── Fiche ouverte ──
          onResaUpdated / onSaved relisent sans refermer à l'aveugle : c'est la
          fenêtre qui se ferme elle-même, et seulement si elle est encore
          ouverte. Fermée pendant l'écriture, son écriture aboutit quand même,
          et refermer ici fermerait la fenêtre ouverte entre-temps. Seule
          exception : une fiche rouverte sur la résa que l'on vient d'annuler. */}
      {selectedResa && (
        <ReservationDetailModal
          resa={actives.find((r) => r.id === selectedResa.id) || selectedResa}
          onClose={() => setSelectedResa(null)}
          onEdit={canEdit ? (resa) => { setSelectedResa(null); setEditingResa(resa); } : undefined}
          onStatut={canEdit ? changerStatut : undefined}
          onTraiter={canEdit ? traiter : undefined}
          onResaUpdated={(annuleeId) => {
            if (annuleeId) {
              setSelectedResa((cur) => (cur?.id === annuleeId ? null : cur));
              setEditingResa((cur) => (cur?.id === annuleeId ? null : cur));
            }
            load();
            onResaUpdated?.();
          }}
          onOuvrirGroupe={onOuvrirGroupe}
          canEdit={canEdit}
        />
      )}

      {/* ── Modifier (rôles éditeurs uniquement) ── */}
      {canEdit && editingResa && (
        <ReservationForm
          etablissementId={etablissementId}
          initialResa={editingResa}
          onClose={() => setEditingResa(null)}
          onSaved={() => { load(); onResaUpdated?.(); }}
        />
      )}
    </div>
  );
}
