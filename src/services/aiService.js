// ════════════════════════════════════════════════════════════════
// aiService - client des fonctionnalités IA.
//
// Tous les appels passent par l'edge function Supabase « ai-proxy » : la clé
// API reste côté serveur, jamais dans le bundle. Le jeton de session de
// l'utilisateur est transmis automatiquement par supabase.functions.invoke.
// ════════════════════════════════════════════════════════════════
import imageCompression from 'browser-image-compression';
import { callAiProxy as callAi } from './aiProxy.js';
import { normalizeUnit, toAppUnit } from '../modules/recettes/import/UnitParser.js';
import { montantRetrouve } from '../modules/inventaire/lectureControle.js';

let tmpCounter = 0;
const tid = (prefix) => `${prefix}-${Date.now()}-${tmpCounter++}`;

const ACCEPTED_MEDIA = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

// Lit un fichier en base64 (sans le préfixe data:...;base64,).
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error('Nous n’avons pas pu lire votre fichier.'));
    reader.readAsDataURL(file);
  });
}

// Convertit une recette renvoyée par l'IA vers la forme utilisée par le
// module d'import (compatible avec ImportPreview).
function mapAiRecipe(r) {
  const ingredients = (r.ingredients || []).map((ing) => {
    const canonical = normalizeUnit(ing.unite) || ing.unite || 'g';
    const app = toAppUnit(canonical, Number(ing.quantite) || 0);
    const nom = String(ing.nom || '').trim();
    return {
      id: tid('i'),
      nom,
      quantite: app.quantity,
      unite: app.unit,
      prixUnit: 0,
      categorie: 'Autres',
      _import: {
        warning: !nom || app.unknown,
        originalText: `${ing.quantite != null ? ing.quantite : ''} ${ing.unite || ''}`.trim(),
      },
    };
  });
  return {
    _tempId: tid('rec'),
    nom: String(r.nom || '').trim() || 'Recette importée',
    categorie: r.categorie || 'Plats',
    portions: Number(r.portions) || 4,
    prixVente: 0,
    statut: 'brouillon',
    version: 1,
    allergenesIds: [],
    notesConsultant: '',
    ingredients,
    etapes: (r.etapes || []).map(e => String(e || '').trim()).filter(Boolean),
    _warnings: ingredients.length === 0 ? ['Nous n’avons détecté aucun ingrédient.'] : [],
  };
}

// OCR : extrait la/les recette(s) d'une image (photo ou scan).
// Renvoie { recipes: [...] } au format du module d'import.
// Relevé HACCP par photo (lot C5) : la température lue sur l'afficheur.
// → { valeur: number | null, unite, confiance }. La personne confirme toujours.
export async function lireAfficheur(file) {
  let img = file;
  try {
    img = await imageCompression(file, { maxSizeMB: 0.6, maxWidthOrHeight: 1280, useWebWorker: true });
  } catch (e) {
    img = file;
  }
  const imageBase64 = await fileToBase64(img);
  if (!imageBase64) throw new Error('Nous n’avons pas pu lire votre image. Vérifiez qu’elle n’est pas vide et que son contenu est lisible.');
  let mediaType = (img.type || file.type || 'image/jpeg').toLowerCase();
  if (!ACCEPTED_MEDIA.includes(mediaType)) mediaType = 'image/jpeg';
  const data = await callAi('lire-afficheur', { imageBase64, mediaType });
  const r = (data && data.result) || {};
  const valeur = r.valeur === null || r.valeur === undefined || r.valeur === '' ? null : Number(String(r.valeur).replace(',', '.'));
  return { valeur: Number.isFinite(valeur) ? valeur : null, unite: r.unite || '°C', confiance: r.confiance || 'basse' };
}

export async function ocrRecipe(file) {
  // Compression pour réduire coût et latence (l'original est conservé en repli).
  let img = file;
  try {
    img = await imageCompression(file, { maxSizeMB: 1.5, maxWidthOrHeight: 1800, useWebWorker: true });
  } catch (e) {
    img = file;
  }
  const imageBase64 = await fileToBase64(img);
  if (!imageBase64) throw new Error('Nous n’avons pas pu lire votre image. Vérifiez qu’elle n’est pas vide et que son contenu est lisible.');
  let mediaType = (img.type || file.type || 'image/jpeg').toLowerCase();
  if (!ACCEPTED_MEDIA.includes(mediaType)) mediaType = 'image/jpeg';

  const data = await callAi('ocr-recipe', { imageBase64, mediaType });
  const recipes = ((data && data.result && data.result.recipes) || []).map(mapAiRecipe);
  return { recipes };
}

