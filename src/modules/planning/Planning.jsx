import React from 'react';
import { getDemoData, canManageModule, getPermissionsForRole } from '../../data/demoData.js';
import { alertLegacy, confirmLegacy, getBrowserWindow, notifyLegacy, readLegacyStorage } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';
import ShiftCell, { activable, LibellesHoraires, libellesHoraires } from './ShiftCell.jsx';
import { useGrilleClavier } from './useGrilleClavier.js';
import { ccnt, ccntCell, pls } from './Planning.styles.js';
import { userDisplay } from '../../utils/userDisplay.js';
import { dbService } from '../../services/dbService.js';
import { useTeamPhones } from '../../hooks/useTeamPhones.js';
import PhoneLink from '../../components/PhoneLink.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Panneau, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { ouvrirCompte, ouvrirDossier } from '../../services/navigationService.js';
import { DOSSIERS_MODULES, peutOuvrirDocuments, peutReglerVisibilite } from '../documents/gardesDocuments.js';
import { peutOuvrirSection } from '../../components/ui/BoutonRegler.jsx';
import { punchOnlineOrQueue } from '../../services/offline/punchSync.js';
import { useAbsences } from '../../hooks/useAbsences.js';
import { absenceDe, absencesDuJour, metaMotif, resteAbsence } from '../../utils/absences.js';
import { zurichClock, zurichLundi, zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';
import { useEchanges } from './echanges.js';
import AbsencesModal from './AbsencesModal.jsx';
import ATraiter from './ATraiter.jsx';
import { heuresDues, heuresParJour, nombreAPourvoir, servicesAPourvoir, teinteHeures } from './grillePlanning.js';
import SaisieRapide from './SaisieRapide.jsx';
import DupliquerModal from './DupliquerModal.jsx';
import DupliquerVersModal from './DupliquerVersModal.jsx';
import FantomeHoraire from './FantomeHoraire.jsx';
import BandeauAnnuler from './BandeauAnnuler.jsx';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import { useEcrituresHoraires } from './useEcrituresHoraires.js';
import { indexerHoraires } from './indexHoraires.js';
import { useHorairesPlanning } from './useHorairesPlanning.js';
import { besoinPlanning, besoinReprendre, contexteEcriture } from './fenetreHoraires.js';
import { useGlisserHoraires } from './useGlisserHoraires.js';
import { cleCase, lireCase, regleDepot } from './planningGlisser.js';
import { accord, casesAbsentes } from './planningDuplication.js';
import ExportModal from './ExportModal.jsx';
import MonPlanning from './MonPlanning.jsx';
import { BoutonActions, Fenetre } from './planningUi.jsx';
import { TYPES_HORAIRE, ajouterJours as ajouterJoursIso, filetType, fondMoment, formatDuree, libelleModele, typeHoraire } from './planningModeles.js';
import { controleHoraire } from './controleHoraire.js';
import { usePlanningMasques } from '../../hooks/usePlanningMasques.js';
import { usePlanningGroupes } from '../../hooks/usePlanningGroupes.js';
import { usePlanningModeles } from '../../hooks/usePlanningModeles.js';
import { messageErreur } from '../../utils/messageErreur.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import AccueilPlanning from './AccueilPlanning.jsx';
import { equipeParEtat, heuresDe, heuresPrevues, serviceDeHoraire, serviceDuJour } from './accueilPlanning.js';
import { envoyerHorsPlanning, horaireHorsPlanning, pointageDuJour } from './pointageDuJour.js';
import { equipeDuPlanning, estDirectionPlanning, heuresContractuelles, peutEcrirePlanning } from './gardesPlanning.js';
import MasquesModal from './MasquesModal.jsx';
import { LIBELLE_CLOS_D_OFFICE, closDOffice, heuresPointees } from './pointageRegles.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { MESSAGE_BORNE, estRefusBorne } from './borne/borneLogique.js';
import { maisonFermee, periodeDe } from '../../utils/reglagesMaison.js';
import { useContrats } from './contratsService.js';
import { calcHeures, periodeEnCours, soldePersonne } from './soldesHeures.js';
import { TEXTES_CCNT, analyserEquipe, cleCaseCcnt, constatsParCase, decaler as decalerCcnt, infractionsCreees, lundiDe as lundiCcnt } from './conformiteCcnt.js';
import { ConfirmationCcnt, MarqueCcnt, PanneauCcnt } from './ConformiteCcnt.jsx';
import { constatsDelai, etatBarre, etatEmploye, etatSemaine, marquesChangement, semainesDes } from './publicationPlanning.js';
import { usePublicationsPlanning } from './usePublicationsPlanning.js';
import { BarrePublication, PointChangement } from './PublicationSemaine.jsx';
import { estDirection } from '../comptabilite/gardesCompta.js';
import { readText, writeText } from '../../utils/storage.js';
import { ecranOuvert } from '../statistiques/gardesStatistiques.js';
import { isModuleActiveForEtab } from '../moduleConfig.js';
import { BandeauRemplacer, CarteRemplacements, CLE_REMPLACEMENTS, FenetreRemplacer, peutRemplacer, useRemplacements } from '../remplacements/index.js';

// Coût du personnel (direction seulement) : chargé à la demande, la lecture de
// la Comptabilité ne part que pour qui voit les salaires.
const CarteCoutPersonnel = React.lazy(() => import('./CarteCoutPersonnel.jsx'));

// ─────────────────────────────────────────────────────
// PLANNING & POINTAGE - Module unifié, par établissement, responsive
// ─────────────────────────────────────────────────────

// Famille de poste, pour le résumé de couverture de la vue mobile par jour.
// La couleur visuelle d'un shift reste portée par le rôle de l'employé
// (demoData.roles[role].couleur) - c'est la seule donnée couleur fiable en base.
const roleFamily = (role) => {
  if (role === 'serveur') return 'salle';
  if (role === 'cuisinier' || role === 'resp_cuisine') return 'cuisine';
  return 'autre';
};

// Détection de chevauchement horaire entre deux créneaux ('HH:MM').
// Un service midi et un service soir ne se chevauchent pas → le service coupé
// (double shift) reste possible ; seuls les créneaux qui se recouvrent réellement
// sont traités comme un conflit. Bornes adjacentes (fin = début) = pas de conflit.
const timeToMin = (t) => {
  const [h, m] = (t || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
// Pied de grille (lot L5) : coût du jour arrondi au franc et part des
// ventes, écrits comme la carte du coût (chfEntier et pctTexte de comptaUi).
const chfEntier = (v) => Math.round(Number(v) || 0).toLocaleString('fr-CH', { maximumFractionDigits: 0 });
const pctJour = (p) => `${(Math.round(p * 1000) / 10).toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

// Un service « à pourvoir » (lot L5) : type, heures, et pourquoi il l'est.
// Bouton quand qui gère le planning peut l'ouvrir pour le donner à
// quelqu'un d'autre ; simple tuile sinon. Grille et vue du jour au téléphone.
// idJour (grille) : le bouton se nomme par son contenu puis par le jour de sa
// colonne (aria-labelledby sur lui-même et sur l'en-tête du jour).
function ServiceAPourvoir({ shift, raison, qui, onOuvrir = null, style = null, idJour = null }) {
  const contenu = (
    <>
      <span style={pls.aPourvoirType}>{typeHoraire(shift.typeShift).label}</span>
      <span style={pls.aPourvoirHeures} data-no-translate>{shift.debut}-{shift.fin}</span>
      <span style={pls.aPourvoirRaison}>
        <span>{raison === 'absence' ? 'Absence de' : 'Proposé par'}</span> <span data-no-translate>{qui}</span>
      </span>
    </>
  );
  return onOuvrir ? (
    <button type="button" id={idJour ? `${idJour}-apv-${shift.id}` : undefined} aria-labelledby={idJour ? `${idJour}-apv-${shift.id} ${idJour}` : undefined} style={{ ...pls.aPourvoirItem, cursor: 'pointer', ...style }} onClick={() => onOuvrir(shift)} data-service-a-pourvoir={raison}>
      {contenu}
    </button>
  ) : (
    <div style={{ ...pls.aPourvoirItem, ...style }} data-service-a-pourvoir={raison}>{contenu}</div>
  );
}

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;

const shiftsOverlap = (aDebut, aFin, bDebut, bFin) => {
  const aS = timeToMin(aDebut), aE = timeToMin(aFin);
  const bS = timeToMin(bDebut), bE = timeToMin(bFin);
  return aS < bE && bS < aE;
};

const Planning = ({ user, etablissement, initialTab }) => {
  const browserWindow = getBrowserWindow();
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();

  // Lundi et jour d'aujourd'hui à Zurich. toISOString() rendait le jour UTC :
  // entre minuit et 1 h (2 h en été), la grille commençait un dimanche et le
  // coût du personnel portait sur la semaine précédente (audit du 19.11.2026).
  const getMondayOfCurrentWeek = () => zurichLundi();
  const todayStr = zurichToday();

  const [selectedDate, setSelectedDate] = React.useState(getMondayOfCurrentWeek());
  const [pointageDate, setPointageDate] = React.useState(todayStr);
  const [mobileDate, setMobileDate] = React.useState(todayStr); // mobile : l'unité de lecture est le jour
  const [horizon, setHorizon] = React.useState(1);
  const [showDetailModal, setShowDetailModal] = React.useState(false);
  const [showEditModal, setShowEditModal] = React.useState(false);
  const [selectedShift, setSelectedShift] = React.useState(null);
  const [editForm, setEditForm] = React.useState(null);
  // Horaires dont un pointage est en cours d'envoi : un double tap sur l'iPad
  // partagé ne repart pas en second appel (qui reviendrait en « déjà pointé »).
  const punchEnCoursRef = React.useRef(new Set());
  // Même garde pour l'arrivée hors planning, et un temps mort après chaque
  // toucher de la tuile « J'arrive » : un double tap ne pointe pas le départ.
  const horsPlanningEnCoursRef = React.useRef(false);
  const dernierGesteRef = React.useRef(-Infinity);
  const [enCoursAccueil, setEnCoursAccueil] = React.useState(false);
  const [isMobile, setIsMobile] = React.useState(browserWindow?.innerWidth < 768);

  // === Export CCNT ===
  const [showCCNTModal, setShowCCNTModal] = React.useState(false);
  const [ccntEmployeeId, setCcntEmployeeId] = React.useState(null);
  const [ccntMonth, setCcntMonth] = React.useState(todayStr.slice(0, 7)); // YYYY-MM
  const [ccntSoldePrec, setCcntSoldePrec] = React.useState(0); // solde d'heures supp reporté du mois précédent
  const [ccntVacances, setCcntVacances] = React.useState({ solde: 0, pris: 0 });
  const [ccntJoursRepos, setCcntJoursRepos] = React.useState({ dus: 0, pris: 0 });
  const [ccntJoursFeries, setCcntJoursFeries] = React.useState({ dus: 0, pris: 0 });

  React.useEffect(() => {
    const h = () => setIsMobile(browserWindow?.innerWidth < 768);
    browserWindow?.addEventListener('resize', h);
    return () => browserWindow?.removeEventListener('resize', h);
  }, []);

  const perms = getPermissionsForRole(user.role);
  const canWrite = peutEcrirePlanning(user.role);
  const canExport = ['consultant', 'patron'].includes(user.role);
  // Coût du personnel : la garde des salaires de la Comptabilité, telle
  // quelle (page Comptabilité ouverte, comme LegacyModuleHost, puis direction).
  const voitCoutPersonnel = estDirection(user.role)
    && ecranOuvert('comptabilite', { role: user.role, permissions: perms, etablissement });

  const etabId = etablissement?.id || 'etab-1';

  // Groupes (Salle, Cuisine, plus ceux ajoutés) et comptes de pointage
  // partagés. Sans la migration (status 'absent'), rien ne change à l'écran.
  // Droits dérivés de la RLS : groupes = qui gère le planning (même règle que
  // user_peut_gerer('planning')), comptes partagés = consultant et patron.
  const groupesEtab = usePlanningGroupes(etabId);
  const groupesActifs = groupesEtab.status === 'ready' && groupesEtab.groupes.length > 0;
  // 'tous' | id de groupe | 'sans' ; null tant que personne n'a choisi sur ce
  // poste. La grille s'ouvre alors sur un groupe (lot 3, tablette) : celui de
  // la personne, sinon le premier. Le choix est gardé sur l'appareil, par
  // établissement.
  const cleGroupe = `sc_planning_groupe_${etabId}`;
  const [groupeFiltre, setGroupeFiltreBrut] = React.useState(() => readText(cleGroupe, '') || null);
  React.useEffect(() => { setGroupeFiltreBrut(readText(cleGroupe, '') || null); }, [cleGroupe]);
  const setGroupeFiltre = (id) => { setGroupeFiltreBrut(id); writeText(cleGroupe, id); };
  // Ce compte est-il un compte de pointage partagé (iPad du restaurant) ?
  const mesGroupesPoste = groupesEtab.postesParCompte.get(user.id) || null;
  const estComptePoste = !!mesGroupesPoste && mesGroupesPoste.size > 0;
  const userById = React.useMemo(() => {
    const map = new Map();
    demoData.utilisateurs.forEach(u => map.set(u.id, u));
    return map;
  }, [demoData.utilisateurs]);
  const groupeDeId = (userId) => groupesEtab.groupeDe(userById.get(userId) || { id: userId });
  const nomDe = (userId) => userDisplay(userId).name;
  const prenomDe = (userId) => userById.get(userId)?.prenom || nomDe(userId);

  // canPoint(shift) : le propriétaire du shift, un manager (pour corriger), ou
  // un compte de pointage partagé rattaché au groupe de la personne. Même règle
  // que peut_pointer_pour() côté base.
  const canPointShift = (shift) => {
    if (!shift) return false;
    if (!perms.planning) return false;
    if (shift.userId === user.id) return true;
    if (canWrite) return true;
    return estComptePoste && mesGroupesPoste.has(groupeDeId(shift.userId));
  };

  // Équipe de cet établissement (sauf consultant et patron qui ne sont pas
  // planifiés, et les comptes de pointage partagés qui ne sont pas des personnes)
  const { equipeEtab, equipe } = equipeDuPlanning(demoData.utilisateurs, etabId, groupesEtab.postesParCompte);

  // Personnes masquées par le consultant ou le patron : absentes du planning et
  // du pointage pour toute l'équipe. Chacun garde ses propres horaires (pour
  // pointer) ; le relevé CCNT travaille sur l'équipe complète.
  const masquesEtab = usePlanningMasques(etabId);
  const estMasque = (userId) => userId !== user.id && masquesEtab.masques.has(userId);
  const employees = equipe.filter(u => !estMasque(u.id));

  // Modèles d'horaires de l'établissement (Midi, Soir, Coupure, Longue…).
  const modelesEtab = usePlanningModeles(etabId);
  const modeles = modelesEtab.modeles;

  // Publication de la semaine (lot C de l'audit) : sans la table, rien ne
  // change à l'écran.
  const publicationsEtab = usePublicationsPlanning(etabId);
  const publicationPrete = publicationsEtab.status === 'ready';

  // Contrats de travail (taux, heures par semaine) : heures dues du solde du
  // mois. La RLS ne rend à chacun que le sien, à qui gère le planning tous.
  const contratsEtab = useContrats(etabId);

  // Fenêtres de la refonte : saisie en un geste, remplissage, duplication, export.
  const [saisieRapide, setSaisieRapide] = React.useState(null); // { userId, date } | null
  const [remplissage, setRemplissage] = React.useState(null); // modèle posé à chaque case touchée
  const [showDupliquer, setShowDupliquer] = React.useState(false);
  const [exportOuvert, setExportOuvert] = React.useState(false);
  // Fenêtre « À traiter », ouverte par la pilule de la barre de la grille.
  const [aTraiterOuvert, setATraiterOuvert] = React.useState(false);

  // Chaque personne planifiée a ses horaires et pointe pour elle-même ; pas
  // un compte de pointage partagé, qui n'est pas une personne.
  const moiPlanifie = equipe.some(u => u.id === user.id);
  const pointePourMoi = moiPlanifie && !estComptePoste;

  // Un écran par tâche (socle des parcours) : l'accueil du module, puis Mes
  // horaires, L'équipe aujourd'hui ou la grille. activeTab garde le nom des
  // anciens onglets pour les conditions de rendu (null sur l'accueil).
  // Qui gère le planning arrive sur la grille (lot A de l'audit du planning) ;
  // « Retour » mène à l'accueil du module. Le compte de pointage partagé et la
  // page Pointage ouvrent le pointage du jour (effet ci-dessous).
  const { ecran, setEcran, retourAccueil } = useEcranModule('planning', {
    surRetour: () => setRemplissage(null),
    arrivee: canWrite && !estComptePoste && initialTab !== 'pointage' ? 'planning' : null,
  });
  const activeTab = { horaires: 'moi', equipe: 'pointage', planning: 'planning' }[ecran] || null;
  // Écran demandé par une autre page : « Voir mon planning » du tableau de
  // bord ouvre Mes horaires (demandeEcran.js).
  const servirDemande = React.useCallback((e) => {
    if (['horaires', 'equipe', 'planning', ECRAN_ACCUEIL].includes(e)) setEcran(e);
  }, [setEcran]);
  useDemandeEcran('planning', servirDemande);

  // Un compte partagé, et la page Pointage (« X n'a pas pointé » du tableau
  // de bord), ouvrent le module sur le pointage du jour.
  const pointageOuvertRef = React.useRef(false);
  React.useEffect(() => {
    if ((estComptePoste || initialTab === 'pointage') && !pointageOuvertRef.current) {
      pointageOuvertRef.current = true;
      setEcran('equipe');
    }
  }, [estComptePoste, initialTab, setEcran]);

  // ─── Groupes : filtre et sections ───
  // Un compte partagé qui ne gère pas le planning ne voit au pointage que ses
  // groupes ; partout ailleurs, tous les groupes.
  const groupesPointage = groupesActifs && estComptePoste && !canWrite
    ? groupesEtab.groupes.filter(g => mesGroupesPoste.has(g.id))
    : groupesEtab.groupes;
  const groupesProposes = activeTab === 'pointage' ? groupesPointage : groupesEtab.groupes;
  const aSansGroupe = groupesActifs && employees.some(e => !groupeDeId(e.id));
  const restreintPoste = activeTab === 'pointage' && groupesActifs && estComptePoste && !canWrite;
  const groupeParDefaut = activeTab === 'planning' && groupesActifs && groupesProposes.length > 1
    ? (groupesProposes.find(g => g.id === groupeDeId(user.id)) || groupesProposes[0]).id
    : 'tous';
  const filtreEffectif = groupeFiltre == null
    ? groupeParDefaut
    : groupeFiltre !== 'tous' && !groupesProposes.some(g => g.id === groupeFiltre) && groupeFiltre !== 'sans'
      ? 'tous' : groupeFiltre;
  const passeFiltre = (userId) => {
    if (!groupesActifs) return true;
    const gid = groupeDeId(userId);
    if (restreintPoste && userId !== user.id && !mesGroupesPoste.has(gid)) return false;
    if (filtreEffectif === 'tous') return true;
    if (filtreEffectif === 'sans') return !gid;
    return gid === filtreEffectif;
  };
  // Découpe une liste en sections par groupe (ordre des groupes, « Sans groupe »
  // à la fin). Sans groupes ou avec un filtre posé : une seule section sans titre.
  const enSections = (items, userIdOf) => {
    if (!groupesActifs || filtreEffectif !== 'tous') return [{ id: null, nom: null, items }];
    const sections = groupesEtab.groupes.map(g => ({ id: g.id, nom: g.nom, items: items.filter(it => groupeDeId(userIdOf(it)) === g.id) }));
    sections.push({ id: 'sans', nom: 'Sans catégorie', items: items.filter(it => !groupeDeId(userIdOf(it))) });
    return sections.filter(s => s.items.length > 0);
  };
  const ongletsGroupes = groupesActifs && (groupesProposes.length + (aSansGroupe && !restreintPoste ? 1 : 0)) > 1
    ? [
        { id: 'tous', label: restreintPoste ? 'Mes catégories' : 'Tous' },
        ...groupesProposes.map(g => ({ id: g.id, label: g.nom })),
        ...(aSansGroupe && !restreintPoste ? [{ id: 'sans', label: 'Sans catégorie' }] : []),
      ]
    : null;

  // Absences de l'équipe (congé, formation, absence), posées par la direction
  // ou demandées par l'employé puis acceptées (lot L5). absencesEtab.absences
  // ne porte que les acceptées ; demandes, les demandes en attente.
  const absencesEtab = useAbsences(etabId);
  const [showAbsences, setShowAbsences] = React.useState(false);
  // Personnes masquées (18.11.2026) : petit réglage rendu au module, dans le
  // menu « Gérer », direction seule ; il a quitté la page des réglages.
  const [showMasques, setShowMasques] = React.useState(false);
  const { assurerDepuis: assurerAbsencesDepuis } = absencesEtab;
  React.useEffect(() => { assurerAbsencesDepuis(selectedDate); }, [selectedDate, assurerAbsencesDepuis]);
  React.useEffect(() => { assurerAbsencesDepuis(mobileDate); }, [mobileDate, assurerAbsencesDepuis]);
  // Mémorisés (comme planningEtab) : les plans de la fenêtre Dupliquer ne se
  // recalculent qu'à un vrai changement. estMasque ne lit que masques et user.id.
  const absencesVisibles = React.useMemo(
    () => (absencesEtab.status === 'absent' ? [] : absencesEtab.absences.filter(a => !estMasque(a.userId))),
    [absencesEtab.status, absencesEtab.absences, masquesEtab.masques, user.id],
  );
  const estAbsent = React.useCallback((uid, d) => !!absenceDe(absencesVisibles, uid, d), [absencesVisibles]);

  // ═══ Horaires : lecture par fenêtre + Realtime (useHorairesPlanning.js) ═══
  // Lot E de l'audit : à partir de la date la plus ancienne dont un écran a
  // besoin (fenetreHoraires.js), sans borne vers l'avenir. Une lecture en
  // échec : la grille le dit (BandeauNonActualise) au lieu de passer pour
  // vide, et la duplication attend une lecture réussie.
  const besoinHoraires = besoinPlanning({
    semaine: selectedDate, jourMobile: mobileDate, jourPointage: pointageDate,
    aujourdhui: todayStr, lundi: getMondayOfCurrentWeek(), debutSolde: periodeEnCours(todayStr).debut,
    ecrit: canWrite, demandes: absencesEtab.demandes,
  });
  const horaires = useHorairesPlanning({
    bridge: legacySB, etabId, besoin: besoinHoraires,
    repli: () => readLegacyStorage('sc_planning', demoData.planning),
  });
  const { planning, setPlanning, loading, lectureEchec, assurerDepuis: assurerHoraires } = horaires;
  // Ce qu'un écran ou une fenêtre lit est-il là ? Une lecture en échec garde
  // l'écran et son bandeau, comme avant le lot E.
  const horairesCouvrent = (date) => lectureEchec || horaires.couvre(date);
  // Une fenêtre plus ancienne en cours de lecture : l'écran attend, comme à
  // l'ouverture.
  const horairesEnAttente = !horairesCouvrent(besoinHoraires);
  // Fenêtres ouvertes sur une autre date : leurs horaires (et le contexte
  // des règles CCNT) sont lus avant que leur action principale ne parte.
  const editionDate = showEditModal && DATE_ISO.test(editForm?.date || '') ? editForm.date : null;
  React.useEffect(() => { if (editionDate) assurerHoraires(contexteEcriture(editionDate)); }, [editionDate, assurerHoraires]);
  const editionPrete = !editionDate || horairesCouvrent(contexteEcriture(editionDate));
  // Relevé CCNT : le mois choisi (la zone d'impression le relit tant qu'une
  // personne est choisie).
  const releveMois = showCCNTModal || ccntEmployeeId ? `${ccntMonth}-01` : null;
  React.useEffect(() => { if (releveMois) assurerHoraires(releveMois); }, [releveMois, assurerHoraires]);
  const releveCcntPret = !releveMois || horairesCouvrent(releveMois);

  // Planning de cet établissement uniquement
  const planningEtab = React.useMemo(() => planning.filter(s => (s.etablissementId || 'etab-1') === etabId), [planning, etabId]);
  // Échanges de services (lot C2) : proposés dans Mes horaires, validés à
  // l'accueil par qui gère le planning.
  const echanges = useEchanges(etabId);
  // Remplacer un absent (lot RH-R1) : fonction cochée par maison, gestes en base.
  const remplacementsActifs = isModuleActiveForEtab(etablissement, CLE_REMPLACEMENTS);
  const remplacements = useRemplacements({ etabId, actif: remplacementsActifs });
  const [remplacerShiftId, setRemplacerShiftId] = React.useState(null);
  const peutRemplacerShift = (shift) => peutRemplacer({ actif: remplacementsActifs, chef: canWrite, shift, aujourdhui: todayStr });
  // Ce qui s'affiche. planningEtab reste la base des écritures et des contrôles
  // de chevauchement : un horaire masqué existe toujours.
  const planningVisible = planningEtab.filter(s => !estMasque(s.userId));
  // Index par personne et par jour (lot E) : une case, les heures de la
  // semaine et du mois lisent leurs horaires sans parcourir toute la liste.
  // Un horaire masqué l'est avec toute sa personne : la case d'une personne
  // masquée reste vide, comme quand elle filtrait planningVisible.
  const indexEtab = React.useMemo(() => indexerHoraires(planningEtab), [planningEtab]);
  // Réglages de la maison (18.11.2026) : jours fermés et règles du pointage
  // (retenues au passage pour heuresPointees). La conformité CCNT de la
  // grille vient de conformiteCcnt.js.
  const maison = useReglagesMaison(etabId);

  // ─── Conformité CCNT (conformiteCcnt.js) ───
  // Avant chaque écriture d'horaires : les infractions que l'écriture crée.
  // Aucune : true tout de suite, l'écriture part comme avant. Sinon la fenêtre
  // ConfirmationCcnt les nomme et la promesse rend la réponse. Ni blocage ni
  // motif stocké. Toutes les absences comptent (une personne masquée garde ses
  // règles).
  const absencesCcnt = absencesEtab.status === 'absent' ? [] : absencesEtab.absences;
  const reglagesCcnt = { heuresSemaine: heuresContractuelles(etablissement), saisonnier: etablissement?.type === 'saisonnier' };
  const ccntRef = React.useRef(null);
  ccntRef.current = { existants: planningEtab, absences: absencesCcnt, ...reglagesCcnt };
  const [confirmationCcnt, setConfirmationCcnt] = React.useState(null);
  const confirmationCcntRef = React.useRef(null);
  const confirmerCcnt = React.useCallback((projet) => {
    const infractions = infractionsCreees({ ...ccntRef.current, ...projet });
    if (!infractions.length) return true;
    // Une demande encore ouverte (double geste) vaut un retour sans enregistrer.
    confirmationCcntRef.current?.resolve(false);
    return new Promise((resolve) => {
      confirmationCcntRef.current = { infractions, resolve };
      setConfirmationCcnt(confirmationCcntRef.current);
    });
  }, []);
  const repondreCcnt = React.useCallback((ok) => {
    const demande = confirmationCcntRef.current;
    confirmationCcntRef.current = null;
    setConfirmationCcnt(null);
    demande?.resolve(ok);
  }, []);

  // Écritures des gestes de la grille (modèle posé, glisser, duplication) et
  // leur retour arrière : useEcrituresHoraires.js.
  const ecritures = useEcrituresHoraires({ bridge: legacySB, setPlanning, existants: planningEtab, canWrite, etabId, verifier: confirmerCcnt });

  // Téléphones saisis par chacun dans « Mon compte » (consultant et patron).
  const phones = useTeamPhones(user.role);

  const fmtLabel = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-CH', {
    weekday: isMobile ? 'short' : 'short', day: '2-digit', month: '2-digit'
  }).replace('.', '').replace(',', '');

  const DAYS = React.useMemo(() => {
    const arr = [];
    const start = new Date(selectedDate + 'T12:00:00');
    for (let i = 0; i < horizon * 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      arr.push({ date: d.toISOString().slice(0, 10), label: fmtLabel(d.toISOString().slice(0, 10)) });
    }
    return arr;
  }, [selectedDate, horizon, isMobile]);

  const getShift = (userId, date) => (estMasque(userId) ? undefined : indexEtab.duJour(userId, date)[0]);
  const getShiftsDay = (userId, date) => (estMasque(userId) ? [] : indexEtab.duJour(userId, date).slice());
  const libelleFermeture = (date) => {
    if (!maisonFermee(maison.fermetures, date)) return null;
    return periodeDe(maison.fermetures, date)?.motif || 'Fermé';
  };

  // calcHeures (durée du relevé CCNT) vient de soldesHeures.js : le solde du
  // mois et l'export salaires comptent les heures faites avec la même mesure.
  const dureeLisible = (h) => {
    if (h == null || !Number.isFinite(Number(h))) return '-';
    return Number(h) < 0 ? `${Number(h).toFixed(1)} h` : formatDuree(h);
  };

  // ─── Calculs heures par employé ───
  // Semaine = total des 7 jours affichés (DAYS) - change avec la navigation hebdo.
  // Mois = total du mois calendaire de selectedDate - change avec la navigation hebdo.
  // Tous les hooks doivent rester au top niveau du composant (pas après early return).
  const weeklyHoursByUser = React.useMemo(() => {
    const out = {};
    employees.forEach(emp => {
      let total = 0;
      DAYS.forEach(d => {
        indexEtab.duJour(emp.id, d.date).forEach(sh => {
          const h = parseFloat(calcHeures(sh.debut, sh.fin, sh.pause));
          if (!isNaN(h)) total += h;
        });
      });
      out[emp.id] = total;
    });
    return out;
  }, [employees, DAYS, indexEtab]);

  const monthlyHoursByUser = React.useMemo(() => {
    // Mois calendaire de selectedDate (premier jour de la semaine affichée)
    const ref = new Date(selectedDate + 'T12:00:00');
    const year = ref.getFullYear();
    const month = ref.getMonth(); // 0-indexed
    const out = {};
    employees.forEach(emp => {
      let total = 0;
      indexEtab.dePersonne(emp.id).forEach(sh => {
        const d = new Date(sh.date + 'T12:00:00');
        if (d.getFullYear() === year && d.getMonth() === month) {
          const h = parseFloat(calcHeures(sh.debut, sh.fin, sh.pause));
          if (!isNaN(h)) total += h;
        }
      });
      out[emp.id] = total;
    });
    return out;
  }, [employees, indexEtab, selectedDate]);

  // ─── Grille, lot L5 (composition de l'écran 11) ───
  // Lignes affichées (masques et filtre de groupe), leurs horaires, la ligne
  // « À pourvoir », les heures dues sous chaque nom et le total du jour en
  // pied. Le coût par jour vient de la carte du coût du personnel (direction
  // seule, onParJour) : la grille ne lit rien de la Comptabilité.
  const joursGrille = DAYS.map(d => d.date);
  const debutGrille = joursGrille[0];
  const finGrille = joursGrille[joursGrille.length - 1];
  const lignesGrille = employees.filter(e => passeFiltre(e.id));
  const cleLignesGrille = lignesGrille.map(e => e.id).join(',');
  const shiftsGrille = React.useMemo(() => {
    const ids = new Set(cleLignesGrille ? cleLignesGrille.split(',') : []);
    return planningEtab.filter(s => ids.has(s.userId));
  }, [planningEtab, cleLignesGrille]);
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
  const [coutJours, setCoutJours] = React.useState(null);
  // Ce que la carte du coût ne compte pas : un groupe filtré, des personnes
  // masquées qui ont des horaires sur la période.
  const masquesAvecHoraires = planningEtab.some(s => estMasque(s.userId) && s.date >= debutGrille && s.date <= finGrille);
  const porteeCout = [
    groupesActifs && filtreEffectif !== 'tous' && (filtreEffectif === 'sans'
      ? <span key="g">Personnes sans catégorie seulement.</span>
      : <React.Fragment key="g"><span>Catégorie affichée seulement :</span> <span data-no-translate>{groupesEtab.groupes.find(g => g.id === filtreEffectif)?.nom || ''}</span>.</React.Fragment>),
    masquesAvecHoraires && <span key="m">Sans les personnes masquées du planning.</span>,
  ].filter(Boolean);

  // Constats de conformité CCNT de la période affichée, pour qui écrit le
  // planning : la grille (semaines affichées) ou, au téléphone, la semaine du
  // jour lu. Marques par case et panneau « Conformité CCNT ».
  const periodeCcnt = isMobile
    ? { debut: lundiCcnt(mobileDate), fin: decalerCcnt(lundiCcnt(mobileDate), 6) }
    : { debut: DAYS[0]?.date, fin: DAYS[DAYS.length - 1]?.date };
  const constatsCcnt = React.useMemo(() => (canWrite && periodeCcnt.debut ? analyserEquipe({
    userIds: employees.map(e => e.id),
    shifts: planningEtab,
    absences: absencesCcnt,
    debut: periodeCcnt.debut,
    fin: periodeCcnt.fin,
    ...reglagesCcnt,
  }) : []), [canWrite, employees, planningEtab, absencesCcnt, periodeCcnt.debut, periodeCcnt.fin, reglagesCcnt.heuresSemaine, reglagesCcnt.saisonnier]);
  const constatsCcntCase = React.useMemo(() => constatsParCase(constatsCcnt), [constatsCcnt]);

  // Publication (lot C de l'audit), pour qui écrit le planning : les semaines
  // que touchent les jours affichés, ou au téléphone la semaine du jour lu.
  // L'état et le bouton de la barre, la marque des horaires changés depuis la
  // publication, le point CCNT du délai de deux semaines. Les écarts se
  // comptent sur tous les horaires de la maison, comme l'instantané de la base.
  const cleSemainesPub = (isMobile ? [lundiCcnt(mobileDate)] : semainesDes(joursGrille)).join(',');
  const etatsPub = React.useMemo(() => (canWrite && publicationPrete && cleSemainesPub
    ? cleSemainesPub.split(',').map(semaine => etatSemaine({ semaine, publications: publicationsEtab.publications, horaires: planningEtab, aujourdhui: todayStr }))
    : []), [canWrite, publicationPrete, cleSemainesPub, publicationsEtab.publications, planningEtab, todayStr]);
  const barrePub = etatBarre(etatsPub);
  const marquesPub = React.useMemo(() => marquesChangement(etatsPub), [etatsPub]);
  const pointsCcntPub = React.useMemo(() => constatsDelai(etatsPub, TEXTES_CCNT.delaiPublication), [etatsPub]);
  // Côté employé (« Mes horaires ») : l'état d'une semaine qu'il parcourt.
  const publicationEmploye = publicationPrete
    ? (semaine) => etatEmploye({ semaine, publications: publicationsEtab.publications, aPublie: publicationsEtab.aPublie, horaires: planningEtab, aujourdhui: todayStr })
    : null;

  // Mois courant en label fr (ex: "avril 2026")
  const currentMonthLabel = React.useMemo(() => {
    const ref = new Date(selectedDate + 'T12:00:00');
    return ref.toLocaleDateString('fr-CH', { month: 'long', year: 'numeric' });
  }, [selectedDate]);

  const deleteShift = async (id) => {
    if (!canWrite || !confirmLegacy('Supprimer cet horaire ?')) return;
    if (legacySB) {
      try {
        await legacySB.db.deleteShift(id);
        // Optimistic update local (realtime fera aussi le refresh)
        setPlanning(prev => prev.filter(s => s.id !== id));
      } catch (err) {
        notifyLegacy('Suppression impossible. ' + messageErreur(err, 'planning'), 'error');
        return;
      }
    } else {
      setPlanning(prev => prev.filter(s => s.id !== id));
    }
    setShowDetailModal(false);
  };

  // Toucher une case ouvre la saisie en un geste : on choisit un modèle, c'est
  // posé. Sans personne (ajout depuis la vue du jour), on la choisit d'abord.
  const openAddPrefill = (userId = '', date = selectedDate) => {
    setSaisieRapide({ userId, date: date || selectedDate });
  };

  // « Autre horaire » : le formulaire complet, prérempli pour cette case.
  const openNouvelHoraire = (userId, date) => {
    setEditForm({ userId: userId || '', date: date || selectedDate, debut: '09:00', fin: '17:00', pause: 30, typeShift: 'simple', statut: 'confirmé', poste: '' });
    setShowDetailModal(false);
    setShowEditModal(true);
  };

  // Mode remplissage : chaque case touchée reçoit le modèle choisi.
  const remplirCase = (userId, date) => ecritures.poserModele(remplissage, userId, date);

  // Clic sur un shift existant → édition directe (plus de modale Détail intermédiaire côté planning).
  const openEditShift = (shift) => {
    setEditForm({ ...shift });
    setShowDetailModal(false);
    setShowEditModal(true);
  };

  const saveShift = async () => {
    if (!editForm.userId || !editForm.date || !editForm.debut || !editForm.fin) {
      alertLegacy('Veuillez remplir employé, date, heure de début et heure de fin.');
      return;
    }
    // Chevauchement : la règle de la saisie groupée (controleHoraire.js). La
    // fenêtre reste ouverte et le dit sous les champs.
    if (controleHoraire({ horaire: editForm, existants: planningEtab, absences: absencesVisibles }).conflit) {
      notifyLegacy('Ce créneau chevauche un autre horaire de la même personne ce jour-là.', 'warning');
      return;
    }
    // Revenir sans enregistrer : la fenêtre de saisie reste ouverte.
    const conforme = confirmerCcnt({ ajouts: [{ ...editForm, etablissementId: editForm.etablissementId || etabId }] });
    if (conforme !== true && !(await conforme)) return;
    if (legacySB) {
      try {
        if (editForm.id) {
          const updated = await legacySB.db.updateShift(editForm.id, editForm);
          const mapped = legacySB.db.mapShiftFromDB(updated);
          setPlanning(prev => prev.map(s => s.id === mapped.id ? mapped : s));
        } else {
          const created = await legacySB.db.createShift({ ...editForm, etablissementId: etabId });
          const mapped = legacySB.db.mapShiftFromDB(created);
          setPlanning(prev => [...prev, mapped]);
        }
      } catch (err) {
        notifyLegacy('Enregistrement impossible. ' + messageErreur(err, 'planning'), 'error');
        return;
      }
    } else {
      // fallback local
      if (editForm.id) {
        setPlanning(prev => prev.map(s => s.id === editForm.id ? { ...editForm } : s));
      } else {
        setPlanning(prev => [...prev, { ...editForm, id: 's' + Date.now(), etablissementId: etabId }]);
      }
    }
    setShowEditModal(false);
    setEditForm(null);
  };

  const nowTime = () => {
    const n = new Date();
    return `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}`;
  };

  // ─── Pointage arrivée/départ : ne JAMAIS bloquer un punch ───
  // Online : RPC serveur inchangée (heure Zurich générée côté base, anti-double).
  // Hors-ligne ou réseau défaillant (timeout 8 s) : le punch part en file
  // IndexedDB, horodaté au moment du geste, puis rejoué au retour du réseau via
  // la RPC idempotente pointer_offline (zéro doublon même si l'appel online
  // avait abouti côté serveur malgré le timeout). Une erreur MÉTIER (déjà
  // pointé...) reste affichée : seule une défaillance réseau bascule sur la file.
  const applyPunchPatch = (shiftId, patch) => {
    setPlanning(prev => prev.map(s => s.id === shiftId ? { ...s, ...patch } : s));
    setSelectedShift(prev => prev && prev.id === shiftId ? { ...prev, ...patch } : prev);
  };

  const pointer = async (shift, type) => {
    const label = type === 'arrivee' ? 'arrivée' : 'départ';
    // Pointage à la borne seulement (Réglages > Planning > Pointage) : le
    // bouton le dit au lieu de pointer. La base refuse aussi (borne_seulement).
    if (maison.pointage.borneSeulement) { notifyLegacy(MESSAGE_BORNE, 'info'); return; }
    if (!legacySB) {
      // Mode démo sans bridge : comportement historique conservé.
      const t = nowTime();
      applyPunchPatch(shift.id, type === 'arrivee' ? { pointageDebut: t } : { pointageFin: t, pointageFinAuto: false });
      return;
    }
    const cle = `${shift.id}:${type}`;
    if (punchEnCoursRef.current.has(cle)) return;
    punchEnCoursRef.current.add(cle);
    try {
      const res = await punchOnlineOrQueue({
        call: () => (type === 'arrivee' ? legacySB.db.pointerArrivee(shift.id) : legacySB.db.pointerDepart(shift.id)),
        shiftId: shift.id,
        type,
        userId: user?.id || null,
        etablissementId: shift.etablissementId || etabId || null,
      });
      if (res.mode === 'online') {
        const mapped = legacySB.db.mapShiftFromDB(res.row);
        setPlanning(prev => prev.map(s => s.id === shift.id ? mapped : s));
        setSelectedShift(mapped);
      } else {
        // Hors-ligne : heure optimiste affichée, punch en file (rejeu auto).
        applyPunchPatch(shift.id, type === 'arrivee'
          ? { pointageDebut: res.queued.optimisticTime }
          : { pointageFin: res.queued.optimisticTime, pointageFinAuto: false });
        notifyLegacy('Pointage enregistré : il sera synchronisé au retour du réseau', 'warning');
      }
    } catch (err) {
      notifyLegacy(estRefusBorne(err) ? MESSAGE_BORNE : `Pointage (${label}) non enregistré. ` + messageErreur(err, 'pointage'), estRefusBorne(err) ? 'info' : 'error');
    } finally {
      punchEnCoursRef.current.delete(cle);
    }
  };

  const pointerArrivee = (shift) => pointer(shift, 'arrivee');
  const pointerDepart = (shift) => pointer(shift, 'depart');

  // Arrivée sans horaire prévu, même chemin que le tableau de bord
  // (pointageDuJour.js) : horaire provisoire affiché, puis celui du serveur ;
  // hors-ligne, il reste affiché et part en file.
  const pointerHorsPlanning = async () => {
    if (!legacySB || horsPlanningEnCoursRef.current) return;
    if (maison.pointage.borneSeulement) { notifyLegacy(MESSAGE_BORNE, 'info'); return; }
    horsPlanningEnCoursRef.current = true;
    const provisoire = horaireHorsPlanning({ etablissementId: etabId, userId: user.id, date: zurichToday() });
    setPlanning(prev => [...prev, provisoire]);
    try {
      const res = await envoyerHorsPlanning(legacySB, provisoire);
      if (res.mode === 'online') {
        const mapped = legacySB.db.mapShiftFromDB(res.row);
        setPlanning(prev => prev.map(s => s.id === provisoire.id ? mapped : s));
      } else {
        notifyLegacy('Pointage enregistré : il sera synchronisé au retour du réseau', 'warning');
      }
    } catch (err) {
      setPlanning(prev => prev.filter(s => s.id !== provisoire.id));
      notifyLegacy(estRefusBorne(err) ? MESSAGE_BORNE : 'Pointage (arrivée) non enregistré. ' + messageErreur(err, 'pointage'), estRefusBorne(err) ? 'info' : 'error');
    } finally {
      horsPlanningEnCoursRef.current = false;
    }
  };

  const resetPointage = async (shift) => {
    if (!confirmLegacy('Réinitialiser le pointage ?')) return;
    if (legacySB) {
      try {
        const row = await legacySB.db.updateShift(shift.id, { pointageDebut: null, pointageFin: null });
        const mapped = legacySB.db.mapShiftFromDB(row);
        setPlanning(prev => prev.map(s => s.id === shift.id ? mapped : s));
        setSelectedShift(mapped);
      } catch (err) {
        notifyLegacy(messageErreur(err, 'planning'), 'error');
      }
    } else {
      setPlanning(prev => prev.map(s => s.id === shift.id ? { ...s, pointageDebut: null, pointageFin: null } : s));
      setSelectedShift(prev => prev ? { ...prev, pointageDebut: null, pointageFin: null } : prev);
    }
  };

  // ─── Correction manuelle du pointage (manager seulement) ───
  // Permet de saisir les heures à la main quand un employé a oublié de pointer.
  // Contrairement au pointage RPC (heure générée côté serveur), c'est ici une action
  // de manager qui écrit directement les champs pointage_debut / pointage_fin.
  const openPointageEdit = (shift) => {
    setPointageEditForm({
      debut: shift.pointageDebut || '',
      fin: shift.pointageFin || '',
    });
    setPointageEditMode(true);
  };

  const cancelPointageEdit = () => {
    setPointageEditMode(false);
    setPointageEditForm({ debut: '', fin: '' });
  };

  const savePointageEdit = async () => {
    if (!selectedShift) return;
    const newDebut = pointageEditForm.debut?.trim() || null;
    const newFin = pointageEditForm.fin?.trim() || null;
    // Validation : fin doit être après debut quand les deux sont renseignés
    if (newDebut && newFin && newFin < newDebut) {
      alertLegacy('Le pointage de départ doit être après l\'arrivée.');
      return;
    }
    // Validation : pas de fin sans début
    if (newFin && !newDebut) {
      alertLegacy('Renseignez d\'abord l\'heure d\'arrivée.');
      return;
    }
    setPointageEditSaving(true);
    try {
      if (legacySB) {
        const row = await legacySB.db.updateShift(selectedShift.id, {
          pointageDebut: newDebut,
          pointageFin: newFin,
          // Une correction confirme ou remplace un départ clos d'office.
          ...(selectedShift.pointageFinAuto ? { pointageFinAuto: false } : {}),
        });
        const mapped = legacySB.db.mapShiftFromDB(row);
        setPlanning(prev => prev.map(s => s.id === selectedShift.id ? mapped : s));
        setSelectedShift(mapped);
      } else {
        setPlanning(prev => prev.map(s => s.id === selectedShift.id ? { ...s, pointageDebut: newDebut, pointageFin: newFin, pointageFinAuto: false } : s));
        setSelectedShift(prev => prev ? { ...prev, pointageDebut: newDebut, pointageFin: newFin, pointageFinAuto: false } : prev);
      }
      setPointageEditMode(false);
      notifyLegacy('Pointage corrigé manuellement', 'success');
    } catch (err) {
      notifyLegacy(messageErreur(err, 'planning'), 'error');
    } finally {
      setPointageEditSaving(false);
    }
  };

  // ═══════════════ DUPLICATION ═══════════════

  // ─── État pour la correction manuelle du pointage ───
  // Le pointage normal passe par RPC Supabase (heures générées côté serveur,
  // anti-fraude). Cette correction est réservée aux managers et permet de
  // saisir/effacer manuellement les heures quand un employé a oublié de pointer.
  const [pointageEditMode, setPointageEditMode] = React.useState(false);
  const [pointageEditForm, setPointageEditForm] = React.useState({ debut: '', fin: '' });
  const [pointageEditSaving, setPointageEditSaving] = React.useState(false);

  // « Dupliquer vers… » (mode sélection) : copie des horaires sélectionnés
  // vers plusieurs jours × employés (DupliquerVersModal). Horaires cochés | null.
  const [demultSources, setDemultSources] = React.useState(null);

  // ─── État pour la suppression multiple (Axe 2) ───
  // Mode sélection : des cases à cocher apparaissent sur chaque horaire, une barre
  // d'action sticky propose « Supprimer la sélection (N) » → une seule requête
  // delete().in('id', [...]). Réservé à canWrite (droit « gérer » du module planning).
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState(new Set());
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = React.useState(false);
  const [bulkDeleting, setBulkDeleting] = React.useState(false);


  // ─── État pour la saisie groupée d'horaires (Axe 3) ───
  // Crée des horaires pour plusieurs employés × une plage de dates (filtrée par jours
  // de semaine) × un créneau commun, en une seule requête insert([...]).
  const [showBatchModal, setShowBatchModal] = React.useState(false);
  // La fenêtre se ferme pendant l'enregistrement : une saisie finie ensuite ne
  // referme pas une saisie rouverte entre-temps (numéro d'ouverture).
  const batchOuvertureRef = React.useRef(0);
  const [batchUserIds, setBatchUserIds] = React.useState(new Set());
  const [batchStart, setBatchStart] = React.useState(selectedDate);
  const [batchEnd, setBatchEnd] = React.useState(selectedDate);
  const [batchWeekdays, setBatchWeekdays] = React.useState(new Set([0, 1, 2, 3, 4, 5, 6]));
  const [batchTypeShift, setBatchTypeShift] = React.useState('simple');
  const [batchDebut, setBatchDebut] = React.useState('09:00');
  const [batchFin, setBatchFin] = React.useState('17:00');
  const [batchPause, setBatchPause] = React.useState(30);
  const [batchPoste, setBatchPoste] = React.useState('');
  const [batchConflictMode, setBatchConflictMode] = React.useState('skip'); // 'skip' = ignorer+signaler | 'replace' = écraser
  // Modèle à plusieurs créneaux choisi (Coupure) : ses créneaux remplacent les heures saisies.
  const [batchModele, setBatchModele] = React.useState(null);
  const [batchSaving, setBatchSaving] = React.useState(false);
  // Saisie groupée sur une autre période : ses horaires et le contexte des
  // règles CCNT sont lus avant que « Créer » ne parte (lot E).
  const groupeeDebut = showBatchModal && DATE_ISO.test(batchStart || '') ? batchStart : null;
  React.useEffect(() => { if (groupeeDebut) assurerHoraires(contexteEcriture(groupeeDebut)); }, [groupeeDebut, assurerHoraires]);
  const groupeePrete = !groupeeDebut || horairesCouvrent(contexteEcriture(groupeeDebut));

  // ─── Glisser-déposer des horaires (grille semaine, ordinateur et iPad) ───
  // Réservé à qui gère le planning, hors sélection et hors pinceau. La règle
  // (regleDepot) se lit sur l'état du dernier rendu ; un horaire dont une
  // écriture est en cours ne s'attrape pas.
  const glisserActif = canWrite && !isMobile && activeTab === 'planning' && !selectionMode && !remplissage;
  const glisser = useGlisserHoraires({
    actif: glisserActif,
    attrapable: (h) => !ecritures.estEnCours(h.id),
    horaireDe: (id) => planningEtab.find(s => s.id === id) || null,
    evaluer: (horaire, cle, copie) => {
      const cible = lireCase(cle);
      const a = cible && absenceDe(absencesVisibles, cible.userId, cible.date);
      return regleDepot({ horaire, cible, copie, existants: planningEtab, absence: a ? metaMotif(a.motif).label : null });
    },
    onDeposer: ecritures.deposer,
  });
  // Le bandeau du dernier geste s'en va quand on quitte la grille.
  const { fermerBandeau } = ecritures;
  React.useEffect(() => { if (ecran !== 'planning') fermerBandeau(); }, [ecran, fermerBandeau]);
  // Il s'en va aussi au geste suivant : ouvrir une fenêtre ou un mode qui écrit
  // des horaires. Son « Annuler » viserait sinon un geste qui n'est plus le dernier.
  const ouvertures = [showEditModal, showDetailModal, !!saisieRapide, !!remplissage, selectionMode, showBatchModal, !!demultSources, showDupliquer];
  const ouverturesRef = React.useRef(ouvertures);
  React.useEffect(() => {
    if (ouvertures.some((v, i) => v && !ouverturesRef.current[i])) fermerBandeau();
    ouverturesRef.current = ouvertures;
  });

  // La fenêtre « À traiter » se ferme quand plus rien n'attend : une demande
  // arrivée plus tard ne la rouvre pas d'elle-même.
  const resteATraiter = absencesEtab.demandes.length
    + (echanges.statut === 'pret' ? echanges.echanges.filter(e => e.statut === 'repris').length : 0);
  React.useEffect(() => { if (!resteATraiter) setATraiterOuvert(false); }, [resteATraiter]);

  // Coût de la période affichée en une ligne au-dessus de la grille, rendu
  // par la carte du coût (onResume) ; null tant qu'il n'est pas calculé.
  const [resumeCout, setResumeCout] = React.useState(null);

  // Grille lisible au clavier et au lecteur d'écran (lot B de l'audit du
  // planning) : préfixe des ids de noms, libellés communs des cases, et un
  // seul arrêt de tabulation pour qui peut agir sur la grille.
  const idPl = React.useId();
  const libelles = React.useMemo(() => libellesHoraires(`${idPl}lbl-`), [idPl]);
  const clavier = useGrilleClavier(canWrite);

  // Loading guard APRÈS tous les hooks (sinon React error #310 : hooks appelés de manière conditionnelle)
  if (loading) return <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text2)' }}>Chargement…</div>;

  // ─── Navigation temporelle (semaine précédente / suivante / aujourd'hui) ───
  const shiftWeek = (delta) => {
    const d = new Date(selectedDate + 'T12:00:00');
    d.setDate(d.getDate() + delta * 7);
    setSelectedDate(d.toISOString().slice(0, 10));
  };
  const goToCurrentWeek = () => setSelectedDate(getMondayOfCurrentWeek());
  // Navigation jour (mobile) : avance/recule d'une journée, et retour à aujourd'hui.
  const shiftMobileDay = (delta) => {
    const d = new Date(mobileDate + 'T12:00:00');
    d.setDate(d.getDate() + delta);
    setMobileDate(d.toISOString().slice(0, 10));
  };
  const goToTodayMobile = () => setMobileDate(todayStr);
  // Libellé « Semaine du JJ mois » à partir du premier jour affiché
  const weekRangeLabel = new Date(selectedDate + 'T12:00:00').toLocaleDateString('fr-CH', { day: 'numeric', month: 'long' });

  // ═══════════════ SUPPRESSION MULTIPLE (Axe 2) ═══════════════

  // Horaires actuellement visibles dans la vue planning - base du « tout sélectionner ».
  // En mobile, l'unité affichée est le jour ; en desktop, la plage de jours de la grille.
  const visibleShifts = isMobile
    ? planningVisible.filter(s => s.date === mobileDate)
    : planningVisible.filter(s => DAYS.some(d => d.date === s.date));

  const toggleSelectionMode = () => {
    setSelectionMode(prev => {
      if (prev) setSelectedIds(new Set()); // on quitte → on vide la sélection
      return !prev;
    });
  };

  const toggleShiftSelected = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = visibleShifts.length > 0 && visibleShifts.every(s => selectedIds.has(s.id));
  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(visibleShifts.map(s => s.id)));
  };

  const doBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkDeleting(true);
    try {
      if (legacySB) {
        await legacySB.db.deleteShifts(ids); // une seule requête delete().in('id', [...])
      }
      const idSet = new Set(ids);
      setPlanning(prev => prev.filter(s => !idSet.has(s.id)));
      notifyLegacy(`${ids.length} horaire${ids.length > 1 ? 's' : ''} supprimé${ids.length > 1 ? 's' : ''}`, 'success');
      setSelectedIds(new Set());
      setSelectionMode(false);
      setShowBulkDeleteConfirm(false);
    } catch (err) {
      notifyLegacy('Suppression impossible. ' + messageErreur(err, 'planning'), 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  // ═══════════════ SAISIE GROUPÉE (Axe 3) ═══════════════

  const openBatchModal = () => {
    const premier = modeles.find(m => m.segments.length === 1) || null;
    const seg = premier?.segments[0];
    setBatchUserIds(new Set());
    setBatchStart(selectedDate);
    setBatchEnd(ajouterJoursIso(selectedDate, 6));
    setBatchWeekdays(new Set([0, 1, 2, 3, 4, 5, 6]));
    setBatchTypeShift(seg?.typeShift || 'simple');
    setBatchDebut(seg?.debut || '09:00');
    setBatchFin(seg?.fin || '17:00');
    setBatchPause(seg?.pause ?? 30);
    setBatchModele(null);
    setBatchPoste('');
    setBatchConflictMode('skip');
    batchOuvertureRef.current += 1;
    setShowBatchModal(true);
  };

  // Créneaux posés par la saisie groupée : ceux du modèle à plusieurs créneaux
  // choisi, sinon le créneau saisi.
  const batchSegments = () => (batchModele
    ? batchModele.segments
    : [{ typeShift: batchTypeShift, debut: batchDebut, fin: batchFin, pause: batchPause }]);

  const toggleBatchUser = (uid) => {
    setBatchUserIds(prev => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid); else next.add(uid);
      return next;
    });
  };

  const toggleBatchWeekday = (idx) => {
    setBatchWeekdays(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  // Construit les dates de la plage [batchStart, batchEnd] filtrées par jours de semaine.
  // Indice ISO : 0=lundi … 6=dimanche. Garde-fou : 366 jours max.
  const buildBatchDates = () => {
    if (!batchStart || !batchEnd) return [];
    const start = new Date(batchStart + 'T12:00:00');
    const end = new Date(batchEnd + 'T12:00:00');
    if (end < start) return [];
    const dates = [];
    const cursor = new Date(start);
    for (let i = 0; i < 366 && cursor <= end; i++) {
      const jsDay = cursor.getDay(); // 0=dim … 6=sam
      const isoDay = jsDay === 0 ? 6 : jsDay - 1; // 0=lun … 6=dim
      if (batchWeekdays.has(isoDay)) dates.push(cursor.toISOString().slice(0, 10));
      cursor.setDate(cursor.getDate() + 1);
    }
    return dates;
  };

  const doBatchCreate = async () => {
    if (batchUserIds.size === 0) { alertLegacy('Sélectionnez au moins une personne.'); return; }
    const segments = batchSegments();
    if (segments.some(s => !s.debut || !s.fin)) { alertLegacy('Renseignez le créneau (début et fin).'); return; }
    const dates = buildBatchDates();
    if (dates.length === 0) { alertLegacy('Aucune date valide (vérifie la plage et les jours sélectionnés).'); return; }

    const ouverture = batchOuvertureRef.current;
    setBatchSaving(true);
    const toCreate = [];
    const idsToRemove = new Set();
    let skipped = 0;
    // Jour d'absence (congé, formation, absence acceptée) : sauté et compté,
    // comme dans la duplication.
    const absents = casesAbsentes(batchUserIds, dates, estAbsent);
    try {
      for (const uid of batchUserIds) {
        for (const date of dates) {
          if (absents.has(cleCase(uid, date))) continue;
          for (const seg of segments) {
            // Conflit = chevauchement horaire uniquement. Un horaire existant qui ne
            // chevauche pas le nouveau créneau (ex. midi déjà posé, on ajoute le soir)
            // est conservé → le service coupé reste possible. Un horaire déjà
            // pointé n'est jamais remplacé.
            const overlapping = indexEtab.duJour(uid, date).filter(s => shiftsOverlap(s.debut, s.fin, seg.debut, seg.fin));
            if (overlapping.length > 0) {
              if (batchConflictMode === 'skip' || overlapping.some(ex => ex.pointageDebut || ex.pointageFin)) { skipped += 1; continue; }
              // 'replace' : on ne supprime que les horaires qui se chevauchent
              overlapping.forEach(ex => idsToRemove.add(ex.id));
            }
            toCreate.push({
              etablissementId: etabId,
              userId: uid,
              date,
              debut: seg.debut,
              fin: seg.fin,
              pause: seg.pause || 0,
              poste: batchPoste || '',
              typeShift: seg.typeShift || 'simple',
              statut: 'confirmé',
              pointageDebut: null,
              pointageFin: null,
            });
          }
        }
      }

      if (toCreate.length === 0) {
        notifyLegacy(skipped > 0 ? `Aucun horaire créé - ${skipped} conflit(s) ignoré(s).` : 'Aucun horaire à créer.', 'warning');
        setBatchSaving(false);
        return;
      }

      // Revenir sans enregistrer : la fenêtre de saisie groupée reste ouverte.
      const conforme = confirmerCcnt({ ajouts: toCreate, retraits: Array.from(idsToRemove) });
      if (conforme !== true && !(await conforme)) return;

      let createdShifts = [];
      if (legacySB) {
        // 'replace' : suppression en masse des conflits (1 requête) avant l'insert en masse
        if (idsToRemove.size > 0) await legacySB.db.deleteShifts(Array.from(idsToRemove));
        const rows = await legacySB.db.createShifts(toCreate);
        createdShifts = (rows || []).map(r => legacySB.db.mapShiftFromDB(r));
      } else {
        createdShifts = toCreate.map((s, i) => ({ ...s, id: 'sb' + Date.now() + '-' + i }));
      }

      setPlanning(prev => [...prev.filter(s => !idsToRemove.has(s.id)), ...createdShifts]);

      const empCount = batchUserIds.size;
      let msg = `${createdShifts.length} horaire${createdShifts.length > 1 ? 's' : ''} créé${createdShifts.length > 1 ? 's' : ''} pour ${empCount} employé${empCount > 1 ? 's' : ''} sur ${dates.length} jour${dates.length > 1 ? 's' : ''}`;
      if (idsToRemove.size > 0) msg += ` (${idsToRemove.size} remplacé${idsToRemove.size > 1 ? 's' : ''})`;
      if (skipped > 0) msg += ` - ${skipped} conflit${skipped > 1 ? 's' : ''} ignoré${skipped > 1 ? 's' : ''}`;
      if (absents.size > 0) msg += `, ${absents.size} ${accord(absents.size, 'jour d\'absence sauté', 'jours d\'absence sautés')}`;
      notifyLegacy(msg, 'success');
      if (batchOuvertureRef.current === ouverture) setShowBatchModal(false);
    } catch (err) {
      notifyLegacy('Saisie groupée impossible. ' + messageErreur(err, 'planning'), 'error');
    } finally {
      setBatchSaving(false);
    }
  };

  // ─── « Dupliquer vers… » depuis le mode sélection ───
  // Les horaires sélectionnés vers N employés × N jours cochés
  // (DupliquerVersModal, plan planCopieVers : un horaire pointé n'est jamais remplacé).
  const openDuplicateSelection = () => {
    const sources = planningEtab.filter(s => selectedIds.has(s.id));
    if (sources.length === 0) { notifyLegacy('Sélectionnez au moins un horaire.', 'warning'); return; }
    setDemultSources(sources);
  };

  // Après une duplication de la fenêtre Dupliquer encore ouverte : la grille
  // montre le résultat (semaine suivante après « Copier sur la suivante »),
  // et l'accueil ouvre « Faire le planning ».
  const apresDuplication = (action) => {
    if (action === 'suivante') {
      if (isMobile) setMobileDate(d => ajouterJoursIso(d, 7));
      else setSelectedDate(d => ajouterJoursIso(d, 7));
    }
    if (ecran !== 'planning') setEcran('planning');
  };
  // Sur téléphone, la semaine de la fenêtre est celle du jour affiché.
  const lundiDe = (iso) => ajouterJoursIso(iso, -((new Date(iso + 'T12:00:00').getDay() + 6) % 7));
  // « Dupliquer » s'ouvre une fois lues les huit semaines que « Reprendre la
  // semaine du … » propose (lot E). Lecture en échec : la fenêtre s'ouvre et
  // le dit (nonActualise).
  const ouvrirDupliquer = () => {
    if (lectureEchec) { setShowDupliquer(true); return; }
    assurerHoraires(besoinReprendre(isMobile ? lundiDe(mobileDate) : selectedDate)).then(() => setShowDupliquer(true));
  };

  // ═══════════════ EXPORT CCNT ═══════════════
  // Conforme aux art. 15 et 21 CCNT hôtellerie-restauration suisse

  const openCCNTModal = () => {
    setCcntEmployeeId(equipe[0]?.id || null);
    setCcntMonth(todayStr.slice(0, 7));
    setShowCCNTModal(true);
  };

  // Paramètres CCNT (durée contractuelle hebdo selon type d'établissement)
  const getHeuresContractuelles = () => heuresContractuelles(etablissement);

  // Calcul du relevé CCNT pour un employé sur un mois donné
  const buildCCNTData = () => {
    if (!ccntEmployeeId) return null;
    const emp = demoData.utilisateurs.find(u => u.id === ccntEmployeeId);
    if (!emp) return null;

    const heuresHebdo = getHeuresContractuelles();
    const heuresParJour = heuresHebdo / 5; // 5 jours ouvrés (42h/5 = 8.4h)

    // Toutes les dates du mois
    const [y, m] = ccntMonth.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const jours = [];
    let totalMois = 0;
    let totalPrev = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dateObj = new Date(dateStr + 'T12:00:00');
      const dayName = dateObj.toLocaleDateString('fr-CH', { weekday: 'short' });
      // Tous les horaires du jour : un service coupé (midi et soir) compte ses
      // deux créneaux. Le premier reste la référence de l'affichage du relevé.
      const shiftsJour = planning
        .filter(s => s.userId === ccntEmployeeId && s.date === dateStr && (s.etablissementId || 'etab-1') === etabId)
        .sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
      const shift = shiftsJour[0] || null;

      let heuresPrev = 0, heuresReel = 0;
      shiftsJour.forEach(sh => {
        heuresPrev += parseFloat(calcHeures(sh.debut, sh.fin, sh.pause)) || 0;
        if (sh.pointageDebut && sh.pointageFin) {
          heuresReel += parseFloat(calcHeures(sh.pointageDebut, sh.pointageFin, sh.pause)) || 0;
        }
      });

      totalPrev += heuresPrev;
      totalMois += heuresReel;

      jours.push({
        date: dateStr,
        jour: d,
        dayName: dayName.charAt(0).toUpperCase() + dayName.slice(1),
        isWeekend: dateObj.getDay() === 0 || dateObj.getDay() === 6,
        shift,
        shifts: shiftsJour,
        heuresPrev,
        heuresReel,
      });
    }

    // Calcul par semaine (pour voir dépassement 42h/sem)
    const semaines = [];
    let currentSemaine = { debut: null, fin: null, heures: 0, depassement: 0 };
    jours.forEach(j => {
      const d = new Date(j.date + 'T12:00:00');
      const dayOfWeek = d.getDay() === 0 ? 7 : d.getDay();
      if (dayOfWeek === 1 || !currentSemaine.debut) {
        if (currentSemaine.debut) semaines.push(currentSemaine);
        currentSemaine = { debut: j.date, fin: j.date, heures: 0, depassement: 0 };
      }
      currentSemaine.fin = j.date;
      currentSemaine.heures += j.heuresReel;
    });
    if (currentSemaine.debut) semaines.push(currentSemaine);
    semaines.forEach(s => {
      s.depassement = Math.max(0, s.heures - heuresHebdo);
    });

    // Solde mensuel d'heures supplémentaires
    const heuresAttendues = semaines.reduce((sum, s) => sum + Math.min(s.heures, heuresHebdo) + s.depassement, 0);
    const soldeHeuresSupp = semaines.reduce((sum, s) => sum + s.depassement, 0);
    const soldeCumule = parseFloat(ccntSoldePrec || 0) + soldeHeuresSupp;

    return {
      emp,
      etab: etablissement,
      mois: ccntMonth,
      moisLabel: new Date(y, m - 1, 1).toLocaleDateString('fr-CH', { month: 'long', year: 'numeric' }),
      heuresHebdo,
      heuresParJour,
      jours,
      semaines,
      totalPrev: totalPrev.toFixed(2),
      totalMois: totalMois.toFixed(2),
      soldeHeuresSupp: soldeHeuresSupp.toFixed(2),
      soldePrec: parseFloat(ccntSoldePrec || 0).toFixed(2),
      soldeCumule: soldeCumule.toFixed(2),
      vacances: ccntVacances,
      joursRepos: ccntJoursRepos,
      joursFeries: ccntJoursFeries,
    };
  };

  const exportCCNT = (action) => {
    const data = buildCCNTData();
    if (!data) { alertLegacy('Sélectionnez un employé.'); return; }
    const filename = `releve-ccnt-${data.emp.nom}-${data.mois}.pdf`;
    const title = `Relevé mensuel CCNT - ${data.emp.prenom} ${data.emp.nom} - ${data.moisLabel}`;
    setTimeout(() => {
      if (action === 'print') pdfUtils?.printElement('ccnt-print', title, { etablissement, orientation: 'portrait', noBrandHeader: true });
      else pdfUtils?.exportElementToPdf('ccnt-print', filename, { etablissement, title, orientation: 'portrait', noBrandHeader: true, fitOnePage: true });
    }, 100);
  };

  const allShifts = planningVisible
    .filter(s => s.date === pointageDate && passeFiltre(s.userId))
    .sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
  const sectionsPointage = enSections(allShifts, s => s.userId);

  // ── VUE MOBILE : agenda par jour (refonte lisibilité)
  // Une seule journée à la fois, navigation jour sticky, cartes « heure-héros »,
  // bandeau couleur par rôle, résumé de couverture. La grille desktop est inchangée.
  const renderMobilePlanning = () => {
    const dayShifts = planningVisible
      .filter(s => s.date === mobileDate && passeFiltre(s.userId))
      .sort((a, b) => (a.debut || '').localeCompare(b.debut || ''));
    const isToday = mobileDate === todayStr;
    const dayLabel = new Date(mobileDate + 'T12:00:00').toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
    const dayLabelCap = dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1);

    // Résumé de couverture : nb de personnes + répartition par famille de rôle.
    const uniqueEmpIds = [...new Set(dayShifts.map(s => s.userId))];
    const famCount = { cuisine: 0, salle: 0, autre: 0 };
    uniqueEmpIds.forEach(id => {
      const e = demoData.utilisateurs.find(u => u.id === id);
      famCount[roleFamily(e?.role)]++;
    });
    const coverageParts = [];
    if (groupesActifs) {
      // Répartition par groupe (Salle, Cuisine, groupes ajoutés).
      enSections(uniqueEmpIds, id => id).forEach(sec => {
        if (sec.nom) coverageParts.push(`${sec.items.length} ${sec.nom.toLowerCase()}`);
      });
    } else {
      if (famCount.cuisine) coverageParts.push(`${famCount.cuisine} cuisine`);
      if (famCount.salle) coverageParts.push(`${famCount.salle} salle`);
      if (famCount.autre) coverageParts.push(`${famCount.autre} autre${famCount.autre > 1 ? 's' : ''}`);
    }

    return (
      <div style={pls.mobilePlanWrap}>
        {/* En-tête de jour sticky : ‹ jour › + retour à aujourd'hui */}
        <div style={pls.mobileDayNav}>
          <div style={pls.mobileDayNavRow}>
            <button style={pls.mobileNavArrow} onClick={() => shiftMobileDay(-1)} aria-label="Jour précédent">‹</button>
            <div style={pls.mobileDayNavCenter}>
              <span style={{ ...pls.mobileDayName, color: isToday ? 'var(--onglet)' : 'var(--text)' }}>{dayLabelCap}</span>
              {isToday && <span style={pls.mobileTodayChip}>Aujourd'hui</span>}
              {libelleFermeture(mobileDate) && <span style={{ fontSize: 'var(--t1)', color: 'var(--text3)' }}>{libelleFermeture(mobileDate)}</span>}
            </div>
            <button style={pls.mobileNavArrow} onClick={() => shiftMobileDay(1)} aria-label="Jour suivant">›</button>
          </div>
          {/* « Aujourd'hui » et le choix d'un jour, sur une ligne gardée tous
              les jours : la barre collée ne change pas de hauteur. */}
          <div style={pls.mobileJourChoix}>
            <button type="button" style={pls.mobileTodayBtn} onClick={goToTodayMobile} disabled={isToday}>Aujourd'hui</button>
            <input type="date" aria-label="Choisir un jour" value={mobileDate} onChange={e => { if (e.target.value) setMobileDate(e.target.value); }} style={pls.mobileDateInput} />
          </div>
        </div>

        <div style={pls.mobilePlanList} id="planning-print">
          {/* Publication de la semaine du jour lu (lot C), pour qui gère le
              planning : son état et son bouton, sur une rangée. */}
          <BarrePublication barre={barrePub} onPublier={publicationsEtab.publier} />
          {/* Résumé de couverture du jour : qui / combien / quels postes */}
          {uniqueEmpIds.length > 0 && (
            <div style={pls.mobileCoverage}>
              {`${uniqueEmpIds.length} personne${uniqueEmpIds.length > 1 ? 's' : ''}${coverageParts.length ? ', dont ' + coverageParts.join(', ') : ''}`}
            </div>
          )}

          {/* Absents du jour (congé, formation, absence) */}
          {absencesDuJour(absencesVisibles, mobileDate).map(a => {
            const m = metaMotif(a.motif);
            return (
              <div key={a.id} style={{ ...pls.mobileCoverage, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 12px', borderRadius: 'var(--r)', background: m.fond, color: m.texte }}>
                <strong data-no-translate>{userDisplay(a.userId).name}</strong>
                <span>{m.etat} {resteAbsence(a, mobileDate)}</span>
              </div>
            );
          })}

          {/* À pourvoir du jour (lot L5) : même règle que la ligne de la grille. */}
          {(() => {
            const liste = servicesAPourvoir({
              shifts: planningVisible.filter(s => passeFiltre(s.userId)),
              absences: absencesVisibles,
              echanges: echanges.statut === 'pret' ? echanges.echanges : [],
              dates: [mobileDate],
            })[mobileDate];
            if (!liste.length) return null;
            return (
              <div style={pls.aPourvoirMobile} data-a-pourvoir-mobile="">
                <div style={pls.piedTitre}>À pourvoir</div>
                {liste.map(({ shift, raison }) => (
                  <ServiceAPourvoir
                    key={shift.id}
                    shift={shift}
                    raison={raison}
                    qui={prenomDe(shift.userId)}
                    onOuvrir={canWrite && !selectionMode ? openEditShift : null}
                    style={pls.aPourvoirItemMobile}
                  />
                ))}
              </div>
            );
          })()}

          {dayShifts.length === 0 ? (
            <div style={pls.mobileEmptyDay}>
              <span style={{ color: 'var(--text2)', fontSize: 'var(--t2)' }}>Repos, aucun horaire planifié.</span>
              {canWrite && <button style={pls.mobileAddRow} onClick={() => openAddPrefill('', mobileDate)}>Ajouter un horaire</button>}
            </div>
          ) : (
            <>
              {enSections(dayShifts, s => s.userId).map(sec => (
                <React.Fragment key={sec.id || 'tous'}>
                {sec.nom && <div style={pls.groupeTitreMobile}>{sec.nom} <span style={pls.groupeCompte}>{new Set(sec.items.map(s => s.userId)).size}</span></div>}
                {sec.items.map(shift => {
                const emp = userDisplay(shift.userId);
                const role = emp.role ? demoData.roles[emp.role] : null;
                const roleColor = role?.couleur || 'var(--text3)';
                const enPoste = shift.pointageDebut && !shift.pointageFin;
                const selected = selectionMode && selectedIds.has(shift.id);
                const onCardClick = selectionMode
                  ? () => toggleShiftSelected(shift.id)
                  : () => { if (canWrite) openEditShift(shift); };
                const typeLabel = typeHoraire(shift.typeShift).label;
                const clos = closDOffice(shift);
                const statusLabel = enPoste ? 'En poste' : clos ? "Clos d'office" : shift.pointageFin ? 'Terminé' : shift.pointageDebut ? 'Arrivé' : null;
                // Lot B de l'audit du planning : la carte s'ouvre aussi au clavier.
                // Le geste est porté par l'heure et le nom (le lien du téléphone
                // reste à part, hors du bouton) ; nom assemblé par aria-labelledby.
                const ouvrable = !selectionMode && canWrite;
                const idCarte = `${idPl}carte-${shift.id}`;
                // Changé depuis la publication (lot C) : le point, et son
                // libellé ajouté au nom de la carte.
                const marque = marquesPub.get(shift.id) || null;
                const nomMarque = marque ? ` ${libelles[marque]}` : '';
                return (
                  <div key={shift.id} style={{ ...pls.mobileCard, ...(fondMoment(shift.debut) ? { background: fondMoment(shift.debut), borderColor: 'transparent' } : null),...(selected ? pls.mobileCardSelected : {}) }} onClick={selectionMode || canWrite ? onCardClick : undefined}>
                    {/* Bandeau de couleur à gauche, codé par rôle → scan des postes d'un coup d'œil */}
                    <div style={{ ...pls.mobileCardBand, background: roleColor }} />
                    <div style={pls.mobileCardBody}>
                      <div style={pls.mobileCardGeste} {...(ouvrable ? { ...activable(onCardClick), 'aria-labelledby': `${libelles.modifier} ${idCarte}-nom ${idCarte}-heure${statusLabel ? ` ${idCarte}-etat` : ''}${nomMarque}` } : null)}>
                      <div style={pls.mobileCardTop}>
                        {/* Heure = élément héros */}
                        <span id={`${idCarte}-heure`} style={pls.mobileHour}>{shift.debut} à {shift.fin}{marque && <PointChangement type={marque} style={{ marginLeft: 8, verticalAlign: 'middle' }} />}</span>
                        {selectionMode
                          ? <input type="checkbox" checked={!!selected} onChange={() => toggleShiftSelected(shift.id)} onClick={(e) => e.stopPropagation()} style={pls.mobileCheckbox} aria-labelledby={`${libelles.selection} ${idCarte}-nom ${idCarte}-heure${nomMarque}`} />
                          : (statusLabel && <span id={`${idCarte}-etat`} style={{ ...pls.mobileStatus, background: enPoste ? 'var(--success-bg)' : shift.pointageFin && !clos ? 'var(--info-bg)' : 'var(--warning-bg)', color: enPoste ? 'var(--success-text)' : shift.pointageFin && !clos ? 'var(--info-text)' : 'var(--warning-text)' }}>{statusLabel}</span>)}
                      </div>
                      <div id={`${idCarte}-nom`} style={pls.mobileName} data-no-translate>{emp.name}</div>
                      </div>
                      <PhoneLink tel={phones[shift.userId]} style={pls.mobilePhone} />
                      <div style={pls.mobileMeta}>
                        <span style={{ ...pls.mobileChip, color: 'var(--text2)', borderColor: roleColor }}>{typeLabel}{shift.poste ? `, ${shift.poste}` : ''}</span>
                        {shift.pause > 0 && <span style={pls.mobilePause}>Pause {shift.pause} min</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
                </React.Fragment>
              ))}
              {canWrite && !selectionMode && (
                <button style={pls.mobileAddRow} onClick={() => openAddPrefill('', mobileDate)}>Ajouter un horaire</button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  // ── VUE MOBILE POINTAGE
  const renderMobilePointage = () => {
    return (
      <div style={pls.mobilePlanList} id="pointage-print">
        <div style={pls.mobileTitle}>Pointages du {new Date(pointageDate + 'T12:00:00').toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        {allShifts.length === 0 && <div style={{ padding: 20, fontSize: 'var(--t2)', color: 'var(--text2)', textAlign: 'center' }}>Aucun horaire ce jour.</div>}
        {sectionsPointage.map(sec => (
          <React.Fragment key={sec.id || 'tous'}>
          {sec.nom && <div style={pls.groupeTitreMobile}>{sec.nom} <span style={pls.groupeCompte}>{new Set(sec.items.map(s => s.userId)).size}</span></div>}
          {sec.items.map(shift => {
          const emp = userDisplay(shift.userId);
          const role = emp.role ? demoData.roles[emp.role] : null;
          const heuresReel = heuresPointees(shift);
          const enPoste = shift.pointageDebut && !shift.pointageFin;
          const clos = closDOffice(shift);
          return (
            <div key={shift.id} style={{ ...pls.mobileShiftCard, flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ ...pls.empAvatar, background: 'var(--surface2)', color: 'var(--text2)' }}>{emp.avatar}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g2)' }} data-no-translate>{emp.name}</div>
                  <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>Prévu de {shift.debut} à {shift.fin}{shift.poste ? `, ${shift.poste}` : ''}</div>
                </div>
                <div style={{ ...pls.mobileBadge, background: 'transparent', paddingLeft: 0, paddingRight: 0, fontSize: 'var(--t1)', color: enPoste ? 'var(--success-text)' : shift.pointageFin && !clos ? 'var(--info-text)' : 'var(--warning-text)' }}>
                  {enPoste ? 'En poste' : clos ? "Clos d'office" : shift.pointageFin ? 'Terminé' : 'Non pointé'}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 10, fontSize: 'var(--t1)' }}>
                <div><div style={{ color: 'var(--text2)' }}>Arrivée</div><div style={{ fontWeight: 'var(--g2)' }}>{shift.pointageDebut || '-'}</div></div>
                <div><div style={{ color: 'var(--text2)' }}>Départ</div><div style={{ fontWeight: 'var(--g2)' }}>{shift.pointageFin || '-'}</div>{clos && <div style={{ color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}</div>}</div>
                <div><div style={{ color: 'var(--text2)' }}>Réel</div><div style={{ fontWeight: 'var(--g2)' }}>{heuresReel ? dureeLisible(heuresReel) : '-'}</div></div>
              </div>
              {canPointShift(shift) && (
                <div style={{ display: 'flex', gap: 6, marginTop: 10 }} className="no-print">
                  {!shift.pointageDebut && <button style={{ ...pls.pointBtn, fontSize: 'var(--t1)', padding: '8px 10px' }} onClick={() => pointerArrivee(shift)}>Arrivée</button>}
                  {shift.pointageDebut && !shift.pointageFin && <button style={{ ...pls.pointBtn, fontSize: 'var(--t1)', padding: '8px 10px' }} onClick={() => pointerDepart(shift)}>Départ</button>}
                  {shift.pointageDebut && shift.pointageFin && canWrite && <button style={{ ...pls.ghostBtn, fontSize: 'var(--t1)', padding: '8px 10px' }} onClick={() => resetPointage(shift)}>Réinit.</button>}
                </div>
              )}
            </div>
          );
        })}
          </React.Fragment>
        ))}
      </div>
    );
  };

  // ─── Accueil du module : la personne, l'équipe du jour, la semaine ───
  const aujourdhuiZ = zurichToday();
  const maintenantZ = zurichClock();
  const mesHoraires = planningEtab.filter(s => s.userId === user.id);
  const mesHorairesDuJour = mesHoraires.filter(s => s.date === aujourdhuiZ);
  const dureePointee = mesHorairesDuJour.reduce((t, s) => t + (heuresPointees(s) || 0), 0);
  const jour = pointePourMoi ? { ...pointageDuJour(mesHorairesDuJour), duree: dureeLisible(dureePointee), enCours: enCoursAccueil } : null;
  // Prochain service : le premier qui n'est pas encore terminé (même règle que MonPlanning).
  const prochainService = mesHoraires
    .filter(s => s.date > aujourdhuiZ || (s.date === aujourdhuiZ && (s.fin || '') > maintenantZ))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.debut || '').localeCompare(b.debut || ''))[0] || null;
  // L'équipe du jour se compte en personnes : arrivées sur prévues, parmi
  // celles que l'écran montre (un compte partagé ne voit que ses groupes).
  const duJour = planningVisible.filter(s => s.date === aujourdhuiZ
    && (!(groupesActifs && estComptePoste && !canWrite) || mesGroupesPoste.has(groupeDeId(s.userId))));
  // Un seul service à la fois (celui en cours, sinon le prochain) : la carte
  // et les chiffres de l'équipe parlent du même, nommé dans le titre.
  const serviceEquipe = serviceDuJour(duJour, zurichNowMinutes());
  const duService = serviceEquipe ? duJour.filter(s => serviceDeHoraire(s) === serviceEquipe) : duJour;
  const equipeDuJour = { pointes: new Set(duJour.filter(s => s.pointageDebut).map(s => s.userId)).size, total: new Set(duJour.map(s => s.userId)).size };
  const lundiZ = ajouterJoursIso(aujourdhuiZ, -((new Date(aujourdhuiZ + 'T12:00:00').getDay() + 6) % 7));
  const horairesSemaine = planningVisible.filter(s => s.date >= lundiZ && s.date <= ajouterJoursIso(lundiZ, 6)).length;
  // Repères et carte de l'accueil (direction Galet) : mêmes horaires que les
  // tuiles, absences du jour sous la garde de la grille (absencesVisibles).
  const etatsEquipe = { ...equipeParEtat(duService, zurichNowMinutes()), service: serviceEquipe };
  const heuresSemaine = dureeLisible(heuresPrevues(planningVisible.filter(s => s.date >= lundiZ && s.date <= ajouterJoursIso(lundiZ, 6))));
  // Le total de l'équipe est un chiffre de direction (audit du planning 5.4) :
  // qui ne gère pas le planning voit ses propres heures de la semaine, celles
  // de Mes horaires ; un compte de pointage partagé n'en voit aucune.
  const mesHeuresSemaine = !canWrite && pointePourMoi ? heuresDe(planningEtab, user.id, lundiZ, ajouterJoursIso(lundiZ, 6)) : null;
  const absentsDuJour = absencesDuJour(absencesVisibles, aujourdhuiZ).map(a => nomDe(a.userId));

  // Un geste, une action : le départ en cours, l'arrivée prévue, ou l'arrivée
  // hors planning ; un second toucher dans la foulée est ignoré.
  const pointerDepuisAccueil = async () => {
    const t = performance.now();
    if (enCoursAccueil || t - dernierGesteRef.current < 1500) return;
    dernierGesteRef.current = t;
    setEnCoursAccueil(true);
    try {
      if (jour.action === 'depart') await pointerDepart(jour.shift);
      else if (jour.action === 'arrivee') await pointerArrivee(jour.shift);
      else await pointerHorsPlanning();
    } finally {
      setEnCoursAccueil(false);
    }
  };

  // Choix de « Gérer », partagés par la barre de la grille et la tuile Gérer
  // de l'accueil, avec les gardes d'aujourd'hui.
  // « À traiter » (lot L5) : demandes de congé et échanges repris, pour qui
  // gère le planning.
  const echangesRepris = echanges.statut === 'pret' ? echanges.echanges.filter(e => e.statut === 'repris') : [];
  const aTraiterVisible = canWrite && (absencesEtab.demandes.length > 0 || echangesRepris.length > 0);
  const choixAbsences = absencesEtab.status !== 'absent' && { titre: 'Absences', detail: 'Congés, formations et absences de l\'équipe.', onClick: () => setShowAbsences(true) };

  // Modèles d'horaires, groupes, contrats et pointage : Réglages > Planning
  // (plan 15, lot 2). « Gérer » y renvoie, pour qui ouvre ces sections.
  const choixReglages = peutOuvrirSection('planning_modeles', { user, etablissement, shellMode: 'ordinateur' })
    && { titre: 'Régler le planning', detail: "Modèles d'horaires, catégories, contrats et pointage, dans Réglages.", onClick: () => ouvrirCompte('planning_modeles') };

  // Plan 15, lot 5 : les contrats de l'équipe, dans Documents (dossier
  // Contrats, réservé à la direction) : consultant et patron qui ouvrent
  // Documents.
  const choixContrats = peutReglerVisibilite(user?.role) && peutOuvrirDocuments(user, etablissement, getPermissionsForRole(user?.role))
    && { titre: 'Dossier des contrats', detail: "Les contrats et avenants de l'équipe, dans Documents.", onClick: () => ouvrirDossier(DOSSIERS_MODULES.contrats) };

  // Solde du mois de la personne connectée (Mes horaires) : du 1er à hier,
  // le 1er le mois précédent. Rien tant que contrats et absences ne sont pas lus.
  const periodeSolde = periodeEnCours(zurichToday());
  const monSolde = contratsEtab.status === 'ready' && absencesEtab.status !== 'loading' && absencesEtab.status !== 'error'
    ? { ...soldePersonne({ userId: user.id, ...periodeSolde, contrats: contratsEtab.contrats, shifts: planningEtab, absences: absencesVisibles, aujourdhui: zurichToday() }), periode: periodeSolde }
    : null;
  // Contrôle de la fenêtre « Un horaire », relu à chaque saisie.
  const controleSaisie = showEditModal && editForm
    ? controleHoraire({ horaire: editForm, existants: planningEtab, absences: absencesVisibles })
    : null;
  const titreEcran = { horaires: 'Mes horaires', equipe: 'L\'équipe aujourd\'hui', planning: canWrite ? 'Faire le planning' : 'La semaine de l\'équipe' }[ecran];
  const nbATraiter = aTraiterVisible ? absencesEtab.demandes.length + echangesRepris.length : 0;

  // Barre de l'écran, sur la ligne du titre (EcranTache) : Ajouter, Dupliquer,
  // Exporter, « À traiter » quand une demande attend, puis Gérer. Les actions
  // rares sont rangées dans des fenêtres (portail : la barre passe à la ligne
  // au téléphone et couperait un menu posé dedans).
  const actionsEcran = (activeTab === 'planning' || activeTab === 'pointage') ? (
    <>
      {canWrite && activeTab === 'planning' && (
        <BoutonActions
          id="planning-ajouter"
          label="Ajouter"
          style={pls.addBtn}
          titre="Ajouter des horaires"
          sousTitre="Ou touche directement une case du planning."
          sections={[
            { items: [
              { titre: 'Un horaire', detail: 'Une personne, un jour, heures au choix.', onClick: () => openNouvelHoraire('', isMobile ? mobileDate : selectedDate) },
              { titre: 'Plusieurs personnes ou plusieurs jours', detail: 'Le même horaire pour toute une équipe ou toute une semaine.', onClick: openBatchModal },
            ] },
            !isMobile && {
              titre: 'Remplir la grille avec un modèle',
              items: modeles.map(m => ({ titre: `Remplir avec « ${m.nom} »`, detail: `${libelleModele(m)}. Touchez ensuite chaque case à remplir.`, onClick: () => { setSelectionMode(false); setSelectedIds(new Set()); setRemplissage(m); } })),
            },
          ].filter(Boolean)}
        />
      )}
      {canWrite && activeTab === 'planning' && (
        <button style={pls.exportBtn} onClick={ouvrirDupliquer}>Dupliquer</button>
      )}
      {canExport && (
        <button style={pls.exportBtn} onClick={() => setExportOuvert(true)}>Exporter</button>
      )}
      {/* Demandes de congé et échanges repris : la pilule n'est là que si
          quelque chose attend ; le bloc entier reste sur l'accueil du module. */}
      {activeTab === 'planning' && nbATraiter > 0 && (
        <button type="button" style={pls.exportBtn} onClick={() => setATraiterOuvert(true)} aria-haspopup="dialog" data-a-traiter-pilule="">
          <span>À traiter</span> <span style={pls.compteTraiter} data-no-translate>{nbATraiter}</span>
        </button>
      )}
      {/* « Gérer » à l'écart des actions qui créent (Ajouter, Dupliquer) : il
          ne se touche pas par erreur. */}
      <BoutonActions
        id="planning-gerer"
        label="Gérer"
        style={pls.gererBtn}
        titre="Gérer le planning"
        sections={[{ items: [
          canWrite && activeTab === 'planning' && { titre: 'Sélectionner plusieurs horaires', detail: 'Pour les supprimer ou les recopier ailleurs.', onClick: () => { setRemplissage(null); if (!selectionMode) toggleSelectionMode(); } },
          activeTab === 'planning' && choixAbsences,
          activeTab === 'planning' && estDirectionPlanning(user?.role) && masquesEtab.status !== 'absent' && { titre: 'Personnes masquées', detail: "Retirer quelqu'un de l'affichage du planning.", onClick: () => setShowMasques(true) },
          choixContrats,
          choixReglages,
        ] }]}
      />
    </>
  ) : null;

  // Ce que chaque case de la grille reçoit du glisser (null : aucun horaire attrapable).
  const glisse = glisser.glisse;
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
    <div style={pls.root} className="pl-ecran">
      {/* ─── Accueil du module, ou en-tête de l'écran de tâche ─── */}
      {ecran === ECRAN_ACCUEIL ? (
        <AccueilPlanning
          jour={jour}
          prochain={prochainService}
          equipe={equipeDuJour}
          semaine={horairesSemaine}
          etats={etatsEquipe}
          heures={canWrite ? heuresSemaine : null}
          mesHeures={mesHeuresSemaine}
          absents={absentsDuJour}
          canWrite={canWrite}
          sansEquipe={canWrite && !employees.some(u => !['consultant', 'patron'].includes(u.role))}
          aValider={canWrite ? echangesRepris : []}
          carteRemplacements={(
            <CarteRemplacements service={remplacements} userId={user.id} chef={canWrite} nomDe={nomDe}
              onValide={() => horaires.relire()} onOuvrir={setRemplacerShiftId} style={{ marginBottom: 24 }} />
          )}
          demandes={canWrite ? absencesEtab.demandes : []}
          absences={absencesVisibles}
          onDeciderDemande={absencesEtab.decider}
          shifts={planningEtab}
          nomDe={nomDe}
          onDecider={echanges.decider}
          gerer={[
            // Sur téléphone, les cartes du pointage n'ouvrent pas le détail : pas de correction.
            !isMobile && { titre: 'Corriger un pointage', detail: 'Touchez ensuite la ligne de la personne.', onClick: () => setEcran('equipe') },
            choixAbsences,
            { titre: 'Dupliquer la semaine', onClick: () => setShowDupliquer(true) },
            canExport && { titre: 'Exporter', onClick: () => setExportOuvert(true) },
            choixContrats,
            choixReglages,
          ]}
          onPointer={pointerDepuisAccueil}
          onHoraires={() => setEcran('horaires')}
          onEquipe={() => setEcran('equipe')}
          onPlanning={() => setEcran('planning')}
        />
      ) : (
        <EcranTache titre={titreEcran} onRetour={retourAccueil} actions={actionsEcran} />
      )}

      {/* ─── Jour affiché du pointage ─── (la semaine de la grille est dans
          l'en-tête de sa carte, collée au contenu) */}
      {activeTab === 'pointage' && (
      <div style={pls.tabs} className="no-print">
        <div style={{ flex: 1 }} />
        <input type="date" aria-label="Jour affiché" value={pointageDate} onChange={e => setPointageDate(e.target.value)} style={pls.datePicker} />
      </div>
      )}

      {/* Mode remplissage : chaque case touchée reçoit le modèle choisi */}
      {remplissage && activeTab === 'planning' && !isMobile && (
        <div className="no-print" style={pls.remplissage} role="status">
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <div style={{ fontWeight: 'var(--g3)' }}>Remplissage avec « {remplissage.nom} »</div>
            <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>{libelleModele(remplissage)}. Touchez les cases à remplir ; un créneau déjà pris est laissé tel quel.</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {modeles.map(m => (
              <button key={m.id || m.nom} type="button" onClick={() => setRemplissage(m)} aria-pressed={remplissage === m}
                style={{ ...pls.smallBtn, ...(remplissage === m || remplissage.nom === m.nom ? pls.smallBtnActive : null) }}>
                {m.nom}
              </button>
            ))}
            {/* Secondaire : l'aplat sombre reste à « Ajouter », action principale de l'écran. */}
            <button type="button" style={pls.exportBtn} onClick={() => setRemplissage(null)}>Terminer</button>
          </div>
        </div>
      )}

      {/* Filtre par groupe (Salle, Cuisine, groupes ajoutés). La grille de
          l'ordinateur le porte dans l'en-tête de sa carte. */}
      {ongletsGroupes && (activeTab === 'pointage' || (activeTab === 'planning' && isMobile)) && (
        <div style={pls.groupeFiltre}>
          <SegmentedTabs size="sm" active={filtreEffectif} onChange={setGroupeFiltre} tabs={ongletsGroupes} />
        </div>
      )}

      {/* Lecture des horaires en échec : ce qui s'affiche n'est peut-être pas à jour. */}
      {lectureEchec && <div className="no-print"><BandeauNonActualise onRetry={() => horaires.relire()} /></div>}

      {/* Contenu. Une fenêtre de lecture plus ancienne en cours (lot E) :
          l'écran attend, comme à l'ouverture. Mes horaires attend seul. */}
      {horairesEnAttente && activeTab !== 'moi' ? (
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text2)' }}>Chargement…</div>
      ) : activeTab === 'moi' ? (
        <MonPlanning
          userId={user.id}
          shifts={planningEtab}
          horairesCouvrent={horairesCouvrent}
          assurerHoraires={assurerHoraires}
          absenceDe={(uid, d) => { const a = absenceDe(absencesVisibles, uid, d); return a ? metaMotif(a.motif).label : null; }}
          semaineInitiale={getMondayOfCurrentWeek()}
          aujourdhui={zurichToday()}
          maintenant={zurichClock()}
          solde={monSolde}
          onExporter={() => setExportOuvert(true)}
          echanges={echanges}
          nomDe={nomDe}
          conges={pointePourMoi && absencesEtab.status !== 'absent' ? { lignes: absencesEtab.lignes, demander: absencesEtab.demander, retirer: absencesEtab.supprimer } : null}
          publication={publicationEmploye}
        />
      ) : activeTab === 'planning' ? (
        // Écran de la grille (lot L5, puis lot A de l'audit) : la grille et ses
        // filtres dans une carte, le coût en une ligne au-dessus d'elle, la
        // carte détaillée du coût et la conformité dessous. « À traiter » est
        // une pilule de la barre (fenêtre).
        <div className="pl-planning">
        <LibellesHoraires libelles={libelles} />
        <div className="pl-planning-grille">
        <div className="pl-planning-principal">
        {isMobile ? renderMobilePlanning() : (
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
                <input className="no-print" type="date" aria-label="Semaine affichée" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} style={pls.datePicker} />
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
        )}
        {voitCoutPersonnel && (
          <React.Suspense fallback={null}>
            <CarteCoutPersonnel
              etablissement={etablissement}
              debut={isMobile ? lundiCcnt(mobileDate) : debutGrille}
              fin={isMobile ? decalerCcnt(lundiCcnt(mobileDate), 6) : finGrille}
              shifts={shiftsGrille}
              aujourdhui={zurichToday()}
              nomDe={nomDe}
              heuresEtab={heuresContractuelles(etablissement)}
              onParJour={isMobile ? null : setCoutJours}
              onResume={isMobile ? null : setResumeCout}
              sansJours={!isMobile}
              portee={porteeCout}
            />
          </React.Suspense>
        )}
        {canWrite && (
          <div className="no-print">
            <PanneauCcnt constats={constatsCcnt} personnes={lignesGrille} nomDe={nomDe} pointsMaison={pointsCcntPub} />
          </div>
        )}
        </div>
        </div>
        </div>
      ) : activeTab === 'pointage' ? (
        isMobile ? renderMobilePointage() : (
          <Panneau style={pls.panneau}>
            <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', fontFamily: 'var(--font)', marginBottom: 10 }}>Pointages du {new Date(pointageDate + 'T12:00:00').toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
            <div style={pls.ptTable}>
              <div style={pls.ptHead}><span>Employé</span><span>Prévu</span><span>Arrivée</span><span>Départ</span><span>Durée</span><span>Statut</span><span /></div>
              {allShifts.length === 0 && <div style={{ padding: 20, color: 'var(--text2)', fontSize: 'var(--t2)' }}>Aucun horaire pour cette date.</div>}
              {sectionsPointage.map(sec => (
                <React.Fragment key={sec.id || 'tous'}>
                {sec.nom && <div style={pls.groupeTitrePointage}>{sec.nom} <span style={pls.groupeCompte}>{new Set(sec.items.map(s => s.userId)).size}</span></div>}
                {sec.items.map(shift => {
                const emp = userDisplay(shift.userId);
                const role = emp.role ? demoData.roles[emp.role] : null;
                const heuresPrev = calcHeures(shift.debut, shift.fin, shift.pause);
                const heuresReel = heuresPointees(shift);
                // Écart à la minute près ; rien d'affiché sous la minute.
                const ecartMin = heuresPrev && heuresReel ? Math.round((heuresReel - heuresPrev) * 60) : 0;
                const enPoste = shift.pointageDebut && !shift.pointageFin;
                const clos = closDOffice(shift);
                return (
                  <div key={shift.id} style={pls.ptRow} onClick={() => { setSelectedShift(shift); setShowDetailModal(true); }}>
                    <div style={pls.ptEmp}><div style={{ ...pls.ptAvatar, background: 'var(--surface2)', color: 'var(--text2)' }} data-no-translate>{emp.avatar}</div><div><div style={pls.ptName} data-no-translate>{emp.name}</div><div style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>{shift.poste}</div></div></div>
                    <span style={pls.ptCell}>{shift.debut} à {shift.fin}<br /><span style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>{heuresPrev != null && <>{dureeLisible(heuresPrev)} prévues</>}</span></span>
                    <span style={pls.ptCell}>{shift.pointageDebut || '-'}</span>
                    <span style={pls.ptCell}>{shift.pointageFin || (enPoste ? 'En cours' : '-')}{clos && <><br /><span style={{ fontSize: 'var(--t1)', color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}</span></>}</span>
                    <span style={pls.ptCell}>{heuresReel ? <>{dureeLisible(heuresReel)} {ecartMin !== 0 && <span style={{ color: ecartMin > 0 ? 'var(--success-strong)' : 'var(--danger-strong)', fontSize: 'var(--t1)' }}>({ecartMin > 0 ? '+' : '-'}{dureeLisible(Math.abs(ecartMin) / 60)})</span>}</> : '-'}</span>
                    <span style={pls.ptCell}><span style={{ ...pls.statusBadge, background: enPoste ? 'var(--success-bg)' : shift.pointageFin && !clos ? 'var(--info-bg)' : 'var(--warning-bg)', color: enPoste ? 'var(--success-text)' : shift.pointageFin && !clos ? 'var(--info-text)' : 'var(--warning-text)' }}>{enPoste ? 'En poste' : clos ? "Clos d'office" : shift.pointageFin ? 'Terminé' : 'Non pointé'}</span></span>
                    {/* Pointage en un geste depuis la liste (iPad du restaurant, compte partagé) */}
                    <span style={pls.ptAction} className="no-print" onClick={e => e.stopPropagation()}>
                      {canPointShift(shift) && !shift.pointageDebut && <button style={pls.ptPointBtn} onClick={() => pointerArrivee(shift)}>Arrivée</button>}
                      {canPointShift(shift) && enPoste && <button style={pls.ptPointBtn} onClick={() => pointerDepart(shift)}>Départ</button>}
                    </span>
                  </div>
                );
              })}
                </React.Fragment>
              ))}
            </div>
          </Panneau>
        )
      ) : null}

      {/* Modale détail */}
      {/* Fenêtres sur Fenetre : portail, rôle de dialogue, Échap, « × » nommé,
          geste retour ; ouvertes depuis un menu, elles restent ouvertes. */}
      {showDetailModal && selectedShift && (
        <Fenetre id="planning-detail" titre="Détail de l'horaire" onClose={() => { setShowDetailModal(false); setPointageEditMode(false); }} largeur={460}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(() => {
                const emp = userDisplay(selectedShift.userId);
                return (
                  <>
                    <div><strong>Employé :</strong> <span data-no-translate>{emp.name}</span></div>
                    {phones[selectedShift.userId] && (
                      <div><strong>Téléphone :</strong> <PhoneLink tel={phones[selectedShift.userId]} /></div>
                    )}
                  </>
                );
              })()}
              <div><strong>Date :</strong> {selectedShift.date}</div>
              <div><strong>Horaire :</strong> {selectedShift.debut} à {selectedShift.fin}</div>
              <div><strong>Poste :</strong> {selectedShift.poste || '-'}</div>
              <div><strong>Pause :</strong> {selectedShift.pause} min</div>
              {!pointageEditMode ? (
                <>
                  <div><strong>Arrivée :</strong> {selectedShift.pointageDebut || '-'}</div>
                  <div><strong>Départ :</strong> {selectedShift.pointageFin || '-'}</div>
                  {closDOffice(selectedShift) && (
                    <div style={{ color: 'var(--warning-text)' }}>{LIBELLE_CLOS_D_OFFICE}. Corrigez l'heure si besoin, ou confirmez-la par « Corriger manuellement ».</div>
                  )}

                  {canPointShift(selectedShift) && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
                      {!selectedShift.pointageDebut && <button style={pls.pointBtn} onClick={() => pointerArrivee(selectedShift)}>Pointer arrivée</button>}
                      {selectedShift.pointageDebut && !selectedShift.pointageFin && <button style={pls.pointBtn} onClick={() => pointerDepart(selectedShift)}>Pointer départ</button>}
                      {(selectedShift.pointageDebut || selectedShift.pointageFin) && canWrite && <button style={pls.ghostBtn} onClick={() => resetPointage(selectedShift)}>Réinit.</button>}
                      {canWrite && <button style={pls.ghostBtn} onClick={() => openPointageEdit(selectedShift)} title="Modifier manuellement les heures (oubli de pointage)">Corriger manuellement</button>}
                    </div>
                  )}
                  {peutRemplacerShift(selectedShift) && (
                    <BandeauRemplacer onClick={() => { setShowDetailModal(false); setRemplacerShiftId(selectedShift.id); }} />
                  )}
                </>
              ) : (
                <div style={{ ...encadreStyle('alerte'), marginTop: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 'var(--t1)', ...encadreTitreStyle('alerte') }}>
                    Correction manuelle du pointage
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 120px' }}>
                      <label style={pls.fieldLabel}>Arrivée (HH:MM)</label>
                      <input type="time" style={pls.fieldInput} value={pointageEditForm.debut}
                        onChange={e => setPointageEditForm(prev => ({ ...prev, debut: e.target.value }))} />
                    </div>
                    <div style={{ flex: '1 1 120px' }}>
                      <label style={pls.fieldLabel}>Départ (HH:MM)</label>
                      <input type="time" style={pls.fieldInput} value={pointageEditForm.fin}
                        onChange={e => setPointageEditForm(prev => ({ ...prev, fin: e.target.value }))} />
                    </div>
                  </div>
                  <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', fontStyle: 'italic', lineHeight: 1.4 }}>
                    Pour la direction : utilisez ce mode quand un équipier a oublié de pointer. Laissez vide pour effacer une heure. Le pointage normal reste prioritaire.
                  </div>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button style={pls.exportBtn} onClick={cancelPointageEdit} disabled={pointageEditSaving}>Annuler</button>
                    <button style={{ ...pls.addBtn, opacity: pointageEditSaving ? 0.5 : 1 }} onClick={savePointageEdit} disabled={pointageEditSaving}>
                      {pointageEditSaving ? 'Enregistrement…' : 'Enregistrer la correction'}
                    </button>
                  </div>
                </div>
              )}
            </div>
        </Fenetre>
      )}

      {/* « À traiter » de la grille : les cartes de l'accueil du module
          (Accepter, Refuser), sans leur cadre ; la fenêtre se ferme quand
          plus rien n'attend (effet resteATraiter). */}
      {aTraiterOuvert && aTraiterVisible && (
        <Fenetre id="planning-a-traiter" titre="À traiter" onClose={() => setATraiterOuvert(false)} largeur={600}>
          <ATraiter
            demandes={absencesEtab.demandes}
            echanges={echanges.statut === 'pret' ? echanges.echanges : []}
            absences={absencesVisibles}
            shifts={planningEtab}
            nomDe={nomDe}
            onDeciderDemande={absencesEtab.decider}
            onDeciderEchange={echanges.decider}
            sansCadre
          />
        </Fenetre>
      )}

      {/* Modale ajout/édition */}
      {showEditModal && editForm && (
        <Fenetre id="planning-horaire" titre={editForm.id ? 'Modifier l\'horaire' : 'Nouvel horaire'} onClose={() => setShowEditModal(false)} largeur={460}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Chaque champ est relié à son libellé (lot B de l'audit du planning). */}
              <div>
                <label htmlFor={`${idPl}h-employe`} style={pls.fieldLabel}>Employé</label>
                <select id={`${idPl}h-employe`} style={pls.fieldInput} value={editForm.userId} onChange={e => setEditForm({ ...editForm, userId: e.target.value })}>
                  <option value="">Sélectionner…</option>
                  {employees.map(e => <option key={e.id} value={e.id} data-no-translate>{e.prenom} {e.nom}{demoData.roles[e.role]?.label ? ` (${demoData.roles[e.role].label})` : ''}</option>)}
                </select>
              </div>
              <div>
                <label id={`${idPl}h-type`} style={pls.fieldLabel}>Type de service</label>
                {/* Le type règle aussi les heures, d'après le premier modèle de ce
                    type de l'établissement ; elles restent modifiables dessous. */}
                <div role="group" aria-labelledby={`${idPl}h-type`} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {Object.entries(TYPES_HORAIRE).map(([id, t]) => {
                    const actif = (editForm.typeShift || 'simple') === id;
                    return (
                      <button key={id} type="button" aria-pressed={actif}
                        onClick={() => {
                          const seg = modeles.flatMap(m => m.segments).find(s => s.typeShift === id);
                          setEditForm({ ...editForm, typeShift: id, ...(seg && !editForm.id ? { debut: seg.debut, fin: seg.fin, pause: seg.pause } : null) });
                        }}
                        style={{
                          flex: '1 1 90px', padding: '10px 8px', minHeight: 44, borderRadius: 'var(--r)', fontSize: 'var(--t2)',
                          background: actif ? 'var(--selection)' : 'var(--surface)',
                          boxShadow: filetType(t),
                          borderWidth: 1, borderStyle: 'solid',
                          borderColor: actif ? 'var(--onglet)' : 'var(--border)',
                          color: actif ? 'var(--text)' : 'var(--text2)',
                          fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)',
                        }}>
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr 1fr', gap: 10 }}>
                <div><label htmlFor={`${idPl}h-date`} style={pls.fieldLabel}>Date</label><input id={`${idPl}h-date`} type="date" style={pls.fieldInput} value={editForm.date} onChange={e => setEditForm({ ...editForm, date: e.target.value })} /></div>
                <div><label htmlFor={`${idPl}h-debut`} style={pls.fieldLabel}>Début</label><input id={`${idPl}h-debut`} type="time" style={pls.fieldInput} value={editForm.debut} onChange={e => setEditForm({ ...editForm, debut: e.target.value })} /></div>
                <div><label htmlFor={`${idPl}h-fin`} style={pls.fieldLabel}>Fin</label><input id={`${idPl}h-fin`} type="time" style={pls.fieldInput} value={editForm.fin} onChange={e => setEditForm({ ...editForm, fin: e.target.value })} /></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label htmlFor={`${idPl}h-pause`} style={pls.fieldLabel}>Pause (min)</label><input id={`${idPl}h-pause`} type="number" min="0" step="5" style={pls.fieldInput} value={editForm.pause} onChange={e => setEditForm({ ...editForm, pause: Number(e.target.value) })} /></div>
                <div><label htmlFor={`${idPl}h-statut`} style={pls.fieldLabel}>Statut</label><select id={`${idPl}h-statut`} style={pls.fieldInput} value={editForm.statut} onChange={e => setEditForm({ ...editForm, statut: e.target.value })}>
                  <option value="confirmé">Confirmé</option><option value="modifié">Modifié</option><option value="en attente">En attente</option>
                </select></div>
              </div>
              <div><label htmlFor={`${idPl}h-poste`} style={pls.fieldLabel}>Poste / Tâche</label><input id={`${idPl}h-poste`} type="text" style={pls.fieldInput} value={editForm.poste} placeholder="Ex : Cuisine, Salle…" onChange={e => setEditForm({ ...editForm, poste: e.target.value })} /></div>
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>Durée : <strong>{dureeLisible(calcHeures(editForm.debut, editForm.fin, editForm.pause))}</strong></div>
              {/* Contrôle de la saisie (controleHoraire.js) : un chevauchement est
                  refusé à l'enregistrement, une absence est dite avant. */}
              {controleSaisie?.conflit && (
                <div style={pls.saisieConflit} role="status" data-saisie-conflit="">
                  <span>Ce créneau chevauche un autre horaire de la même personne ce jour-là.</span>{' '}
                  <span data-no-translate>{controleSaisie.conflit.debut}-{controleSaisie.conflit.fin}</span>
                </div>
              )}
              {controleSaisie?.absence && !controleSaisie.conflit && (
                <div style={pls.saisieAbsence} role="status" data-saisie-absence="">
                  <span>{metaMotif(controleSaisie.absence.motif).label}</span>{' '}
                  <span>ce jour-là : l'horaire ira dans « À pourvoir ».</span>
                </div>
              )}
              {editForm.id && peutRemplacerShift(editForm) && (
                <BandeauRemplacer onClick={() => { setShowEditModal(false); setRemplacerShiftId(editForm.id); }} />
              )}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', marginTop: 4 }}>
                {/* Suppression contextuelle de l'horaire en cours d'édition (pas un raccourci grille) */}
                {editForm.id && canWrite && (
                  <button
                    style={{ ...pls.exportBtn, color: 'var(--danger-strong)', borderColor: 'var(--danger-bd)', marginRight: 'auto' }}
                    onClick={() => { setShowEditModal(false); deleteShift(editForm.id); }}
                  >Supprimer</button>
                )}
                <button style={pls.exportBtn} onClick={() => setShowEditModal(false)}>Annuler</button>
                <button style={editionPrete ? pls.addBtn : { ...pls.addBtn, opacity: 0.5 }} onClick={saveShift} disabled={!editionPrete}>{controleSaisie?.absence && !controleSaisie.conflit ? 'Enregistrer quand même' : editForm.id ? 'Enregistrer' : 'Créer'}</button>
              </div>
            </div>
        </Fenetre>
      )}

      {/* Remplacer un absent (lot RH-R1) */}
      {remplacerShiftId && (
        <FenetreRemplacer shiftId={remplacerShiftId} service={remplacements} nomDe={nomDe}
          onClose={() => setRemplacerShiftId(null)} onValide={() => horaires.relire()} />
      )}

      {/* ═════════ MODALE RELEVÉ CCNT ═════════ */}
      {showCCNTModal && (
        <Fenetre id="planning-ccnt" titre="Générer un relevé CCNT" onClose={() => setShowCCNTModal(false)} largeur={560}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ ...encadreStyle('alerte'), fontSize: 'var(--t1)', lineHeight: 1.5 }}>
                Document conforme aux <strong>articles 15 &amp; 21 CCNT</strong> hôtellerie-restauration suisse. À signer <strong>chaque mois</strong> par le collaborateur et l'employeur, à conserver <strong>5 ans</strong>.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                <div>
                  <label style={pls.fieldLabel}>Collaborateur</label>
                  <select style={pls.fieldInput} value={ccntEmployeeId || ''} onChange={e => setCcntEmployeeId(e.target.value)}>
                    <option value="">Choisir…</option>
                    {equipe.map(u => <option key={u.id} value={u.id} data-no-translate>{u.prenom} {u.nom}</option>)}
                  </select>
                </div>
                <div>
                  <label style={pls.fieldLabel}>Mois</label>
                  <input type="month" style={pls.fieldInput} value={ccntMonth} onChange={e => setCcntMonth(e.target.value)} />
                </div>
              </div>
              <div>
                <label style={pls.fieldLabel}>Solde d'heures supp. reporté du mois précédent (h)</label>
                <input type="number" step="0.25" style={pls.fieldInput} value={ccntSoldePrec} onChange={e => setCcntSoldePrec(parseFloat(e.target.value) || 0)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={pls.fieldLabel}>Vacances dues (jours)</label>
                  <input type="number" step="0.5" style={pls.fieldInput} value={ccntVacances.solde} onChange={e => setCcntVacances({ ...ccntVacances, solde: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <label style={pls.fieldLabel}>Vacances prises ce mois (jours)</label>
                  <input type="number" step="0.5" style={pls.fieldInput} value={ccntVacances.pris} onChange={e => setCcntVacances({ ...ccntVacances, pris: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <label style={pls.fieldLabel}>Jours de repos dus</label>
                  <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursRepos.dus} onChange={e => setCcntJoursRepos({ ...ccntJoursRepos, dus: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <label style={pls.fieldLabel}>Jours de repos pris</label>
                  <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursRepos.pris} onChange={e => setCcntJoursRepos({ ...ccntJoursRepos, pris: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <label style={pls.fieldLabel}>Jours fériés dus</label>
                  <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursFeries.dus} onChange={e => setCcntJoursFeries({ ...ccntJoursFeries, dus: parseFloat(e.target.value) || 0 })} />
                </div>
                <div>
                  <label style={pls.fieldLabel}>Jours fériés pris</label>
                  <input type="number" step="0.5" style={pls.fieldInput} value={ccntJoursFeries.pris} onChange={e => setCcntJoursFeries({ ...ccntJoursFeries, pris: parseFloat(e.target.value) || 0 })} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
                <button style={pls.exportBtn} onClick={() => setShowCCNTModal(false)}>Annuler</button>
                <button style={releveCcntPret ? pls.exportBtn : { ...pls.exportBtn, opacity: 0.5 }} onClick={() => exportCCNT('print')} disabled={!releveCcntPret}>Imprimer</button>
                <button style={releveCcntPret ? pls.addBtn : { ...pls.addBtn, opacity: 0.5 }} onClick={() => exportCCNT('pdf')} disabled={!releveCcntPret}>Exporter en PDF</button>
              </div>
            </div>
        </Fenetre>
      )}

      {/* ═════════ ZONE D'IMPRESSION CCNT (cachée, utilisée par PDFUtils) ═════════ */}
      {(() => {
        const data = buildCCNTData();
        if (!data) return null;
        return (
          <div id="ccnt-print" style={ccnt.page}>
            {/* Bloc 1 : identité */}
            <div style={ccnt.bloc}>
              <div style={ccnt.titreDoc}>Contrôle de la durée du travail</div>
              <div style={ccnt.sousTitreDoc}>
                Conformément aux articles 15 &amp; 21 CCNT hôtellerie-restauration suisse
              </div>
              <div style={ccnt.identiteGrille}>
                <div><span style={ccnt.etiquette}>Établissement</span> {data.etab?.nom || '-'}</div>
                <div><span style={ccnt.etiquette}>Adresse</span> {data.etab?.adresse || '-'}</div>
                <div><span style={ccnt.etiquette}>Collaborateur</span> <span data-no-translate>{data.emp.prenom} {data.emp.nom}</span></div>
                <div><span style={ccnt.etiquette}>Fonction</span> {data.emp.poste || demoData.roles[data.emp.role]?.label || '-'}</div>
                <div><span style={ccnt.etiquette}>Mois</span> {data.moisLabel}</div>
                <div><span style={ccnt.etiquette}>Durée hebdomadaire contractuelle</span> {data.heuresHebdo} h</div>
              </div>
            </div>

            {/* Bloc 2 : tableau journalier */}
            <table style={ccnt.table}>
              <thead>
                <tr>
                  <th style={ccnt.th}>Date</th>
                  <th style={ccnt.th}>Jour</th>
                  <th style={ccnt.th}>Arrivée</th>
                  <th style={ccnt.th}>Départ</th>
                  <th style={ccnt.th}>Pause (min)</th>
                  <th style={ccnt.th}>Heures prévues</th>
                  <th style={ccnt.th}>Heures effectives</th>
                  <th style={ccnt.th}>Observations</th>
                </tr>
              </thead>
              <tbody>
                {data.jours.map(j => (
                  <tr key={j.date} style={j.isWeekend ? ccnt.ligneZebre : ccnt.ligneNormale}>
                    <td style={ccntCell}>{String(j.jour).padStart(2, '0')}</td>
                    <td style={ccntCell}>{j.dayName}</td>
                    <td style={ccntCell}>{(j.shifts || []).map((sh, k) => <div key={k}>{sh.pointageDebut || sh.debut}</div>)}</td>
                    <td style={ccntCell}>{(j.shifts || []).map((sh, k) => <div key={k}>{sh.pointageFin || sh.fin}</div>)}</td>
                    <td style={ccntCell}>{j.shifts && j.shifts.length ? j.shifts.reduce((t, sh) => t + (sh.pause || 0), 0) : ''}</td>
                    <td style={{ ...ccntCell, ...ccnt.valeur }}>{j.heuresPrev ? j.heuresPrev.toFixed(2) : ''}</td>
                    <td style={{ ...ccntCell, ...ccnt.valeur }}>{j.heuresReel ? j.heuresReel.toFixed(2) : ''}</td>
                    <td style={ccntCell}></td>
                  </tr>
                ))}
                <tr style={ccnt.ligneTotal}>
                  <td style={{ ...ccntCell, ...ccnt.etiquette }} colSpan={5}>Total du mois</td>
                  <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.totalPrev} h</td>
                  <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.totalMois} h</td>
                  <td style={ccntCell}></td>
                </tr>
              </tbody>
            </table>

            {/* Bloc 3 : récapitulatif hebdomadaire (détection dépassement 42h/sem) */}
            <div style={{ ...ccnt.bloc, fontSize: 11 }}>
              <div style={ccnt.titreBloc}>Récapitulatif hebdomadaire</div>
              <table style={ccnt.tableInterne}>
                <thead>
                  <tr>
                    <th style={ccnt.th}>Semaine</th>
                    <th style={ccnt.th}>Heures effectives</th>
                    <th style={ccnt.th}>Dépassement {data.heuresHebdo}h</th>
                  </tr>
                </thead>
                <tbody>
                  {data.semaines.map((s, i) => (
                    <tr key={i} style={i % 2 ? ccnt.ligneZebre : ccnt.ligneNormale}>
                      <td style={ccntCell}>Du {s.debut} au {s.fin}</td>
                      <td style={{ ...ccntCell, ...ccnt.valeur }}>{s.heures.toFixed(2)} h</td>
                      <td style={{ ...ccntCell, ...(s.depassement > 0 ? ccnt.depassement : ccnt.valeur) }}>{s.depassement > 0 ? '+' + s.depassement.toFixed(2) + ' h' : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Bloc 4 : soldes */}
            <div style={{ ...ccnt.bloc, fontSize: 11 }}>
              <div style={ccnt.titreBloc}>Communication mensuelle des soldes (art. 15 ch. 5 CCNT)</div>
              <table style={ccnt.tableInterne}>
                <tbody>
                  <tr>
                    <td style={{ ...ccntCell, width: '50%' }}>Solde d'heures supp. reporté du mois précédent</td>
                    <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.soldePrec} h</td>
                  </tr>
                  <tr style={ccnt.ligneZebre}>
                    <td style={ccntCell}>Heures supplémentaires effectuées ce mois</td>
                    <td style={{ ...ccntCell, ...ccnt.valeur }}>+{data.soldeHeuresSupp} h</td>
                  </tr>
                  <tr style={ccnt.ligneTotal}>
                    <td style={{ ...ccntCell, ...ccnt.etiquette }}>Solde cumulé à fin {data.moisLabel}</td>
                    <td style={{ ...ccntCell, ...ccnt.valeur }}>{data.soldeCumule} h</td>
                  </tr>
                  <tr><td style={ccntCell}>Vacances : solde dû</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.vacances.solde} j</td></tr>
                  <tr style={ccnt.ligneZebre}><td style={ccntCell}>Vacances : prises ce mois</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.vacances.pris} j</td></tr>
                  <tr><td style={ccntCell}>Jours de repos dus / pris</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.joursRepos.dus} j / {data.joursRepos.pris} j</td></tr>
                  <tr style={ccnt.ligneZebre}><td style={ccntCell}>Jours fériés dus / pris</td><td style={{ ...ccntCell, ...ccnt.valeur }}>{data.joursFeries.dus} j / {data.joursFeries.pris} j</td></tr>
                </tbody>
              </table>
            </div>

            {/* Bloc 5 : zone signatures */}
            <div style={ccnt.bloc}>
              <div style={ccnt.titreBloc}>Attestation et signatures</div>
              <div style={{ marginBottom: 10, fontSize: 11, lineHeight: 1.5 }}>
                Le/la soussigné(e) atteste avoir pris connaissance du présent décompte et confirme l'exactitude des heures enregistrées ci-dessus. Conformément à l'art. 21 ch. 4 CCNT, à défaut de signature mensuelle, les enregistrements personnels du collaborateur feront foi.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginTop: 14 }}>
                <div>
                  <div style={ccnt.signatureLigne}></div>
                  <div style={{ ...ccnt.etiquette, marginTop: 5 }}>Signature du collaborateur</div>
                  <div style={{ fontSize: 11, marginTop: 8 }}>Date : _____________________</div>
                </div>
                <div>
                  <div style={ccnt.signatureLigne}></div>
                  <div style={{ ...ccnt.etiquette, marginTop: 5 }}>Signature et timbre de l'employeur</div>
                  <div style={{ fontSize: 11, marginTop: 8 }}>Date : _____________________</div>
                </div>
              </div>
            </div>

            <div style={ccnt.mentionLegale}>
              Document à conserver 5 ans minimum (art. 73 OLT 1, art. 21 CCNT)
            </div>
          </div>
        );
      })()}

      {/* ═══ « Dupliquer vers… » (depuis le mode sélection) ═══ */}
      {demultSources && (
        <DupliquerVersModal
          sources={demultSources}
          jours={DAYS}
          employees={employees}
          existants={planningEtab}
          estAbsent={estAbsent}
          etablissementId={etabId}
          onAppliquer={(plan) => ecritures.appliquerDuplication(plan, { mode: 'toast' })}
          onFait={() => { setDemultSources(null); setSelectionMode(false); setSelectedIds(new Set()); }}
          onClose={() => setDemultSources(null)}
        />
      )}
      {/* ═════════ BARRE D'ACTION SÉLECTION MULTIPLE (Axe 2) ═════════ */}
      {selectionMode && activeTab === 'planning' && (
        <div className="no-print barre-selection-planning" style={pls.selectionBar}>
          <button style={pls.selectionGhostBtn} onClick={toggleSelectAllVisible}>
            {allVisibleSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
          </button>
          <span style={pls.selectionCount}>{selectedIds.size} sélectionné{selectedIds.size > 1 ? 's' : ''}</span>
          <div style={{ flex: 1 }} />
          <button style={pls.selectionGhostBtn} onClick={toggleSelectionMode}>Annuler</button>
          <button
            style={{ ...pls.selectionGhostBtn, opacity: selectedIds.size === 0 ? 0.5 : 1 }}
            disabled={selectedIds.size === 0}
            onClick={openDuplicateSelection}
          >Dupliquer vers…</button>
          <button
            style={{ ...pls.selectionDeleteBtn, opacity: selectedIds.size === 0 ? 0.5 : 1 }}
            disabled={selectedIds.size === 0}
            onClick={() => setShowBulkDeleteConfirm(true)}
          >Supprimer ({selectedIds.size})</button>
        </div>
      )}

      {/* Confirmation CCNT : ouverte par confirmerCcnt avant une écriture qui
          crée une infraction, au-dessus de la fenêtre qui écrit. */}
      {confirmationCcnt && (
        <ConfirmationCcnt infractions={confirmationCcnt.infractions} nomDe={nomDe} onRepondre={repondreCcnt} />
      )}

      {saisieRapide && canWrite && (
        <SaisieRapide
          date={saisieRapide.date}
          userId={saisieRapide.userId}
          employees={employees}
          nomDe={nomDe}
          modeles={modeles}
          existants={planningEtab}
          onPoser={(m, uid, d) => ecritures.poserModele(m, uid, d)}
          onAutre={openNouvelHoraire}
          onClose={() => setSaisieRapide(null)}
        />
      )}

      {showDupliquer && canWrite && (
        <DupliquerModal
          semaine={isMobile ? lundiDe(mobileDate) : selectedDate}
          existants={planningEtab}
          employees={employees}
          estAbsent={estAbsent}
          nonActualise={lectureEchec}
          etablissementId={etabId}
          onDupliquer={(plan) => ecritures.appliquerDuplication(plan)}
          onFait={apresDuplication}
          onClose={() => setShowDupliquer(false)}
        />
      )}

      {/* Glisser-déposer : le fantôme qui suit le pointeur, puis le bandeau du
          dernier geste (Annuler, Copier plutôt, Copier ici). */}
      <FantomeHoraire glisse={glisse} refRacine={glisser.fantomeRef} nomDe={nomDe} />
      <BandeauAnnuler
        bandeau={ecritures.bandeau}
        nomDe={nomDe}
        pendantGlisser={Boolean(glisse)}
        onAnnuler={ecritures.annulerDernier}
        onCopierPlutot={ecritures.copierPlutot}
        onCopierIci={ecritures.copierIci}
        onFermer={ecritures.fermerMessage}
      />

      {exportOuvert && (
        <ExportModal
          semaine={activeTab === 'moi' ? getMondayOfCurrentWeek() : selectedDate}
          horizon={activeTab === 'moi' ? 1 : horizon}
          user={user}
          peutExporterEquipe={canExport}
          personnes={canExport ? employees : equipe.filter(u => u.id === user.id)}
          groupes={groupesActifs ? groupesEtab.groupes : []}
          groupeDe={groupeDeId}
          groupeNomDe={(uid) => groupesEtab.groupes.find(g => g.id === groupeDeId(uid))?.nom || ''}
          shifts={canExport ? planningVisible : planningEtab.filter(s => s.userId === user.id)}
          horairesCouvrent={horairesCouvrent}
          assurerHoraires={assurerHoraires}
          absenceDe={(uid, d) => { const a = absenceDe(absencesVisibles, uid, d); return a ? metaMotif(a.motif).label : null; }}
          nomDe={nomDe}
          etablissement={etablissement}
          contrats={contratsEtab.status === 'ready' ? contratsEtab.contrats : null}
          onCCNT={openCCNTModal}
          onClose={() => setExportOuvert(false)}
        />
      )}

      {/* Modèles d'horaires, groupes et contrats : dans la page des réglages
          (SectionsPlanning.jsx). Les personnes masquées restent ici. */}
      {showMasques && (
        <Fenetre id="planning-masques" titre="Personnes masquées" onClose={() => setShowMasques(false)} largeur={520}>
          {masquesEtab.status === 'loading'
            ? <p style={{ margin: 0, padding: 18, fontSize: 'var(--t2)', color: 'var(--text2)' }}>Chargement…</p>
            : (
              <MasquesModal
                employees={equipe}
                masques={masquesEtab.masques}
                masquer={masquesEtab.masquer}
                afficher={masquesEtab.afficher}
                roles={demoData.roles}
              />
            )}
        </Fenetre>
      )}

      {/* ═════════ MODALE CONFIRMATION SUPPRESSION MULTIPLE ═════════ */}
      {showAbsences && (
        <AbsencesModal
          onClose={() => setShowAbsences(false)}
          employees={employees}
          absences={absencesVisibles}
          status={absencesEtab.status}
          canWrite={canWrite}
          creer={absencesEtab.creer}
          supprimer={absencesEtab.supprimer}
          aujourdhui={zurichToday()}
        />
      )}

      {showBulkDeleteConfirm && (
        <Fenetre id="planning-supprimer-selection" titre="Supprimer les horaires sélectionnés ?" onClose={() => setShowBulkDeleteConfirm(false)} largeur={420}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 }}>
                Cette action est <strong>définitive</strong>. {selectedIds.size} horaire{selectedIds.size > 1 ? 's' : ''} {selectedIds.size > 1 ? 'seront supprimés' : 'sera supprimé'} en une seule opération.
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button style={pls.exportBtn} onClick={() => setShowBulkDeleteConfirm(false)}>{bulkDeleting ? 'Fermer' : 'Annuler'}</button>
                <button
                  style={{ ...pls.addBtn, background: 'var(--danger-fill)', borderColor: 'var(--danger-fill)', color: 'var(--on-danger)', opacity: bulkDeleting ? 0.5 : 1 }}
                  onClick={doBulkDelete}
                  disabled={bulkDeleting}
                >{bulkDeleting ? 'Suppression…' : `Supprimer (${selectedIds.size})`}</button>
              </div>
            </div>
        </Fenetre>
      )}

      {/* ═════════ MODALE SAISIE GROUPÉE (Axe 3) ═════════ */}
      {showBatchModal && (() => {
        const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
        const allEmpSelected = employees.length > 0 && employees.every(e => batchUserIds.has(e.id));
        const dates = buildBatchDates();
        // Conflits = couples (employé, date) dont un horaire existant CHEVAUCHE le créneau
        // (un midi déjà posé n'est pas un conflit quand on ajoute un soir → service coupé).
        const segs = batchSegments();
        // Jours d'absence : sautés et comptés, comme dans la duplication.
        const absents = casesAbsentes(batchUserIds, dates, estAbsent);
        let conflictCount = 0;
        let pointesBloquants = 0;
        batchUserIds.forEach(uid => {
          dates.forEach(date => {
            if (absents.has(cleCase(uid, date))) return;
            segs.forEach(seg => {
              const chev = indexEtab.duJour(uid, date).filter(s => shiftsOverlap(s.debut, s.fin, seg.debut, seg.fin));
              if (chev.length) {
                conflictCount++;
                if (chev.some(s => s.pointageDebut || s.pointageFin)) pointesBloquants++;
              }
            });
          });
        });
        const totalPairs = (batchUserIds.size * dates.length - absents.size) * segs.length;
        const sautes = absents.size > 0 && <><span>{absents.size}</span> {accord(absents.size, 'jour d\'absence sauté', 'jours d\'absence sautés')}</>;
        const willCreate = batchConflictMode === 'skip' ? totalPairs - conflictCount : totalPairs - pointesBloquants;
        const heuresCreneau = segs.reduce((t, s) => t + (calcHeures(s.debut, s.fin, s.pause) || 0), 0);
        return (
          <Fenetre id="planning-saisie-groupee" titre="Saisie groupée d'horaires" onClose={() => setShowBatchModal(false)} largeur={720}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

                {/* ── Employés ── */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={pls.fieldLabel}>Employés ({batchUserIds.size} sélectionné{batchUserIds.size > 1 ? 's' : ''})</label>
                    <button type="button" style={{ ...pls.exportBtn, fontSize: 'var(--t1)', padding: '4px 8px' }}
                      onClick={() => setBatchUserIds(allEmpSelected ? new Set() : new Set(employees.map(e => e.id)))}>
                      {allEmpSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
                    </button>
                  </div>
                  {/* Sélection d'un groupe entier (ajoute ses membres, ou les retire s'ils sont tous cochés) */}
                  {groupesActifs && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                      {groupesEtab.groupes.map(g => {
                        const ids = employees.filter(e => groupeDeId(e.id) === g.id).map(e => e.id);
                        if (!ids.length) return null;
                        const tousCoches = ids.every(id => batchUserIds.has(id));
                        return (
                          <button key={g.id} type="button"
                            style={{ ...pls.exportBtn, fontSize: 'var(--t1)', padding: '4px 10px', ...(tousCoches ? { background: 'var(--selection)', borderColor: 'var(--onglet)', color: 'var(--lien)' } : {}) }}
                            onClick={() => setBatchUserIds(prev => {
                              const next = new Set(prev);
                              ids.forEach(id => (tousCoches ? next.delete(id) : next.add(id)));
                              return next;
                            })}>
                            {g.nom} ({ids.length})
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
                    {employees.map(emp => {
                      const role = demoData.roles[emp.role];
                      const checked = batchUserIds.has(emp.id);
                      return (
                        <label key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', border: '1px solid transparent', borderRadius: 'var(--r)', fontSize: 'var(--t1)', cursor: 'pointer', background: checked ? 'var(--selection)' : 'var(--surface)' }}>
                          <input type="checkbox" checked={checked} onChange={() => toggleBatchUser(emp.id)} />
                          <div style={{ ...pls.empAvatar, background: 'var(--surface2)', color: 'var(--text2)', width: 22, height: 22, fontSize: 'var(--t1)' }}>{emp.avatar}</div>
                          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <span data-no-translate>{emp.prenom} {emp.nom}</span>
                            <span style={{ fontSize: 'var(--t1)', color: 'var(--text3)', marginLeft: 4 }}>{role?.label}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* ── Plage de dates ── */}
                <div>
                  <label style={pls.fieldLabel}>Plage de dates ({dates.length} jour{dates.length > 1 ? 's' : ''})</label>
                  {/* base a 200px : le champ date iOS occupe ~192px, il faut
                      qu'une colonne trop etroite provoque le passage a la ligne */}
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                      <label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Du</label>
                      <input type="date" style={pls.fieldInput} value={batchStart} onChange={e => setBatchStart(e.target.value)} />
                    </div>
                    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                      <label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Au</label>
                      <input type="date" style={pls.fieldInput} value={batchEnd} onChange={e => setBatchEnd(e.target.value)} />
                    </div>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginBottom: 4 }}>Jours concernés :</div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {WEEKDAY_LABELS.map((lbl, idx) => {
                        const checked = batchWeekdays.has(idx);
                        return (
                          <button key={lbl} type="button" onClick={() => toggleBatchWeekday(idx)}
                            style={{ padding: '5px 10px', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', border: '1px solid transparent', background: checked ? 'var(--selection)' : 'var(--surface)', color: checked ? 'var(--text)' : 'var(--text2)', borderRadius: 'var(--r)', cursor: 'pointer', fontFamily: 'var(--font)' }}>
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* ── Créneau ── */}
                <div>
                  <label style={pls.fieldLabel}>Créneau</label>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
                    {modeles.map(m => {
                      const seg = m.segments[0];
                      const active = m.segments.length > 1
                        ? batchModele === m
                        : !batchModele && batchTypeShift === seg.typeShift && batchDebut === seg.debut && batchFin === seg.fin;
                      return (
                        <button key={m.id || m.nom} type="button" aria-pressed={active}
                          onClick={() => {
                            if (m.segments.length > 1) { setBatchModele(m); return; }
                            setBatchModele(null); setBatchTypeShift(seg.typeShift); setBatchDebut(seg.debut); setBatchFin(seg.fin); setBatchPause(seg.pause || 0);
                          }}
                          style={{ flex: '1 1 110px', padding: '10px 8px', minHeight: 44, borderRadius: 'var(--r)', fontSize: 'var(--t2)', background: active ? 'var(--selection)' : 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: active ? 'var(--onglet)' : 'var(--border)', color: active ? 'var(--text)' : 'var(--text2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)' }}>
                          {m.nom}
                        </button>
                      );
                    })}
                  </div>
                  {batchModele ? (
                    <div style={{ fontSize: 'var(--t2)', color: 'var(--text)' }}>
                      {libelleModele(batchModele)} : deux horaires par jour.{' '}
                      <button type="button" style={{ background: 'none', border: 'none', color: 'var(--lien)', cursor: 'pointer', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', padding: 0, fontFamily: 'var(--font)' }} onClick={() => setBatchModele(null)}>Saisir d'autres heures</button>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                        {Object.entries(TYPES_HORAIRE).map(([id, t]) => (
                          <button key={id} type="button" aria-pressed={batchTypeShift === id} onClick={() => setBatchTypeShift(id)}
                            style={{ padding: '6px 10px', minHeight: 36, borderRadius: 'var(--r)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)', borderWidth: 1, borderStyle: 'solid', borderColor: batchTypeShift === id ? 'var(--onglet)' : 'transparent', background: batchTypeShift === id ? 'var(--selection)' : 'transparent', boxShadow: filetType(t), color: batchTypeShift === id ? 'var(--text)' : 'var(--text2)' }}>
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
                        <div><label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Début</label><input type="time" style={pls.fieldInput} value={batchDebut} onChange={e => setBatchDebut(e.target.value)} /></div>
                        <div><label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Fin</label><input type="time" style={pls.fieldInput} value={batchFin} onChange={e => setBatchFin(e.target.value)} /></div>
                        <div><label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Pause (min)</label><input type="number" min="0" step="5" style={pls.fieldInput} value={batchPause} onChange={e => setBatchPause(Number(e.target.value))} /></div>
                      </div>
                    </>
                  )}
                  <div style={{ marginTop: 10 }}>
                    <label style={{ ...pls.fieldLabel, fontSize: 'var(--t1)' }}>Poste / Tâche (optionnel)</label>
                    <input type="text" style={pls.fieldInput} value={batchPoste} placeholder="Ex : Cuisine, Salle…" onChange={e => setBatchPoste(e.target.value)} />
                  </div>
                  <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 8 }}>Durée par horaire : <strong>{heuresCreneau ? dureeLisible(heuresCreneau) : '-'}</strong></div>
                </div>

                {/* ── Gestion des conflits ── */}
                {conflictCount > 0 && (
                  <div style={{ ...encadreStyle('alerte') }}>
                    <div style={{ fontSize: 'var(--t1)', ...encadreTitreStyle('alerte'), marginBottom: 8 }}>
                      {conflictCount} conflit{conflictCount > 1 ? 's' : ''} détecté{conflictCount > 1 ? 's' : ''} (créneau qui en chevauche un autre)
                    </div>
                    <div style={{ display: 'flex', gap: 14, fontSize: 'var(--t1)', color: 'var(--text)', flexWrap: 'wrap' }}>
                      {[
                        { v: 'skip', label: 'Ignorer', desc: 'Ne crée pas les créneaux qui se chevauchent' },
                        { v: 'replace', label: 'Écraser', desc: 'Remplace seulement le créneau chevauché' },
                      ].map(opt => (
                        <label key={opt.v} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                          <input type="radio" name="batchConflictMode" value={opt.v} checked={batchConflictMode === opt.v} onChange={() => setBatchConflictMode(opt.v)} />
                          <span><strong>{opt.label}</strong> <span style={{ color: 'var(--text2)', fontSize: 'var(--t1)' }}>- {opt.desc}</span></span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* ── Footer + aperçu ── */}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                  <span style={{ flex: 1, fontSize: 'var(--t1)', color: willCreate > 0 ? 'var(--text)' : 'var(--text2)' }}>
                    {willCreate > 0
                      ? <>Aperçu : <strong>{willCreate}</strong> horaire{willCreate > 1 ? 's' : ''} {willCreate > 1 ? 'seront créés' : 'sera créé'}{conflictCount > 0 && batchConflictMode === 'skip' ? ` (${conflictCount} ignoré${conflictCount > 1 ? 's' : ''})` : ''}{sautes && <>, {sautes}</>}</>
                      : sautes ? <>Aucun horaire à créer : {sautes}.</> : 'Configuration incomplète'}
                  </span>
                  <button style={pls.exportBtn} onClick={() => setShowBatchModal(false)}>{batchSaving ? 'Fermer' : 'Annuler'}</button>
                  <button style={{ ...pls.addBtn, opacity: willCreate === 0 || batchSaving || !groupeePrete ? 0.5 : 1 }} onClick={doBatchCreate} disabled={willCreate === 0 || batchSaving || !groupeePrete}>
                    {batchSaving ? 'Création…' : `Créer (${willCreate})`}
                  </button>
                </div>
              </div>
          </Fenetre>
        );
      })()}
    </div>
  );
};

export default Planning;
