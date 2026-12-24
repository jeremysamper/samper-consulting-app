import React from 'react';
import { notifyLegacy, confirmLegacy } from '../../../legacy/legacyApi.js';
import { dbService } from '../../../services/dbService.js';
import CatalogueImportPreview from './CatalogueImportPreview.jsx';
import { CATEGORIES_PRODUITS, affinerCategorie } from '../categoriesCatalogue.js';
import { memeReference, miseAJourProduit } from './miseAJourProduit.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { lireClasseur } from '../../../utils/lireClasseur.js';
import { Anneau, Btn, Precisions } from '../../../components/ui/index.jsx';
import { Fenetre, st } from '../../../components/ui/Fenetres.jsx';

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// ═══════════════════════════════════════════════════════════════
// CatalogueAiImporter - import de catalogue produits assisté par IA.
//
// L'IA lit un fichier fournisseur brut (Excel/CSV/PDF, formats variables),
// en extrait des produits structurés ET signale les anomalies. Pour les
// gros fichiers, l'analyse se fait par LOTS successifs (chunks) afin que
// la totalité des lignes soit traitée. Un contrôle local complète la
// vérification (doublons / prix aberrants). L'utilisateur choisit le
// fournisseur, relit et corrige avant l'insertion par lots.
// ═══════════════════════════════════════════════════════════════

// Nombre de lignes de produits envoyées à l'IA par appel.
// 40 lignes max pour rester sous la limite de tokens et éviter les réponses tronquées.
const CHUNK_ROWS = 40;
// Appels IA menés en parallèle.
const PARSE_CONCURRENCY = 4;

// Catégories officielles du catalogue (source unique : categoriesCatalogue.js).
const CATALOGUE_CATS = CATEGORIES_PRODUITS;

