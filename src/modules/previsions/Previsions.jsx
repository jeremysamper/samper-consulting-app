import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import RechercheFiches from '../recettes/RechercheFiches.jsx';
import ReservationForm from './ReservationForm.jsx';
import ReservationDetailModal from './ReservationDetailModal.jsx';
import RechercheResas from './RechercheResas.jsx';
import VueSemaine from './VueSemaine.jsx';
import VueJour from './VueJour.jsx';
import PrevisionCouverts from './PrevisionCouverts.jsx';
import DemandesEnLigne from './DemandesEnLigne.jsx';
import { peutGererReservations } from './gardeEnLigne.js';
import ClientsResa from './ClientsResa.jsx';
import { useReservationsJour } from './useReservationsJour.js';
import { useReservations } from '../../hooks/useReservations.js';
import { notify } from '../../components/toast/index.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import { ouvrirGroupe } from '../../services/navigationService.js';
import { getPermissionsForRole } from '../../data/demoData.js';
import { isPageActiveForEtab, peutOuvrirPage } from '../moduleConfig.js';
import { removeStorageKeys } from '../../utils/storage.js';
import { zurichToday } from '../../utils/zurichTime.js';
// Le champ de recherche reprend celui de Cartes & Recettes (.rc-recherche).
import './reservations.css';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';

// Tuile Le rapport (statistiques, lecture seule) : la direction, l'hôte et le
// responsable cuisine (anticipation des couverts). Masqué pour le service, la
// cuisine et le spa, même quand le module leur est ouvert (décision de Jérémy,
// 15.10.2026). La base ne filtre que par établissement : c'est un choix
// d'écran, pas une garde. La liste des rôles est dans rapport/gardeRapport.js.
// Depuis le 14.11.2026 le rapport s'ouvre dans Statistiques (analyse
// « Réservations », pour ces mêmes rôles) : la tuile a quitté cet accueil.

// Plus de mode service ici depuis le 14.11.2026 (décision de Jérémy) : ce
// module met les réservations en place, le service se joue dans la Caisse,
// qui ouvre ses tables sur le plan organisé ici. La clé qui rouvrait le mode
// service d'un iPad rechargé est effacée au montage.
const CLE_MODE_SERVICE = 'sc_resa_mode_service';

// Réglages de la réservation en ligne : la direction (gardeEnLigne.js). Ils
// vivent dans la page des réglages, section 'reservation_en_ligne'.

// ─────────────────────────────────────────────────────────────────────────────
// Depuis le 17.11.2026 (décision de Jérémy), le module s'ouvre sur le planning
// des réservations, avec la barre de Cartes & Recettes en tête : le champ de
// recherche, puis « Nouvelle réservation » (action principale, droit gérer),
// « Plan du jour » et « Clients ». Plus d'accueil à tuiles
// ni de repères du jour. Une recherche montre ses résultats à la place du
// planning ; la vider rend le planning. Plan du jour et Clients restent des
// écrans de tâche : Retour, Échap et le geste retour ramènent au planning.
// ─────────────────────────────────────────────────────────────────────────────

