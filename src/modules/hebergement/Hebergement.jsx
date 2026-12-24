import React from 'react';
import { BedDouble, BookOpen, CalendarRange, Croissant, DoorOpen, LayoutDashboard, LogIn, LogOut, Plus, Receipt, Users } from 'lucide-react';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import OngletsHotel from './OngletsHotel.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import { Btn } from '../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { notify } from '../../components/toast/index.js';
import { canManageModule, getPermissionsForRole } from '../../data/demoData.js';
import { isModuleActiveForEtab, isPageActiveForEtab, peutOuvrirPage } from '../moduleConfig.js';
import { jourAbrege, zurichAjouterJours, zurichToday } from '../../utils/zurichTime.js';
import { navigateToPage } from '../../services/navigationService.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import {
  aVenir, arriveesDu, couvertsPetitDejeuner, departsDu, enMaison, libelleGroupe, libelleReservation, totauxNote, trierChambres,
  useChambres, useDemandes, useForfaits, useGroupesLegers, useHotes, useLignesSejour, useOccupants, useReglagesHotel, useResaClients, useReservationsLegeres,
  useActivites, useInscriptions, useJournalChambres, useOrdresTravail, useSejourLiens, useSejours, useSpaClients, useTarifs,
  ageAu, useVigilanceLectures, useVigilances, useControles,
} from './hotelData.js';
import VigilanceForm, { LeverVigilance } from '../../components/vigilance/VigilanceForm.jsx';
import { personnesDuSejour, vigilancesDuSejour, vigilancesParChambre } from '../../components/vigilance/vigilances.js';
import { aTraiter, compteurs, demandesPressantes, dimensionsDesChambres, journee, ordresPressants } from './cockpit.js';
import CockpitAujourdhui from './CockpitAujourdhui.jsx';
import GrilleChambres from './GrilleChambres.jsx';
import FicheChambre from './FicheChambre.jsx';
import { LigneSejour, Liste, PageHotel, Vide, enNombre, h } from './hotelUi.jsx';
import SejourForm from './SejourForm.jsx';
import SejourGroupeForm from './SejourGroupeForm.jsx';
import SejourFiche from './SejourFiche.jsx';
import HotesGestion, { HoteForm } from './HotesGestion.jsx';
import SejourNote from './SejourNote.jsx';
import SejourOccupants from './SejourOccupants.jsx';
import { estDirectionHotel } from './gardesHotel.js';
import RegistreMois from './RegistreMois.jsx';
import { etatRegistre } from './serieHotel.js';
import TicketsAPorter, { useTicketsAPorter } from './TicketsAPorter.jsx';
import PlanOccupation from './PlanOccupation.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Hébergement (branche Hôtel, lot H0) : l'accueil à tuiles du socle des
// parcours, un écran par tâche. Arrivées, départs et en maison sont les listes
// du jour (date de Zurich) ; « Nouveau séjour » ouvre la fenêtre de saisie ;
// « Chambres » (consultant et patron) tient la liste des chambres.
//
// Droits : toute l'équipe qui a le module lit ; les gestes (créer, modifier,
// affecter, check-in, check-out, annuler) demandent la case « Modifier »
// d'Hébergement, que la base vérifie de même (user_peut_gerer).
// ─────────────────────────────────────────────────────────────────────────────

const TITRES = {
  aujourdhui: 'Aujourd\'hui',
  arrivees: 'Arrivées du jour',
  departs: 'Départs du jour',
  en_maison: 'En maison',
  chambres: 'Chambres',
  hotes: 'Hôtes',
  tarifs: 'Tarifs et taxes',
  registre: 'Registre et statistiques',
  tickets: 'Tickets à porter',
  plan: 'Plan d\'occupation',
};

const SANS_LIGNES = [];

// Date de Zurich et instant présent, relus chaque minute : un écran ouvert à
// minuit change de jour, une demande passe en retard sans recharger.
function useAujourdhui() {
  const [moment, setMoment] = React.useState(() => ({ jour: zurichToday(), maintenantIso: new Date().toISOString() }));
  React.useEffect(() => {
    const id = setInterval(() => setMoment({ jour: zurichToday(), maintenantIso: new Date().toISOString() }), 60000);
    return () => clearInterval(id);
  }, []);
  return moment;
}

