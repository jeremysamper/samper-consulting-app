import React from 'react';
import { getDemoData, getPermissionsForRole } from '../../data/demoData.js';
import { confirmLegacy, getBrowserWindow, notifyLegacy, readLegacyStorage } from '../../legacy/legacyApi.js';
import { LibellesHoraires, libellesHoraires } from './ShiftCell.jsx';
import { useGrilleClavier } from './useGrilleClavier.js';
import { pls } from './Planning.styles.js';
import { userDisplay } from '../../utils/userDisplay.js';
import { dbService } from '../../services/dbService.js';
import { useTeamPhones } from '../../hooks/useTeamPhones.js';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { ouvrirCompte, ouvrirDossier } from '../../services/navigationService.js';
import { DOSSIERS_MODULES, peutOuvrirDocuments, peutReglerVisibilite } from '../documents/gardesDocuments.js';
import { peutOuvrirSection } from '../../components/ui/BoutonRegler.jsx';
import { punchOnlineOrQueue } from '../../services/offline/punchSync.js';
import { useAbsences } from '../../hooks/useAbsences.js';
import { absenceDe, metaMotif } from '../../utils/absences.js';
import { zurichClock, zurichLundi, zurichToday } from '../../utils/zurichTime.js';
import { useEchanges } from './echanges.js';
import AbsencesModal from './AbsencesModal.jsx';
import ATraiter from './ATraiter.jsx';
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
import { lireCase, regleDepot } from './planningGlisser.js';
import ExportModal from './ExportModal.jsx';
import MonPlanning from './MonPlanning.jsx';
import { Fenetre } from './planningUi.jsx';
import { ajouterJours as ajouterJoursIso, formatDuree, libelleModele } from './planningModeles.js';
import { controleHoraire } from './controleHoraire.js';
import { usePlanningMasques } from '../../hooks/usePlanningMasques.js';
import { usePlanningGroupes } from '../../hooks/usePlanningGroupes.js';
import { usePlanningModeles } from '../../hooks/usePlanningModeles.js';
import { messageErreur } from '../../utils/messageErreur.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import { envoyerHorsPlanning, horaireHorsPlanning } from './pointageDuJour.js';
import { equipeDuPlanning, heuresContractuelles, peutEcrirePlanning } from './gardesPlanning.js';
import MasquesModal from './MasquesModal.jsx';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { MESSAGE_BORNE, estRefusBorne } from './borne/borneLogique.js';
import { maisonFermee, periodeDe } from '../../utils/reglagesMaison.js';
import { useContrats } from './contratsService.js';
import { calcHeures, periodeEnCours, soldePersonne } from './soldesHeures.js';
import { TEXTES_CCNT, analyserEquipe, constatsParCase, decaler as decalerCcnt, infractionsCreees, lundiDe as lundiCcnt } from './conformiteCcnt.js';
import { ConfirmationCcnt, PanneauCcnt } from './ConformiteCcnt.jsx';
import { constatsDelai, etatBarre, etatEmploye, etatSemaine, marquesChangement, semainesDes } from './publicationPlanning.js';
import { usePublicationsPlanning } from './usePublicationsPlanning.js';
import { estDirection } from '../comptabilite/gardesCompta.js';
import { readText, writeText } from '../../utils/storage.js';
import { ecranOuvert } from '../statistiques/gardesStatistiques.js';
import { isModuleActiveForEtab } from '../moduleConfig.js';
import { CLE_REMPLACEMENTS, FenetreRemplacer, peutRemplacer, useRemplacements } from '../remplacements/index.js';
import PlanningTelephone from './PlanningTelephone.jsx';
import { DATE_ISO } from './planningAides.jsx';
import PointageJour from './PointageJour.jsx';
import GrillePlanning from './GrillePlanning.jsx';
import FenetreDetail from './FenetreDetail.jsx';
import FenetreHoraire from './FenetreHoraire.jsx';
import ReleveCcnt from './ReleveCcnt.jsx';
import SaisieGroupee from './SaisieGroupee.jsx';
import PlanningAccueil from './PlanningAccueil.jsx';
import ActionsEcran from './ActionsEcran.jsx';

// Coût du personnel (direction seulement) : chargé à la demande, la lecture de
// la Comptabilité ne part que pour qui voit les salaires.
const CarteCoutPersonnel = React.lazy(() => import('./CarteCoutPersonnel.jsx'));

