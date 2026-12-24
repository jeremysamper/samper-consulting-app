// ─────────────────────────────────────────────────────────────
// ExcelImporter - parse un classeur XLSX / XLS / CSV en recettes.
//
// Deux formats reconnus :
//  1. Multi-feuilles (template officiel) : feuilles Recettes / Ingrédients / Étapes
//  2. Plat (une feuille) : une ligne = un ingrédient OU une étape, recettes
//     regroupées par la colonne « titre ». Mapping de colonnes flexible.
//
// API :
//   parseWorkbook(arrayBuffer)            -> { format, recipes?, needsMapping?, headers?, rows? }
//   buildFromMapping(rows, headerRow, map)-> recipes
//   FIELD_LABELS                          -> libellés des champs cibles (assistant de mapping)
// ─────────────────────────────────────────────────────────────
import { parse as parseUnit, parseQuantity, normalizeUnit, toAppUnit } from './UnitParser.js';
import { splitAllergenesText } from '../../../utils/allergenes.js';
import { lireClasseur } from '../../../utils/lireClasseur.js';

// xlsx (~143 Ko gzip) chargé à la demande, uniquement quand on parse réellement
// un classeur. Évite d'alourdir le bundle des modules qui importent ce util.
let _xlsxPromise = null;
function loadXLSX() {
  if (!_xlsxPromise) _xlsxPromise = import('xlsx');
  return _xlsxPromise;
}

// Le tiret bas compte pour une espace : sans cela « etape_numero » ne
// trouvait pas son synonyme « etape numero » et la passe tolérante
// rangeait la colonne du numéro dans le texte des étapes.
const norm = (s) => String(s ?? '')
  .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/_/g, ' ').trim().replace(/\s+/g, ' ');

// Champs cibles + synonymes d'en-tête pour l'auto-détection.
const COLUMN_SYNONYMS = {
  titre: ['titre', 'nom', 'nom de la recette', 'nom du plat', 'recette', 'name', 'plat'],
  categorie: ['categorie', 'category', 'type', 'famille', 'sous-categorie', 'sous categorie'],
  portions: ['portions', 'portion', 'couverts', 'pers', 'personnes', 'nb portions'],
  prixVente: ['prix de vente', 'prix vente', 'prix de vente (chf)', 'prix', 'price'],
  ingredient: ['ingredient', 'ingredients', 'produit', 'item', 'designation', 'denree', 'denomination', 'libelle'],
  quantite: ['quantite', 'qte', 'qty', 'quantity', 'qt', 'poids'],
  unite: ['unite', 'unit', 'u', 'mesure'],
  prixUnit: ['prix unitaire', 'prix unitaire (chf)', 'prix unite', 'prix/unite', 'cout unitaire', 'pu', 'cout', 'cout mat'],
  etapeNumero: ['etape numero', 'ordre', 'numero etape', 'step number', 'no etape', 'n etape'],
  etapeTexte: ['etape texte', 'etape', 'description', 'instruction', 'instructions', 'step', 'steps', 'preparation', 'process', 'methode'],
  allergenes: ['allergenes', 'allergene', 'allergens', 'allergenes (separes par ;)'],
  conservation: ['conservation', 'dlc', 'stockage', 'duree de vie', 'duree conservation'],
  dressage: ['dressage', 'finition', 'mise en assiette', 'presentation service'],
  notes: ['notes', 'note', 'remarques', 'astuces', 'conseils'],
};

export const FIELD_LABELS = {
  titre: 'Titre de la recette',
  categorie: 'Catégorie',
  portions: 'Portions',
  prixVente: 'Prix de vente',
  ingredient: 'Ingrédient',
  quantite: 'Quantité',
  unite: 'Unité',
  prixUnit: 'Prix unitaire',
  etapeNumero: 'N° étape',
  etapeTexte: 'Texte étape',
  allergenes: 'Allergènes',
  conservation: 'Conservation / DLC',
  dressage: 'Dressage / Service',
  notes: 'Notes',
};