// Détection d'allergènes : déduit les allergènes réglementaires d'une recette
// à partir de la liste des noms d'ingrédients.
// Renvoie { allergenes: string[], incertains: string[], note: string }.
export async function detectAllergens(ingredientNames, recipeName) {
  const ingredients = (ingredientNames || []).map(s => String(s || '').trim()).filter(Boolean);
  if (!ingredients.length) return { allergenes: [], incertains: [], note: '' };
  const data = await callAi('detect-allergens', { ingredients, recipeName: recipeName || '' });
  const r = (data && data.result) || {};
  return {
    allergenes: Array.isArray(r.allergenes) ? r.allergenes : [],
    incertains: Array.isArray(r.incertains) ? r.incertains : [],
    note: typeof r.note === 'string' ? r.note : '',
  };
}

// Génération HACCP : analyse des dangers et points de maîtrise d'une recette.
// Renvoie { points: [...], conservation: string, remarques: string }.
export async function generateHaccp(recipe) {
  const ingredients = ((recipe && recipe.ingredients) || [])
    .map(i => String(i.nom || '').trim()).filter(Boolean);
  const etapes = ((recipe && recipe.etapes) || [])
    .map(e => String(e || '').trim()).filter(Boolean);
  const data = await callAi('generate-haccp', {
    recipeName: (recipe && recipe.nom) || '',
    categorie: (recipe && recipe.categorie) || '',
    ingredients,
    etapes,
  });
  const r = (data && data.result) || {};
  return {
    points: Array.isArray(r.points) ? r.points : [],
    conservation: typeof r.conservation === 'string' ? r.conservation : '',
    remarques: typeof r.remarques === 'string' ? r.remarques : '',
  };
}

// Suggestions de complétion : à partir d'une recette en cours, propose des
// ingrédients manquants et des étapes. Renvoie { ingredients: [...], etapes: [...] }.
export async function suggestRecipe(recipe, catalogueNames) {
  const data = await callAi('suggest-recipe', {
    recipeName: (recipe && recipe.nom) || '',
    categorie: (recipe && recipe.categorie) || '',
    ingredients: ((recipe && recipe.ingredients) || []).map(i => String(i.nom || '').trim()).filter(Boolean),
    etapes: ((recipe && recipe.etapes) || []).map(e => String(e || '').trim()).filter(Boolean),
    catalogue: (catalogueNames || []).map(s => String(s || '').trim()).filter(Boolean).slice(0, 120),
  });
  const r = (data && data.result) || {};
  const ingredients = (Array.isArray(r.ingredients) ? r.ingredients : [])
    .map((ing) => {
      const canonical = normalizeUnit(ing.unite) || ing.unite || 'g';
      const app = toAppUnit(canonical, Number(ing.quantite) || 0);
      return { nom: String(ing.nom || '').trim(), quantite: app.quantity, unite: app.unit };
    })
    .filter(i => i.nom);
  const etapes = (Array.isArray(r.etapes) ? r.etapes : [])
    .map(e => String(e || '').trim())
    .filter(Boolean);
  return { ingredients, etapes };
}

// Matching sémantique : l'IA choisit le produit du catalogue le plus pertinent
// pour un nom d'ingrédient. Renvoie { produitId, confidence, raison }.
export async function matchProductSemantic(ingredientName, products) {
  const ingredient = String(ingredientName || '').trim();
  const list = (products || [])
    .filter(p => p && p.id && p.nom)
    .map(p => ({ id: p.id, nom: p.nom }));
  if (!ingredient || !list.length) return { produitId: null, confidence: 0, raison: '' };
  const data = await callAi('match-product', { ingredient, products: list.slice(0, 200) });
  const r = (data && data.result) || {};
  // On ne retient l'id que s'il existe réellement dans le catalogue fourni.
  const produitId = r.produitId && list.some(p => p.id === r.produitId) ? r.produitId : null;
  return {
    produitId,
    confidence: Number(r.confidence) || 0,
    raison: typeof r.raison === 'string' ? r.raison : '',
  };
}

