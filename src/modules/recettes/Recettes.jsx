import React from 'react';
import { getDemoData, canManageModule, getPermissionsForRole } from '../../data/demoData.js';
import { peutLireFichesParIA } from '../moduleConfig.js';
import { lireCarteAccueil } from './carteAccueil.js';
import { peutGererCartes } from './gardesRecettes.js';
import { notifyLegacy, readLegacyStorage } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';
import { dbService } from '../../services/dbService.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.js';
import { ALLERGENES_MAP, slug, buildRecettePdfData } from '../../utils/recettePdfData.js';
import { useCartes } from '../../hooks/useCartes.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import CarteTabBar from '../../components/cartes/CarteTabBar.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { categorieDuPlat, categoriesPresentes, platCatRank } from '../../utils/categoriesPlat.js';
import { makeSearchMatcher, normalizeSearch } from '../../utils/searchText.js';
import EtiquetteRapideModal from '../haccp/EtiquetteRapideModal.jsx';
import { ChevronDown, MoreHorizontal } from 'lucide-react';
import { BoutonActions, Fenetre, st as stF } from '../../components/ui/Fenetres.jsx';
import { peutOuvrirSection } from '../../components/ui/BoutonRegler.jsx';
import PiluleDeroulante from '../../components/ui/PiluleDeroulante.jsx';
import { ouvrirCompte } from '../../services/navigationService.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { detacherIngredient } from '../../services/prixResolution.js';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { fenetreOuverte } from '../../components/ui/fenetreOuverte.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { useEcranModule, ECRAN_ACCUEIL } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { useTeteModule } from '../../layouts/BordsTelephone.jsx';
import { useShell } from '../../layouts/ShellContext.js';
import ChoixEtiquette from './ChoixEtiquette.jsx';
import RechercheFiches from './RechercheFiches.jsx';
import { LigneACocher, TeteACocher } from './ListeACocher.jsx';
import FicheEditeur from './editeur/FicheEditeur.jsx';
import PlatFenetre from './editeur/PlatFenetre.jsx';
import PlatPicker from './editeur/PlatPicker.jsx';
import DetectionAllergenes from './editeur/DetectionAllergenes.jsx';
import { useSelection } from '../../hooks/useSelection.js';
import { SelectionToolbar } from '../../components/ui/SelectionToolbar.jsx';
import { copieRecette, effacerBrouillon, peutSupprimerRecette } from '../../utils/brouillonRecette.js';
import { quandRetoursArrives } from '../../services/historyNav.js';
import { readJson, readText, removeStorageKeys, UI_STORAGE_KEYS } from '../../utils/storage.js';
import { allerAncre } from '../../utils/ancreReglage.js';
import { confirmLegacy, getBrowserWindow } from '../../legacy/legacyApi.js';
import { useShellMode } from '../../hooks/useShellMode.js';
import { allergenesDuPlat, photoDeRecette, platsAEcrire, platsDeRecette } from '../../components/fiches/rangementFiches.js';
import { fichesDuPlat } from '../../components/fiches/colonnesFiches.js';
import VitrineCarte, { clePlat, sousRecettesDeLaCarte } from './VitrineCarte.jsx';
import FicheRecette from './FicheRecette.jsx';
import RangeeChoix from '../../components/fiches/RangeeChoix.jsx';
import ChoixAllergenes from '../../components/fiches/ChoixAllergenes.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { TeteFiches, useLargeur } from '../../components/fiches/ColonnesFiches.jsx';
import VitrineFiches, { fichesTrouvees } from './VitrineFiches.jsx';
import { peutModifierQr } from '../../qr/liensQr.js';

// Import de fiches (Gérer > Importer des fiches) : chargé à l'ouverture
// seulement, avec le lecteur Excel qu'il appelle.
const ImportLauncher = React.lazy(() => import('./import/ImportLauncher.jsx'));
const CartePourClient = React.lazy(() => import('./CartePourClient.jsx'));
// Carte interactive par QR (Gérer > Carte interactive) : l'éditeur des zones,
// chargé à l'ouverture de son écran seulement (pdf.js arrive avec l'import).
const EditeurCarteGraphique = React.lazy(() => import('./carteGraphique/EditeurCarteGraphique.jsx'));
// Carte digitale (Gérer > Carte digitale, lot 2 du 16.12.2026) : versions,
// épuisés du jour et suggestions, chargée à l'ouverture de son écran.
const CarteDigitale = React.lazy(() => import('./carteDigitale/CarteDigitale.jsx'));
// Chiffrage (droit d'action « chiffrage ») : chargé à l'ouverture de son
// écran seulement, la brigade ne reçoit jamais ce code.
const Chiffrage = React.lazy(() => import('./chiffrage/Chiffrage.jsx'));


// CARTES & RECETTES
// ALLERGENES_MAP, slug et buildRecettePdfData sont partagés avec le module
// Consultant via src/utils/recettePdfData.js (source unique de l'export fiche).

// Réessai des lectures après un échec réseau (réveil de tablette, coupure) :
// on double l'attente à chaque échec, plafonnée à 30 s.
// Raccourci « Étiquette » sur chaque recette : mêmes rôles que le poste
// d'étiquetage du module HACCP (canWrite), qui imprime par le même circuit.
const ROLES_ETIQUETTE = ['consultant', 'patron', 'resp_cuisine', 'cuisinier'];

// Les deux choix de la bande qui ne sont pas une catégorie de plats.
const TOUT = ':tout';
const SOUS_RECETTES = ':sous-recettes';

const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;

// Où en est une lecture, pour les lignes d'état : rien une fois lue ; sinon le
// chargement, ou le nouvel essai programmé après un échec (réveil, réseau).
const lectureEnCours = (status) => {
  if (status === 'ready') return null;
  return status === 'error' ? <>indisponible pour le moment. Nous réessayons.</> : <>Chargement…</>;
};

// Un nombre, un nom : jamais traduits.
const N = ({ children }) => <span data-no-translate="">{children}</span>;

// ─── PanneauEtat : ce qui se charge, ce qui manque, ce qui a échoué ───
// Un chargement en cours ou une lecture en échec ne doit JAMAIS s'afficher
// comme un établissement vide : la brigade croyait ses cartes perdues au
// réveil de la tablette.
const PanneauEtat = ({ titre = null, texte, onRetry = null, children = null, ...props }) => (
  <section className="bandeau" style={{ '--debord': 'var(--cf-bord, 0px)' }} {...props}>
    {titre && <h2 className="groupe-titre">{titre}</h2>}
    <p className="phrase" style={{ paddingBlock: '8px 14px' }}>{texte}</p>
    {onRetry && <Btn onClick={onRetry} style={{ marginLeft: -8 }}>Réessayer</Btn>}
    {children}
  </section>
);

