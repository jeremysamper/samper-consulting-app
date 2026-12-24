import React from 'react';
import { Anneau, Btn } from '../../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { parseWorkbook, buildFromMapping, FIELD_LABELS } from './ExcelImporter.js';
import ImportPreview, { isRecipeValid } from './ImportPreview.jsx';
import { getUnrecognizedUnits, resetUnrecognizedUnits } from './UnitParser.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { CATEGORIES_PLAT, categorieDuPlat } from '../../../utils/categoriesPlat.js';
import { inscrireGeste } from '../../../services/tempsGagne.js';
import '../../catalogue/catalogue.css';
import '../fenetres.css';

const BATCH_SIZE = 5;

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// Ce qui n'a pas pu être lu ou créé : son nom, puis pourquoi.
const NonLus = ({ lignes, ton = 'warning' }) => lignes.map(({ nom, raison }, i) => (
  <p key={i} className="phrase" data-ton={ton} role="alert" style={{ paddingBlock: 4 }}><N>{nom}</N> : <span>{raison}</span></p>
));

// Nettoie une recette importée -> payload accepté par upsertRecette.
function toRecettePayload(recipe, etabId, userId) {
  return {
    id: 'rec-' + Date.now() + '-' + Math.floor(Math.random() * 100000),
    etablissementId: etabId,
    nom: String(recipe.nom || '').trim() || 'Recette importée',
    categorie: recipe.categorie || 'Plats',
    portions: Number(recipe.portions) || 4,
    prixVente: Number(recipe.prixVente) || 0,
    tempsPreparation: Number(recipe.tempsPreparation) || 0,
    tempsCuisson: Number(recipe.tempsCuisson) || 0,
    tempsTotal: (Number(recipe.tempsPreparation) || 0) + (Number(recipe.tempsCuisson) || 0),
    statut: 'brouillon',
    version: 1,
    allergenesIds: recipe.allergenesIds || [],
    notesConsultant: recipe.notesConsultant || '',
    dressage: recipe.dressage || '',
    conservation: recipe.conservation || '',
    modifie: new Date().toISOString().slice(0, 10),
    modifiePar: userId || null,
    ingredients: (recipe.ingredients || []).map((ing, i) => ({
      id: 'i' + Date.now() + '_' + i + '_' + Math.floor(Math.random() * 1000),
      nom: String(ing.nom || '').trim(),
      quantite: Number(ing.quantite) || 0,
      unite: ing.unite || 'g',
      prixUnit: Number(ing.prixUnit) || 0,
      categorie: ing.categorie || 'Autres',
      ...(ing.produitId ? { produitId: ing.produitId } : {}),
    })),
    etapes: (recipe.etapes || []).map(e => String(e || '').trim()).filter(Boolean),
  };
}

const cleNom = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

// Rubrique unique d'une carte : quand tous ses plats sont dans la même
// rubrique (une carte de petit-déjeuner toute en « Plats »), les fiches
// importées s'y rangent aussi. Carte vide ou à plusieurs rubriques : ''
// (la rubrique suit la catégorie de chaque fiche).
function rubriqueDominante(plats, carteId) {
  if (!carteId) return '';
  const rubriques = new Set((plats || [])
    .filter(p => (p.carteIds || []).includes(carteId))
    .map(categorieDuPlat));
  const [seule] = rubriques;
  return rubriques.size === 1 && CATEGORIES_PLAT.includes(seule) ? seule : '';
}