// Feuilles d'aide du modèle (mode d'emploi, exemple, listes) : jamais lues
// comme des fiches, sans quoi l'exemple serait importé avec les vraies.
const FEUILLE_AIDE = /^(mode d.?emploi|exemples?|listes?|aide|lisez.?moi)$/;

const CATEGORIES_VALIDES = ['Entrées', 'Plats', 'Desserts', 'Fromages', 'Sauces', 'Fonds', 'Amuse-bouches', 'Garnitures'];
const normalizeCategorie = (raw) => {
  const n = norm(raw);
  if (!n) return 'Plats';
  const hit = CATEGORIES_VALIDES.find(c => norm(c) === n || norm(c).startsWith(n));
  if (hit) return hit;
  if (/aperitif|apero|amuse|mise en bouche/.test(n)) return 'Amuse-bouches';
  if (/dessert|sucr|gouter|patisserie|viennoiserie/.test(n)) return 'Desserts';
  if (/entree|froid/.test(n)) return 'Entrées';
  if (/fromage/.test(n)) return 'Fromages';
  if (/sauce/.test(n)) return 'Sauces';
  return 'Plats';
};

// Déduit la catégorie de recette depuis le nom de l'onglet Excel.
// Renvoie une catégorie valide ou null si non reconnu.
function categoryFromSheetName(sheetName) {
  const n = norm(sheetName);
  // « Apéritif » avant « Entrées » : une bouchée d'apéritif est un amuse-bouche,
  // et le même mot doit donner la même catégorie qu'en normalizeCategorie.
  if (/amuse.?bouche|mise en bouche|aperitif|apero/.test(n)) return 'Amuse-bouches';
  if (/entree|entrees|starter/.test(n)) return 'Entrées';
  if (/dessert|sucre|sucrerie|gouter|patisserie|gateau|tarte|glace/.test(n)) return 'Desserts';
  if (/sauce|fond|jus|coulis|veloute|bisque/.test(n)) return 'Sauces';
  if (/fromage|plateau fromage/.test(n)) return 'Fromages';
  if (/garniture|accompagnement|legume|vegetal/.test(n)) return 'Garnitures';
  if (/plat|principal|chaud|viande|poisson/.test(n)) return 'Plats';
  return null;
}

let tempCounter = 0;
const tempId = (prefix) => `${prefix}-${Date.now()}-${tempCounter++}`;

// Détecte la correspondance en-tête -> champ cible. Renvoie { field: colIndex }.
function detectColumns(headerRow) {
  const map = {};
  headerRow.forEach((cell, idx) => {
    const h = norm(cell);
    if (!h) return;
    for (const [field, syns] of Object.entries(COLUMN_SYNONYMS)) {
      if (map[field] != null) continue;
      if (syns.some(s => s === h || h === s)) { map[field] = idx; return; }
    }
  });
  // Deuxième passe plus tolérante (inclusion partielle).
  headerRow.forEach((cell, idx) => {
    const h = norm(cell);
    if (!h) return;
    for (const [field, syns] of Object.entries(COLUMN_SYNONYMS)) {
      if (map[field] != null) continue;
      if (Object.values(map).includes(idx)) continue;
      if (syns.some(s => h.includes(s) || s.includes(h))) { map[field] = idx; }
    }
  });
  return map;
}