// ─── DuplicateRecetteModal : modale de duplication vers plusieurs établissements ───
// Composant module-level (PAS imbriqué) pour éviter les remounts et stale closures.
const DuplicateRecetteModal = ({ recette, user, sourceEtab, onClose }) => {
  const legacySB = dbService.getBridge();
  const [accessibleEtabs, setAccessibleEtabs] = React.useState([]);
  const [existingByEtab, setExistingByEtab] = React.useState({}); // { etabId: existingRecetteRow|null }
  const [loading, setLoading] = React.useState(true);
  const [selectedEtabIds, setSelectedEtabIds] = React.useState(new Set());
  const [conflictMode, setConflictMode] = React.useState('rename'); // 'rename' | 'overwrite' | 'skip'
  const [opts, setOpts] = React.useState({
    ingredients: true,
    etapes: true,
    photos: true,
    allergenes: true,
  });
  const [saving, setSaving] = React.useState(false);

  // Charger les établissements accessibles au user au mount
  React.useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        if (!legacySB) { setLoading(false); return; }
        const all = await legacySB.db.listEtablissements();
        if (!mounted) return;
        // Filtre : exclure l'établissement source + ne garder que ceux où le user a accès
        const isConsultant = user?.role === 'consultant';
        const allowedIds = user?.etablissementIds || [];
        const list = (all || []).filter(e => {
          if (e.id === sourceEtab?.id) return false;
          if (isConsultant) return true;
          return allowedIds.includes(e.id);
        });
        setAccessibleEtabs(list);

        // Pour chaque étab, détecter si une recette du même nom existe
        const existing = {};
        await Promise.all(list.map(async (e) => {
          try {
            const recs = await legacySB.db.listRecettes(e.id);
            const found = (recs || []).find(r => (r.nom || '').trim().toLowerCase() === (recette.nom || '').trim().toLowerCase());
            existing[e.id] = found || null;
          } catch (err) {
            existing[e.id] = null;
          }
        }));
        if (mounted) setExistingByEtab(existing);
      } catch (err) {
        console.error('[DuplicateRecette] load etabs', err);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [sourceEtab?.id, recette?.nom, legacySB, user]);

  const toggleEtab = (id) => {
    setSelectedEtabIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const allSelected = accessibleEtabs.length > 0 && accessibleEtabs.every(e => selectedEtabIds.has(e.id));

  const handleDuplicate = async () => {
    if (selectedEtabIds.size === 0) { notifyLegacy('Sélectionnez au moins un établissement.', 'warning'); return; }
    if (!legacySB) { notifyLegacy('La base de données n’est pas disponible pour le moment.', 'error'); return; }

    setSaving(true);
    const successes = [];
    const failures = [];

    // Construit le payload à copier selon les options. Les champs non cochés sont vidés/zéroés.
    const buildPayload = (targetEtabId, overrideId, overrideNom) => ({
      // Si overwrite : on garde l'id existant pour upsert ; sinon nouvel id
      id: overrideId || ('rec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)),
      etablissementId: targetEtabId,
      nom: overrideNom || recette.nom,
      categorie: recette.categorie,
      portions: recette.portions,
      // Aucun prix ne part d'ici (décision du 27.10.2026) : le prix de vente
      // n'est pas transmis (enregistré à 0) et les prix des lignes repartent à
      // 0, à chiffrer dans l'établissement d'arrivée. Recopier les prix : Outils
      // consultant, Chiffrage, Transférer.
      tempsPreparation: recette.tempsPreparation || 0,
      tempsCuisson: recette.tempsCuisson || 0,
      tempsTotal: recette.tempsTotal || 0,
      statut: 'brouillon', // une copie commence en brouillon pour validation côté étab cible
      version: 1,
      allergenesIds: opts.allergenes ? (recette.allergenesIds || []) : [],
      notesConsultant: recette.notesConsultant || '',
      dressage: recette.dressage || '',
      conservation: recette.conservation || '',
      // Flag congélation : suit la recette source (null = à qualifier).
      congelable: recette.congelable ?? null,
      ingredients: opts.ingredients
        ? (recette.ingredients || []).map(detacherIngredient)
        : [],
      etapes: opts.etapes ? (recette.etapes || []) : [],
      modifiePar: user?.id || null,
      photoUrl: opts.photos ? (recette.photoUrl || null) : null,
    });

    for (const etabId of selectedEtabIds) {
      const targetEtab = accessibleEtabs.find(e => e.id === etabId);
      const existing = existingByEtab[etabId];
      try {
        if (existing && conflictMode === 'skip') {
          failures.push({ etabId, etabNom: targetEtab?.nom, reason: 'ignoré (recette déjà présente)' });
          continue;
        }
        let payload;
        if (existing && conflictMode === 'overwrite') {
          payload = buildPayload(etabId, existing.id, existing.nom);
        } else if (existing && conflictMode === 'rename') {
          payload = buildPayload(etabId, null, `${recette.nom} (copie)`);
        } else {
          payload = buildPayload(etabId, null, null);
        }
        const saved = await legacySB.db.upsertRecette(payload);
        successes.push({ etabId, etabNom: targetEtab?.nom, recetteId: saved?.id });
      } catch (err) {
        console.error('[DuplicateRecette] target', etabId, err);
        failures.push({ etabId, etabNom: targetEtab?.nom, reason: messageErreur(err, 'recettes', 'Vos modifications n’ont pas été enregistrées.') });
      }
    }

    setSaving(false);

    if (successes.length > 0) {
      const list = successes.map(s => s.etabNom).filter(Boolean).join(', ');
      notifyLegacy(`"${recette.nom}" dupliquée vers ${successes.length} établissement${successes.length > 1 ? 's' : ''} : ${list}`, 'success');
    }
    if (failures.length > 0) {
      const list = failures.map(f => `${f.etabNom} (${f.reason})`).join(' ; ');
      notifyLegacy(`Nous n’avons pas pu créer la copie : ${list}.`, 'warning');
    }
    if (successes.length > 0) onClose();
  };

  // Fenetre : portail, rôle de dialogue, Échap, « × » nommé, geste retour. La
  // fermeture reste possible pendant la duplication, qui se poursuit.
  const nb = selectedEtabIds.size;
  const dejaLa = [...selectedEtabIds].some(id => existingByEtab[id]);
  return (
    <Fenetre
      id="recette-dupliquer"
      titre="Dupliquer vers…"
      sousTitre={recette.nom}
      onClose={onClose}
      largeur={520}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={handleDuplicate} disabled={!nb || saving}>
            {saving ? 'Duplication…' : nb > 1 ? <span><span>Dupliquer vers</span> <N>{nb}</N> <span>établissements</span></span> : 'Dupliquer'}
          </Btn>
        </>
      )}
    >
      {loading && <p className="phrase" role="status">Nous récupérons la liste de vos établissements…</p>}
      {!loading && accessibleEtabs.length === 0 && (
        <p className="phrase">Vous n’avez accès à aucun autre établissement.</p>
      )}
      {!loading && accessibleEtabs.length > 0 && (
        <>
          <div>
            <div className="cocher-tete" data-sous="">
              <span className="cocher-nom">Vers quels établissements</span>
              {accessibleEtabs.length > 2 && (
                <Btn onClick={() => setSelectedEtabIds(allSelected ? new Set() : new Set(accessibleEtabs.map(e => e.id)))}>
                  {allSelected ? 'Tout décocher' : 'Tout cocher'}
                </Btn>
              )}
            </div>
            <div className="cases">
              {accessibleEtabs.map(e => (
                <label key={e.id}>
                  <input type="checkbox" checked={selectedEtabIds.has(e.id)} onChange={() => toggleEtab(e.id)} />
                  <span>
                    <N>{e.nom}</N>
                    {existingByEtab[e.id] && <span className="cases-aide">La recette y existe déjà.</span>}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <p style={stF.label}>Éléments à copier</p>
            <div className="cases">
              {[
                { key: 'ingredients', label: 'Ingrédients' },
                { key: 'etapes', label: 'Étapes de préparation' },
                { key: 'photos', label: 'Photo' },
                { key: 'allergenes', label: 'Allergènes' },
              ].map(o => (
                <label key={o.key}>
                  <input type="checkbox" checked={!!opts[o.key]} onChange={e => setOpts(prev => ({ ...prev, [o.key]: e.target.checked }))} />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            <p style={stF.remarque}>La copie arrive en brouillon, sans aucun prix.</p>
          </div>

          {dejaLa && (
            <div>
              <p style={stF.label}>Si la recette existe déjà</p>
              <div className="cases cases--une">
                {[
                  { v: 'rename', label: 'Ajouter une copie', aide: <>« <span>{recette.nom}</span> (copie) »</> },
                  { v: 'overwrite', label: 'Remplacer la recette', aide: 'Contenu actuel perdu' },
                  { v: 'skip', label: 'Ne rien changer' },
                ].map(o => (
                  <label key={o.v}>
                    <input type="radio" name="dupRecConflictMode" value={o.v} checked={conflictMode === o.v} onChange={() => setConflictMode(o.v)} />
                    <span>{o.label}{o.aide && <span className="cases-aide">{o.aide}</span>}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </Fenetre>
  );
};

// ─── Export multiple : une carte entière, des plats ou des recettes, rangés par catégories ───
// Les trois onglets alimentent UNE même sélection (cumulable) ; les doublons
// sont retirés à l'export : une recette cochée ET présente via une carte ou un
// plat sélectionné ne sort qu'une seule fois. L'ordre des pages du PDF suit le
// rangement affiché : cartes (catégorie > ordre du plat > ordre des recettes),
// puis plats, puis recettes individuelles.
// Ordre des pages = ordre de service du référentiel partagé (Entrées → Menus).
// Les catégories de recette qui n'y figurent pas (Sauces, Fonds, Garnitures…)
// passent en fin de liste, rangées entre elles par ordre alphabétique.
const exportCatRank = platCatRank;

const ExportMultipleModal = ({ cartes, plats, recettes, etablissement, onClose }) => {
  const [tab, setTab] = React.useState('cartes'); // 'cartes' | 'plats' | 'recettes'
  const [query, setQuery] = React.useState('');
  const [selCartes, setSelCartes] = React.useState(() => new Set());
  const [selPlats, setSelPlats] = React.useState(() => new Set());
  const [selRecettes, setSelRecettes] = React.useState(() => new Set());
  const [expandedCartes, setExpandedCartes] = React.useState(() => new Set());
  const [busy, setBusy] = React.useState(false);

  const match = makeSearchMatcher(query);
  const q = match.active;

  const recetteById = React.useMemo(() => {
    const m = new Map();
    (recettes || []).forEach(r => m.set(r.id, r));
    return m;
  }, [recettes]);

  const platsActifs = React.useMemo(() => (plats || []).filter(p => p.actif !== false), [plats]);

  // Recettes d'un plat, dans l'ordre de composition (les archivées sont déjà exclues en amont).
  const recettesDuPlat = React.useMemo(() => {
    const m = new Map();
    platsActifs.forEach(p => m.set(p.id,
      (p.recettes || [])
        .slice()
        .sort((a, b) => (a.ordre || 0) - (b.ordre || 0))
        .map(pr => recetteById.get(pr.recetteId))
        .filter(Boolean)
    ));
    return m;
  }, [platsActifs, recetteById]);

  // Plats d'une carte, rangés par catégorie puis ordre : c'est aussi l'ordre des pages du PDF.
  const platsDeCarte = React.useMemo(() => {
    const m = new Map();
    (cartes || []).forEach(c => m.set(c.id,
      platsActifs
        .filter(p => (p.carteIds || []).includes(c.id))
        .sort((a, b) =>
          exportCatRank(a.categorie) - exportCatRank(b.categorie) ||
          (a.ordre || 0) - (b.ordre || 0) ||
          (a.nom || '').localeCompare(b.nom || ''))
    ));
    return m;
  }, [cartes, platsActifs]);

  const fichesDeCarte = (carteId) => {
    const seen = new Set();
    (platsDeCarte.get(carteId) || []).forEach(p => (recettesDuPlat.get(p.id) || []).forEach(r => seen.add(r.id)));
    return seen.size;
  };

  // Ce que les cartes / plats cochés couvrent déjà : alimente les badges « déjà inclus ».
  const couverture = React.useMemo(() => {
    const platIds = new Set();
    const recetteIds = new Set();
    (cartes || []).filter(c => selCartes.has(c.id)).forEach(c =>
      (platsDeCarte.get(c.id) || []).forEach(p => {
        platIds.add(p.id);
        (recettesDuPlat.get(p.id) || []).forEach(r => recetteIds.add(r.id));
      }));
    platsActifs.filter(p => selPlats.has(p.id)).forEach(p =>
      (recettesDuPlat.get(p.id) || []).forEach(r => recetteIds.add(r.id)));
    return { platIds, recetteIds };
  }, [cartes, platsActifs, selCartes, selPlats, platsDeCarte, recettesDuPlat]);

  const toggleSet = (setter, id) => setter(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // ── Sélection effective → liste ordonnée et dédupliquée des fiches à exporter ──
  const selectedCartesList = (cartes || []).filter(c => selCartes.has(c.id));
  const selectedPlatsList = platsActifs
    .filter(p => selPlats.has(p.id))
    .sort((a, b) => exportCatRank(a.categorie) - exportCatRank(b.categorie) || (a.ordre || 0) - (b.ordre || 0));
  const selectedRecettesList = (recettes || [])
    .filter(r => selRecettes.has(r.id))
    .sort((a, b) => exportCatRank(a.categorie) - exportCatRank(b.categorie) || (a.nom || '').localeCompare(b.nom || ''));

  const fichesFinales = (() => {
    const seen = new Set();
    const out = [];
    const push = (r) => { if (r && !seen.has(r.id)) { seen.add(r.id); out.push(r); } };
    selectedCartesList.forEach(c => (platsDeCarte.get(c.id) || []).forEach(p => (recettesDuPlat.get(p.id) || []).forEach(push)));
    selectedPlatsList.forEach(p => (recettesDuPlat.get(p.id) || []).forEach(push));
    selectedRecettesList.forEach(push);
    return out;
  })();
  const count = fichesFinales.length;
  const hasSelection = selectedCartesList.length + selectedPlatsList.length + selectedRecettesList.length > 0;

  // ── Listes affichées : filtrées par la recherche (sans accents), groupées par catégorie ──
  const groupByCat = (items) => {
    const m = new Map();
    items.forEach(it => {
      const cat = it.categorie || 'Autres';
      if (!m.has(cat)) m.set(cat, []);
      m.get(cat).push(it);
    });
    return [...m.entries()].sort((a, b) => exportCatRank(a[0]) - exportCatRank(b[0]) || a[0].localeCompare(b[0]));
  };

  const cartesVisibles = (cartes || []).filter(c => match(c.nom));
  const platGroups = groupByCat(platsActifs
    .filter(p => match(p.nom))
    .slice()
    .sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || (a.nom || '').localeCompare(b.nom || '')));
  const recetteGroups = groupByCat((recettes || [])
    .filter(r => match(r.nom))
    .slice()
    .sort((a, b) => (a.nom || '').localeCompare(b.nom || '')));

  const toggleAllPlats = (items) => {
    const eligibles = items.filter(p => (recettesDuPlat.get(p.id) || []).length > 0);
    const allOn = eligibles.length > 0 && eligibles.every(p => selPlats.has(p.id));
    setSelPlats(prev => {
      const next = new Set(prev);
      eligibles.forEach(p => { if (allOn) next.delete(p.id); else next.add(p.id); });
      return next;
    });
  };
  const toggleAllRecettes = (items) => {
    const allOn = items.length > 0 && items.every(r => selRecettes.has(r.id));
    setSelRecettes(prev => {
      const next = new Set(prev);
      items.forEach(r => { if (allOn) next.delete(r.id); else next.add(r.id); });
      return next;
    });
  };

  const handleExport = async () => {
    if (!count || busy) return;
    if (!pdfUtils?.exportRecettesPdf) { notifyLegacy('L’export PDF n’est pas disponible pour le moment.', 'error'); return; }
    // Fiches de production : jamais de food cost (cf. FicheRecette).
    const data = fichesFinales.map(r => buildRecettePdfData(r));

    let filename = `Fiches_${count}_recettes.pdf`;
    if (selectedCartesList.length === 1 && !selectedPlatsList.length && !selectedRecettesList.length) {
      filename = `Carte_${slug(selectedCartesList[0].nom)}.pdf`;
    } else if (!selectedCartesList.length && selectedPlatsList.length === 1 && !selectedRecettesList.length) {
      filename = `Plat_${slug(selectedPlatsList[0].nom)}.pdf`;
    } else if (count === 1) {
      filename = `Fiche_${slug(fichesFinales[0].nom)}.pdf`;
    }

    setBusy(true);
    try {
      await pdfUtils.exportRecettesPdf(data, { etablissement, filename });
      notifyLegacy(`Export PDF généré (${count} fiche${count > 1 ? 's' : ''}).`, 'success');
      onClose();
    } catch (e) {
      /* notify déjà géré dans le service */
    } finally {
      setBusy(false);
    }
  };

  const toutDecocher = () => { setSelCartes(new Set()); setSelPlats(new Set()); setSelRecettes(new Set()); };
  const rienTrouve = q ? <p className="phrase">Nous n’avons trouvé aucun résultat pour « <N>{query.trim()}</N> ». Essayez un autre terme.</p> : null;
  const onglet = (id, nom, n) => ({ id, label: n ? <>{nom} <N>{n}</N></> : nom });

  // La liste défile seule (.cocher) : les onglets, le champ et le pied de la
  // fenêtre restent en vue pendant qu'on la parcourt.
  return (
    <Fenetre
      id="recettes-exporter"
      titre="Exporter des fiches"
      sousTitre="Retrouvez vos fiches dans un seul PDF, à raison d’une fiche par page."
      onClose={onClose}
      largeur={620}
      pied={(
        <>
          {hasSelection && <Btn onClick={toutDecocher} style={{ marginRight: 'auto' }}>Tout décocher</Btn>}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={handleExport} disabled={count === 0 || busy}>
            {busy ? 'Nous préparons le PDF…' : count ? <span><span>Exporter</span> <N>{count}</N> <span>{count > 1 ? 'fiches' : 'fiche'}</span></span> : 'Exporter'}
          </Btn>
        </>
      )}
    >
      <div>
        <SegmentedTabs
          size="sm"
          active={tab}
          onChange={setTab}
          tabs={[
            onglet('cartes', 'Cartes', selCartes.size),
            onglet('plats', 'Plats', selPlats.size),
            onglet('recettes', 'Recettes', selRecettes.size),
          ]}
        />
      </div>
      <ChampRecherche
        value={query}
        onChange={setQuery}
        placeholder={tab === 'cartes' ? 'Rechercher une carte…' : tab === 'plats' ? 'Rechercher un plat…' : 'Rechercher une recette…'}
        style={{ flex: 'none', maxWidth: 'none' }}
      />

      <div className="cocher">
        {tab === 'cartes' && cartesVisibles.length === 0 && (rienTrouve || <p className="phrase">Cet établissement n’a pas encore de carte.</p>)}
        {tab === 'cartes' && cartesVisibles.map(c => {
          const platsC = platsDeCarte.get(c.id) || [];
          const nFiches = fichesDeCarte(c.id);
          const ouverte = expandedCartes.has(c.id);
          return (
            <div key={c.id}>
              <LigneACocher
                nom={c.nom}
                detail={<><N>{platsC.length}</N> <span>{platsC.length > 1 ? 'plats' : 'plat'}</span></>}
                droite={<><N>{nFiches}</N> <span>{nFiches > 1 ? 'fiches' : 'fiche'}</span></>}
                coche={selCartes.has(c.id)}
                vide={nFiches === 0}
                onBasculer={() => toggleSet(setSelCartes, c.id)}
                geste={platsC.length > 0 && (
                  <button type="button" className="picto cocher-ouvrir" aria-expanded={ouverte} aria-label={ouverte ? 'Masquer les plats' : 'Voir les plats'} onClick={() => toggleSet(setExpandedCartes, c.id)}>
                    <ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              />
              {ouverte && (
                <div className="cocher-dedans">
                  {groupByCat(platsC).map(([cat, items]) => (
                    <div key={cat}>
                      <p>{cat}</p>
                      {items.map(p => {
                        const recs = recettesDuPlat.get(p.id) || [];
                        return (
                          <div key={p.id}>
                            <b>{p.nom}</b>{' : '}
                            {recs.length
                              ? recs.map((r, i) => <React.Fragment key={r.id}>{i > 0 && ', '}<span>{r.nom}</span></React.Fragment>)
                              : <span>Vous n’avez pas encore de fiche.</span>}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {tab === 'plats' && platGroups.length === 0 && (rienTrouve || <p className="phrase">Vous n’avez pas encore de plat. Vous pouvez en créer un dans Cartes & Recettes.</p>)}
        {tab === 'plats' && platGroups.map(([cat, items]) => {
          const eligibles = items.filter(p => (recettesDuPlat.get(p.id) || []).length > 0);
          return (
            <div key={cat}>
              <TeteACocher
                titre={cat}
                n={items.length}
                tout={eligibles.length > 1 ? { coche: eligibles.every(p => selPlats.has(p.id)), basculer: () => toggleAllPlats(items) } : null}
              />
              {items.map(p => {
                const n = (recettesDuPlat.get(p.id) || []).length;
                return (
                  <LigneACocher
                    key={p.id}
                    nom={p.nom}
                    detail={couverture.platIds.has(p.id) ? 'Déjà pris avec sa carte' : null}
                    droite={<><N>{n}</N> <span>{n > 1 ? 'fiches' : 'fiche'}</span></>}
                    coche={selPlats.has(p.id)}
                    vide={n === 0}
                    onBasculer={() => toggleSet(setSelPlats, p.id)}
                  />
                );
              })}
            </div>
          );
        })}

        {tab === 'recettes' && recetteGroups.length === 0 && (rienTrouve || <p className="phrase">Aucune recette pour le moment. Vous pouvez créer votre première fiche dans Cartes & Recettes.</p>)}
        {tab === 'recettes' && recetteGroups.map(([cat, items]) => (
          <div key={cat}>
            <TeteACocher
              titre={cat}
              n={items.length}
              tout={items.length > 1 ? { coche: items.every(r => selRecettes.has(r.id)), basculer: () => toggleAllRecettes(items) } : null}
            />
            {items.map(r => (
              <LigneACocher
                key={r.id}
                nom={r.nom}
                detail={couverture.recetteIds.has(r.id) ? 'Déjà prise avec son plat ou sa carte' : null}
                droite={r.portions ? <><N>{r.portions}</N> <span>{r.portions > 1 ? 'portions' : 'portion'}</span></> : null}
                coche={selRecettes.has(r.id)}
                onBasculer={() => toggleSet(setSelRecettes, r.id)}
              />
            ))}
          </div>
        ))}
      </div>
    </Fenetre>
  );
};

// ─── IngredientSearchModal : « où se trouve cet ingrédient / allergène ? » ───
// Cherche un terme (ex. « poivre », « gluten ») dans TOUTES les recettes de
// l'établissement et liste précisément lesquelles le contiennent (ingrédient
// matché + allergènes déclarés + plat(s) de rattachement).
const IngredientSearchModal = ({ recettes, recettesCachees = [], plats, onPick, onClose }) => {
  const [query, setQuery] = React.useState('');

  // plat(s) contenant chaque recette → contexte d'affichage
  const platsByRecette = React.useMemo(() => {
    const m = new Map();
    (plats || []).forEach(p => (p.recettes || []).forEach(pr => {
      if (!m.has(pr.recetteId)) m.set(pr.recetteId, []);
      m.get(pr.recetteId).push(p.nom);
    }));
    return m;
  }, [plats]);

  const q = normalizeSearch(query.trim());
  const results = React.useMemo(() => {
    if (q.length < 2) return [];
    // Par mots : « beurre doux » trouve « Doux beurre » et « Beurre demi-sel doux ».
    const match = makeSearchMatcher(q);
    const chercher = (r, cachee) => {
      const matchedIngs = (r.ingredients || []).filter(i => match(i.nom));
      const matchedAllerg = (r.allergenesIds || []).filter(a => match(ALLERGENES_MAP[a] || a));
      if (!matchedIngs.length && !matchedAllerg.length) return null;
      return { recette: r, matchedIngs, matchedAllerg, cachee };
    };
    // Une recette cachée n'est ni listée ni ouvrable, mais si elle entre dans
    // un plat, ce plat doit ressortir : c'est la question posée en salle
    // (« y a-t-il du gluten dans ce plat ? »).
    return [
      ...(recettes || []).map(r => chercher(r, false)),
      ...(recettesCachees || []).filter(r => platsByRecette.has(r.id)).map(r => chercher(r, true)),
    ].filter(Boolean);
  }, [q, recettes, recettesCachees, platsByRecette]);

  // Au doigt, le clavier cacherait le damier : le champ ne prend pas la main.
  const [auDoigt] = React.useState(() => Boolean(getBrowserWindow()?.matchMedia?.('(pointer: coarse)').matches));
  const cherche = q.length >= 2;

  // Tant que rien n'est écrit, les quatorze allergènes à toucher ; puis les
  // recettes qui contiennent ce qu'on cherche, une par ligne.
  return (
    <Fenetre
      id="recettes-recherche-allergene"
      titre="Allergène ou ingrédient"
      // titre-libre : formulation validée par Jérémy, 24.12.2026.
      sousTitre="Les recettes dans lesquelles vous l’utilisez"
      onClose={onClose}
      largeur={640}
    >
      <ChampRecherche
        autoFocus={!auDoigt}
        value={query}
        onChange={setQuery}
        placeholder="Poivre, noisette, crème…"
        libelle="Allergène ou ingrédient"
        style={{ flex: 'none', maxWidth: 'none' }}
      />
      <div className="cher-liste">
        {!cherche && <ChoixAllergenes choisis={[]} onBasculer={(id) => setQuery(ALLERGENES_MAP[id] || id)} />}
        {cherche && (
          <>
            <div className="pile-tete">
              <p className="phrase" role="status" style={{ flex: '1 1 180px' }}>
                {results.length === 0
                  ? <><span>Nous n’avons trouvé aucune recette contenant</span> <N>« {query.trim()} »</N>.</>
                  : <><N>{results.length}</N> <span>{results.length > 1 ? 'recettes contiennent' : 'recette contient'}</span> <N>« {query.trim()} »</N></>}
              </p>
              <Btn onClick={() => setQuery('')}>Allergènes</Btn>
            </div>
            <div className="fenetre-bandes">
              <div className="bandes">
                {results.map(({ recette, matchedIngs, cachee }) => {
                  const inPlats = platsByRecette.get(recette.id) || [];
                  // Recette cachée : on nomme le plat, pas la préparation, et la
                  // ligne n'ouvre rien (ni fiche, ni quantités).
                  const trouve = (
                    <>
                      {cachee
                        ? <span className="rangee-detail">Une préparation que la bibliothèque ne montre pas.</span>
                        : <span className="rangee-detail"><span>{recette.categorie}</span>{inPlats.length > 0 && <>, <span>dans</span> {inPlats.map((p, i) => <React.Fragment key={i}>{i > 0 && ', '}<span>{p}</span></React.Fragment>)}</>}</span>}
                      {matchedIngs.length > 0 && (
                        <span className="rangee-detail" style={{ display: 'block' }}>
                          {matchedIngs.map((i, k) => (
                            <React.Fragment key={i.id || k}>
                              {k > 0 && ', '}<b style={{ color: 'var(--text)', fontWeight: 'var(--g2)' }}>{i.nom}</b>
                              {!cachee && i.quantite ? <> <N>{i.quantite} {i.unite || ''}</N></> : null}
                            </React.Fragment>
                          ))}
                        </span>
                      )}
                    </>
                  );
                  return (
                    <Rangee
                      key={recette.id}
                      titre={cachee ? inPlats.join(', ') : recette.nom}
                      detail={trouve}
                      onClick={cachee ? null : () => { onPick(recette); onClose(); }}
                    />
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </Fenetre>
  );
};

const Recettes = ({ user, etablissement }) => {
  const etabId = etablissement?.id || 'etab-1';
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const isMobile = useIsMobile();
  const online = useOnlineStatus();
  // Onglet actif : id d'une carte, ou 'recettes' (bibliothèque).
  // Démarre vide → l'effet ci-dessous bascule sur la 1re carte une fois chargée
  // (comportement historique : on atterrit sur la carte, pas la bibliothèque).
  const LIBRARY_TAB = 'recettes';
  const [activeTab, setActiveTab] = React.useState('');
  const [selectedRecette, setSelectedRecette] = React.useState(null);
  // Le plat d'où la fiche a été ouverte : ses sous-recettes et ses voisins sur
  // la carte y restent à un toucher. Nul depuis la bibliothèque.
  const [platOuvertId, setPlatOuvertId] = React.useState(null);
  // Fiche à dupliquer vers un autre établissement (fenêtre ouverte).
  const [aDupliquer, setADupliquer] = React.useState(null);
  const [search, setSearch] = React.useState('');
  // Affichage de la carte : tous les plats, une catégorie de plats, ou toutes
  // les sous-recettes (null : tous les plats). Le filtre par catégorie
  // ne sert qu'aux sous-recettes. Et les crayons posés sur les plats par
  // « Modifier les plats » du menu Gérer.
  const [ongletVoulu, setOngletVoulu] = React.useState(null);
  const [catFilter, setCatFilter] = React.useState('Tous');
  const [crayons, setCrayons] = React.useState(false);
  const [pageRef, largeurPage] = useLargeur();
  const shellMode = useShellMode();
  const ouvrirTutoriel = useShell()?.ouvrirTutoriel;
  const telephone = shellMode === 'telephone';
  const peutRegler = peutOuvrirSection('cartes', { user, etablissement, shellMode });
  const perms = getPermissionsForRole(user.role);
  const canManageCartes = peutGererCartes(user.role);
  // Créer, modifier, dupliquer les fiches et les plats (éditeur venu des Outils
  // consultant le 27.10.2026) : droit d'action « fiches » ET « Modifier » du
  // module. Garde de présentation : la base n'en vérifie pas d'autre que
  // l'établissement.
  const canFiches = canManageCartes && canManageModule(user.role, 'fiches');
  // Chiffrer (coûts, prix de vente, marges) : droit d'action « chiffrage »,
  // consultant et patron par défaut, réglable par personne (une comptable,
  // une directrice). Écran à part, jamais dans la carte ni dans la fiche.
  const canChiffrer = canManageModule(user.role, 'chiffrage');
  // Fiche ouverte à l'arrivée sur l'écran Chiffrage (depuis une fiche, ou au
  // retour de l'éditeur ouvert depuis le Chiffrage).
  const [ficheChiffrage, setFicheChiffrage] = React.useState(null);
  // Cacher une carte est réservé au consultant : lui seul continue de la voir.
  const isConsultant = user.role === 'consultant';
  // Le raccourci suit aussi l'accès au module HACCP : un rôle à qui on a retiré
  // HACCP n'imprime pas d'étiquettes d'autocontrôle depuis les recettes.
  const canEtiqueter = ROLES_ETIQUETTE.includes(user.role) && perms.haccp !== false;
  // Recette dont la fenêtre d'étiquette est ouverte depuis la liste.
  const [etiquetteRecette, setEtiquetteRecette] = React.useState(null);
  // Éditeur ouvert : { id, nomEnMain } (nom sélectionné pour une fiche neuve
  // ou une copie). Il se pose au-dessus de l'écran ou de la fiche ouverte, avec
  // sa propre entrée d'historique : un retour le referme, un second referme la
  // fiche.
  const [edition, setEdition] = React.useState(null);
  // Fenêtre du plat : { plat } pour modifier, { carteId } pour un plat neuf.
  const [platEdite, setPlatEdite] = React.useState(null);
  // Bibliothèque : sélection de fiches (rattacher, archiver, supprimer), ouverte
  // par le menu « Gérer ».
  const selection = useSelection();
  const [selectionOccupee, setSelectionOccupee] = React.useState(false);
  const [rattacherSelection, setRattacherSelection] = React.useState(false);
  const [voirArchivees, setVoirArchivees] = React.useState(false);
  // Section « Tous les plats » de la bibliothèque (droit « fiches »), repliée.
  const [voirPlats, setVoirPlats] = React.useState(false);

  // Cartes (menus) de l'établissement - source unique partagée + realtime.
  // `cartesStatus` distingue « pas encore chargé / lecture en échec » de
  // « réellement aucune carte » : au réveil d'une tablette la lecture peut
  // repartir en 401 et il ne faut surtout pas annoncer un établissement vide.
  // Le rôle est passé au hook : les cartes cachées ne sont servies qu'au consultant.
  // Cartes de mets seulement : les cartes de boissons vivent dans la Carte des
  // boissons (genre 'boissons'), avec leurs prix, et n'entrent pas ici.
  const { cartes, archivedCartes, idsBoissons, status: cartesStatus, reload: reloadCartes,
          addCarte, renameCarte, archiveCarte, masquerCarte, deleteCarte } = useCartes(etabId, { role: user.role });

  // Chargement Supabase + Realtime (fallback localStorage si pas configuré)
  const [recettes, setRecettes] = React.useState([]);
  const [platsLus, setPlats] = React.useState([]);
  // Une boisson rangée seulement sur des cartes de boissons sort de tout le
  // module (vitrines, bibliothèque, « Hors carte », plats à compléter,
  // exports) : sinon chaque bouteille sans fiche tomberait en « Hors carte ».
  // Un plat sans carte reste, un plat aussi posé sur une carte de mets reste.
  // Les fiches des cocktails restent dans la bibliothèque (recettes non filtrées).
  const plats = React.useMemo(
    () => (idsBoissons.size
      ? platsLus.filter(p => !((p.carteIds || []).length && (p.carteIds || []).every(id => idsBoissons.has(id))))
      : platsLus),
    [platsLus, idsBoissons],
  );
  // Même contrat que cartesStatus, pour les recettes et les plats.
  const [dataStatus, setDataStatus] = React.useState(() => (legacySB ? 'loading' : 'ready'));
  const reloadDataRef = React.useRef(null);
  // Écritures de l'éditeur de fiches : une lecture partie avant la fin de l'une
  // d'elles montre l'ancienne version, elle se refait au lieu de s'appliquer.
  const ecrituresRef = React.useRef({ enCours: 0, finies: 0, lectures: 0, lue: 0, aRelire: false });
  const surEcriture = React.useCallback((debut) => {
    const e = ecrituresRef.current;
    e.enCours += debut ? 1 : -1;
    if (debut) return;
    e.finies += 1;
    if (!e.enCours && e.aRelire) { e.aRelire = false; reloadDataRef.current?.(); }
  }, []);
  const [showExportModal, setShowExportModal] = React.useState(false);
  const [showCarteClient, setShowCarteClient] = React.useState(false);
  const [showIngredientSearch, setShowIngredientSearch] = React.useState(false);
  const [showImport, setShowImport] = React.useState(false);

  // Écran du module : l'écran d'arrivée (la carte du moment, la recherche, les
  // actions et la gestion, sur place), et l'écran « Étiquette », qui garde
  // sa liste ouverte d'une étiquette à la suivante. Le geste retour, Échap et
  // « Retour » ramènent de l'étiquette à l'écran d'arrivée, qui garde sa carte
  // et sa recherche. Aucun écran n'est repris d'une visite à l'autre : le
  // module s'ouvre toujours sur l'écran d'arrivée (une clé sc_recettes_ecran
  // d'avant, « carte » ou « chercher », y ramène).
  const { ecran, setEcran, retourAccueil } = useEcranModule('recettes', {
    surRetour: () => setEtiquetteRecette(null),
  });
  // Fenêtres de la barre des cartes (ajouter, modifier, ordre, archives) et
  // détection des allergènes : ouvertes depuis le menu « Gérer ».
  const barreCartesRef = React.useRef(null);
  const detectionRef = React.useRef(null);

  // Fiche ouverte : le geste retour et Échap la referment vers l'écran d'où
  // elle a été ouverte, comme son bouton « Retour ». Échap ne fait rien dans
  // un champ ni sous une fenêtre : une Fenetre se ferme seule, la fenêtre
  // d'étiquette (qui n'en est pas une) reste ouverte comme aujourd'hui, au lieu
  // que l'écran parte sous elle. Elle se reconnaît à ce qu'elle est rendue dans
  // le module (<main>), là où une Fenetre passe en portail sous <body>.
  const fermerFiche = React.useCallback(() => setSelectedRecette(null), []);
  useBackLayer(Boolean(selectedRecette), fermerFiche, 'recettes-fiche');

  // Au retour d'une fiche, l'écran revient là où on l'a quitté (la fiche
  // s'ouvre en haut de page et remet à zéro le défilement de ses parents).
  // À l'ouverture, le défilement de chaque parent qui défile est retenu ; au
  // retour, il est remis tel quel : la bibliothèque et la recherche
  // Allergènes retrouvent leur ligne. La clé dit en plus quelle vignette a
  // été quittée : « plat:<id> » sur une carte, « fiche:<id> » dans la
  // bibliothèque ; si elle n'est plus à l'écran
  // après la remise (liste relue entre-temps), elle y est ramenée. Même motif
  // que les Fiches salle.
  const racineRef = React.useRef(null);
  const ficheQuitteeRef = React.useRef(null);
  const vignetteQuitteeRef = React.useRef(null);
  const defilementQuitteRef = React.useRef(null);
  const ouvrirFiche = React.useCallback((r, cle = null, plat = null) => {
    const parents = [];
    for (let el = racineRef.current?.parentElement; el; el = el.parentElement) if (el.scrollTop > 0) parents.push([el, el.scrollTop]);
    defilementQuitteRef.current = { parents, fenetre: window.scrollY };
    ficheQuitteeRef.current = cle;
    setPlatOuvertId(plat?.id || null);
    setSelectedRecette(r);
  }, []);
  React.useLayoutEffect(() => {
    if (selectedRecette || edition) return;
    const defilement = defilementQuitteRef.current;
    const cle = ficheQuitteeRef.current;
    defilementQuitteRef.current = null;
    ficheQuitteeRef.current = null;
    if (defilement) {
      defilement.parents.forEach(([el, haut]) => { if (el.isConnected) el.scrollTop = haut; });
      if (defilement.fenetre > 0) window.scrollTo(0, defilement.fenetre);
    }
    const el = cle ? vignetteQuitteeRef.current : null;
    const r = el?.getBoundingClientRect();
    if (r && (r.top < 0 || r.bottom > window.innerHeight)) el.scrollIntoView({ block: 'center' });
  }, [selectedRecette, edition]);
  // Retour par un geste, un champ encore actif : on le quitte d'abord, sa frappe
  // en attente part par le chemin habituel.
  const fermerEditeur = React.useCallback(() => { document.activeElement?.blur?.(); setEdition(null); }, []);
  useBackLayer(Boolean(edition), fermerEditeur, 'recettes-editeur');
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive || (!selectedRecette && !etiquetteRecette && !edition)) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (fenetreOuverte('[data-fenetre]')) return;
      if (fenetreOuverte('main .modal-sheet-overlay, main .modal-full-overlay')) { e.preventDefault(); return; }
      if ((!selectedRecette && !edition) || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      e.preventDefault();
      // L'éditeur d'abord : Échap revient à la fiche, un second Échap la referme.
      if (edition) fermerEditeur(); else fermerFiche();
    };
    // Phase de capture : passe avant le retour à l'écran d'arrivée
    // (useEcranModule), qui laisse la main à un Échap déjà traité.
    document.addEventListener('keydown', echap, true);
    return () => document.removeEventListener('keydown', echap, true);
  }, [pageActive, selectedRecette, etiquetteRecette, edition, fermerFiche, fermerEditeur]);

  // Fiche supprimée depuis l'éditeur : l'éditeur se referme d'abord, la fiche
  // ensuite, une fois le retour de l'éditeur arrivé. Deux calques refermés dans
  // le même geste laisseraient une entrée d'historique orpheline.
  const fermerFicheApresEditeur = React.useCallback(() => {
    setTimeout(() => quandRetoursArrives(() => setSelectedRecette(null)), 0);
  }, []);


  React.useEffect(() => {
    if (!legacySB) {
      setRecettes(readLegacyStorage('sc_recettes', demoData.recettes));
      setDataStatus('ready');
      return;
    }
    let unsubRec = null, unsubPlats = null, unsubPR = null, unsubCP = null, mounted = true;
    let retryTimer = null;
    let retryDelay = RETRY_MIN_MS;
    let loadedOnce = false;

    // Lectures en mode strict : une erreur remonte au lieu de renvoyer []. Les
    // listes déjà à l'écran ne sont donc jamais écrasées par un échec réseau
    // (réveil de tablette, JWT expiré) et un essai est reprogrammé.
    const runLoad = async (loader) => {
      try {
        await loader();
        if (!mounted) return;
        loadedOnce = true;
        retryDelay = RETRY_MIN_MS;
        setDataStatus('ready');
      } catch (err) {
        if (!mounted) return;
        console.error('[Recettes load]', err);
        if (!loadedOnce) setDataStatus('error');
        // Réessai programmé même onglet caché : cf. useCartes.
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(reloadAll, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
      }
    };

    const fetchRecettes = async () => {
      const e = ecrituresRef.current;
      const { finies } = e;
      const numero = e.lectures += 1;
      const r = await legacySB.db.listRecettes(etabId, { strict: true });
      if (!mounted || numero < e.lue) return;
      if (e.enCours) { e.aRelire = true; return; } // relue à la fin de l'écriture
      if (e.finies !== finies) { await fetchRecettes(); return; }
      e.lue = numero;
      setRecettes(r);
    };
    const fetchPlats = async () => {
      const p = await legacySB.db.listPlats(etabId, { strict: true });
      if (mounted) setPlats(p || []);
    };

    function reloadAll() {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      return runLoad(() => Promise.all([fetchRecettes(), fetchPlats()]));
    }
    const refreshRec = () => runLoad(fetchRecettes);
    const refreshPlats = () => runLoad(fetchPlats);

    reloadDataRef.current = reloadAll;
    setDataStatus('loading');
    reloadAll();

    unsubRec = legacySB.realtime.subscribeReload('recettes', refreshRec);
    unsubPlats = legacySB.realtime.subscribeReload('plats', refreshPlats);
    unsubPR = legacySB.realtime.subscribeReload('plat_recettes', refreshPlats);
    unsubCP = legacySB.realtime.subscribeReload('carte_plats', refreshPlats);

    return () => {
      mounted = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (reloadDataRef.current === reloadAll) reloadDataRef.current = null;
      unsubRec && unsubRec();
      unsubPlats && unsubPlats();
      unsubPR && unsubPR();
      unsubCP && unsubCP();
    };
  }, [etabId]);

  const reloadData = React.useCallback(() => { reloadDataRef.current && reloadDataRef.current(); }, []);
  // Réveil de la tablette / retour d'onglet / retour du réseau : le canal
  // realtime est mort pendant la veille, on refait une lecture.
  useResumeRefresh(reloadData);

  // Rechargement manuel (bouton « Réessayer ») : cartes + recettes + plats.
  const retryAll = React.useCallback(() => { reloadCartes(); reloadData(); }, [reloadCartes, reloadData]);

  // Filtrer par établissement courant (déjà filtré par Supabase mais on garde le
  // filtre côté client pour le fallback). Les recettes archivées (statut géré
  // dans Outils consultant) sortent de la bibliothèque, des plats, des exports
  // et de la recherche allergènes.
  const recettesActives = recettes.filter(r =>
    (r.etablissementId || 'etab-1') === etabId && r.statut !== 'archivée'
  );
  // Recettes cachées (colonne `masquee`, bascule dans Outils consultant) : elles
  // ne s'affichent nulle part ici, pour aucun rôle. Elles comptent pourtant
  // toujours dans les allergènes et le temps des plats qui les contiennent :
  // cacher une préparation ne doit jamais retirer un allergène d'un plat servi.
  const recettesEtab = recettesActives.filter(r => r.masquee !== true);
  const recettesCachees = recettesActives.filter(r => r.masquee === true);
  // Archivées : pour qui a le droit « fiches », une section repliée de la
  // bibliothèque, d'où on les rouvre et les désarchive. Les cachées n'y
  // figurent pas plus qu'ailleurs.
  const recettesArchivees = canFiches
    ? recettes.filter(r => (r.etablissementId || 'etab-1') === etabId && r.statut === 'archivée' && r.masquee !== true)
    : [];

  // ─── Éditeur de fiches (droit « fiches ») ────────────────────────────────
  // Mise à jour immédiate de la liste du module : la fiche rouverte après
  // l'éditeur montre la saisie sans attendre la relecture realtime.
  const majRecetteLocale = React.useCallback((r) => {
    setRecettes(prev => (prev.some(x => x.id === r.id) ? prev.map(x => (x.id === r.id ? r : x)) : [r, ...prev]));
  }, []);

  const enregistrerNouvelle = async (r, messageEchec) => {
    majRecetteLocale(r);
    if (!legacySB) return true;
    try { await legacySB.db.upsertRecette(r); return true; }
    catch (err) {
      setRecettes(prev => prev.filter(x => x.id !== r.id));
      notifyLegacy(messageEchec + ' ' + messageErreur(err, 'recettes'), 'error');
      return false;
    }
  };

  // Nouvelle fiche : créée tout de suite (brouillon), ouverte nom en main.
  const creerFiche = async () => {
    const r = {
      id: 'rec-' + Date.now(),
      etablissementId: etabId,
      nom: 'Nouvelle recette',
      portions: 4,
      categorie: 'Plats',
      statut: 'brouillon',
      version: 1,
      tempsPreparation: 0,
      tempsCuisson: 0,
      tempsTotal: 0,
      allergenesIds: [],
      notesConsultant: '',
      modifie: new Date().toISOString().slice(0, 10),
      modifiePar: user.id,
      // Posé aussi par la base : la fiche neuve se supprime sans relecture.
      createdBy: user.id,
      ingredients: [],
      etapes: [],
      dressage: '',
      conservation: '',
    };
    setEdition({ id: r.id, nomEnMain: true });
    if (!(await enregistrerNouvelle(r, 'Nous n’avons pas pu terminer la création.'))) setEdition(null);
  };

  // Dupliquer : la copie (prix compris) s'ouvre dans l'éditeur, nom en main ;
  // l'originale ne change pas. L'abandonner, c'est la supprimer.
  const dupliquerFiche = async (r) => {
    const copie = copieRecette(r, user.id);
    setEdition({ id: copie.id, nomEnMain: true });
    if (await enregistrerNouvelle(copie, 'Nous n’avons pas pu créer une copie.')) {
      notifyLegacy(`La copie de « ${r.nom} » a été créée.`, 'success');
    } else {
      setEdition(null);
    }
  };

  const desarchiverFiche = async (r) => {
    const next = { ...r, statut: 'brouillon', modifiePar: user.id };
    try {
      if (legacySB) await legacySB.db.upsertRecette(next);
      majRecetteLocale(next);
      notifyLegacy(`« ${r.nom} » restaurée en brouillon.`, 'success');
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu restaurer cet élément. ${messageErreur(err, 'recettes')}`, 'error');
    }
  };

  // Chiffrage d'une fiche ouverte, depuis son menu « Actions » : le menu se
  // referme d'abord, puis la fiche, puis l'écran Chiffrage s'ouvre. Chaque
  // calque attend le retour du précédent : changés dans le même geste, ils
  // laisseraient une entrée d'historique orpheline.
  const chiffrerDepuisFiche = (id) => {
    setTimeout(() => quandRetoursArrives(() => {
      setSelectedRecette(null);
      setTimeout(() => quandRetoursArrives(() => { setFicheChiffrage({ type: 'recette', id }); setEcran('chiffrage'); }), 0);
    }), 0);
  };

  const surSuppression = (id) => {
    setRecettes(prev => prev.filter(r => r.id !== id));
    setEdition(null);
    if (selectedRecette?.id === id) fermerFicheApresEditeur();
    reloadDataRef.current && reloadDataRef.current();
  };

  // Clé ponctuelle ou événement « ouvrir l'éditeur sur cette fiche », écrits
  // autrefois par le Chiffrage des Outils consultant (monté ici depuis le
  // 18.11.2026, il ouvre l'éditeur directement). Gardé pour un lien d'avant.
  React.useEffect(() => {
    if (!canFiches) return undefined;
    const ouvrir = (id) => { if (id) setEdition({ id, nomEnMain: false }); };
    const cle = readText(UI_STORAGE_KEYS.recettesEditer, '');
    if (cle) { removeStorageKeys([UI_STORAGE_KEYS.recettesEditer]); ouvrir(cle); }
    const w = getBrowserWindow();
    if (!w) return undefined;
    const surEvenement = (e) => { removeStorageKeys([UI_STORAGE_KEYS.recettesEditer]); ouvrir(e?.detail?.id); };
    w.addEventListener('sc:recettes-editer', surEvenement);
    return () => w.removeEventListener('sc:recettes-editer', surEvenement);
  }, [canFiches]);

  // Sélection de la bibliothèque : archiver, supprimer, rattacher à des plats.
  const archiverSelection = async () => {
    if (!selection.count) return;
    if (!confirmLegacy(selection.count > 1
      ? `Archiver ${selection.count} fiches ?\n\nElles quitteront la bibliothèque et les plats. Retrouvez-les dans « Archivées ».`
      : 'Archiver cette fiche ?\n\nElle quittera la bibliothèque et les plats. Retrouvez-la dans « Archivées ».')) return;
    setSelectionOccupee(true);
    const faites = new Set();
    let echecs = 0;
    for (const id of selection.ids) {
      const r = recettes.find(x => x.id === id);
      if (!r || r.statut === 'archivée') continue;
      try { if (legacySB) await legacySB.db.upsertRecette({ ...r, statut: 'archivée', modifiePar: user.id }); faites.add(id); }
      catch (err) { echecs += 1; console.error('[archiverSelection]', err); }
    }
    setRecettes(prev => prev.map(r => (faites.has(r.id) ? { ...r, statut: 'archivée' } : r)));
    setSelectionOccupee(false);
    selection.exit();
    notifyLegacy(echecs ? `Fiches archivées : ${faites.size}. Échecs : ${echecs}.` : `Fiches archivées : ${faites.size}.`, echecs ? 'warning' : 'success');
  };

  // Seules les fiches créées par la personne partent (le consultant : toutes).
  const supprimerSelection = async () => {
    if (!selection.count) return;
    const aSupprimer = recettes.filter(r => selection.ids.has(r.id) && peutSupprimerRecette(r, user)).map(r => r.id);
    const gardees = selection.count - aSupprimer.length;
    if (!aSupprimer.length) {
      notifyLegacy('Vous ne pouvez supprimer que les fiches que vous avez créées.', 'warning');
      return;
    }
    const question = gardees
      ? `${aSupprimer.length > 1 ? `Supprimer définitivement ${aSupprimer.length} fiches` : 'Supprimer définitivement cette fiche'} ?\n\nLes fiches des autres personnes seront conservées (${gardees}).`
      : `${aSupprimer.length > 1 ? `Voulez-vous supprimer ${aSupprimer.length} fiches` : 'Voulez-vous supprimer la fiche'} ? Vous ne pourrez pas récupérer les éléments supprimés.`;
    if (!confirmLegacy(question)) return;
    setSelectionOccupee(true);
    const supprimees = new Set();
    for (const id of aSupprimer) {
      try { if (legacySB) await legacySB.db.deleteRecette(id); effacerBrouillon(id); supprimees.add(id); }
      catch (err) { console.error('[supprimerSelection]', err); }
    }
    setRecettes(prev => prev.filter(r => !supprimees.has(r.id)));
    setSelectionOccupee(false);
    selection.exit();
    reloadDataRef.current && reloadDataRef.current();
    const refusees = aSupprimer.length - supprimees.size;
    notifyLegacy(
      refusees
        ? `Vous avez supprimé ${supprimees.size} fiche${supprimees.size > 1 ? 's' : ''}. Il en reste ${refusees} que seul leur auteur peut supprimer.`
        : `Fiches supprimées : ${supprimees.size}.`,
      refusees ? 'warning' : 'success',
    );
  };

  const rattacherSelectionAuxPlats = async (platsCibles) => {
    if (!legacySB || !platsCibles.length) return;
    setSelectionOccupee(true);
    let total = 0, deja = 0, ko = 0;
    for (const plat of platsCibles) {
      const dejaLiees = new Set((plat.recettes || []).map(pr => pr.recetteId));
      for (const rid of selection.ids) {
        if (dejaLiees.has(rid)) { deja += 1; continue; }
        try { await legacySB.db.linkRecetteToPlat(plat.id, rid, 'composant', 0); total += 1; }
        catch (err) { console.error('[linkRecetteToPlat]', err); ko += 1; }
      }
    }
    setSelectionOccupee(false);
    setRattacherSelection(false);
    selection.exit();
    reloadDataRef.current && reloadDataRef.current();
    const parts = [];
    if (total) parts.push(`${total} rattachement${total > 1 ? 's' : ''}`);
    if (deja) parts.push(`${deja} déjà lié${deja > 1 ? 's' : ''}`);
    if (ko) parts.push(`${ko} en erreur`);
    notifyLegacy(parts.join(', ') || 'Vous n’avez aucune fiche à rattacher.', ko ? 'warning' : 'success');
  };

  // Onglet carte actif (ou bibliothèque). On garde toujours un onglet valide.
  // Sans aucune carte (lecture aboutie), l'écran montre la bibliothèque : le
  // module s'ouvre toujours sur des fiches, jamais sur un panneau vide.
  const sansCarte = cartesStatus === 'ready' && cartes.length === 0;
  const isLibrary = activeTab === LIBRARY_TAB || sansCarte;
  const activeCarte = cartes.find(c => c.id === activeTab) || null;
  // Atterrissage : à l'ouverture (activeTab vide) ou si la carte courante a
  // disparu, on bascule sur la carte d'accueil définie par l'utilisateur, sinon
  // la 1re carte. Un choix explicite déjà valide (carte ou bibliothèque) est respecté.
  // activeTab compte aussi : une carte supprimée ou archivée laisse un onglet
  // qui n'existe plus, la carte d'accueil reprend sa place.
  React.useEffect(() => {
    if (!cartes.length) return;
    if (activeTab === LIBRARY_TAB || cartes.some(c => c.id === activeTab)) return;
    const saved = lireCarteAccueil(etabId);
    setActiveTab(saved && cartes.some(c => c.id === saved) ? saved : cartes[0].id);
  }, [cartes, etabId, activeTab]);

  // Réglages > QR codes et liens (03.12.2026) : la carte interactive d'une
  // carte choisie, sur un repère de son éditeur (publication, QR des tables).
  // Clé ponctuelle ou événement, appliqué une fois les cartes lues. Sans le
  // droit de gérer les cartes, rien ne s'ouvre (même garde que l'écran).
  // Rien n'est publié ni créé : l'éditeur ne lit que ce qui existe.
  const [demandeCarteQr, setDemandeCarteQr] = React.useState(() => readJson(UI_STORAGE_KEYS.recettesCarteQr, null));
  React.useEffect(() => {
    removeStorageKeys([UI_STORAGE_KEYS.recettesCarteQr]);
    const w = getBrowserWindow();
    if (!w) return undefined;
    const surEvenement = (e) => { removeStorageKeys([UI_STORAGE_KEYS.recettesCarteQr]); setDemandeCarteQr(e?.detail || null); };
    w.addEventListener('sc:recettes-carte-qr', surEvenement);
    return () => w.removeEventListener('sc:recettes-carte-qr', surEvenement);
  }, []);
  // Le repère demandé par les réglages : l'éditeur ouvre la vue qui le porte.
  const [departCarteQr, setDepartCarteQr] = React.useState(null);
  React.useEffect(() => {
    if (!demandeCarteQr?.carteId || cartesStatus !== 'ready') return;
    const demande = demandeCarteQr;
    setDemandeCarteQr(null);
    if (!canManageCartes) return;
    if (!cartes.some(c => c.id === demande.carteId)) { notifyLegacy("Cette carte n’est plus disponible.", 'warning'); return; }
    setActiveTab(demande.carteId);
    setDepartCarteQr(Array.isArray(demande.ancres) ? demande.ancres : null);
    setEcran('carte-qr');
  }, [demandeCarteQr, cartesStatus, cartes, canManageCartes, setEcran]);
  const racineCarteQr = React.useRef(null);
  React.useEffect(() => {
    if (ecran !== 'carte-qr') { setDepartCarteQr(null); return undefined; }
    return departCarteQr ? allerAncre(racineCarteQr.current, departCarteQr) : undefined;
  }, [ecran, departCarteQr]);

  // Plats de la carte active (M2M via carteIds). Les plats sans recette
  // rattachée s'affichent quand même sur la carte.
  const platsCarte = activeCarte
    ? (plats || []).filter(p => (p.carteIds || []).includes(activeCarte.id))
    : [];
  // Un plat désactivé n'est pas à la carte : il se retrouve dans « Tous les
  // plats » de la bibliothèque.
  const platsServis = platsCarte.filter(p => p.actif !== false);
  // Catégories : déduites des plats réellement présents sur la carte, dans
  // l'ordre de service du référentiel partagé. Une liste figée laissait les
  // plats Boissons, Poissons, Viandes, Pâtes & Risottos et Menus enregistrés
  // en base mais absents de la carte.
  const catsCarte = categoriesPresentes(platsServis);
  // Recherche par mots, dans n'importe quel ordre, sans accents ni petits mots
  // (« confit de sanglier » trouve « Sanglier confit »). Elle porte sur toutes
  // les fiches de l'établissement, quelle que soit la carte affichée : dès la
  // première lettre, l'écran montre la bibliothèque filtrée (VitrineFiches :
  // nom de la fiche et des plats qui la contiennent). Vider le champ rend la
  // carte.
  const match = makeSearchMatcher(search);
  const q = match.active;

  // Affichage de la carte, au choix dans la bande : tous les plats (l'arrivée),
  // une catégorie de plats, ou les sous-recettes (celles que l'on peut ouvrir,
  // une fois chacune). Le choix survit au changement de carte ; absent de la
  // nouvelle carte, il revient à « Tout ».
  const vueBiblio = isLibrary || q;
  const surLaCarte = Boolean(!vueBiblio && activeCarte && platsServis.length > 0);
  const groupesSous = surLaCarte ? sousRecettesDeLaCarte(platsServis, recettesEtab) : [];
  const nbSous = groupesSous.reduce((n, [, l]) => n + l.length, 0);
  const ongletsCarte = surLaCarte ? [
    catsCarte.length > 1 && { id: TOUT, label: 'Tout', nombre: platsServis.length },
    ...catsCarte.map(c => ({ id: c, label: c, nombre: platsServis.filter(p => categorieDuPlat(p) === c).length })),
    nbSous > 0 && { id: SOUS_RECETTES, label: 'Sous-recettes', nombre: nbSous },
  ].filter(Boolean) : [];
  const onglet = (ongletsCarte.find(o => o.id === ongletVoulu) || ongletsCarte[0])?.id;
  const enSousRecettes = onglet === SOUS_RECETTES;

  // Au téléphone, la carte et la recette portent leur propre tête.
  useTeteModule(telephone && !edition && (Boolean(selectedRecette) || ecran === ECRAN_ACCUEIL));

  // Éditeur : au-dessus de tout le reste. Il n'est monté qu'une fois la fiche
  // dans la liste (arrivée depuis le Chiffrage avant la fin de la lecture).
  if (edition) {
    const ficheEditee = recettes.find(r => r.id === edition.id);
    if (!ficheEditee && dataStatus !== 'ready') {
      return (
        <div style={rs.dansLaMarge}>
          <EcranTache titre="Fiche" etat={lectureEnCours(dataStatus)} onRetour={fermerEditeur} />
        </div>
      );
    }
    return (
      <div style={rs.dansLaMarge}>
        {ficheEditee ? (
          <FicheEditeur
            key={edition.id}
            recette={ficheEditee}
            user={user}
            etablissement={etablissement}
            plats={plats}
            cartes={cartes}
            reloadCartes={reloadCartes}
            nomEnMain={edition.nomEnMain}
            onChange={majRecetteLocale}
            onEcriture={surEcriture}
            onFermer={fermerEditeur}
            onSupprimee={surSuppression}
            onRecharger={() => reloadDataRef.current && reloadDataRef.current()}
          />
        ) : (
          <EcranTache titre="Nous n’avons pas retrouvé cette fiche." etat={<>supprimée ou déplacée</>} onRetour={fermerEditeur} />
        )}
      </div>
    );
  }

  if (selectedRecette) {
    // Relue dans la liste : après l'éditeur, la fiche montre la saisie.
    const ouverte = recettes.find(r => r.id === selectedRecette.id) || selectedRecette;
    // Le plat d'où elle vient, tant qu'il est sur la carte et qu'il porte
    // encore cette fiche : ses recettes, et les plats voisins dans l'ordre de
    // la carte (ceux qui ont une fiche à ouvrir).
    const suite = catsCarte
      .flatMap(c => platsServis.filter(p => categorieDuPlat(p) === c))
      .map(p => {
        const { sienne, sousRecettes } = fichesDuPlat(p, recettesEtab);
        return { plat: p, fiches: [...(sienne ? [{ recette: sienne, sienne: true }] : []), ...sousRecettes.map(r => ({ recette: r, sienne: false }))] };
      })
      .filter(x => x.fiches.length > 0);
    const rang = suite.findIndex(x => x.plat.id === platOuvertId && x.fiches.some(f => f.recette.id === ouverte.id));
    const ici = suite[rang] || null;
    // Au retour, la carte revient sur le dernier plat lu, dans sa catégorie.
    const allerA = (x) => (x ? () => {
      ficheQuitteeRef.current = clePlat(x.plat);
      if (ongletsCarte.some(o => o.id === categorieDuPlat(x.plat)) && onglet !== TOUT) setOngletVoulu(categorieDuPlat(x.plat));
      setPlatOuvertId(x.plat.id);
      setSelectedRecette(x.fiches[0].recette);
    } : null);
    const laSienne = Boolean(ici?.fiches.find(f => f.recette.id === ouverte.id)?.sienne);
    return (
      <>
        {aDupliquer && (
          <DuplicateRecetteModal recette={aDupliquer} user={user} sourceEtab={etablissement} onClose={() => setADupliquer(null)} />
        )}
        <FicheRecette
          recette={ouverte}
          plat={ici?.plat || null}
          retour={ici ? categorieDuPlat(ici.plat) : null}
          fiches={ici?.fiches || []}
          platsServis={ici ? [] : platsAEcrire(ouverte, platsDeRecette(ouverte.id, plats))}
          photo={(!laSienne && ouverte.photoUrl) || ici?.plat.photoUrl || photoDeRecette(ouverte, plats, recettesEtab)}
          allergenes={ici ? allergenesDuPlat(ici.plat, recettesActives).valeurs : ouverte.allergenesIds}
          precedent={allerA(ici && suite[rang - 1])}
          suivant={allerA(ici && suite[rang + 1])}
          onChoisir={setSelectedRecette}
          user={user}
          etablissement={etablissement}
          canEtiqueter={canEtiqueter}
          canFiches={canFiches}
          canChiffrer={canChiffrer}
          onChiffrer={() => chiffrerDepuisFiche(ouverte.id)}
          onModifier={() => setEdition({ id: ouverte.id, nomEnMain: false })}
          onDupliquer={() => dupliquerFiche(ouverte)}
          onDupliquerVers={() => setADupliquer(ouverte)}
          onDesarchiver={() => desarchiverFiche(ouverte)}
          onBack={() => setSelectedRecette(null)}
          telephone={telephone}
        />
      </>
    );
  }

  // Fenêtres du module (étiquette, export, recherche allergène, plat,
  // rattachement) : les mêmes sur chaque écran, posées avant son contenu et
  // hors de .cf-page (un conteneur de requêtes ne porte aucune fenêtre en
  // position fixe). La détection des allergènes (consultant) y vit aussi :
  // elle part du menu « Gérer » et ne rend que son voile de progression.
  const fenetres = (
    <>
      {etiquetteRecette && (
        <EtiquetteRapideModal
          recette={etiquetteRecette}
          etabId={etabId}
          user={user}
          onClose={() => setEtiquetteRecette(null)}
        />
      )}
      {showExportModal && (
        <ExportMultipleModal
          cartes={cartes}
          plats={plats}
          recettes={recettesEtab}
          etablissement={etablissement}
          onClose={() => setShowExportModal(false)}
        />
      )}
      {showCarteClient && activeCarte && (
        <React.Suspense fallback={null}>
          <CartePourClient
            carte={activeCarte}
            plats={platsCarte}
            recettesActives={recettesActives}
            etablissement={etablissement}
            pret={dataStatus === 'ready' && cartesStatus === 'ready'}
            onClose={() => setShowCarteClient(false)}
          />
        </React.Suspense>
      )}
      {showIngredientSearch && (
        <IngredientSearchModal
          recettes={recettesEtab}
          recettesCachees={recettesCachees}
          plats={plats}
          onPick={(r) => ouvrirFiche(r)}
          onClose={() => setShowIngredientSearch(false)}
        />
      )}
      {platEdite && (
        <PlatFenetre
          key={platEdite.plat?.id || 'nouveau'}
          plat={platEdite.plat || null}
          carteIdDefaut={platEdite.carteId || null}
          etabId={etabId}
          cartes={cartes}
          recettes={recettesEtab}
          onClose={() => setPlatEdite(null)}
          onEnregistre={() => reloadDataRef.current && reloadDataRef.current()}
        />
      )}
      {showImport && (
        <React.Suspense fallback={null}>
          <ImportLauncher
            etabId={etabId}
            legacySB={legacySB}
            user={user}
            cartes={cartes}
            plats={plats}
            recettes={recettes.filter(r => (r.etablissementId || 'etab-1') === etabId)}
            carteIdDefaut={isLibrary ? '' : (activeCarte?.id || '')}
            iaPermise={peutLireFichesParIA(user)}
            onClose={() => setShowImport(false)}
            onImported={() => { reloadDataRef.current && reloadDataRef.current(); reloadCartes(); }}
          />
        </React.Suspense>
      )}
      {rattacherSelection && (
        <PlatPicker
          title="Rattacher à des plats"
          subtitle={<><N>{selection.count}</N> <span>{selection.count > 1 ? 'fiches à ajouter aux plats cochés' : 'fiche à ajouter aux plats cochés'}</span></>}
          plats={plats}
          cartes={cartes}
          confirmLabel={(n) => (n > 1 ? <span><span>Rattacher à</span> <N>{n}</N> <span>plats</span></span> : 'Rattacher')}
          emptyHint="Aucun plat pour le moment. Pour créer le premier, touchez « Ajouter », puis « Ajouter un plat »."
          busy={selectionOccupee}
          onConfirm={(ids) => rattacherSelectionAuxPlats(plats.filter(p => ids.includes(p.id)))}
          onClose={() => setRattacherSelection(false)}
        />
      )}
      {isConsultant && (
        <DetectionAllergenes
          recettes={recettesActives}
          commandesRef={detectionRef}
          onFini={() => reloadDataRef.current && reloadDataRef.current()}
        />
      )}
    </>
  );

  // Toute l'équipe qui ouvre la page y pose l'épuisé du jour ; préparer et
  // publier une version reste au droit « Modifier » des cartes (C-8).
  if (ecran === 'carte-digitale') return (
    <div style={rs.dansLaMarge}>
      {fenetres}
      <React.Suspense fallback={<div style={{ padding: 24, color: 'var(--text2)', fontSize: 'var(--t2)' }}>Chargement…</div>}>
        <CarteDigitale
          key={etabId}
          etabId={etabId}
          user={user}
          platsMaison={platsLus}
          recettesActives={recettesActives}
          peutGerer={canManageCartes}
          onRetour={retourAccueil}
        />
      </React.Suspense>
    </div>
  );

  if (ecran === 'carte-qr' && canManageCartes && activeCarte) return (
    <div style={rs.dansLaMarge} ref={racineCarteQr}>
      {fenetres}
      <React.Suspense fallback={<EcranTache titre="Carte interactive" etat="Chargement…" onRetour={retourAccueil} />}>
        <EditeurCarteGraphique
          key={activeCarte.id}
          ancres={departCarteQr}
          onRetour={retourAccueil}
          etablissement={etablissement}
          carte={activeCarte}
          platsCarte={platsCarte}
          platsMaison={plats}
          // Changer le QR d'une table : droit Modifier des Réservations, comme
          // la policy salle_tables_update (peutGererReservations).
          peutChangerQr={canManageModule(user.role, 'previsions')}
          // Choisir la destination d'un QR imprimé : consultant et patron,
          // comme la policy qr_liens_update et l'écran QR codes et liens.
          peutLierQr={peutModifierQr(user.role)}
        />
      </React.Suspense>
    </div>
  );

  if (ecran === 'chiffrage' && canChiffrer) return (
    <div style={rs.dansLaMarge}>
      {fenetres}
      <React.Suspense fallback={<EcranTache titre="Chiffrage" etat="Chargement…" onRetour={retourAccueil} />}>
        <Chiffrage
          user={user}
          etablissement={etablissement}
          depart={ficheChiffrage}
          onRetour={retourAccueil}
          onModifierFiche={canFiches ? (id, depart) => { setFicheChiffrage(depart); setEdition({ id, nomEnMain: false }); } : null}
        />
      </React.Suspense>
    </div>
  );

  if (ecran === 'etiquette') return (
    <div style={rs.dansLaMarge}>
      {fenetres}
      <EcranTache titre="Étiquette" etat={<>Choisissez la préparation</>} onRetour={retourAccueil} />
      <ChoixEtiquette recettes={recettesEtab} chargement={lectureEnCours(dataStatus)} onChoisir={setEtiquetteRecette} />
    </div>
  );

  // ─── Écran d'arrivée ──────────────────────────────────────────────────────
  // Tout sur un écran, sans accueil à tuiles : une tête (la carte
  // affichée, ses plats ou ses sous-recettes, la recherche, « Ajouter » et un
  // seul menu : « Gérer » pour qui gère les cartes, « Actions » sinon), puis la
  // carte en colonnes, d'un bord à l'autre de l'écran. Le module s'ouvre sur la
  // carte du moment : la carte d'accueil choisie, sinon la première ; sans
  // aucune carte, sur la bibliothèque. Une recherche montre la bibliothèque
  // filtrée, quelle que soit la carte ; la vider rend la carte. Chaque contrôle
  // garde sa garde (canFiches, canManageCartes, canEtiqueter, consultant).
  // Choisir un onglet, c'est demander cette carte (ou toute la bibliothèque) :
  // la recherche se vide et la sélection en cours se referme.
  const choisirOnglet = (id) => { setSearch(''); selection.exit(); setCrayons(false); setActiveTab(id); };
  // Sélection de fiches (droit « fiches ») : elle se fait dans la bibliothèque.
  const entrerSelection = () => { setActiveTab(LIBRARY_TAB); selection.enter(); };
  // « Tout sélectionner » ne coche que les fiches à l'écran (recherche
  // comprise) et garde celles cochées avant : une suppression en lot ne
  // touche jamais une fiche que l'écran ne montrait pas au moment de cocher.
  const fichesMontrees = selection.active ? fichesTrouvees(recettesEtab, plats, match) : [];
  const toutesCochees = fichesMontrees.length > 0 && fichesMontrees.every(r => selection.isSelected(r.id));
  const basculerTout = () => {
    const montrees = new Set(fichesMontrees.map(r => r.id));
    selection.selectAll(toutesCochees
      ? [...selection.ids].filter(id => !montrees.has(id))
      : [...selection.ids, ...montrees]);
  };
  // Filtrer les sous-recettes par catégorie ne sert que là où elles ne tiennent
  // pas d'un regard : page étroite, ou très longue carte. Le filtre survit au
  // changement de carte : s'il pointe une catégorie absente, tout revient.
  const catsSous = groupesSous.map(([c]) => c);
  const filtrer = enSousRecettes && catsSous.length > 1 && (largeurPage < 1080 || platsServis.length > 60);
  const catVue = filtrer && catsSous.includes(catFilter) ? catFilter : 'Tous';
  const sectionsAjouter = canFiches ? [{ titre: telephone ? 'Ajouter' : undefined, items: [
    { titre: 'Ajouter un plat', detail: vueBiblio || !activeCarte ? 'À placer ensuite sur une carte' : 'Sur la carte affichée', onClick: () => setPlatEdite({ carteId: vueBiblio ? null : (activeCarte?.id || null) }) },
    { titre: 'Nouvelle fiche', detail: "Recette de plat ou sous-recette", onClick: creerFiche },
  ] }] : [];
  const sectionsGerer = [
    { titre: canManageCartes ? 'Outils' : undefined, items: [
      canChiffrer && { titre: 'Chiffrage', detail: 'Comparez vos coûts, vos prix de vente et vos marges.', onClick: () => { setFicheChiffrage(null); setEcran('chiffrage'); } },
      { titre: 'Allergènes', detail: 'Recherche par allergène ou ingrédient', onClick: () => setShowIngredientSearch(true) },
      { titre: 'Exporter', detail: 'Regroupez votre carte, vos plats ou vos recettes dans un seul PDF.', onClick: () => setShowExportModal(true) },
      canManageCartes && activeCarte && { titre: 'Imprimer pour le client', detail: 'Carte ou tableau des allergènes, en PDF', onClick: () => setShowCarteClient(true) },
      canManageCartes && activeCarte && { titre: 'Carte interactive', detail: 'Carte imprimée en ligne, fiche de chaque plat au toucher', onClick: () => setEcran('carte-qr') },
      { titre: 'Carte digitale', detail: 'Carte par QR code : versions, plats épuisés, suggestions', onClick: () => setEcran('carte-digitale') },
      canEtiqueter && { titre: 'Étiquette', detail: "DLC d’une préparation", onClick: () => setEcran('etiquette') },
    ] },
    canManageCartes && { titre: 'Cartes', items: [
      canFiches && surLaCarte && { titre: 'Modifier les plats', detail: 'Nom, photo et fiches de chaque plat', onClick: () => { if (enSousRecettes) setOngletVoulu(null); setCrayons(true); } },
      { titre: 'Ajouter une carte', detail: 'Nouvelle carte vide', onClick: () => barreCartesRef.current?.creer() },
      activeCarte && {
        titre: 'Modifier la carte',
        detail: <><span data-no-translate="">{String(activeCarte.nom ?? '').trim() || '?'}</span><span>{isConsultant ? ' : nom, dates, archiver, cacher, supprimer' : ' : nom, dates, archiver, supprimer'}</span></>,
        onClick: () => barreCartesRef.current?.modifier(activeCarte),
      },
    ] },
    canManageCartes && { titre: 'Fiches', items: [
      canFiches && { titre: 'Importer des fiches', detail: peutLireFichesParIA(user) ? 'Depuis une photo, un PDF ou le modèle Excel' : 'Depuis le modèle Excel', onClick: () => setShowImport(true) },
      canFiches && { titre: 'Sélectionner des fiches', detail: 'Rattacher à des plats, archiver ou supprimer', onClick: entrerSelection },
      isConsultant && { titre: 'Détecter les allergènes', detail: 'Une fois l’analyse terminée, vérifiez les ingrédients proposés.', onClick: () => detectionRef.current?.lancer() },
    ] },
    // La section des réglages du module, pour qui l'ouvre.
    peutRegler && { titre: 'Réglages', items: [
      { titre: 'Régler', detail: 'Ordre des cartes, carte par défaut, cartes cachées et archives', onClick: () => ouvrirCompte('cartes') },
    ] },
  ].filter(Boolean);
  const biblioVide = recettesEtab.length === 0 && recettesArchivees.length === 0 && (plats.length === 0 || dataStatus !== 'ready');

  return (
    <div ref={racineRef} style={rs.page}>
      {fenetres}
      <div className="cf-page" ref={pageRef} data-telephone={telephone ? '' : undefined}>
        {/* La tête : la carte affichée (elle ouvre la liste des cartes et la
            bibliothèque), ce qu'elle montre, le champ, puis « Ajouter » et un
            seul menu. Pendant une recherche, le choix montré est la
            bibliothèque : c'est elle que l'écran affiche. Pendant une
            sélection, les actions laissent la place à sa barre. */}
        <TeteFiches
          nomImprime={vueBiblio ? 'Bibliothèque recettes' : activeCarte?.nom}
          choix={(
            <CarteTabBar
              cartes={cartes}
              activeId={vueBiblio ? LIBRARY_TAB : activeTab}
              onSelect={choisirOnglet}
              extraTabs={cartes.length > 0 || cartesStatus !== 'loading' ? [{ id: LIBRARY_TAB, label: 'Bibliothèque recettes' }] : []}
              canManage={canManageCartes}
              onAddCarte={addCarte}
              onRenameCarte={renameCarte}
              onDeleteCarte={deleteCarte}
              archivedCartes={archivedCartes}
              onArchiveCarte={archiveCarte}
              canHide={isConsultant}
              onHideCarte={masquerCarte}
              commandesRef={barreCartesRef}
            />
          )}
          sousTitre={vueBiblio ? lectureEnCours(dataStatus) : null}
        >
          {ongletsCarte.length > 1 && (
            <RangeeChoix
              nom="Affichage de la carte"
              items={ongletsCarte}
              choisi={onglet}
              onChoisir={(id) => { setOngletVoulu(id); if (id === SOUS_RECETTES) setCrayons(false); }}
            />
          )}
          {filtrer && (
            <PiluleDeroulante
              className="cf-filtre"
              titre="Catégories"
              valeur={catVue}
              onChange={setCatFilter}
              options={[{ id: 'Tous', label: 'Tout' }, ...catsSous.map(c => ({ id: c, label: c }))]}
            />
          )}
          <RechercheFiches value={search} onChange={setSearch} repliable={telephone} />
          {crayons && surLaCarte ? (
            <button type="button" className="cf-bouton cf-bouton--fort no-print" onClick={() => setCrayons(false)}>Terminé</button>
          ) : selection.active ? null : telephone ? (
            <BoutonActions
              id="recettes-gerer"
              className="cf-bouton cf-bouton--points no-print"
              ariaLabel={canManageCartes ? 'Gérer' : 'Actions'}
              label={<MoreHorizontal size={22} strokeWidth={2} aria-hidden="true" />}
              titre={canManageCartes ? 'Gérer les cartes et les fiches' : 'Actions sur les fiches'}
              sections={[...sectionsAjouter, ...sectionsGerer, { items: [ouvrirTutoriel && { titre: 'Tutoriel de cet écran', onClick: ouvrirTutoriel }] }]}
            />
          ) : (
            <>
              {canFiches && (
                <BoutonActions
                  id="recettes-ajouter"
                  className="cf-bouton cf-bouton--fort no-print"
                  label="Ajouter"
                  titre="Ajouter"
                  sections={sectionsAjouter}
                />
              )}
              {/* Un seul menu : « Gérer » pour qui gère les cartes, « Actions »
                  sinon, chaque entrée avec sa garde. */}
              <BoutonActions
                id="recettes-gerer"
                className="cf-bouton no-print"
                label={canManageCartes ? 'Gérer' : 'Actions'}
                titre={canManageCartes ? 'Gérer les cartes et les fiches' : 'Actions sur les fiches'}
                sections={sectionsGerer}
              />
            </>
          )}
        </TeteFiches>

        {!vueBiblio ? (
          !surLaCarte ? <div className="cf-marge">{
          !activeCarte ? (
            // Une lecture en cours ou en échec (tablette qui sort de veille,
            // JWT expiré, réseau coupé) ne s'annonce jamais comme un
            // établissement sans carte : on le dit et on propose un nouvel
            // essai, un rechargement automatique est déjà programmé. Lecture
            // aboutie sur zéro carte : l'écran montre la bibliothèque (isLibrary).
            cartesStatus !== 'ready' ? (
              <PanneauEtat
                titre={cartesStatus === 'loading' ? 'Nous chargeons les cartes…' : 'Les cartes ne sont pas disponibles pour le moment.'}
                texte={cartesStatus === 'loading'
                  ? 'Les cartes de cet établissement arrivent.'
                  : (online
                    ? 'Connexion interrompue. Nouvel essai en cours.'
                    : 'Les cartes seront de nouveau accessibles dès que vous serez en ligne.')}
                onRetry={cartesStatus === 'error' ? retryAll : null}
              />
            ) : null
          ) : (
            // Même règle pour les plats : un échec de lecture ne doit pas passer
            // pour une carte vide.
            dataStatus !== 'ready' ? (
              <PanneauEtat
                titre={dataStatus === 'loading' ? 'Chargement des plats…' : 'Les plats ne sont pas disponibles pour le moment.'}
                texte={dataStatus === 'loading'
                  ? `Les plats de « ${activeCarte.nom} » arrivent.`
                  : (online
                    ? 'Connexion interrompue. Nouvel essai en cours.'
                    : 'Vos plats seront de nouveau accessibles dès que vous serez en ligne.')}
                onRetry={dataStatus === 'error' ? retryAll : null}
              />
            ) : (
              <PanneauEtat
                titre={`Aucun plat sur « ${activeCarte.nom} »`}
                texte={canFiches ? 'Ajoutez le premier plat de cette carte.' : 'Votre carte ne contient encore aucun plat.'}
              >
                {canFiches && <Btn onClick={() => setPlatEdite({ carteId: activeCarte.id })} style={{ marginLeft: -8 }}>Ajouter un plat</Btn>}
              </PanneauEtat>
            )
          )}</div> : (
            <VitrineCarte
              vue={enSousRecettes ? 'sous-recettes' : 'plats'}
              plats={platsServis}
              categories={onglet === TOUT ? catsCarte : [onglet]}
              groupesSous={catVue === 'Tous' ? groupesSous : groupesSous.filter(([c]) => c === catVue)}
              largeur={largeurPage}
              recettesVisibles={recettesEtab}
              canFiches={canFiches}
              crayons={crayons}
              onOuvrirRecette={ouvrirFiche}
              onModifierPlat={(plat) => setPlatEdite({ plat })}
              ficheQuitteeId={ficheQuitteeRef.current}
              refQuittee={vignetteQuitteeRef}
            />
          )
        ) : (
          // La bibliothèque : toutes les fiches de l'établissement en colonnes
          // (VitrineFiches), filtrées par la recherche. « Ajouter », puis « Un
          // plat » y crée un plat sans carte, à rattacher dans sa fenêtre.
          <>
            {selection.active && (
              <div className="cf-marge">
              <SelectionToolbar
                count={selection.count}
                total={recettesEtab.length}
                allSelected={toutesCochees}
                onToggleAll={basculerTout}
                onDelete={supprimerSelection}
                onCancel={selection.exit}
                busy={selectionOccupee}
              >
                <Btn onClick={archiverSelection} disabled={!selection.count || selectionOccupee}>Archiver</Btn>
                <Btn variant="primary" onClick={() => setRattacherSelection(true)} disabled={!selection.count || selectionOccupee}>Rattacher à des plats</Btn>
              </SelectionToolbar>
              </div>
            )}

            {/* Une lecture en cours ou en échec ne s'annonce jamais comme une
                bibliothèque vide (cf. PanneauEtat) : sans aucune fiche lue, des
                plats déjà là (lecture des fiches en échec) ne suffisent pas à
                montrer la grille, elle les donnerait tous « à compléter ». */}
            {biblioVide ? <div className="cf-marge">{
              dataStatus !== 'ready'
                ? <PanneauEtat
                    titre={dataStatus === 'loading' ? 'Nous chargeons les recettes…' : 'Les recettes ne sont pas disponibles pour le moment.'}
                    texte={dataStatus === 'loading'
                      ? 'La bibliothèque de cet établissement arrive.'
                      : (online
                        ? 'Connexion interrompue. Nouvel essai en cours.'
                        : 'Vos recettes seront de nouveau accessibles dès que vous serez en ligne.')}
                    onRetry={dataStatus === 'error' ? retryAll : null}
                  />
                : (
                  // Écran vide d'un établissement neuf (lot A2) : la prochaine
                  // action, importer les fiches existantes plutôt que les retaper.
                  <PanneauEtat
                    data-vide-fiches=""
                    texte={!canFiches
                      ? 'Vous n’avez pas encore de recette pour cet établissement.'
                      : peutLireFichesParIA(user)
                        ? "Vous n’avez pas encore de fiche. Vous pouvez photographier vos fiches papier ou importer un fichier Excel."
                        : "Pour votre première fiche, importez le modèle Excel ou touchez « Ajouter », puis « Nouvelle fiche »."}
                  >
                    {canFiches && <Btn variant="primary" onClick={() => setShowImport(true)}>Importer des fiches</Btn>}
                  </PanneauEtat>
                )
            }</div> : (
              <VitrineFiches
                largeur={largeurPage}
                recettesEtab={recettesEtab}
                recettesArchivees={recettesArchivees}
                plats={plats}
                match={match}
                q={q}
                recherche={search}
                canFiches={canFiches}
                canEtiqueter={canEtiqueter}
                voirArchivees={voirArchivees}
                onBasculerArchivees={() => setVoirArchivees(v => !v)}
                voirPlats={voirPlats}
                onBasculerPlats={() => setVoirPlats(v => !v)}
                selection={selection.active ? selection : null}
                onOuvrir={ouvrirFiche}
                onEtiquette={setEtiquetteRecette}
                onModifierPlat={(plat) => setPlatEdite({ plat })}
                onImporter={() => setShowImport(true)}
                importParPhoto={peutLireFichesParIA(user)}
                ficheQuitteeId={ficheQuitteeRef.current}
                refQuittee={vignetteQuitteeRef}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};

const rs = {
  // La page d'arrivée tient toute la hauteur : ses colonnes descendent jusqu'en bas.
  page: {display:'flex',flexDirection:'column',minHeight:'100%'},
  // Un écran du module hors de la page en colonnes : la marge que la coque
  // laisse aux modules bord à bord (AppLayout.jsx).
  // La page est bord à bord (mosaïque des plats) : ses autres écrans reprennent
  // la marge, et le débord de leurs bandeaux avec elle.
  dansLaMarge: {'--debord':'var(--marge, 0px)',display:'flex',flexDirection:'column',gap:16,paddingLeft:'var(--bord-page, 0px)',paddingRight:'var(--bord-page, 0px)'},
};

export default Recettes;