export default function Hebergement({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const peutGerer = canManageModule(role, 'hebergement');
  const direction = estDirectionHotel(role);
  const { jour: aujourdhui, maintenantIso } = useAujourdhui();

  const chambres = useChambres(etabId);
  const sejours = useSejours(etabId);
  // Lot H3 : le fichier des hôtes et les fichiers voisins (restaurant, spa) ;
  // lot H2 : les demandes, pour l'historique d'un hôte.
  const hotes = useHotes(etabId);
  const resaClients = useResaClients(etabId);
  const spaClients = useSpaClients(etabId);
  const demandes = useDemandes(etabId);
  const peutSupprimerHote = role === 'consultant';
  // Lot H4 : tarifs et réglages (lus par l'équipe), note de séjour et
  // personnes hébergées (lus avec le droit Modifier : la base refuse le reste).
  const tarifs = useTarifs(etabId);
  const reglages = useReglagesHotel(etabId);
  const occupants = useOccupants(etabId, { actif: peutGerer });
  const lignes = useLignesSejour(etabId, { actif: peutGerer });
  const reglage = reglages.rows[0] || null;
  // Lot 05 du panel : les tickets de la Caisse payés sur la chambre, sans note.
  const avecCaisse = peutGerer && isModuleActiveForEtab(etablissement, 'caisse');
  const ticketsAPorter = useTicketsAPorter(etabId, { actif: avecCaisse });
  // Lot H5 : les forfaits, pour le choix sur le séjour.
  const forfaits = useForfaits(etabId);
  // Lot 6b : les activités des prochains jours, pour inscrire un séjour en un
  // toucher depuis sa fiche (si la maison a le module et la personne y a droit).
  const avecActivites = isPageActiveForEtab(etablissement, 'activites') && peutOuvrirPage('activites', user, getPermissionsForRole(role));
  const activites = useActivites(etabId, { actif: avecActivites });
  const inscriptions = useInscriptions(etabId, { actif: avecActivites });
  // Lot H7 : réservations de table et groupes reliés au séjour.
  const liens = useSejourLiens(etabId);
  const reservations = useReservationsLegeres(etabId);
  const groupes = useGroupesLegers(etabId);
  const restaurantDe = (s) => {
    if (!s) return null;
    const mesLiens = liens.rows.filter((l) => l.sejourId === s.id).map((l) => {
      const cible = l.type === 'groupe' ? groupes.rows.find((g) => g.id === l.cibleId) : reservations.rows.find((r) => r.id === l.cibleId);
      return { ...l, libelle: cible ? (l.type === 'groupe' ? libelleGroupe(cible) : libelleReservation(cible)) : l.cibleId };
    });
    const dejaLies = new Set(mesLiens.map((l) => l.cibleId));
    // Lot 14 du panel : les autres séjours reliés au même groupe.
    const groupesDuSejour = new Set(mesLiens.filter((l) => l.type === 'groupe').map((l) => l.cibleId));
    const idsFreres = new Set(liens.rows.filter((l) => l.type === 'groupe' && groupesDuSejour.has(l.cibleId) && l.sejourId !== s.id).map((l) => l.sejourId));
    const numeroDe = (x) => chambres.rows.find((c) => c.id === x.chambreId)?.numero ?? null;
    const freres = sejours.rows.filter((x) => idsFreres.has(x.id) && x.statut !== 'annule')
      .map((x) => ({ sejour: x, numero: numeroDe(x) }))
      .sort((a, b) => (a.numero == null) - (b.numero == null)
        || String(a.numero ?? '').localeCompare(String(b.numero ?? ''), 'fr', { numeric: true })
        || String(a.sejour.nomHote).localeCompare(String(b.sejour.nomHote), 'fr'));
    const autour = (d) => d >= s.arrivee && d <= s.depart;
    return {
      liens: mesLiens,
      freres,
      reservations: reservations.rows.filter((r) => !dejaLies.has(r.id) && autour(r.dateService) && r.statut !== 'annulee').slice(0, 100).map((r) => ({ id: r.id, libelle: libelleReservation(r) })),
      groupes: groupes.rows.filter((g) => !dejaLies.has(g.id) && !g.annule && autour(g.dateEvenement)).slice(0, 100).map((g) => ({ id: g.id, libelle: libelleGroupe(g) })),
      onLier: async (type, cibleId) => { const r = await liens.inserer({ sejour_id: s.id, type, cible_id: cibleId }); if (r.error) notify(r.error, 'error'); else notify(type === 'groupe' ? 'Groupe relié au séjour.' : 'Réservation reliée au séjour.', 'success'); },
      onDetacher: async (l) => { const r = await liens.supprimer(l.id); if (r.error) notify(r.error, 'error'); else notify('Le lien a été retiré.', 'success'); },
    };
  };

  // Cockpit (lot 2 de la refonte Hôtel) : la technique et les demandes ne
  // sont lues et montrées que si la maison a ouvert leur module ; la flèche
  // d'une carte ne mène qu'à une page que la personne peut ouvrir.
  const avecTechnique = isPageActiveForEtab(etablissement, 'technique');
  const avecDemandes = isPageActiveForEtab(etablissement, 'demandes');
  const ordres = useOrdresTravail(etabId, { actif: avecTechnique });
  const versPage = (page) => (isPageActiveForEtab(etablissement, page) && peutOuvrirPage(page, user, getPermissionsForRole(role))
    ? () => navigateToPage(page) : null);
  const vers = { etages: versPage('etages'), demandes: versPage('demandes'), technique: versPage('technique') };
  const [filtreChambres, setFiltreChambres] = React.useState('toutes');
  const [rechercheChambres, setRechercheChambres] = React.useState('');
  const [ficheChambre, setFicheChambre] = React.useState(null); // { id, onglet }
  const journal = useJournalChambres(etabId, { actif: !!ficheChambre });
  const ordresLus = avecTechnique ? ordres.rows : SANS_LIGNES;
  // Lot 5 de la refonte : les contrôles qui bloquent une chambre (Étages).
  const controles = useControles(etabId, { actif: isPageActiveForEtab(etablissement, 'etages') });
  const controlesLus = controles.status === 'ready' ? controles.rows : SANS_LIGNES;
  const dims = React.useMemo(
    () => dimensionsDesChambres(chambres.rows, { sejours: sejours.rows, ordres: ordresLus, demandes: demandes.rows, controles: controlesLus, jour: aujourdhui, maintenantIso }),
    [chambres.rows, sejours.rows, ordresLus, demandes.rows, controlesLus, aujourdhui, maintenantIso],
  );
  const cpt = compteurs({ dims, sejours: sejours.rows, demandes: avecDemandes ? demandes.rows : [], jour: aujourdhui });
  const points = aTraiter({ dims, chambres: chambres.rows, sejours: sejours.rows, demandes: avecDemandes ? demandes.rows : [], ordres: ordresLus, hotes: hotes.rows, jour: aujourdhui, maintenantIso });
  // Lot 4 de la refonte : points de vigilance et lectures confirmées par la
  // cuisine (la base ne rend à chacun que ce que son service peut lire).
  const vigilances = useVigilances(etabId);
  const lectures = useVigilanceLectures(etabId);
  const vigilancesChambres = React.useMemo(
    () => vigilancesParChambre(dims, vigilances.rows, { occupants: occupants.rows, jour: aujourdhui }),
    [dims, vigilances.rows, occupants.rows, aujourdhui],
  );
  const [vigForm, setVigForm] = React.useState(null); // { contexte, natureInitiale }
  const [vigLever, setVigLever] = React.useState(null); // vigilance

  const ecransRepris = [
    'aujourdhui', 'chambres',
    ...(direction ? ['arrivees', 'departs', 'en_maison', 'plan', 'hotes', 'tarifs', 'registre'] : ['arrivees', 'departs', 'en_maison', 'plan', 'hotes']),
    ...(avecCaisse ? ['tickets'] : []),
  ];
  const { ecran, setEcran, retourAccueil } = useEcranModule('hebergement', { repris: ecransRepris });
  const [form, setForm] = React.useState(null); // { sejour: null | sejour, plusieurs?: true, initial?: { chambreId, arrivee, depart } }
  const [ficheId, setFicheId] = React.useState(null);
  // Fiche demandée par une autre page (accueil de l'espace Chambres).
  const servirDemande = React.useCallback((d) => {
    if (d?.sejourId) setFicheId(d.sejourId);
    else if (d?.chambreId) setFicheChambre({ id: d.chambreId, onglet: 'synthese' });
  }, []);
  useDemandeEcran('hebergement', servirDemande);
  const [hoteForm, setHoteForm] = React.useState(null); // { nomInitial, sejour }
  const [noteId, setNoteId] = React.useState(null);
  const [occupantsId, setOccupantsId] = React.useState(null);

  const arrivees = arriveesDu(sejours.rows, aujourdhui);
  const departs = departsDu(sejours.rows, aujourdhui);
  const semaine = Array.from({ length: 7 }, (_, i) => zurichAjouterJours(aujourdhui, i));
  const arriveesParJour = semaine.map((d) => arriveesDu(sejours.rows, d).length);
  const arriveesSemaine = arriveesParJour.reduce((n, x) => n + x, 0);
  const presents = enMaison(sejours.rows);
  const prochains = aVenir(sejours.rows, aujourdhui);
  const couverts = couvertsPetitDejeuner(sejours.rows, aujourdhui);
  const chambreDe = (s) => chambres.rows.find((c) => c.id === s.chambreId) || null;
  const fiche = ficheId ? sejours.rows.find((s) => s.id === ficheId) || null : null;
  const sejourNote = noteId ? sejours.rows.find((s) => s.id === noteId) || null : null;
  const sejourOccupants = occupantsId ? sejours.rows.find((s) => s.id === occupantsId) || null : null;
  const resumeNote = (s) => {
    if (!peutGerer || !s) return null;
    const mesLignes = lignes.rows.filter((l) => l.sejourId === s.id);
    return { nbLignes: mesLignes.length, solde: totauxNote(mesLignes).solde, nbOccupants: occupants.rows.filter((o) => o.sejourId === s.id).length };
  };

  // ── Gestes ──
  const enregistrerSejour = async (valeurs) => {
    const res = form?.sejour
      ? await sejours.modifier(form.sejour.id, valeurs)
      : await sejours.inserer({ ...valeurs, created_by: user?.id || null });
    if (!res.error) notify(form?.sejour ? 'Séjour modifié.' : 'Séjour créé.', 'success');
    return res;
  };
  // Lot 14 du panel : plusieurs séjours en une requête (tout ou rien), puis
  // les liens au groupe dans une seconde requête. Si seuls les liens échouent,
  // les séjours restent et la fenêtre se ferme quand même (D14).
  const enregistrerGroupe = async ({ sejours: valeurs, groupeId }) => {
    const res = await sejours.insererPlusieurs(valeurs.map((v) => ({ ...v, created_by: user?.id || null })));
    if (res.error) return res;
    const crees = res.data || [];
    if (groupeId && crees.length) {
      const resLiens = await liens.insererPlusieurs(crees.map((x) => ({ sejour_id: x.id, type: 'groupe', cible_id: groupeId })));
      if (resLiens.error) {
        notify('Les séjours sont créés. Le lien au groupe n’a pas pu être posé : reliez-le depuis une fiche.', 'warning');
        return { error: null };
      }
    }
    notify(`${crees.length} séjours créés.`, 'success');
    return { error: null };
  };
  const affecter = async (s, chambreId) => {
    const res = await sejours.modifier(s.id, { chambre_id: chambreId });
    if (!res.error) notify(chambreId ? 'La chambre a été affectée.' : 'La chambre a été retirée.', 'success');
    return res;
  };
  const changerStatut = async (s, statut) => {
    const res = await sejours.modifier(s.id, { statut });
    if (!res.error) {
      notify(statut === 'en_maison' ? 'Check-in fait, bon séjour !' : statut === 'annule' ? 'Séjour annulé.' : 'Séjour noté en no-show.', 'success');
    }
    return res;
  };
  // Check-out : le séjour est parti, et la chambre repasse « à faire » pour
  // les étages (le déclencheur chambres_journal_statut note le changement).
  const checkOut = async (s) => {
    const res = await sejours.modifier(s.id, { statut: 'parti' });
    if (res.error) return res;
    const chambre = chambreDe(s);
    if (chambre && chambre.statutMenage !== 'a_faire') {
      const resChambre = await chambres.modifier(chambre.id, { statut_menage: 'a_faire' });
      if (resChambre.error) {
        notify(`Départ enregistré. La chambre n’est pas repassée en « À faire ». ${resChambre.error}`, 'warning');
        return { error: null };
      }
    }
    notify('Check-out fait, la chambre est à faire.', 'success');
    return { error: null };
  };

  const tuiles = [
    {
      id: 'aujourdhui', libelle: 'Aujourd\'hui', Icone: LayoutDashboard,
      etat: enNombre(points.length, 'point à traiter', 'points à traiter', 'Vous n’avez rien à traiter.'),
      onClick: () => setEcran('aujourdhui'),
    },
    {
      id: 'chambres', libelle: 'Chambres', Icone: DoorOpen,
      etat: <><span>{cpt.occupees}</span> <span>sur</span> <span>{cpt.total}</span> <span>{cpt.occupees > 1 ? 'occupées ce soir' : 'occupée ce soir'}</span></>,
      onClick: () => setEcran('chambres'),
    },
    { id: 'arrivees', libelle: 'Arrivées du jour', Icone: LogIn, etat: enNombre(arrivees.length, 'séjour', 'séjours', 'Vous n’avez aucune arrivée.'), onClick: () => setEcran('arrivees') },
    { id: 'departs', libelle: 'Départs du jour', Icone: LogOut, etat: enNombre(departs.length, 'séjour', 'séjours', 'Vous n’avez aucun départ.'), onClick: () => setEcran('departs') },
    {
      id: 'en_maison', libelle: 'En maison', Icone: BedDouble,
      etat: <>{enNombre(presents.length, 'séjour', 'séjours', 'Vous n’avez aucun séjour.')}{presents.length ? (couverts ? ', ' : '. ') : ' '}{enNombre(couverts, 'couvert petit-déjeuner demain', 'couverts petit-déjeuner demain', 'Vous n’avez aucun petit-déjeuner demain.')}</>,
      onClick: () => setEcran('en_maison'),
    },
    // Lot 16 du panel : les quatorze prochaines nuits de toutes les chambres.
    { id: 'plan', libelle: 'Plan d\'occupation', Icone: CalendarRange, etat: <span>Quatorze prochaines nuits</span>, onClick: () => setEcran('plan') },
    { id: 'nouveau', libelle: 'Nouveau séjour', Icone: Plus, visible: peutGerer, onClick: () => setForm({ sejour: null }) },
    { id: 'hotes', libelle: 'Hôtes', Icone: Users, etat: enNombre(hotes.rows.filter((x) => !x.archive).length, 'fiche', 'fiches', 'Vous n’avez aucun hôte.'), onClick: () => setEcran('hotes') },
    { id: 'registre', libelle: 'Registre et statistiques', Icone: BookOpen, visible: direction, etat: <span>Nuitées, HESTA, taxes du mois</span>, onClick: () => setEcran('registre') },
    {
      id: 'tickets', libelle: 'Tickets à porter', Icone: Receipt,
      visible: avecCaisse && ticketsAPorter.status === 'ready' && ticketsAPorter.rows.length > 0,
      etat: enNombre(ticketsAPorter.rows.length, 'ticket payé sur la chambre', 'tickets payés sur la chambre'),
      onClick: () => setEcran('tickets'),
    },
  ];
  // Une vigilance s'écrit pour un séjour (ses personnes au choix) ou, sans
  // séjour ce soir, pour la chambre.
  const ouvrirVigilance = ({ sejour = null, chambre = null, natureInitiale = 'information' }) => {
    const ch = chambre || (sejour ? chambreDe(sejour) : null);
    const hote = sejour ? hotes.rows.find((x) => x.id === sejour.hoteId) || null : null;
    setVigForm({
      natureInitiale,
      contexte: {
        sejour, chambre: ch, hote,
        personnes: sejour ? personnesDuSejour(sejour, { hote, occupants: occupants.rows, ageAu, jour: aujourdhui }) : [],
        sousTitre: (
          <>
            {ch && <><span>Chambre</span> <span data-no-translate>{ch.numero}</span></>}
            {ch && sejour && <span>, </span>}
            {sejour && <span data-no-translate>{sejour.nomHote}</span>}
          </>
        ),
      },
    });
  };
  const enregistrerVigilance = async (valeurs) => {
    const res = await vigilances.inserer(valeurs);
    if (!res.error) notify('Vigilance enregistrée. Les services prévenus la voient.', 'success');
    return res;
  };
  const leverVigilance = async (v, motif) => {
    const res = await vigilances.modifier(v.id, { statut: 'levee', motif_levee: motif });
    if (!res.error) notify('La vigilance a été levée.', 'success');
    return res;
  };
  const changerAllergies = async (s, etat) => {
    const res = await sejours.modifier(s.id, { allergies_etat: etat });
    if (!res.error) notify(etat === 'aucune' ? 'Nous avons bien noté qu’aucune allergie n’a été signalée.' : etat === 'refus' ? 'Nous avons bien noté que la personne ne souhaite pas répondre.' :'Allergies déclarées : écrivez chacune en vigilance.', 'success');
    return res;
  };
  const vigilancesFenetre = vigForm || vigLever;

  const lierHote = async (s, hoteId) => {
    const res = await sejours.modifier(s.id, { hote_id: hoteId || null });
    if (res.error) notify(res.error, 'error');
    else notify(hoteId ? 'Séjour relié à la fiche hôte.' : 'Fiche hôte détachée du séjour.', 'success');
    return res;
  };

  const listeDe = (liste, vide) => (
    liste.length
      ? <Liste>{liste.map((s) => <LigneSejour key={s.id} sejour={s} chambre={chambreDe(s)} aujourdhui={aujourdhui} onClick={() => setFicheId(s.id)} />)}</Liste>
      : <Vide>{vide}</Vide>
  );

  // Un point à traiter s'ouvre là où il se règle : la fiche de la chambre sur
  // l'onglet qui le concerne, sinon le séjour, sinon le module.
  const ouvrirPoint = (p) => {
    if (p.type === 'allergies_non_demandees') { setFicheId(p.sejourId); return; }
    const onglet = p.type === 'demande' ? 'demandes' : ['ordre', 'arrivee_ordre', 'retour_service'].includes(p.type) ? 'technique' : 'synthese';
    if (p.chambreId) setFicheChambre({ id: p.chambreId, onglet });
    else if (p.sejourId) setFicheId(p.sejourId);
    else if (p.type === 'demande') vers.demandes?.();
    else if (p.type === 'ordre') vers.technique?.();
  };
  const ficheChambreDims = ficheChambre ? dims.find((d) => d.chambre.id === ficheChambre.id) || null : null;

  const etatLecture = sejours.status === 'absent' || chambres.status === 'absent'
    ? 'Le socle hôtel n’est pas encore activé sur la base de données.'
    : sejours.status === 'error' ? 'Nous n’avons pas pu récupérer les séjours. Nouvel essai en cours…'
      : chambres.status === 'error' ? 'Vos chambres sont indisponibles. Nous réessayons…' : null;
  // Lot 16 du panel : le plan ne se dessine que sur une lecture réussie des
  // chambres et des séjours (une lecture en échec ne se lit jamais « libre »).
  const planPret = chambres.status === 'ready' && sejours.status === 'ready';

  return (
    <section className="hebergement" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, maxWidth: '100%' }}>
      {!etabId && <Vide>Choisissez un établissement pour continuer.</Vide>}

      {etabId && ecran === ECRAN_ACCUEIL && (
        <PageHotel>
          <div className="pile-tete"><OngletsHotel page="hebergement" user={user} etablissement={etablissement} /></div>
          {planPret && cpt.total > 0 && (
            <BandeCouleurs data-hotel-couleurs="">
              <CarteCouleur
                ton="soleil" titre="Arrivées" sous="Sept prochains jours" valeur={arriveesSemaine} unite={arriveesSemaine > 1 ? 'arrivées' : 'arrivée'}
                vide={arriveesSemaine ? null : 'Vous n’avez aucune arrivée dans les sept prochains jours.'}
                barres={{ valeurs: arriveesParJour, libelles: semaine.map((d) => jourAbrege(d, aujourdhui)), fort: 0 }}
                onOuvrir={() => setEcran('arrivees')} libelleOuvrir="Ouvrir les arrivées"
              />
              <CarteCouleur
                titre="Départs du jour" vide={departs.length ? null : 'Vous n’avez pas de départ prévu aujourd’hui.'} onOuvrir={() => setEcran('departs')} libelleOuvrir="Ouvrir les départs"
                lignes={departs.slice(0, 4).map((s) => ({
                  id: s.id, titre: <span data-no-translate>{s.nomHote}</span>,
                  detail: chambreDe(s) ? <><span>Chambre</span> <span data-no-translate>{chambreDe(s).numero}</span></> : <span>Sans chambre</span>,
                  droite: <span>{s.statut === 'parti' ? 'Parti' : 'En maison'}</span>,
                }))}
              />
              <CarteCouleur
                ton="ciel" titre="Occupation" sous="Ce soir" valeur={`${cpt.occupees} / ${cpt.total}`} unite={cpt.occupees > 1 ? 'chambres occupées' : 'chambre occupée'}
                arc={{ total: cpt.total, parts: [
                  { id: 'occupees', valeur: cpt.occupees, mot: cpt.occupees > 1 ? 'occupées' : 'occupée', couleur: 'var(--serie-1)' },
                  { id: 'hors_service', valeur: cpt.hors_service, mot: 'hors service', couleur: 'var(--text3)' },
                  { id: 'libres', valeur: cpt.libres, mot: cpt.libres > 1 ? 'libres' : 'libre', couleur: 'var(--arc-libre)' },
                ] }}
                onOuvrir={() => setEcran('chambres')} libelleOuvrir="Ouvrir les chambres"
              />
            </BandeCouleurs>
          )}
          <AccueilModule tuiles={tuiles} />
          {etatLecture && <Vide>{etatLecture}</Vide>}
        </PageHotel>
      )}

      {etabId && ecran !== ECRAN_ACCUEIL && (
        <EcranTache
          titre={TITRES[ecran] || ''}
          etat={ecran === 'en_maison' ? enNombre(couverts, 'couvert petit-déjeuner demain', 'couverts petit-déjeuner demain', 'Vous n’avez aucun petit-déjeuner demain.') : null}
          onRetour={retourAccueil}
          actions={peutGerer && !['hotes', 'tarifs', 'registre', 'tickets'].includes(ecran) ? (
            <Btn variant="primary" onClick={() => setForm({ sejour: null })} style={{ minHeight: 48, padding: '10px 16px', fontSize: 14 }}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>Nouveau séjour</span>
            </Btn>
          ) : null}
        />
      )}

      {etabId && ecran === 'arrivees' && (
        <>
          {listeDe(arrivees, 'Vous n’avez pas d’arrivée prévue aujourd’hui.')}
          {prochains.length > 0 && (
            <>
              <div style={h.sousTitre}>Prochaines arrivées</div>
              {listeDe(prochains.slice(0, 50), '')}
            </>
          )}
        </>
      )}
      {etabId && ecran === 'aujourdhui' && (planPret ? (
        <CockpitAujourdhui
          c={cpt} points={points} dims={dims} chambres={chambres.rows} maintenantIso={maintenantIso} vers={vers}
          j={journee({ sejours: sejours.rows, chambres: chambres.rows, liens: liens.rows, reservations: reservations.rows, jour: aujourdhui })}
          demandes={avecDemandes ? demandesPressantes(demandes.rows, maintenantIso) : null}
          totalDemandes={cpt.demandes}
          ordres={avecTechnique ? ordresPressants(ordresLus) : null}
          onFiltre={(f) => { setFiltreChambres(f); setRechercheChambres(''); setEcran('chambres'); }}
          onPoint={ouvrirPoint}
          onOuvrirSejour={(id) => setFicheId(id)}
          onOuvrirChambre={(id, onglet) => setFicheChambre({ id, onglet })}
          onVoirTout={(e) => setEcran(e)}
        />
      ) : <Vide>{etatLecture || 'Chargement…'}</Vide>)}
      {etabId && ecran === 'chambres' && (
        <GrilleChambres
          dims={dims} vigilances={vigilancesChambres} filtre={filtreChambres} onFiltre={setFiltreChambres}
          recherche={rechercheChambres} onRecherche={setRechercheChambres}
          onOuvrirChambre={(id) => setFicheChambre({ id, onglet: 'synthese' })}
          etatLecture={planPret ? null : (etatLecture || 'Chargement…')}
        />
      )}
      {etabId && ecran === 'departs' && listeDe(departs, 'Vous n’avez pas de départ prévu aujourd’hui.')}
      {etabId && ecran === 'plan' && (planPret ? (
        <PlanOccupation
          chambres={trierChambres(chambres.rows)} sejours={sejours.rows} aujourdhui={aujourdhui} peutGerer={peutGerer}
          onOuvrirSejour={(s) => setFicheId(s.id)}
          onCaseLibre={(initial) => setForm({ sejour: null, initial })}
        />
      ) : <Vide>{etatLecture || 'Chargement…'}</Vide>)}
      {etabId && ecran === 'tickets' && avecCaisse && (
        <TicketsAPorter etabId={etabId} tickets={ticketsAPorter} onPorte={lignes.reload} />
      )}
      {etabId && ecran === 'en_maison' && listeDe(presents, 'Vous n’avez pas d’hôte sur place pour le moment.')}
      {/* La liste des chambres à créer et modifier reste dans la page des
          réglages (section 'hebergement_chambres') ; l'écran « chambres » est
          la grille du cockpit. */}

      {etabId && ecran === 'hotes' && (
        <HotesGestion
          hotes={hotes} sejours={sejours.rows} demandes={demandes.rows} resaClients={resaClients.rows} spaClients={spaClients.rows} chambres={chambres.rows}
          peutGerer={peutGerer} peutSupprimer={peutSupprimerHote}
          onOuvrirSejour={(s) => setFicheId(s.id)}
        />
      )}

      {/* Tarifs et taxes : dans la page des réglages (section
          'hebergement_tarifs'), la tuile y mène. */}
      {etabId && ecran === 'registre' && direction && (
        <RegistreMois
          sejours={sejours.rows} chambres={chambres.rows} occupants={occupants.rows} lignes={lignes.rows} reglages={reglage} etablissement={etablissement}
          etat={etatRegistre({ peutGerer, statuts: [sejours.status, occupants.status, lignes.status] })}
        />
      )}

      {hoteForm && (
        <HoteForm
          hote={null} nomInitial={hoteForm.nomInitial} hotes={hotes} resaClients={resaClients.rows} spaClients={spaClients.rows}
          onClose={() => setHoteForm(null)}
          onEnregistre={(ho) => { if (ho && hoteForm.sejour) lierHote(hoteForm.sejour, ho.id); }}
        />
      )}

      {form && form.plusieurs && (
        <SejourGroupeForm
          chambres={trierChambres(chambres.rows)}
          sejours={sejours.rows}
          tarifs={tarifs.rows}
          groupes={groupes.rows}
          groupesLisibles={groupes.status === 'ready' && liens.status === 'ready'}
          lectureComplete={chambres.status === 'ready' && sejours.status === 'ready'}
          aujourdhui={aujourdhui}
          onEnregistrer={enregistrerGroupe}
          onUneSeule={() => setForm({ sejour: null })}
          onClose={() => setForm(null)}
        />
      )}
      {form && !form.plusieurs && (
        <SejourForm
          sejour={form.sejour}
          chambres={trierChambres(chambres.rows)}
          sejours={sejours.rows}
          tarifs={tarifs.rows}
          forfaits={forfaits.rows}
          aujourdhui={aujourdhui}
          onEnregistrer={enregistrerSejour}
          initial={form.initial || null}
          onPlusieurs={form.sejour ? null : () => setForm({ sejour: null, plusieurs: true })}
          onClose={() => setForm(null)}
        />
      )}
      {ficheChambreDims && !fiche && !form && !hoteForm && !vigilancesFenetre && (
        <FicheChambre
          d={ficheChambreDims} sejours={sejours.rows} demandes={avecDemandes ? demandes.rows : []} ordres={ordresLus} journal={journal}
          jour={aujourdhui} peutGerer={peutGerer} vers={vers}
          onglet={ficheChambre.onglet} onOnglet={(onglet) => setFicheChambre((x) => ({ ...x, onglet }))}
          onOuvrirSejour={(id) => setFicheId(id)}
          onNouveauSejour={(initial) => setForm({ sejour: null, initial })}
          vigilances={vigilancesChambres.get(ficheChambreDims.chambre.id) || []} lectures={lectures.rows}
          onAjouterVigilance={peutGerer ? (d) => ouvrirVigilance({ sejour: d.sejourNuit || d.arrivee || null, chambre: d.chambre }) : null}
          onLeverVigilance={setVigLever}
          controles={controlesLus}
          onClose={() => setFicheChambre(null)}
        />
      )}
      {fiche && !form && !hoteForm && !vigilancesFenetre && (
        <SejourFiche
          sejour={fiche}
          chambres={chambres.rows}
          sejours={sejours.rows}
          hotes={hotes.rows}
          tarifs={tarifs.rows}
          forfaits={forfaits.rows}
          restaurant={restaurantDe(fiche)}
          activites={avecActivites ? { liste: activites.rows, inscriptions } : null}
          note={resumeNote(fiche)}
          onNote={peutGerer ? (s) => setNoteId(s.id) : null}
          onOccupants={peutGerer ? (s) => setOccupantsId(s.id) : null}
          onLierHote={lierHote}
          onCreerHote={(s) => setHoteForm({ nomInitial: s.nomHote, sejour: s })}
          aujourdhui={aujourdhui}
          peutGerer={peutGerer}
          onModifier={(s) => setForm({ sejour: s })}
          onAffecter={affecter}
          onStatut={changerStatut}
          onCheckOut={checkOut}
          onClose={() => setFicheId(null)}
          onOuvrirSejour={(x) => setFicheId(x.id)}
          vigilances={{
            liste: vigilancesDuSejour(vigilances.rows, fiche, { occupants: occupants.rows, jour: aujourdhui }),
            lectures: lectures.rows,
            onAjouter: peutGerer ? (natureInitiale) => ouvrirVigilance({ sejour: fiche, natureInitiale }) : null,
            onLever: setVigLever,
          }}
          onAllergies={peutGerer ? changerAllergies : null}
        />
      )}
      {vigForm && peutGerer && (
        <VigilanceForm contexte={vigForm.contexte} natureInitiale={vigForm.natureInitiale} onEnregistrer={enregistrerVigilance} onClose={() => setVigForm(null)} />
      )}
      {vigLever && !vigForm && peutGerer && (
        <LeverVigilance vigilance={vigLever} onLever={(motif) => leverVigilance(vigLever, motif)} onClose={() => setVigLever(null)} />
      )}
      {sejourNote && peutGerer && (
        <SejourNote
          sejour={sejourNote} chambre={chambreDe(sejourNote)} tarif={tarifs.rows.find((t) => t.id === sejourNote.tarifId) || null}
          reglages={reglage} occupants={occupants.rows} lignes={lignes}
          peutGerer={peutGerer} peutSupprimer={direction} etablissement={etablissement}
          onClose={() => setNoteId(null)}
          onLignesCaisse={() => { lignes.reload(); ticketsAPorter.reload(); }}
        />
      )}
      {sejourOccupants && peutGerer && (
        <SejourOccupants
          sejour={sejourOccupants} chambre={chambreDe(sejourOccupants)} hote={hotes.rows.find((x) => x.id === sejourOccupants.hoteId) || null}
          hotes={hotes.rows} occupants={occupants} sejours={sejours.rows} reglages={reglage}
          peutGerer={peutGerer} peutSupprimer={direction} etablissement={etablissement}
          onClose={() => setOccupantsId(null)}
        />
      )}
    </section>
  );
}