// Génération de fiche salle : à partir d'une recette, l'IA rédige le contenu
// service (description commerciale, dressage, accords mets-boissons…).
// Renvoie { descriptionService, temperatureService, dressageNotes,
// infosService, tempsPreparation, accords: [...], accordsGeneraux: [...] }.
export async function generateFicheSalle(recipe, allergenLabels) {
  const ingredients = ((recipe && recipe.ingredients) || [])
    .map(i => String(i.nom || '').trim()).filter(Boolean);
  const etapes = ((recipe && recipe.etapes) || [])
    .map(e => String(e || '').trim()).filter(Boolean);
  const allergenes = (allergenLabels || []).map(s => String(s || '').trim()).filter(Boolean);
  const data = await callAi('generate-fiche-salle', {
    recipeName: (recipe && recipe.nom) || '',
    categorie: (recipe && recipe.categorie) || '',
    portions: (recipe && recipe.portions) || '',
    ingredients,
    etapes,
    allergenes,
  });
  const r = (data && data.result) || {};
  // Familles reconnues par la fiche salle. Tout type hors liste retombe sur
  // « vin » : c'est ce que produit le modèle par défaut.
  const ACCORD_TYPES_VALIDES = ['vin', 'cocktail', 'spiritueux', 'the', 'sans_alcool'];
  const accords = (Array.isArray(r.accords) ? r.accords : [])
    .map((a) => ({
      type: a && ACCORD_TYPES_VALIDES.includes(a.type) ? a.type : 'vin',
      nom: String((a && a.nom) || '').trim(),
      region: String((a && a.region) || '').trim(),
      alternative: String((a && a.alternative) || '').trim(),
      notes: String((a && a.notes) || '').trim(),
    }))
    .filter(a => a.nom);
  const accordsGeneraux = (Array.isArray(r.accordsGeneraux) ? r.accordsGeneraux : [])
    .map(x => String(x || '').trim())
    .filter(Boolean);
  return {
    descriptionService: typeof r.descriptionService === 'string' ? r.descriptionService : '',
    temperatureService: typeof r.temperatureService === 'string' ? r.temperatureService : '',
    dressageNotes: typeof r.dressageNotes === 'string' ? r.dressageNotes : '',
    infosService: typeof r.infosService === 'string' ? r.infosService : '',
    tempsPreparation: typeof r.tempsPreparation === 'string' ? r.tempsPreparation : '',
    accords,
    accordsGeneraux,
  };
}

// Import catalogue assisté par IA : extrait et fiabilise une liste de produits
// à partir du contenu texte brut d'un fichier fournisseur (Excel/CSV converti).
// Renvoie { produits: [{ nom, categorie, uniteRef, conditionnement,
// prixUnitaire, referenceFourn, confidence, issues }] }.
const CATALOGUE_UNITS = new Set(['g', 'ml', 'pcs']);

export async function parseCatalogue(rawText) {
  const rows = String(rawText || '').trim();
  if (!rows) return { produits: [] };
  const data = await callAi('parse-catalogue', { rows });
  const r = (data && data.result) || {};
  const produits = (Array.isArray(r.produits) ? r.produits : [])
    .map((p) => {
      const nom = String((p && p.nom) || '').trim();
      let uniteRef = String((p && p.uniteRef) || '').trim().toLowerCase();
      if (!CATALOGUE_UNITS.has(uniteRef)) uniteRef = 'g';
      const prix = Number(p && p.prixUnitaire);
      const issues = Array.isArray(p && p.issues)
        ? p.issues.map(s => String(s || '').trim()).filter(Boolean)
        : [];
      const conf = Math.max(0, Math.min(100, Math.round(Number(p && p.confidence) || 0)));
      return {
        _tempId: tid('prod'),
        nom,
        categorie: String((p && p.categorie) || '').trim() || 'Autres',
        uniteRef,
        conditionnement: String((p && p.conditionnement) || '').trim(),
        prixUnitaire: Number.isFinite(prix) && prix > 0 ? prix : 0,
        referenceFourn: String((p && p.referenceFourn) || '').trim(),
        confidence: conf,
        issues,
      };
    })
    .filter(p => p.nom);
  return { produits };
}