// Construit un ingrédient à partir des cellules brutes.
function makeIngredient(nomCell, qtyCell, uniteCell, prixCell) {
  const nom = String(nomCell ?? '').trim();
  let quantite = 0;
  let unite = 'g';
  let warning = false;
  const originalQty = String(qtyCell ?? '').trim();
  const originalUnit = String(uniteCell ?? '').trim();

  if (originalUnit) {
    const u = normalizeUnit(originalUnit);
    if (u) unite = u; else warning = true;
  }
  if (originalQty) {
    const q = parseQuantity(originalQty);
    if (q != null) {
      quantite = q;
    } else {
      // La cellule quantité contient peut-être quantité + unité ("30 g").
      const parsed = parseUnit(originalQty);
      if (parsed && parsed.quantity != null) {
        quantite = parsed.quantity;
        if (parsed.unit && !originalUnit) unite = parsed.unit;
      } else {
        warning = true;
      }
    }
  } else if (!originalUnit) {
    warning = true; // ni quantité ni unité
  }

  // Conversion vers les unités de l'éditeur (cl -> ml, c.s. -> cs…).
  const app = toAppUnit(unite, quantite);

  return {
    id: tempId('i'),
    nom,
    quantite: app.quantity,
    unite: app.unit,
    prixUnit: Number(String(prixCell ?? '').replace(',', '.')) || 0,
    categorie: 'Autres',
    _import: { originalQty, originalUnit, warning: warning || !nom },
  };
}

// Colonne « allergènes » : du texte libre côté fichier source. Elle était
// stockée telle quelle dans allergenes_ids, d'où des « aucun » ou des
// « crustacés si écrevisse » traités comme des ids - invisibles aux filtres
// et non décochables dans les formulaires. On ne conserve désormais que des
// ids du référentiel ; la précision éventuelle part en note pour ne pas être
// perdue et la recette est signalée à relire.
const litAllergenes = (raw) => {
  const { ids, nuances } = splitAllergenesText(raw);
  return {
    allergenesIds: ids,
    _noteAllergenes: nuances.length ? `Allergènes (fichier source) : ${nuances.join(' ; ')}` : '',
    _warnAllergenes: nuances.length ? ['Allergènes à vérifier (précision non normalisée)'] : [],
  };
};

// Fusionne la note d'allergènes avec les notes déjà collectées.
const avecNote = (notes, note) => [notes, note].filter(Boolean).join('\n');

const texteCellule = (v) => String(v ?? '').trim();

