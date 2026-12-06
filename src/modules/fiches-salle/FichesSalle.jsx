import React from 'react';
import { ArrowLeft, ChevronRight, Clock, Search, Wine } from 'lucide-react';
import { confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { canManageModule } from '../../data/demoData.js';
import { useSelection } from '../../hooks/useSelection.js';
import { SelectionToolbar } from '../../components/ui/SelectionToolbar.jsx';
import { Btn, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { useCartes } from '../../hooks/useCartes.js';
import CarteTabBar from '../../components/cartes/CarteTabBar.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import {
  ALLERGENE_IDS, ALLERGENES_LABELS, labelAllergene,
  normalizeAllergenes, partitionAllergenes,
} from '../../utils/allergenes.js';
import { makeSearchMatcher, normalizeSearch } from '../../utils/searchText.js';
import { BoutonActions, Fenetre } from '../../components/ui/Fenetres.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { peutValider } from '../../utils/reglagesModules.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import { useEcranModule, ECRAN_ACCUEIL } from '../../components/parcours/useEcranModule.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import VignetteFiche from '../../components/fiches/VignetteFiche.jsx';
import SectionFiches, { GrilleFiches } from '../../components/fiches/SectionFiches.jsx';
import PhotoFiche from '../../components/fiches/PhotoFiche.jsx';
import AllergenesFiche from '../../components/fiches/AllergenesFiche.jsx';
import { allergenesDeFicheSalle, estCategorieTechnique, photoDeFicheSalle, recettesOuvrablesDuPlat } from '../../components/fiches/rangementFiches.js';
import { categorieDuPlat, categoriesPresentes, grouperParCategorie } from '../../utils/categoriesPlat.js';
import { listBoutons } from '../../services/caisseService.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { boissonsDeLaMaison, resoudreAccord, lierAccord, delierAccord, nettoyerAccords } from './accordsCarte.js';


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

// Date ISO (2026-10-14) en date suisse (14.10.2026) ; un autre texte passe tel quel.
const dateSuisse = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10).split('-').reverse().join('.') : (v || ''));

// Familles de boissons pour les accords. L'ordre est celui des onglets.
// Les fiches n'avaient que « vin » et « sans_alcool » : une maison qui sert
// ses propres cocktails, ses spiritueux et une carte de thés n'avait aucun
// endroit où les poser, tout finissait empilé sous « Sans alcool ».
const ACCORD_TYPES = [
  { id: 'vin', label: 'Vins' },
  { id: 'cocktail', label: 'Cocktails' },
  { id: 'spiritueux', label: 'Spiritueux' },
  { id: 'the', label: 'Thés & infusions' },
  { id: 'sans_alcool', label: 'Sans alcool' },
];
const ACCORD_TYPE_IDS = ACCORD_TYPES.map(t => t.id);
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
    descriptionService:'Velouté onctueux d\'asperges vertes du printemps, servi chaud avec une quenelle de crème de chèvre frais montée, ciboulette ciselée et quelques pointes d\'asperges en décoration. Texture lisse, goût végétal prononcé.',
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
    descriptionService:'Tartare de saumon Label Rouge coupé au couteau, assaisonné citron-aneth, accompagné de câpres, échalotes confites, crème acidulée et blinis maison tièdes. Servi frais en verrine ou à l\'assiette.',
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
    descriptionService:'Risotto mantecato à base de riz Arborio, champignons sauvages sautés à vif (cèpes, girolles, pleurotes selon arrivage). Lié au parmesan AOP et beurre. Crémeux, al dente, parfumé. Plat signature de la maison.',
    temperatureService:'Chaud - service immédiat après dressage. Ne pas faire attendre.',
    dressageNotes:'Assiette creuse préchauffée obligatoire. Copeaux de parmesan + huile de truffe blanche en finition.',
    allergenes:['lactose','gluten','sulfites'],
    accords:[
      { type:'vin', nom:'Barolo 2019', region:'Piémont', notes:'Accord terre-à-terre, truffe et champignons, accord remarquable.' },
      { type:'vin', nom:'Gevrey-Chambertin', region:'Bourgogne', notes:'Pinot Noir sur le terroir, élégant avec les champignons.' },
      { type:'vin', nom:'Barbera d\'Asti', region:'Piémont', notes:'Plus accessible, fruité et équilibré.' },
      { type:'sans_alcool', nom:'Jus de raisin Muscat pétillant', region:'', notes:'Douceur et effervescence légère.' },
    ],
    infosService:'Végétarien. Plat signature - ne pas modifier sans accord chef. Informer le client de la composition exacte (champignons sauvages variables selon saison).',
    tempsPreparation:'20 min',
    modifiePar:'u1', modifie:'2026-04-18',
  },
  {
    id:'fs4', platId:'p4', nom:'Pavé de bœuf Simmental, jus corsé',
    categorie:'Plats', statut:'active',
    descriptionService:'Pavé de bœuf Simmental (race AOP Suisse) grillé en poêle fonte, reposé, servi avec jus de veau corsé monté au beurre. Cuisson proposée : saignant, rosé ou à point - demander impérativement au client.',
    temperatureService:'Chaud - assiette chaude. Servir dans les 2 minutes après dressage.',
    dressageNotes:'Dresser le pavé légèrement en biais. Saucer en salle si possible. Accompagnement selon menu du soir.',
    allergenes:['lactose'],
    accords:[
      { type:'vin', nom:'Saint-Émilion Grand Cru 2018', region:'Bordeaux', notes:'Merlot charnu, tanins soyeux - accord classique avec le bœuf.' },
      { type:'vin', nom:'Châteauneuf-du-Pape 2019', region:'Rhône', notes:'Puissance et épices pour les amateurs de vins de caractère.' },
      { type:'vin', nom:'Amarone della Valpolicella', region:'Vénétie', notes:'Pour les grandes occasions.' },
    ],
    infosService:'Demander systématiquement la cuisson souhaitée. Informer : viande maturée 21 jours, origine Suisse certifiée. Allergie au lactose : possible sans beurre de montage sur demande.',
    tempsPreparation:'12 min',
    modifiePar:'u1', modifie:'2026-04-10',
  },
  {
    id:'fs5', platId:'p6', nom:'Tarte citron meringuée façon Comptoir',
    categorie:'Desserts', statut:'active',
    descriptionService:'Tarte individuelle sur pâte sucrée sablée, garnie d\'une crème au citron frais intense, surmontée d\'une meringue italienne pochée et torchée au chalumeau en salle. Dessert signature acidulé-sucré.',
    temperatureService:'Température ambiante. Sortir 10 min avant le service. Meringue torchée à la minute.',
    dressageNotes:'Proposer le torchage en salle si possible (show). Zestes de citron confits + feuille de mélisse.',
    allergenes:['gluten','oeufs','lactose'],
    accords:[
      { type:'vin', nom:'Sauternes Château d\'Yquem', region:'Bordeaux', notes:'Accord classique acidité-sucre, sublime avec le citron.' },
      { type:'vin', nom:'Muscat de Beaumes-de-Venise', region:'Rhône', notes:'Floral et agrumes, plus accessible.' },
      { type:'sans_alcool', nom:'Thé vert Gyokuro infusé froid', region:'Japon', notes:'Umami et fraîcheur, contraste élégant.' },
    ],
    infosService:'Dessert signature - ne jamais proposer de modification. Peut être servi sans meringue pour allergie aux œufs (crème citron seule). Contient gluten.',
    tempsPreparation:'3 min',
    modifiePar:'u1', modifie:'2026-03-22',
  },
];