// Dédup sémantique de la liste de commande : l'IA regroupe les noms de produits
// qui désignent le même produit à l'achat (singulier/pluriel, accents,
// synonymes, fautes), sans toucher aux quantités. Renvoie { groupes: [{
// canonique, variantes: string[] }] } - uniquement les groupes contenant un
// vrai doublon (≥ 2 variantes).
export async function dedupeCommande(produits) {
  const list = (produits || []).map(s => String(s || '').trim()).filter(Boolean);
  if (list.length < 2) return { groupes: [] };
  const data = await callAi('dedupe-commande', { produits: list.slice(0, 300) });
  const r = (data && data.result) || {};
  const groupes = (Array.isArray(r.groupes) ? r.groupes : [])
    .map(g => ({
      canonique: String((g && g.canonique) || '').trim(),
      variantes: (Array.isArray(g && g.variantes) ? g.variantes : [])
        .map(v => String(v || '').trim()).filter(Boolean),
    }))
    .filter(g => g.canonique && g.variantes.length >= 2);
  return { groupes };
}

// Lecture d'une facture ou d'un bon de livraison fournisseur.
//
// `files` : les pages du MÊME document, dans l'ordre. Une facture Transgourmet
// fait souvent 2 ou 3 pages, avec l'en-tête sur la première et la suite des
// lignes sur les autres : les envoyer ensemble évite de recoller les morceaux.
//
// La compression n'est pas une optimisation de confort : une photo d'iPad brute
// pèse 4 à 6 Mo, et trois pages dépassent la limite de charge utile de l'edge
// function. On garde l'original en repli si la compression échoue.
export async function parseFacture(files, options = {}) {
  const liste = (Array.isArray(files) ? files : [files]).filter(Boolean).slice(0, 5);
  if (!liste.length) throw new Error('Vous n’avez aucun document à analyser.');

  const { estPdf, preparerPdf } = await import('../modules/catalogue/scan/pdfFacture.js');

  // Un PDF natif se lit par son texte, sans vision : plus fidèle sur les chiffres
  // et bien moins cher. On ne bascule en image que si le PDF est un scan.
  const seulPdf = liste.length === 1 && estPdf(liste[0]);
  if (seulPdf) {
    const prep = await preparerPdf(liste[0]);
    if (prep.source === 'texte') {
      const data = await callAi('parse-facture', {
        texte: prep.texte,
        ...(options.fournisseurHint ? { fournisseurHint: options.fournisseurHint } : {}),
      });
      return normaliserFacture(data, { source: 'texte', pages: prep.pages });
    }
    const data = await callAi('parse-facture', {
      images: prep.images,
      ...(options.fournisseurHint ? { fournisseurHint: options.fournisseurHint } : {}),
    });
    return normaliserFacture(data, { source: 'scan', pages: prep.pages });
  }

  // Pages préparées en parallèle (compression, redressement), gardées dans l'ordre.
  // `fichier` : la page telle que lue, photo redressée comprise, pour que la
  // pièce gardée (« Voir la photo ») soit à l'endroit elle aussi.
  const pages = await Promise.all(liste.map(async (file) => {
    if (estPdf(file)) {
      // PDF mêlé à des photos : on ne prend que ses pages rendues.
      const prep = await preparerPdf(file);
      return { images: prep.source === 'scan' ? prep.images : [], fichier: file };
    }
    let img = file;
    try {
      img = await imageCompression(file, { maxSizeMB: 1.5, maxWidthOrHeight: 2200, useWebWorker: true });
    } catch (e) {
      img = file;
    }
    const droite = await redresserPhoto(img);
    const imageBase64 = await fileToBase64(droite);
    if (!imageBase64) return { images: [], fichier: file };
    let mediaType = (droite.type || file.type || 'image/jpeg').toLowerCase();
    if (!ACCEPTED_MEDIA.includes(mediaType)) mediaType = 'image/jpeg';
    return { images: [{ imageBase64, mediaType }], fichier: droite !== img ? droite : file };
  }));
  const images = pages.flatMap(p => p.images);
  if (!images.length) throw new Error('Nous n’avons pas pu lire votre document. Vérifiez qu’il n’est pas vide et que son contenu est lisible.');

  const data = await callAi('parse-facture', {
    images: images.slice(0, 5),
    ...(options.fournisseurHint ? { fournisseurHint: options.fournisseurHint } : {}),
  });
  return { ...normaliserFacture(data, { source: 'scan', pages: images.length }), fichiers: pages.map(p => p.fichier) };
}