// Construit les recettes depuis les lignes + un mapping de colonnes.
// catHint : catégorie déduite du nom de feuille - utilisée si la ligne ne renseigne pas la catégorie.
//
// Règles de lecture (modèle « Fiches ») :
// - le nom de la fiche s'écrit une fois ; une ligne sans nom appartient à la
//   fiche du dessus (les fichiers qui répètent le nom restent lus) ;
// - catégorie, portions, prix et textes facultatifs : première valeur non
//   vide de la fiche, quelle que soit sa ligne ;
// - allergènes : réunis sur toutes les lignes de la fiche. Ils n'étaient lus
//   que sur la première ligne, et une fiche dont le premier ingrédient ne
//   portait pas tous les allergènes arrivait sous-déclarée.
export function buildFromMapping(rows, headerRowIndex, map, catHint = null) {
  const dataRows = rows.slice(headerRowIndex + 1);
  const byTitre = new Map();
  let courante = null;

  for (const row of dataRows) {
    const get = (field) => (map[field] != null ? row[map[field]] : undefined);
    const titre = texteCellule(get('titre'));
    const ingNom = texteCellule(get('ingredient'));
    let etapeTxt = texteCellule(get('etapeTexte'));
    const etapeNum = texteCellule(get('etapeNumero'));
    // Une étape écrite dans la colonne du numéro, la colonne texte vide.
    if (!etapeTxt && etapeNum && !Number.isFinite(Number(etapeNum.replace(',', '.')))) etapeTxt = etapeNum;

    if (titre) {
      if (!byTitre.has(titre)) {
        byTitre.set(titre, {
          _tempId: tempId('rec'),
          nom: titre,
          categorie: catHint || 'Plats',
          portions: 4,
          prixVente: 0,
          statut: 'brouillon',
          version: 1,
          allergenesIds: [],
          notesConsultant: '',
          conservation: '',
          dressage: '',
          ingredients: [],
          etapes: [],
          _etapesBuffer: [],
          _nuances: [],
          _notes: [],
          _vu: {},
          _warnings: [],
        });
      }
      courante = byTitre.get(titre);
    }
    if (!courante) continue; // lignes avant la première fiche nommée
    const rec = courante;

    const premiere = (champ, valeur, appliquer) => {
      if (rec._vu[champ] || valeur === '') return;
      rec._vu[champ] = true;
      appliquer(valeur);
    };
    premiere('categorie', texteCellule(get('categorie')), v => { rec.categorie = normalizeCategorie(v); });
    premiere('portions', texteCellule(get('portions')), v => {
      const n = Math.round(Number(v.replace(',', '.')));
      if (n > 0) rec.portions = n; else rec._vu.portions = false;
    });
    premiere('prixVente', texteCellule(get('prixVente')), v => { rec.prixVente = Number(v.replace(',', '.')) || 0; });
    premiere('conservation', texteCellule(get('conservation')), v => { rec.conservation = v; });
    premiere('dressage', texteCellule(get('dressage')), v => { rec.dressage = v; });
    const note = texteCellule(get('notes'));
    if (note) rec._notes.push(note);

    const allerg = texteCellule(get('allergenes'));
    if (allerg) {
      const lu = splitAllergenesText(allerg);
      lu.ids.forEach(id => { if (!rec.allergenesIds.includes(id)) rec.allergenesIds.push(id); });
      lu.nuances.forEach(n => { if (!rec._nuances.includes(n)) rec._nuances.push(n); });
    }

    if (ingNom) {
      rec.ingredients.push(makeIngredient(ingNom, get('quantite'), get('unite'), get('prixUnit')));
    }
    if (etapeTxt) {
      const n = Number(etapeNum.replace(',', '.'));
      rec._etapesBuffer.push({ ordre: Number.isFinite(n) && n > 0 ? n : rec._etapesBuffer.length + 1, rang: rec._etapesBuffer.length, texte: etapeTxt });
    }
  }

  return Array.from(byTitre.values()).map(rec => {
    // Tri stable : à numéro égal, l'ordre des lignes du fichier.
    rec.etapes = rec._etapesBuffer.sort((a, b) => a.ordre - b.ordre || a.rang - b.rang).map(e => e.texte);
    const noteAllergenes = rec._nuances.length ? `Allergènes (fichier source) : ${rec._nuances.join(' ; ')}` : '';
    rec.notesConsultant = avecNote(rec._notes.join('\n'), noteAllergenes);
    if (rec._nuances.length) rec._warnings.push('Allergènes à vérifier (précision non normalisée)');
    if (!rec._vu.portions) rec._warnings.push('Portions non renseignées, 4 par défaut');
    delete rec._etapesBuffer; delete rec._nuances; delete rec._notes; delete rec._vu;
    const flagged = rec.ingredients.filter(i => i._import.warning).length;
    if (flagged > 0) rec._warnings.push(`Lignes d’ingrédient à vérifier : ${flagged}`);
    if (rec.ingredients.length === 0) rec._warnings.push('Nous n’avons détecté aucun ingrédient.');
    return rec;
  });
}

// ─── Format fiche technique (vertical : première colonne = labels) ────────────

// Vérifie si une clé normalisée commence par l'un des labels donnés.
function keyStartsWith(key, ...labels) {
  return labels.some(l => key === l || key.startsWith(l + ' ') || key.startsWith(l + ':'));
}

// Détecte si une feuille est au format fiche technique :
// quelques lignes de métadonnées (Plat :, Produit :, Rendement :…)
// suivies de sections délimitées (Ingrédients :, Étapes :…).
function detectFicheTechnique(rows) {
  let hasMeta = false;
  let hasSection = false;
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const key = norm(String(rows[i]?.[0] ?? ''));
    if (!key) continue;
    if (keyStartsWith(key, 'plat', 'produit', 'recette', 'nom', 'rendement',
      'portions', 'couverts', 'allergene', 'allergenes')) hasMeta = true;
    if (keyStartsWith(key, 'ingredient', 'ingredients', 'etape', 'etapes')) hasSection = true;
    if (hasMeta && hasSection) return true;
  }
  return false;
}