// Fenêtre d'import de fiches recettes (Cartes & Recettes > Gérer).
// Props : etabId, legacySB, user, cartes, plats, recettes (fiches de
// l'établissement, pour signaler les doublons), carteIdDefaut, iaPermise
// (lecture des photos par l'IA, consultant seulement), onClose, onImported.
export default function ImportLauncher({
  etabId, legacySB, user, cartes = [], plats = [], recettes = [],
  carteIdDefaut = '', iaPermise = false, onClose, onImported,
}) {
  const [step, setStep] = React.useState('choose'); // choose | mapping | preview | importing | done
  const [parsing, setParsing] = React.useState(false);
  const [lecture, setLecture] = React.useState({ fait: 0, total: 0, nom: '' });
  const [parseError, setParseError] = React.useState('');
  const [recipes, setRecipes] = React.useState([]);
  const [mappingData, setMappingData] = React.useState(null);
  const [mapping, setMapping] = React.useState({});
  const [progress, setProgress] = React.useState({ done: 0, total: 0, imported: 0, ranges: 0 });
  const [echecs, setEchecs] = React.useState([]); // [{ nom, raison }]
  const [fileNotes, setFileNotes] = React.useState([]); // [{ nom, raison }]
  const [dragOver, setDragOver] = React.useState(false);
  const [carteId, setCarteId] = React.useState(() => (cartes.some(c => c.id === carteIdDefaut) ? carteIdDefaut : ''));
  const [rubrique, setRubrique] = React.useState(() => rubriqueDominante(plats, carteIdDefaut));
  const fileInputRef = React.useRef(null);
  const cancelRef = React.useRef(false);
  // La fenêtre dit elle-même comment l'import s'est fini ; le message ne sert
  // qu'à qui l'a refermée en route.
  const ouvert = React.useRef(true);
  React.useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);
  const carte = cartes.find(c => c.id === carteId) || null;

  const choisirCarte = (id) => { setCarteId(id); setRubrique(rubriqueDominante(plats, id)); };
  const rubriqueDe = (r) => rubrique || (CATEGORIES_PLAT.includes(r.categorie) ? r.categorie : 'Plats');

  const reset = () => {
    setStep('choose'); setParseError('');
    setRecipes([]); setMappingData(null); setMapping({});
    setFileNotes([]); setEchecs([]);
  };

  // Une fiche qui porte le nom d'une fiche de l'établissement (ou d'une autre
  // fiche du même import) arrive décochée : un second import du même fichier
  // ne double rien sans qu'on le demande.
  const marquerDoublons = (list) => {
    const vus = new Set((recettes || []).map(r => cleNom(r.nom)));
    return list.map(r => {
      const cle = cleNom(r.nom);
      const doublon = vus.has(cle);
      vus.add(cle);
      if (!doublon) return r;
      return { ...r, _selected: false, _warnings: [...(r._warnings || []), 'Une fiche porte déjà ce nom'] };
    });
  };

  const detectKind = (file) => {
    const name = String(file.name || '').toLowerCase();
    const type = String(file.type || '').toLowerCase();
    if (type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif|gif|bmp|tiff?)$/.test(name)) return 'photo';
    if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
    if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')
        || type.includes('spreadsheet') || type.includes('excel') || type === 'text/csv') return 'excel';
    return 'unknown';
  };

  // Plusieurs fichiers d'un coup : chacun est lu selon son type, les fiches
  // sont réunies dans un seul aperçu, un fichier en échec ne bloque pas les autres.
  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setParsing(true); setParseError(''); setFileNotes([]);
    resetUnrecognizedUnits();

    const aggregated = [];
    const notes = [];
    let needsMappingResult = null;
    const many = files.length > 1;

    for (let idx = 0; idx < files.length; idx += 1) {
      const file = files[idx];
      const kind = detectKind(file);
      const pasLu = (raison) => notes.push({ nom: file.name, raison });
      setLecture({ fait: idx, total: files.length, nom: file.name });
      try {
        if (kind === 'excel') {
          const result = await parseWorkbook(await file.arrayBuffer());
          if (result.needsMapping) {
            if (!many) needsMappingResult = result;
            else pasLu('colonnes non reconnues. Importez-le seul pour les choisir.');
          } else if (result.recipes && result.recipes.length) {
            aggregated.push(...result.recipes);
          } else {
            pasLu('Nous n’avons trouvé aucune fiche.');
          }
        } else if (kind === 'pdf') {
          const { parsePdf } = await import('./PdfImporter.js');
          const result = await parsePdf(await file.arrayBuffer());
          if (result.scanned) pasLu('PDF scanné, sans texte à lire.');
          else if (result.recipes && result.recipes.length) aggregated.push(...result.recipes);
          else pasLu('Nous n’avons trouvé aucune fiche.');
        } else if (kind === 'photo' && iaPermise) {
          const { ocrRecipe } = await import('../../../services/aiService.js');
          const result = await ocrRecipe(file);
          if (result.recipes && result.recipes.length) aggregated.push(...result.recipes);
          else pasLu('Nous n’avons trouvé aucune fiche sur la photo.');
        } else if (kind === 'photo') {
          pasLu('les photos ne sont pas lues ici. Remplissez le modèle Excel.');
        } else {
          pasLu('Vous ne pouvez pas ouvrir ce format ici. Utilisez le modèle Excel.');
        }
      } catch (err) {
        pasLu(messageErreur(err, 'import des recettes', 'Nous n’avons pas pu lire ce fichier.'));
      }
    }

    setParsing(false);

    if (needsMappingResult && !aggregated.length) {
      setMappingData(needsMappingResult);
      setMapping(needsMappingResult.detected || {});
      setStep('mapping');
      return;
    }
    setFileNotes(notes);
    if (aggregated.length) {
      setRecipes(marquerDoublons(aggregated));
      setStep('preview');
    } else {
      setParseError(notes.length ? '' : 'Nous n’avons trouvé aucune fiche.');
    }
  };

  const onInputChange = (e) => {
    // Copie avant de vider le champ : remettre la valeur à vide peut vider la
    // liste elle-même, et l'import ne recevait alors aucun fichier.
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) handleFiles(files);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length) handleFiles(files);
  };

  const applyMapping = () => {
    if (mapping.titre == null) {
      notify('Choisissez au moins la colonne du nom de la recette.', 'warning');
      return;
    }
    try {
      const built = buildFromMapping(mappingData.rows, mappingData.headerRowIndex, mapping);
      if (!built.length) { setParseError('Nous n’avons pas pu créer de fiche à partir de ces colonnes.'); return; }
      setRecipes(marquerDoublons(built));
      setStep('preview');
    } catch (err) {
      setParseError(`Vérifiez les colonnes de votre fichier. ${messageErreur(err, 'import des recettes')}`);
    }
  };

  // Une fiche, puis son plat sur la carte choisie (au nom de la fiche, la
  // fiche rattachée en composant). Une fiche créée dont le rangement échoue
  // reste dans la bibliothèque, et l'échec est dit à la fin.
  const importerUne = async (r) => {
    const payload = toRecettePayload(r, etabId, user && user.id);
    await legacySB.db.upsertRecette(payload);
    if (!carteId) return { range: false };
    try {
      const plat = await legacySB.db.upsertPlat({ etablissementId: etabId, nom: payload.nom, categorie: rubriqueDe(r), ordre: 0 });
      await legacySB.db.linkRecetteToPlat(plat.id, payload.id, 'composant', 0);
      await legacySB.db.addPlatToCarte(carteId, plat.id);
      return { range: true };
    } catch (err) {
      console.error('[import recette : rangement carte]', err);
      return { range: false, raison: 'fiche créée, mais pas rangée dans la carte' };
    }
  };

  const runImport = async (list) => {
    if (!legacySB) { notify('Base non connectée.', 'error'); return; }
    cancelRef.current = false;
    setStep('importing');
    setEchecs([]);
    let imported = 0, ranges = 0, done = 0;
    const aReprendre = [];
    setProgress({ done: 0, total: list.length, imported: 0, ranges: 0 });
    for (let i = 0; i < list.length; i += BATCH_SIZE) {
      if (cancelRef.current) break;
      const batch = list.slice(i, i + BATCH_SIZE);
      const results = await Promise.allSettled(batch.map(importerUne));
      results.forEach((res, k) => {
        done += 1;
        const nom = String(batch[k].nom || '').trim();
        if (res.status === 'fulfilled') {
          imported += 1;
          if (res.value.range) ranges += 1;
          if (res.value.raison) aReprendre.push({ nom, raison: res.value.raison });
        } else {
          console.error('[import recette]', res.reason);
          aReprendre.push({ nom, raison: messageErreur(res.reason, 'import des recettes', 'Nous n’avons pas pu créer la fiche.') });
        }
      });
      setProgress({ done, total: list.length, imported, ranges });
    }
    setEchecs(aReprendre);
    setStep('done');
    if (imported > 0) {
      inscrireGeste(etabId, 'fiche_importee', imported);
      if (!ouvert.current) notify(imported > 1 ? `${imported} fiches importées.` : 'Une fiche importée.', aReprendre.length ? 'warning' : 'success');
      if (onImported) onImported();
    } else if (!ouvert.current) {
      notify('Nous n’avons importé aucune fiche.', 'error');
    }
  };

  const aImporter = recipes.filter(r => r._selected !== false && isRecipeValid(r));
  const importAllValid = () => {
    if (!aImporter.length) { notify('Cochez une fiche valide pour continuer.', 'warning'); return; }
    runImport(aImporter);
  };

  const telechargerModele = async () => {
    try {
      const { telechargerModeleFiches } = await import('./modeleFiches.js');
      await telechargerModeleFiches();
    } catch (err) {
      notify(`Nous n’avons pas pu télécharger le fichier. ${messageErreur(err, 'import des recettes')}`, 'error');
    }
  };

  const formats = iaPermise ? 'Excel, CSV, PDF ou photos' : 'Excel, CSV ou PDF';

  const choisirFichiers = () => fileInputRef.current?.click();
  const nbALire = aImporter.length;
  const pied = {
    choose: (
      <>
        <Btn onClick={telechargerModele} style={{ marginRight: 'auto' }}>Télécharger le modèle Excel</Btn>
        <Btn variant="primary" onClick={choisirFichiers} disabled={parsing}>{parsing ? 'Lecture…' : 'Choisir les fichiers'}</Btn>
      </>
    ),
    mapping: (
      <>
        <Btn onClick={reset} style={{ marginRight: 'auto' }}>Autre fichier</Btn>
        <Btn variant="primary" onClick={applyMapping}>Lire les fiches</Btn>
      </>
    ),
    preview: (
      <>
        <Btn onClick={reset} style={{ marginRight: 'auto' }}>Autre fichier</Btn>
        <Btn variant="primary" onClick={importAllValid} disabled={!nbALire}>
          <span><span>Importer</span> <N>{nbALire}</N> <span>{nbALire > 1 ? 'fiches' : 'fiche'}</span></span>
        </Btn>
      </>
    ),
    importing: <Btn variant="danger" onClick={() => { cancelRef.current = true; }}>Arrêter après ce lot</Btn>,
    done: (
      <>
        <Btn onClick={reset}>Importer d'autres fiches</Btn>
        <Btn variant="primary" onClick={onClose}>Terminé</Btn>
      </>
    ),
  }[step];

  return (
    <Fenetre
      id="import-fiches"
      titre={{ choose: 'Importer des fiches', mapping: 'Correspondance des colonnes', preview: 'Fiches lues', importing: 'Import des fiches', done: 'Import terminé' }[step]}
      sousTitre={step === 'preview' ? <><N>{recipes.length}</N> <span>{recipes.length > 1 ? 'fiches trouvées' : 'fiche trouvée'}</span>, <N>{nbALire}</N> <span>{nbALire > 1 ? 'cochées et complètes' : 'cochée et complète'}</span></> : null}
      onClose={onClose}
      largeur={step === 'preview' ? 860 : step === 'mapping' ? 720 : 520}
      pied={pied}
    >
      {step === 'choose' && (
        <>
          <p className="phrase" style={{ paddingTop: 0 }}>
            Écrivez le nom de la fiche une seule fois. Prévoyez une ligne par ingrédient et par étape.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={iaPermise ? '.xlsx,.xls,.csv,.pdf,image/*' : '.xlsx,.xls,.csv,.pdf'}
            hidden
            onChange={onInputChange}
          />
          {parsing ? (
            <div className="imp-avance" role="status">
              <Anneau part={lecture.total ? (lecture.fait + 0.5) / lecture.total : 0} taille={56} />
              <span>
                <span>Lecture en cours</span>
                <span className="rangee-detail">
                  {lecture.total > 1 && <><N>{lecture.fait + 1}</N> <span>sur</span> <N>{lecture.total}</N>, </>}<N>{lecture.nom}</N>
                </span>
              </span>
            </div>
          ) : (
            <div
              className="dep-zone"
              data-survol={dragOver ? '' : undefined}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
            >
              <strong>Déposez vos fichiers ici</strong>
              <span>{formats}</span>
            </div>
          )}
          {!parsing && <NonLus lignes={fileNotes} ton="danger" />}
          {parseError && <p className="phrase" data-ton="danger" role="alert">{parseError}</p>}
        </>
      )}

      {step === 'mapping' && mappingData && (
        <>
          <p className="phrase" style={{ paddingTop: 0 }}>Nous n’avons pas reconnu les colonnes. Pouvez-vous nous indiquer où trouver chaque information ?</p>
          <div className="dep-colonnes">
            {Object.entries(FIELD_LABELS).map(([field, label]) => (
              <label key={field} style={fst.section}>
                <span style={fst.label}>{label}{field === 'titre' ? ' (obligatoire)' : ''}</span>
                <select
                  value={mapping[field] == null ? '' : mapping[field]}
                  onChange={e => setMapping(m => ({ ...m, [field]: e.target.value === '' ? null : Number(e.target.value) }))}
                  style={fst.champ}
                >
                  <option value="">Pas dans le fichier</option>
                  {mappingData.headers.map(h => <option key={h.index} value={h.index}>{h.label}</option>)}
                </select>
              </label>
            ))}
          </div>
          {parseError && <p className="phrase" data-ton="danger" role="alert">{parseError}</p>}
        </>
      )}

      {step === 'preview' && (
        <>
          <div>
            <div className="dep-dest">
              <label style={fst.section}>
                <span style={fst.label}>Ranger les fiches dans</span>
                <select value={carteId} onChange={e => choisirCarte(e.target.value)} style={fst.champ}>
                  <option value="">Bibliothèque seulement</option>
                  {cartes.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
                </select>
              </label>
              {carte && (
                <label style={fst.section}>
                  <span style={fst.label}>Rubrique sur la carte</span>
                  <select value={rubrique} onChange={e => setRubrique(e.target.value)} style={fst.champ}>
                    <option value="">Celle de chaque fiche</option>
                    {CATEGORIES_PLAT.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}
            </div>
            <p className="phrase">
              {carte
                ? 'Chaque fiche arrive en brouillon et crée un plat sur votre carte.'
                : 'Fiches importées en brouillon, à rattacher ensuite à des plats.'}
            </p>
            <NonLus lignes={fileNotes} />
          </div>
          <ImportPreview recipes={recipes} onChange={setRecipes} unrecognizedUnits={getUnrecognizedUnits()} />
        </>
      )}

      {step === 'importing' && (
        <div className="imp-avance" role="status">
          <Anneau part={progress.total ? progress.done / progress.total : 0} taille={56} />
          <span>
            <N>{progress.done}</N> <span>sur</span> <N>{progress.total}</N> <span>{progress.total > 1 ? 'fiches' : 'fiche'}</span>
            <span className="rangee-detail">Vous pouvez fermer cette fenêtre : l’import continue.</span>
          </span>
        </div>
      )}

      {step === 'done' && (
        <>
          <p className="phrase" role="status" style={{ paddingTop: 0 }}>
            <N>{progress.imported}</N> <span>{progress.imported > 1 ? 'fiches importées' : 'fiche importée'}</span>
            {carte && progress.ranges > 0 && <>, <span>dont</span> <N>{progress.ranges}</N> <span>{progress.ranges > 1 ? 'rangées dans' : 'rangée dans'}</span> <N>{carte.nom}</N></>}.
            {cancelRef.current && <> <span>Vous avez arrêté l’import en route.</span></>}
          </p>
          {echecs.length > 0 && (
            <div>
              <p style={fst.label}>À reprendre</p>
              <NonLus lignes={echecs} ton="danger" />
            </div>
          )}
        </>
      )}
    </Fenetre>
  );
}