// ─────────────────────────────────────────────────────
// PLANNING & POINTAGE - Module unifié, par établissement, responsive
// ─────────────────────────────────────────────────────

const Planning = ({ user, etablissement, initialTab }) => {
  const browserWindow = getBrowserWindow();
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();

  // Lundi et jour d'aujourd'hui à Zurich. toISOString() rendait le jour UTC :
  // entre minuit et 1 h (2 h en été), la grille commençait un dimanche et le
  // coût du personnel portait sur la semaine précédente (audit du 19.11.2026).
  const getMondayOfCurrentWeek = () => zurichLundi();
  const todayStr = zurichToday();

  // Semaine, jour du pointage et jour du téléphone demandés (lot E) : l'écran
  // les montre dès que leurs horaires sont lus (selectedDate, pointageDate et
  // mobileDate, plus bas) et garde la vue d'avant en attendant.
  const [semaineDemandee, setSelectedDate] = React.useState(getMondayOfCurrentWeek());
  const [jourPointageDemande, setPointageDate] = React.useState(todayStr);
  const [jourMobileDemande, setMobileDate] = React.useState(todayStr); // mobile : l'unité de lecture est le jour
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
  React.useEffect(() => { assurerAbsencesDepuis(semaineDemandee); }, [semaineDemandee, assurerAbsencesDepuis]);
  React.useEffect(() => { assurerAbsencesDepuis(jourMobileDemande); }, [jourMobileDemande, assurerAbsencesDepuis]);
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
    semaine: semaineDemandee, jourMobile: jourMobileDemande, jourPointage: jourPointageDemande,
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
  // Une semaine ou un jour plus ancien en cours de lecture : l'écran garde la
  // vue d'avant (ni « Chargement… » ni focus perdu) et passe à la demande dès
  // que ses horaires sont là.
  const demandeEcran = { semaine: semaineDemandee, jourMobile: jourMobileDemande, jourPointage: jourPointageDemande };
  const demandeLue = horairesCouvrent(besoinHoraires);
  const [vueEcran, setVueEcran] = React.useState(demandeEcran);
  if (demandeLue && (vueEcran.semaine !== demandeEcran.semaine || vueEcran.jourMobile !== demandeEcran.jourMobile || vueEcran.jourPointage !== demandeEcran.jourPointage)) {
    setVueEcran(demandeEcran);
  }
  const { semaine: selectedDate, jourMobile: mobileDate, jourPointage: pointageDate } = demandeLue ? demandeEcran : vueEcran;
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
    <ActionsEcran
      activeTab={activeTab} canExport={canExport} canWrite={canWrite} choixAbsences={choixAbsences}
      choixContrats={choixContrats} choixReglages={choixReglages} isMobile={isMobile}
      masquesEtab={masquesEtab} mobileDate={mobileDate} modeles={modeles} nbATraiter={nbATraiter}
      openBatchModal={openBatchModal} openNouvelHoraire={openNouvelHoraire}
      ouvrirDupliquer={ouvrirDupliquer} selectedDate={selectedDate} selectionMode={selectionMode}
      setATraiterOuvert={setATraiterOuvert} setExportOuvert={setExportOuvert}
      setRemplissage={setRemplissage} setSelectedIds={setSelectedIds}
      setSelectionMode={setSelectionMode} setShowMasques={setShowMasques}
      toggleSelectionMode={toggleSelectionMode} user={user}
    />
  ) : null;

  const glisse = glisser.glisse;

  return (
    <div style={pls.root} className="pl-ecran">
      {/* ─── Accueil du module, ou en-tête de l'écran de tâche ─── */}
      {ecran === ECRAN_ACCUEIL ? (
        <PlanningAccueil
          absencesEtab={absencesEtab} absencesVisibles={absencesVisibles} canExport={canExport}
          canWrite={canWrite} choixAbsences={choixAbsences} choixContrats={choixContrats}
          choixReglages={choixReglages} dernierGesteRef={dernierGesteRef}
          dureeLisible={dureeLisible} echanges={echanges} echangesRepris={echangesRepris}
          employees={employees} enCoursAccueil={enCoursAccueil} estComptePoste={estComptePoste}
          groupeDeId={groupeDeId} groupesActifs={groupesActifs} horaires={horaires}
          isMobile={isMobile} mesGroupesPoste={mesGroupesPoste} nomDe={nomDe}
          planningEtab={planningEtab} planningVisible={planningVisible}
          pointePourMoi={pointePourMoi} pointerArrivee={pointerArrivee}
          pointerDepart={pointerDepart} pointerHorsPlanning={pointerHorsPlanning}
          remplacements={remplacements} setEcran={setEcran} setEnCoursAccueil={setEnCoursAccueil}
          setExportOuvert={setExportOuvert} setRemplacerShiftId={setRemplacerShiftId}
          setShowDupliquer={setShowDupliquer} user={user}
        />
      ) : (
        <EcranTache titre={titreEcran} onRetour={retourAccueil} actions={actionsEcran} />
      )}

      {/* ─── Jour affiché du pointage ─── (la semaine de la grille est dans
          l'en-tête de sa carte, collée au contenu) */}
      {activeTab === 'pointage' && (
      <div style={pls.tabs} className="no-print">
        <div style={{ flex: 1 }} />
        <input type="date" aria-label="Jour affiché" value={jourPointageDemande} onChange={e => setPointageDate(e.target.value)} style={pls.datePicker} />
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

      {/* Contenu */}
      {activeTab === 'moi' ? (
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
        {isMobile ? (
          <PlanningTelephone
            absencesVisibles={absencesVisibles}
            barrePub={barrePub}
            canWrite={canWrite}
            demoData={demoData}
            echanges={echanges}
            enSections={enSections}
            groupesActifs={groupesActifs}
            idPl={idPl}
            libelleFermeture={libelleFermeture}
            libelles={libelles}
            marquesPub={marquesPub}
            jourDemande={jourMobileDemande}
            mobileDate={mobileDate}
            openAddPrefill={openAddPrefill}
            openEditShift={openEditShift}
            passeFiltre={passeFiltre}
            phones={phones}
            planningVisible={planningVisible}
            prenomDe={prenomDe}
            publicationsEtab={publicationsEtab}
            selectedIds={selectedIds}
            selectionMode={selectionMode}
            setMobileDate={setMobileDate}
            todayStr={todayStr}
            toggleShiftSelected={toggleShiftSelected}
          />
        ) : (
          <GrillePlanning
            absencesVisibles={absencesVisibles} barrePub={barrePub} canWrite={canWrite}
            clavier={clavier} constatsCcntCase={constatsCcntCase} contratsEtab={contratsEtab}
            coutJours={coutJours} currentMonthLabel={currentMonthLabel} DAYS={DAYS}
            debutGrille={debutGrille} demoData={demoData} dureeLisible={dureeLisible}
            echanges={echanges} enSections={enSections} etablissement={etablissement}
            filtreEffectif={filtreEffectif} finGrille={finGrille}
            getMondayOfCurrentWeek={getMondayOfCurrentWeek} getShiftsDay={getShiftsDay}
            glisse={glisse} glisser={glisser} glisserActif={glisserActif} horizon={horizon}
            idPl={idPl} joursGrille={joursGrille} libelleFermeture={libelleFermeture}
            libelles={libelles} lignesGrille={lignesGrille} marquesPub={marquesPub}
            monthlyHoursByUser={monthlyHoursByUser} ongletsGroupes={ongletsGroupes}
            openAddPrefill={openAddPrefill} openEditShift={openEditShift} phones={phones}
            prenomDe={prenomDe} publicationsEtab={publicationsEtab} remplirCase={remplirCase}
            remplissage={remplissage} resumeCout={resumeCout} selectedDate={selectedDate}
            selectedIds={selectedIds} selectionMode={selectionMode}
            semaineDemandee={semaineDemandee} setGroupeFiltre={setGroupeFiltre}
            setHorizon={setHorizon} setSelectedDate={setSelectedDate} shiftsGrille={shiftsGrille}
            toggleShiftSelected={toggleShiftSelected} voitCoutPersonnel={voitCoutPersonnel}
            weeklyHoursByUser={weeklyHoursByUser}
          />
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
        <PointageJour
          canPointShift={canPointShift}
          canWrite={canWrite}
          demoData={demoData}
          dureeLisible={dureeLisible}
          enSections={enSections}
          isMobile={isMobile}
          passeFiltre={passeFiltre}
          planningVisible={planningVisible}
          pointageDate={pointageDate}
          pointerArrivee={pointerArrivee}
          pointerDepart={pointerDepart}
          resetPointage={resetPointage}
          setSelectedShift={setSelectedShift}
          setShowDetailModal={setShowDetailModal}
        />
      ) : null}

      {/* Modale détail */}
      {/* Fenêtres sur Fenetre : portail, rôle de dialogue, Échap, « × » nommé,
          geste retour ; ouvertes depuis un menu, elles restent ouvertes. */}
      {showDetailModal && selectedShift && (
        <FenetreDetail
          canPointShift={canPointShift} canWrite={canWrite} legacySB={legacySB}
          peutRemplacerShift={peutRemplacerShift} phones={phones}
          pointageEditForm={pointageEditForm} pointageEditMode={pointageEditMode}
          pointageEditSaving={pointageEditSaving} pointerArrivee={pointerArrivee}
          pointerDepart={pointerDepart} resetPointage={resetPointage} selectedShift={selectedShift}
          setPlanning={setPlanning} setPointageEditForm={setPointageEditForm}
          setPointageEditMode={setPointageEditMode} setPointageEditSaving={setPointageEditSaving}
          setRemplacerShiftId={setRemplacerShiftId} setSelectedShift={setSelectedShift}
          setShowDetailModal={setShowDetailModal}
        />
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
        <FenetreHoraire
          absencesVisibles={absencesVisibles} canWrite={canWrite} confirmerCcnt={confirmerCcnt}
          controleSaisie={controleSaisie} demoData={demoData} dureeLisible={dureeLisible}
          editForm={editForm} editionPrete={editionPrete} employees={employees} etabId={etabId}
          idPl={idPl} isMobile={isMobile} legacySB={legacySB} modeles={modeles}
          peutRemplacerShift={peutRemplacerShift} planningEtab={planningEtab}
          setEditForm={setEditForm} setPlanning={setPlanning}
          setRemplacerShiftId={setRemplacerShiftId} setShowDetailModal={setShowDetailModal}
          setShowEditModal={setShowEditModal}
        />
      )}

      {/* Remplacer un absent (lot RH-R1) */}
      {remplacerShiftId && (
        <FenetreRemplacer shiftId={remplacerShiftId} service={remplacements} nomDe={nomDe}
          onClose={() => setRemplacerShiftId(null)} onValide={() => horaires.relire()} />
      )}

      <ReleveCcnt
        ccntEmployeeId={ccntEmployeeId} ccntJoursFeries={ccntJoursFeries}
        ccntJoursRepos={ccntJoursRepos} ccntMonth={ccntMonth} ccntSoldePrec={ccntSoldePrec}
        ccntVacances={ccntVacances} demoData={demoData} equipe={equipe} etabId={etabId}
        etablissement={etablissement} planning={planning} releveCcntPret={releveCcntPret}
        setCcntEmployeeId={setCcntEmployeeId} setCcntJoursFeries={setCcntJoursFeries}
        setCcntJoursRepos={setCcntJoursRepos} setCcntMonth={setCcntMonth}
        setCcntSoldePrec={setCcntSoldePrec} setCcntVacances={setCcntVacances}
        setShowCCNTModal={setShowCCNTModal} showCCNTModal={showCCNTModal}
      />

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
      {showBatchModal && (
        <SaisieGroupee
          batchConflictMode={batchConflictMode} batchDebut={batchDebut} batchEnd={batchEnd}
          batchFin={batchFin} batchModele={batchModele} batchOuvertureRef={batchOuvertureRef}
          batchPause={batchPause} batchPoste={batchPoste} batchSaving={batchSaving}
          batchStart={batchStart} batchTypeShift={batchTypeShift} batchUserIds={batchUserIds}
          batchWeekdays={batchWeekdays} confirmerCcnt={confirmerCcnt} demoData={demoData}
          dureeLisible={dureeLisible} employees={employees} estAbsent={estAbsent} etabId={etabId}
          groupeDeId={groupeDeId} groupeePrete={groupeePrete} groupesActifs={groupesActifs}
          groupesEtab={groupesEtab} indexEtab={indexEtab} legacySB={legacySB} modeles={modeles}
          setBatchConflictMode={setBatchConflictMode} setBatchDebut={setBatchDebut}
          setBatchEnd={setBatchEnd} setBatchFin={setBatchFin} setBatchModele={setBatchModele}
          setBatchPause={setBatchPause} setBatchPoste={setBatchPoste} setBatchSaving={setBatchSaving}
          setBatchStart={setBatchStart} setBatchTypeShift={setBatchTypeShift}
          setBatchUserIds={setBatchUserIds} setBatchWeekdays={setBatchWeekdays}
          setPlanning={setPlanning} setShowBatchModal={setShowBatchModal}
        />
      )}
    </div>
  );
};

export default Planning;
