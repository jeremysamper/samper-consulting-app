import React from 'react';
import { alertLegacy, confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { canManageModule } from '../../data/demoData.js';
import CatalogueAiImporter from './import/CatalogueAiImporter.jsx';
import { memeReference, miseAJourProduit } from './import/miseAJourProduit.js';
import ScanFacture from './scan/ScanFacture.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import ChoixAllergenes from '../../components/fiches/ChoixAllergenes.jsx';
import { normalizeSearch } from '../../utils/searchText.js';
import { lireClasseur } from '../../utils/lireClasseur.js';
import { resolvePrixProduit } from '../../services/prixResolution.js';
import { CATEGORIES_PRODUITS, affinerCategorie, categorieAffichee } from './categoriesCatalogue.js';
import { FileDown, Pencil, Plus, Trash2, Truck } from 'lucide-react';
import { BoutonActions, fen, st as stF } from '../../components/ui/Fenetres.jsx';
import RelierIngredients from './RelierIngredients.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import { prixAffiche } from './prixAffiche.js';
import { Btn, ChoixFiltre, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { useShellMode, estTactile } from '../../hooks/useShellMode.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import './catalogue.css';

// ═══════════════════════════════════════════════════════════════
// MODULE CATALOGUE - Base de données produits & fournisseurs
// ═══════════════════════════════════════════════════════════════

const UNITES_REF = [
  { val: 'g',   label: 'g (gramme)' },
  { val: 'ml',  label: 'ml (millilitre)' },
  { val: 'pcs', label: 'pcs (pièce)' },
];


const Catalogue = ({ user, etablissement }) => {
  const etabId = etablissement?.id || 'etab-1';
  const legacySB = dbService.getBridge();
  const canWrite = canManageModule(user.role, 'catalogue');
  const isConsultant = user.role === 'consultant';
  // Catégories et unités de la maison (Réglages > Catalogue). Sans liste
  // réglée : les catégories de l'app.
  const { reglages: reglagesCatalogue } = useReglagesModule(etablissement?.id || null, 'catalogue');
  const categoriesMaison = reglagesCatalogue.categories.length ? reglagesCatalogue.categories : CATEGORIES_PRODUITS;

  const [produits, setProduits] = React.useState([]);
  const [fournisseurs, setFournisseurs] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [activeTab, setActiveTab] = React.useState('produits'); // 'produits' | 'fournisseurs'
  const [search, setSearch] = React.useState('');
  const [catFilter, setCatFilter] = React.useState('Tous');
  // Tablette et téléphone (lot 3) : les produits en liste, une ligne par
  // produit, sans liste déroulante ni bouton dessus ; « Sélectionner » ouvre
  // la sélection (attribuer un fournisseur, supprimer).
  const tactile = estTactile(useShellMode());
  const [selectionTactile, setSelectionTactile] = React.useState(false);
  // Filtre « sans fournisseur » : dit une fois en tête, au lieu de « Aucun »
  // écrit dans le sélecteur de chaque ligne.
  const [sansFournisseur, setSansFournisseur] = React.useState(false);
  const [showProdForm, setShowProdForm] = React.useState(false);
  const [showFournForm, setShowFournForm] = React.useState(false);
  const [editProd, setEditProd] = React.useState(null);
  const [editFourn, setEditFourn] = React.useState(null);
  const [importing, setImporting] = React.useState(false);
  const [importReport, setImportReport] = React.useState(null); // { newItems, duplicates, aberrants }
  const [showAiImport, setShowAiImport] = React.useState(false);
  const [showScan, setShowScan] = React.useState(false);
  const [selected, setSelected] = React.useState(new Set());
  const fileRef = React.useRef(null);

  // ═══ Helpers de validation ═══
  // Normalise un nom pour comparaison (minuscule, sans accents, sans espaces multiples)
  const normalizeName = (s) => (s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Détecte un prix unitaire aberrant.
  // Renvoie { texte, prix? } ou null si OK : la phrase reste fixe (glossaire)
  // et le prix relevé s'affiche à part, sans partir à la traduction.
  // Seuils volontairement larges pour ne flagger que les VRAIS bugs d'import.
  const detectAberrantPrice = (prix, uniteRef) => {
    if (prix == null || isNaN(prix)) return { texte: 'Indiquez le prix pour continuer.' };
    if (prix <= 0) return { texte: 'prix nul ou négatif' };
    // Pour g et ml : le prix raisonnable est entre 0.0001 CHF/g et 5 CHF/g
    // (en dessous = facteur 1000 manquant ; au-dessus = unité pcs traitée comme g)
    if (uniteRef === 'g' || uniteRef === 'ml') {
      if (prix < 0.00001) return { texte: 'prix très bas, unité à vérifier', prix: `${prix.toFixed(6)} CHF/${uniteRef}` };
      if (prix > 10) return { texte: 'prix très élevé, unité à vérifier', prix: `${prix.toFixed(2)} CHF/${uniteRef}` };
    }
    // Pour pcs : entre 0.05 CHF et 10000 CHF
    if (uniteRef === 'pcs') {
      if (prix < 0.05) return { texte: 'prix très bas, à vérifier', prix: `${prix.toFixed(4)} CHF/pcs` };
      if (prix > 10000) return { texte: 'prix très élevé, à vérifier', prix: `${prix.toFixed(2)} CHF/pcs` };
    }
    return null;
  };

  // ═══ Load ═══
  React.useEffect(() => {
    if (!legacySB) { setLoading(false); return; }
    let mounted = true;
    const unsubs = [];
    const reload = async () => {
      try {
        const [ps, fs] = await Promise.all([
          legacySB.db.listProduits(etabId),
          legacySB.db.listFournisseurs(etabId),
        ]);
        if (!mounted) return;
        setProduits(Array.isArray(ps) ? ps : []);
        setFournisseurs(Array.isArray(fs) ? fs : []);
      } catch (err) { console.error('[Catalogue]', err); }
      finally { if (mounted) setLoading(false); }
    };
    reload();
    unsubs.push(legacySB.realtime.subscribeReload(
      ['produits', 'fournisseurs', 'produit_fournisseurs'],
      reload,
    ));
    return () => { mounted = false; unsubs.forEach(u => u && u()); };
  }, [etabId]);

  const nbSansFournisseur = produits.filter(p => !p.fournisseurId).length;
  const searchValue = normalizeSearch(search);
  const filtered = produits.filter(p =>
    (catFilter === 'Tous' || categorieAffichee(p) === catFilter) &&
    (!sansFournisseur || !p.fournisseurId) &&
    (searchValue === '' || normalizeSearch(p.nom).includes(searchValue) ||
     normalizeSearch(p.fournisseurNom).includes(searchValue))
  );

  // ═══ Fournisseur CRUD ═══
  const saveFourn = async (f) => {
    if (!legacySB) return;
    try {
      await legacySB.db.upsertFournisseur({ ...f, etablissementId: etabId });
      setShowFournForm(false);
    } catch (err) { notifyLegacy(messageErreur(err, 'catalogue'), 'error'); }
  };
  const deleteFourn = async (id) => {
    if (!confirmLegacy('Voulez-vous supprimer ce fournisseur ? Les produits associés perdront le lien.')) return;
    try { await legacySB.db.deleteFournisseur(id); } catch (err) { notifyLegacy(messageErreur(err, 'catalogue'), 'error'); }
  };

  // ═══ Produit CRUD ═══
  const saveProd = async (p) => {
    if (!legacySB) return;
    try {
      await legacySB.db.upsertProduit({ ...p, etablissementId: etabId });
      setShowProdForm(false);
    } catch (err) { notifyLegacy(messageErreur(err, 'catalogue'), 'error'); }
  };
  const deleteProd = async (id) => {
    if (!confirmLegacy('Voulez-vous supprimer ce produit du catalogue ?')) return;
    try { await legacySB.db.deleteProduit(id); } catch (err) { notifyLegacy(messageErreur(err, 'catalogue'), 'error'); }
  };

  // ═══ Import Excel ═══
  // ─── Helpers parsing ───
  // Parse une quantité totale combinant description + colonne "Unité"
  // Ex: desc="Vinaigre, 3 x 1 l" + unit="pq à 3 bt" → 3000 ml
  // Ex: desc="Champagne, 75 cl" + unit="1 bt" → 750 ml
  // Ex: desc="Marlboro Gold Box" + unit="1 co" → 1 pcs
  const parseFullQuantity = (desc, unitStr) => {
    const d = String(desc || '').toLowerCase();
    const u = String(unitStr || '').toLowerCase();
    // 1. Pattern multiplicatif dans la description : "3 x 1 l", "10 x 1 kg"
    let m = d.match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)\s*(kg|g|l|lt|ml|cl)\b/);
    if (m) {
      const n = parseFloat(m[1].replace(',', '.'));
      const q = parseFloat(m[2].replace(',', '.'));
      const unit = m[3];
      const total = n * q;
      if (unit === 'kg') return { quantite: total * 1000, uniteRef: 'g' };
      if (unit === 'g')  return { quantite: total, uniteRef: 'g' };
      if (unit === 'l' || unit === 'lt') return { quantite: total * 1000, uniteRef: 'ml' };
      if (unit === 'cl') return { quantite: total * 10, uniteRef: 'ml' };
      if (unit === 'ml') return { quantite: total, uniteRef: 'ml' };
    }
    // 2. Pattern simple dans la description : ", 20 l", " 400 g"
    m = d.match(/[\s,](\d+(?:[.,]\d+)?)\s*(kg|g|l|lt|ml|cl)\b/);
    if (m) {
      const q = parseFloat(m[1].replace(',', '.'));
      const unit = m[2];
      if (unit === 'kg') return { quantite: q * 1000, uniteRef: 'g' };
      if (unit === 'g')  return { quantite: q, uniteRef: 'g' };
      if (unit === 'l' || unit === 'lt') return { quantite: q * 1000, uniteRef: 'ml' };
      if (unit === 'cl') return { quantite: q * 10, uniteRef: 'ml' };
      if (unit === 'ml') return { quantite: q, uniteRef: 'ml' };
    }
    // 3. Fallback colonne unité : "bx à 20 lt", "pq à 3 bt"
    m = u.match(/à\s*(\d+(?:[.,]\d+)?)\s*(\w+)/);
    if (m) {
      const n = parseFloat(m[1].replace(',', '.'));
      const unit = m[2];
      if (unit === 'lt' || unit === 'l') return { quantite: n * 1000, uniteRef: 'ml' };
      if (unit === 'cl') return { quantite: n * 10, uniteRef: 'ml' };
      if (unit === 'ml') return { quantite: n, uniteRef: 'ml' };
      if (unit === 'kg') return { quantite: n * 1000, uniteRef: 'g' };
      if (unit === 'g')  return { quantite: n, uniteRef: 'g' };
      // Bouteilles, cartons, sachets, pièces : on traite comme pcs
      return { quantite: n, uniteRef: 'pcs' };
    }
    // 4. "1 pc", "1 bt" (un seul élément)
    m = u.match(/^(\d+(?:[.,]\d+)?)\s*(\w+)$/);
    if (m) {
      const n = parseFloat(m[1].replace(',', '.'));
      const unit = m[2];
      if (unit === 'lt' || unit === 'l') return { quantite: n * 1000, uniteRef: 'ml' };
      if (unit === 'kg') return { quantite: n * 1000, uniteRef: 'g' };
      if (unit === 'g')  return { quantite: n, uniteRef: 'g' };
      return { quantite: n, uniteRef: 'pcs' };
    }
    return { quantite: 1, uniteRef: 'pcs' };
  };

  const WOOD_SHEET_CAT = {
    'food': 'Épicerie sèche', 'alimentaire': 'Épicerie sèche',
    'tabak': 'Autres', 'tabac': 'Autres',
    'wein': 'Alcools', 'vin': 'Alcools', 'vins': 'Alcools',
    'spirituosen': 'Alcools', 'spiritueux': 'Alcools', 'alcool': 'Alcools',
    'bier': 'Alcools', 'biere': 'Alcools', 'champagne': 'Alcools',
    'getränke': 'Boissons', 'boissons': 'Boissons', 'boisson': 'Boissons',
    'molkerei': 'Produits laitiers', 'laitier': 'Produits laitiers',
    'cremerie': 'Crèmerie / fromages', 'fromage': 'Crèmerie / fromages',
    'backwaren': 'Boulangerie / pâtisserie', 'boulangerie': 'Boulangerie / pâtisserie', 'patisserie': 'Boulangerie / pâtisserie',
    'früchte': 'Fruits & légumes', 'gemüse': 'Fruits & légumes', 'fruits': 'Fruits & légumes', 'legume': 'Fruits & légumes',
    'metzgerei': 'Viandes', 'viande': 'Viandes', 'boucherie': 'Viandes', 'volaille': 'Viandes',
    'fischerei': 'Poissons & fruits de mer', 'poisson': 'Poissons & fruits de mer', 'maree': 'Poissons & fruits de mer',
    'surgele': 'Surgelés', 'congele': 'Surgelés', 'frozen': 'Surgelés',
    // Herbes et épices départagées ensuite produit par produit (affinerCategorie).
    'epice': 'Épices', 'herbe': 'Herbes & fleurs', 'gewurz': 'Épices', 'krauter': 'Herbes & fleurs',
    'condiment': 'Condiments / sauces', 'sauce': 'Condiments / sauces',
    'nonfood': 'Hygiène / non alimentaire', 'nearfood': 'Hygiène / non alimentaire', 'hygiene': 'Hygiène / non alimentaire',
  };

  const detectCategory = (sheetName) => {
    const lower = (sheetName || '').toLowerCase();
    for (const [key, cat] of Object.entries(WOOD_SHEET_CAT)) {
      if (lower.includes(key)) return cat;
    }
    return 'Autres';
  };

  const handleImportExcel = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const XLSX = await import('xlsx'); // chargé à la demande (hors bundle du module)
      const wb = lireClasseur(XLSX, await file.arrayBuffer());

      const imported = [];
      const skippedNames = [];

      for (const sheetName of wb.SheetNames) {
        const sh = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(sh, { header: 1 });
        if (!rows || rows.length < 2) continue;

        // ─── Détecter le format ───
        // Format Wood/fournisseur : L0 = titre catégorie, L1 = entête (No d'art. | Description | Unité | - | Prix)
        // Format inventaire      : colonne A = vide, col B = catégorie, col C = produit, col D = prixUnit
        // Format catalogue std   : col A = catégorie, col B = nom, col C = unité, col D = prix

        const firstRow = (rows[0] || []).map(c => String(c || '').toLowerCase());
        const secondRow = (rows[1] || []).map(c => String(c || '').toLowerCase());
        const isWoodFormat = secondRow.some(c => c.includes("no d'art") || c.includes('description') || c.includes('artikel'));
        const isInventaireFormat = !isWoodFormat && (String(rows[1]?.[0] || '').trim() === '' && rows[1]?.length >= 8);
        const catFromSheet = detectCategory(sheetName);

        // ─── Format Wood (fournisseur Metro/Transgourmet/etc.) ───
        if (isWoodFormat) {
          for (let i = 2; i < rows.length; i++) {
            const row = rows[i] || [];
            const ref = String(row[0] || '').trim();
            const desc = String(row[1] || '').trim();
            const uniteCond = String(row[2] || '').trim();
            const prixStr = String(row[4] || row[3] || '0').replace(',', '.');
            if (!desc || !desc.match(/[a-zA-ZàâäéèêëîïôùûüÀÂÄÉÈÊËÎÏÔÙÛÜ]/)) continue;
            const prix = parseFloat(prixStr) || 0;
            if (prix === 0) continue;

            const { quantite, uniteRef } = parseFullQuantity(desc, uniteCond);
            const nom = desc.replace(/,?\s*\d+(?:[.,]\d+)?\s*x\s*\d+(?:[.,]\d+)?\s*(kg|g|l|ml|cl|lt)\s*$/i, '')
                           .replace(/,?\s*\d+(?:[.,]\d+)?\s*(kg|g|l|ml|cl|lt)\s*$/i, '')
                           .trim().replace(/,\s*$/, '');
            const prixUnit = quantite > 0 ? prix / quantite : prix;

            imported.push({
              nom,
              categorie: catFromSheet,
              conditionnement: uniteCond,
              uniteRef,
              prixUnitaire: parseFloat(prixUnit.toFixed(6)),
              referenceFourn: ref,
              etablissementId: etabId,
              actif: true,
            });
          }
        // ─── Format inventaire Samper ───
        } else if (isInventaireFormat) {
          for (let i = 1; i < rows.length; i++) {
            const row = rows[i] || [];
            const cat = String(row[1] || '').trim();
            const nom = String(row[2] || '').trim();
            if (!nom || nom.toLowerCase() === 'produit') continue;
            const pxUnit = parseFloat(row[3]) || 0;
            const pxKg = parseFloat(row[5]) || 0;
            const prixUnit = pxKg > 0 ? pxKg / 1000 : pxUnit;
            const uniteRef = pxKg > 0 ? 'g' : 'pcs';
            imported.push({ nom, categorie: cat || 'Autres', uniteRef, prixUnitaire: prixUnit, etablissementId: etabId, actif: true });
          }
        // ─── Format catalogue standard ───
        } else {
          let headerIdx = 0;
          for (let i = 0; i < Math.min(5, rows.length); i++) {
            const joined = (rows[i] || []).map(c => String(c || '').toLowerCase()).join('|');
            if (joined.includes('produit') || joined.includes('nom') || joined.includes('description')) { headerIdx = i; break; }
          }
          for (let i = headerIdx + 1; i < rows.length; i++) {
            const row = rows[i] || [];
            const cat = String(row[0] || '').trim() || catFromSheet;
            const nom = String(row[1] || '').trim();
            if (!nom) continue;
            const uniteRef = String(row[2] || 'pcs').trim();
            const prix = parseFloat(String(row[3] || '0').replace(',', '.')) || 0;
            const cond = String(row[5] || '').trim();
            imported.push({ nom, categorie: cat, uniteRef, prixUnitaire: prix, conditionnement: cond, etablissementId: etabId, actif: true });
          }
        }
      }

      // Herbes fraîches et épices sont souvent sur une même feuille fournisseur :
      // départagées ici par le nom de chaque produit.
      imported.forEach((p) => { p.categorie = affinerCategorie(p.nom, p.categorie); });

      // ─── Analyse pré-import : doublons + prix aberrants ───
      // On ne sauvegarde pas tout de suite. On classe les produits scannés
      // en 3 catégories pour que l'utilisateur valide avant l'écriture en DB.

      // Index des produits existants par référence ET par nom normalisé
      const existingByRef = new Map();
      const existingByName = new Map();
      produits.forEach(p => {
        if (p.referenceFourn && p.referenceFourn.trim()) {
          existingByRef.set(p.referenceFourn.trim().toLowerCase(), p);
        }
        const nKey = normalizeName(p.nom);
        if (nKey) existingByName.set(nKey, p);
      });

      // Index aussi parmi les produits importés (cas où le fichier contient lui-même des doublons)
      const seenInImport = new Set();

      const newItems = [];        // produits OK à importer
      const duplicates = [];      // doublons détectés (vs DB ou intra-fichier)
      const aberrants = [];       // prix aberrants

      for (const p of imported) {
        const refKey = (p.referenceFourn || '').trim().toLowerCase();
        const nameKey = normalizeName(p.nom);

        // Cas 1 : doublon vs DB existante (par référence puis par nom)
        let existingMatch = null;
        const parRef = refKey && memeReference(p.nom, existingByRef.get(refKey));
        if (parRef) {
          existingMatch = existingByRef.get(refKey);
        } else if (nameKey && existingByName.has(nameKey)) {
          existingMatch = existingByName.get(nameKey);
        }

        // Cas 2 : doublon intra-fichier
        const intraKey = refKey || nameKey;
        const isIntraDup = intraKey && seenInImport.has(intraKey);
        if (intraKey) seenInImport.add(intraKey);

        if (existingMatch || isIntraDup) {
          duplicates.push({
            ...p,
            _existing: existingMatch,
            _intraDup: isIntraDup,
            _matchReason: existingMatch
              ? (parRef ? 'référence' : 'nom')
              : 'présent 2× dans le fichier',
          });
          continue;
        }

        // Cas 3 : prix aberrant
        const aberrantReason = detectAberrantPrice(p.prixUnitaire, p.uniteRef);
        if (aberrantReason) {
          aberrants.push({ ...p, _reason: aberrantReason });
          continue;
        }

        newItems.push(p);
      }

      // Ouvrir la modale de prévisualisation à la place de l'import direct
      setImportReport({
        newItems,
        duplicates,
        aberrants,
        totalScanned: imported.length,
      });
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu importer votre fichier. ${messageErreur(err, 'catalogue')}`, 'error');
      console.error('[handleImportExcel]', err);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // Confirme l'import après prévisualisation
  // mode: 'safe' (uniquement nouveaux) | 'all' (nouveaux + doublons écrasés + aberrants forcés)
  const confirmImport = async (mode = 'safe') => {
    if (!importReport) return;
    setImporting(true);
    try {
      const toImport = mode === 'safe'
        ? importReport.newItems
        : [...importReport.newItems, ...importReport.duplicates, ...importReport.aberrants];
      let saved = 0;
      const errors = [];
      for (const p of toImport) {
        try {
          // Si c'est un doublon avec un existing, on conserve l'id existant pour update
          const payload = p._existing ? miseAJourProduit(p, p._existing) : p;
          // Nettoyer les champs internes
          delete payload._existing;
          delete payload._intraDup;
          delete payload._matchReason;
          delete payload._reason;
          await legacySB.db.upsertProduit(payload);
          saved++;
        } catch (err) {
          errors.push(p.nom);
          console.error('[upsertProduit]', err);
        }
      }
      setImportReport(null);
      notifyLegacy(errors.length ? `Produits importés : ${saved}. Échecs : ${errors.length}.` : `Produits importés : ${saved}.`, errors.length ? 'warning' : 'success');
    } finally {
      setImporting(false);
    }
  };

  // Sélection de masse : la case de l'entête, le compte et les gestes.
  const toutCoche = filtered.length > 0 && selected.size === filtered.length;
  const cocherTout = (e) => setSelected(e.target.checked ? new Set(filtered.map((p) => p.id)) : new Set());
  const compteSelection = `${selected.size} produit${selected.size > 1 ? 's' : ''} sélectionné${selected.size > 1 ? 's' : ''}`;
  const gestesSelection = selected.size > 0 && (
    <>
      <select
        aria-label="Attribuer fournisseur"
        className="cat-choix"
        value=""
        onChange={async e => {
          const fournisseurId = e.target.value;
          if (!fournisseurId) return;
          const fourn = fournisseurs.find(f => f.id === fournisseurId);
          if (!fourn) return;
          if (!confirmLegacy(`Voulez-vous attribuer "${fourn.nom}" à ${selected.size} produit${selected.size > 1 ? 's' : ''} sélectionné${selected.size > 1 ? 's' : ''} ?`)) return;
          let ok = 0;
          for (const prodId of selected) {
            const prod = produits.find(p => p.id === prodId);
            if (!prod) continue;
            try {
              await legacySB.db.upsertProduit({ ...prod, fournisseurId, etablissementId: etabId });
              ok++;
            } catch (err) { console.error(err); }
          }
          setSelected(new Set());
          alertLegacy(`${ok} produit${ok > 1 ? 's' : ''} mis à jour.`);
        }}
      >
        <option value="">Attribuer un fournisseur…</option>
        {(fournisseurs || []).map(f => <option data-no-translate="" key={f.id} value={f.id}>{f.nom}</option>)}
      </select>
      <Btn
        variant="danger"
        onClick={async () => {
          if (!confirmLegacy(
            `Supprimer définitivement ${selected.size} ${selected.size > 1 ? 'produits et leurs liens' : 'produit et ses liens'} avec les recettes ?`
          )) return;
          let ok = 0;
          let errors = 0;
          for (const prodId of selected) {
            try {
              await legacySB.db.deleteProduit(prodId);
              ok++;
            } catch (err) {
              console.error('[deleteProduit]', prodId, err);
              errors++;
            }
          }
          setSelected(new Set());
          if (errors > 0) {
            notifyLegacy(`Produits supprimés : ${ok}. Échecs : ${errors}.`, 'warning');
          } else {
            notifyLegacy(`Produits supprimés : ${ok}.`, 'success');
          }
        }}
        title="Supprimer définitivement les produits sélectionnés"
      >
        Supprimer
      </Btn>
      <Btn onClick={() => setSelected(new Set())}>Désélectionner</Btn>
    </>
  );

  const cats = ['Tous', ...categoriesMaison];
  const totalValeur = produits.reduce((s, p) => s + (p.prixUnitaire || 0), 0);

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)' }}>Chargement…</div>;

  const nouveauFournisseur = () => { setEditFourn(null); setShowFournForm(true); };
  const imports = [
    isConsultant && { titre: 'Scanner une facture', detail: 'Photo ou PDF d’une facture : les produits et les prix sont lus pour vous.', onClick: () => setShowScan(true) },
    isConsultant && { titre: 'Import intelligent', detail: 'Un fichier de fournisseur, quelle que soit sa forme.', onClick: () => setShowAiImport(true) },
    !importing && { titre: 'Fichier Excel', detail: 'Le modèle du catalogue, une ligne par produit.', onClick: () => fileRef.current?.click() },
  ];

  return (
    <div style={cat.root}>
      {/* Les vues à gauche, les actions à droite : une seule barre. */}
      <div className="cat-tete">
        <SegmentedTabs
          active={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: 'produits', label: `Produits (${produits.length})` },
            { id: 'fournisseurs', label: `Fournisseurs (${fournisseurs.length})` },
            // Lignes de fiches sans produit, reliées par nom en un geste (plan 15, lot 4).
            ...(canWrite ? [{ id: 'relier', label: 'Ingrédients à relier' }] : []),
          ]}
        />
        {/* Une action principale, une secondaire, et les trois façons
            d'importer rangées dans une seule fenêtre ; « Régler » mène aux
            catégories et unités de la maison. Au téléphone, tout tient sur la
            ligne des vues, avec le signe du nouveau produit. */}
        <div className="module-actions tete-courte">
          <BoutonRegler section="catalogue" user={user} etablissement={etablissement} />
        {canWrite && (
          <>
            <GestesTete id="catalogue-gestes" titre="Catalogue produits" gestes={[
              { titre: 'Nouveau fournisseur', Icone: Truck, onClick: nouveauFournisseur },
              { titre: 'Importer des produits', Icone: FileDown, choix: imports },
            ]}>
              <Btn onClick={nouveauFournisseur}>Nouveau fournisseur</Btn>
              <BoutonActions id="catalogue-importer" label={importing ? 'Import…' : 'Importer'} style={stF.secondaire} titre="Importer des produits" sections={[{ items: imports }]} />
            </GestesTete>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={handleImportExcel} disabled={importing} />
            <Btn variant="primary" data-tuto="catalogue-nouveau" onClick={() => { setEditProd(null); setShowProdForm(true); }}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Nouveau produit</span></Btn>
          </>
        )}
        </div>
      </div>

      {activeTab === 'relier' && canWrite && <RelierIngredients etablissement={etablissement} produits={produits} />}

      {activeTab === 'produits' && (
        <>
          {/* Filtres */}
          <div className="cat-filtres">
            <SearchToggle value={search} onChange={setSearch} placeholder="Chercher un produit ou un fournisseur…" />
            {/* Dix-huit catégories : une liste plutôt qu'une rangée de pilules. */}
            <ChoixFiltre
              libelle="Catégorie"
              valeur={catFilter}
              defaut="Tous"
              onChange={setCatFilter}
              options={cats.map(c => ({ id: c, label: c === 'Tous' ? 'Toutes les catégories' : c }))}
            />
            {(nbSansFournisseur > 0 || sansFournisseur) && (
              <button
                type="button"
                className="cat-filtre"
                aria-pressed={sansFournisseur}
                onClick={() => setSansFournisseur(v => !v)}
                data-filtre-sans-fournisseur=""
              >
                <span>Sans fournisseur</span> <span data-no-translate>({nbSansFournisseur})</span>
              </button>
            )}
            {tactile && canWrite && !selectionTactile && filtered.length > 0 && (
              <Btn className="cat-fin" onClick={() => setSelectionTactile(true)}>Sélectionner</Btn>
            )}
            {/* À l'ordinateur, une case cochée ouvre ses gestes au bout de la
                barre : le tableau ne bouge pas sous le pointeur. */}
            {!tactile && canWrite && selected.size > 0 && (
              <div className="cat-coches"><span>{compteSelection}</span>{gestesSelection}</div>
            )}
          </div>

          {/* Table produits */}
          {filtered.length === 0 ? (
            <div style={cat.empty}>
              <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', marginTop: 10 }}>
                {produits.length === 0 ? 'Catalogue vide' : 'Aucun résultat'}
              </div>
              <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 4 }}>
                {produits.length === 0 ? 'Importez votre fichier Excel ou ajoutez un produit manuellement.' : 'Modifiez vos filtres.'}
              </div>
            </div>
          ) : (
            <>
              {/* Barre de sélection, au doigt : après « Sélectionner » */}
              {canWrite && tactile && selectionTactile && (
                <div className="cat-selection">
                  <label>
                    <input type="checkbox" checked={toutCoche} onChange={cocherTout} />
                    {selected.size > 0 ? compteSelection : 'Tout sélectionner'}
                  </label>

                  {gestesSelection}
                  <Btn style={{ marginLeft: 'auto' }} onClick={() => { setSelected(new Set()); setSelectionTactile(false); }}>Terminer</Btn>
                </div>
              )}

              {tactile ? (
                <ListeProduitsTactile
                  produits={filtered}
                  canWrite={canWrite}
                  selection={canWrite && selectionTactile}
                  selected={selected}
                  onBasculer={(id) => { const next = new Set(selected); next.has(id) ? next.delete(id) : next.add(id); setSelected(next); }}
                  onOuvrir={(p) => { setEditProd(p); setShowProdForm(true); }}
                />
              ) : (
              <div className="tableau">
                <table>
                  <thead>
                    <tr>
                      {canWrite && (
                        <th style={{ ...cat.th, width: 44, padding: 0 }}>
                          <label style={cat.caseCible}>
                            <input type="checkbox" className="cat-case" aria-label="Tout sélectionner" checked={toutCoche} onChange={cocherTout} />
                          </label>
                        </th>
                      )}
                      {['Produit', 'Référence', 'Catégorie', 'Fournisseur', 'Prix', ''].map(h => (
                        <th key={h} style={{ ...cat.th, ...(h === 'Prix' ? { textAlign: 'right' } : null) }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(filtered || []).map(p => (
                      <tr key={p.id}>
                        {canWrite && (
                          <td style={{ ...cat.td, width: 44, padding: 0 }}>
                            {/* Le label est la cible : 44 x 44 (WCAG 2.5.8, règle de l'iPad). */}
                            <label style={cat.caseCible}>
                              <input
                                type="checkbox"
                                aria-label={p.nom}
                                checked={selected.has(p.id)}
                                onChange={e => {
                                  const next = new Set(selected);
                                  e.target.checked ? next.add(p.id) : next.delete(p.id);
                                  setSelected(next);
                                }}
                                className="cat-case"
                              />
                            </label>
                          </td>
                        )}
                        <td style={{ ...cat.td, fontWeight: 'var(--g3)' }}>{p.nom}</td>
                        <td style={{ ...cat.td, color: 'var(--text2)' }}>{p.referenceFourn || '-'}</td>
                        <td style={cat.td}>{categorieAffichee(p)}</td>
                        {/* Sélecteur fournisseur inline */}
                        <td style={cat.td}>
                          {canWrite ? (
                            <select
                              value={p.fournisseurId || ''}
                              onChange={async e => {
                                const fId = e.target.value || null;
                                try {
                                  await legacySB.db.upsertProduit({ ...p, fournisseurId: fId, etablissementId: etabId });
                                } catch (err) { notifyLegacy(messageErreur(err, 'catalogue'), 'error'); }
                              }}
                              className="cat-choix"
                              aria-label={`Fournisseur, ${p.nom}`}
                            >
                              <option value="" aria-label="Sans fournisseur"></option>
                              {(fournisseurs || []).map(f => <option data-no-translate="" key={f.id} value={f.id}>{f.nom}</option>)}
                            </select>
                          ) : (
                            p.fournisseurNom || <span style={{ color: 'var(--text2)', fontStyle: 'italic' }}>-</span>
                          )}
                        </td>
                        <td style={{ ...cat.td, fontFamily: 'var(--font-num)', whiteSpace: 'nowrap', textAlign: 'right' }}>
                          {p.prixUnitaire > 0 ? prixAffiche(p.prixUnitaire, p.uniteRef) : <span style={{ color: 'var(--text2)' }}>-</span>}
                        </td>
                        <td style={cat.tdAction}>
                          {canWrite && (
                            <>
                              <button type="button" className="picto" onClick={() => { setEditProd(p); setShowProdForm(true); }} title="Modifier" aria-label="Modifier"><Pencil size={18} aria-hidden="true" /></button>
                              <button type="button" className="picto picto--danger" onClick={() => deleteProd(p.id)} title="Supprimer" aria-label="Supprimer"><Trash2 size={18} aria-hidden="true" /></button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
            </>
          )}
        </>
      )}

      {activeTab === 'fournisseurs' && (
        <div className="tableau">
          {fournisseurs.length === 0 ? (
            <div style={cat.empty}>
              <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', marginTop: 10 }}>Aucun fournisseur</div>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  {['Nom', 'Contact', 'Téléphone', 'Email', 'Nb produits', ''].map(h => (
                    <th key={h} style={cat.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(fournisseurs || []).map(f => {
                  const nbProd = produits.filter(p => p.fournisseurId === f.id || p.fournisseurs?.some(pf => pf.fournisseurId === f.id)).length;
                  return (
                    <tr key={f.id}>
                      <td style={{ ...cat.td, fontWeight: 'var(--g3)' }}>{f.nom}</td>
                      <td style={cat.td}>{f.contact || '-'}</td>
                      <td style={cat.td}>{f.tel || '-'}</td>
                      <td style={cat.td}>{f.email || '-'}</td>
                      <td style={cat.td}>{`${nbProd} ${nbProd > 1 ? 'produits' : 'produit'}`}</td>
                      <td style={cat.tdAction}>
                        {canWrite && (
                          <>
                            <button type="button" className="picto" onClick={() => { setEditFourn(f); setShowFournForm(true); }} title="Modifier" aria-label="Modifier"><Pencil size={18} aria-hidden="true" /></button>
                            <button type="button" className="picto picto--danger" onClick={() => deleteFourn(f.id)} title="Supprimer" aria-label="Supprimer"><Trash2 size={18} aria-hidden="true" /></button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ─── Modal Produit ─── */}
      {showProdForm && (
        <ProduitForm
          prod={editProd}
          fournisseurs={fournisseurs}
          etabId={etabId}
          categories={categoriesMaison}
          unitesMaison={reglagesCatalogue.unites}
          onSave={saveProd}
          onClose={() => setShowProdForm(false)}
        />
      )}

      {/* ─── Modal Fournisseur ─── */}
      {showFournForm && (
        <FournisseurForm
          fourn={editFourn}
          onSave={saveFourn}
          onClose={() => setShowFournForm(false)}
        />
      )}

      {/* ─── Modal Prévisualisation Import ─── */}
      {importReport && (
        <ImportPreviewModal
          report={importReport}
          importing={importing}
          onCancel={() => setImportReport(null)}
          onConfirmSafe={() => confirmImport('safe')}
          onConfirmAll={() => confirmImport('all')}
        />
      )}

      {/* ─── Modal Scan de facture ─── */}
      {showScan && (
        <ScanFacture
          etabId={etabId}
          fournisseurs={fournisseurs}
          catalogue={produits}
          legacySB={legacySB}
          user={user}
          onClose={() => setShowScan(false)}
          onDone={async () => {
            try {
              const ps = await legacySB.db.listProduits(etabId);
              if (Array.isArray(ps)) setProduits(ps);
            } catch (e) { /* le realtime rafraichira la liste */ }
          }}
        />
      )}

      {/* ─── Modal Import IA ─── */}
      {showAiImport && (
        <CatalogueAiImporter
          etabId={etabId}
          existingProduits={produits}
          fournisseurs={fournisseurs}
          onClose={() => setShowAiImport(false)}
        />
      )}

    </div>
  );
};

// Liste des produits au doigt (tablette, téléphone ; lot 3) : une ligne par
// produit, nom, catégorie, fournisseur et prix, sans liste déroulante ni
// bouton dessus. Toucher la ligne ouvre la fiche du produit (qui peut
// écrire) ; en sélection, la ligne entière coche le produit.
function ListeProduitsTactile({ produits, canWrite, selection, selected, onBasculer, onOuvrir }) {
  return (
    <div className="bandes">
      {produits.map((p) => {
        const contenu = (
          <span className="cat-texte">
            <strong>{p.nom}</strong>
            <span className="cat-detail">
              <span>{categorieAffichee(p)}</span>
              {p.fournisseurNom ? <span data-no-translate="">{p.fournisseurNom}</span> : <span>Sans fournisseur</span>}
              {p.referenceFourn ? <span data-no-translate="">{p.referenceFourn}</span> : null}
            </span>
            <span className="cat-prix" data-no-translate="">{p.prixUnitaire > 0 ? prixAffiche(p.prixUnitaire, p.uniteRef) : '-'}</span>
          </span>
        );
        if (selection) {
          return (
            <label key={p.id} className="cat-ligne">
              <input type="checkbox" className="cat-case" aria-label={p.nom} checked={selected.has(p.id)} onChange={() => onBasculer(p.id)} />
              {contenu}
            </label>
          );
        }
        return canWrite
          ? <button key={p.id} type="button" className="cat-ligne" onClick={() => onOuvrir(p)}>{contenu}</button>
          : <div key={p.id} className="cat-ligne">{contenu}</div>;
      })}
    </div>
  );
}

// ─── Formulaire Produit ───
const ProduitForm = ({ prod, fournisseurs, etabId, onSave, onClose, categories = CATEGORIES_PRODUITS, unitesMaison = [] }) => {
  const legacySB = dbService.getBridge();
  const [form, setForm] = React.useState(() => (prod ? {
    ...prod,
    // Ancien libellé « Herbes / épices » : la fiche s'ouvre sur sa nouvelle
    // catégorie, que le sélecteur sait afficher.
    categorie: categorieAffichee(prod),
    // mapProduitFromDB expose dans `prixUnitaire` un prix DÉJÀ résolu (celui du
    // fournisseur principal quand il existe). Le champ ci-dessous édite la colonne
    // produits.prix_unitaire, donc il doit partir de `prixUnitaireManuel`. Sans ça,
    // ouvrir puis enregistrer une fiche à références écrasait le prix saisi par
    // un prix fournisseur, et la stratégie « manuel » affichait le mauvais montant.
    prixUnitaire: prod.prixUnitaireManuel ?? prod.prixUnitaire ?? '',
    strategiePrix: prod.strategiePrix || 'max',
    prixVerrouille: !!prod.prixVerrouille,
  } : {
    nom: '', categorie: 'Épicerie sèche', sousCategorie: '', uniteRef: 'g',
    prixUnitaire: '', fournisseurId: '', referenceFourn: '', conditionnement: '',
    notes: '', actif: true, allergenes: [],
    strategiePrix: 'max', prixVerrouille: false,
  }));
  const [historique, setHistorique] = React.useState(null); // null = pas encore demandé
  const [histBusy, setHistBusy] = React.useState(false);
  const [pfRows, setPfRows] = React.useState(prod?.fournisseurs || []);
  const [showAddPF, setShowAddPF] = React.useState(false);
  const [newPF, setNewPF] = React.useState({ fournisseurId: '', prixAchat: '', conditionnement: '', quantiteCond: '', uniteCond: 'g', estPrincipal: false, reference: '' });
  const [saving, setSaving] = React.useState(false);

  const up = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Prix effectivement retenu, calculé sur l'état courant du formulaire (donc
  // il bouge en direct quand on change de stratégie, avant même d'enregistrer).
  const prixRetenu = React.useMemo(() => resolvePrixProduit({
    ...form,
    prixUnitaire: parseFloat(form.prixUnitaire) || 0,
    prixUnitaireManuel: parseFloat(form.prixUnitaire) || 0,
    fournisseurs: pfRows,
  }), [form, pfRows]);

  const provenancePrix = React.useMemo(() => {
    const strategie = form.strategiePrix || 'max';
    const refs = (pfRows || []).filter(pf => Number(pf.prixUnitaire) > 0);
    if (strategie === 'manuel') return 'Prix saisi à la main, sans les prix des fournisseurs.';
    if (!refs.length) return 'Aucun prix fournisseur n’est disponible. Le calcul utilise le prix que vous avez saisi.';
    if (strategie === 'moyenne') return refs.length > 1 ? `Moyenne de ${refs.length} références fournisseur.` : 'Une seule référence fournisseur.';
    const cible = refs.find(pf => Math.abs(Number(pf.prixUnitaire) - prixRetenu) < 1e-9);
    const nom = cible?.fournisseurNom || 'fournisseur non nommé';
    if (strategie === 'principal') return `Référence du fournisseur principal (${nom}).`;
    return `Référence la plus chère sur ${refs.length} (${nom}).`;
  }, [form.strategiePrix, pfRows, prixRetenu]);

  const chargerHistorique = async () => {
    if (!prod?.id || !legacySB) return;
    setHistBusy(true);
    try {
      setHistorique(await legacySB.db.listPrixHistorique(prod.id));
    } catch (err) {
      notifyLegacy(`Nous ne pouvons pas afficher votre historique pour le moment. ${messageErreur(err, 'catalogue')}`, 'error');
      setHistorique([]);
    } finally {
      setHistBusy(false);
    }
  };

  const addPF = async () => {
    if (!newPF.fournisseurId || !newPF.prixAchat) { alertLegacy('Sélectionnez un fournisseur et renseignez un prix.'); return; }
    const pf = { ...newPF, produitId: prod?.id };
    if (prod?.id && legacySB) {
      try {
        await legacySB.db.upsertProduitFournisseur({ ...pf, produitId: prod.id });
        // rechargement via realtime
      } catch (err) { notifyLegacy(messageErreur(err, 'catalogue'), 'error'); return; }
    }
    setPfRows(prev => [...prev, { ...pf, id: 'tmp-' + Date.now(), fournisseurNom: fournisseurs.find(f => f.id === newPF.fournisseurId)?.nom || '' }]);
    setNewPF({ fournisseurId: '', prixAchat: '', conditionnement: '', quantiteCond: '', uniteCond: 'g', estPrincipal: false, reference: '' });
    setShowAddPF(false);
  };

  const handleSave = async () => {
    if (!form.nom.trim()) { alertLegacy('Indiquez le nom pour continuer.'); return; }
    setSaving(true);
    // Le prix a-t-il vraiment bougé ? On ne date que les changements réels, sinon
    // « modifié le » perdrait son sens dès qu'on corrige une faute dans le nom.
    const avant = parseFloat(prod?.prixUnitaireManuel ?? prod?.prixUnitaire);
    const apres = parseFloat(form.prixUnitaire);
    const prixChange = (Number.isFinite(avant) ? avant : null) !== (Number.isFinite(apres) ? apres : null);
    // Le formulaire est une recopie du produit relu : il traine un
    // `prixUnitaireManuel` d'origine que la saisie ne met pas a jour. La garde
    // anti-ecrasement d'upsertProduit privilegie cette cle, il faut donc l'aligner
    // sur la valeur saisie, sinon toute modification de prix serait ignoree.
    const payload = {
      ...form,
      prixUnitaireManuel: form.prixUnitaire,
      ...(prixChange ? { prixMajLe: new Date().toISOString() } : {}),
    };

    await onSave(payload);

    // Trace du changement manuel, pour que l'historique ne montre pas que les scans.
    if (prixChange && prod?.id && Number.isFinite(apres) && legacySB) {
      try {
        await legacySB.db.ajouterPrixHistorique({
          produitId: prod.id,
          fournisseurId: form.fournisseurId || null,
          prixUnitaire: apres,
          source: 'manuel',
        });
      } catch (e) { /* la fiche est enregistrée : l'historique ne doit pas bloquer */ }
    }
    setSaving(false);
  };

  return (
    <div className="modal-full-overlay" style={cat.overlay} onClick={onClose}>
      <div className="modal-full" style={cat.modal} onClick={e => e.stopPropagation()}>
        <div style={fen.entete}>
          <div style={fen.titre}>{prod ? <span data-no-translate>{prod.nom}</span> : 'Nouveau produit'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={onClose}>×</button>
        </div>
        <div style={cat.modalBody}>
          {/* Infos de base */}
          <div style={cat.row2}>
            <div>
              <label style={cat.lbl}>Nom *</label>
              <input style={cat.inp} value={form.nom} onChange={e => up('nom', e.target.value)} placeholder="Gambas entières fraîches" />
            </div>
            <div>
              <label style={cat.lbl}>Catégorie</label>
              <select style={cat.inp} value={form.categorie} onChange={e => up('categorie', e.target.value)}>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
                {form.categorie && !categories.includes(form.categorie) && <option value={form.categorie}>{form.categorie}</option>}
              </select>
            </div>
          </div>
          <div style={cat.row3}>
            <div>
              <label style={cat.lbl}>Unité de référence</label>
              <select style={cat.inp} value={form.uniteRef} onChange={e => up('uniteRef', e.target.value)}>
                {UNITES_REF.map(u => <option key={u.val} value={u.val}>{u.label}</option>)}
              </select>
            </div>
            <div>
              <label style={cat.lbl}>Prix unitaire saisi (CHF / unité)</label>
              <input style={cat.inp} type="number" step="0.0001" value={form.prixUnitaire} onChange={e => up('prixUnitaire', e.target.value)} placeholder="ex: 0.0285 CHF/g" />
            </div>
            <div>
              <label style={cat.lbl}>Conditionnement</label>
              <input style={cat.inp} value={form.conditionnement} onChange={e => up('conditionnement', e.target.value)} placeholder="Carton 5kg" />
            </div>
          </div>
          {pfRows.length > 0 && (
            <p style={{ margin: '-6px 0 0', fontSize: 'var(--t1)', color: 'var(--text2)' }}>Les prix fournisseurs priment, sauf si vous cochez « Prix saisi ci-dessus uniquement ».</p>
          )}
          {/* ─── Stratégie de prix ───
              Le prix retenu quand plusieurs références fournisseurs coexistent.
              Défaut « le plus cher » : chiffrer au moins-disant ferait annoncer
              une marge qu'on ne réalisera pas si la commande part chez l'autre. */}
          <div style={{ marginTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ ...fen.rubrique, margin: 0 }}>Prix retenu pour le chiffrage</div>
              <div style={{ fontSize: 'var(--t4)', fontWeight: 'var(--g-chiffre)', color: 'var(--text)', fontFamily: 'var(--font-num)' }}>
                {prixAffiche(prixRetenu, form.uniteRef) || 'CHF 0.00'}
              </div>
            </div>
            <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', margin: '2px 0 10px' }}>{provenancePrix}</div>
            <div style={cat.row2}>
              <div>
                <label style={cat.lbl}>Stratégie</label>
                <select
                  style={cat.inp}
                  value={form.strategiePrix || 'max'}
                  onChange={e => up('strategiePrix', e.target.value)}
                >
                  <option value="max">Le plus cher (recommandé)</option>
                  <option value="principal">Celui du fournisseur principal</option>
                  <option value="moyenne">Moyenne des références</option>
                  <option value="manuel">Prix saisi ci-dessus uniquement</option>
                </select>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, cursor: 'pointer', fontSize: 'var(--t1)', color: 'var(--text)' }}>
                  <input
                    type="checkbox"
                    checked={!!form.prixVerrouille}
                    onChange={e => up('prixVerrouille', e.target.checked)}
                    style={{ width: 18, height: 18, cursor: 'pointer' }}
                  />
                  Verrouiller le prix
                </label>
              </div>
            </div>
            {form.prixVerrouille && (
              <div style={{ fontSize: 'var(--t1)', color: 'var(--warning-text)', marginTop: 6 }}>
                Vous garderez ce prix même si vous scannez une facture ou importez des données.
              </div>
            )}
          </div>

          <div style={cat.row2}>
            <div>
              <label style={cat.lbl}>Fournisseur principal</label>
              <select style={cat.inp} value={form.fournisseurId} onChange={e => up('fournisseurId', e.target.value)}>
                <option value="">Aucun</option>
                {fournisseurs.map(f => <option data-no-translate="" key={f.id} value={f.id}>{f.nom}</option>)}
              </select>
            </div>
            <div>
              <label style={cat.lbl}>Référence fournisseur</label>
              <input style={cat.inp} value={form.referenceFourn} onChange={e => up('referenceFourn', e.target.value)} placeholder="REF-123" />
            </div>
          </div>
          <div>
            <label style={cat.lbl}>Notes</label>
            <textarea style={{ ...cat.inp, resize: 'vertical' }} rows={2} value={form.notes} onChange={e => up('notes', e.target.value)} />
          </div>

          {/* Allergènes */}
          <div>
            <label style={cat.lbl}>Allergènes contenus dans ce produit</label>
            <ChoixAllergenes
              choisis={form.allergenes} style={{ marginTop: 6 }}
              onBasculer={(id) => up('allergenes', (form.allergenes || []).includes(id) ? form.allergenes.filter(x => x !== id) : [...(form.allergenes || []), id])}
            />
          </div>

          {/* Fournisseurs multiples (uniquement si le produit existe déjà) */}
          {prod?.id && (
            <div style={{ marginTop: 16 }}>
              <div style={cat.rubrique}>
                <div style={{ ...fen.rubrique, margin: 0 }}>Fournisseurs et prix alternatifs</div>
                {!showAddPF && <Btn onClick={() => setShowAddPF(true)}>Ajouter</Btn>}
              </div>
              {pfRows.length > 0 && (
                // 5 colonnes ne tiennent pas dans une modale de 375 px : la table
                // scrolle dans son conteneur, la page ne pane jamais.
                <div className="tableau">
                <table style={{ minWidth: 480 }}>
                  <thead><tr>
                    <th>Fournisseur</th><th>Prix achat</th>
                    <th>Conditionnement</th><th>Prix/unité</th>
                    <th>Principal</th>
                  </tr></thead>
                  <tbody>
                    {(pfRows || []).map(pf => (
                      <tr key={pf.id}>
                        <td style={{ fontWeight: 'var(--g3)' }} data-no-translate="">{pf.fournisseurNom}</td>
                        <td>CHF {pf.prixAchat}</td>
                        <td>{pf.conditionnement || '-'}</td>
                        <td>{pf.prixUnitaire ? prixAffiche(pf.prixUnitaire, form.uniteRef) : '-'}</td>
                        <td>{pf.estPrincipal ? 'Principal' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
              {showAddPF && (
                <div style={{ marginTop: 10 }}>
                  <div style={cat.row3}>
                    <div>
                      <label style={cat.lbl}>Fournisseur</label>
                      <select style={cat.inp} value={newPF.fournisseurId} onChange={e => setNewPF(p => ({ ...p, fournisseurId: e.target.value }))}>
                        <option value="">Choisir…</option>
                        {fournisseurs.map(f => <option data-no-translate="" key={f.id} value={f.id}>{f.nom}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={cat.lbl}>Prix achat (CHF)</label>
                      <input style={cat.inp} type="number" step="0.01" value={newPF.prixAchat} onChange={e => setNewPF(p => ({ ...p, prixAchat: e.target.value }))} />
                    </div>
                    <div>
                      <label style={cat.lbl}>Qté conditionnement</label>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input style={{ ...cat.inp, flex: 2 }} type="number" step="0.001" value={newPF.quantiteCond} onChange={e => setNewPF(p => ({ ...p, quantiteCond: e.target.value }))} placeholder="5" />
                        <select style={{ ...cat.inp, flex: 1 }} value={newPF.uniteCond} onChange={e => {
                          // Une unité de la maison (bouteille 75 cl) se ramène tout
                          // de suite à son unité de référence : 2 bouteilles = 1500 ml.
                          const maison = unitesMaison.find(u => `maison:${u.code}` === e.target.value);
                          if (maison) {
                            setNewPF(p => ({ ...p, uniteCond: maison.base, quantiteCond: String((Number(String(p.quantiteCond).replace(',', '.')) || 1) * maison.facteur) }));
                            return;
                          }
                          setNewPF(p => ({ ...p, uniteCond: e.target.value }));
                        }}>
                          {['g','kg','ml','L','pcs','cs'].map(u => <option key={u} value={u}>{u}</option>)}
                          {unitesMaison.map(u => <option key={u.code} value={`maison:${u.code}`}>{u.code}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 18px', marginTop: 8, justifyContent: 'flex-end' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, marginRight: 'auto', fontSize: 'var(--t2)' }}>
                      <input type="checkbox" checked={newPF.estPrincipal} onChange={e => setNewPF(p => ({ ...p, estPrincipal: e.target.checked }))} />
                      Fournisseur principal
                    </label>
                    <Btn onClick={() => setShowAddPF(false)}>Annuler</Btn>
                    <Btn variant="success" onClick={addPF}>Ajouter ce fournisseur</Btn>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ─── Historique des prix ───
              Chargé à la demande : inutile de payer une requête sur chaque
              ouverture de fiche alors qu'on vient le plus souvent corriger un nom. */}
          {prod?.id && (
            <div style={{ marginTop: 16 }}>
              <div style={cat.rubrique}>
                <div style={{ ...fen.rubrique, margin: 0 }}>Historique des prix</div>
                {historique === null && (
                  <Btn onClick={chargerHistorique} disabled={histBusy}>{histBusy ? 'Chargement…' : 'Afficher'}</Btn>
                )}
              </div>
              {historique !== null && historique.length === 0 && (
                <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)' }}>
                  Votre historique est vide. Scannez une facture ou importez des données pour le remplir.
                </div>
              )}
              {historique !== null && historique.length > 0 && (
                <div className="tableau">
                <table style={{ minWidth: 380 }}>
                  <thead><tr>
                    <th>Date facture</th><th>Fournisseur</th>
                    <th>Prix/unité</th><th>Origine</th>
                  </tr></thead>
                  <tbody>
                    {historique.map((h, i) => {
                      // Écart avec le relevé précédent (la liste est du plus récent au plus ancien).
                      const precedent = historique[i + 1];
                      const delta = precedent && Number(precedent.prixUnitaire) > 0
                        ? ((Number(h.prixUnitaire) - Number(precedent.prixUnitaire)) / Number(precedent.prixUnitaire)) * 100
                        : null;
                      return (
                        <tr key={h.id}>
                          <td>{(h.releveLe || '').split('-').reverse().join('.')}</td>
                          <td data-no-translate="">{h.fournisseurNom || '-'}</td>
                          <td style={{ fontWeight: 'var(--g2)' }}>
                            {prixAffiche(h.prixUnitaire, form.uniteRef) || '-'}
                            {delta !== null && Math.abs(delta) >= 0.5 && (
                              <span style={{
                                marginLeft: 6, fontSize: 'var(--t1)', fontWeight: 'var(--g3)',
                                color: delta > 0 ? 'var(--danger-text)' : 'var(--success-text)',
                              }}>
                                {delta > 0 ? '+' : ''}{delta.toFixed(1)}%
                              </span>
                            )}
                          </td>
                          <td style={{ color: 'var(--text2)' }}>{h.source}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          )}
        </div>
        <div style={fen.pied}>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Enregistrement…' : prod ? 'Enregistrer' : 'Ajouter le produit'}
          </Btn>
        </div>
      </div>
    </div>
  );
};

// ─── Formulaire Fournisseur ───
const FournisseurForm = ({ fourn, onSave, onClose }) => {
  const [form, setForm] = React.useState(fourn || { nom: '', contact: '', tel: '', email: '', adresse: '', notes: '', actif: true });
  const up = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const handleSave = async () => {
    if (!form.nom.trim()) { alertLegacy('Indiquez le nom pour continuer.'); return; }
    await onSave(form);
  };
  return (
    <div className="modal-full-overlay" style={cat.overlay} onClick={onClose}>
      <div className="modal-full" style={{ ...cat.modal, maxWidth: 480 }} onClick={e => e.stopPropagation()}>
        <div style={fen.entete}>
          <div style={fen.titre}>{fourn ? <span data-no-translate>{fourn.nom}</span> : 'Nouveau fournisseur'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={onClose}>×</button>
        </div>
        <div style={cat.modalBody}>
          <div><label style={cat.lbl}>Nom *</label><input style={cat.inp} value={form.nom} onChange={e => up('nom', e.target.value)} placeholder="Metro, Transgourmet…" /></div>
          <div style={cat.row2}>
            <div><label style={cat.lbl}>Contact</label><input style={cat.inp} value={form.contact} onChange={e => up('contact', e.target.value)} /></div>
            <div><label style={cat.lbl}>Téléphone</label><input style={cat.inp} value={form.tel} onChange={e => up('tel', e.target.value)} /></div>
          </div>
          <div><label style={cat.lbl}>Email</label><input style={cat.inp} type="email" value={form.email} onChange={e => up('email', e.target.value)} /></div>
          <div><label style={cat.lbl}>Adresse</label><input style={cat.inp} value={form.adresse} onChange={e => up('adresse', e.target.value)} /></div>
          <div><label style={cat.lbl}>Notes</label><textarea style={{ ...cat.inp, resize: 'vertical' }} rows={2} value={form.notes} onChange={e => up('notes', e.target.value)} /></div>
        </div>
        <div style={fen.pied}>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={handleSave}>{fourn ? 'Enregistrer' : 'Ajouter le fournisseur'}</Btn>
        </div>
      </div>
    </div>
  );
};

// ─── Styles ───
const cat = {
  root: { display: 'flex', flexDirection: 'column', gap: 16 },
  // Tableaux de l'écran : retraits, filets et alignements viennent de .tableau.
  th: { whiteSpace: 'nowrap', verticalAlign: 'middle' },
  td: { verticalAlign: 'middle' },
  tdAction: { padding: '6px 10px', textAlign: 'right', whiteSpace: 'nowrap' },
  caseCible: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, cursor: 'pointer' },
  rubrique: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 44 },
  empty: { padding: 60, textAlign: 'center', color: 'var(--text2)' },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 20 },
  modal: { background: 'var(--surface)', borderRadius: 'var(--r-xl)', boxShadow: 'var(--sh-lg)', width: '100%', maxWidth: 680, maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  modalBody: { ...fen.corps, display: 'flex', flexDirection: 'column', gap: 14 },
  lbl: { display: 'block', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)', marginBottom: 4 },
  inp: { width: '100%', padding: '8px 10px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', fontSize: 'var(--t2)', fontFamily: 'var(--font)', background: 'var(--surface)', color: 'var(--text)', boxSizing: 'border-box' },
  // Au téléphone, un champ à libellé long prend sa ligne.
  row2: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: 10 },
  row3: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 156px), 1fr))', gap: 10 },
};

// ─── Modale de prévisualisation d'import : doublons + prix aberrants ───
const ImportPreviewModal = ({ report, importing, onCancel, onConfirmSafe, onConfirmAll }) => {
  const [activeTab, setActiveTab] = React.useState('summary');
  const { newItems, duplicates, aberrants, totalScanned } = report;

  return (
    <div className="modal-full-overlay" style={ipm.overlay} onClick={onCancel}>
      <div className="modal-full" style={ipm.modal} onClick={e => e.stopPropagation()}>
        <div style={fen.entete}>
          <div>
            <div style={fen.titre}>Prévisualisation de l'import</div>
            <div style={fen.sousTitre}>{totalScanned > 1 ? `${totalScanned} lignes analysées` : `${totalScanned} ligne analysée`}</div>
          </div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={onCancel}>×</button>
        </div>

        {/* KPIs */}
        <div style={ipm.kpisRow}>
          {[
            { libelle: 'Nouveaux', n: newItems.length, encre: 'var(--success-text)' },
            { libelle: 'Doublons', n: duplicates.length, encre: 'var(--warning-text)' },
            { libelle: 'Prix suspects', n: aberrants.length, encre: 'var(--danger-text)' },
          ].map((k) => (
            <div key={k.libelle}>
              <div style={{ ...ipm.kpiValue, color: k.n > 0 ? k.encre : 'var(--text2)' }} data-no-translate>{k.n}</div>
              <div style={ipm.kpiLabel}>{k.libelle}</div>
            </div>
          ))}
        </div>

        {(duplicates.length > 0 || aberrants.length > 0) && (
          <div style={{ padding: '0 22px 6px' }}>
            <SegmentedTabs
              titre="Prévisualisation de l'import" active={activeTab} onChange={setActiveTab}
              tabs={[
                { id: 'summary', label: 'Résumé' },
                ...(duplicates.length > 0 ? [{ id: 'duplicates', label: 'Doublons' }] : []),
                ...(aberrants.length > 0 ? [{ id: 'aberrants', label: 'Prix suspects' }] : []),
              ]}
            />
          </div>
        )}

        {/* Body selon l'onglet */}
        <div style={fen.corps}>
          {activeTab === 'summary' && (
            <div style={fen.colonne}>
              <div style={encadreStyle('succes')}>
                <div style={encadreTitreStyle('succes')}>{newItems.length > 1 ? `${newItems.length} nouveaux produits prêts à être ajoutés` : `${newItems.length} nouveau produit prêt à être ajouté`}</div>
                <div style={ipm.summaryHint}>Nous n’avons détecté aucun conflit avec votre catalogue actuel.</div>
              </div>
              {duplicates.length > 0 && (
                <div style={encadreStyle('alerte')}>
                  <div style={encadreTitreStyle('alerte')}>{duplicates.length > 1 ? `${duplicates.length} doublons détectés` : `${duplicates.length} doublon détecté`}</div>
                  <div style={ipm.summaryHint}>Ces produits existent déjà. « Tout importer » remplace leurs valeurs.</div>
                  <div style={ipm.summaryHint}>Leurs allergènes, leurs notes et leur sous-catégorie sont gardés.</div>
                </div>
              )}
              {aberrants.length > 0 && (
                <div style={encadreStyle('erreur')}>
                  <div style={encadreTitreStyle('erreur')}>{aberrants.length > 1 ? `${aberrants.length} prix suspects` : `${aberrants.length} prix suspect`}</div>
                  <div style={ipm.summaryHint}>Prix et quantité semblent incohérents. Vérifiez l’onglet « Prix suspects » avant l’import.</div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'duplicates' && (
            <div style={ipm.list}>
              {duplicates.map((p, i) => (
                <div key={i} style={ipm.row}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={ipm.rowName}>{p.nom}</div>
                    <div style={ipm.rowMeta}>
                      {p.intraDup ? (
                        <span style={{ color: 'var(--warning-strong)' }}>Présent 2× dans le fichier</span>
                      ) : (
                        <>Doublon (par {p._matchReason}), existant : <strong>{p._existing?.nom}</strong>{p._existing?.prixUnitaire ? `, ${p._existing.prixUnitaire.toFixed(4)} CHF/${p._existing.uniteRef}` : ''}</>
                      )}
                    </div>
                    <div style={ipm.rowMeta}>
                      Nouveau prix : <strong>{p.prixUnitaire?.toFixed(4)} CHF/{p.uniteRef}</strong>
                      {p._existing?.prixUnitaire && p.prixUnitaire !== p._existing.prixUnitaire && (
                        <span style={{ marginLeft: 6, color: p.prixUnitaire > p._existing.prixUnitaire ? 'var(--danger-strong)' : 'var(--success-strong)', fontWeight: 'var(--g2)' }}>
                          {p.prixUnitaire > p._existing.prixUnitaire ? '+' : '-'}{Math.abs((p.prixUnitaire / p._existing.prixUnitaire - 1) * 100).toFixed(1)} %
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'aberrants' && (
            <div style={ipm.list}>
              {aberrants.map((p, i) => (
                <div key={i} style={ipm.row}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={ipm.rowName}>{p.nom}</div>
                    <div style={{ ...ipm.rowMeta, color: 'var(--danger-strong)' }}>
                      {p._reason.texte}
                      {p._reason.prix && <> (<span data-no-translate>{p._reason.prix}</span>)</>}
                    </div>
                    <div style={ipm.rowMeta}>
                      Catégorie&nbsp;: {p.categorie}
                      {p.referenceFourn && `, réf ${p.referenceFourn}`}
                      {p.conditionnement && `, ${p.conditionnement}`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div style={fen.pied}>
          <Btn onClick={onCancel} disabled={importing} style={{ marginRight: 'auto' }}>Annuler</Btn>
          {(duplicates.length > 0 || aberrants.length > 0) && (
            <Btn
              onClick={onConfirmAll} disabled={importing}
              title="Remplace les doublons et importe les prix suspects"
            >
              {importing ? 'Import…' : `Tout importer (${newItems.length + duplicates.length + aberrants.length})`}
            </Btn>
          )}
          <Btn variant="primary" onClick={onConfirmSafe} disabled={importing || newItems.length === 0}>
            {importing ? 'Import…' : `Importer ${newItems.length} nouveau${newItems.length > 1 ? 'x' : ''}`}
          </Btn>
        </div>
      </div>
    </div>
  );
};

const ipm = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 12 },
  modal: { background: 'var(--surface)', borderRadius: 'var(--r-xl)', boxShadow: 'var(--sh-lg)', width: 720, maxWidth: '94vw', maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  kpisRow: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, padding: '10px 22px 16px' },
  kpiLabel: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  kpiValue: { fontSize: 'var(--t6)', fontWeight: 'var(--g-chiffre)', fontFamily: 'var(--font-num)', lineHeight: 1.15 },
  summaryHint: { fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.45 },
  list: { paddingTop: 4 },
  row: { padding: '10px 0' },
  rowName: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' },
  rowMeta: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 3 },
};

export default Catalogue;