const FichesSalle = ({ user, etablissement, lectureService = false, cartesService = [], carteServiceId = null, onCarteServiceChange }) => {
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
  const [search, setSearch] = React.useState('');
  const [catFilter, setCatFilter] = React.useState('Tous');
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

  // Le détail d'une fiche est un écran du module : le geste retour et Échap
  // reviennent à la grille au lieu de quitter le module. Aucun écran repris :
  // une fiche ne se rouvre pas d'elle-même à l'ouverture suivante.
  const { ecran, setEcran, retourAccueil } = useEcranModule(lectureService ? 'service_fiches_salle' : 'fiches_salle', { surRetour: () => setSelected(null) });
  // Au retour, la grille revient sur la fiche quittée plutôt qu'au défilement
  // du détail (on reprenait la recherche du plat depuis le haut).
  const ficheQuitteeRef = React.useRef(null);
  const carteQuitteeRef = React.useRef(null);
  const ouvrirFiche = (f) => { ficheQuitteeRef.current = f.id; setSelected(f); setEcran('fiche'); };
  React.useLayoutEffect(() => {
    if (ecran !== ECRAN_ACCUEIL || !ficheQuitteeRef.current) return;
    const carte = carteQuitteeRef.current;
    const r = carte?.getBoundingClientRect();
    if (r && (r.top < 0 || r.bottom > window.innerHeight)) carte.scrollIntoView({ block: 'center' });
    ficheQuitteeRef.current = null;
  }, [ecran]);

  // Formulaire ouvert depuis le détail : Échap ne referme pas l'écran, la
  // saisie serait perdue (le crochet partagé ignore un Échap déjà annulé).
  React.useEffect(() => {
    if (ecran === ECRAN_ACCUEIL || !showForm) return undefined;
    const garde = (e) => { if (e.key === 'Escape') e.preventDefault(); };
    document.addEventListener('keydown', garde, true);
    return () => document.removeEventListener('keydown', garde, true);
  }, [ecran, showForm]);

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
    (catFilterEff === 'Tous' || categorieDuPlat(f) === catFilterEff) &&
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
  // (réglage « Qui valide », sinon le droit Modifier).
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
    if (!confirmLegacy('Supprimer cette fiche salle ?')) return;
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
    if (!confirmLegacy(`Supprimer ${sel.count} fiche(s) salle sélectionnée(s) ?`)) return;
    setSelBusy(true);
    let ok = 0;
    for (const id of Array.from(sel.ids)) {
      try {
        if (legacySB) await legacySB.db.deleteFicheSalle(id);
        ok += 1;
      } catch (err) { console.error('[deleteFicheSalle]', err); }
    }
    setFiches(prev => prev.filter(f => !sel.ids.has(f.id)));
    setSelBusy(false);
    sel.exit();
    notifyLegacy(`${ok} fiche(s) salle supprimée(s).`, 'success');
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
        ? 'Aucune fiche rattachée.'
        : `${updated.size} fiche(s) ${mode === 'replace' ? 'déplacée(s) vers' : 'rattachée(s) à'} ${noms || 'aucune carte'}`
          + `${echecs ? `, ${echecs} échec(s)` : ''}.`,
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
        `Aucun plat de « ${carteActive.nom} » n'a de recette liée. Rattachez les recettes aux plats dans « Cartes & Recettes ».`,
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
    if (!confirmLegacy(
      `Générer ${targets.length} fiche(s) salle automatiquement ?\n\n`
      + (carteActive
        ? `Une fiche par plat fini de « ${carteActive.nom} », rattachée à cette carte. `
        : 'Une fiche par plat fini, rattachée aux cartes de son plat. ')
      + `Cela effectue ${targets.length} rédaction(s) automatique(s). Les fiches sont créées en statut « Brouillon », à relire avant publication.`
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
      `Génération terminée : ${created} fiche(s) salle créée(s) sur ${done} traitée(s)`
      + `${carteActive ? ` dans « ${carteActive.nom} »` : ''}`
      + `${bulkCancelRef.current ? ', interrompu' : ''}.`,
      created > 0 ? 'success' : 'info',
    );
  };

  // ── Détail fiche ──
  if (ecran === 'fiche' && selected) return <FicheDetail fiche={selected} photo={photoDeFicheSalle(selected, plats, recettes)} user={user} canEdit={canEdit} onBack={retourAccueil} onEdit={()=>openEdit(selected)} onDelete={()=>{ deleteFiche(selected.id); }} showForm={showForm} editFiche={editFiche} setEditFiche={setEditFiche} setShowForm={setShowForm} saveFiche={saveFiche} recettes={recettes} plats={plats} cartes={cartes} champs={champs} peutPublier={peutPublier} onPublier={publierFiche} boutons={boutons} jourBoutons={jourBoutons}/>;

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
        {statutLecture === 'error' ? 'Fiches indisponibles.' : 'Chargement des fiches…'}
        {statutLecture === 'error' && <Btn onClick={reessayerLecture}>Réessayer</Btn>}
      </p> : <>
        {statutLecture === 'error' && <BandeauNonActualise onRetry={relireFiches} />}
        {!filtered.length && <p className="service-etat">{fichesVues.length ? 'Aucune fiche pour ces critères.' : 'Aucune fiche salle accessible pour cet établissement.'}</p>}
        {grouperParCategorie(filtered).map(([categorie, items]) => (
          <section className="service-fiches-groupe" key={categorie}>
            <h2>{categorie}<span>{items.length}</span></h2>
            <ul className="service-liste">
              {items.map((f) => {
                const allergenes = champs.allergenes ? allergenesDeFicheSalle(f, plats, recettes).map(labelAllergene) : [];
                return <li key={f.id}><button type="button" ref={f.id === ficheQuitteeRef.current ? carteQuitteeRef : undefined} onClick={() => ouvrirFiche(f)}>
                  <span className="service-ligne-contenu">
                    <strong data-no-translate="">{f.nom}</strong>
                    {allergenes.length > 0 && <small>{allergenes.join(' · ')}</small>}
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

  return (
    <div style={fss.root}>
      <div style={fss.toolbar}>
        <div style={fss.left}>
          {/* La carte (menu) filtre les fiches : une pilule déroulante, sur la
              ligne de la recherche et des catégories. */}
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
          <SearchToggle value={search} onChange={setSearch} placeholder={lectureService ? "Plat, ingrédient ou allergène…" : "Je cherche un plat…"} />
          {/* Une seule catégorie sur la carte : l'onglet ferait doublon avec
              le titre de section. */}
          {catsPresentes.length > 1 && (
            <SegmentedTabs
              size="sm"
              active={catFilterEff}
              onChange={setCatFilter}
              tabs={cats.map(c => ({ id: c, label: c }))}
              titre="Catégories"
            />
          )}
        </div>
        {!sel.active && (
          /* Un seul menu : les fiches (nouvelle, générer, sélectionner) et
             les cartes (ajouter, modifier, archives), chacune à sa garde. */
          <div className="module-actions">
            {!lectureService && <BoutonRegler section="fiches_salle" user={user} etablissement={etablissement} />}
            {(canEdit || canManageCartes) && <BoutonActions
              id="fiches-gerer"
              label="Gérer"
              style={fss.selectBtn}
              titre="Gérer les fiches salle"
              sections={[
                canEdit && { titre: 'Fiches', items: [
                  { titre: 'Nouvelle fiche', onClick: () => openEdit(null) },
                  { titre: 'Depuis une recette', detail: 'Les plats sans fiche ; nom, catégorie et allergènes repris de la recette.', onClick: () => setDepuisRecette(true) },
                  isConsultant && !bulkProgress && { titre: 'Générer les fiches', detail: 'Une fiche par plat de la carte, à relire ensuite.', onClick: genererFichesSalleIA },
                  fiches.length > 0 && { titre: 'Sélectionner plusieurs fiches', detail: 'Pour les supprimer ou les exporter ensemble.', onClick: sel.enter },
                ] },
                canManageCartes && { titre: 'Cartes', items: [
                  { titre: 'Ajouter une carte', detail: 'Un onglet de plus, à remplir de plats', onClick: () => barreCartesRef.current?.creer() },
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
              ].filter(Boolean)}
            />}
          </div>
        )}
      </div>

      {/* Plan 15, lot 5 : les brouillons à valider, publiés en un geste. */}
      {brouillonsAValider.length > 0 && !sel.active && (
        <section style={fss.aValider} data-cadre="" data-fiches-a-valider="">
          <h3 style={fss.aValiderTitre}>
            <span data-no-translate>{brouillonsAValider.length}</span>{' '}
            <span>{brouillonsAValider.length > 1 ? 'fiches à valider' : 'fiche à valider'}</span>
          </h3>
          {(tousBrouillons ? brouillonsAValider : brouillonsAValider.slice(0, 4)).map(f => (
            <div key={f.id} style={fss.aValiderLigne}>
              <button type="button" style={fss.aValiderNom} onClick={() => ouvrirFiche(f)}>{f.nom}</button>
              <Btn variant="ghost" onClick={() => publierFiche(f)} disabled={Boolean(publication)} style={{ minHeight: 44, flexShrink: 0 }}>
                {publication === f.id ? 'Publication…' : 'Publier'}
              </Btn>
            </div>
          ))}
          {brouillonsAValider.length > 4 && (
            <button type="button" style={fss.aValiderPlus} onClick={() => setTousBrouillons(v => !v)}>
              {tousBrouillons ? <span>Réduire</span> : <><span>Voir les</span>{' '}<span data-no-translate>{brouillonsAValider.length - 4}</span>{' '}<span>autres</span></>}
            </button>
          )}
        </section>
      )}

      {/* Depuis une recette (plan 15, lot 5) */}
      {depuisRecette && (
        <Fenetre id="fiches-depuis-recette" titre="Nouvelle fiche depuis une recette" sousTitre="Les plats qui n'ont pas encore de fiche salle." onClose={() => { setDepuisRecette(false); setFiltreRecette(''); }} largeur={480}>
          <input
            style={fss.fInput}
            value={filtreRecette}
            onChange={e => setFiltreRecette(e.target.value)}
            placeholder="Je cherche un plat…"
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

      {/* Barre de sélection multiple */}
      {canEdit && sel.active && (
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
      )}

      {/* Progression de la génération IA des fiches salle */}
      {bulkProgress && (
        <div className="no-print" style={{position:'fixed',inset:0,zIndex:9000,background:'rgba(20,16,12,0.55)',display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius: 'var(--r)',width:'min(420px,94vw)',padding:20,boxShadow:'0 24px 60px rgba(0,0,0,0.35)'}}>
            <div style={{fontSize: 'var(--t2)',fontWeight: 'var(--g3)',fontFamily: 'var(--font)',color:'var(--text)',marginBottom:4}}>Génération des fiches salle</div>
            <div style={{fontSize: 'var(--t2)',color:'var(--text2)'}}>
              {bulkProgress.done} / {bulkProgress.total} plat(s), {bulkProgress.created} fiche(s) créée(s)
            </div>
            <div style={{height:10,background:'var(--bg)',borderRadius: 'var(--r)',margin:'12px 0',overflow:'hidden',border:'1px solid var(--border)'}}>
              <div style={{height:'100%',width:`${bulkProgress.total?(bulkProgress.done/bulkProgress.total)*100:0}%`,background:'var(--accent)',transition:'width 0.2s'}}/>
            </div>
            <div style={{display:'flex',justifyContent:'flex-end'}}>
              <button style={{...fss.cancelBtn,color:'var(--danger-strong)',borderColor:'var(--danger-bd)'}} onClick={()=>{bulkCancelRef.current=true;}}>Annuler</button>
            </div>
          </div>
        </div>
      )}

      {/* Pas de bandeau d'introduction pour le serveur : le titre du module le
          dit, la place rendue va aux fiches. */}
      {!fichesLues ? (
        // Lecture en cours ou en échec : jamais annoncée comme une liste vide.
        <div className="fv-etat" role="status">
          <p className="fv-etat-titre">{statutLecture === 'error' ? 'Fiches indisponibles' : 'Chargement des fiches…'}</p>
          {statutLecture === 'error' && (
            <>
              <p className="fv-etat-texte">
                {online
                  ? 'La connexion a été interrompue. Nouvel essai automatique en cours.'
                  : 'Hors ligne : les fiches s\'afficheront au retour du réseau.'}
              </p>
              <button type="button" className="fv-action" onClick={reessayerLecture}>Réessayer</button>
            </>
          )}
        </div>
      ) : (
        <>
          {statutLecture === 'error' && <BandeauNonActualise onRetry={relireFiches} />}
          {fichesVues.length === 0 ? (
            <div className="fv-etat">
              <p className="fv-etat-titre">Aucune fiche salle pour le moment.</p>
              {canEdit && <p className="fv-etat-texte">La première se crée avec « Gérer », puis « Nouvelle fiche ».</p>}
            </div>
          ) : filtered.length === 0 ? (
            <div className="fv-etat">
              <p className="fv-etat-texte">Aucune fiche pour ces critères.</p>
            </div>
          ) : (
            // Vignettes rangées par catégorie, dans l'ordre de service. En
            // sélection, toucher une vignette la coche au lieu de l'ouvrir.
            <GrilleFiches>
              {grouperParCategorie(filtered).map(([cat, items]) => (
                <SectionFiches key={cat} titre={cat} nombre={items.length}>
                  {items.map(f => {
                    const nbAccords = (f.accords || []).length;
                    return (
                      <VignetteFiche
                        key={f.id}
                        refVignette={f.id === ficheQuitteeRef.current ? carteQuitteeRef : undefined}
                        titre={f.nom}
                        photo={photoDeFicheSalle(f, plats, recettes)}
                        categorie={categorieDuPlat(f)}
                        texte={f.descriptionService}
                        allergenes={champs.allergenes ? allergenesDeFicheSalle(f, plats, recettes) : []}
                        meta={[
                          champs.temps && f.tempsPreparation && { cle: 'temps', Icone: Clock, contenu: f.tempsPreparation },
                          champs.accords && nbAccords > 0 && { cle: 'accords', Icone: Wine, contenu: <><span data-no-translate="">{nbAccords}</span> {nbAccords > 1 ? 'accords' : 'accord'}</> },
                        ]}
                        pastille={f.statut === 'brouillon' ? 'Brouillon' : null}
                        onOuvrir={() => ouvrirFiche(f)}
                        selection={sel.active ? { coche: sel.isSelected(f.id), onBasculer: () => sel.toggle(f.id) } : null}
                      />
                    );
                  })}
                </SectionFiches>
              ))}
            </GrilleFiches>
          )}
        </>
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
  // Lot 15 du panel : chaque accord relié se résout sur les plats lus (nom
  // actuel, retiré de la carte) et sur les ruptures de la Caisse.
  const platsParId = React.useMemo(() => new Map((plats || []).filter(p => p && p.id).map(p => [p.id, p])), [plats]);
  const resoudre = React.useCallback(a => resoudreAccord(a, platsParId, boutons, jourBoutons), [platsParId, boutons, jourBoutons]);
  // Un onglet par famille réellement présente sur la fiche. Un type inconnu
  // (import ancien, famille ajoutée plus tard) garde son propre onglet plutôt
  // que d'être avalé : sans ça l'accord n'a pas d'onglet, donc il est invisible
  // en salle - exactement ce qui arrivait aux cocktails et aux thés.
  const groupes = React.useMemo(() => {
    const parType = new Map();
    (fiche.accords || []).forEach(a => {
      const id = (a && a.type) || 'vin';
      if (!parType.has(id)) parType.set(id, []);
      parType.get(id).push(a);
    });
    const connus = ACCORD_TYPES
      .filter(t => parType.has(t.id))
      .map(t => ({ ...t, items: parType.get(t.id) }));
    const inconnus = [...parType.keys()]
      .filter(id => !ACCORD_TYPE_IDS.includes(id))
      .map(id => ({ id, label: id, items: parType.get(id) }));
    return [...connus, ...inconnus];
  }, [fiche.accords]);
  const [accordTab, setAccordTab] = React.useState(null);
  const groupeActif = groupes.find(g => g.id === accordTab) || groupes[0] || null;

  // La fiche s'ouvre en haut de page (Retour, nom du plat), pas au défilement
  // laissé par la grille : ouverte depuis le bas de la grille, elle cachait
  // Retour.
  const hautRef = React.useRef(null);
  React.useLayoutEffect(() => {
    for (let el = hautRef.current?.parentElement; el; el = el.parentElement) if (el.scrollTop > 0) el.scrollTop = 0;
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }, [fiche.id]);

  const familles = (fiche.accordsGeneraux || []).map(g => String(g || '').trim()).filter(Boolean);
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
            <button style={fss.editBtn} onClick={onEdit}>Modifier</button>
            <button style={fss.deleteBtn} onClick={onDelete}>Supprimer</button>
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

        {/* Accords : un onglet par famille présente, le nombre dans son
            propre nœud ; liste à filets, en deux colonnes dès 600 px. */}
        {champs.accords && <section className="fv-bloc">
          <h3 className="fv-titre-section">Accords mets & boissons</h3>
          {familles.length > 0 && (
            <p className="fv-familles">
              <span>Familles recommandées :</span>{' '}
              {familles.map((g, i) => (
                <React.Fragment key={i}>{i > 0 && ', '}<span>{g}</span></React.Fragment>
              ))}
            </p>
          )}
          {groupeActif ? (
            <>
              <SegmentedTabs
                size="sm"
                active={groupeActif.id}
                onChange={setAccordTab}
                tabs={groupes.map(g => {
                  const nbRupture = g.items.filter(a => resoudre(a).etat === 'rupture').length;
                  return {
                    id: g.id,
                    label: <>{g.label}<span className="fv-onglet-nombre" data-no-translate="">{g.items.length}</span>{nbRupture > 0 && <span className="fv-onglet-rupture"><span data-no-translate="">{nbRupture}</span> <span>en rupture</span></span>}</>,
                  };
                })}
              />
              <ul className="fv-accords">
                {groupeActif.items.map((a, i) => {
                  // 'libre' : l'affichage d'avant le lot. Relié : le nom de
                  // la boisson, nom propre jamais traduit. L'état se dit par
                  // le texte ; le trait ne fait que l'appuyer.
                  const r = resoudre(a);
                  return (
                    <li key={i} className={r.etat === 'rupture' ? 'fv-accord fv-accord--rupture' : 'fv-accord'}>
                      {r.etat === 'libre'
                        ? <span className="fv-accord-nom">{a.nom}</span>
                        : <span className="fv-accord-nom" data-no-translate="">{r.nom}</span>}
                      {r.etat === 'rupture' && <span className="fv-accord-etat">En rupture aujourd'hui</span>}
                      {r.etat === 'retire' && canEdit && <span className="fv-accord-etat fv-accord-etat--retire">Cette boisson n'est plus à la carte.</span>}
                      {a.region && <span className="fv-accord-region">{a.region}</span>}
                      {a.alternative && <span className="fv-accord-alt">{a.alternative}</span>}
                      {a.notes && <span className="fv-accord-notes">{a.notes}</span>}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : <p className="fv-vide">Aucun accord renseigné.</p>}
        </section>}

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
  const allAllergs = ALLERGENE_IDS;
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

  return (
    <div className="modal-full-overlay" style={fss.overlay} onClick={onClose}>
      <div className="modal-full" style={{...fss.modal,width:620}} onClick={e=>e.stopPropagation()}>
        <div style={fss.modalHeader}>
          <div style={fss.modalTitle}>{fiche?.id?.startsWith('fs') && fiche?.nom?'Modifier la fiche':'Nouvelle fiche salle'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fss.closeBtn} onClick={onClose}>×</button>
        </div>
        <div style={fss.modalBody}>
          <div style={{display:'flex',flexDirection:'column',gap:14}}>
            <div style={{display:'grid',gridTemplateColumns:'1fr auto auto',gap:12,alignItems:'end'}}>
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
                  Aucune carte. Créez-en dans « Cartes &amp; Recettes » pour pouvoir y rattacher cette fiche.
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                  {cartes.map(c => {
                    const checked = (fiche?.carteIds || []).includes(c.id);
                    return (
                      // touch-target : ce sont des <label>, la regle globale
                      // des 44px sur pointer:coarse ne vise que les boutons.
                      <label key={c.id} className="touch-target"
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', minHeight: 36,
                          border: '1.5px solid transparent', borderRadius: 20,
                          background: checked ? 'var(--selection)' : 'var(--surface)',
                          color: checked ? 'var(--accent)' : 'var(--text2)', fontSize: 'var(--t1)', cursor: 'pointer', fontWeight: checked ? 700 : 400,
                        }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setFiche(f => {
                            const cur = f.carteIds || [];
                            return { ...f, carteIds: checked ? cur.filter(id => id !== c.id) : [...cur, c.id] };
                          })}
                        />
                        {c.nom}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={fss.field}><label style={fss.fLabel}>Description pour l'équipe salle *</label><textarea style={{...fss.fInput,minHeight:80,resize:'vertical'}} value={fiche?.descriptionService||''} onChange={e=>setFiche(f=>({...f,descriptionService:e.target.value}))}/></div>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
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

            {/* Allergènes */}
            <div style={fss.field}>
              <label style={fss.fLabel}>
                Allergènes
                {fiche?.allergenes?.length > 0 && (
                  <span style={{ marginLeft: 8, color: 'var(--warning-text)', fontWeight: 'var(--g3)' }}>
                    {fiche.allergenes.length} actif{fiche.allergenes.length > 1 ? 's' : ''}
                  </span>
                )}
              </label>
              <div style={{display:'flex',flexWrap:'wrap',gap:6,marginTop:4}}>
                {allAllergs.map(a=>{
                  const sel = (fiche?.allergenes || []).includes(a);
                  // Langage allergènes de l'app : jetons warning, lisibles
                  // dans les deux thèmes.
                  return <button key={a} onClick={()=>toggleAllerg(a)} style={{padding:'4px 10px',border:`1.5px solid ${sel?'var(--warning-bd)':'var(--border)'}`,borderRadius:20,background:sel?'var(--warning-bg)':'var(--surface)',color:sel?'var(--warning-text)':'var(--text2)',fontSize: 'var(--t1)',fontWeight:sel?700:400,cursor:'pointer',fontFamily:'var(--font)'}}>
                    {ALLERGENES_LABELS[a]}
                  </button>;
                })}
              </div>
              {inconnus.length > 0 && (
                <div style={{marginTop:10,...encadreStyle('alerte')}}>
                  <div style={{fontSize: 'var(--t1)',...encadreTitreStyle('alerte'),marginBottom:6}}>
                    {inconnus.length} valeur{inconnus.length>1?'s':''} hors liste (import ancien), à convertir ou à retirer
                  </div>
                  <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
                    {inconnus.map(v=>{
                      const { ids } = normalizeAllergenes([v]);
                      return (
                        <span key={v} style={{display:'inline-flex',alignItems:'center',gap:6,padding:'4px 6px 4px 10px',border:'1.5px dashed var(--warning-bd)',borderRadius:20,background:'var(--surface)',fontSize: 'var(--t1)',color:'var(--warning-text)'}}>
                          {v}
                          {ids.length > 0 && (
                            <button
                              className="touch-target"
                              onClick={()=>corrigerInconnu(v)}
                              title={`Remplacer par ${ids.map(labelAllergene).join(' + ')}`}
                              style={{border:'none',background:'none',color:'var(--warning-text)',fontSize: 'var(--t1)',fontWeight: 'var(--g3)',cursor:'pointer',fontFamily:'var(--font)',padding:'0 4px'}}
                            >Remplacer par {ids.map(labelAllergene).join(', ')}</button>
                          )}
                          <button
                            className="touch-target"
                            onClick={()=>retirerInconnu(v)}
                            title="Retirer cette valeur"
                            aria-label={`Retirer ${v}`}
                            style={{border:'none',background:'none',color:'var(--text2)',fontSize: 'var(--t2)',cursor:'pointer',fontFamily:'var(--font)',padding:'0 4px'}}
                          >×</button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Accords */}
            <div style={fss.field}>
              <div style={{marginBottom:8}}>
                <label style={fss.fLabel}>Accords mets & boissons</label>
                {/* 5 familles : la ligne passe à la ligne plutôt que de forcer
                    un défilement horizontal dans la modale. */}
                <div style={{display:'flex',flexWrap:'wrap',gap:6,marginTop:6}}>
                  {ACCORD_TYPES.map(t=>(
                    <button key={t.id} style={fss.smallBtn} onClick={()=>addAccord(t.id)}>+ {t.label}</button>
                  ))}
                </div>
              </div>
              {(fiche?.accords||[]).map((a,i)=>(
                <div key={i} style={{border:'1px solid var(--border)',borderRadius: 'var(--r)',padding:8,marginBottom:8}}>
                  <div style={{display:'grid',gridTemplateColumns:'auto 1fr 110px 28px',gap:8,alignItems:'center'}}>
                    <span style={{fontSize: 'var(--t1)',color:'var(--text2)'}}>{accordLabel(a.type)}</span>
                    {typeof a.platId === 'string' && a.platId ? (
                      <span style={fss.accordLieNom} data-no-translate="">{nomDeBoisson(a)}</span>
                    ) : (
                      <input style={fss.fInput} placeholder="Nom (référence précise)" value={a.nom} onChange={e=>updateAccord(i,'nom',e.target.value)}/>
                    )}
                    <input style={fss.fInput} placeholder="Région" value={a.region} onChange={e=>updateAccord(i,'region',e.target.value)}/>
                    <button style={{background:'none',border:'none',color:'var(--text2)',cursor:'pointer',fontSize: 'var(--t2)'}} onClick={()=>removeAccord(i)} aria-label="Retirer l'accord">×</button>
                  </div>
                  <div style={{display:'grid',gridTemplateColumns:'130px 1fr 1fr',gap:8,marginTop:6}}>
                    {/* Changer de famille sans devoir supprimer puis recréer. */}
                    <select style={fss.fInput} value={ACCORD_TYPE_IDS.includes(a.type)?a.type:'vin'} onChange={e=>updateAccord(i,'type',e.target.value)}>
                      {ACCORD_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                    <input style={fss.fInput} placeholder="Type général (ex. Vin blanc sec)" value={a.alternative||''} onChange={e=>updateAccord(i,'alternative',e.target.value)}/>
                    <input style={fss.fInput} placeholder="Notes d'accord" value={a.notes} onChange={e=>updateAccord(i,'notes',e.target.value)}/>
                  </div>
                  {(boissons.length > 0 || (typeof a.platId === 'string' && a.platId)) && (
                    <div style={{marginTop:6}}>
                      <div style={fss.choixBoutons}>
                        {boissons.length > 0 && <button type="button" style={fss.choixBtn} aria-expanded={choixOuvert === i} onClick={() => basculerChoix(i)}>Choisir dans la carte</button>}
                        {typeof a.platId === 'string' && a.platId && <button type="button" style={fss.choixBtn} onClick={() => delier(i)}>Délier</button>}
                      </div>
                      {choixOuvert === i && (
                        <div style={fss.choixZone}>
                          <input style={fss.fInput} type="search" placeholder="Rechercher" value={rechercheBoisson} onChange={e => setRechercheBoisson(e.target.value)} />
                          <div style={fss.choixListe}>
                            {boissonsTrouvees.length === 0 && <p style={fss.choixVide}>Aucune boisson ne correspond à votre recherche.</p>}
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
                Repli simple pour le service quand la référence précise n'est pas disponible.
              </div>
            </div>
          </div>

          <div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:18}}>
            <button style={fss.cancelBtn} onClick={onClose}>Annuler</button>
            <button style={fss.saveBtn} onClick={()=>onSave(fiche)}>Enregistrer la fiche</button>
          </div>
        </div>
      </div>
    </div>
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
    <div className="modal-sheet-overlay" style={fss.overlay} onClick={fermer}>
      <div className="modal-sheet" style={{ ...fss.modal, width: 460 }} onClick={e => e.stopPropagation()}>
        <div style={fss.modalHeader}>
          <div style={fss.modalTitle}>Attribuer {count} fiche{count > 1 ? 's' : ''}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fss.closeBtn} onClick={fermer}>×</button>
        </div>
        <div style={fss.modalBody}>
          <div style={{ ...fss.field, marginBottom: 16 }}>
            <label style={fss.fLabel}>Cartes (menus)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              {cartes.map(c => {
                const checked = ids.includes(c.id);
                return (
                  <label key={c.id} className="touch-target"
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', minHeight: 36,
                      border: '1.5px solid transparent', borderRadius: 20,
                      background: checked ? 'var(--selection)' : 'var(--surface)',
                      color: checked ? 'var(--accent)' : 'var(--text2)',
                      fontSize: 'var(--t1)', cursor: 'pointer', fontWeight: checked ? 700 : 400,
                    }}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(c.id)} />
                    {c.nom}
                  </label>
                );
              })}
            </div>
          </div>

          <div style={fss.field}>
            <label style={fss.fLabel}>Mode</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              {[
                { id: 'add', titre: 'Ajouter', aide: 'Les cartes déjà rattachées sont conservées.' },
                { id: 'replace', titre: 'Remplacer', aide: 'Les cartes actuelles des fiches sont écrasées.' },
              ].map(o => (
                <label key={o.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 'var(--t2)', color: 'var(--text)' }}>
                  <input type="radio" name="bulk-cartes-mode" checked={mode === o.id} onChange={() => setMode(o.id)} style={{ marginTop: 2 }} />
                  <span>
                    {o.titre}
                    <span style={{ display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.3 }}>{o.aide}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {mode === 'replace' && ids.length === 0 && (
            <div style={{ marginTop: 12, ...encadreStyle('alerte'), fontSize: 'var(--t1)' }}>
              Aucune carte cochée : les fiches seront retirées de toutes leurs cartes et ne resteront visibles que dans « Toutes ».
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
            <button style={fss.cancelBtn} onClick={fermer} disabled={busy}>Annuler</button>
            <button
              style={{ ...fss.saveBtn, opacity: busy || (mode === 'add' && ids.length === 0) ? 0.5 : 1 }}
              onClick={() => onApply(ids, mode)}
              disabled={busy || (mode === 'add' && ids.length === 0)}>
              {busy ? 'Attribution…' : 'Appliquer'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const fss = {
  root:{display:'flex',flexDirection:'column',gap:14},
  toolbar:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap'},
  // Une seule ligne : loupe + onglets de catégories qui coulissent.
  left:{display:'flex',alignItems:'center',gap:8,minWidth:0,maxWidth:'100%'},
  addBtn:{padding:'8px 16px',background:'var(--accent)',color:'var(--on-accent)',border:'none',borderRadius: 'var(--r)',fontSize: 'var(--t2)',fontWeight: 'var(--g2)',cursor:'pointer',fontFamily:'var(--font)',flexShrink:0},
  aiBtn:{padding:'8px 16px',background:'var(--ai-bg-soft)',color:'var(--ai-text)',border:'1px solid var(--ai-bd)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',fontWeight: 'var(--g2)',cursor:'pointer',fontFamily:'var(--font)',flexShrink:0},
  selectBtn:{padding:'8px 16px',background: 'var(--btn-fond)',color: 'var(--btn-texte)',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',fontWeight: 'var(--g2)',cursor:'pointer',fontFamily:'var(--font)',flexShrink:0},
  // Liste et fiche en vitrine : vignettes, héros, sections et accords vivent
  // dans src/components/fiches/fiches.css (classes .fv), hors de portée de la
  // règle « Plus de carrés » qui aplatit les blocs posés en style inline.
  // Detail
  detailRoot:{display:'flex',flexDirection:'column',gap:16},
  // Barre du haut de la fiche : Retour à gauche, actions de gestion à droite.
  detailBarre:{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'},
  // 44 px au toucher comme à la souris, comme le Retour des écrans de tâche.
  retourBtn:{minHeight:44,flexShrink:0},
  editBtn:{padding:'6px 14px',background: 'var(--btn-fond)',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color: 'var(--btn-texte)',cursor:'pointer',fontFamily:'var(--font)'},
  deleteBtn:{padding:'6px 14px',background: 'var(--danger-bg-soft)',border: '1px solid transparent',borderRadius: 'var(--r)',fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color:'var(--danger-strong)',cursor:'pointer',fontFamily:'var(--font)'},
  // Form modal
  overlay:{position:'fixed',inset:0,background:'rgba(0,0,0,0.45)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:1000,padding:16},
  modal:{background:'var(--surface)',borderRadius: 'var(--r)',maxWidth:'100%',boxShadow:'0 20px 60px rgba(0,0,0,0.2)',maxHeight:'90vh',overflowY:'auto'},
  modalHeader:{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'18px 22px',borderBottom:'1px solid var(--border)',position:'sticky',top:0,background:'var(--surface)',zIndex:2},
  modalTitle:{fontWeight: 'var(--g3)',fontSize: 'var(--t3)',fontFamily: 'var(--font)',color:'var(--text)'},
  closeBtn:{background:'none',border:'none',fontSize: 'var(--t3)',cursor:'pointer',color:'var(--text2)'},
  modalBody:{padding:'20px 22px'},
  field:{display:'flex',flexDirection:'column',gap:6},
  fLabel:{fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color:'var(--text2)'},
  // Plan 15, lot 5 : brouillons à valider (carte blanche à filets doux) et
  // liste des plats sans fiche.
  aValider: { background: 'var(--zone)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--sh)', padding: '12px 20px', marginBottom: 16, display: 'flex', flexDirection: 'column', minWidth: 0 },
  aValiderTitre: { margin: '0 0 4px', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  aValiderLigne: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', minWidth: 0 },
  aValiderNom: { flex: 1, minWidth: 0, minHeight: 44, textAlign: 'left', background: 'transparent', borderWidth: 0, borderRadius: 0, fontFamily: 'var(--font)', fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer', overflowWrap: 'anywhere' },
  aValiderPlus: { alignSelf: 'flex-start', minHeight: 44, background: 'transparent', borderWidth: 0, fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--lien)', cursor: 'pointer', padding: '0 4px' },
  listeRecettes: { display: 'flex', flexDirection: 'column', marginTop: 10, maxHeight: '50vh', overflowY: 'auto', minWidth: 0 },
  ligneRecette: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, width: '100%', textAlign: 'left', background: 'transparent', borderWidth: 0, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', borderRadius: 0, fontFamily: 'var(--font)', fontSize: 'var(--t2)', color: 'var(--text)', cursor: 'pointer', padding: '0 4px' },
  ligneRecetteCat: { fontSize: 'var(--t1)', color: 'var(--text2)', flexShrink: 0 },
  vide: { margin: '12px 0', fontSize: 'var(--t2)', color: 'var(--text2)' },
  fInput:{padding:'9px 12px',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',color:'var(--text)',background: 'var(--surface)',fontFamily:'var(--font)',outline:'none',width:'100%',boxSizing:'border-box'},
  // Lot 15 du panel : choix d'une boisson de la carte dans le bloc d'un accord.
  choixBoutons:{display:'flex',flexWrap:'wrap',gap:8},
  accordLieNom:{minWidth:0,overflowWrap:'anywhere',padding:'9px 12px',borderRadius:'var(--r)',background:'var(--piste)',fontSize:'var(--t2)',color:'var(--text)'},
  choixBtn:{minHeight:44,padding:'0 14px',background:'var(--btn-fond)',borderWidth:1,borderStyle:'solid',borderColor:'var(--btn-bord)',borderRadius:'var(--r-full)',fontSize:'var(--t2)',fontWeight:'var(--g2)',color:'var(--btn-texte)',cursor:'pointer',fontFamily:'var(--font)',flexShrink:0},
  choixZone:{display:'flex',flexDirection:'column',gap:6,marginTop:6,minWidth:0},
  choixListe:{maxHeight:240,overflowY:'auto',overflowX:'hidden',borderRadius:'var(--r)',background:'var(--piste)'},
  choixCarte:{padding:'8px 12px 4px',fontSize:'var(--t1)',fontWeight:'var(--g2)',color:'var(--text3)'},
  choixLigne:{display:'block',width:'100%',minHeight:44,padding:'0 12px',textAlign:'left',background:'transparent',borderWidth:0,borderStyle:'none',borderRadius:0,fontSize:'var(--t2)',color:'var(--text)',cursor:'pointer',fontFamily:'var(--font)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'},
  choixVide:{margin:0,padding:12,fontSize:'var(--t2)',color:'var(--text2)'},
  smallBtn:{padding:'4px 10px',background: 'var(--btn-fond)',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color: 'var(--btn-texte)',cursor:'pointer',fontFamily:'var(--font)'},
  cancelBtn:{padding:'8px 16px',background: 'var(--btn-fond)',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)',color: 'var(--btn-texte)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',fontWeight: 'var(--g2)',cursor:'pointer',fontFamily:'var(--font)'},
  saveBtn:{padding:'9px 20px',background:'var(--accent)',color:'var(--on-accent)',border:'none',borderRadius: 'var(--r)',fontSize: 'var(--t2)',fontWeight: 'var(--g2)',cursor:'pointer',fontFamily:'var(--font)'},
};

export default FichesSalle;