// ── Redressement d'une photo de document ──
// Une facture photographiée à plat sur un plan de travail sort souvent de côté
// ou à l'envers, et lue telle quelle elle fait inventer des lignes (trois photos
// prises de côté le 18.11.2026). La photo est montrée au modèle sous ses quatre
// rotations, il désigne celle qui se lit à l'endroit (choix comparé, juste sur
// les quatre sens à l'essai, là où « dans quel sens ? » se trompait), puis elle
// est tournée avant la lecture. Une fonction ai-proxy ancienne, une panne ou un
// format que le navigateur ne sait pas dessiner laissent la photo telle quelle.

// Toile de la source tournée de `quarts` quarts de tour dans le sens horaire,
// côté le plus long ramené à `max` pixels.
function toileTournee(source, quarts, max) {
  const k = Math.min(1, max / Math.max(source.width, source.height));
  const w = Math.round(source.width * k);
  const h = Math.round(source.height * k);
  const c = document.createElement('canvas');
  const pivote = quarts % 2 === 1;
  c.width = pivote ? h : w;
  c.height = pivote ? w : h;
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((quarts * Math.PI) / 2);
  g.drawImage(source, -w / 2, -h / 2, w, h);
  return c;
}

const toileEnJpeg = (c, qualite) => new Promise(resolve => c.toBlob(resolve, 'image/jpeg', qualite));

export async function redresserPhoto(file) {
  if (typeof createImageBitmap !== 'function') return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (e) {
    return file;
  }
  try {
    const images = [];
    for (const q of [0, 1, 2, 3]) {
      const blob = await toileEnJpeg(toileTournee(bitmap, q, 1024), 0.8);
      images.push({ imageBase64: await fileToBase64(blob), mediaType: 'image/jpeg' });
    }
    const data = await callAi('orientation-document', { images });
    const n = Number(data?.result?.image);
    const quarts = n >= 2 && n <= 4 ? n - 1 : 0;
    if (!quarts) return file;
    const blob = await toileEnJpeg(toileTournee(bitmap, quarts, 2200), 0.88);
    if (!blob) return file;
    const nom = String(file.name || 'photo').replace(/\.[a-z0-9]+$/i, '') + '.jpg';
    return new File([blob], nom, { type: 'image/jpeg' });
  } catch (e) {
    return file;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
  }
}