// « Produit : » ne porte pas la même chose selon les fiches : tantôt le nom réel
// de la préparation (fiches client : Plat = plat parent, Produit = la
// préparation), tantôt un classement de service (« Apéritif, feuilleté »,
// « Goûter, cake »). Dans ce second cas le nom juste est celui de « Plat : ».
const FAMILLES_SERVICE = [
  'aperitif', 'apero', 'amuse-bouche', 'amuse bouche', 'mise en bouche',
  'entree', 'plat', 'plat principal', 'dessert', 'gouter', 'snack', 'buffet',
  'petit dejeuner', 'petit-dejeuner', 'brunch', 'room service', 'picnic',
  'pique-nique', 'pique nique', 'garniture', 'accompagnement', 'sauce', 'fond',
  'fromage', 'boisson', 'cocktail', 'boulangerie', 'viennoiserie', 'patisserie',
];

// Renvoie la famille de service si « Produit : » est un classement et non un
// nom, en ne lisant que le premier segment (« Goûter, tarte de garde » →
// « gouter »). Chaîne vide si la valeur nomme bien une préparation.
function familleDeService(valeur) {
  const premier = norm(String(valeur ?? '').split(/[,;/|·]/)[0]);
  if (!premier) return '';
  return FAMILLES_SERVICE.find(f => premier === f || premier === f + 's') || '';
}

// ─── Lecture du rendement ────────────────────────────────────────────────────
// « Rendement : » est une phrase, pas un nombre : « 2 bûches, soit 105 sablés
// de 6,5 g crus », « 400 g de chips, soit 20 coupelles de 20 g ». Prendre le
// premier nombre venu donnait 2 portions pour 105 sablés. On lit donc les
// couples « nombre + mot » et on garde le nombre de pièces servies.

// Mots de mesure : le nombre qui les précède décrit un poids, un volume ou une
// dimension, jamais un nombre de portions.
const MOTS_MESURE = new Set([
  'g', 'gr', 'gramme', 'grammes', 'kg', 'mg', 'ml', 'cl', 'dl', 'l', 'litre',
  'litres', 'cm', 'mm', 'm', 'min', 'minute', 'minutes', 'h', 'heure', 'heures',
  'degre', 'degres', 'c', 'chf', 'eur', 'euros', 'pourcent',
]);

// Mots qui désignent explicitement une portion servie : ils l'emportent sur un
// simple contenant (« 16 tranches … 32 portions de buffet » → 32).
const MOTS_PORTION = new Set([
  'portion', 'portions', 'part', 'parts', 'personne', 'personnes',
  'couvert', 'couverts', 'piece', 'pieces',
]);

// Renvoie le nombre de pièces lu dans un rendement, ou null si la phrase ne
// décrit qu'un poids ou un volume (« 250 ml ») - dans ce cas le nombre de
// portions est inconnu et ne doit pas être deviné.
function lireRendement(texte) {
  const source = String(texte ?? '');
  const explicites = [];
  const comptables = [];
  const re = /(\d+(?:[.,]\d+)?)\s*([\p{L}]+)?/gu;
  let m;
  while ((m = re.exec(source)) !== null) {
    const nombre = Math.round(Number(m[1].replace(',', '.')));
    if (!Number.isFinite(nombre) || nombre <= 0) continue;
    const mot = norm(m[2] || '');
    if (mot && MOTS_MESURE.has(mot)) continue; // « 450 g », « 24 cm »
    if (MOTS_PORTION.has(mot)) explicites.push(nombre);
    else comptables.push(nombre);
  }
  const retenus = explicites.length ? explicites : comptables;
  if (!retenus.length) return null;
  // Le plus grand : « 2 bûches, soit 105 sablés » sert 105 pièces, pas 2.
  return Math.max(...retenus);
}