// Normalise la catégorie renvoyée par l'IA vers une des catégories officielles.
// Herbes et épices sortent sous l'ancien libellé commun : `affinerCategorie`
// les départage ensuite d'après le nom du produit (cf. annotate).
// L'IA peut répondre "Légumes", "Viandes", "Crémerie"… ce filtre corrige.
function normalizeCategory(raw) {
  const n = (raw || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  if (!n) return 'Autres';
  const exact = CATALOGUE_CATS.find(c =>
    c.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') === n
  );
  if (exact) return exact;
  // Viandes - avant fromage/cremerie pour éviter les faux positifs
  if (/viande|boucherie|boeuf|veau|porc|agneau|gibier|volaille|poulet|canard|dinde|lapin/.test(n)) return 'Viandes';
  // Poissons & fruits de mer
  if (/poisson|maree|saumon|thon|cabillaud|sole|dorade|truite|fruit.?de.?mer|crevette|moule|huitre|homard|langoustine/.test(n)) return 'Poissons & fruits de mer';
  // Fruits & légumes
  if (/legume|fruit|tomate|carotte|pomme.?de.?terre|salade|oignon|courgette|epinard|champignon/.test(n)) return 'Fruits & légumes';
  // Crèmerie / fromages - fromage avant lait pour éviter "fromage blanc" → Produits laitiers
  if (/fromage|comte|gruyere|emmental|roquefort|brie|camembert|parmesan|mozzarella|cremerie/.test(n)) return 'Crèmerie / fromages';
  // Produits laitiers
  if (/lait|creme|beurre|yaourt|serac|mascarpone|ricotta/.test(n)) return 'Produits laitiers';
  // Boulangerie / pâtisserie
  if (/boulangerie|patisserie|pain|viennoiserie|gateau|tarte|croissant|brioche|biscuit/.test(n)) return 'Boulangerie / pâtisserie';
  // Alcools - vin, bière, spiritueux
  if (/\bvin\b|champagne|whisky|cognac|rhum|vodka|gin|porto|liqueur|spiritueux|alcool|biere/.test(n)) return 'Alcools';
  // Boissons sans alcool
  if (/boisson|eau|jus|soda|sirop|\bthe\b|cafe|infusion/.test(n)) return 'Boissons';
  // Surgelés
  if (/surgele|congele|glace/.test(n)) return 'Surgelés';
  // Condiments / sauces
  if (/condiment|sauce|moutarde|ketchup|vinaigre|curry|paprika|cumin|poivre|piment/.test(n)) return 'Condiments / sauces';
  // Herbes & fleurs / Épices : départagées par le nom du produit ensuite.
  if (/epice|herbe|fleur|basilic|thym|romarin|persil|coriandre|laurier|menthe/.test(n)) return 'Herbes / épices';
  // Hygiène / non alimentaire
  if (/hygiene|nonfood|detergent|savon|desinfectant|emballage|materiel/.test(n)) return 'Hygiène / non alimentaire';
  // Épicerie sèche (fallback large)
  if (/epicerie|farine|pate|riz|sucre|bouillon|conserve|lentille|semoule|polenta/.test(n)) return 'Épicerie sèche';
  return 'Autres';
}

// Déduit la catégorie probable à partir du nom de la feuille Excel.
// Sert d'indice de contexte passé à l'IA dans l'en-tête de chaque lot.
function categoryFromSheetName(sheetName) {
  const n = (sheetName || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/viande|boucherie|boeuf|veau|porc|agneau|gibier|volaille|poulet|metzgerei/.test(n)) return 'Viandes';
  if (/poisson|maree|fischerei|seafood/.test(n)) return 'Poissons & fruits de mer';
  if (/legume|fruit|fruchte|gemuse|maraicher/.test(n)) return 'Fruits & légumes';
  if (/cremerie|fromage|molkerei/.test(n)) return 'Crèmerie / fromages';
  if (/laitier|dairy/.test(n)) return 'Produits laitiers';
  if (/boulangerie|patisserie|pain|backwaren|viennoiserie/.test(n)) return 'Boulangerie / pâtisserie';
  if (/alcool|\bvin\b|vins|wein|spiritueux|spirituosen|champagne|biere|bier/.test(n)) return 'Alcools';
  if (/boisson|getranke|soda|jus/.test(n)) return 'Boissons';
  if (/surgele|congele|frozen/.test(n)) return 'Surgelés';
  if (/condiment|sauce|vinaigre/.test(n)) return 'Condiments / sauces';
  if (/epice|herbe|gewurz/.test(n)) return 'Herbes / épices';
  if (/hygiene|nonfood|nearfood|detergent|emballage|non.alimentaire/.test(n)) return 'Hygiène / non alimentaire';
  if (/epicerie|alimentation|food\b|sec\b/.test(n)) return 'Épicerie sèche';
  return 'Autres';
}

// Normalise un nom pour comparaison (minuscule, sans accents/ponctuation).
const normalizeName = (s) => (s || '')
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

// Détecte un prix unitaire aberrant - renvoie un libellé ou null.
const detectAberrantPrice = (prix, uniteRef) => {
  if (prix == null || isNaN(prix)) return 'Indiquez le prix pour continuer.';
  if (prix <= 0) return 'prix nul';
  if (uniteRef === 'g' || uniteRef === 'ml') {
    if (prix < 0.00001) return 'prix très bas, unité à vérifier';
    if (prix > 10) return 'prix très élevé, unité à vérifier';
  }
  if (uniteRef === 'pcs') {
    if (prix < 0.05) return 'prix très bas, à vérifier';
    if (prix > 10000) return 'prix très élevé, à vérifier';
  }
  return null;
};

// Découpe une liste de lignes en lots, chaque lot préfixé d'un en-tête
// de contexte (titres de colonnes) pour que l'IA comprenne la structure.
function chunkLines(header, rows) {
  // Filtre les lignes vides OU entièrement composées de séparateurs/espaces (" | | | ").
  const clean = rows.map(r => String(r || '').trim()).filter(l => l.replace(/[\s|]/g, '').length > 0);
  const out = [];
  for (let i = 0; i < clean.length; i += CHUNK_ROWS) {
    const part = clean.slice(i, i + CHUNK_ROWS);
    out.push((header ? header + '\n' : '') + part.join('\n'));
  }
  return out;
}

// Convertit un fichier (Excel, CSV ou PDF) en lots de texte pour l'IA.
// Renvoie { chunks: string[], stats: SheetStat[] }.
// Correction clé : les 2 premières lignes d'une feuille (titre + colonnes) sont placées
// UNIQUEMENT dans l'en-tête de contexte (répété en préfixe de chaque lot) - elles ne
// sont PAS renvoyées une seconde fois dans les données, ce qui évitait la duplication.
async function fileToChunks(file) {
  const name = (file.name || '').toLowerCase();
  const toLine = (r) => (Array.isArray(r) ? r : []).map(c => (c == null ? '' : String(c))).join(' | ');

  if (name.endsWith('.csv') || file.type === 'text/csv') {
    const lines = (await file.text()).split(/\r?\n/);
    const header = lines[0] || '';
    const data = lines.slice(1);
    const chunks = chunkLines(header, data);
    return {
      chunks,
      stats: [{ sheet: 'CSV', rowsTotal: lines.length, rowsData: data.length, chunks: chunks.length, skipped: false, catHint: 'Autres' }],
    };
  }

  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const { pdfToText } = await import('./pdfText.js');
    const { text, scanned } = await pdfToText(await file.arrayBuffer());
    if (scanned) {
      throw new Error('Ce PDF est une image. Choisissez un PDF au texte sélectionnable ou un fichier Excel ou CSV.');
    }
    const lines = text.split(/\r?\n/);
    const chunks = chunkLines('', lines);
    return {
      chunks,
      stats: [{ sheet: 'PDF', rowsTotal: lines.length, rowsData: lines.length, chunks: chunks.length, skipped: false, catHint: 'Autres' }],
    };
  }

  // ── Excel / XLS ──
  const XLSX = await import('xlsx'); // chargé à la demande (hors bundle du module)
  const wb = lireClasseur(XLSX, await file.arrayBuffer());
  const chunks = [];
  const stats = [];

  wb.SheetNames.forEach((sn) => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn] || {}, { header: 1, blankrows: false });
    if (!rows.length) {
      stats.push({ sheet: sn, rowsTotal: 0, rowsData: 0, chunks: 0, skipped: true, catHint: 'Autres' });
      return;
    }

    // Catégorie déduite du nom de la feuille → indice de contexte pour l'IA
    const catHint = categoryFromSheetName(sn);

    // En-tête de contexte : nom de feuille + catégorie suggérée + 2 premières lignes
    const headerParts = [`# Feuille : ${sn}`];
    if (catHint !== 'Autres') headerParts.push(`# Catégorie suggérée : ${catHint}`);
    rows.slice(0, 2).forEach(r => headerParts.push(toLine(r)));
    const ctxHeader = headerParts.join('\n');

    // Données : à partir de la ligne 2 pour éviter de dupliquer les en-têtes déjà dans ctxHeader.
    const dataLines = rows.slice(2).map(toLine);
    const sheetChunks = chunkLines(ctxHeader, dataLines);
    chunks.push(...sheetChunks);

    stats.push({
      sheet: sn,
      rowsTotal: rows.length,
      rowsData: dataLines.length,
      chunks: sheetChunks.length,
      skipped: false,
      catHint,
    });
  });

  return { chunks, stats };
}