// Échéance d'une facture lue : la date imprimée, sinon date de facture +
// délai (« 30 jours net »). Le calcul est fait ici et non par le modèle, qui
// se trompe volontiers en ajoutant des jours à une date.
function echeanceFacture(r) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (iso.test(String(r.dateEcheance || ''))) return r.dateEcheance;
  const jours = Number(r.delaiPaiementJours);
  if (!iso.test(String(r.dateFacture || '')) || !Number.isInteger(jours) || jours < 0 || jours > 365) return '';
  const d = new Date(`${r.dateFacture}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}

// Normalise la réponse IA. Le modèle rend un TOTAL de ligne et une quantité
// totale ; le prix unitaire s'en déduit, ce qui évite le piège de la colonne
// « Prix » dont l'unité change d'une ligne à l'autre sur les vrais documents.
function normaliserFacture(data, meta) {
  const r = (data && data.result) || {};
  // Number(null) et Number('') valent 0, pas NaN. Sans ce filtre, un montant que
  // l'IA a explicitement declare illisible (null) deviendrait un prix de zero,
  // et creer le produit depuis cette ligne le ferait naitre a zero au catalogue.
  const num = (v) => {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const UNITES = ['g', 'ml', 'pcs'];

  const lignes = (Array.isArray(r.lignes) ? r.lignes : [])
    .map((l, i) => {
      const quantite = num(l && l.quantite);
      const quantiteTotale = num(l && l.quantiteTotale);
      const uniteBrute = l && l.uniteTotale ? String(l.uniteTotale).trim() : '';
      // Le modèle doit déjà convertir en unité de base ; on rattrape le cas où
      // il renvoie kg/L malgré la consigne plutôt que de perdre la ligne.
      const conv = { kg: ['g', 1000], L: ['ml', 1000], l: ['ml', 1000], cl: ['ml', 10], dl: ['ml', 100] }[uniteBrute];
      const uniteTotale = conv ? conv[0] : (UNITES.includes(uniteBrute) ? uniteBrute : '');
      const totale = conv && quantiteTotale != null ? quantiteTotale * conv[1] : quantiteTotale;
      const issues = Array.isArray(l && l.issues) ? l.issues.map(x => String(x || '')).filter(Boolean) : [];
      if (conv) issues.push('unite convertie en ' + conv[0]);
      // Ligne imprimée recopiée par le modèle : le montant retenu doit y figurer.
      // Absent, il a été calculé ou pris ailleurs, et la ligne passe à vérifier.
      const brut = l && l.brut ? String(l.brut).trim() : '';
      const montantLigne = num(l && l.montantLigne);
      let confidence = Math.max(0, Math.min(100, Math.round(num(l && l.confidence) ?? 0)));
      if (montantLigne != null && montantRetrouve(montantLigne, brut) === false) {
        issues.push('Nous n’avons pas retrouvé le montant sur cette ligne.');
        confidence = Math.min(confidence, 40);
      }
      return {
        id: `fl-${i}`,
        libelle: String((l && l.libelle) || '').trim(),
        brut,
        referenceFourn: l && l.referenceFourn ? String(l.referenceFourn).trim() : '',
        // Nombre de colis : au moins 1, sinon la répartition du montant est impossible.
        quantite: quantite != null && quantite > 0 ? quantite : null,
        conditionnement: l && l.conditionnement ? String(l.conditionnement).trim() : '',
        quantiteTotale: totale != null && totale > 0 ? totale : null,
        uniteTotale,
        montantLigne,
        confidence,
        issues,
      };
    })
    .filter(l => l.libelle);

  // Recoupement avec le total du document : c'est le contrôle le moins cher qui
  // existe, et le seul qui detecte une ligne entiere oubliee par la lecture.
  const somme = lignes.reduce((s, l) => s + (l.montantLigne || 0), 0);
  const totalHT = num(r.totalHT);
  const ecartTotal = totalHT != null && totalHT > 0
    ? Math.round((somme - totalHT) * 100) / 100
    : null;

  return {
    source: meta?.source || 'scan',
    pages: meta?.pages || 1,
    fournisseur: r.fournisseur ? String(r.fournisseur).trim() : '',
    numeroFacture: r.numeroFacture ? String(r.numeroFacture).trim() : '',
    dateFacture: /^\d{4}-\d{2}-\d{2}$/.test(String(r.dateFacture || '')) ? r.dateFacture : '',
    // Échéance et montant à payer TTC : lus depuis le 07.10.2026 (onglet
    // Factures). Une fonction ai-proxy plus ancienne ne les renvoie pas :
    // échéance vide, TTC null, comme une date ou un total non lu.
    dateEcheance: echeanceFacture(r),
    totalHT,
    totalTTC: num(r.totalTTC),
    tauxTva: num(r.tauxTva),
    devise: r.devise ? String(r.devise).trim() : 'CHF',
    sommeLignes: Math.round(somme * 100) / 100,
    ecartTotal,
    // Lisibilité jugée par le modèle ('bonne', 'moyenne', 'mauvaise') et sa
    // remarque ; relecture faite par la fonction quand les lignes ne recoupaient
    // pas le total. Vides avec une fonction ai-proxy plus ancienne.
    lisibilite: ['bonne', 'moyenne', 'mauvaise'].includes(r.lisibilite) ? r.lisibilite : '',
    remarqueLecture: r.remarqueLecture ? String(r.remarqueLecture).trim() : '',
    relue: !!(r.verification && r.verification.relue),
    lignes,
  };
}

export const aiService = {
  ocrRecipe, detectAllergens, generateHaccp, suggestRecipe, matchProductSemantic,
  generateFicheSalle, parseCatalogue, dedupeCommande, parseFacture,
};
export default aiService;
