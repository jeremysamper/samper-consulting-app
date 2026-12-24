import React from 'react';
import { getDemoData, getPermissionsForRole } from '../../data/demoData.js';
import { getBrowserWindow, readLegacyStorage } from '../../legacy/legacyApi.js';
import { libellesHoraires } from './ShiftCell.jsx';
import { useGrilleClavier } from './useGrilleClavier.js';
import { pls } from './Planning.styles.js';
import { userDisplay } from '../../utils/userDisplay.js';
import { dbService } from '../../services/dbService.js';
import { useTeamPhones } from '../../hooks/useTeamPhones.js';
import { SegmentedTabs } from '../../components/ui/index.jsx';
import { ouvrirCompte, ouvrirDossier } from '../../services/navigationService.js';
import { DOSSIERS_MODULES, peutOuvrirDocuments, peutReglerVisibilite } from '../documents/gardesDocuments.js';
import { peutOuvrirSection } from '../../components/ui/BoutonRegler.jsx';
import { useAbsences } from '../../hooks/useAbsences.js';
import { absenceDe, metaMotif } from '../../utils/absences.js';
import { zurichLundi, zurichToday } from '../../utils/zurichTime.js';
import { useEchanges } from './echanges.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import { useEcrituresHoraires } from './useEcrituresHoraires.js';
import { indexerHoraires } from './indexHoraires.js';
import { useHorairesPlanning } from './useHorairesPlanning.js';
import { besoinPlanning, contexteEcriture } from './fenetreHoraires.js';
import { useGlisserHoraires } from './useGlisserHoraires.js';
import { lireCase, regleDepot } from './planningGlisser.js';
import { formatDuree } from './planningModeles.js';
import { controleHoraire } from './controleHoraire.js';
import { usePlanningMasques } from '../../hooks/usePlanningMasques.js';
import { usePlanningGroupes } from '../../hooks/usePlanningGroupes.js';
import { usePlanningModeles } from '../../hooks/usePlanningModeles.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import { equipeDuPlanning, peutEcrirePlanning } from './gardesPlanning.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { maisonFermee, periodeDe } from '../../utils/reglagesMaison.js';
import { useContrats } from './contratsService.js';
import { periodeEnCours, soldePersonne } from './soldesHeures.js';
import { usePublicationsPlanning } from './usePublicationsPlanning.js';
import { estDirection } from '../comptabilite/gardesCompta.js';
import { readText, writeText } from '../../utils/storage.js';
import { ecranOuvert } from '../statistiques/gardesStatistiques.js';
import { isModuleActiveForEtab } from '../moduleConfig.js';
import { CLE_REMPLACEMENTS, peutRemplacer, useRemplacements } from '../remplacements/index.js';
import { useLargeur } from '../groupes/useLargeur.js';
import { DATE_ISO } from './planningAides.jsx';
import PlanningAccueil from './PlanningAccueil.jsx';
import ActionsEcran, { BoutonATraiter } from './ActionsEcran.jsx';
import SemaineGrille from './SemaineGrille.jsx';
import { BandeauRemplissage, BandeauSelection } from './BandeauxGrille.jsx';
import { useConfirmationCcnt } from './useConfirmationCcnt.js';
import { filtreDesGroupes } from './filtreGroupes.js';
import { actionsPointage } from './actionsPointage.js';
import { ouvertureFenetres } from './ouvertureFenetres.js';
import { actionsSelection } from './actionsSelection.js';
import { useCompositionGrille } from './useCompositionGrille.jsx';
import { useHeuresEquipe } from './useHeuresEquipe.js';
import ContenuPlanning from './ContenuPlanning.jsx';
import FenetresPlanning from './FenetresPlanning.jsx';
import { horairesAVerifier, periodeAVerifier } from './pointageRegles.js';
import { useConfirmationPointage } from './ConfirmationPointage.jsx';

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
  // toucher de la tuile « Pointer l'arrivée » : un double tap ne pointe pas le départ.
  const horsPlanningEnCoursRef = React.useRef(false);
  const dernierGesteRef = React.useRef(-Infinity);
  // Confirmation d'un départ ou d'une arrivée hors planning (lot D) : la
  // fenêtre est rendue en fin d'écran, la question part des gestes.
  const confirmationPointage = useConfirmationPointage();
  const [enCoursAccueil, setEnCoursAccueil] = React.useState(false);
  const [isMobile, setIsMobile] = React.useState(browserWindow?.innerWidth < 768);
  // La place de l'écran, comptée en tailles de texte (elle suit la préférence de
  // l'appareil). Large : la barre porte la semaine et tous ses mots. Serrée :
  // « Gérer » et « Ajouter » n'y ont plus que leur signe. Étroite (tablette
  // debout) : la semaine passe au-dessus de la grille.
  const [refEcran, largeurEcran] = useLargeur();
  const tailles = largeurEcran / (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--t2')) || 16);
  const place = tailles >= 65 ? 'large' : tailles >= 57 ? 'serree' : 'etroite';

  // === Export CCNT ===
  const [showCCNTModal, setShowCCNTModal] = React.useState(false);
  const [ccntEmployeeId, setCcntEmployeeId] = React.useState(null);
  const [ccntMonth, setCcntMonth] = React.useState(todayStr.slice(0, 7)); // YYYY-MM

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
  const [showDupliquer, setShowDupliquer] = React.useState(false);
  const [exportOuvert, setExportOuvert] = React.useState(false);
  // Fenêtre « À traiter », ouverte par le bouton posé au-dessus de la grille.
  const [aTraiterOuvert, setATraiterOuvert] = React.useState(false);

  // Modes de la grille, pour qui gère le planning, un seul à la fois. Sélection
  // rapide : chaque horaire, nom, jour et catégorie porte une case à cocher, et
  // un bandeau duplique ou supprime ce qui est pris. Remplissage : chaque case
  // touchée reçoit le modèle choisi. « Terminer », Échap et le retour au module
  // les quittent.
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState(new Set());
  const [remplissage, setRemplissage] = React.useState(null); // modèle posé à chaque case touchée
  const quitterModes = () => { setRemplissage(null); setSelectionMode(false); setSelectedIds(new Set()); };
  const basculerSelection = () => { quitterModes(); setSelectionMode(!selectionMode); };
  const demarrerRemplissage = (modele) => { quitterModes(); setRemplissage(modele); };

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
    surRetour: quitterModes,
    surEchap: () => {
      if (!selectionMode && !remplissage) return false;
      quitterModes();
      return true;
    },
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

  const {
    enSections, filtreEffectif, ongletsGroupes, passeFiltre
  } = filtreDesGroupes({
    activeTab, canWrite, employees, estComptePoste, groupeDeId, groupeFiltre, groupesActifs,
    groupesEtab, mesGroupesPoste, user
  });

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
    ecrit: canWrite, demandes: absencesEtab.demandes, verifierDepuis: periodeAVerifier(todayStr).depuis,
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

  const {
    absencesCcnt, confirmationCcnt, confirmerCcnt, reglagesCcnt, repondreCcnt
  } = useConfirmationCcnt({
    absencesEtab, etablissement, planningEtab
  });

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

  const {
    monthlyHoursByUser, weeklyHoursByUser
  } = useHeuresEquipe({
    DAYS, employees, indexEtab, selectedDate
  });

  const {
    barrePub, constatsCcnt, constatsCcntCase, coutJours, currentMonthLabel, debutGrille, finGrille,
    joursGrille, lignesGrille, marquesPub, pointsCcntPub, porteeCout, publicationEmploye,
    setCoutJours, shiftsGrille
  } = useCompositionGrille({
    absencesCcnt, canWrite, DAYS, employees, estMasque, filtreEffectif, groupesActifs, groupesEtab,
    isMobile, mobileDate, passeFiltre, planningEtab, publicationPrete, publicationsEtab,
    reglagesCcnt, selectedDate, todayStr
  });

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

  const {
    pointerArrivee, pointerDepart, pointerHorsPlanning, resetPointage
  } = actionsPointage({
    demander: confirmationPointage.demander, etabId, horsPlanningEnCoursRef, legacySB, maison, nomDe,
    planningEtab, punchEnCoursRef, setPlanning, setSelectedShift, user
  });

  // ═══════════════ DUPLICATION ═══════════════

  // ─── État pour la correction manuelle du pointage ───
  // Le pointage normal passe par RPC Supabase (heures générées côté serveur,
  // anti-fraude). Cette correction est réservée aux managers et permet de
  // saisir/effacer manuellement les heures quand un employé a oublié de pointer.
  const [pointageEditMode, setPointageEditMode] = React.useState(false);
  const [pointageEditForm, setPointageEditForm] = React.useState({ debut: '', fin: '' });
  const [pointageEditSaving, setPointageEditSaving] = React.useState(false);

  // Pointage à vérifier (lot D) : la ligne d'« À traiter » ouvre le détail de
  // l'horaire (raison, « Garder le pointage », correction) ; « Corriger
  // manuellement » de la fenêtre « Un horaire » ouvre la correction à sa place
  // (la saisie de la fenêtre, qui porte les heures pointées de son ouverture,
  // ne peut plus repartir par-dessus) ; une garde remplace l'horaire par celui
  // que la base rend.
  const ouvrirPointage = (shift) => {
    setSelectedShift(shift);
    setPointageEditMode(false);
    setShowDetailModal(true);
  };
  const ouvrirCorrection = (shift) => {
    setShowEditModal(false);
    setSelectedShift(shift);
    setPointageEditForm({ debut: shift.pointageDebut || '', fin: shift.pointageFin || '' });
    setPointageEditMode(true);
    setShowDetailModal(true);
  };
  const surGarde = (garde) => {
    if (!garde?.id) return;
    setPlanning(prev => prev.map(s => s.id === garde.id ? garde : s));
    setSelectedShift(prev => prev && prev.id === garde.id ? garde : prev);
  };

  // « Dupliquer vers… » (mode sélection) : copie des horaires sélectionnés
  // vers plusieurs jours × employés (DupliquerVersModal). Horaires cochés | null.
  const [demultSources, setDemultSources] = React.useState(null);

  // ─── Suppression des horaires sélectionnés ───
  // Une seule requête delete().in('id', [...]), après confirmation.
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

  // Pointages à vérifier (lot D) : du 1er du mois précédent à hier, pour qui
  // gère le planning (« À traiter », pointageRegles.js).
  const periodeVerif = periodeAVerifier(todayStr);
  const aVerifierListe = canWrite ? horairesAVerifier(planningVisible, periodeVerif.depuis, periodeVerif.jusqua) : [];

  // La fenêtre « À traiter » se ferme quand plus rien n'attend : une demande
  // arrivée plus tard ne la rouvre pas d'elle-même.
  const resteATraiter = absencesEtab.demandes.length + aVerifierListe.length
    + (echanges.statut === 'pret' ? echanges.echanges.filter(e => e.statut === 'repris').length : 0);
  React.useEffect(() => { if (!resteATraiter) setATraiterOuvert(false); }, [resteATraiter]);

  // Grille lisible au clavier et au lecteur d'écran (lot B de l'audit du
  // planning) : préfixe des ids de noms, libellés communs des cases, et un
  // seul arrêt de tabulation pour qui peut agir sur la grille.
  const idPl = React.useId();
  const libelles = React.useMemo(() => libellesHoraires(`${idPl}lbl-`), [idPl]);
  const clavier = useGrilleClavier(canWrite);

  // Loading guard APRÈS tous les hooks (sinon React error #310 : hooks appelés de manière conditionnelle)
  if (loading) return <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text2)' }}>Chargement…</div>;

  const {
    allVisibleSelected, basculerHoraires, doBulkDelete, lots, toggleSelectAllVisible, toggleShiftSelected
  } = actionsSelection({
    isMobile, joursGrille, legacySB, mobileDate, passeFiltre, planningVisible, quitterModes, selectedIds,
    setBulkDeleting, setPlanning, setSelectedIds, setShowBulkDeleteConfirm, shiftsGrille
  });

  const {
    apresDuplication, lundiDe, openBatchModal, openCCNTModal, openDuplicateSelection,
    ouvrirDupliquer
  } = ouvertureFenetres({
    assurerHoraires, batchOuvertureRef, ecran, equipe, isMobile, lectureEchec, mobileDate, modeles,
    planningEtab, selectedDate, selectedIds, setBatchConflictMode, setBatchDebut, setBatchEnd,
    setBatchFin, setBatchModele, setBatchPause, setBatchPoste, setBatchStart, setBatchTypeShift,
    setBatchUserIds, setBatchWeekdays, setCcntEmployeeId, setCcntMonth, setDemultSources, setEcran,
    setMobileDate, setSelectedDate, setShowBatchModal, setShowCCNTModal, setShowDupliquer, todayStr
  });

  // Choix de « Gérer », partagés par la barre de la grille et la tuile Gérer
  // de l'accueil, avec les gardes d'aujourd'hui.
  // « À traiter » (lot L5) : demandes de congé, échanges repris et pointages
  // à vérifier (lot D), pour qui gère le planning.
  const echangesRepris = echanges.statut === 'pret' ? echanges.echanges.filter(e => e.statut === 'repris') : [];
  const aTraiterVisible = canWrite && (absencesEtab.demandes.length > 0 || echangesRepris.length > 0 || aVerifierListe.length > 0);
  const choixAbsences = absencesEtab.status !== 'absent' && { titre: 'Absences', detail: 'Congés, formations et absences de l\'équipe.', onClick: () => setShowAbsences(true) };

  // Modèles d'horaires, groupes, contrats et pointage : Réglages > Planning
  // (plan 15, lot 2). « Gérer » y renvoie, pour qui ouvre ces sections.
  const choixReglages = peutOuvrirSection('planning_modeles', { user, etablissement, shellMode: 'ordinateur' })
    && { titre: 'Régler le planning', detail: "Modèles d'horaires, catégories, contrats et pointage", onClick: () => ouvrirCompte('planning_modeles') };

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
  const nbATraiter = aTraiterVisible ? absencesEtab.demandes.length + echangesRepris.length + aVerifierListe.length : 0;

  // « À traiter » se pose à côté du choix de l'équipe : au-dessus de la grille à
  // l'ordinateur, au-dessus du jour au téléphone, où il rejoint la barre de
  // l'écran quand il n'y a pas d'équipe à choisir.
  const boutonATraiter = <BoutonATraiter nombre={nbATraiter} onOuvrir={() => setATraiterOuvert(true)} />;
  const grille = activeTab === 'planning';

  // Barre de l'écran, sur la ligne de la semaine (EcranTache).
  const actionsEcran = (grille || activeTab === 'pointage') ? (
    <ActionsEcran
      activeTab={activeTab} aTraiter={grille && isMobile && !ongletsGroupes ? boutonATraiter : null}
      basculerSelection={basculerSelection} canExport={canExport} canWrite={canWrite} choixAbsences={choixAbsences}
      choixContrats={choixContrats} choixReglages={choixReglages} demarrerRemplissage={demarrerRemplissage}
      isMobile={isMobile} masquesEtab={masquesEtab} mobileDate={mobileDate} modeles={modeles}
      openBatchModal={openBatchModal} openNouvelHoraire={openNouvelHoraire}
      ouvrirDupliquer={ouvrirDupliquer} selectedDate={selectedDate} selectionMode={selectionMode}
      setExportOuvert={setExportOuvert} setShowMasques={setShowMasques} user={user}
    />
  ) : null;

  // Bandeau du mode en cours, au-dessus de la grille ; au téléphone, celui de la
  // sélection se pose en bas de l'écran.
  const bandeau = selectionMode ? (
    <BandeauSelection
      nombre={selectedIds.size} toutPris={allVisibleSelected} telephone={isMobile}
      onTout={toggleSelectAllVisible} onDupliquer={openDuplicateSelection}
      onSupprimer={() => setShowBulkDeleteConfirm(true)} onTerminer={quitterModes}
    />
  ) : remplissage && !isMobile ? (
    <BandeauRemplissage modele={remplissage} modeles={modeles} onChange={setRemplissage} onTerminer={quitterModes} />
  ) : null;

  // La semaine affichée : à la place du titre de l'écran, ou au-dessus de la
  // grille quand la place manque. Au téléphone, c'est un jour (PlanningTelephone).
  const semaine = grille && !isMobile ? (
    <SemaineGrille
      aide={canWrite} idTitre={`${idPl}semaine`} lundiCourant={getMondayOfCurrentWeek()}
      selectedDate={selectedDate} semaineDemandee={semaineDemandee} setSelectedDate={setSelectedDate}
    />
  ) : null;
  const semaineEnTete = place !== 'etroite';

  const glisse = glisser.glisse;

  return (
    <div ref={refEcran} style={pls.root} className="pl-ecran" data-place={place}>
      {/* ─── Accueil du module, ou en-tête de l'écran de tâche ─── */}
      {ecran === ECRAN_ACCUEIL ? (
        <PlanningAccueil
          absencesEtab={absencesEtab} absencesVisibles={absencesVisibles} aVerifier={aVerifierListe} canExport={canExport}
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
          setShowDupliquer={setShowDupliquer} surGarde={surGarde} ouvrirPointage={ouvrirPointage} user={user}
        />
      ) : (
        <EcranTache
          titre={titreEcran} onRetour={retourAccueil} actions={actionsEcran}
          periode={semaineEnTete ? semaine : null}
        />
      )}

      {/* Filtre par groupe (Salle, Cuisine, groupes ajoutés). La grille et les
          pointages le portent dans la barre de leur période. */}
      {ongletsGroupes && grille && isMobile && (
        <div className="ligne-choix no-print">
          <SegmentedTabs size="sm" active={filtreEffectif} onChange={setGroupeFiltre} tabs={ongletsGroupes} />
          {boutonATraiter}
        </div>
      )}

      {/* Lecture des horaires en échec : ce qui s'affiche n'est peut-être pas à jour. */}
      {lectureEchec && <div className="no-print"><BandeauNonActualise onRetry={() => horaires.relire()} /></div>}

      {/* Contenu */}
      <ContenuPlanning
        absencesEtab={absencesEtab} absencesVisibles={absencesVisibles} activeTab={activeTab}
        assurerHoraires={assurerHoraires} aTraiter={boutonATraiter} bandeau={bandeau} barrePub={barrePub}
        basculerHoraires={basculerHoraires} canPointShift={canPointShift}
        canWrite={canWrite} clavier={clavier} constatsCcnt={constatsCcnt}
        constatsCcntCase={constatsCcntCase} contratsEtab={contratsEtab} coutJours={coutJours}
        currentMonthLabel={currentMonthLabel} DAYS={DAYS} debutGrille={debutGrille}
        demoData={demoData} dureeLisible={dureeLisible} echanges={echanges} enSections={enSections}
        etablissement={etablissement} filtreEffectif={filtreEffectif} finGrille={finGrille}
        getMondayOfCurrentWeek={getMondayOfCurrentWeek} getShiftsDay={getShiftsDay} glisse={glisse}
        glisser={glisser} glisserActif={glisserActif} groupesActifs={groupesActifs}
        horairesCouvrent={horairesCouvrent} horizon={horizon} idPl={idPl} isMobile={isMobile}
        jourMobileDemande={jourMobileDemande} jourPointageDemande={jourPointageDemande} joursGrille={joursGrille}
        libelleFermeture={libelleFermeture} libelles={libelles} lignesGrille={lignesGrille} lots={lots}
        marquesPub={marquesPub} mobileDate={mobileDate} monSolde={monSolde}
        monthlyHoursByUser={monthlyHoursByUser} nomDe={nomDe} ongletsGroupes={ongletsGroupes}
        openAddPrefill={openAddPrefill} openEditShift={openEditShift} passeFiltre={passeFiltre}
        phones={phones} planningEtab={planningEtab} planningVisible={planningVisible}
        pointageDate={pointageDate} pointePourMoi={pointePourMoi} pointerArrivee={pointerArrivee}
        pointerDepart={pointerDepart} pointsCcntPub={pointsCcntPub} porteeCout={porteeCout}
        prenomDe={prenomDe} publicationEmploye={publicationEmploye}
        publicationsEtab={publicationsEtab} remplirCase={remplirCase} remplissage={remplissage}
        selectedDate={selectedDate} selectedIds={selectedIds}
        selectionMode={selectionMode} semaine={semaineEnTete ? null : semaine} setCoutJours={setCoutJours}
        setExportOuvert={setExportOuvert} setGroupeFiltre={setGroupeFiltre} setHorizon={setHorizon}
        setMobileDate={setMobileDate} setPointageDate={setPointageDate}
        setSelectedShift={setSelectedShift} setShowDetailModal={setShowDetailModal}
        shiftsGrille={shiftsGrille} todayStr={todayStr} toggleShiftSelected={toggleShiftSelected}
        user={user} voitCoutPersonnel={voitCoutPersonnel} weeklyHoursByUser={weeklyHoursByUser}
      />

      <FenetresPlanning
        absencesEtab={absencesEtab} absencesVisibles={absencesVisibles} activeTab={activeTab}
        apresDuplication={apresDuplication}
        assurerHoraires={assurerHoraires} aTraiterOuvert={aTraiterOuvert}
        aTraiterVisible={aTraiterVisible} aVerifier={aVerifierListe} batchConflictMode={batchConflictMode}
        batchDebut={batchDebut} batchEnd={batchEnd} batchFin={batchFin} batchModele={batchModele}
        batchOuvertureRef={batchOuvertureRef} batchPause={batchPause} batchPoste={batchPoste}
        batchSaving={batchSaving} batchStart={batchStart} batchTypeShift={batchTypeShift}
        batchUserIds={batchUserIds} batchWeekdays={batchWeekdays} bulkDeleting={bulkDeleting}
        canExport={canExport} canPointShift={canPointShift} canWrite={canWrite}
        ccntEmployeeId={ccntEmployeeId} ccntMonth={ccntMonth} confirmationCcnt={confirmationCcnt}
        confirmerCcnt={confirmerCcnt} contratsEtab={contratsEtab} controleSaisie={controleSaisie}
        DAYS={DAYS} demoData={demoData} demultSources={demultSources} doBulkDelete={doBulkDelete}
        dureeLisible={dureeLisible} echanges={echanges} ecritures={ecritures} editForm={editForm}
        editionPrete={editionPrete} employees={employees} equipe={equipe} estAbsent={estAbsent}
        etabId={etabId} etablissement={etablissement} exportOuvert={exportOuvert}
        getMondayOfCurrentWeek={getMondayOfCurrentWeek} glisse={glisse} glisser={glisser}
        groupeDeId={groupeDeId} groupeePrete={groupeePrete} groupesActifs={groupesActifs}
        groupesEtab={groupesEtab} horaires={horaires} horairesCouvrent={horairesCouvrent}
        horizon={horizon} idPl={idPl} indexEtab={indexEtab} isMobile={isMobile}
        lectureEchec={lectureEchec} legacySB={legacySB} lundiDe={lundiDe} masquesEtab={masquesEtab}
        mobileDate={mobileDate} modeles={modeles} nomDe={nomDe} openCCNTModal={openCCNTModal}
        openNouvelHoraire={openNouvelHoraire}
        peutRemplacerShift={peutRemplacerShift} phones={phones} planning={planning}
        planningEtab={planningEtab} planningVisible={planningVisible}
        pointageEditForm={pointageEditForm} pointageEditMode={pointageEditMode}
        pointageEditSaving={pointageEditSaving} pointerArrivee={pointerArrivee}
        pointerDepart={pointerDepart} quitterModes={quitterModes} releveCcntPret={releveCcntPret} remplacements={remplacements}
        remplacerShiftId={remplacerShiftId} repondreCcnt={repondreCcnt}
        resetPointage={resetPointage} saisieRapide={saisieRapide} selectedDate={selectedDate}
        selectedIds={selectedIds} selectedShift={selectedShift}
        setATraiterOuvert={setATraiterOuvert} setBatchConflictMode={setBatchConflictMode}
        setBatchDebut={setBatchDebut} setBatchEnd={setBatchEnd} setBatchFin={setBatchFin}
        setBatchModele={setBatchModele} setBatchPause={setBatchPause} setBatchPoste={setBatchPoste}
        setBatchSaving={setBatchSaving} setBatchStart={setBatchStart}
        setBatchTypeShift={setBatchTypeShift} setBatchUserIds={setBatchUserIds}
        setBatchWeekdays={setBatchWeekdays} setCcntEmployeeId={setCcntEmployeeId}
        setCcntMonth={setCcntMonth} setDemultSources={setDemultSources} setEditForm={setEditForm}
        setExportOuvert={setExportOuvert} setPlanning={setPlanning}
        setPointageEditForm={setPointageEditForm} setPointageEditMode={setPointageEditMode}
        setPointageEditSaving={setPointageEditSaving} setRemplacerShiftId={setRemplacerShiftId}
        setSaisieRapide={setSaisieRapide} setSelectedShift={setSelectedShift}
        setShowAbsences={setShowAbsences} setShowBatchModal={setShowBatchModal}
        setShowBulkDeleteConfirm={setShowBulkDeleteConfirm} setShowCCNTModal={setShowCCNTModal}
        setShowDetailModal={setShowDetailModal} setShowDupliquer={setShowDupliquer}
        setShowEditModal={setShowEditModal} setShowMasques={setShowMasques}
        showAbsences={showAbsences} showBatchModal={showBatchModal}
        showBulkDeleteConfirm={showBulkDeleteConfirm} showCCNTModal={showCCNTModal}
        showDetailModal={showDetailModal} showDupliquer={showDupliquer}
        showEditModal={showEditModal} showMasques={showMasques}
        ouvrirCorrection={ouvrirCorrection} ouvrirPointage={ouvrirPointage} surGarde={surGarde}
        user={user}
      />
      {confirmationPointage.fenetre}
      {grille && isMobile && bandeau}
    </div>
  );
};

export default Planning;