// Parse une feuille en format fiche technique et renvoie un tableau d'une recette.
function parseFicheTechnique(rows) {
  let produit = ''; // "Produit :" → nom de la préparation OU classement de service
  let platParent = ''; // "Plat :" → nom du plat, ou contexte du plat parent
  let catRaw = '';
  let portions = 4;
  let rendementIllisible = false; // rendement en poids/volume : portions inconnues
  let allergenesRaw = '';
  let conservation = '';
  let dressage = '';
  const notesLines = [];

  let mode = 'meta'; // meta | ingredients | etapes | notes
  const ingredients = [];
  const etapes = [];

  for (const row of rows) {
    const rawKey = String(row[0] ?? '').trim();
    const key = norm(rawKey);
    const val = String(row[1] ?? '').trim();

    if (!rawKey && !val) continue; // ligne entièrement vide

    // ── Détection de section (change le mode) ──
    if (keyStartsWith(key, 'ingredient', 'ingredients')) { mode = 'ingredients'; continue; }
    if (keyStartsWith(key, 'etape', 'etapes')) { mode = 'etapes'; continue; }
    if (keyStartsWith(key, 'conservation', 'dlc', 'stockage')) {
      if (val) conservation = conservation || val;
      mode = 'notes'; continue;
    }
    if (keyStartsWith(key, 'dressage', 'finition', 'mise en assiette')) {
      if (val) dressage = dressage || val;
      mode = 'notes'; continue;
    }
    if (keyStartsWith(key, 'astuce', 'conseil', 'note', 'notes', 'remarque',
      'remarques', 'mise en place', 'astuces', 'service')) { mode = 'notes'; continue; }

    // ── Métadonnées (mode=meta) ──
    if (mode === 'meta') {
      // Ligne catégorie : première ligne avec contenu uniquement en col[0], sans ":"
      if (!catRaw && !key.includes(':') && !val && rawKey) { catRaw = rawKey; continue; }

      if (keyStartsWith(key, 'plat', 'recette', 'nom')) {
        if (val && !platParent) platParent = val; continue;
      }
      if (keyStartsWith(key, 'produit')) { if (val && !produit) produit = val; continue; }
      if (keyStartsWith(key, 'rendement', 'portions', 'couverts', 'nb portions', 'nbr portions')) {
        const lu = lireRendement(val);
        if (lu != null) portions = lu; else rendementIllisible = Boolean(val);
        continue;
      }
      if (keyStartsWith(key, 'allergene', 'allergenes')) { allergenesRaw = val; continue; }
      continue; // skip lignes métadonnées inconnues
    }

    // ── Ingrédients ──
    if (mode === 'ingredients') {
      if (rawKey) ingredients.push(makeIngredient(rawKey, row[1], row[2], null));
      continue;
    }

    // ── Étapes ──
    if (mode === 'etapes') {
      if (rawKey) etapes.push(rawKey);
      continue;
    }

    // ── Notes / Astuces ──
    if (mode === 'notes') {
      if (rawKey) notesLines.push(rawKey);
      continue;
    }
  }

  // Nom : « Produit : » quand il nomme la préparation, sinon « Plat : ». Un
  // classement de service ne devient jamais le nom tant qu'un autre libellé
  // existe, sans quoi toutes les fiches d'une même famille s'appellent pareil.
  const famille = familleDeService(produit);
  const nom = (produit && !famille) ? produit : (platParent || produit);
  if (!nom) return [];

  const flagged = ingredients.filter(i => i._import.warning).length;
  const allerg = litAllergenes(allergenesRaw);
  const warnings = [...allerg._warnAllergenes];
  if (flagged > 0) warnings.push(`Lignes d’ingrédient à vérifier : ${flagged}`);
  if (ingredients.length === 0) warnings.push('Nous n’avons détecté aucun ingrédient.');
  // Mieux vaut la valeur par défaut signalée qu'un « 250 portions » lu dans
  // « Rendement : 250 ml » : le champ est modifiable dans l'aperçu d'import.
  if (rendementIllisible) warnings.push('Portions à vérifier (rendement en poids/volume)');

  return [{
    _tempId: tempId('rec'),
    nom,
    // À défaut de ligne catégorie, la famille lue dans « Produit : » la donne :
    // sans elle ces fiches arrivaient toutes en « Plats ».
    categorie: normalizeCategorie(catRaw || famille),
    portions,
    prixVente: 0,
    statut: 'brouillon',
    version: 1,
    allergenesIds: allerg.allergenesIds,
    notesConsultant: avecNote(notesLines.join('\n'), allerg._noteAllergenes),
    conservation,
    dressage,
    ingredients,
    etapes,
    _warnings: warnings,
  }];
}