const CatalogueAiImporter = ({ etabId, existingProduits = [], fournisseurs = [], onClose }) => {
  const legacySB = dbService.getBridge();
  const [step, setStep] = React.useState('pick'); // pick | parsing | preview | inserting
  const [fileName, setFileName] = React.useState('');
  const [fournisseurId, setFournisseurId] = React.useState('');
  const [produits, setProduits] = React.useState([]);
  const [progress, setProgress] = React.useState({ done: 0, total: 0 });
  const fileRef = React.useRef(null);
  const cancelRef = React.useRef(false);
  const [fileStats, setFileStats] = React.useState(null);   // statistiques par feuille
  const [parseErrors, setParseErrors] = React.useState(0);  // lots IA ayant échoué
  const [arret, setArret] = React.useState(null);           // null, 'demande' ou 'fin' (la partie en cours s'achève)
  // Fermée pendant l'ajout, la fenêtre laisse les écritures finir : la fin se
  // dit par un message, sans refermer un import ouvert entre-temps.
  const ouvert = React.useRef(true);
  React.useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);

  // Index des produits déjà au catalogue (référence + nom normalisé).
  const existIndex = React.useMemo(() => {
    const byRef = new Map();
    const byName = new Map();
    (existingProduits || []).forEach((p) => {
      const ref = (p.referenceFourn || '').trim().toLowerCase();
      if (ref) byRef.set(ref, p);
      const n = normalizeName(p.nom);
      if (n) byName.set(n, p);
    });
    return { byRef, byName };
  }, [existingProduits]);

  // Ajoute les drapeaux locaux (doublon, prix aberrant, _tempId) aux produits IA.
  const annotate = (p, idx = 0) => {
    const issues = [...(p.issues || [])];
    const refKey = (p.referenceFourn || '').trim().toLowerCase();
    const nameKey = normalizeName(p.nom);
    // Normalise la catégorie IA vers les catégories officielles.
    const categorie = affinerCategorie(p.nom, normalizeCategory(p.categorie));
    const parRef = refKey ? existIndex.byRef.get(refKey) : null;
    const existing = (parRef && memeReference(p.nom, parRef) && parRef)
      || (nameKey && existIndex.byName.get(nameKey))
      || null;
    if (existing && !issues.some(i => i.toLowerCase().includes('doublon') || i.toLowerCase().includes('catalogue'))) {
      issues.push('déjà au catalogue');
    }
    const ab = detectAberrantPrice(Number(p.prixUnitaire), p.uniteRef);
    if (ab && !issues.some(i => i.toLowerCase().includes('prix'))) issues.push(ab);
    if (!p.nom) issues.push('Indiquez le nom pour continuer.');
    return {
      ...p,
      categorie,
      _tempId: 'p' + idx + '-' + Math.random().toString(36).slice(2, 6),
      issues,
      _selected: !!p.nom,
      _existing: existing,
      _dupAction: existing ? 'update' : null,
    };
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!legacySB) { notifyLegacy('La base de données n’est pas disponible pour le moment.', 'error'); return; }
    setFileName(file.name);
    setArret(null);
    setStep('parsing');
    setProgress({ done: 0, total: 0 });
    cancelRef.current = false;
    try {
      const { chunks, stats } = await fileToChunks(file);
      setFileStats(stats || []);
      if (!chunks.length) {
        notifyLegacy('Nous n’avons trouvé aucune donnée dans ce fichier. Vérifiez qu’il contient des informations lisibles.', 'error');
        setStep('pick');
        return;
      }
      // Gros fichier : on prévient avant de lancer de nombreux appels IA.
      if (chunks.length > 8 && !confirmLegacy(
        `La lecture en ${chunks.length} parties prendra quelques minutes.\n\n`
        + `Votre fichier suit le modèle du catalogue ? « Fichier Excel » permet un import immédiat.\n\n`
        + `Lancer la lecture ?`
      )) {
        setStep('pick');
        return;
      }
      const { parseCatalogue } = await import('../../../services/aiService.js');
      setProgress({ done: 0, total: chunks.length });
      setParseErrors(0);
      const all = [];
      let errCount = 0;
      for (let i = 0; i < chunks.length; i += PARSE_CONCURRENCY) {
        if (cancelRef.current) break;
        const batch = chunks.slice(i, i + PARSE_CONCURRENCY);
        const res = await Promise.allSettled(batch.map(c => parseCatalogue(c)));
        res.forEach((r) => {
          if (r.status === 'fulfilled') all.push(...(r.value.produits || []));
          else {
            errCount++;
            console.warn('[CatalogueAiImporter] lot IA en erreur :', r.reason);
          }
        });
        setProgress({ done: Math.min(i + PARSE_CONCURRENCY, chunks.length), total: chunks.length });
      }
      setParseErrors(errCount);
      if (!all.length) {
        notifyLegacy('Nous n’avons détecté aucun produit dans ce fichier.', 'info');
        setStep('pick');
        return;
      }
      if (cancelRef.current) {
        notifyLegacy('Lecture arrêtée. Les produits déjà lus sont gardés.', 'info');
      }
      setProduits(all.map((p, i) => annotate(p, i)));
      setStep('preview');
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu importer votre fichier. ${messageErreur(err, 'import catalogue')}`, 'error');
      setStep('pick');
    }
  };

  // Un produit est importable s'il est coché, nommé, et non « ignoré ».
  const isImportable = (p) => !!p._selected && !!(p.nom || '').trim() && p._dupAction !== 'skip';

  const doImport = async () => {
    const toImport = produits.filter(isImportable);
    if (!toImport.length) { notifyLegacy('Vous n’avez sélectionné aucun produit.', 'info'); return; }
    setStep('inserting');
    setProgress({ done: 0, total: toImport.length });
    let saved = 0;
    let errors = 0;
    for (let i = 0; i < toImport.length; i += 10) {
      const batch = toImport.slice(i, i + 10);
      const res = await Promise.allSettled(batch.map((p) => {
        const payload = {
          nom: p.nom.trim(),
          categorie: p.categorie || 'Autres',
          uniteRef: p.uniteRef || 'g',
          conditionnement: p.conditionnement || '',
          prixUnitaire: Number(p.prixUnitaire) || 0,
          referenceFourn: p.referenceFourn || '',
          fournisseurId: fournisseurId || null,
          etablissementId: etabId,
          actif: true,
        };
        // Mise à jour du produit existant uniquement si l'action est « update ».
        const existant = p._dupAction === 'update' ? p._existing : null;
        return legacySB.db.upsertProduit(existant ? miseAJourProduit(payload, existant) : payload);
      }));
      res.forEach((r) => { if (r.status === 'fulfilled') saved += 1; else errors += 1; });
      setProgress({ done: Math.min(i + 10, toImport.length), total: toImport.length });
    }
    notifyLegacy(
      errors
        ? `Import terminé : ${saved} ajouté${saved > 1 ? 's' : ''} ou mis à jour, ${errors} en échec.`
        : `Import terminé : ${saved} produit${saved > 1 ? 's' : ''} ajouté${saved > 1 ? 's' : ''} ou mis à jour.`,
      errors ? 'warning' : 'success',
    );
    if (ouvert.current) onClose();
  };

  const selectedCount = produits.filter(isImportable).length;
  const fournisseurNom = (fournisseurs.find(f => f.id === fournisseurId) || {}).nom || '';

  // Fermer pendant la lecture demande d'abord : ce qui est lu serait perdu.
  const fermer = () => { if (step === 'parsing') setArret((a) => a || 'demande'); else onClose(); };
  const arreter = () => { cancelRef.current = true; setArret('fin'); };

  const pied = {
    pick: (
      <>
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" onClick={() => fileRef.current?.click()}>Choisir un fichier</Btn>
      </>
    ),
    parsing: arret === 'fin' ? (
      <p className="phrase" role="status">La lecture s’arrête après cette partie.</p>
    ) : arret ? (
      <>
        <p className="phrase" role="alert" style={{ flex: '1 1 200px' }}>Voulez-vous arrêter la lecture ? Les produits déjà lus sont gardés.</p>
        <Btn onClick={() => setArret(null)}>Continuer</Btn>
        <Btn variant="danger" onClick={arreter}>Arrêter</Btn>
      </>
    ) : <Btn onClick={arreter}>Arrêter la lecture</Btn>,
    preview: (
      <>
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" disabled={!selectedCount} onClick={doImport}>
          <span>Importer <N>{selectedCount}</N> {selectedCount > 1 ? 'produits' : 'produit'}</span>
        </Btn>
      </>
    ),
    inserting: <Btn onClick={onClose}>Fermer</Btn>,
  }[step];

  return (
    <Fenetre
      id="catalogue-import"
      titre={{ pick: 'Importer un fichier fournisseur', parsing: 'Lecture du fichier', preview: 'Produits lus dans le fichier', inserting: 'Ajout au catalogue' }[step]}
      sousTitre={fileName && step !== 'pick' ? <N>{fournisseurNom ? `${fileName}, ${fournisseurNom}` : fileName}</N> : null}
      onClose={fermer}
      largeur={step === 'preview' ? 1080 : 480}
      pied={pied}
    >
      {/* Un fichier lu ne vit qu'ici : il retient la mise à jour de l'app. */}
      {step !== 'pick' && <span hidden data-brouillon="" />}
      {step === 'pick' && (
        <>
          <p className="phrase">Excel, CSV ou PDF. Vous relisez chaque produit avant l’ajout.</p>
          <label style={st.section}>
            <span style={st.label}>Fournisseur de ce fichier</span>
            <select style={st.champ} value={fournisseurId} onChange={e => setFournisseurId(e.target.value)}>
              <option value="">Aucun fournisseur</option>
              {(fournisseurs || []).map(f => <option data-no-translate="" key={f.id} value={f.id}>{f.nom}</option>)}
            </select>
            <span style={st.remarque}>Noté sur tous les produits importés.</span>
          </label>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.pdf" hidden onChange={handleFile} />
        </>
      )}

      {(step === 'parsing' || step === 'inserting') && (
        <div className="imp-avance" role="status">
          <Anneau part={progress.total ? progress.done / progress.total : 0} taille={56} />
          <span>
            {progress.total === 0 ? 'Ouverture du fichier…'
              : step === 'parsing'
                ? <><span>Partie</span> <N>{progress.done}</N> <span>sur</span> <N>{progress.total}</N></>
                : <><N>{progress.done}</N> <span>sur</span> <N>{progress.total}</N> <span>produits</span></>}
            <span className="rangee-detail">{step === 'parsing' ? 'Vous n’avez encore rien ajouté au catalogue.' : 'Vous pouvez fermer cette fenêtre : l’ajout continue.'}</span>
          </span>
        </div>
      )}

      {step === 'preview' && (
        <>
          {parseErrors > 0 && (
            <div className="fenetre-bandes"><div className="bandeau-alerte"><span><span>Nous n’avons pas pu lire ces parties de votre fichier.</span> <N>{parseErrors}</N></span></div></div>
          )}
          <CatalogueImportPreview produits={produits} onChange={setProduits} />
          {/* Feuille par feuille, seulement quand le classeur en a plusieurs. */}
          {fileStats && fileStats.length > 1 && (
            <Precisions titre="Lignes lues par feuille">
              {fileStats.map(f => (
                <p key={f.sheet}>
                  <N>{f.sheet}</N>{' : '}
                  {f.skipped ? <span>feuille vide</span> : <><N>{f.rowsData}</N> <span>{f.rowsData > 1 ? 'lignes' : 'ligne'}</span></>}
                </p>
              ))}
            </Precisions>
          )}
        </>
      )}
    </Fenetre>
  );
};

export default CatalogueAiImporter;