export default function Previsions({ user, etablissement }) {
  const [showForm,     setShowForm]     = useState(false);
  const [selectedDate, setSelectedDate] = useState(null); // null = vue semaine
  const [refreshKey,   setRefreshKey]   = useState(0);
  const [recherche,     setRecherche]     = useState('');
  const [resaTrouvee,   setResaTrouvee]   = useState(null);
  const [resaEnEdition, setResaEnEdition] = useState(null);
  useEffect(() => { removeStorageKeys([CLE_MODE_SERVICE]); }, []);
  // Relance la recherche après une modification : sans ça, la liste continue
  // d'afficher la version d'avant la modification qu'on vient de faire.
  const [rechercheKey,  setRechercheKey]  = useState(0);
  const bumpRecherche = () => {
    setRechercheKey((k) => k + 1);
    setRefreshKey((k) => k + 1);
  };

  // Écran du parcours : le planning à l'arrivée, puis un écran par tâche.
  // Aucun écran n'est repris à l'ouverture suivante.
  const { ecran, setEcran, retourAccueil } = useEcranModule('reservations');

  // Fiche ouverte depuis la recherche : statuts et demandes en ligne passent
  // par la même source que la vue jour (le jour de la réservation trouvée),
  // sinon la fiche affiche « Demande en ligne à confirmer » sans bouton.
  const jourTrouvee = useReservationsJour(etablissement?.id, resaTrouvee?.date_service || null, { onChange: bumpRecherche });
  async function traiterTrouvee(resa, evenement) {
    const ok = await jourTrouvee.traiter(resa, evenement);
    if (ok && evenement === 'refus') setResaTrouvee((cur) => (cur?.id === resa.id ? null : cur));
  }

  // Pas de liste de rôles ici : l'accès au module se règle personne par
  // personne dans Rôles & accès, et LegacyModuleHost l'applique déjà. Une
  // liste en dur refusait un cuisinier à qui l'on avait ouvert le module.

  const etabId         = etablissement?.id;
  // Créer / modifier / annuler des réservations : droit « gérer » du module
  // (Rôles & accès, case « Modifier » ; défaut consultant/patron/resp_cuisine/hôte).
  const canEdit        = peutGererReservations(user?.role);
  // Raccourci « Ouvrir le groupe » d'une réservation de groupe : seulement pour
  // qui peut ouvrir le module Groupes, sinon il mènerait à un accès refusé.
  const ouvrirSonGroupe = isPageActiveForEtab(etablissement, 'groupes') && peutOuvrirPage('groupes', user, getPermissionsForRole(user?.role))
    ? (resa) => ouvrirGroupe(resa.groupe_evenement_id, resa.date_service) : null;

  const surPlanning = ecran === ECRAN_ACCUEIL;
  const aujourdhui = zurichToday();

  // Échap sur un écran de tâche ramène au planning (useEcranModule), sauf
  // quand le module a quelque chose d'ouvert par-dessus : une fenêtre s'en
  // charge elle-même, le formulaire plein écran du téléphone se reconnaît à sa
  // couche de retour (useBackLayer, en tête de l'historique). Phase de
  // capture : passe avant useEcranModule, qui laisse la main à un Échap déjà
  // traité.
  const pageActive = usePageActive();
  useEffect(() => {
    if (!pageActive || surPlanning) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const calque = window.history.state?.layer;
      if (calque && calque !== 'reservations-ecran') e.preventDefault();
    };
    document.addEventListener('keydown', echap, true);
    return () => document.removeEventListener('keydown', echap, true);
  }, [surPlanning, pageActive]);

  // Fait relire les vues (semaine ou jour, via refreshKey) et rien d'autre : le
  // formulaire se ferme lui-même s'il est encore ouvert. Le fermer ici cassait
  // « + Saisir une autre » et, après une fermeture en cours d'enregistrement,
  // fermait le formulaire rouvert entre-temps.
  function handleSaved() {
    setRefreshKey((k) => k + 1);
  }

  // Un jour choisi ailleurs (demande en ligne, résultat de recherche) s'ouvre
  // dans le planning.
  function allerAuJour(date) {
    setRecherche('');
    setSelectedDate(date);
  }

  // Réservation demandée par une autre page (accueil de l'espace Salle) : son
  // jour s'ouvre dans le planning, sa fiche par-dessus, relue en entier.
  const { findById } = useReservations(etablissement?.id);
  const servirDemande = useCallback(async (d) => {
    if (!d?.resaId) return;
    const { data, error } = await findById(d.resaId);
    if (error) { notify(error, 'error'); return; }
    setRecherche('');
    setSelectedDate(data.date_service);
    setResaTrouvee(data);
  }, [findById]);
  useDemandeEcran('previsions', servirDemande);

  const enRecherche = recherche.trim() !== '';

  return (
    <section style={{ position: 'relative', minHeight: '100%' }}>
      {/* Bannière si pas d'établissement */}
      {!etabId && (
        <p className="phrase" data-ton="warning" role="alert">
          Choisissez un établissement avant de saisir des réservations.
        </p>
      )}

      {/* ── La barre : le champ d'abord, puis les écrans du module et l'action
             principale au bout (à côté du champ au téléphone). Le conteneur ne porte que la barre : les vues
             et leurs fenêtres fixes restent hors de lui. ── */}
      {etabId && surPlanning && (
        <div className="resa-page no-print">
          <div className="resa-tete">
            <RechercheFiches value={recherche} onChange={setRecherche} placeholder="Nom ou téléphone" />
            <div className="module-actions resa-actions">
              <Btn data-tuto="resa-plan" onClick={() => setEcran('plan')} title="Le jour d’aujourd’hui sur le plan de salle">Plan du jour</Btn>
              <Btn data-tuto="resa-clients" onClick={() => setEcran('clients')}>Clients</Btn>
              {/* Réservation en ligne, plan de salle : Réglages > Réservations
                  (plan 15, lot 2), pour la direction. */}
              <BoutonRegler section="reservation_en_ligne" user={user} etablissement={etablissement} />
              {canEdit && <Btn variant="primary" className="resa-principal" onClick={() => setShowForm(true)}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Nouvelle réservation</span></Btn>}
            </div>
          </div>
        </div>
      )}

      {etabId && ecran === 'clients' && <EcranTache titre="Clients" onRetour={retourAccueil} />}

      {/* ── Le planning : la semaine, puis le jour ; les demandes venues du
             site en tête, pour qui peut les traiter. Une recherche montre ses
             résultats à la place. « Nouvelle réservation » vit dans la barre :
             les vues ne rendent pas la leur. ── */}
      {etabId && surPlanning && (
        <>
          {canEdit && (
            <DemandesEnLigne
              etablissementId={etabId}
              refreshKey={refreshKey}
              onTraitee={() => setRefreshKey((k) => k + 1)}
              onAllerAuJour={allerAuJour}
            />
          )}
          {enRecherche && (
            <RechercheResas
              etablissementId={etabId}
              terme={recherche}
              refreshKey={rechercheKey}
              onOuvrir={setResaTrouvee}
              onAllerAuJour={allerAuJour}
            />
          )}
          {!enRecherche && !selectedDate && (
            <VueSemaine
              etablissementId={etabId}
              onDayClick={setSelectedDate}
              onOpenResa={setResaTrouvee}
              refreshKey={refreshKey}
            />
          )}
          {/* Prévision des couverts des 7 prochains jours, sous le planning :
              elle accompagne les réservations, elle ne les remplace pas. */}
          {!enRecherche && !selectedDate && (
            <PrevisionCouverts etablissement={etablissement} refreshKey={refreshKey} />
          )}
          {!enRecherche && selectedDate && (
            <div className="resa-un-jour">
              <VueJour
                etablissementId={etabId}
                date={selectedDate}
                onBack={() => setSelectedDate(null)}
                retour="Retour à la semaine"
                onResaUpdated={() => setRefreshKey((k) => k + 1)}
                refreshKey={refreshKey}
                canEdit={canEdit}
                onOuvrirGroupe={ouvrirSonGroupe}
              />
            </div>
          )}
        </>
      )}

      {/* ── Plan du jour : le jour d'aujourd'hui, ouvert sur
             le plan, pour poser chaque réservation sur sa table. ── */}
      {etabId && ecran === 'plan' && (
        <VueJour
          etablissementId={etabId}
          date={aujourdhui}
          vueInitiale="plan"
          compact
          onBack={retourAccueil}
          onResaUpdated={() => setRefreshKey((k) => k + 1)}
          refreshKey={refreshKey}
          canEdit={canEdit}
          onOuvrirGroupe={ouvrirSonGroupe}
          onNouvelle={canEdit && etabId ? () => setShowForm(true) : null}
        />
      )}

      {etabId && ecran === 'clients' && (
        <ClientsResa etablissementId={etabId} canEdit={canEdit} peutEffacer={['consultant', 'patron'].includes(user?.role)} refreshKey={refreshKey} />
      )}

      {/* État vide si pas d'établissement */}
      {!etabId && (
        <div style={{
          marginTop: 48, display: 'flex', flexDirection: 'column',
          alignItems: 'center', gap: 12, textAlign: 'center',
        }}>
          <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)', fontFamily: 'var(--font)' }}>
            Sélectionnez un établissement
          </div>
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', maxWidth: 300, lineHeight: 1.6 }}>
            Choisissez un établissement pour voir la semaine.
          </div>
        </div>
      )}

      {canEdit && showForm && etabId && (
        <ReservationForm
          etablissementId={etabId}
          // Pré-remplie sur le jour consulté : quand on regarde samedi, le
          // formulaire ne doit pas s'ouvrir sur aujourd'hui.
          initialDate={(surPlanning && !enRecherche && selectedDate) || undefined}
          onClose={() => setShowForm(false)}
          onSaved={handleSaved}
        />
      )}

      {/* Fiche ouverte depuis un résultat de recherche ou un nom de la
          semaine. Modifiable : décaler une résa qu'on vient de retrouver au
          téléphone est précisément ce pour quoi on l'a cherchée. */}
      {resaTrouvee && (
        <ReservationDetailModal
          resa={jourTrouvee.resas?.find((r) => r.id === resaTrouvee.id) || resaTrouvee}
          canEdit={canEdit}
          onOuvrirGroupe={ouvrirSonGroupe}
          onStatut={canEdit ? jourTrouvee.changerStatut : undefined}
          onTraiter={canEdit ? traiterTrouvee : undefined}
          onEdit={canEdit ? (r) => { setResaTrouvee(null); setResaEnEdition(r); } : undefined}
          onClose={() => setResaTrouvee(null)}
          onResaUpdated={() => { setResaTrouvee(null); bumpRecherche(); }}
        />
      )}

      {canEdit && resaEnEdition && etabId && (
        <ReservationForm
          etablissementId={etabId}
          initialResa={resaEnEdition}
          onClose={() => setResaEnEdition(null)}
          onSaved={() => { setResaEnEdition(null); bumpRecherche(); }}
        />
      )}
    </section>
  );
}