// ─────────────────────────────────────────────────────────────────────────────

// Parse le template multi-feuilles (Recettes / Ingrédients / Étapes).
function parseMultiSheet(wb, XLSX) {
  const findSheet = (re) => wb.SheetNames.find(n => re.test(norm(n)));
  const sRec = findSheet(/^recettes?$/);
  const sIng = findSheet(/^ingredients?$/);
  const sEta = findSheet(/^etapes?$/);
  if (!sRec || !sIng) return null;

  const recRows = XLSX.utils.sheet_to_json(wb.Sheets[sRec], { header: 1 }).filter(r => r && r.length);
  const ingRows = XLSX.utils.sheet_to_json(wb.Sheets[sIng], { header: 1 }).filter(r => r && r.length);
  const etaRows = sEta ? XLSX.utils.sheet_to_json(wb.Sheets[sEta], { header: 1 }).filter(r => r && r.length) : [];

  const byTitre = new Map();
  // Recettes : ligne 0 = en-têtes, colonnes fixes du template.
  for (const r of recRows.slice(1)) {
    const titre = String(r[0] ?? '').trim();
    if (!titre) continue;
    const allerg = litAllergenes(r[6]);
    byTitre.set(titre, {
      _tempId: tempId('rec'),
      nom: titre,
      categorie: normalizeCategorie(r[1]),
      portions: Number(r[2]) || 4,
      prixVente: Number(String(r[3] ?? '').replace(',', '.')) || 0,
      tempsPreparation: Number(r[4]) || 0,
      tempsCuisson: Number(r[5]) || 0,
      statut: 'brouillon',
      version: 1,
      allergenesIds: allerg.allergenesIds,
      notesConsultant: avecNote(String(r[7] ?? '').trim(), allerg._noteAllergenes),
      conservation: '',
      dressage: '',
      ingredients: [],
      etapes: [],
      _etapesBuffer: [],
      _warnings: [...allerg._warnAllergenes],
    });
  }
  for (const r of ingRows.slice(1)) {
    const titre = String(r[0] ?? '').trim();
    const rec = byTitre.get(titre);
    if (!rec || !String(r[1] ?? '').trim()) continue;
    rec.ingredients.push(makeIngredient(r[1], r[2], r[3], r[4]));
    if (r[5]) rec.ingredients[rec.ingredients.length - 1].categorie = String(r[5]).trim();
  }
  for (const r of etaRows.slice(1)) {
    const titre = String(r[0] ?? '').trim();
    const rec = byTitre.get(titre);
    if (!rec || !String(r[2] ?? '').trim()) continue;
    rec._etapesBuffer.push({ ordre: Number(r[1]) || rec._etapesBuffer.length + 1, texte: String(r[2]).trim() });
  }
  return Array.from(byTitre.values()).map(rec => {
    rec.etapes = rec._etapesBuffer.sort((a, b) => a.ordre - b.ordre).map(e => e.texte);
    delete rec._etapesBuffer;
    const flagged = rec.ingredients.filter(i => i._import.warning).length;
    if (flagged > 0) rec._warnings.push(`Lignes d’ingrédient à vérifier : ${flagged}`);
    return rec;
  });
}

// Trouve la première ligne non vide (en-têtes) dans une feuille plate.
function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const filled = (rows[i] || []).filter(c => c != null && String(c).trim() !== '').length;
    if (filled >= 2) return i;
  }
  return 0;
}

