import React from 'react';
import { flushSync } from 'react-dom';
import { getDemoData, canManageModule, getPermissionsForRole } from '../../data/demoData.js';
import { ouvrirDossier } from '../../services/navigationService.js';
import { DOSSIERS_MODULES, peutOuvrirDocuments } from '../documents/gardesDocuments.js';
import { alertLegacy, confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';
import { CRENEAUX_PRESETS, CTRL_TYPES, ECRANS_HACCP, INITIAL_CONTROLS, INITIAL_CTRL_TPL, INITIAL_RELEVES, INITIAL_ZONES, ZONE_TYPES } from './HACCP.constants.js';
import { CreneauForm, CtrlForm, ZoneForm } from './ZoneForms.jsx';
import ZoneTile from './ZoneTile.jsx';
import ChampTemperature from './ChampTemperature.jsx';
import { hs } from './HACCP.styles.js';
import { creneauDuJour, isReleveConforme, parseHaccpNumber, trierCreneaux } from './HACCP.utils.js';
import { commentaireActions, compteControles, etatDuJour, verdictReleve } from './haccpJour.js';
import { zurichAjouterJours, zurichClock, zurichToday } from '../../utils/zurichTime.js';
import { useReglagesMaison } from '../../hooks/useReglagesMaison.js';
import { maisonFermee, periodeDe } from '../../utils/reglagesMaison.js';
import { dbService } from '../../services/dbService.js';
import { useSelection } from '../../hooks/useSelection.js';
import { useOrdreLectures } from '../../hooks/useOrdreLectures.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import { exportRowsToXlsx } from '../../utils/exportXlsx.js';
import { userDisplay } from '../../utils/userDisplay.js';
import AccueilHaccp from './AccueilHaccp.jsx';
import ReperesHaccp from './ReperesHaccp.jsx';
import MaintenantHaccp, { useTicMinute } from './MaintenantHaccp.jsx';
import AideHaccp, { useAideHaccp } from './AideHaccp.jsx';
import ProgrammeDuJour from './ProgrammeDuJour.jsx';
import ProblemesHaccp from './ProblemesHaccp.jsx';
import RegistreHaccp from './RegistreHaccp.jsx';
import ReleveGuide from './ReleveGuide.jsx';
import ControlesDuJour, { HistoriqueControles } from './ControlesDuJour.jsx';
import { Mesure, PlageTexte } from './ActionsCorrectives.jsx';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import EnTeteSection from '../../components/parcours/EnTeteSection.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { Camera, ClipboardCheck, Download, Folder, Plus } from 'lucide-react';
import { fenetreOuverte } from '../../components/ui/fenetreOuverte.js';
import { BoutonActions, Choix, st as stFenetre } from '../../components/ui/Fenetres.jsx';
import Interrupteur from '../roles/Interrupteur.jsx';
import Tracabilite from './Tracabilite.jsx';
import EtiquettesDlc from './EtiquettesDlc.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
import { peutConfigurerHaccp, peutSaisirHaccp, peutSupprimerHistoriqueHaccp } from './gardesHaccp.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import JoursCreneau from './JoursCreneau.jsx';
import { Btn, Compte, GroupeListe, NavPeriode, Rangee, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { chiffresReleves } from './serieHaccp.js';
import DossierControleFenetre from './DossierControleFenetre.jsx';
import { fusionnerEnAttente, phraseAttente, phraseGardes } from './relevesHorsLigne.js';
import { getPendingReleveCount, listPendingReleves, releverOnlineOrQueue, subscribePendingReleves } from '../../services/offline/haccpReleveSync.js';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.js';


// ─────────────────────────────────────────────────────
// MODULE HACCP : relevés, contrôles hygiène, config consultant
// ─────────────────────────────────────────────────────

// toLocaleDateString('fr-CH') rend les libellés en minuscules ("jeudi 10 juillet")
const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// Nombres, heures et données dans leurs propres nœuds : la phrase autour
// reste une entrée du glossaire.
const N = ({ children }) => <span data-no-translate="">{children}</span>;

const valeurLisible = (v) => v !== '' && v != null && !Number.isNaN(parseHaccpNumber(v));

// Toast d'un lot de relevés. Un toast part tel quel (pas de nœuds séparés) :
// nombres et heure restent dans le message, comme avant.
function messageReleves(n, heure, horsPlage) {
  const base = `${n} relevé${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''} à ${heure}`;
  return horsPlage > 0 ? `${base}, ${horsPlage} trop chaud ou trop froid : prévenez le chef` : base;
}

// Ligne de l'accueil quand la file de cet établissement n'est pas vide (D8).
// Le nombre dans son propre nœud : la phrase reste une entrée du glossaire.
function LigneAttente({ n }) {
  const phrase = phraseAttente(n).replace(/^\d+ /, '');
  return (
    <p role="status" className="haccp-attente" style={{ fontSize: 'var(--t2)', color: 'var(--text2)', fontFamily: 'var(--font)', lineHeight: 1.4, overflowWrap: 'anywhere' }}>
      <N>{n}</N> {phrase}
    </p>
  );
}

const TABLES_HACCP = ['haccp_zones', 'haccp_ctrl_templates', 'haccp_releves', 'haccp_controls', 'haccp_creneaux'];

// Délai pendant lequel un « Fait » se rattrape par « Annuler ».
const ANNULATION_CONTROLE_MS = 2 * 60 * 1000;

// ecranReglage : 'config' quand le module est monté dans la page des réglages
// (SectionReglagesHaccp.jsx), sur son seul écran de configuration.
const HACCP = ({ user, etablissement, ecranReglage = null }) => {
  const etabId = etablissement?.id || 'etab-1';
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const [zones, setZones]       = React.useState([]);
  const [ctrlTpls, setCtrlTpls] = React.useState([]);
  // relevesBruts : la dernière lecture du serveur plus les relevés écrits en
  // ligne depuis. La liste affichée (releves) y ajoute la file hors ligne.
  const [relevesBruts, setReleves] = React.useState([]);
  const [enAttenteFile, setEnAttenteFile] = React.useState([]);
  const [ecritsSession, setEcritsSession] = React.useState([]);
  const releves = React.useMemo(
    () => fusionnerEnAttente(relevesBruts, enAttenteFile, etabId, ecritsSession),
    [relevesBruts, enAttenteFile, etabId, ecritsSession],
  );
  const enLigne = useOnlineStatus();
  const [controls, setControls] = React.useState([]);
  const [creneaux, setCreneaux] = React.useState([]);

  // ─── Lecture : chargement | pret | echec (premier chargement sans donnée) ───
  // Une relecture en échec garde les données à l'écran et pose le bandeau
  // « Actualisation impossible » (enEchecRelecture) : jamais une liste vide,
  // jamais « Tout est à jour » sur des données qu'on n'a pas pu lire.
  const [lecture, setLecture] = React.useState('chargement');
  const [enEchecRelecture, setEnEchecRelecture] = React.useState(false);
  const [derniereMaj, setDerniereMaj] = React.useState(null);
  const aDesDonneesRef = React.useRef(false);
  const lectures = useOrdreLectures();

  // Un tic par minute : jour et heure de Zurich recalculés à chaque rendu.
  // Le jour courant est celui de Zurich, pas la date UTC du device : après
  // 22h en été, toISOString() bascule déjà au lendemain et le registre du soir
  // se serait rangé sur le mauvais jour.
  useTicMinute();
  const todayStr = zurichToday();
  // Maison fermée aujourd'hui (Réglages > Horaires et fermetures) : aucun
  // relevé n'est attendu, la carte « Maintenant » le dit ; relever reste possible.
  const maison = useReglagesMaison(etablissement?.id || null);
  const fermeAujourdhui = maisonFermee(maison.fermetures, todayStr) ? (periodeDe(maison.fermetures, todayStr)?.motif || 'Fermé aujourd\'hui') : null;
  const maintenant = zurichClock();

  // Jour regardé dans le registre et les contrôles (l'accueil est toujours
  // sur aujourd'hui).
  const [dateFilter, setDateFilter] = React.useState(todayStr);

  // Modals
  const [showReleve, setShowReleve]     = React.useState(false);
  const [showControl, setShowControl]   = React.useState(false);
  const [zoneModal, setZoneModal]       = React.useState(null);
  const [ctrlModal, setCtrlModal]       = React.useState(null);
  const [creneauModal, setCreneauModal] = React.useState(null);

  // Forms
  const [formRel, setFormRel]   = React.useState({ zoneId:'', date: todayStr, heure:'', valeur:'', commentaire:'' });
  const [formCtrl, setFormCtrl] = React.useState({ templateId:'', date: todayStr, heure:'', statut:'conforme', notes:'' });

  // Minuit passé sur une tablette restée ouverte : ce qui regardait la veille
  // (registre, contrôles, dates des formulaires) passe au nouveau jour, sinon
  // l'écran des contrôles resterait sur la veille, sans bouton « Fait ».
  // Un autre jour choisi exprès dans le registre reste choisi.
  const jourRef = React.useRef(todayStr);
  React.useEffect(() => {
    const veille = jourRef.current;
    if (veille === todayStr) return;
    jourRef.current = todayStr;
    setDateFilter(d => (d === veille ? todayStr : d));
    setFormRel(f => (f.date === veille ? { ...f, date: todayStr } : f));
    setFormCtrl(f => (f.date === veille ? { ...f, date: todayStr } : f));
  }, [todayStr]);

  // ─── Relever une seule zone, sur sa ligne de l'accueil ───
  const [inlineReleve, setInlineReleve] = React.useState(null);
  const [inlineTempInput, setInlineTempInput] = React.useState('');
  const [inlineChoix, setInlineChoix] = React.useState({ choisies: [], autre: '' });
  const [inlineEnCours, setInlineEnCours] = React.useState(false);

  // ─── Relevé guidé (écran « tournee ») ───
  // Le brouillon vit ici, pas dans l'écran : Retour, le geste retour ou Échap
  // ne perdent pas les chiffres tapés tant que le module reste ouvert. Vidé
  // après un enregistrement réussi.
  //   brouillon = { [zoneId]: { valeur, choisies, autre } }
  //   etatLignes = { [zoneId]: 'ok' | 'echec' } après un enregistrement partiel
  const [brouillon, setBrouillon] = React.useState({});
  const [etatLignes, setEtatLignes] = React.useState({});
  const [guideEnCours, setGuideEnCours] = React.useState(false);
  // Fenêtre « Nouveau relevé » : un second appui pendant l'écriture est ignoré.
  const [releveEnCours, setReleveEnCours] = React.useState(false);
  const releveEnCoursRef = React.useRef(false);
  // Jour et tournée du brouillon : il ne vaut que pour eux. Rouvert sur une
  // autre tournée ou un autre jour, le relevé repart vide (un chiffre du matin
  // ne repart jamais avec l'heure du soir).
  const brouillonCleRef = React.useRef(null);

  // Contrôles marqués « Fait » ici, qu'on peut encore annuler :
  // { [id]: fin en ms }. Un toucher sur le mauvais « Fait » ne laisse
  // pas un faux « Bon » au registre. Annuler supprime : réservé à qui gère le
  // HACCP (canManage), comme toute suppression d'un contrôle.
  const [annulables, setAnnulables] = React.useState({});
  // Le bouton disparaît à l'échéance, pas au tic suivant de la minute.
  React.useEffect(() => {
    const fins = Object.values(annulables);
    if (!fins.length) return undefined;
    const attente = Math.max(0, Math.min(...fins) - Date.now()) + 50;
    const id = setTimeout(() => {
      const t = Date.now();
      setAnnulables(prev => {
        const n = {};
        Object.keys(prev).forEach(k => { if (prev[k] > t) n[k] = prev[k]; });
        return n;
      });
    }, attente);
    return () => clearTimeout(id);
  }, [annulables]);

  // Contrôles marqués « Fait » dont l'écriture est en cours.
  const [controlesEnCours, setControlesEnCours] = React.useState(() => new Set());

  // ─── Export des relevés : choix de période (journalier / mensuel) ───
  // 'print' | 'pdf' = action demandée ; null = modale fermée.
  const [exportRelevesMode, setExportRelevesMode] = React.useState(null);
  const [exportRelevesBusy, setExportRelevesBusy] = React.useState(false);
  // Dossier du contrôle (accueil, qui gère le HACCP) : fenêtre de la période.
  const [dossierOuvert, setDossierOuvert] = React.useState(false);

  // ─── Traçabilité : trigger de capture enregistré par le sous-composant ───
  // (ref stable pour éviter une boucle de re-render : Tracabilite ré-enregistre
  // sa fonction à chaque changement de référence de registerCaptureTrigger)
  const [triggerCapture, setTriggerCapture] = React.useState(null);
  const registerCaptureTrigger = React.useCallback(fn => setTriggerCapture(() => fn), []);

  // Réglages ouverts à la direction de la maison (D1) ; supprimer un frigo
  // ou un contrôle retire de l'historique : consultant seul.
  const isConsultant = peutConfigurerHaccp(user.role);
  const peutSupprimerHistorique = peutSupprimerHistoriqueHaccp(user.role);
  const enReglage = ecranReglage === 'config';
  const canWrite = peutSaisirHaccp(user.role);
  const canManage = canManageModule(user.role, 'haccp');
  const sel = useSelection();
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const aide = useAideHaccp(user?.id);

  // Écritures finies après le départ du module : elles notifient leur issue
  // en toast mais ne pilotent plus l'écran.
  const monteRef = React.useRef(true);
  React.useEffect(() => { monteRef.current = true; return () => { monteRef.current = false; }; }, []);

  // ─── Un écran par tâche (useEcranModule) ───
  // L'accueil : la carte « Maintenant » (l'entrée du relevé des températures),
  // l'aide la première fois, les tuiles, la barre Exporter, puis le tableau du
  // jour (programme, zones avec « Relever », à surveiller). Puis un écran par
  // tâche : relevé guidé, étiquettes, photos, contrôles, registre, réglages.
  // Aucun écran n'est repris d'une ouverture à l'autre, le module s'ouvre
  // toujours sur l'accueil. Revenir à l'accueil referme les fenêtres de
  // l'écran quitté, sauf pendant un export ; le brouillon du relevé reste.
  // Les réglages (écran 'config') vivent dans la page des réglages, section
  // 'haccp' : le bouton de l'accueil y mène, et le module y est monté sur ce
  // seul écran (fixe).
  const { ecran, setEcran, retourAccueil } = useEcranModule('haccp', {
    fixe: enReglage ? 'config' : null,
    surRetour: () => {
      setShowReleve(false);
      setShowControl(false);
      setZoneModal(null);
      setCtrlModal(null);
      setCreneauModal(null);
      if (!exportRelevesBusy) setExportRelevesMode(null);
    },
  });
  const ecranRef = React.useRef(ecran);
  ecranRef.current = ecran;
  const activeTab = ecran === ECRAN_ACCUEIL ? 'tableau' : ecran;

  // ═══ Chargement depuis Supabase + Realtime ═══
  // Lectures strictes : une erreur remonte au lieu d'une liste vide. L'ordre
  // des réponses est tenu par useOrdreLectures (une réponse lente ne repeint
  // jamais un écran plus frais) ; relecture au réveil par useResumeRefresh.
  const recharger = async () => {
    if (!legacySB) {
      // Fallback : données initiales locales (au moins pour ne pas casser l'affichage)
      setZones(INITIAL_ZONES.filter(z => (z.etablissementId || 'etab-1') === etabId));
      setCtrlTpls(INITIAL_CTRL_TPL.filter(c => (c.etablissementId || 'etab-1') === etabId));
      setReleves(INITIAL_RELEVES);
      setControls(INITIAL_CONTROLS);
      setCreneaux([]);
      setLecture('pret');
      return;
    }
    const lect = lectures.lancer(etabId);
    try {
      const [zs, ts, rs, cs, crs] = await Promise.all([
        legacySB.db.listHaccpZones(etabId, { strict: true }),
        legacySB.db.listHaccpTpls(etabId, { strict: true }),
        legacySB.db.listHaccpReleves(etabId, { strict: true }),
        legacySB.db.listHaccpControls(etabId, { strict: true }),
        // Créneaux facultatifs : un bridge antérieur à cette version renvoie
        // une liste vide, une table pas encore créée aussi (relation absente).
        legacySB.db.listHaccpCreneaux ? legacySB.db.listHaccpCreneaux(etabId, { strict: true }) : [],
      ]);
      if (!lect.appliquer()) return;
      setZones(zs);
      setCtrlTpls(ts);
      setReleves(rs);
      setControls(cs);
      setCreneaux(crs || []);
      aDesDonneesRef.current = true;
      setLecture('pret');
      setEnEchecRelecture(false);
      setDerniereMaj(zurichClock());
    } catch (err) {
      console.error('[HACCP load]', err);
      if (!lect.signalerEchec()) return;
      if (aDesDonneesRef.current) setEnEchecRelecture(true);
      else setLecture('echec');
    }
  };
  const rechargerRef = React.useRef(recharger);
  rechargerRef.current = recharger;
  const relire = React.useCallback(() => rechargerRef.current(), []);

  React.useEffect(() => {
    relire();
    if (!legacySB) return undefined;
    const unsub = legacySB.realtime.subscribeReload(TABLES_HACCP, relire);
    return () => { if (unsub) unsub(); };
  }, [etabId]);
  // Réglé dans la page des réglages : le module gardé monté relit, même sans
  // temps réel.
  useReglageModifie('haccp', relire);

  useResumeRefresh(relire);

  // ─── File des relevés hors ligne (lot 08) ───
  // Relue à chaque variation du compteur ; quand il baisse, des relevés sont
  // partis : on relit le serveur. Les écrits de la session valent pour
  // l'établissement ouvert seulement.
  React.useEffect(() => {
    setEcritsSession([]);
    let actif = true;
    let compte = getPendingReleveCount();
    const lire = async (n) => {
      const items = await listPendingReleves(etabId);
      if (!actif) return;
      setEnAttenteFile(items);
      if (typeof n === 'number') {
        if (n < compte && legacySB) relire();
        compte = n;
      }
    };
    lire();
    const desabonner = subscribePendingReleves(lire);
    return () => { actif = false; desabonner(); };
  }, [etabId]);

  // Écrit un relevé par le chemin hors ligne (pont présent seulement).
  const ecrireReleve = async (releve, zoneNom, sansEssai = false) => {
    const res = await releverOnlineOrQueue({ releve, userId: user?.id || null, zoneNom: zoneNom || '', sansEssai });
    if (res.mode === 'online') setEcritsSession(prev => [res.releve, ...prev]);
    return res;
  };
  const idsEnAttente = React.useMemo(() => new Set(enAttenteFile.map(e => e.id)), [enAttenteFile]);

  // Échap sur un écran de tâche ramène à l'accueil (useEcranModule), sauf sous
  // une fenêtre du module (relevé, contrôle, export, zone, étiquette maison,
  // photo) : ce ne sont pas des Fenetre, on les reconnaît à leur voile fixe
  // posé dans <main>. Échap n'y fait alors rien, comme avant les écrans.
  // Phase de capture : passe avant useEcranModule, qui laisse la main à un
  // Échap déjà traité.
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive || ecran === ECRAN_ACCUEIL) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (fenetreOuverte('main [style*="position: fixed"]')) e.preventDefault();
    };
    document.addEventListener('keydown', echap, true);
    return () => document.removeEventListener('keydown', echap, true);
  }, [ecran, pageActive]);

  // ─── Tendance par zone : moyenne des 7 derniers jours vs les 7 jours précédents ───
  const trendByZone = React.useMemo(() => {
    const byZone = {};
    const today = new Date();
    const ms14 = 14 * 24 * 3600 * 1000;
    const ms7 = 7 * 24 * 3600 * 1000;
    const cutoff14 = new Date(today.getTime() - ms14);
    const cutoff7 = new Date(today.getTime() - ms7);

    (zones || []).forEach(z => {
      const zReleves = releves.filter(r => r.zoneId === z.id);
      const recent = zReleves.filter(r => new Date(r.date + 'T12:00:00') >= cutoff7);
      const previous = zReleves.filter(r => {
        const d = new Date(r.date + 'T12:00:00');
        return d >= cutoff14 && d < cutoff7;
      });
      // Besoin de min. 2 mesures dans chaque période
      if (recent.length < 2 || previous.length < 2) {
        byZone[z.id] = null;
        return;
      }
      const avgRecent = recent.reduce((s, r) => s + (Number(r.valeur) || 0), 0) / recent.length;
      const avgPrev = previous.reduce((s, r) => s + (Number(r.valeur) || 0), 0) / previous.length;
      const delta = avgRecent - avgPrev;
      const seuilStable = 0.5;
      let direction;
      if (Math.abs(delta) < seuilStable) direction = 'stable';
      else direction = delta > 0 ? 'up' : 'down';
      byZone[z.id] = { direction, delta, avgRecent, avgPrev };
    });
    return byZone;
  }, [releves, zones]);

  // Conformité centralisée dans HACCP.utils.js (gère virgules FR, minus Unicode, auto-swap min/max)
  const isConforme = isReleveConforme;

  const activeZones = zones.filter(z=>z.actif);
  const activeTpls  = ctrlTpls.filter(t=>t.actif);
  // Tournées attendues aujourd'hui : actives et réglées pour ce jour.
  const activeCreneaux = trierCreneaux(creneaux.filter(c => c.actif && creneauDuJour(c, todayStr)));
  const nbCreneauxActifs = creneaux.filter(c => c.actif).length;
  const aDesCreneaux   = activeCreneaux.length > 0;
  const pret = lecture === 'pret';

  // ─── La journée d'aujourd'hui (haccpJour.js) ───
  const etatJour = pret ? etatDuJour({ creneaux, zones, releves, today: todayStr, maintenant }) : null;
  const compte = pret ? compteControles(ctrlTpls, controls, todayStr) : null;
  const relevesDuJour = releves.filter(r => r.date === todayStr);
  // Tournée du relevé guidé : celle du créneau le plus proche de maintenant,
  // la même que celle à laquelle le relevé sera rattaché (règle commune avec
  // le tableau de bord, voir le test croisé de haccpJour.test.mjs).
  const tourneeGuide = etatJour?.courante || null;
  const cleBrouillon = `${todayStr}|${tourneeGuide?.id || 'jour'}`;

  // « À surveiller » sur l'accueil : hors plage et problèmes de contrôle
  // d'aujourd'hui et d'hier. La liste du mois vit dans le registre.
  const hier = zurichAjouterJours(todayStr, -1);
  const recent = (d) => d === todayStr || d === hier;
  const horsPlageRecents = releves.filter(r => !r.conforme && recent(r.date));
  const problemesCtrlRecents = controls.filter(c => c.statut !== 'conforme' && recent(c.date));
  const aSurveiller = horsPlageRecents.length + problemesCtrlRecents.length > 0;

  // ─── Périodes d'export des relevés : jour sélectionné / mois du jour sélectionné ───
  const todayReleves = releves.filter(r=>r.date===dateFilter);
  const monthKey = dateFilter.slice(0, 7); // 'YYYY-MM'
  const monthReleves = releves.filter(r => (r.date || '').startsWith(monthKey));
  const fmtJour = (d, withYear = true) => new Date(d + 'T12:00:00')
    .toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}) });
  const moisLabel = new Date(dateFilter + 'T12:00:00').toLocaleDateString('fr-CH', { month: 'long', year: 'numeric' });

  const latestByZone = {};
  (zones || []).forEach(z=>{
    const last = releves.filter(r=>r.zoneId===z.id).sort((a,b)=>b.date.localeCompare(a.date)||String(b.heure).localeCompare(String(a.heure)))[0];
    latestByZone[z.id] = last||null;
  });
  // Jour du relevé le plus récent, tous frigos actifs confondus : les repères
  // disent depuis combien de jours rien n'a été relevé, au lieu d'annoncer
  // « aucun relevé trop chaud » quand il n'y a aucun relevé du tout.
  const dernierReleveJour = activeZones
    .map(z => latestByZone[z.id]?.date)
    .filter(Boolean)
    .sort()
    .pop() || null;

  const submitReleve = async () => {
    if (releveEnCoursRef.current) return;
    if (!formRel.valeur || !formRel.heure) { alertLegacy('Remplissez tous les champs obligatoires.'); return; }
    if (!formRel.zoneId) { alertLegacy('Choisissez un frigo ou appareil.'); return; }
    const zone = zones.find(z=>z.id===formRel.zoneId);
    const conforme = isConforme(zone, formRel.valeur);
    const newReleve = {
      etablissementId: etabId,
      zoneId: formRel.zoneId,
      date: formRel.date,
      heure: formRel.heure,
      valeur: parseHaccpNumber(formRel.valeur),
      operateur: user.id,
      conforme,
      commentaire: formRel.commentaire || '',
    };
    if (legacySB) {
      releveEnCoursRef.current = true;
      setReleveEnCours(true);
      try {
        const res = await ecrireReleve(newReleve, zone?.nom);
        if (res.mode === 'online') setReleves(prev => [res.releve, ...prev]);
        else notifyLegacy(phraseGardes(1, newReleve.heure, conforme ? 0 : 1), conforme ? 'info' : 'warning');
      } catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
      finally { releveEnCoursRef.current = false; setReleveEnCours(false); }
    } else {
      setReleves([{ id: 'r' + Date.now(), ...newReleve }, ...releves]);
    }
    setShowReleve(false);
    setFormRel({ zoneId: activeZones[0]?.id || '', date: todayStr, heure:'', valeur:'', commentaire:'' });
  };

  const submitControl = async () => {
    if (!formCtrl.heure) { alertLegacy('Renseignez l’heure.'); return; }
    if (!formCtrl.templateId) { alertLegacy('Sélectionnez un contrôle.'); return; }
    const newCtrl = {
      etablissementId: etabId,
      templateId: formCtrl.templateId,
      date: formCtrl.date,
      heure: formCtrl.heure,
      statut: formCtrl.statut,
      operateur: user.id,
      notes: formCtrl.notes,
    };
    if (legacySB) {
      try {
        const saved = await legacySB.db.upsertHaccpControl(newCtrl);
        setControls(prev => [saved, ...prev]);
      } catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
    } else {
      setControls([{ id: 'ct' + Date.now(), ...newCtrl }, ...controls]);
    }
    setShowControl(false);
    setFormCtrl({ templateId: activeTpls[0]?.id || '', date: todayStr, heure:'', statut:'conforme', notes:'' });
  };

  // ─── Contrôle « Fait » : écrit tout de suite, aujourd'hui, heure
  // réelle, statut bon. « Un problème » ouvre le formulaire d'avant, statut
  // problème présélectionné et heure pré-remplie. ───
  const controleFait = async (tpl) => {
    if (controlesEnCours.has(tpl.id)) return;
    setControlesEnCours(prev => new Set(prev).add(tpl.id));
    const nouveau = {
      etablissementId: etabId, templateId: tpl.id, date: zurichToday(), heure: zurichClock(),
      statut: 'conforme', operateur: user.id, notes: '',
    };
    try {
      const saved = legacySB ? await legacySB.db.upsertHaccpControl(nouveau) : { id: 'ct' + Date.now(), ...nouveau };
      setControls(prev => [saved, ...prev]);
      if (canManage) setAnnulables(prev => ({ ...prev, [saved.id]: Date.now() + ANNULATION_CONTROLE_MS }));
      notifyLegacy('Le contrôle a été noté.', 'success');
    } catch (err) {
      notifyLegacy(messageErreur(err, 'haccp'), 'error');
    } finally {
      setControlesEnCours(prev => { const n = new Set(prev); n.delete(tpl.id); return n; });
    }
  };
  // « Annuler » d'un « Fait » touché par erreur, par qui gère le HACCP
  // (canManage, seul à pouvoir supprimer un contrôle), deux minutes
  // seulement ; ensuite, la suppression de l'historique. La suppression est
  // vérifiée par une relecture : une suppression refusée par la base ne rend
  // pas d'erreur, et l'écran ne doit pas faire croire qu'elle a eu lieu.
  const [annulationEnCours, setAnnulationEnCours] = React.useState(null);
  const oublierAnnulable = (id) => setAnnulables(prev => { const n = { ...prev }; delete n[id]; return n; });
  const annulerControle = async (id) => {
    if (annulationEnCours || !canManage) return;
    if (!(annulables[id] > Date.now())) {
      oublierAnnulable(id);
      notifyLegacy("Le délai d’annulation est passé. Vous pouvez encore supprimer cet élément dans l’historique.", 'warning');
      return;
    }
    setAnnulationEnCours(id);
    try {
      if (legacySB) {
        await legacySB.db.deleteHaccpControl(id);
        const restants = await legacySB.db.listHaccpControls(etabId, { strict: true });
        if (restants.some(c => c.id === id)) {
          oublierAnnulable(id);
          notifyLegacy('La suppression a été refusée. Votre action n’a pas été annulée.', 'error');
          return;
        }
      }
      setControls(prev => prev.filter(c => c.id !== id));
      oublierAnnulable(id);
      notifyLegacy('Le contrôle a été annulé.', 'success');
    } catch (err) {
      notifyLegacy(messageErreur(err, 'haccp'), 'error');
    } finally {
      setAnnulationEnCours(null);
    }
  };
  const idsAnnulables = new Set(Object.keys(annulables).filter(id => annulables[id] > Date.now()));
  const controleProbleme = (tpl) => {
    setFormCtrl({ templateId: tpl.id, date: todayStr, heure: zurichClock(), statut: 'non-conforme', notes: '' });
    setShowControl(true);
  };

  const saveZone = async (z) => {
    const payload = { ...z, etablissementId: etabId };
    if (legacySB) {
      try {
        const saved = await legacySB.db.upsertHaccpZone(payload);
        setZones(prev => prev.find(x => x.id === saved.id) ? prev.map(x => x.id === saved.id ? saved : x) : [...prev, saved]);
      } catch (err) { notifyLegacy(`Nous n’avons pas pu enregistrer ce frigo ou cet appareil. ${messageErreur(err, 'haccp')}`, 'error'); return; }
    } else {
      setZones(prev => prev.find(x=>x.id===z.id) ? prev.map(x=>x.id===z.id?z:x) : [...prev,z]);
    }
    setZoneModal(null);
  };
  const deleteZone = async (id) => {
    if (!peutSupprimerHistorique) return;
    if (!confirmLegacy('Voulez-vous supprimer ce frigo ou appareil ? Ses relevés seront aussi supprimés.')) return;
    if (legacySB) {
      try { await legacySB.db.deleteHaccpZone(id); }
      catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
    }
    setZones(prev=>prev.filter(z=>z.id!==id));
    setZoneModal(null);
  };
  // Bascule actif/inactif persistée immédiatement : la configuration est lue
  // par toute la brigade, un toggle qui ne vivrait qu'en mémoire mentirait au
  // consultant qui quitte l'onglet - et le realtime le rembobinerait sous ses yeux.
  const toggleZone = async (z) => {
    await saveZone({ ...z, actif: !z.actif });
  };
  const saveCtrl = async (c) => {
    const payload = { ...c, etablissementId: etabId };
    if (legacySB) {
      try {
        const saved = await legacySB.db.upsertHaccpTpl(payload);
        setCtrlTpls(prev => prev.find(x => x.id === saved.id) ? prev.map(x => x.id === saved.id ? saved : x) : [...prev, saved]);
      } catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
    } else {
      setCtrlTpls(prev=>prev.find(x=>x.id===c.id)?prev.map(x=>x.id===c.id?c:x):[...prev,c]);
    }
    setCtrlModal(null);
  };
  const deleteCtrl = async (id) => {
    if (!peutSupprimerHistorique) return;
    if (!confirmLegacy('Voulez-vous supprimer ce contrôle ?')) return;
    if (legacySB) {
      try { await legacySB.db.deleteHaccpTpl(id); }
      catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
    }
    setCtrlTpls(prev=>prev.filter(c=>c.id!==id));
    setCtrlModal(null);
  };
  const toggleCtrl = async (c) => {
    await saveCtrl({ ...c, actif: !c.actif });
  };

  // ─── Créneaux de relevé ───
  const saveCreneau = async (c) => {
    const payload = { ...c, etablissementId: etabId };
    if (legacySB) {
      try {
        const saved = await legacySB.db.upsertHaccpCreneau(payload);
        setCreneaux(prev => prev.find(x => x.id === saved.id) ? prev.map(x => x.id === saved.id ? saved : x) : [...prev, saved]);
      } catch (err) { notifyLegacy(`Nous n’avons pas pu enregistrer le créneau. ${messageErreur(err, 'haccp')}`, 'error'); return; }
    } else {
      setCreneaux(prev => prev.find(x => x.id === c.id) ? prev.map(x => x.id === c.id ? c : x) : [...prev, c]);
    }
    setCreneauModal(null);
  };

  const deleteCreneau = async (id) => {
    if (!confirmLegacy('Voulez-vous supprimer ce créneau ? Les relevés déjà enregistrés sont conservés.')) return;
    if (legacySB) {
      try { await legacySB.db.deleteHaccpCreneau(id); }
      catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
    }
    setCreneaux(prev => prev.filter(c => c.id !== id));
    setCreneauModal(null);
  };

  // Bascule actif/inactif persistée immédiatement : la grille horaire est lue
  // par toute la brigade, un toggle qui ne vivrait qu'en mémoire mentirait au
  // consultant qui quitte l'onglet.
  const toggleCreneau = async (c) => {
    await saveCreneau({ ...c, actif: !c.actif });
  };

  // Application d'un modèle (service unique / double service) quand aucun
  // créneau n'existe encore. Chaque créneau reste modifiable ensuite.
  const appliquerPresetCreneaux = async (preset) => {
    const nouveaux = preset.creneaux.map((c, i) => ({
      id: 'hcr-' + Date.now() + '-' + i,
      etablissementId: etabId,
      label: c.label,
      heure: c.heure,
      actif: true,
    }));
    if (!legacySB) { setCreneaux(prev => [...prev, ...nouveaux]); return; }
    const created = [];
    for (const c of nouveaux) {
      try { created.push(await legacySB.db.upsertHaccpCreneau(c)); }
      catch (err) { console.error('[appliquerPresetCreneaux]', c.label, err); }
    }
    if (created.length === 0) { notifyLegacy('Aucun créneau n’a été créé.', 'error'); return; }
    setCreneaux(prev => [...prev, ...created]);
    notifyLegacy(`${created.length} créneaux créés (${preset.label}).`, 'success');
  };

  const deleteReleve = async (id) => {
    if (!canManage || idsEnAttente.has(id)) return;
    if (!confirmLegacy('Voulez-vous supprimer ce relevé ?')) return;
    if (legacySB) {
      try { await legacySB.db.deleteHaccpReleve(id); }
      catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
    }
    setReleves(prev => prev.filter(r => r.id !== id));
    setEcritsSession(prev => prev.filter(r => r.id !== id));
  };

  // ─── Mode sélection : suppression et export Excel des relevés en lot ───
  const supprimerRelevesSelection = async () => {
    if (!canManage || sel.count === 0) return;
    if (!confirmLegacy(sel.count > 1 ? `Voulez-vous supprimer ${sel.count} relevés ?` : 'Voulez-vous supprimer ce relevé ?')) return;
    setBulkBusy(true);
    const faits = new Set();
    for (const id of Array.from(sel.ids)) {
      if (idsEnAttente.has(id)) continue;
      if (legacySB) {
        try { await legacySB.db.deleteHaccpReleve(id); faits.add(id); }
        catch (err) { console.error('[deleteHaccpReleve]', err); }
      } else { faits.add(id); }
    }
    const echecs = sel.count - faits.size;
    setReleves(prev => prev.filter(r => !faits.has(r.id)));
    setEcritsSession(prev => prev.filter(r => !faits.has(r.id)));
    setBulkBusy(false);
    sel.exit();
    notifyLegacy(echecs ? `Relevés supprimés : ${faits.size}. Échecs : ${echecs}.` : `Relevés supprimés : ${faits.size}.`, echecs ? 'warning' : 'success');
  };

  const exporterRelevesSelection = async () => {
    const rows = (releves || []).filter(r => sel.ids.has(r.id));
    if (!rows.length) return;
    setBulkBusy(true);
    const headers = ['Zone', 'Date', 'Heure', 'Valeur', 'Opérateur', 'Statut', 'Commentaire'];
    const data = rows.map(r => {
      const zone = zones.find(z => z.id === r.zoneId);
      return [
        zone ? zone.nom : r.zoneId, r.date, r.heure,
        `${r.valeur}${zone ? (zone.unite || '') : ''}`,
        userDisplay(r.operateur).name,
        r.conforme ? 'Conforme' : 'Anomalie', r.commentaire || '',
      ];
    });
    try {
      await exportRowsToXlsx(`haccp-releves-${todayStr}.xlsx`, 'Relevés HACCP', headers, data, [22, 12, 8, 12, 22, 12, 32]);
      notifyLegacy(`Relevés exportés en Excel : ${rows.length}.`, 'success');
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu exporter vos données. ${messageErreur(err, 'haccp')}`, 'error');
    }
    setBulkBusy(false);
  };

  // ─── Export/impression des relevés en registre PDF natif (journalier ou mensuel) ───
  // Le document est généré en vectoriel par pdfUtils.exportHaccpRelevesPdf :
  // relevés groupés par jour, anomalies en rouge, stats de conformité en tête.
  const runRelevesExport = async (period) => {
    const source = period === 'jour' ? todayReleves : monthReleves;
    if (!source.length) { notifyLegacy('Vous n’avez aucun relevé pour cette période.', 'warning'); return; }
    const rows = source.slice().sort((a, b) =>
      (a.date || '').localeCompare(b.date || '') || (a.heure || '').localeCompare(b.heure || ''));
    const byDate = new Map();
    rows.forEach(r => { if (!byDate.has(r.date)) byDate.set(r.date, []); byDate.get(r.date).push(r); });
    const days = [...byDate.entries()].map(([date, list]) => ({
      dateLabel: capitalize(fmtJour(date, period === 'jour')),
      rows: list.map(r => {
        const zone = zones.find(z => z.id === r.zoneId);
        return {
          zone: zone ? zone.nom : (r.zoneId || ''),
          heure: r.heure || '',
          valeur: `${r.valeur}${zone?.unite || ''}`,
          operateur: userDisplay(r.operateur).name,
          conforme: !!r.conforme,
          commentaire: r.commentaire || '',
        };
      }),
    }));
    // Chiffres du registre : calcul partagé avec les Statistiques (D3).
    const chiffres = chiffresReleves(rows);
    const payload = {
      periodeLabel: period === 'jour' ? capitalize(fmtJour(dateFilter)) : capitalize(moisLabel),
      stats: {
        total: chiffres.releves,
        conformes: chiffres.conformes,
        anomalies: chiffres.anomalies,
        taux: Math.round(chiffres.taux * 100),
      },
      days,
    };
    setExportRelevesBusy(true);
    try {
      await pdfUtils.exportHaccpRelevesPdf(payload, {
        etablissement,
        autoPrint: exportRelevesMode === 'print',
        filename: `releves-haccp-${period === 'jour' ? dateFilter : monthKey}.pdf`,
      });
      setExportRelevesMode(null);
    } catch (e) { /* notify déjà géré dans le service */ }
    finally { setExportRelevesBusy(false); }
  };
  const deleteControlRecord = async (id) => {
    if (!canManage) return;
    if (!confirmLegacy('Voulez-vous supprimer ce contrôle enregistré ?')) return;
    if (legacySB) {
      try { await legacySB.db.deleteHaccpControl(id); }
      catch (err) { notifyLegacy(messageErreur(err, 'haccp'), 'error'); return; }
    }
    setControls(prev => prev.filter(c => c.id !== id));
  };

  // ─── Relever une zone sur sa ligne : heure réelle, actions choisies dans
  // le commentaire du même INSERT, toast avec l'issue ───
  const ouvrirInline = (zoneId) => {
    setInlineReleve(zoneId);
    setInlineTempInput('');
    setInlineChoix({ choisies: [], autre: '' });
  };
  const submitInlineReleve = async (zone) => {
    const valeur = inlineTempInput;
    const parsed = parseHaccpNumber(valeur);
    if (Number.isNaN(parsed) || inlineEnCours) return;
    // Relevé ponctuel : on enregistre l'heure réelle, pas celle du créneau.
    // Le rattachement à la tournée la plus proche se fait à l'affichage.
    const today = zurichToday();
    const heure = zurichClock();
    const conforme = isConforme(zone, valeur);
    const newReleve = {
      etablissementId: etabId, zoneId: zone.id,
      date: today, heure, valeur: parsed,
      operateur: user.id, conforme,
      commentaire: conforme ? '' : commentaireActions(inlineChoix.choisies, inlineChoix.autre),
    };
    setInlineEnCours(true);
    let gardeEnFile = false;
    try {
      if (legacySB) {
        const res = await ecrireReleve(newReleve, zone.nom);
        if (res.mode === 'online') setReleves(prev => [res.releve, ...prev]);
        else gardeEnFile = true;
      } else {
        setReleves(prev => [{ id: 'r' + Date.now(), ...newReleve }, ...prev]);
      }
    } catch (err) {
      notifyLegacy(messageErreur(err, 'haccp'), 'error');
      setInlineEnCours(false);
      return;
    }
    setInlineEnCours(false);
    setInlineReleve(cur => (cur === zone.id ? null : cur));
    setInlineTempInput('');
    if (gardeEnFile) notifyLegacy(phraseGardes(1, heure, conforme ? 0 : 1), conforme ? 'info' : 'warning');
    else notifyLegacy(messageReleves(1, heure, conforme ? 0 : 1), conforme ? 'success' : 'warning');
  };

  // ─── Relevé guidé ───
  // Rendu synchrone dans le toucher : l'autoFocus du premier champ vide
  // s'applique dans le geste de l'utilisateur, le clavier s'ouvre sur iOS.
  // Le brouillon ne vaut que pour son jour et sa tournée : rouvert ailleurs,
  // le relevé repart vide. Rouvert sur la même tournée après un
  // enregistrement partiel, les lignes enregistrées (en base, « Déjà relevé
  // à ») se libèrent ; celles en échec gardent leur chiffre pour Réessayer.
  const ouvrirReleveGuide = () => {
    flushSync(() => {
      if (brouillonCleRef.current !== cleBrouillon) {
        setBrouillon({});
        setEtatLignes({});
      } else {
        const enregistrees = Object.keys(etatLignes).filter(id => etatLignes[id] === 'ok' || etatLignes[id] === 'attente');
        if (enregistrees.length) {
          const sans = (prev) => { const n = { ...prev }; enregistrees.forEach(id => { delete n[id]; }); return n; };
          setBrouillon(sans);
          setEtatLignes(sans);
        }
      }
      brouillonCleRef.current = cleBrouillon;
      setEcran('tournee');
    });
  };
  const majLigne = (zoneId, patch) => setBrouillon(prev => ({ ...prev, [zoneId]: { ...prev[zoneId], ...patch } }));

  // Une écriture par ligne remplie, même date (aujourd'hui) et même heure
  // (réelle, au moment d'« Enregistrer ») pour tout le lot : il se lit comme
  // un bloc dans le registre. Succès complet : retour à l'accueil et toast.
  // Échec partiel : on reste sur l'écran, lignes enregistrées marquées, les
  // autres gardent leur chiffre ; « Réessayer » ne renvoie que celles-là.
  const enregistrerReleveGuide = async () => {
    if (guideEnCours) return;
    const lignes = activeZones.filter(z => etatLignes[z.id] !== 'ok' && etatLignes[z.id] !== 'attente' && valeurLisible(brouillon[z.id]?.valeur));
    if (!lignes.length) return;
    setGuideEnCours(true);
    // Les marques « Enregistré » / « Pas enregistré » qui suivent valent pour
    // la tournée affichée au moment d'enregistrer.
    brouillonCleRef.current = cleBrouillon;
    const date = zurichToday();
    const heure = zurichClock();
    const crees = [];
    const ok = [];
    const echecs = [];
    // Dès qu'une ligne part en file, les suivantes du lot y vont sans essai.
    const attente = [];
    let horsPlage = 0;
    let horsPlageAttente = 0;
    for (const z of lignes) {
      const l = brouillon[z.id];
      const conforme = isConforme(z, l.valeur);
      const nouveau = {
        etablissementId: etabId, zoneId: z.id, date, heure,
        valeur: parseHaccpNumber(l.valeur), operateur: user.id, conforme,
        commentaire: conforme ? '' : commentaireActions(l.choisies, l.autre),
      };
      try {
        if (legacySB) {
          const res = await ecrireReleve(nouveau, z.nom, attente.length > 0);
          if (res.mode === 'queued') {
            attente.push(z.id);
            if (!conforme) horsPlageAttente += 1;
            continue;
          }
          crees.push(res.releve);
        } else {
          crees.push({ id: 'r' + Date.now() + Math.random(), ...nouveau });
        }
        ok.push(z.id);
        if (!conforme) horsPlage += 1;
      } catch (err) {
        console.error('[releveGuide]', z.nom, err);
        echecs.push(z.id);
      }
    }
    if (crees.length) setReleves(prev => [...crees, ...prev]);
    setGuideEnCours(false);
    if (!echecs.length) {
      setBrouillon({});
      setEtatLignes({});
      const alerte = horsPlage + horsPlageAttente > 0;
      if (!attente.length) notifyLegacy(messageReleves(crees.length, heure, horsPlage), alerte ? 'warning' : 'success');
      else if (!crees.length) notifyLegacy(phraseGardes(attente.length, heure, horsPlageAttente), alerte ? 'warning' : 'info');
      else notifyLegacy(`${messageReleves(crees.length, heure, horsPlage)}. ${phraseGardes(attente.length, heure, horsPlageAttente)}`, alerte ? 'warning' : 'info');
      if (monteRef.current && ecranRef.current === 'tournee') retourAccueil();
      return;
    }
    setEtatLignes(prev => {
      const n = { ...prev };
      ok.forEach(id => { n[id] = 'ok'; });
      attente.forEach(id => { n[id] = 'attente'; });
      echecs.forEach(id => { n[id] = 'echec'; });
      return n;
    });
    const s = (n) => (n > 1 ? 's' : '');
    const faits = crees.length + attente.length;
    notifyLegacy(`${faits} relevé${s(faits)} enregistré${s(faits)}, ${echecs.length} pas enregistré${s(echecs.length)}`, 'warning');
  };

  // Le registre et les contrôles s'ouvrent depuis l'accueil sur aujourd'hui :
  // un autre jour choisi lors d'une visite précédente ne se garde pas.
  const ouvrirEcran = (id) => {
    if (id === 'controles' || id === 'releves') setDateFilter(zurichToday());
    setEcran(id);
  };

  // ─── Barres d'actions ───
  const voitDocuments = peutOuvrirDocuments(user, etablissement, getPermissionsForRole(user?.role));
  const exportsRegistre = (cible) => [
    { titre: 'Télécharger le PDF', detail: cible === 'releves' ? 'Journalier ou mensuel, au choix ensuite.' : 'La vue affichée.', onClick: () => cible === 'releves' ? setExportRelevesMode('pdf') : pdfUtils?.exportElementToPdf(cible, 'registre-haccp.pdf') },
    { titre: 'Imprimer', detail: 'Le même registre, envoyé à l’imprimante.', onClick: () => cible === 'releves' ? setExportRelevesMode('print') : pdfUtils?.printElement(cible, 'Registre HACCP') },
  ];
  // Plan 15, lot 5 : le dossier HACCP de Documents (certificats, analyses,
  // attestations), pour qui ouvre Documents.
  const dossierDocuments = voitDocuments
    && { titre: 'Dossier HACCP dans Documents', detail: 'Retrouvez les certificats, les analyses et les attestations de votre établissement.', Icone: Folder, onClick: () => ouvrirDossier(DOSSIERS_MODULES.haccp) };
  const boutonExporter = (cible) => (
    <GestesTete
      id="haccp-gestes" titre="Exporter le registre"
      gestes={[{ titre: 'Exporter le registre', Icone: Download, picto: true, choix: [...exportsRegistre(cible), dossierDocuments] }]}
    >
      <BoutonActions
        id="haccp-exporter"
        label="Exporter"
        style={stFenetre.secondaire}
        titre="Exporter le registre"
        sections={[{ items: exportsRegistre(cible) }, { titre: 'Classer', items: [dossierDocuments] }]}
      />
    </GestesTete>
  );
  const plein = (Icone, mot) => <><Icone size={18} strokeWidth={1.75} aria-hidden="true" /><span>{mot}</span></>;

  let actions = null;
  if (activeTab === 'releves') {
    // zoneId par défaut à l'ouverture : sans ça le select AFFICHE la première
    // option mais le state reste vide. Heure pré-remplie à maintenant ; date
    // et heure restent libres (rattrapage par un responsable).
    actions = (
      <>
        {boutonExporter('releves')}
        <Btn variant="primary" onClick={()=>{setFormRel(f=>({...f, zoneId: f.zoneId || activeZones[0]?.id || '', heure: f.heure || zurichClock()}));setShowReleve(true);}}>{plein(Plus, 'Ajouter un relevé à la main')}</Btn>
      </>
    );
  } else if (activeTab === 'controles') {
    actions = (
      <>
        {boutonExporter('haccp-controls-print')}
        <Btn variant="primary" onClick={()=>{setFormCtrl(f=>({...f, templateId: f.templateId || activeTpls[0]?.id || '', heure: f.heure || zurichClock()}));setShowControl(true);}}>{plein(Plus, 'Enregistrer un contrôle')}</Btn>
      </>
    );
  } else if (activeTab === 'tracabilite' && canWrite) {
    actions = <Btn variant="primary" onClick={()=>triggerCapture && triggerCapture()}>{plein(Camera, 'Prendre une photo')}</Btn>;
  }

  // ─── Titre et ligne d'état de chaque écran ───
  const titresEcran = {
    tournee: tourneeGuide
      ? <>Relevé de <N>{tourneeGuide.heure}</N>{tourneeGuide.etat === 'en_retard' && <>, en retard</>}</>
      : ECRANS_HACCP.tournee,
  };
  const etatsEcran = {
    tournee: tourneeGuide
      ? <><N>{tourneeGuide.label}</N>, <N>{activeZones.length}</N> frigos et appareils</>
      : <><N>{activeZones.length}</N> frigos et appareils</>,
    etiquettes: <>Choisissez la préparation. Jouanet calcule automatiquement la date limite.</>,
    tracabilite: canWrite
      ? <>Photographiez l’étiquette des produits reçus ou ouverts.</>
      : <>Étiquettes des produits reçus ou ouverts.</>,
    controles: <>Cochez chaque contrôle quand il est fait.</>,
    releves: <>Relevés jour par jour.</>,
    config: <>Frigos, heures de relevé et contrôles.</>,
  };

  // Écrans qui lisent les données du module : rien n'y est affiché tant que
  // la lecture n'a pas abouti (jamais une liste vide à la place d'un échec).
  const blocLecture = (
    <MaintenantHaccp lecture={lecture === 'echec' ? 'echec' : 'chargement'} onReessayer={relire} />
  );

  const jourAffiche = (
    <NavPeriode
      titre={<N>{capitalize(fmtJour(dateFilter, dateFilter.slice(0, 4) !== todayStr.slice(0, 4)))}</N>}
      precedent="Jour précédent" suivant="Jour suivant"
      onPrecedent={() => setDateFilter(zurichAjouterJours(dateFilter, -1))}
      onSuivant={() => setDateFilter(zurichAjouterJours(dateFilter, 1))}
      date={dateFilter} onDate={setDateFilter} libelleDate="Jour affiché"
      onAujourdhui={dateFilter === todayStr ? null : () => setDateFilter(todayStr)}
    />
  );

  // Un relevé commencé puis quitté retient la mise à jour de l'app, tant qu'il
  // vaut encore (src/pwa/saisieEnCours.js).
  const releveCommence = brouillonCleRef.current === cleBrouillon
    && Object.values(brouillon).some((l) => l?.valeur || l?.choisies?.length || l?.autre);

  return (
    <div style={hs.root} data-brouillon={releveCommence ? '' : undefined}>
      {enEchecRelecture && <BandeauNonActualise onRetry={relire} />}

      {ecran === ECRAN_ACCUEIL ? (
        // Accueil : la tête posée sur la page (le jour, puis les gestes), les
        // repères du jour, ce qu'il faut relever maintenant, les tuiles, puis les
        // frigos et « À surveiller », un bandeau chacun. L'ordre par largeur est
        // dans haccp.css.
        <div className="haccp-page">
        <div className="pile">
          <div className="pile-tete">
            <div style={hs.contexte} data-no-translate="">{capitalize(fmtJour(todayStr, false))}</div>
            {(pret || isConsultant) && (
              <div className="module-actions">
                {pret && (
                  <GestesTete id="haccp-gestes" titre="HACCP" gestes={[
                    canManage && { titre: 'Dossier du contrôle', Icone: ClipboardCheck, onClick: () => setDossierOuvert(true) },
                    { titre: 'Exporter le registre', Icone: Download, choix: exportsRegistre('haccp-dashboard-print') },
                    dossierDocuments,
                  ]}>
                    {canManage && <Btn onClick={() => setDossierOuvert(true)}>Dossier du contrôle</Btn>}
                    {boutonExporter('haccp-dashboard-print')}
                  </GestesTete>
                )}
                {/* Les réglages du HACCP vivent dans la page des réglages
                    (section 'haccp') : « Régler » y mène en une touche. */}
                <BoutonRegler section="haccp" user={user} etablissement={etablissement} />
              </div>
            )}
          </div>
          <ReperesHaccp etat={etatJour} relevesDuJour={relevesDuJour} controles={compte} dernierReleveJour={dernierReleveJour} today={todayStr} />
          {enAttenteFile.length > 0 && <LigneAttente n={enAttenteFile.length} />}
          <MaintenantHaccp
              lecture={lecture}
              enEchecRelecture={enEchecRelecture}
              horsLigne={!enLigne}
              derniereMaj={derniereMaj}
              etat={etatJour}
              ferme={fermeAujourdhui}
              maintenant={maintenant}
              canWrite={canWrite}
              isConsultant={isConsultant}
              onReleve={ouvrirReleveGuide}
              onReessayer={relire}
          />
          <AccueilHaccp controles={compte} canWrite={canWrite} onOuvrir={ouvrirEcran} />
          {aide.visible && <AideHaccp onFermer={aide.fermer} />}

          {/* Le jour : frigos (avec « Relever ») et à surveiller. La zone est
              celle de l'export : ses styles en ligne ne changent pas, les
              cartes viennent de classes que la capture ne lit pas (haccp.css),
              et le programme du jour, masqué à l'écran, y reste pour l'export. */}
          {pret && (
            <div
              id="haccp-dashboard-print"
              className="haccp-jour"
              style={{display:'flex',flexDirection:'column',gap:18}}
            >
              <ProgrammeDuJour tournees={etatJour.tournees} titre="Programme du jour" className="haccp-impression" />
              {activeZones.length > 0 && (
                <section className="bandeau haccp-carte" style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' }}>Frigos et appareils</div>
                  <div className="haccp-zones" style={hs.zoneGrid}>
                    {activeZones.map(z => (
                      <ZoneTile
                        key={z.id} zone={z} last={latestByZone[z.id]} today={todayStr} trend={trendByZone[z.id]}
                        canWrite={canWrite} actif={inlineReleve === z.id} valeur={inlineTempInput} choix={inlineChoix}
                        enCours={inlineEnCours && inlineReleve === z.id}
                        onOuvrir={() => ouvrirInline(z.id)}
                        onFermer={() => setInlineReleve(null)}
                        onValeur={setInlineTempInput}
                        onChoix={setInlineChoix}
                        onEnregistrer={() => submitInlineReleve(z)}
                      />
                    ))}
                  </div>
                </section>
              )}
              {/* Une section, pas un div : la feuille d'export donne une marge
                  basse à tout div enfant direct de la zone capturée. */}
              {aSurveiller && (
                <section className="bandeau doux haccp-carte">
                  <ProblemesHaccp
                    titre="À surveiller"
                    releves={horsPlageRecents}
                    controles={problemesCtrlRecents}
                    zones={zones}
                    tpls={ctrlTpls}
                    today={todayStr}
                  />
                </section>
              )}
            </div>
          )}
          {!aide.visible && (
            <div className="haccp-pied">
              <button type="button" style={hs.lienAide} onClick={aide.revoir}>Revoir l'aide</button>
            </div>
          )}
        </div>
        </div>
      ) : enReglage ? (
        // Dans la page des réglages : la ligne d'état et les actions de
        // l'écran, sans « Retour » ni titre (la page les porte).
        <EnTeteSection etat={etatsEcran.config} actions={actions} />
      ) : (
        <EcranTache titre={titresEcran[ecran] || ECRANS_HACCP[ecran]} etat={etatsEcran[ecran]} onRetour={retourAccueil} actions={actions} />
      )}

      {/* ── RELEVÉ GUIDÉ ── */}
      {activeTab==='tournee' && canWrite && (pret ? (
        <ReleveGuide
          zones={activeZones}
          creneaux={activeCreneaux}
          tournee={tourneeGuide}
          relevesDuJour={relevesDuJour}
          brouillon={brouillon}
          etatLignes={etatLignes}
          enregistrement={guideEnCours}
          onLigne={majLigne}
          onEnregistrer={enregistrerReleveGuide}
          etabId={etabId}
        />
      ) : blocLecture)}

      {/* ── LE REGISTRE ── */}
      {activeTab==='releves' && (pret ? (
        <RegistreHaccp
          date={dateFilter}
          jour={jourAffiche}
          today={todayStr}
          maintenant={maintenant}
          zones={zones}
          releves={releves}
          creneaux={creneaux}
          tpls={ctrlTpls}
          controls={controls}
          canManage={canManage}
          sel={sel}
          bulkBusy={bulkBusy}
          onSupprimer={deleteReleve}
          onSupprimerSelection={supprimerRelevesSelection}
          onExporterSelection={exporterRelevesSelection}
        />
      ) : blocLecture)}

      {/* ── CONTRÔLES ── */}
      {activeTab==='controles' && (pret ? (
        <div style={{display:'flex',flexDirection:'column',gap:16,minWidth:0}}>
          {jourAffiche}
          <div style={{display:'flex',flexDirection:'column',gap:18,minWidth:0}} id="haccp-controls-print">
            <ControlesDuJour
              tpls={activeTpls}
              controls={controls}
              date={dateFilter}
              today={todayStr}
              enCours={controlesEnCours}
              onFait={controleFait}
              onProbleme={controleProbleme}
              annulables={idsAnnulables}
              annulationEnCours={annulationEnCours}
              onAnnuler={annulerControle}
            />
            <HistoriqueControles
              tpls={ctrlTpls}
              controls={controls}
              today={todayStr}
              canManage={canManage}
              onSupprimer={deleteControlRecord}
            />
          </div>
        </div>
      ) : blocLecture)}

      {/* ── TRAÇABILITÉ ── */}
      {activeTab==='tracabilite' && (
        <Tracabilite
          etabId={etabId}
          legacySB={legacySB}
          user={user}
          demoData={demoData}
          canWrite={canWrite}
          canManage={canManage}
          registerCaptureTrigger={registerCaptureTrigger}
        />
      )}

      {/* ── ÉTIQUETTES DLC ── */}
      {activeTab==='etiquettes' && canWrite && (
        <EtiquettesDlc etabId={etabId} legacySB={legacySB} user={user} />
      )}

      {/* ── CONFIG CONSULTANT ── */}
      {activeTab==='config' && isConsultant && !pret && blocLecture}
      {activeTab==='config' && isConsultant && pret && (
        <div className="pile haccp-config">
          {/* Heures de relevé : la grille propre à l'établissement. Une ligne
              s'ouvre au toucher (modifier, supprimer), l'interrupteur la met
              en service ou hors service. */}
          <GroupeListe
            titre={<Compte titre="Heures de relevé" n={creneaux.length} />}
            outils={<Btn ariaLabel="Ajouter une heure de relevé" onClick={()=>setCreneauModal('new')}>Ajouter</Btn>}
          >
            {creneaux.length === 0 ? (
              <div>
                <p style={{margin:0,fontSize: 'var(--t2)',color:'var(--text2)',lineHeight:1.5}}>
                  Choisissez les heures de relevé. L’équipe est prévenue quand un relevé est à faire ou en retard.
                </p>
                {CRENEAUX_PRESETS.map(p=>(
                  <Choix
                    key={p.id} titre={p.label} onClick={()=>appliquerPresetCreneaux(p)}
                    detail={<><span>{p.sub}</span>, <span data-no-translate="">{p.creneaux.map(c=>c.heure).join(', ')}</span></>}
                  />
                ))}
              </div>
            ) : trierCreneaux(creneaux).map(c=>(
              <Rangee
                key={c.id} style={c.actif ? undefined : { opacity: 0.65 }} onClick={()=>setCreneauModal(c)}
                titre={<><span data-no-translate="" style={{fontFamily:'var(--font-num)'}}>{c.heure}</span>, <span>{c.label}</span></>}
                detail={(
                  <>
                    {c.actif ? null : <><span>Hors service</span>, </>}
                    <N>{activeZones.length}</N> <span>{activeZones.length>1?'frigos et appareils':'frigo ou appareil'}</span>
                    <JoursCreneau jours={c.jours} />
                  </>
                )}
                droite={<span className="regl-action">Modifier</span>}
                geste={<Interrupteur checked={Boolean(c.actif)} onChange={()=>toggleCreneau(c)} label={`${c.heure}, ${c.label}`} />}
              />
            ))}
          </GroupeListe>

          <GroupeListe titre={<Compte titre="Frigos et appareils à relever" n={zones.length} />} outils={<Btn ariaLabel="Ajouter un frigo ou un appareil" onClick={()=>setZoneModal('new')}>Ajouter</Btn>}>
            {zones.map(z=>(
              <Rangee
                key={z.id} style={z.actif ? undefined : { opacity: 0.65 }} onClick={()=>setZoneModal(z)}
                brut titre={z.nom}
                detail={(
                  <>
                    {z.actif ? null : <><span>Hors service</span>, </>}
                    {ZONE_TYPES.some(t=>t.id===z.type) && <><span>{ZONE_TYPES.find(t=>t.id===z.type).label}</span>. </>}<PlageTexte zone={z} />.
                    {z.cible != null && z.cible !== '' && <> <span>Idéal :</span> <Mesure valeur={z.cible} unite={z.unite || '°C'} />.</>}
                  </>
                )}
                droite={<span className="regl-action">Modifier</span>}
                geste={<Interrupteur checked={Boolean(z.actif)} onChange={()=>toggleZone(z)} label={z.nom} />}
              />
            ))}
          </GroupeListe>

          <GroupeListe titre={<Compte titre="Contrôles d'hygiène" n={ctrlTpls.length} />} outils={<Btn ariaLabel="Ajouter un contrôle" onClick={()=>setCtrlModal('new')}>Ajouter</Btn>}>
            {ctrlTpls.map(c=>(
              <Rangee
                key={c.id} style={c.actif ? undefined : { opacity: 0.65 }} onClick={()=>setCtrlModal(c)}
                titre={c.label}
                detail={(
                  <>
                    {c.actif ? null : <><span>Hors service</span>, </>}
                    <span>{CTRL_TYPES.find(t=>t.id===c.type)?.label}</span>, <span>{c.frequence}</span>
                    {c.description && <>, <span>{c.description.slice(0,60)}{c.description.length>60?'…':''}</span></>}
                  </>
                )}
                droite={<span className="regl-action">Modifier</span>}
                geste={<Interrupteur checked={Boolean(c.actif)} onChange={()=>toggleCtrl(c)} label={c.label} />}
              />
            ))}
          </GroupeListe>

          <p style={{margin:'16px 0 0',fontSize: 'var(--t2)',color:'var(--text2)',lineHeight:1.5}}>Ces réglages concernent toute l’équipe. Vous pouvez désactiver un frigo ou un contrôle. Pour le supprimer, contactez votre consultant.</p>
        </div>
      )}

      {/* ── MODAL « AJOUTER UN RELEVÉ À LA MAIN » ── */}
      {showReleve&&(
        <div className="modal-sheet-overlay" style={hs.overlay} onClick={()=>setShowReleve(false)}>
          <div className="modal-sheet" style={hs.modal} onClick={e=>e.stopPropagation()}>
            <div style={hs.modalHeader}><div style={hs.modalTitle}>Ajouter un relevé à la main</div><button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={()=>setShowReleve(false)}>×</button></div>
            <div style={hs.modalBody}>
              <div style={{display:'flex',flexDirection:'column',gap:14}}>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Frigo ou appareil</label>
                  <select style={hs.fInput} value={formRel.zoneId} onChange={e=>setFormRel({...formRel,zoneId:e.target.value})}>
                    {(activeZones || []).map(z=><option key={z.id} value={z.id}>{z.nom}</option>)}
                  </select>
                </div>
                <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))',gap:12}}>
                  <div style={hs.field}><label style={hs.fLabel}>Date</label><input type="date" style={hs.fInput} value={formRel.date} onChange={e=>setFormRel({...formRel,date:e.target.value})}/></div>
                  <div style={hs.field}><label style={hs.fLabel}>Heure *</label><input type="time" style={hs.fInput} value={formRel.heure} onChange={e=>setFormRel({...formRel,heure:e.target.value})}/></div>
                </div>
                {/* Heures de relevé de l'établissement : un tap pose l'heure prévue.
                    Le champ Heure reste modifiable pour un contrôle hors tournée. */}
                {aDesCreneaux && (
                  <div className="mots" role="group" aria-label="Heures de relevé">
                    {activeCreneaux.map(c=>(
                      <button key={c.id} type="button" aria-pressed={formRel.heure===c.heure} onClick={()=>setFormRel({...formRel, heure:c.heure})}>
                        {c.heure}, {c.label}
                      </button>
                    ))}
                    <button type="button" onClick={()=>setFormRel({...formRel, heure:zurichClock()})}>Maintenant</button>
                  </div>
                )}
                {(() => {
                  const zone = zones.find(z=>z.id===formRel.zoneId);
                  const verdict = zone ? verdictReleve(zone, formRel.valeur) : null;
                  return (
                    <div style={hs.field}>
                      <label style={hs.fLabel}>Valeur mesurée * (<N>{zone?.unite}</N>)</label>
                      <ChampTemperature zone={zone} step="0.1" style={{...hs.fInput,fontSize: 'var(--t4)',minHeight:52}}
                        placeholder={zone?.cible != null ? String(zone.cible) : ''}
                        valeur={formRel.valeur} onValeur={valeur=>setFormRel({...formRel,valeur})}/>
                      {zone && verdict && (
                        <div style={{marginTop:8,...encadreStyle(verdict.ton === 'ok'?'succes':'erreur'),...encadreTitreStyle(verdict.ton === 'ok'?'succes':'erreur'),fontSize: 'var(--t2)'}}>
                          {verdict.mot}. <PlageTexte zone={zone} phrase />.
                        </div>
                      )}
                    </div>
                  );
                })()}
                <div style={hs.field}><label style={hs.fLabel}>Action corrective</label><textarea style={{...hs.fInput,resize:'vertical',minHeight:60}} value={formRel.commentaire} onChange={e=>setFormRel({...formRel,commentaire:e.target.value})}/></div>
              </div>
              <div style={hs.pied}>
                <Btn onClick={()=>setShowReleve(false)}>Annuler</Btn>
                <Btn variant="primary" onClick={submitReleve} disabled={releveEnCours} aria-busy={releveEnCours || undefined}>Enregistrer</Btn>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL CONTRÔLE ── */}
      {showControl&&(
        <div className="modal-sheet-overlay" style={hs.overlay} onClick={()=>setShowControl(false)}>
          <div className="modal-sheet" style={hs.modal} onClick={e=>e.stopPropagation()}>
            <div style={hs.modalHeader}><div style={hs.modalTitle}>Enregistrer un contrôle</div><button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={()=>setShowControl(false)}>×</button></div>
            <div style={hs.modalBody}>
              <div style={{display:'flex',flexDirection:'column',gap:14}}>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Type de contrôle</label>
                  <select style={hs.fInput} value={formCtrl.templateId} onChange={e=>setFormCtrl({...formCtrl,templateId:e.target.value})}>
                    {(activeTpls || []).map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </div>
                <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))',gap:12}}>
                  <div style={hs.field}><label style={hs.fLabel}>Date</label><input type="date" style={hs.fInput} value={formCtrl.date} onChange={e=>setFormCtrl({...formCtrl,date:e.target.value})}/></div>
                  <div style={hs.field}><label style={hs.fLabel}>Heure *</label><input type="time" style={hs.fInput} value={formCtrl.heure} onChange={e=>setFormCtrl({...formCtrl,heure:e.target.value})}/></div>
                </div>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Résultat</label>
                  <div className="mots" role="group" aria-label="Résultat">
                    {['conforme','non-conforme'].map(s=>(
                      <button key={s} type="button" aria-pressed={formCtrl.statut===s} onClick={()=>setFormCtrl({...formCtrl,statut:s})}>
                        <span aria-hidden="true" style={{...hs.point, background: s==='conforme' ? 'var(--success-strong)' : 'var(--danger-strong)'}} />
                        <span>{s==='conforme'?'Bon':'Un problème'}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div style={hs.field}><label style={hs.fLabel}>Action corrective</label><textarea style={{...hs.fInput,resize:'vertical',minHeight:70}} value={formCtrl.notes} onChange={e=>setFormCtrl({...formCtrl,notes:e.target.value})}/></div>
              </div>
              <div style={hs.pied}>
                <Btn onClick={()=>setShowControl(false)}>Annuler</Btn>
                <Btn variant="primary" onClick={submitControl}>Enregistrer</Btn>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Zone add/edit */}
      {zoneModal && <ZoneForm zone={zoneModal==='new'?null:zoneModal} onSave={saveZone} onDelete={peutSupprimerHistorique ? ()=>deleteZone(zoneModal.id) : null} onCancel={()=>setZoneModal(null)}/>}
      {ctrlModal && <CtrlForm ctrl={ctrlModal==='new'?null:ctrlModal} onSave={saveCtrl} onDelete={peutSupprimerHistorique ? ()=>deleteCtrl(ctrlModal.id) : null} onCancel={()=>setCtrlModal(null)}/>}
      {creneauModal && <CreneauForm creneau={creneauModal==='new'?null:creneauModal} creneaux={creneaux} onSave={saveCreneau} onDelete={()=>deleteCreneau(creneauModal.id)} onCancel={()=>setCreneauModal(null)}/>}

      {dossierOuvert && canManage && (
        <DossierControleFenetre
          etablissement={etablissement}
          etabId={etabId}
          legacySB={legacySB}
          zones={zones}
          releves={releves}
          tpls={ctrlTpls}
          controles={controls}
          onClose={() => setDossierOuvert(false)}
        />
      )}

      {/* ─── Modale export relevés : période journalière ou mensuelle ─── */}
      {exportRelevesMode && (
        <div className="modal-sheet-overlay" style={hs.overlay} onClick={()=>!exportRelevesBusy && setExportRelevesMode(null)}>
          <div className="modal-sheet" style={{...hs.modal, width: 460}} onClick={e=>e.stopPropagation()}>
            <div style={hs.modalHeader}>
              <div style={hs.modalTitle}>{exportRelevesMode==='print' ? 'Imprimer les relevés' : 'Exporter les relevés en PDF'}</div>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={()=>!exportRelevesBusy && setExportRelevesMode(null)}>×</button>
            </div>
            <div style={hs.modalBody}>
              <div style={{fontSize: 'var(--t2)', color:'var(--text2)', marginBottom:6, lineHeight:1.5}}>
                Choisissez la période du registre.
              </div>
              <div>
                {[
                  { id:'jour', label:'Journalier', sub:capitalize(fmtJour(dateFilter)), count:todayReleves.length },
                  { id:'mois', label:'Mensuel', sub:capitalize(moisLabel), count:monthReleves.length },
                ].map(opt=>(
                  <Choix
                    key={opt.id} disabled={exportRelevesBusy} titre={opt.label} onClick={()=>runRelevesExport(opt.id)}
                    detail={<>{opt.sub}, {`${opt.count} ${opt.count > 1 ? 'relevés' : 'relevé'}`}</>}
                  />
                ))}
              </div>
              {exportRelevesBusy && <div style={{marginTop:12, fontSize: 'var(--t1)', color:'var(--text2)', textAlign:'center'}}>Génération du document…</div>}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default HACCP;
