import React from 'react';
import { ArrowLeft, ChevronRight, MoreHorizontal, Plus, Search } from 'lucide-react';
import { confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { canManageModule } from '../../data/demoData.js';
import { useSelection } from '../../hooks/useSelection.js';
import { SelectionToolbar } from '../../components/ui/SelectionToolbar.jsx';
import { Btn, Compte, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { useCartes } from '../../hooks/useCartes.js';
import CarteTabBar from '../../components/cartes/CarteTabBar.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import PiluleDeroulante from '../../components/ui/PiluleDeroulante.jsx';
import {
  ALLERGENE_IDS, ALLERGENES_LABELS, labelAllergene,
  normalizeAllergenes, partitionAllergenes,
} from '../../utils/allergenes.js';
import { makeSearchMatcher, normalizeSearch } from '../../utils/searchText.js';
import { BoutonActions, Fenetre, fen } from '../../components/ui/Fenetres.jsx';
import Portail from '../../components/ui/Portail.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { peutValider } from '../../utils/reglagesModules.js';
import { peutOuvrirSection } from '../../components/ui/BoutonRegler.jsx';
import { useShellMode } from '../../hooks/useShellMode.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import RechercheFiches from '../recettes/RechercheFiches.jsx';
import { useEcranModule, ECRAN_ACCUEIL } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { useTeteModule } from '../../layouts/BordsTelephone.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import ColonnesFiches, { BandeauFiches, LigneFiche, TeteFiches, TexteAllergenes, hauteurLigne, longueurAllergenes, useLargeur } from '../../components/fiches/ColonnesFiches.jsx';
import RangeeChoix from '../../components/fiches/RangeeChoix.jsx';
import VoletFiche, { dateSuisse } from './VoletFiche.jsx';
import { apres, avant } from './ouvertureFiche.js';
import DamierAllergenes, { CasesAllergenes, TriAllergenes } from './DamierAllergenes.jsx';
import { allergenesEnCause } from './triAllergenes.js';
import PhotoFiche from '../../components/fiches/PhotoFiche.jsx';
import AllergenesFiche from '../../components/fiches/AllergenesFiche.jsx';
import ChoixAllergenes from '../../components/fiches/ChoixAllergenes.jsx';
import { allergenesDeFicheSalle, estCategorieTechnique, photoDeFicheSalle, recettesOuvrablesDuPlat } from '../../components/fiches/rangementFiches.js';
import { categorieDuPlat, categoriesPresentes, grouperParCategorie } from '../../utils/categoriesPlat.js';
import { listBoutons } from '../../services/caisseService.js';
import { useShell } from '../../layouts/ShellContext.js';
import { zurichToday } from '../../utils/zurichTime.js';
import AccordsFiche, { ACCORD_TYPES, ACCORD_TYPE_IDS } from './AccordsFiche.jsx';
import { boissonsDeLaMaison, lierAccord, delierAccord, nettoyerAccords } from './accordsCarte.js';


// ─────────────────────────────────────────────────────
// FICHES TECHNIQUES SALLE - Descriptions, allergènes, accords mets & vins
// Lecture : serveurs / Édition : consultant, patron, resp_cuisine
// ─────────────────────────────────────────────────────

// Allergènes : référentiel partagé (src/utils/allergenes.js), affichés en
// picto + libellé par AllergenesFiche, dans le langage allergènes de l'app
// (jetons warning). Les couleurs propres au module, en dur, illisibles en
// sombre et sous le seuil AA pour certaines (céleri, moutarde), ont disparu.

// Nouvel essai de lecture des fiches après un échec : 4 s, doublé, 30 s au plus.
const ESSAI_MIN_MS = 4000;
const ESSAI_MAX_MS = 30000;

// Largeur de page à partir de laquelle la fiche se lit à droite de la liste :
// ordinateur, tablette couchée ou debout. En dessous, elle prend l'écran.
const LARGEUR_VOLET = 700;

// Au téléphone, les groupes du damier se déplient : le premier, ce qui contient
// l'allergène, est ouvert.
const PLIS = { non: true, sans: false, verifier: false };

const accordLabel = (type) => (ACCORD_TYPES.find(t => t.id === type) || {}).label || 'Boisson';

// Catégories de recettes « techniques » (sauces, fonds, bases, garnitures,
// préparations) : pas des plats servis au client, elles ne donnent pas lieu
// à une fiche salle. Liste partagée avec la vitrine des fiches
// (rangementFiches.js) ; une recette sans catégorie reste servie.
const estRecetteServie = (categorie) => !estCategorieTechnique(categorie);

const INITIAL_FICHES = [
  {
    id:'fs1', platId:'p1', nom:'Velouté d\'asperges vertes, crème de chèvre',
    categorie:'Entrées', statut:'active',
    descriptionService:'Velouté chaud d’asperges vertes de printemps, lisse et végétal. Servi avec une quenelle de crème de chèvre frais montée, ciboulette et pointes d’asperges.',
    temperatureService:'Chaud - servir immédiatement',
    dressageNotes:'Assiette creuse préchauffée. Verser le velouté en salle si possible (effet théâtral).',
    allergenes:['lactose'],
    accords:[
      { type:'vin', nom:'Pouilly-Fumé 2022', region:'Loire', notes:'Minéralité et herbes fraîches, accord parfait avec l\'asperge.' },
      { type:'vin', nom:'Chassagne-Montrachet', region:'Bourgogne', notes:'Pour les amateurs de vin boisé.' },
      { type:'sans_alcool', nom:'Eau pétillante Badoit + citron vert', region:'', notes:'Fraîcheur neutre.' },
    ],
    infosService:'Végétarien. Sans gluten. Peut être adapté sans lactose sur demande (remplacer chèvre par huile d\'olive).',
    tempsPreparation:'8 min',
    modifiePar:'u1', modifie:'2026-04-18',
  },
  {
    id:'fs2', platId:'p2', nom:'Tartare de saumon Label Rouge, condiments',
    categorie:'Entrées', statut:'active',
    descriptionService:'Tartare de saumon Label Rouge au couteau, citron et aneth. Câpres, échalotes confites, crème acidulée et blinis maison tièdes. Servi frais, en verrine ou à l’assiette.',
    temperatureService:'Froid - sortir du réfrigérateur au moment du service.',
    dressageNotes:'Dresser à la dernière minute. Ne pas laisser en salle plus de 5 minutes.',
    allergenes:['poissons','gluten','oeufs','lactose'],
    accords:[
      { type:'vin', nom:'Sancerre blanc 2023', region:'Loire', notes:'Sauvignon minéral, frais, classique avec le saumon.' },
      { type:'vin', nom:'Chablis Premier Cru', region:'Bourgogne', notes:'Iodé et tendu - sublime le poisson cru.' },
      { type:'sans_alcool', nom:'Kombucha gingembre-citron', region:'', notes:'Acidité complémentaire.' },
    ],
    infosService:'Contient poisson cru. Préciser au client en cas de doute. Femmes enceintes : déconseillé.',
    tempsPreparation:'5 min',
    modifiePar:'u1', modifie:'2026-04-15',
  },
  {
    id:'fs3', platId:'p3', nom:'Risotto aux champignons sauvages',
    categorie:'Plats', statut:'active',
    descriptionService:'Notre risotto signature associe riz Arborio et champignons sauvages sautés à feu vif. Selon l’arrivage, cèpes, girolles ou pleurotes. Le beurre et le parmesan AOP lient le riz al dente.',
    temperatureService:'Chaud - service immédiat après dressage. Ne pas faire attendre.',
    dressageNotes:'Assiette creuse préchauffée obligatoire. Copeaux de parmesan + huile de truffe blanche en finition.',
    allergenes:['lactose','gluten','sulfites'],
    accords:[
      { type:'vin', nom:'Barolo 2019', region:'Piémont', notes:'Accord terre-à-terre, truffe et champignons, accord remarquable.' },
      { type:'vin', nom:'Gevrey-Chambertin', region:'Bourgogne', notes:'Pinot Noir sur le terroir, élégant avec les champignons.' },
      { type:'vin', nom:'Barbera d\'Asti', region:'Piémont', notes:'Plus accessible, fruité et équilibré.' },
      { type:'sans_alcool', nom:'Jus de raisin Muscat pétillant', region:'', notes:'Douceur et effervescence légère.' },
    ],
    infosService:'Plat végétarien signature. Demandez l’accord du chef avant toute modification. Précisez la composition du jour, notamment les champignons de saison.',
    tempsPreparation:'20 min',
    modifiePar:'u1', modifie:'2026-04-18',
  },
  {
    id:'fs4', platId:'p4', nom:'Pavé de bœuf Simmental, jus corsé',
    categorie:'Plats', statut:'active',
    descriptionService:'Pavé de bœuf Simmental (race AOP Suisse), grillé en poêle de fonte puis reposé. Jus de veau corsé monté au beurre. Demandez la cuisson souhaitée, saignante, rosée ou à point.',
    temperatureService:'Chaud - assiette chaude. Servir dans les 2 minutes après dressage.',
    dressageNotes:'Dresser le pavé légèrement en biais. Saucer en salle si possible. Accompagnement selon menu du soir.',
    allergenes:['lactose'],
    accords:[
      { type:'vin', nom:'Saint-Émilion Grand Cru 2018', region:'Bordeaux', notes:'Merlot charnu, tanins soyeux - accord classique avec le bœuf.' },
      { type:'vin', nom:'Châteauneuf-du-Pape 2019', region:'Rhône', notes:'Puissance et épices pour les amateurs de vins de caractère.' },
      { type:'vin', nom:'Amarone della Valpolicella', region:'Vénétie', notes:'Pour les grandes occasions.' },
    ],
    infosService:'Demandez la cuisson. Précisez l’origine suisse certifiée et la maturation de 21 jours. Sur demande, le jus peut être servi sans beurre de montage. En cas d’allergie, vérifiez le plat entier.',
    tempsPreparation:'12 min',
    modifiePar:'u1', modifie:'2026-04-10',
  },
  {
    id:'fs5', platId:'p6', nom:'Tarte citron meringuée façon Comptoir',
    categorie:'Desserts', statut:'active',
    descriptionService:'Tartelette signature sur pâte sucrée sablée, crème au citron frais et meringue italienne pochée. La meringue est dorée au chalumeau en salle.',
    temperatureService:'Température ambiante. Sortir 10 min avant le service. Meringue torchée à la minute.',
    dressageNotes:'Proposer le torchage en salle si possible (show). Zestes de citron confits + feuille de mélisse.',
    allergenes:['gluten','oeufs','lactose'],
    accords:[
      { type:'vin', nom:'Sauternes Château d\'Yquem', region:'Bordeaux', notes:'Accord classique acidité-sucre, sublime avec le citron.' },
      { type:'vin', nom:'Muscat de Beaumes-de-Venise', region:'Rhône', notes:'Floral et agrumes, plus accessible.' },
      { type:'sans_alcool', nom:'Thé vert Gyokuro infusé froid', region:'Japon', notes:'Umami et fraîcheur, contraste élégant.' },
    ],
    infosService:'Dessert signature contenant du gluten. Ne proposez pas de modification. Allergie aux œufs ? Vérifiez la pâte et la crème avant d’envisager la version sans meringue.',
    tempsPreparation:'3 min',
    modifiePar:'u1', modifie:'2026-03-22',
  },
];

const FichesSalle = ({ user, etablissement, lectureService = false, cartesService = [], carteServiceId = null, onCarteServiceChange }) => {
  // Au téléphone, la barre de titre est repliée : le tutoriel s'ouvre du menu.
  // Jamais dans la caisse, qui a le sien.
  const shell = useShell();
  const ouvrirTutoriel = lectureService ? null : shell?.ouvrirTutoriel;
  const etabId = etablissement?.id || 'etab-1';
  const legacySB = dbService.getBridge();
  const [fiches, setFiches] = React.useState([]);
  const [recettes, setRecettes] = React.useState([]);
  const [plats, setPlats] = React.useState([]);
  // Lecture des fiches : 'loading' | 'ready' | 'error'. Une lecture en échec
  // ne s'affiche jamais comme une liste vide (« Aucune fiche pour ces
  // critères. » faisait passer une panne pour un établissement sans fiche).
  // fichesLues : une lecture a abouti au moins une fois ; un échec ensuite
  // garde les fiches à l'écran, avec le bandeau « non actualisé ».
  const [statutLecture, setStatutLecture] = React.useState(() => (legacySB ? 'loading' : 'ready'));
  const [fichesLues, setFichesLues] = React.useState(!legacySB);
  const lireFichesRef = React.useRef(null);
  // Lot 15 du panel : lignes de caisse_boutons (plat_id -> ligne) et jour de
  // Zurich de leur lecture. Une boisson reliée que la Caisse a mise en rupture
  // se barre sur la fiche. Lecture en échec ou sans pont : table vide, rien
  // de barré (la fiche n'affirme jamais qu'une boisson est disponible).
  const [boutons, setBoutons] = React.useState({});
  const [jourBoutons, setJourBoutons] = React.useState(() => zurichToday());
  const lireBoutonsRef = React.useRef(null);
  const online = useOnlineStatus();
  const [selected, setSelected] = React.useState(null);
  const [pageRef, largeurPage] = useLargeur();
  const [listeRef, largeurListe] = useLargeur();
  const avecVolet = largeurPage >= LARGEUR_VOLET;
  const shellMode = useShellMode();
  const telephone = shellMode === 'telephone' && !lectureService;
  const peutRegler = peutOuvrirSection('fiches_salle', { user, etablissement, shellMode });
  const [search, setSearch] = React.useState('');
  const [catFilter, setCatFilter] = React.useState('Tous');
  // Le damier « Allergènes » : ouvert ou non, et les cases enfoncées.
  const [damier, setDamier] = React.useState(false);
  const [allergenesChoisis, setAllergenesChoisis] = React.useState([]);
  const [plis, setPlis] = React.useState(PLIS);
  // Fermé, le damier oublie ses cases : le client suivant repart de zéro.
  const fermerDamier = () => { setDamier(false); setAllergenesChoisis([]); setPlis(PLIS); };
  const [showForm, setShowForm] = React.useState(false);
  const [editFiche, setEditFiche] = React.useState(null);
  const [bulkProgress, setBulkProgress] = React.useState(null);
  const bulkCancelRef = React.useRef(false);
  const [selBusy, setSelBusy] = React.useState(false);
  // Plan 15, lot 5 : fiche depuis une recette, publication en un geste.
  const [depuisRecette, setDepuisRecette] = React.useState(false);
  const [filtreRecette, setFiltreRecette] = React.useState('');
  const [publication, setPublication] = React.useState(null); // id de la fiche en cours
  const [tousBrouillons, setTousBrouillons] = React.useState(false);
  const [showBulkCartes, setShowBulkCartes] = React.useState(false);
  const sel = useSelection();
  // Au téléphone, le module porte sa propre tête, et le damier prend l'écran :
  // le geste retour le referme.
  useTeteModule(telephone);
  const damierSeul = telephone && damier && !sel.active;
  useBackLayer(damierSeul, fermerDamier, 'allergenes_salle');

  // Le détail d'une fiche est un écran du module : le geste retour et Échap
  // reviennent à la grille au lieu de quitter le module. Aucun écran repris :
  // une fiche ne se rouvre pas d'elle-même à l'ouverture suivante.
  const { ecran, setEcran, retourAccueil } = useEcranModule(lectureService ? 'service_fiches_salle' : 'fiches_salle', { surRetour: () => setSelected(null) });
  // Au retour, la grille revient sur la fiche quittée plutôt qu'au défilement
  // du détail (on reprenait la recherche du plat depuis le haut).
  const ficheQuitteeRef = React.useRef(null);
  const carteQuitteeRef = React.useRef(null);
  // Rien n'est ouvert à l'arrivée. Avec le volet, choisir une fiche ne change
  // pas d'écran : la liste reste à côté, le geste retour continue de quitter le
  // module, et la flèche de la fiche rend la place au damier.
  // La fiche naît de la ligne touchée (ouvertureFiche.js) : le dernier toucher
  // est retenu au passage, sans rien demander aux lignes.
  const gesteRef = React.useRef(null);
  const retenirGeste = (e) => { gesteRef.current = { cible: e.target.closest?.('button'), x: e.clientX, y: e.clientY }; };
  const preparerOuverture = () => {
    const page = gesteRef.current?.cible?.closest('.cf-page');
    if (page) avant(gesteRef.current, avecVolet ? page.querySelector('.fs-volet') : page);
  };
  const ouvrirFiche = (f) => {
    if (avecVolet && !lectureService) {
      if (selected?.id === f.id) return;
      preparerOuverture();
      setSelected(f);
      return;
    }
    if (!lectureService) preparerOuverture();
    setSelected(f);
    ficheQuitteeRef.current = f.id;
    setEcran('fiche');
  };
  const fermerFiche = () => {
    preparerOuverture();
    if (avecVolet) setSelected(null);
    else retourAccueil();
  };
  React.useLayoutEffect(() => {
    if (ecran !== ECRAN_ACCUEIL || !ficheQuitteeRef.current) return;
    const carte = carteQuitteeRef.current;
    const r = carte?.getBoundingClientRect();
    if (r && (r.top < 0 || r.bottom > window.innerHeight)) carte.scrollIntoView({ block: 'center' });
    ficheQuitteeRef.current = null;
  }, [ecran]);
  // La neuve est dans la page (et la liste revenue à sa place) : on joue.
  const ficheChoisie = selected?.id || null;
  React.useLayoutEffect(() => { apres({ fermeture: !ficheChoisie }); }, [ficheChoisie, ecran]);

  // Formulaire ouvert depuis le détail : Échap ne referme pas l'écran, la
  // saisie serait perdue (le crochet partagé ignore un Échap déjà annulé).
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive || ecran === ECRAN_ACCUEIL || !showForm) return undefined;
    const garde = (e) => { if (e.key === 'Escape') e.preventDefault(); };
    document.addEventListener('keydown', garde, true);
    return () => document.removeEventListener('keydown', garde, true);
  }, [ecran, showForm, pageActive]);

  // Cartes (menus) - onglets de filtrage. '__all__' = toutes les fiches.
  const ALL_TAB = '__all__';
  // Rôle transmis au hook : une carte cachée depuis « Cartes & Recettes »
  // disparaît aussi des onglets d'ici pour tout le monde sauf le consultant.
  const { cartes, archivedCartes, addCarte, renameCarte, archiveCarte, deleteCarte } = useCartes(etabId, { role: user.role, genre: 'tous' });
  const [activeCarteTab, setActiveCarteTab] = React.useState(ALL_TAB);

  const peutGererLesFiches = canManageModule(user.role, 'fiches_salle');
  const canEdit = !lectureService && peutGererLesFiches;
  // Réglages de la maison (Réglages > Fiches salle) : qui publie une fiche,
  // brouillons montrés ou non à la salle, champs montrés à la salle. Sans
  // réglage : le droit « Modifier » publie, la salle ne voit ni brouillon ni
  // champ caché.
  const { reglages: reglagesFS } = useReglagesModule(etabId, 'fiches_salle');
  const peutPublier = canEdit && peutValider(reglagesFS.valideurs, user.role, canEdit);
  const champs = peutGererLesFiches ? { temps: true, accords: true, allergenes: true } : reglagesFS.champs;
  const canManageCartes = !lectureService && canManageModule(user.role, 'recettes');
  // Fenêtres de gestion des cartes (créer, modifier, archives) : la barre
  // d'onglets les garde, « Gérer » les ouvre (lot 3, en-tête ramené aux
  // cartes, aux catégories et à « Gérer »).
  const barreCartesRef = React.useRef(null);
  const carteActive = cartes.find(c => c.id === activeCarteTab) || null;
  const isConsultant = user.role === 'consultant';
  // Catégories que le formulaire et la génération produisent.
  const FICHE_CATS = ['Entrées','Plats','Desserts','Fromages','Boissons'];

  // ═══ Chargement depuis Supabase + Realtime ═══
  // Fiches en lecture stricte : une erreur remonte, la liste déjà à l'écran
  // n'est jamais écrasée. Recettes et plats restent non stricts : ils ne
  // servent qu'aux photos et au formulaire (un échec = visuel de remplacement,
  // aucune information perdue).
  React.useEffect(() => {
    if (!legacySB) {
      setFiches(INITIAL_FICHES.filter(f => (f.etablissementId || 'etab-1') === etabId));
      setStatutLecture('ready');
      setFichesLues(true);
      return;
    }
    let mounted = true;
    const unsubs = [];
    // Échec : nouvel essai programmé (4 s, puis 8, 16, 30 s au plus), comme
    // Cartes & Recettes. L'écran « Fiches indisponibles » l'annonce.
    // Une seule lecture à la fois : deux événements realtime rapprochés
    // (fiches_salle, carte_fiches_salle) en lançaient deux, et deux échecs
    // programmaient deux essais dont un seul était annulé à la fermeture.
    // Un appel qui arrive pendant une lecture en demande une de plus, à la
    // fin de celle-ci (la modification qu'il signale n'est pas perdue).
    let essaiTimer = null;
    let essaiDelai = ESSAI_MIN_MS;
    let enCours = false;
    let aRelire = false;
    const lireFiches = async () => {
      if (!mounted) return;
      if (enCours) { aRelire = true; return; }
      enCours = true;
      aRelire = false;
      if (essaiTimer) { clearTimeout(essaiTimer); essaiTimer = null; }
      try {
        const rows = await legacySB.db.listFichesSalle(etabId, { strict: true, complet: lectureService });
        if (mounted) {
          essaiDelai = ESSAI_MIN_MS;
          setFiches(rows);
          setFichesLues(true);
          setStatutLecture('ready');
        }
      } catch (err) {
        if (mounted) {
          console.error('[FichesSalle]', err);
          setStatutLecture('error');
          if (essaiTimer) clearTimeout(essaiTimer);
          essaiTimer = setTimeout(lireFiches, essaiDelai);
          essaiDelai = Math.min(essaiDelai * 2, ESSAI_MAX_MS);
        }
      }
      enCours = false;
      if (aRelire && mounted) lireFiches();
    };
    const lireRecettes = async () => {
      try { const recs = await legacySB.db.listRecettes(etabId); if (mounted) setRecettes(recs); }
      catch (e) {}
    };
    const lirePlats = async () => {
      try { const pls = await legacySB.db.listPlats(etabId); if (mounted) setPlats(pls || []); }
      catch (e) {}
    };
    const lireBoutons = async () => {
      try {
        const { data } = await listBoutons(etabId);
        if (mounted) { setBoutons(data || {}); setJourBoutons(zurichToday()); }
      } catch (e) {}
    };
    lireFichesRef.current = lireFiches;
    lireBoutonsRef.current = lireBoutons;
    setStatutLecture('loading');
    lireFiches();
    lireRecettes();
    lirePlats();
    lireBoutons();
    unsubs.push(legacySB.realtime.subscribeReload('fiches_salle', lireFiches));
    unsubs.push(legacySB.realtime.subscribeReload('recettes', lireRecettes));
    unsubs.push(legacySB.realtime.subscribeReload('plats', lirePlats));
    unsubs.push(legacySB.realtime.subscribeReload('plat_recettes', lirePlats));
    unsubs.push(legacySB.realtime.subscribeReload('carte_fiches_salle', lireFiches));
    unsubs.push(legacySB.realtime.subscribeReload('caisse_boutons', lireBoutons));
    return () => {
      mounted = false;
      if (essaiTimer) clearTimeout(essaiTimer);
      if (lireFichesRef.current === lireFiches) lireFichesRef.current = null;
      if (lireBoutonsRef.current === lireBoutons) lireBoutonsRef.current = null;
      unsubs.forEach(u => u && u());
    };
  }, [etabId, lectureService]);

  // Réveil de la tablette, retour du réseau : le canal realtime est mort
  // pendant la veille, on relit (resumeCoordinator attend une session saine).
  const relireFiches = React.useCallback(() => (lireFichesRef.current ? lireFichesRef.current() : undefined), []);
  const relireAuReveil = React.useCallback(() => {
    if (lireBoutonsRef.current) lireBoutonsRef.current();
    return relireFiches();
  }, [relireFiches]);
  useResumeRefresh(relireAuReveil);
  // « Réessayer » de l'écran « Fiches indisponibles » (aucune fiche lue) :
  // l'écran repasse en « Chargement des fiches… » le temps de la relecture,
  // au moins un instant, sinon un échec immédiat (hors ligne) laisserait le
  // toucher sans effet visible. Une grille déjà lue n'y passe jamais.
  // La minuterie est gardée : annulée par un second toucher et à la fermeture.
  const reessaiRef = React.useRef(null);
  React.useEffect(() => () => clearTimeout(reessaiRef.current), []);
  const reessayerLecture = () => {
    setStatutLecture('loading');
    clearTimeout(reessaiRef.current);
    reessaiRef.current = setTimeout(relireFiches, 400);
  };

  // Garde un onglet de carte valide quand les cartes changent.
  React.useEffect(() => {
    if (activeCarteTab !== ALL_TAB && !cartes.some(c => c.id === activeCarteTab)) {
      setActiveCarteTab(ALL_TAB);
    }
  }, [cartes]);

  // Onglets de catégories : celles réellement présentes dans l'onglet de carte
  // affiché, dans l'ordre de service (Fromages et Boissons ne s'affichent plus
  // vides). Un filtre qui pointe une catégorie absente de la carte choisie
  // retombe sur « Tous » plutôt que d'afficher une grille vide.
  // Les brouillons (fiches rédigées pas encore relues) ne sont montrés qu'à qui
  // gère les fiches : la salle ne lit que des fiches publiées.
  const fichesVues = peutGererLesFiches || reglagesFS.brouillons_visibles_salle ? fiches : fiches.filter(f => f.statut !== 'brouillon');
  const carteService = cartesService.find(c => c.id === carteServiceId);
  const cartesAffichees = carteService ? [carteService] : cartesService;
  const idsService = new Set(cartesAffichees.map(c => c.id));
  const fichesCarte = lectureService
    ? fichesVues.filter(f => (f.carteIds || []).some(id => idsService.has(id)))
    : fichesVues.filter(f => activeCarteTab === ALL_TAB || (f.carteIds || []).includes(activeCarteTab));
  const catsPresentes = categoriesPresentes(fichesCarte);
  const cats = ['Tous', ...catsPresentes];
  const catFilterEff = cats.includes(catFilter) ? catFilter : 'Tous';
  const matchFiche = makeSearchMatcher(search);
  // Au téléphone, une catégorie à la fois, comme la carte des recettes ; une
  // recherche et le damier portent sur toute la carte.
  const catVue = !telephone ? catFilterEff
    : damier || matchFiche.active ? 'Tous'
      : catsPresentes.includes(catFilter) ? catFilter : (catsPresentes[0] || 'Tous');
  const termesService = React.useMemo(() => {
    if (!lectureService || !search.trim()) return new Map();
    const parNom = new Map(plats.filter((p) => p.actif !== false).map((p) => [normalizeSearch(p.nom).trim(), p]));
    const lisibles = new Map(recettes.filter((r) => r.masquee !== true && r.statut !== 'archivée').map((r) => [r.id, r]));
    const parNomRecette = new Map([...lisibles.values()].map((r) => [normalizeSearch(r.nom).trim(), r]));
    return new Map(fiches.map((f) => {
      const nom = normalizeSearch(f.nom).trim();
      const liees = recettesOuvrablesDuPlat(parNom.get(nom), lisibles);
      const directe = lisibles.get(f.recetteId) || parNomRecette.get(nom);
      if (directe) liees.push(directe);
      return [f.id, [
        f.nom, f.descriptionService, f.dressageNotes, f.infosService,
        ...liees.flatMap((r) => (r.ingredients || []).map((i) => i.nom || i.name || '')),
        ...(champs.allergenes ? allergenesDeFicheSalle(f, plats, recettes).map(labelAllergene) : []),
      ].filter(Boolean).join(' ')];
    }));
  }, [lectureService, search, fiches, plats, recettes, champs.allergenes]);
  const filtered = fichesCarte.filter(f =>
    (catVue === 'Tous' || categorieDuPlat(f) === catVue) &&
    (matchFiche(f.nom) || (termesService.has(f.id) && matchFiche(termesService.get(f.id))))
  );


  const todayStr = new Date().toISOString().slice(0, 10);

  // Plan 15, lot 5 : une fiche part de la recette du plat. Les plats de la
  // carte affichée (toutes : les plats et les recettes servies) qui n'ont pas
  // de fiche ; un toucher remplit la fiche (nom, catégorie, recette liée,
  // allergènes), à compléter puis enregistrer. Elle naît en brouillon : le
  // chef la publie ensuite en un geste.
  const platsSansFiche = (() => {
    if (!depuisRecette) return [];
    const noms = new Set(fiches.map(f => normalizeSearch(f.nom || '')));
    const liees = new Set(fiches.map(f => f.recetteId).filter(Boolean));
    const recetteById = new Map((recettes || []).filter(r => r && r.statut !== 'archivée').map(r => [r.id, r]));
    const carte = activeCarteTab === ALL_TAB ? null : activeCarteTab;
    const unites = (plats || [])
      .filter(p => p && p.actif !== false && (!carte || (p.carteIds || []).includes(carte)))
      .map(p => ({ cle: `p-${p.id}`, nom: p.nom || '', categorie: p.categorie || 'Plats', recettes: (p.recettes || []).map(pr => recetteById.get(pr.recetteId)).filter(Boolean) }))
      .filter(u => u.recettes.length);
    if (!carte) {
      const dansPlats = new Set(unites.flatMap(u => u.recettes.map(r => r.id)));
      [...recetteById.values()]
        .filter(r => estRecetteServie(r.categorie) && !dansPlats.has(r.id))
        .forEach(r => unites.push({ cle: `r-${r.id}`, nom: r.nom || '', categorie: r.categorie || 'Plats', recettes: [r] }));
    }
    const trouve = makeSearchMatcher(filtreRecette);
    return unites
      .filter(u => u.nom && !noms.has(normalizeSearch(u.nom)) && !u.recettes.some(r => liees.has(r.id)) && trouve(u.nom))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  })();
  const creerDepuis = (u) => {
    const { ids, nuances } = normalizeAllergenes(u.recettes.flatMap(r => r.allergenesIds || []));
    setDepuisRecette(false);
    setFiltreRecette('');
    openEdit({
      ...ficheVide(),
      nom: u.nom,
      categorie: FICHE_CATS.includes(u.categorie) ? u.categorie : 'Plats',
      recetteId: u.recettes[0]?.id || null,
      allergenes: ids,
      infosService: nuances.length ? `Précisions allergènes : ${nuances.join(' ; ')}` : '',
      statut: 'brouillon',
    });
  };
  const brouillonsAValider = peutPublier ? fichesCarte.filter(f => f.statut === 'brouillon') : [];
  const ficheVide = () => ({
    id: null, nom: '', categorie: 'Plats', statut: 'active',
    descriptionService: '', temperatureService: '', dressageNotes: '',
    allergenes: [], accords: [], accordsGeneraux: [], infosService: '', tempsPreparation: '',
    carteIds: activeCarteTab !== ALL_TAB ? [activeCarteTab] : [],
    etablissementId: etabId, modifiePar: user.id, modifie: todayStr,
  });
  const openEdit = (f) => {
    setEditFiche(f || ficheVide());
    setShowForm(true);
  };

  // Plan 15, lot 5 : publier une fiche en un geste, pour qui valide les fiches
  // (réglage « Validation des fiches », sinon le droit Modifier).
  const publierFiche = async (f) => {
    if (!peutPublier || publication) return;
    setPublication(f.id);
    const publiee = { ...f, statut: 'active', etablissementId: etabId, modifiePar: user.id };
    try {
      if (legacySB) {
        const saved = await legacySB.db.upsertFicheSalle(publiee);
        const avecCartes = { ...saved, carteIds: f.carteIds || [] };
        setFiches(prev => prev.map(x => (x.id === f.id ? avecCartes : x)));
        if (selected?.id === f.id) setSelected(avecCartes);
      } else {
        setFiches(prev => prev.map(x => (x.id === f.id ? publiee : x)));
        if (selected?.id === f.id) setSelected(publiee);
      }
      notifyLegacy(`Fiche « ${f.nom} » publiée.`, 'success');
    } catch (err) {
      notifyLegacy(messageErreur(err, 'fiches salle'), 'error');
    } finally {
      setPublication(null);
    }
  };

  const saveFiche = async (f) => {
    // Sans le droit de publier : une fiche neuve ou en brouillon reste en
    // brouillon ; une fiche déjà publiée le reste.
    const avant = fiches.find(x => x.id && x.id === f.id);
    const statut = peutPublier ? f.statut : (avant?.statut === 'active' ? 'active' : 'brouillon');
    const payload = {
      ...f,
      statut,
      etablissementId: etabId,
      modifiePar: user.id,
      accordsGeneraux: (f.accordsGeneraux || []).map(s => String(s || '').trim()).filter(Boolean),
      accords: nettoyerAccords(f.accords),
    };
    if (legacySB) {
      try {
        const saved = await legacySB.db.upsertFicheSalle(payload);
        // Affectation aux cartes (M2M). upsertFicheSalle ne renvoie pas la jointure,
        // on réinjecte donc carteIds localement (le realtime confirmera).
        await legacySB.db.setFicheCartes(saved.id, f.carteIds || []);
        const savedWithCartes = { ...saved, carteIds: f.carteIds || [] };
        setFiches(prev => prev.find(x => x.id === savedWithCartes.id) ? prev.map(x => x.id === savedWithCartes.id ? savedWithCartes : x) : [...prev, savedWithCartes]);
        if (selected?.id === savedWithCartes.id) setSelected(savedWithCartes);
      } catch (err) { notifyLegacy(messageErreur(err, 'fiches salle'), 'error'); return; }
    } else {
      setFiches(prev => prev.find(x=>x.id===f.id) ? prev.map(x=>x.id===f.id?f:x) : [...prev,f]);
      if (selected?.id === f.id) setSelected(f);
    }
    setShowForm(false);
  };

  const deleteFiche = async (id) => {
    if (!confirmLegacy('Voulez-vous supprimer cette fiche salle ?')) return;
    if (legacySB) {
      try { await legacySB.db.deleteFicheSalle(id); }
      catch (err) { notifyLegacy(messageErreur(err, 'fiches salle'), 'error'); return; }
    }
    setFiches(prev => prev.filter(f => f.id !== id));
    if (selected?.id === id) retourAccueil();
  };

  // ── Suppression multiple des fiches salle sélectionnées ──
  const bulkDeleteFiches = async () => {
    if (sel.count === 0) return;
    if (!confirmLegacy(sel.count > 1 ? `Voulez-vous supprimer ${sel.count} fiches salle ?` : 'Voulez-vous supprimer cette fiche salle ?')) return;
    setSelBusy(true);
    const faites = new Set();
    for (const id of Array.from(sel.ids)) {
      try {
        if (legacySB) await legacySB.db.deleteFicheSalle(id);
        faites.add(id);
      } catch (err) { console.error('[deleteFicheSalle]', err); }
    }
    const echecs = sel.count - faites.size;
    setFiches(prev => prev.filter(f => !faites.has(f.id)));
    setSelBusy(false);
    sel.exit();
    notifyLegacy(echecs ? `Fiches salle supprimées : ${faites.size}. Échecs : ${echecs}.` : `Fiches salle supprimées : ${faites.size}.`, echecs ? 'warning' : 'success');
  };

  // ── Attribution en masse des fiches sélectionnées à une ou plusieurs cartes ──
  // Rattrapage des fiches sans carte (générations antérieures au rattachement
  // automatique) et déplacement d'une carte à l'autre au changement de saison.
  const bulkAssignCartes = async (carteIds, mode) => {
    if (sel.count === 0) return;
    setSelBusy(true);
    const updated = new Map();
    let echecs = 0;
    for (const id of Array.from(sel.ids)) {
      const fiche = fiches.find(f => f.id === id);
      if (!fiche) continue;
      const next = mode === 'replace'
        ? [...carteIds]
        : [...new Set([...(fiche.carteIds || []), ...carteIds])];
      try {
        if (legacySB) await legacySB.db.setFicheCartes(id, next);
        updated.set(id, next);
      } catch (err) {
        console.error('[setFicheCartes]', err);
        echecs += 1;
      }
    }
    setFiches(prev => prev.map(f => (updated.has(f.id) ? { ...f, carteIds: updated.get(f.id) } : f)));
    setSelBusy(false);
    setShowBulkCartes(false);
    sel.exit();
    const noms = cartes.filter(c => carteIds.includes(c.id)).map(c => c.nom).join(', ');
    notifyLegacy(
      updated.size === 0
        ? 'Vous n’avez aucune fiche rattachée.'
        : `${mode === 'replace' ? 'Fiches déplacées' : 'Fiches rattachées'} : ${updated.size}.${noms ? ` Carte : ${noms}.` : ' Aucune carte.'}${echecs ? ` Échecs : ${echecs}.` : ''}`,
      updated.size === 0 ? 'error' : 'success',
    );
  };

  // ── Génération IA des fiches salle - une fiche par PLAT FINI de la carte ──
  // Un plat fini = une fiche salle. Les recettes liées à un plat alimentent
  // l'IA (ingrédients, étapes, allergènes) mais ne donnent pas chacune une
  // fiche. À défaut de plats sur la carte, on retombe sur les recettes servies.
  const genererFichesSalleIA = async () => {
    const existingByNom = new Set(fiches.map(f => (f.nom || '').trim().toLowerCase()));
    // Carte affichée : elle borne la génération ET rattache les fiches produites.
    // Sans ce rattachement, les fiches ne ressortent que dans l'onglet « Toutes ».
    const carteActive = activeCarteTab === ALL_TAB ? null : cartes.find(c => c.id === activeCarteTab);

    const recettesActives = (recettes || []).filter(r => r && r.statut !== 'archivée');
    const recetteById = new Map(recettesActives.map(r => [r.id, r]));
    const platsActifs = (plats || []).filter(p => p && p.actif !== false);
    const platsPortee = carteActive
      ? platsActifs.filter(p => (p.carteIds || []).includes(carteActive.id))
      : platsActifs;
    // Plats réellement exploitables : au moins une recette liée connue.
    const platsLies = platsPortee.filter(p => (p.recettes || []).some(pr => recetteById.has(pr.recetteId)));
    // Repli sur les recettes servies : uniquement depuis « Toutes ». Depuis
    // l'onglet d'une carte, ce repli générerait pour tout l'établissement.
    const useRecettesDirect = platsLies.length === 0 && !carteActive;

    if (carteActive && platsLies.length === 0) {
      notifyLegacy(
        `Aucun plat de « ${carteActive.nom} » n’a de recette associée. Reliez-les dans Cartes & Recettes.`,
        'warning',
      );
      return;
    }

    // Unités à transformer en fiche salle : plats finis, ou recettes servies
    // si la carte n'a pas de plats.
    const units = useRecettesDirect
      ? recettesActives
        .filter(r => estRecetteServie(r.categorie))
        .map(r => ({ nom: r.nom || 'Recette', categorie: r.categorie || 'Plats', recettes: [r], carteIds: [] }))
      : platsLies.map(p => ({
        nom: p.nom || 'Plat',
        categorie: p.categorie || 'Plats',
        recettes: (p.recettes || []).map(pr => recetteById.get(pr.recetteId)).filter(Boolean),
        // Depuis une carte : cette carte. Depuis « Toutes » : la fiche hérite
        // des cartes de son plat, elle atterrit donc dans les bons onglets.
        carteIds: carteActive ? [carteActive.id] : (p.carteIds || []),
      }));

    const targets = units.filter(u =>
      u.nom
      && !existingByNom.has(u.nom.trim().toLowerCase())
      && u.recettes.some(r => (r.ingredients || []).length > 0)
    );
    if (!targets.length) {
      notifyLegacy(carteActive
        ? `Tous les plats de « ${carteActive.nom} » ont déjà une fiche salle.`
        : 'Tous les plats ont déjà une fiche salle.', 'info');
      return;
    }
    const pourCarte = carteActive ? ` pour « ${carteActive.nom} »` : '';
    if (!confirmLegacy(targets.length > 1
      ? `Créer ${targets.length} fiches salle${pourCarte} ?\n\nJouanet rédige un brouillon par plat fini et le relie ${carteActive ? 'à cette carte' : 'aux cartes du plat'}. Relisez chaque fiche avant publication.`
      : `Créer une fiche salle${pourCarte} ?\n\nJouanet rédige le brouillon du plat fini et le relie ${carteActive ? 'à cette carte' : 'à ses cartes'}. Relisez-le avant publication.`
    )) return;
    bulkCancelRef.current = false;
    setBulkProgress({ done: 0, total: targets.length, created: 0 });
    let done = 0;
    let created = 0;
    try {
      const { generateFicheSalle } = await import('../../services/aiService.js');
      for (let i = 0; i < targets.length; i += 3) {
        if (bulkCancelRef.current) break;
        const batch = targets.slice(i, i + 3);
        const results = await Promise.allSettled(batch.map(async (u) => {
          const multi = u.recettes.length > 1;
          // Agrège les composants du plat pour donner le contexte à l'IA.
          const ingredients = u.recettes.flatMap(r => r.ingredients || []);
          const etapes = u.recettes.flatMap(r => (multi
            ? [`- ${r.nom} -`, ...((r.etapes) || [])]
            : (r.etapes || [])));
          // Les recettes portent parfois du texte libre hérité d'imports
          // (« aucun », « crustacés si écrevisse »). On ne recopie que des
          // allergènes du référentiel, et la précision part en info service
          // plutôt que d'être stockée comme un allergène de plus.
          const { ids: allergIds, nuances } = normalizeAllergenes(
            u.recettes.flatMap(r => r.allergenesIds || []),
          );
          const allergLabels = allergIds.map(labelAllergene);
          const platRecipe = { nom: u.nom, categorie: u.categorie, portions: '', ingredients, etapes };
          const ai = await generateFicheSalle(platRecipe, allergLabels);
          const infosService = [ai.infosService, nuances.length ? `Précisions allergènes : ${nuances.join(' ; ')}` : '']
            .filter(Boolean).join(' ');
          const fiche = {
            id: null,
            etablissementId: etabId,
            recetteId: u.recettes[0]?.id || null,
            nom: u.nom,
            categorie: FICHE_CATS.includes(u.categorie) ? u.categorie : 'Plats',
            statut: 'brouillon',
            descriptionService: ai.descriptionService,
            temperatureService: ai.temperatureService,
            dressageNotes: '',
            infosService,
            // Le temps de service se saisit : un temps proposé par la
            // rédaction ne s'affiche pas comme s'il avait été mesuré.
            tempsPreparation: '',
            allergenes: allergIds,
            accords: ai.accords,
            accordsGeneraux: ai.accordsGeneraux || [],
            modifiePar: user.id,
            modifie: todayStr,
          };
          if (legacySB) {
            const saved = await legacySB.db.upsertFicheSalle(fiche);
            // upsertFicheSalle n'écrit pas la jointure carte_fiches_salle : sans
            // ce second appel la fiche n'a aucune carte (cf. saveFiche).
            if (u.carteIds.length) await legacySB.db.setFicheCartes(saved.id, u.carteIds);
            return { ...saved, carteIds: u.carteIds };
          }
          return { ...fiche, carteIds: u.carteIds, id: 'fs-' + Date.now() + Math.round(Math.random() * 1e6) };
        }));
        results.forEach(res => {
          done += 1;
          if (res.status === 'fulfilled' && res.value) {
            created += 1;
            setFiches(prev => prev.some(x => x.id === res.value.id) ? prev : [...prev, res.value]);
          }
        });
        setBulkProgress({ done, total: targets.length, created });
      }
    } catch (err) {
      notifyLegacy('Génération interrompue. ' + messageErreur(err, 'fiches salle'), 'error');
    }
    setBulkProgress(null);
    notifyLegacy(
      `${bulkCancelRef.current ? 'Génération interrompue.' : 'Génération terminée.'} Fiches salle créées : ${created} sur ${done}.${carteActive ? ` Carte : ${carteActive.nom}.` : ''}`,
      created > 0 ? 'success' : 'info',
    );
  };

  // ── Détail fiche ──
  // Depuis la Caisse seulement ; le module lit la fiche dans son volet.
  if (lectureService && ecran === 'fiche' && selected) return <FicheDetail fiche={selected} photo={photoDeFicheSalle(selected, plats, recettes)} user={user} canEdit={canEdit} onBack={retourAccueil} onEdit={()=>openEdit(selected)} onDelete={()=>{ deleteFiche(selected.id); }} showForm={showForm} editFiche={editFiche} setEditFiche={setEditFiche} setShowForm={setShowForm} saveFiche={saveFiche} recettes={recettes} plats={plats} cartes={cartes} champs={champs} peutPublier={peutPublier} onPublier={publierFiche} boutons={boutons} jourBoutons={jourBoutons}/>;

  if (lectureService) return (
    <div className="service-fiches">
      {cartesService.length > 1 && (
        <CarteTabBar cartes={cartesService} activeId={carteService?.id || ALL_TAB}
          extraTabs={[{ id: ALL_TAB, label: 'Toutes les cartes' }]}
          onSelect={id => onCarteServiceChange(id === ALL_TAB ? null : id)} />
      )}
      <label className="service-recherche">
        <Search size={17} aria-hidden="true" />
        <input type="search" aria-label="Chercher une fiche salle" placeholder="Plat, ingrédient ou allergène…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      {catsPresentes.length > 1 && <div className="service-fiches-filtres">
        <SegmentedTabs size="sm" active={catFilterEff} onChange={setCatFilter}
          tabs={cats.map((c) => ({ id: c, label: c === 'Tous' ? 'Toutes' : c }))} titre="Catégories des fiches" />
      </div>}
      {!fichesLues ? <p className="service-etat" role="status">
        {statutLecture === 'error' ? 'Les fiches ne sont pas disponibles pour le moment.' : 'Nous chargeons les fiches…'}
        {statutLecture === 'error' && <Btn onClick={reessayerLecture}>Réessayer</Btn>}
      </p> : <>
        {statutLecture === 'error' && <BandeauNonActualise onRetry={relireFiches} />}
        {!filtered.length && <p className="service-etat">{fichesVues.length ? 'Nous n’avons trouvé aucune fiche qui corresponde à vos critères.' : 'Vous n’avez accès à aucune fiche salle pour cet établissement.'}</p>}
        {grouperParCategorie(filtered).map(([categorie, items]) => (
          <section className="service-fiches-groupe" key={categorie}>
            <h2>{categorie}<span>{items.length}</span></h2>
            <ul className="service-liste">
              {items.map((f) => {
                const allergenes = champs.allergenes ? allergenesDeFicheSalle(f, plats, recettes).map(labelAllergene) : [];
                return <li key={f.id}><button type="button" ref={f.id === ficheQuitteeRef.current ? carteQuitteeRef : undefined} onClick={() => ouvrirFiche(f)}>
                  <span className="service-ligne-contenu">
                    <strong data-no-translate="">{f.nom}</strong>
                    {allergenes.length > 0 && <small>{allergenes.join(', ')}</small>}
                  </span>
                  {f.statut === 'brouillon' && <span className="service-pastille">Brouillon</span>}
                  <ChevronRight size={17} aria-hidden="true" />
                </button></li>;
              })}
            </ul>
          </section>
        ))}
      </>}
    </div>
  );

  // ── Le module : la carte en colonnes, la fiche du plat choisi à droite ──
  // La fiche reste ouverte pendant une recherche ; changer de carte la referme.
  const groupes = grouperParCategorie(filtered);
  const lue = avecVolet ? fichesCarte.find(f => f.id === selected?.id) || null : null;
  // Les cases du damier trient la liste : à droite au repos, ou ouvert par son
  // bouton quand la fiche prend tout l'écran.
  const trie = avecVolet ? allergenesChoisis.length > 0 : damier;
  const basculerAllergene = (id) => setAllergenesChoisis((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  // Au téléphone, la fiche ouverte reste lisible même si une relecture la
  // sort de la liste.
  const ficheSeule = !avecVolet && ecran === 'fiche' && selected ? (fiches.find(f => f.id === selected.id) || selected) : null;
  const allergenesDe = (f) => (champs.allergenes ? allergenesDeFicheSalle(f, plats, recettes) : []);
  // Les fiches par catégorie, dans l'ordre de service. En sélection, toucher
  // une ligne la coche au lieu de l'ouvrir.
  const colonnes = (
    <ColonnesFiches
      groupes={groupes}
      titres={!telephone || catVue === 'Tous'}
      largeur={largeurListe}
      hauteur={(f, piste) => hauteurLigne({ nom: f.nom, detail: longueurAllergenes(allergenesDe(f)) }, piste)}
    >
      {(f) => (
        <LigneFiche
          key={f.id}
          refLigne={f.id === ficheQuitteeRef.current ? carteQuitteeRef : undefined}
          nom={f.nom}
          precisions={<>
            <TexteAllergenes ids={allergenesDe(f)} />
            {f.statut === 'brouillon' && <span className="cf-detail cf-marque">Brouillon</span>}
          </>}
          onOuvrir={() => ouvrirFiche(f)}
          onApproche={() => { const photo = photoDeFicheSalle(f, plats, recettes); if (photo) new Image().src = photo; }}
          choisie={avecVolet ? f.id === lue?.id : null}
          selection={sel.active ? { coche: sel.isSelected(f.id), onBasculer: () => sel.toggle(f.id) } : null}
        />
      )}
    </ColonnesFiches>
  );
  const volet = (f, onRetour = null) => (
    <VoletFiche
      key={f.id}
      fiche={f}
      photo={photoDeFicheSalle(f, plats, recettes)}
      allergenes={allergenesDe(f)}
      enCause={trie ? allergenesEnCause(allergenesDe(f), allergenesChoisis) : []}
      champs={champs}
      plats={plats}
      boutons={boutons}
      jourBoutons={jourBoutons}
      canEdit={canEdit}
      peutPublier={peutPublier}
      publicationEnCours={publication === f.id}
      onPublier={() => publierFiche(f)}
      onModifier={() => openEdit(f)}
      onSupprimer={() => deleteFiche(f.id)}
      onRetour={onRetour}
      retour={avecVolet ? (champs.allergenes ? 'Allergènes' : 'Fermer') : damier ? 'Allergènes' : categorieDuPlat(f)}
      seule={!avecVolet}
    />
  );
  const sectionsAjouter = canEdit ? [{ titre: telephone ? 'Ajouter' : undefined, items: [
    { titre: 'Nouvelle fiche', onClick: () => openEdit(null) },
    { titre: 'Depuis une recette', detail: 'Nom, catégorie et allergènes repris de la recette.', onClick: () => setDepuisRecette(true) },
    isConsultant && !bulkProgress && { titre: 'Générer les fiches', detail: 'Une fiche par plat de la carte, à relire ensuite.', onClick: genererFichesSalleIA },
  ] }] : [];
  const sectionsGerer = [
    canEdit && fiches.length > 0 && { titre: 'Fiches', items: [
      { titre: 'Sélectionner plusieurs fiches', detail: 'Suppression ou attribution à une carte', onClick: sel.enter },
    ] },
    canManageCartes && { titre: 'Cartes', items: [
      { titre: 'Ajouter une carte', detail: 'Nouvelle carte vide', onClick: () => barreCartesRef.current?.creer() },
      carteActive && {
        titre: 'Modifier la carte',
        detail: <><span data-no-translate="">{String(carteActive.nom ?? '').trim() || '?'}</span><span> : nom, dates, archiver, supprimer</span></>,
        onClick: () => barreCartesRef.current?.modifier(carteActive),
      },
      archivedCartes.length > 0 && {
        titre: 'Archives',
        detail: <><span data-no-translate="">{archivedCartes.length}</span> <span>{archivedCartes.length > 1 ? 'cartes archivées, à restaurer' : 'carte archivée, à restaurer'}</span></>,
        onClick: () => barreCartesRef.current?.archives(),
      },
    ] },
    peutRegler && { titre: 'Réglages', items: [
      { titre: 'Régler', detail: 'Validation, brouillons, champs visibles en salle', onClick: () => ouvrirCompte('fiches_salle') },
    ] },
  ].filter(Boolean);

  return (
    <div style={avecVolet ? { ...fss.page, height: '100%' } : fss.page}>
      <div className="cf-page" ref={pageRef} data-volet={avecVolet ? '' : undefined} data-telephone={telephone ? '' : undefined} onClickCapture={retenirGeste}>
        {ficheSeule ? volet(ficheSeule, fermerFiche) : (
          <>
            {damierSeul ? (
              <header className="cf-tete">
                <h2 className="al-titre cf-tete-nom" id="al-titre">Allergènes</h2>
                <button type="button" className="cf-bouton" onClick={fermerDamier}>Fermer</button>
              </header>
            ) : <TeteFiches
              nomImprime={carteActive?.nom || 'Toutes les cartes'}
              choix={(
                <CarteTabBar
                  cartes={cartes}
                  activeId={activeCarteTab}
                  onSelect={setActiveCarteTab}
                  extraTabs={[{ id: ALL_TAB, label: 'Toutes les cartes' }]}
                  canManage={canManageCartes}
                  onAddCarte={addCarte}
                  onRenameCarte={renameCarte}
                  onDeleteCarte={deleteCarte}
                  archivedCartes={archivedCartes}
                  onArchiveCarte={archiveCarte}
                  commandesRef={barreCartesRef}
                />
              )}
            >
              {catsPresentes.length > 1 && (telephone ? !matchFiche.active && (
                <RangeeChoix
                  nom="Catégories"
                  items={catsPresentes.map(c => ({ id: c, label: c, nombre: fichesCarte.filter(f => categorieDuPlat(f) === c).length }))}
                  choisi={catVue}
                  onChoisir={setCatFilter}
                />
              ) : (
                <PiluleDeroulante
                  className="cf-filtre"
                  titre="Catégories"
                  valeur={catFilterEff}
                  onChange={setCatFilter}
                  options={cats.map(c => ({ id: c, label: c === 'Tous' ? 'Tout' : c }))}
                />
              ))}
              <RechercheFiches value={search} onChange={setSearch} placeholder="Chercher un plat" repliable={telephone} />
              {champs.allergenes && !avecVolet && !sel.active && fichesVues.length > 0 && (
                <button type="button" data-tuto={telephone ? 'fiches-allergenes' : undefined} className="cf-bouton no-print" aria-pressed={telephone ? undefined : damier} onClick={() => (damier ? fermerDamier() : setDamier(true))}>Allergènes</button>
              )}
              {/* Au téléphone, « Ajouter » et « Gérer » tiennent dans un menu. */}
              {!sel.active && telephone && (ouvrirTutoriel || sectionsAjouter.length + sectionsGerer.length > 0) && (
                <BoutonActions
                  id="fiches-gerer"
                  className="cf-bouton cf-bouton--points no-print"
                  ariaLabel="Gérer"
                  label={<MoreHorizontal size={22} strokeWidth={2} aria-hidden="true" />}
                  titre="Gérer les fiches salle"
                  sections={[...sectionsAjouter, ...sectionsGerer, { items: [ouvrirTutoriel && { titre: 'Tutoriel de cet écran', onClick: ouvrirTutoriel }] }]}
                />
              )}
              {!sel.active && !telephone && canEdit && (
                <BoutonActions
                  id="fiches-ajouter"
                  className="cf-bouton cf-bouton--fort no-print"
                  label="Ajouter"
                  titre="Ajouter"
                  sections={sectionsAjouter}
                />
              )}
              {!sel.active && !telephone && sectionsGerer.length > 0 && (
                <BoutonActions
                  id="fiches-gerer"
                  className="cf-bouton no-print"
                  label="Gérer"
                  titre="Gérer les fiches salle"
                  sections={sectionsGerer}
                />
              )}
            </TeteFiches>}

            <div className="fs-ecran">
              <div className="fs-liste" ref={listeRef}>
                {/* Barre de sélection multiple */}
                {canEdit && sel.active && (
                  <div className="cf-marge">
                    <SelectionToolbar
                      count={sel.count}
                      total={filtered.length}
                      allSelected={sel.count > 0 && sel.count === filtered.length}
                      onToggleAll={() => (sel.count === filtered.length ? sel.clear() : sel.selectAll(filtered.map(f => f.id)))}
                      onDelete={bulkDeleteFiches}
                      onCancel={sel.exit}
                      busy={selBusy}
                    >
                      {cartes.length > 0 && (
                        <Btn small variant="primary" onClick={() => setShowBulkCartes(true)} disabled={sel.count === 0 || selBusy}>
                          Attribuer à une carte ({sel.count})
                        </Btn>
                      )}
                    </SelectionToolbar>
                  </div>
                )}

                {/* Plan 15, lot 5 : les brouillons à valider, publiés en un geste. */}
                {brouillonsAValider.length > 0 && !sel.active && !damierSeul && (
                  <BandeauFiches titre={brouillonsAValider.length > 1 ? 'Fiches à valider' : 'Fiche à valider'} nombre={brouillonsAValider.length}>
                    {(tousBrouillons ? brouillonsAValider : brouillonsAValider.slice(0, 4)).map(f => (
                      <li key={f.id} className="cf-ligne" data-fiche-a-valider="">
                        <button type="button" className="cf-lien" onClick={() => ouvrirFiche(f)}>{f.nom}</button>
                        <button type="button" className="cf-ligne-bouton" onClick={() => publierFiche(f)} disabled={Boolean(publication)}>
                          {publication === f.id ? 'Publication…' : 'Publier'}
                        </button>
                      </li>
                    ))}
                    {brouillonsAValider.length > 4 && (
                      <li className="cf-ligne">
                        <button type="button" className="cf-lien" onClick={() => setTousBrouillons(v => !v)}>
                          {tousBrouillons ? <span>Réduire</span> : <><span>Voir les</span>{' '}<span data-no-translate="">{brouillonsAValider.length - 4}</span>{' '}<span>autres</span></>}
                        </button>
                      </li>
                    )}
                  </BandeauFiches>
                )}

                {!fichesLues ? (
                  // Lecture en cours ou en échec : jamais annoncée comme une liste vide.
                  <div className="fv-etat" role="status">
                    <p className="fv-etat-titre">{statutLecture === 'error' ? 'Les fiches ne sont pas disponibles pour le moment.' : 'Nous chargeons les fiches…'}</p>
                    {statutLecture === 'error' && (
                      <>
                        <p className="fv-etat-texte">
                          {online
                            ? 'Connexion interrompue. Nouvel essai en cours.'
                            : 'Vous retrouverez vos fiches au retour de la connexion.'}
                        </p>
                        <button type="button" className="fv-action" onClick={reessayerLecture}>Réessayer</button>
                      </>
                    )}
                  </div>
                ) : (
                  <>
                    {statutLecture === 'error' && <div className="cf-marge"><BandeauNonActualise onRetry={relireFiches} /></div>}
                    {fichesVues.length === 0 ? (
                      <div className="fv-etat">
                        <p className="fv-etat-titre">Vous n’avez aucune fiche salle pour le moment.</p>
                        {canEdit && <p className="fv-etat-texte">Touchez « Ajouter », puis « Nouvelle fiche ».</p>}
                      </div>
                    ) : filtered.length === 0 ? (
                      <div className="fv-etat">
                        <p className="fv-etat-texte">Nous n’avons trouvé aucune fiche qui corresponde à vos critères.</p>
                      </div>
                    ) : avecVolet && trie && !sel.active ? (
                      <div className="al">
                        <TriAllergenes fiches={filtered} allergenesDe={allergenesDe} choisis={allergenesChoisis} lueId={lue?.id} onOuvrir={ouvrirFiche} refDe={() => undefined} />
                      </div>
                    ) : damier && !avecVolet && !sel.active ? (
                      <DamierAllergenes
                        fiches={filtered}
                        allergenesDe={allergenesDe}
                        choisis={allergenesChoisis}
                        onChoisir={basculerAllergene}
                        onOuvrir={ouvrirFiche}
                        refDe={(f) => (f.id === ficheQuitteeRef.current ? carteQuitteeRef : undefined)}
                        plis={telephone ? plis : null}
                        onPlis={setPlis}
                      >
                        {colonnes}
                      </DamierAllergenes>
                    ) : colonnes}
                  </>
                )}
              </div>
              {avecVolet && fichesVues.length > 0 && (
                <aside className="fs-volet" aria-label={lue ? 'Fiche du plat choisi' : 'Allergènes'}>
                  {lue ? volet(lue, fermerFiche) : champs.allergenes ? (
                    <div className="fs-repos" data-allergenes="">
                      <div className="fs-repos-tete">
                        <h2 className="al-titre" id="al-titre">Allergènes</h2>
                        {allergenesChoisis.length > 0 && <button type="button" className="cf-bouton" onClick={() => setAllergenesChoisis([])}>Effacer</button>}
                      </div>
                      <CasesAllergenes choisis={allergenesChoisis} onChoisir={basculerAllergene} />
                    </div>
                  ) : <p className="fs-repos fs-repos--texte">Touchez un plat pour lire sa fiche.</p>}
                </aside>
              )}
            </div>
          </>
        )}
      </div>

      {/* Depuis une recette (plan 15, lot 5) */}
      {depuisRecette && (
        <Fenetre id="fiches-depuis-recette" titre="Nouvelle fiche depuis une recette" sousTitre="Les plats qui n’ont pas encore de fiche salle." onClose={() => { setDepuisRecette(false); setFiltreRecette(''); }} largeur={480}>
          <input
            style={fss.fInput}
            value={filtreRecette}
            onChange={e => setFiltreRecette(e.target.value)}
            placeholder="Chercher un plat"
            aria-label="Chercher un plat"
          />
          <div style={fss.listeRecettes}>
            {platsSansFiche.length === 0 && <p style={fss.vide}>Tous les plats ont déjà une fiche salle.</p>}
            {platsSansFiche.map(u => (
              <button key={u.cle} type="button" style={fss.ligneRecette} onClick={() => creerDepuis(u)}>
                <span style={{ flex: 1, minWidth: 0 }}>{u.nom}</span>
                <span style={fss.ligneRecetteCat}>{u.categorie}</span>
              </button>
            ))}
          </div>
        </Fenetre>
      )}

      {/* Progression de la génération IA des fiches salle */}
      {bulkProgress && (
        <div className="no-print" style={{position:'fixed',inset:0,zIndex:9000,background:'rgba(20,16,12,0.55)',display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <div role="dialog" aria-modal="true" aria-label="Génération des fiches salle" style={{...fen.cadre,width:'min(420px,94vw)',padding:22}}>
            <div style={fen.titre}>Génération des fiches salle</div>
            <div style={fen.sousTitre}>
              <span data-no-translate="">{bulkProgress.done} / {bulkProgress.total}</span> <span>{bulkProgress.total > 1 ? 'plats' : 'plat'}</span>, <span data-no-translate="">{bulkProgress.created}</span> <span>{bulkProgress.created > 1 ? 'fiches créées' : 'fiche créée'}</span>
            </div>
            <div style={{height:8,background:'var(--piste)',borderRadius: 'var(--r-rond)',margin:'16px 0 8px',overflow:'hidden'}}>
              <div style={{height:'100%',width:`${bulkProgress.total?(bulkProgress.done/bulkProgress.total)*100:0}%`,background:'var(--accent)',transition:'width var(--mvt-2)'}}/>
            </div>
            <div style={{display:'flex',justifyContent:'flex-end'}}>
              <Btn variant="danger" onClick={()=>{bulkCancelRef.current=true;}}>Annuler</Btn>
            </div>
          </div>
        </div>
      )}

      {showForm && <FicheFormModal fiche={editFiche} setFiche={setEditFiche} onSave={saveFiche} onClose={()=>setShowForm(false)} recettes={recettes} plats={plats} cartes={cartes} peutPublier={peutPublier}/>}
      {showBulkCartes && (
        <BulkCartesModal
          cartes={cartes}
          count={sel.count}
          busy={selBusy}
          onApply={bulkAssignCartes}
          onClose={()=>setShowBulkCartes(false)}
        />
      )}
    </div>
  );
};

// ── Détail d'une fiche ──
const FicheDetail = ({ fiche, photo = null, canEdit, onBack, onEdit, onDelete, showForm, editFiche, setEditFiche, setShowForm, saveFiche, recettes = [], plats = [], cartes = [], champs = { temps: true, accords: true, allergenes: true }, peutPublier = true, onPublier = null, boutons = {}, jourBoutons = '' }) => {
  // La fiche s'ouvre en haut de page (Retour, nom du plat), pas au défilement
  // laissé par la grille : ouverte depuis le bas de la grille, elle cachait
  // Retour.
  const hautRef = React.useRef(null);
  React.useLayoutEffect(() => {
    for (let el = hautRef.current?.parentElement; el; el = el.parentElement) if (el.scrollTop > 0) el.scrollTop = 0;
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }, [fiche.id]);

  // Température et temps écrits une seule fois, ici, en toutes lettres : la
  // génération les rédige en phrases (« Chaud, assiette chaude. Servir dans
  // les 2 minutes »), trop longues pour une ligne posée sur la photo.
  const auService = [
    fiche.temperatureService && ['Température de service', fiche.temperatureService],
    champs.temps && fiche.tempsPreparation && ['Temps de préparation', fiche.tempsPreparation],
    fiche.dressageNotes && ['Notes de dressage / service', fiche.dressageNotes],
  ].filter(Boolean);

  // Ordre de lecture du serveur : le plat (héros), ce qu'on en dit au client
  // (description en accroche, au service), ce qu'il faut savoir avant de le
  // proposer (allergènes, info service), puis les accords. Au téléphone,
  // allergènes et info service passent en premier (fiches.css).
  // Le formulaire reste hors de la racine .fv (conteneur de requête) : sa
  // fenêtre fixe se cale sur l'écran, pas sur la fiche.
  return (
    <div ref={hautRef} style={fss.detailRoot}>
      <div style={fss.detailBarre}>
        <Btn variant="ghost" onClick={onBack} style={fss.retourBtn}>
          <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Retour</span>
        </Btn>
        {canEdit && (
          <div style={{display:'flex',gap:8,flexShrink:0,marginLeft:'auto'}}>
            {/* Plan 15, lot 5 : un brouillon se publie en un geste. */}
            {fiche.statut === 'brouillon' && peutPublier && onPublier && (
              <Btn variant="primary" onClick={() => onPublier(fiche)} style={{ minHeight: 44 }}>Publier la fiche</Btn>
            )}
            <Btn onClick={onEdit}>Modifier</Btn>
            <Btn variant="danger" onClick={onDelete}>Supprimer</Btn>
          </div>
        )}
      </div>

      <div className="fv fv-fiche">
        <header className="fv-heros" data-heros="">
          <PhotoFiche src={photo} categorie={fiche.categorie} nom={fiche.nom} variante="heros" />
          <span className="fv-voile" aria-hidden="true" />
          {fiche.statut === 'brouillon' && <span className="fv-pastille">Brouillon</span>}
          <div className="fv-heros-texte">
            {fiche.categorie && <p className="fv-heros-cat">{fiche.categorie}</p>}
            <h2 className="fv-heros-titre">{fiche.nom}</h2>
          </div>
        </header>

        <div className="fv-fiche-cols fv-fiche-cols--salle">
          <div className="fv-col fv-col-a">
            {fiche.descriptionService && <p className="fv-accroche">{fiche.descriptionService}</p>}
            {auService.length > 0 && (
              <section className="fv-bloc">
                <h3 className="fv-titre-section">Au service</h3>
                <dl className="fv-infos">
                  {auService.map(([libelle, valeur]) => (
                    <div key={libelle}>
                      <dt>{libelle}</dt>
                      <dd>{valeur}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </div>
          <div className="fv-col fv-col-b">
            {champs.allergenes && <AllergenesFiche ids={allergenesDeFicheSalle(fiche, plats, recettes)} variante="bandeau" />}
            {fiche.infosService && (
              <div style={{...encadreStyle('alerte'),fontSize: 'var(--t2)',lineHeight:1.5}}>
                <strong style={encadreTitreStyle('alerte')}>Info service :</strong> {fiche.infosService}
              </div>
            )}
          </div>
        </div>

        {champs.accords && <AccordsFiche fiche={fiche} plats={plats} boutons={boutons} jourBoutons={jourBoutons} canEdit={canEdit} />}

        {fiche.modifie && (
          <p className="fv-pied">Modifiée le <span data-no-translate="">{dateSuisse(fiche.modifie)}</span></p>
        )}
      </div>

      {showForm && <FicheFormModal fiche={editFiche} setFiche={setEditFiche} onSave={saveFiche} onClose={()=>setShowForm(false)} recettes={recettes} plats={plats} cartes={cartes} peutPublier={peutPublier}/>}
    </div>
  );
};

// ── Formulaire création/édition ──
const FicheFormModal = ({ fiche, setFiche, onSave, onClose, recettes = [], plats = [], cartes = [], peutPublier = true }) => {
  const toggleAllerg = (a) => setFiche(f=>({...f,allergenes:(f.allergenes || []).includes(a)?f.allergenes.filter(x=>x!==a):[...f.allergenes,a]}));
  // Valeurs hors référentiel (texte libre d'un ancien import) : sans puce
  // dédiée elles n'ont aucun bouton et survivent à chaque enregistrement.
  const { inconnus } = partitionAllergenes(fiche?.allergenes);
  const retirerInconnu = (v) => setFiche(f => ({ ...f, allergenes: (f.allergenes || []).filter(x => x !== v) }));
  // Reprend l'allergène réellement déclaré par la valeur libre et la retire.
  const corrigerInconnu = (v) => setFiche(f => {
    const { ids } = normalizeAllergenes([v]);
    const restant = (f.allergenes || []).filter(x => x !== v);
    return { ...f, allergenes: [...new Set([...restant, ...ids])] };
  });
  const addAccord = (type) => setFiche(f=>({...f,accords:[...(f.accords||[]),{type,nom:'',region:'',alternative:'',notes:''}]}));
  const updateAccord = (i,field,val) => setFiche(f=>({...f,accords:(f.accords || []).map((a,idx)=>idx===i?{...a,[field]:val}:a)}));
  const removeAccord = (i) => { setChoixOuvert(null); setFiche(f=>({...f,accords:f.accords.filter((_,idx)=>idx!==i)})); };
  // Lot 15 du panel : choisir l'accord dans les boissons de la maison. La
  // liste se déplie dans le bloc de l'accord (aucune fenêtre par-dessus le
  // formulaire) ; un seul bloc ouvert à la fois.
  const boissons = React.useMemo(() => boissonsDeLaMaison(plats, cartes), [plats, cartes]);
  const [choixOuvert, setChoixOuvert] = React.useState(null);
  const [rechercheBoisson, setRechercheBoisson] = React.useState('');
  const basculerChoix = (i) => { setRechercheBoisson(''); setChoixOuvert(o => (o === i ? null : i)); };
  const choisirBoisson = (i, b) => {
    setFiche(f => ({ ...f, accords: (f.accords || []).map((a, idx) => (idx === i ? lierAccord(a, b) : a)) }));
    setChoixOuvert(null);
  };
  const delier = (i) => setFiche(f => ({ ...f, accords: (f.accords || []).map((a, idx) => (idx === i ? delierAccord({ ...a, nom: nomDeBoisson(a) }) : a)) }));
  // Nom affiché d'un accord relié : le nom actuel de la boisson (comme le
  // détail), le nom gardé si le plat n'est pas lu.
  const nomDeBoisson = (a) => (plats || []).find(p => p && p.id === a.platId)?.nom || a.nom;
  const boissonsTrouvees = React.useMemo(() => {
    const trouve = makeSearchMatcher(rechercheBoisson);
    const groupes = [];
    boissons.filter(b => trouve(b.nom, b.carteNom)).forEach(b => {
      const dernier = groupes[groupes.length - 1];
      if (dernier && dernier.carteNom === b.carteNom) dernier.items.push(b);
      else groupes.push({ carteNom: b.carteNom, items: [b] });
    });
    return groupes;
  }, [boissons, rechercheBoisson]);

  // Importer allergènes depuis une recette liée
  const importFromRecette = (recetteId) => {
    if (!recetteId) return;
    const rec = recettes.find(r => r.id === recetteId);
    if (!rec) return;
    // La recette peut porter du texte libre hérité d'un import : on importe
    // les allergènes normalisés, la précision éventuelle va en info service.
    const { ids, nuances } = normalizeAllergenes(rec.allergenesIds || []);
    const currentAllergs = fiche?.allergenes || [];
    const newAllergs = [...new Set([...currentAllergs, ...ids])];
    setFiche(f => ({
      ...f,
      recetteId,
      allergenes: newAllergs,
      infosService: [f.infosService, nuances.length ? `Précisions allergènes : ${nuances.join(' ; ')}` : '']
        .filter(Boolean).join(' '),
      // Pré-remplir la description si vide
      descriptionService: f.descriptionService || rec.nom,
    }));
  };

  // Au bout de la page : le module est isolé, sa fenêtre passerait sous la barre du haut.
  return (
    <Portail><div className="modal-full-overlay" style={fss.overlay} onClick={onClose}>
      <div className="modal-full" style={{...fss.modal,width:620}} onClick={e=>e.stopPropagation()}>
        <div style={fss.modalHeader}>
          <div style={fss.modalTitle}>{fiche?.id?.startsWith('fs') && fiche?.nom?'Modifier la fiche':'Nouvelle fiche salle'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fss.closeBtn} onClick={onClose}>×</button>
        </div>
        <div style={fss.modalBody}>
          <div style={{display:'flex',flexDirection:'column',gap:16}}>
            <div className="fs-form-tete">
              <div style={fss.field}><label style={fss.fLabel}>Nom du plat *</label><input style={fss.fInput} value={fiche?.nom||''} onChange={e=>setFiche(f=>({...f,nom:e.target.value}))}/></div>
              <div style={fss.field}><label style={fss.fLabel}>Catégorie</label>
                <select style={fss.fInput} value={fiche?.categorie||'Plats'} onChange={e=>setFiche(f=>({...f,categorie:e.target.value}))}>
                  {['Entrées','Plats','Desserts','Fromages','Boissons'].map(c=><option key={c}>{c}</option>)}
                </select>
              </div>
              <div style={fss.field}><label style={fss.fLabel}>Statut</label>
                <select style={fss.fInput} value={peutPublier ? (fiche?.statut||'active') : (fiche?.statut === 'active' ? 'active' : 'brouillon')} disabled={!peutPublier} onChange={e=>setFiche(f=>({...f,statut:e.target.value}))}>
                  <option value="active">Active</option><option value="brouillon">Brouillon</option>
                </select>
                {!peutPublier && <span style={{fontSize:'var(--t1)',color:'var(--text2)',lineHeight:1.4}}>Une personne qui valide les fiches la publie ensuite.</span>}
              </div>
            </div>
            {/* Attribution : cartes (menus) où figure cette fiche. Placé haut
                dans le formulaire, c'est ce qui décide de l'onglet où la fiche
                apparaît ; enterré en bas, il passait inaperçu. */}
            <div style={fss.field}>
              <label style={fss.fLabel}>
                Attribution aux cartes
                {(fiche?.carteIds || []).length === 0 && (
                  <span style={{ marginLeft: 8, color: 'var(--warning-text)', fontWeight: 'var(--g3)', textTransform: 'none', letterSpacing: 0 }}>
                    aucune carte, la fiche ne sortira que dans « Toutes »
                  </span>
                )}
              </label>
              {cartes.length === 0 ? (
                <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', fontStyle: 'italic' }}>
                  Vous n’avez pas encore de carte. Vous pouvez en créer une dans « Cartes & Recettes ».
                </div>
              ) : (
                <div className="cases">
                  {cartes.map(c => {
                    const checked = (fiche?.carteIds || []).includes(c.id);
                    return (
                      <label key={c.id}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setFiche(f => {
                            const cur = f.carteIds || [];
                            return { ...f, carteIds: checked ? cur.filter(id => id !== c.id) : [...cur, c.id] };
                          })}
                        />
                        <span data-no-translate="">{c.nom}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={fss.field}><label style={fss.fLabel}>Description pour l’équipe salle *</label><textarea style={{...fss.fInput,minHeight:80,resize:'vertical'}} value={fiche?.descriptionService||''} onChange={e=>setFiche(f=>({...f,descriptionService:e.target.value}))}/></div>
            <div className="fs-form-deux">
              <div style={fss.field}><label style={fss.fLabel}>Température de service</label><input style={fss.fInput} placeholder="ex. Chaud, servir immédiatement" value={fiche?.temperatureService||''} onChange={e=>setFiche(f=>({...f,temperatureService:e.target.value}))}/></div>
              <div style={fss.field}><label style={fss.fLabel}>Temps préparation</label><input style={fss.fInput} placeholder="ex. 12 min" value={fiche?.tempsPreparation||''} onChange={e=>setFiche(f=>({...f,tempsPreparation:e.target.value}))}/></div>
            </div>
            <div style={fss.field}><label style={fss.fLabel}>Notes de dressage / service en salle</label><textarea style={{...fss.fInput,minHeight:56,resize:'vertical'}} placeholder="À compléter manuellement" value={fiche?.dressageNotes||''} onChange={e=>setFiche(f=>({...f,dressageNotes:e.target.value}))}/></div>
            <div style={fss.field}><label style={fss.fLabel}>Info service (allergies, restrictions…)</label><textarea style={{...fss.fInput,minHeight:56,resize:'vertical'}} value={fiche?.infosService||''} onChange={e=>setFiche(f=>({...f,infosService:e.target.value}))}/></div>

            {/* Lien recette → import allergènes automatique */}
            {recettes.length > 0 && (
              <div style={fss.field}>
                <label style={fss.fLabel}>Recette liée (import allergènes automatique)</label>
                <select
                  style={fss.fInput}
                  value={fiche?.recetteId || ''}
                  onChange={e => importFromRecette(e.target.value)}
                >
                  <option value="">Sélectionner une recette (optionnel)</option>
                  {/* Les recettes archivées sont masquées, sauf celle déjà liée (select contrôlé). */}
                  {recettes.filter(r => r.statut !== 'archivée' || r.id === fiche?.recetteId).map(r => <option key={r.id} value={r.id}>{r.nom}</option>)}
                </select>
                {fiche?.recetteId && (
                  <div style={{ fontSize: 'var(--t1)', color: 'var(--success-text)', marginTop: 4, fontWeight: 'var(--g2)' }}>
                    Allergènes importés depuis la recette
                  </div>
                )}
              </div>
            )}

            {/* Allergènes : le damier commun, une case par allergène. */}
            <div style={fss.field}>
              <h3 style={fen.rubrique}><Compte titre="Allergènes" n={(fiche?.allergenes || []).length || ''} /></h3>
              <ChoixAllergenes choisis={fiche?.allergenes} onBasculer={toggleAllerg} />
              {inconnus.length > 0 && (
                <div style={{marginTop:10,...encadreStyle('alerte')}}>
                  <div style={{fontSize: 'var(--t1)',...encadreTitreStyle('alerte'),marginBottom:6}}>
                    {inconnus.length > 1 ? `${inconnus.length} valeurs hors liste (import ancien), à convertir ou à retirer` : `${inconnus.length} valeur hors liste (import ancien), à convertir ou à retirer`}
                  </div>
                  {inconnus.map(v=>{
                    const { ids } = normalizeAllergenes([v]);
                    return (
                      <div key={v} style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'0 18px'}}>
                        <span style={{flex:'1 1 140px',minWidth:0,color:'var(--text)',overflowWrap:'anywhere'}}>{v}</span>
                        {ids.length > 0 && (
                          <Btn onClick={()=>corrigerInconnu(v)}><span>Remplacer par {ids.map(labelAllergene).join(', ')}</span></Btn>
                        )}
                        <Btn onClick={()=>retirerInconnu(v)} aria-label={`Retirer ${v}`}>Retirer</Btn>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Accords */}
            <div style={fss.field}>
              <h3 style={fen.rubrique}>Accords mets &amp; boissons</h3>
              {/* Cinq familles : la rangée passe à la ligne plutôt que de forcer
                  un défilement horizontal dans la fenêtre. */}
              <div className="mots" role="group" aria-label="Ajouter un accord" style={{ marginBottom: 6 }}>
                {ACCORD_TYPES.map(t=>(
                  <button key={t.id} type="button" onClick={()=>addAccord(t.id)}><Plus size={16} strokeWidth={2} aria-hidden="true" /><span>{t.label}</span></button>
                ))}
              </div>
              {(fiche?.accords||[]).map((a,i)=>(
                <div key={i} style={fss.accord}>
                  <div style={{display:'grid',gridTemplateColumns:'auto 1fr 110px 44px',gap:8,alignItems:'center'}}>
                    <span style={{fontSize: 'var(--t2)',fontWeight:'var(--g3)',color:'var(--text)'}}>{accordLabel(a.type)}</span>
                    {typeof a.platId === 'string' && a.platId ? (
                      <span style={fss.accordLieNom} data-no-translate="">{nomDeBoisson(a)}</span>
                    ) : (
                      <input style={fss.fInput} placeholder="Nom (référence précise)" value={a.nom} onChange={e=>updateAccord(i,'nom',e.target.value)}/>
                    )}
                    <input style={fss.fInput} placeholder="Région" value={a.region} onChange={e=>updateAccord(i,'region',e.target.value)}/>
                    <button type="button" className="ui-fermer" style={{...fen.fermer,marginTop:0}} onClick={()=>removeAccord(i)} aria-label="Retirer l’accord">×</button>
                  </div>
                  <div style={{display:'grid',gridTemplateColumns:'130px 1fr 1fr',gap:8,marginTop:6}}>
                    {/* Changer de famille sans devoir supprimer puis recréer. */}
                    <select style={fss.fInput} value={ACCORD_TYPE_IDS.includes(a.type)?a.type:'vin'} onChange={e=>updateAccord(i,'type',e.target.value)}>
                      {ACCORD_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                    <input style={fss.fInput} placeholder="Type général (ex. Vin blanc sec)" value={a.alternative||''} onChange={e=>updateAccord(i,'alternative',e.target.value)}/>
                    <input style={fss.fInput} placeholder="Notes d’accord" value={a.notes} onChange={e=>updateAccord(i,'notes',e.target.value)}/>
                  </div>
                  {(boissons.length > 0 || (typeof a.platId === 'string' && a.platId)) && (
                    <div style={{marginTop:6}}>
                      <div style={fss.choixBoutons}>
                        {boissons.length > 0 && <Btn aria-expanded={choixOuvert === i} onClick={() => basculerChoix(i)}>Choisir dans la carte</Btn>}
                        {typeof a.platId === 'string' && a.platId && <Btn onClick={() => delier(i)}>Délier</Btn>}
                      </div>
                      {choixOuvert === i && (
                        <div style={fss.choixZone}>
                          <input style={fss.fInput} type="search" placeholder="Rechercher" value={rechercheBoisson} onChange={e => setRechercheBoisson(e.target.value)} />
                          <div style={fss.choixListe}>
                            {boissonsTrouvees.length === 0 && <p style={fss.choixVide}>Nous n’avons trouvé aucune boisson correspondant à votre recherche.</p>}
                            {boissonsTrouvees.map(g => (
                              <div key={g.carteNom || '__sans_carte__'}>
                                {/* Sans carte : seules les boissons de catégorie « Boissons » arrivent ici. */}
                                {g.carteNom
                                  ? <div style={fss.choixCarte} data-no-translate="">{g.carteNom}</div>
                                  : <div style={fss.choixCarte}>Boissons</div>}
                                {g.items.map(b => (
                                  <button key={b.platId} type="button" style={fss.choixLigne} onClick={() => choisirBoisson(i, b)}>
                                    <span data-no-translate="">{b.nom}</span>
                                  </button>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Accords généraux - familles de boissons recommandées */}
            <div style={fss.field}>
              <label style={fss.fLabel}>Accords généraux : familles recommandées</label>
              <textarea
                style={{...fss.fInput,minHeight:56,resize:'vertical'}}
                placeholder={'Une famille par ligne, par exemple :\nVin rouge corsé\nVin blanc sec\nVin blanc moelleux'}
                value={(fiche?.accordsGeneraux||[]).join('\n')}
                onChange={e=>setFiche(f=>({...f,accordsGeneraux:e.target.value.split('\n')}))}
              />
              <div style={{fontSize: 'var(--t1)',color:'var(--text2)'}}>
                Utilisés quand la référence précise manque.
              </div>
            </div>
          </div>

          <div style={fss.pied}>
            <Btn onClick={onClose}>Annuler</Btn>
            <Btn variant="primary" onClick={()=>onSave(fiche)}>Enregistrer la fiche</Btn>
          </div>
        </div>
      </div>
    </div></Portail>
  );
};

// ─── Attribution en masse : choix des cartes pour les fiches sélectionnées ───
// « Ajouter » cumule avec les cartes déjà rattachées, « Remplacer » écrase.
// Remplacer sans aucune carte cochée détache les fiches de toutes les cartes,
// c'est volontaire (retirer une série de fiches d'une carte de saison).
const BulkCartesModal = ({ cartes, count, busy, onApply, onClose }) => {
  const [ids, setIds] = React.useState([]);
  const [mode, setMode] = React.useState('add');
  const toggle = (id) => setIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const fermer = () => { if (!busy) onClose(); };

  return (
    <Portail><div className="modal-sheet-overlay" style={fss.overlay} onClick={fermer}>
      <div className="modal-sheet" style={{ ...fss.modal, width: 460 }} onClick={e => e.stopPropagation()}>
        <div style={fss.modalHeader}>
          <div style={fss.modalTitle}>{count > 1 ? `Attribuer ${count} fiches` : `Attribuer ${count} fiche`}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fss.closeBtn} onClick={fermer}>×</button>
        </div>
        <div style={fss.modalBody}>
          <div style={{ ...fss.field, marginBottom: 16 }}>
            <label style={fss.fLabel}>Cartes (menus)</label>
            <div className="cases">
              {cartes.map(c => (
                <label key={c.id}>
                  <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggle(c.id)} />
                  <span data-no-translate="">{c.nom}</span>
                </label>
              ))}
            </div>
          </div>

          <div style={fss.field}>
            <label style={fss.fLabel}>Mode</label>
            <div className="cases cases--une">
              {[
                { id: 'add', titre: 'Ajouter', aide: 'Les cartes déjà rattachées sont conservées.' },
                { id: 'replace', titre: 'Remplacer', aide: 'Les cartes actuelles des fiches sont écrasées.' },
              ].map(o => (
                <label key={o.id}>
                  <input type="radio" name="bulk-cartes-mode" checked={mode === o.id} onChange={() => setMode(o.id)} />
                  <span>
                    {o.titre}
                    <span className="cases-aide">{o.aide}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {mode === 'replace' && ids.length === 0 && (
            <div style={{ marginTop: 12, ...encadreStyle('alerte'), fontSize: 'var(--t1)' }}>
              Aucune carte cochée. Vos fiches quitteront les cartes. Vous les retrouverez dans « Toutes ».
            </div>
          )}

          <div style={fss.pied}>
            <Btn onClick={fermer} disabled={busy}>Annuler</Btn>
            <Btn variant="primary" onClick={() => onApply(ids, mode)} disabled={busy || (mode === 'add' && ids.length === 0)}>
              {busy ? 'Attribution…' : 'Appliquer'}
            </Btn>
          </div>
        </div>
      </div>
    </div></Portail>
  );
};

const fss = {
  // La page tient toute la hauteur : la liste et le volet y défilent.
  page:{display:'flex',flexDirection:'column',minHeight:'100%',position:'relative',isolation:'isolate'},
  // Detail
  detailRoot:{display:'flex',flexDirection:'column',gap:16},
  // Barre du haut de la fiche : Retour à gauche, actions de gestion à droite.
  detailBarre:{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'},
  // 44 px au toucher comme à la souris, comme le Retour des écrans de tâche.
  retourBtn:{minHeight:44,flexShrink:0},
  // Form modal
  overlay:{position:'fixed',inset:0,background:'rgba(0,0,0,0.45)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:1000,padding:16},
  modal:fen.cadreDefilant,
  modalHeader:fen.enteteColle,
  modalTitle:fen.titre,
  closeBtn:fen.fermer,
  modalBody:fen.corpsSuivi,
  pied:{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'flex-end',gap:'6px 18px',marginTop:20},
  field:{display:'flex',flexDirection:'column',gap:6},
  fLabel:{fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color:'var(--text2)'},
  // Plan 15, lot 5 : liste des plats sans fiche.
  listeRecettes: { display: 'flex', flexDirection: 'column', marginTop: 10, maxHeight: '50vh', overflowY: 'auto', minWidth: 0 },
  ligneRecette: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, width: '100%', textAlign: 'left', background: 'transparent', borderWidth: 0, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', borderRadius: 0, fontFamily: 'var(--font)', fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer', padding: '0 4px' },
  ligneRecetteCat: { fontSize: 'var(--t1)', color: 'var(--text2)', flexShrink: 0 },
  vide: { margin: '12px 0', fontSize: 'var(--t2)', color: 'var(--text2)' },
  fInput:{padding:'9px 12px',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',color:'var(--text)',background: 'var(--surface)',fontFamily:'var(--font)',outline:'none',width:'100%',boxSizing:'border-box'},
  // Lot 15 du panel : choix d'une boisson de la carte dans le bloc d'un accord.
  accord:{padding:'10px 14px',marginBottom:8,borderRadius:'var(--r)',background:'var(--zone-demi)'},
  choixBoutons:{display:'flex',flexWrap:'wrap',gap:'0 18px'},
  accordLieNom:{minWidth:0,overflowWrap:'anywhere',padding:'9px 12px',borderRadius:'var(--r)',background:'var(--surface)',fontSize:'var(--t2)',color:'var(--text)'},
  choixZone:{display:'flex',flexDirection:'column',gap:6,marginTop:6,minWidth:0},
  choixListe:{maxHeight:240,overflowY:'auto',overflowX:'hidden',borderRadius:'var(--r)',background:'var(--surface)'},
  choixCarte:{padding:'8px 12px 4px',fontSize:'var(--t1)',fontWeight:'var(--g2)',color:'var(--text3)'},
  choixLigne:{display:'block',width:'100%',minHeight:44,padding:'0 12px',textAlign:'left',background:'transparent',borderWidth:0,borderStyle:'none',borderRadius:0,fontSize:'var(--t2)',color:'var(--text)',cursor:'pointer',fontFamily:'var(--font)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'},
  choixVide:{margin:0,padding:12,fontSize:'var(--t2)',color:'var(--text2)'},
};

export default FichesSalle;