// Point d'entrée principal.
export async function parseWorkbook(arrayBuffer) {
  const XLSX = await loadXLSX();
  const wb = lireClasseur(XLSX, arrayBuffer);
  if (!wb.SheetNames.length) throw new Error('Classeur vide.');

  // Format multi-feuilles (template officiel) ?
  const multi = parseMultiSheet(wb, XLSX);
  if (multi && multi.length) {
    return {
      format: 'multi-feuilles',
      recipes: multi,
      stats: { sheetsTotal: wb.SheetNames.length, sheetsRead: [{ name: 'Recettes + Ingrédients + Étapes', count: multi.length }], rowsTotal: multi.length, sheetsSkipped: [] },
    };
  }

  // Format plat : toutes les feuilles parcourues.
  const stats = {
    sheetsTotal: wb.SheetNames.length,
    sheetsRead: [],   // [{ name, count }]
    rowsTotal: 0,
    sheetsSkipped: [],
  };
  const allRecipes = [];
  let firstMappableSheet = null; // premier onglet non auto-détecté (fallback mapping)

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) { stats.sheetsSkipped.push(sheetName + ' (introuvable)'); continue; }

    if (FEUILLE_AIDE.test(norm(sheetName))) { stats.sheetsSkipped.push(sheetName + ' (aide du modèle)'); continue; }

    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
    if (!rows.length) { stats.sheetsSkipped.push(sheetName + ' (vide)'); continue; }

    // Tableau à en-têtes (modèle « Fiches ») reconnu d'abord : une fiche
    // nommée « Plat du jour » en colonne A ne doit pas le faire passer pour
    // une fiche technique verticale.
    const enTete = detectColumns(rows[findHeaderRow(rows)] || []);
    const tableau = enTete.titre != null && (enTete.ingredient != null || enTete.etapeTexte != null);

    // Format fiche technique (label:valeur vertical) ?
    if (!tableau && detectFicheTechnique(rows)) {
      const ficheRecipes = parseFicheTechnique(rows);
      if (ficheRecipes.length) {
        stats.sheetsRead.push({ name: sheetName, count: ficheRecipes.length });
        stats.rowsTotal += rows.length;
        allRecipes.push(...ficheRecipes);
        continue;
      }
    }

    // Format plat : détection automatique des colonnes.
    const headerRowIndex = findHeaderRow(rows);
    const headerRow = rows[headerRowIndex] || [];
    const map = detectColumns(headerRow);

    if (map.titre == null) {
      stats.sheetsSkipped.push(sheetName + ' (colonnes non reconnues)');
      if (!firstMappableSheet) {
        firstMappableSheet = {
          sheetName,
          headers: headerRow.map((h, i) => ({ index: i, label: String(h ?? `Colonne ${i + 1}`) })),
          headerRowIndex,
          rows,
          detected: map,
        };
      }
      continue;
    }

    const catHint = categoryFromSheetName(sheetName);
    const sheetRecipes = buildFromMapping(rows, headerRowIndex, map, catHint);
    stats.sheetsRead.push({ name: sheetName, count: sheetRecipes.length });
    stats.rowsTotal += Math.max(0, rows.length - headerRowIndex - 1);
    allRecipes.push(...sheetRecipes);
  }

  if (allRecipes.length > 0) {
    return { format: 'plat', recipes: allRecipes, stats };
  }

  // Aucune feuille auto-détectée → assistant de mapping sur le premier onglet exploitable.
  if (firstMappableSheet) {
    return {
      format: 'plat',
      needsMapping: true,
      headers: firstMappableSheet.headers,
      headerRowIndex: firstMappableSheet.headerRowIndex,
      rows: firstMappableSheet.rows,
      detected: firstMappableSheet.detected,
      stats,
    };
  }

  throw new Error('Nous n’avons pas trouvé de données utilisables dans ce classeur.');
}
