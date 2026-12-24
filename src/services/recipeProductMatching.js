// ─────────────────────────────────────────────────────────────
// recipeProductMatching - rapprochement ingrédient de recette ↔ produit catalogue.
//
// Un produit apporte ses allergènes et son prix à la fiche : un lien se pose seul
// quand les deux noms sont le MÊME nom, jamais parce qu'ils se ressemblent.
//   1. Même nom (casse, accents et ponctuation retirés)       -> lié, confiance 100
//   2. Mêmes mots, dans le même ordre, au pluriel et aux
//      articles près (« Poireaux », « Huile d'olive »)        -> lié, confiance 95
//   3. Orthographe voisine (« Courgete ») ou mots en commun   -> proposé, 80 au plus
// Un détail d'écriture qui change l'aliment (nomsContraires) retire du lien et
// laisse la proposition : « Beurre noisette » et « Beurre de noisettes ».
//
// Jusqu'au 22.12.2026, deux lettres d'écart suffisaient à lier : « Lait »
// devenait de l'ail, « Thym » du thon, « Poire » un poireau et « Chocolat 70 % »
// du 64 %. Aucun seuil ne sépare une faute de frappe
// d'un autre aliment (« Boeuf » et « Oeuf », « Poule » et « Moule ») : une
// personne confirme.
//
// API :
//   matchIngredient(nom, catalogue, { unite }) -> { status, confidence, product, suggestions }
//     status : 'matched' | 'ambiguous' | 'none' | 'excluded'
//   propositionsUtiles(nom, catalogue, enBase, unite) -> [{ product, confidence }]
//   nomsContraires(a, b), choisirHomonyme(nom, produits, unite), detailHomonyme(p, parmi)
// ─────────────────────────────────────────────────────────────

import { convertFactor } from '../modules/consultant-tools/ConsultantTools.constants.js';

// Mots vides ignorés à la tokenisation. « sans » n'en est pas un (« Chocolat sans
// lait » n'est pas « Chocolat au lait »), ni « the », qui est aussi « Thé » une
// fois l'accent retiré (« Thé citron » n'est pas du citron).
const STOPWORDS = new Set(['de', 'la', 'le', 'les', 'du', 'des', 'au', 'aux', 'et', 'en', 'a', 'd', 'l', 'un', 'une', 'avec', 'of']);

// Ingrédients « non commerciaux » : exclus du matching s'ils sont seuls
// (« sel » exclu, mais « sel de Guérande » reste matchable).
const NON_COMMERCIAL = new Set(['sel', 'poivre', 'eau', 'glace', 'glacon', 'glacons']);

// Variantes orthographiques regroupées vers un token canonique.
const TOKEN_SYNONYMS = {
  echalotte: 'echalote', echalion: 'echalote',
  ognon: 'oignon', ognion: 'oignon',
  yogourt: 'yaourt', yoghourt: 'yaourt', yogurt: 'yaourt', yoghurt: 'yaourt', jogurt: 'yaourt', joghurt: 'yaourt',
  ailloli: 'aioli', kinoa: 'quinoa',
  beuf: 'boeuf',
};

// Normalisation : minuscule, sans accents, œ/æ déliés, alphanumérique.
export function normalizeName(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Singulier : « tomates », « poireaux », « choux ».
const singulier = (t) => (t.length > 3 && /(s|eaux|oux)$/.test(t) ? t.slice(0, -1) : t);

// Le nom tel qu'il est écrit, à la casse et aux espaces près : les accents restent.
const ecrit = (s) => String(s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

// « Crème à la menthe » n'est pas « Crème de menthe » : la préposition retirée
// est gardée à côté du mot qu'elle amène, en trois familles. La troisième sépare
// deux aliments : « Lait et coco », « Lait/coco » ou « Lait (coco) » n'est pas
// « Lait de coco ». Le deux-points et le tiret entouré d'espaces en sont aussi :
// « Glaçage : vanille » est la vanille du glaçage, pas le « Glaçage à la vanille ».
const SEPARATEUR = /[(/+&,:;[]| [-\u2013\u2014] /;
const MOT_OU_SEPARATEUR = new RegExp(`[\\p{L}\\p{M}\\p{N}]+|${SEPARATEUR.source}`, 'gu');
const LIAISONS = { a: 'a', au: 'a', aux: 'a', avec: 'a', de: 'de', du: 'de', des: 'de', d: 'de', et: 'liste' };

// Mot lu à sa place dans le nom. « Dés » sans son accent se perdrait parmi les
// mots vides : une facture en capitales écrit « TOMATES EN DES », « DES DE JAMBON ».
function lireMot(mots, i) {
  const { brut, n } = mots[i];
  const avant = mots[i - 1]?.n;
  const apres = mots[i + 1]?.n;
  if (brut === 'dé' || brut === 'dés') return 'cubes';
  if (avant === 'en' && (n === 'des' || n === 'de')) return 'cubes';
  if (n === 'des' && (i === 0 ? ['de', 'du', 'd'].includes(apres) : !apres)) return 'cubes';
  if (n === 'soude' && (avant === 'bicarbonate' || mots[i - 2]?.n === 'bicarbonate')) return 'sodium';
  return n;
}

// Découpe un nom en mots utiles : { t, brut, liaison }. `t` est au singulier,
// synonymes appliqués ; `brut` garde les accents ; `liaison` dit la préposition.
export function motsUtiles(nom) {
  const mots = [];
  let coupe = false;
  (ecrit(nom).match(MOT_OU_SEPARATEUR) || []).forEach(brut => {
    if (SEPARATEUR.test(brut)) { coupe = true; return; }
    normalizeName(brut).split(' ').forEach(n => {
      if (!n) return;
      mots.push({ brut, n, coupe });
      coupe = false;
    });
  });
  const utiles = [];
  let liaison = '';
  mots.forEach((m, i) => {
    const n = lireMot(mots, i);
    if (m.coupe && !liaison) liaison = 'liste';
    if (STOPWORDS.has(n)) {
      if (!liaison || liaison === 'liste') liaison = LIAISONS[n] || liaison;
      return;
    }
    const s = singulier(n);
    utiles.push({ t: TOKEN_SYNONYMS[s] || s, brut: m.brut, liaison });
    liaison = '';
  });
  return utiles;
}

// Tokenise : retire les mots vides, met au singulier, applique les synonymes.
export function tokenize(s) {
  return motsUtiles(s).map(m => m.t);
}

// Distance de Levenshtein (implémentation légère, sans dépendance).
export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

// Similarité de Jaccard entre deux ensembles de tokens.
function jaccard(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return { score: 0, common: 0 };
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter += 1;
  const union = new Set([...setA, ...setB]).size;
  return { score: union ? inter / union : 0, common: inter };
}

// Une fin en « é » d'un seul côté dit deux mots (« Pâte » et « Pâté ») quand les
// deux sont écrits avec leurs accents, ou quand le mot sans accent existe aussi
// (« Praline », « Rose »). Un nom tapé sans accent (« pate », « cafe ») garde
// sinon le bénéfice du doute.
const MOTS_AUSSI_SANS_ACCENT = new Set(['praline', 'rose', 'truffe', 'glace']);
const finitEnE = (m) => /ée?s?$/.test(m);
const accentue = (m) => /[ß-ɏ]/.test(m);
const accentsContraires = (x, y) => finitEnE(x.brut) !== finitEnE(y.brut)
  && (MOTS_AUSSI_SANS_ACCENT.has(x.t) || (accentue(x.brut) && accentue(y.brut)));

// « Pâtes » seules sont à cuire, « Pâte » est à étaler ; « Pâtes de fruits » et
// « Pâte de fruits » restent le même produit.
const PATES_A_CUIRE = /^p[aâ]tes($| (fra[iî]ches|s[eè]ches|compl[eè]tes|longues|courtes|farcies|sans gluten|aux (œ|oe)ufs|de (riz|sarrasin|lentilles)))/;
// « Pâtes (sans gluten) » et « Pâtes, fraîches » se lisent sans leur ponctuation.
const sansPonctuation = (s) => ecrit(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const aCuire = (nom) => PATES_A_CUIRE.test(sansPonctuation(nom));
// Sans préposition, le second mot n'est pas un ingrédient : le beurre noisette est
// du beurre cuit, les haricots beurre un légume, les pommes noisettes des pommes
// de terre. « Beurre de noisettes » ou « Haricots au beurre » le contiennent.
const NOM_COMPOSE = /^(beurre noisette|haricots? beurre|pommes? noisette)s?( |$)/;

// Deux noms faits des mêmes mots désignent-ils pourtant deux aliments ?
export function nomsContraires(a, b) {
  if (ecrit(a) === ecrit(b)) return false;
  if (aCuire(a) !== aCuire(b)) return true;
  if (NOM_COMPOSE.test(normalizeName(a)) !== NOM_COMPOSE.test(normalizeName(b))) return true;
  const mb = motsUtiles(b);
  return motsUtiles(a).some((x, i) => {
    const y = mb[i];
    if (!y || x.t !== y.t) return false;
    return (x.liaison && y.liaison && x.liaison !== y.liaison) || accentsContraires(x, y);
  });
}

// Produit à retenir parmi des produits qui portent les mêmes mots que `nom` :
// celui écrit pareil, sinon le plus proche ; à égalité, celui dont l'unité se
// convertit avec `unite` (une unité, ou celles d'un groupe de lignes). Rend null
// quand les produits se contredisent entre eux (« pate » face à « Pâte » et « Pâté »),
// ou quand « pate » n'a que « Pâté » : sans accent, il dit d'abord la pâte.
export function choisirHomonyme(nom, produits, unite) {
  const possibles = (produits || []).filter(p => !nomsContraires(nom, p.nom));
  if (!possibles.length) return null;
  if (ecrit(nom) === 'pate' && possibles.every(p => ecrit(p.nom) === 'pâté')) return null;
  const memeEcriture = possibles.filter(p => ecrit(p.nom) === ecrit(nom));
  if (!memeEcriture.length && possibles.some((p, i) => possibles.slice(i + 1).some(q => nomsContraires(p.nom, q.nom)))) return null;
  const aGarder = memeEcriture.length ? memeEcriture : possibles;
  const n = normalizeName(nom);
  const unites = [].concat(unite || []).filter(Boolean);
  const notes = aGarder.map(p => ({
    p,
    ecart: levenshtein(n, normalizeName(p.nom)),
    accord: unites.filter(u => convertFactor(u, p.uniteRef || 'g') !== null).length,
  }));
  notes.sort((x, y) => x.ecart - y.ecart || y.accord - x.accord);
  return notes[0].p;
}

// Ce qui distingue deux produits du même nom dans une même liste.
export function detailHomonyme(produit, parmi) {
  if ((parmi || []).filter(p => ecrit(p.nom) === ecrit(produit.nom)).length < 2) return '';
  return [produit.fournisseurNom, produit.uniteRef && `par ${produit.uniteRef}`].filter(Boolean).join(', ');
}

// Écart d'orthographe encore proposé : une lettre pour quatre, trois au plus.
// Sous quatre lettres, rien : à une lettre près, « Gin » est « Vin ».
const ecartPropose = (a, b) => Math.min(3, Math.floor(Math.max(a.length, b.length) / 4));

// Une proposition reste sous le seuil des liens sûrs (85) : aucun geste groupé ne
// la valide à la place d'une personne.
const CONFIANCE_MAX_PROPOSEE = 80;
const CONFIANCE_ORTHOGRAPHE = 60;

// Noms du catalogue préparés une fois par tableau, pas à chaque ingrédient :
// l'écran « Relier les ingrédients » rapproche plus de mille noms d'affilée.
const catalogues = new WeakMap();
function preparer(catalogue) {
  const connu = catalogues.get(catalogue);
  if (connu && connu.taille === catalogue.length) return connu.cat;
  const cat = catalogue.filter(p => p && p.nom).map(p => {
    const tk = tokenize(p.nom);
    return { product: p, n: normalizeName(p.nom), tk, cle: tk.join(' ') };
  });
  catalogues.set(catalogue, { taille: catalogue.length, cat });
  return cat;
}

// Rapproche un nom d'ingrédient du catalogue produits.
// `catalogue` : tableau de produits ayant au moins { id, nom }.
// `unite` : unité de la ligne (ou des lignes), pour départager deux produits du même nom.
export function matchIngredient(rawName, catalogue, { unite } = {}) {
  const empty = { status: 'none', confidence: 0, product: null, suggestions: [] };
  const nName = normalizeName(rawName);
  const tokens = tokenize(rawName);

  if (!nName) return empty;
  // Ingrédient non commercial isolé -> on ne matche pas.
  if (tokens.length <= 1 && NON_COMMERCIAL.has(tokens[0])) {
    return { status: 'excluded', confidence: 0, product: null, suggestions: [] };
  }
  if (!Array.isArray(catalogue) || !catalogue.length) return empty;

  const cat = preparer(catalogue);
  const cle = tokens.join(' ');

  // ── Passes 1 et 2 : même nom, puis mêmes mots ──
  for (const [confidence, memes] of [
    [100, cat.filter(c => c.n === nName)],
    [95, cle ? cat.filter(c => c.cle === cle) : []],
  ]) {
    if (!memes.length) continue;
    const product = choisirHomonyme(rawName, memes.map(c => c.product), unite);
    if (product) return { status: 'matched', confidence, product, suggestions: [{ product, confidence }] };
  }

  // ── Passe 3 : propositions, à confirmer par une personne ──
  const scored = cat
    .map(c => {
      const j = jaccard(tokens, c.tk);
      return { product: c.product, score: j.score, common: j.common };
    })
    .filter(s => s.score >= 0.5 && s.common >= 1)
    .sort((a, b) => b.score - a.score);
  const strong = scored.filter(s => s.score >= 0.7 && s.common >= 2);
  const suggestions = (strong.length ? strong : scored).slice(0, 4)
    .map(s => ({ product: s.product, confidence: Math.min(CONFIANCE_MAX_PROPOSEE, Math.round(s.score * 100)) }));

  let voisin = null;
  for (const c of cat) {
    const permis = ecartPropose(cle, c.cle);
    if (!permis || Math.abs(cle.length - c.cle.length) > permis) continue;
    const d = levenshtein(cle, c.cle);
    if (d <= permis && (voisin === null || d < voisin.d)) voisin = { product: c.product, d };
  }
  if (voisin && !suggestions.some(s => s.product.id === voisin.product.id)) {
    suggestions.push({ product: voisin.product, confidence: CONFIANCE_ORTHOGRAPHE });
  }

  if (!suggestions.length) return empty;
  suggestions.sort((a, b) => b.confidence - a.confidence);
  return { status: 'ambiguous', confidence: suggestions[0].confidence, product: null, suggestions: suggestions.slice(0, 4) };
}

// Propositions à montrer pour une ligne à vérifier. Celles gardées en base
// (`matchSuggestions`, écrites à l'import des fiches) datent parfois de l'ancienne
// règle : « Sauge » pour « Sucre », « Kiwi » pour « Miel ». On relit le
// catalogue, et on ne garde de la base que ce qui partage un mot avec le nom.
export function propositionsUtiles(nom, catalogue, enBase, unite) {
  const propositions = [...matchIngredient(nom, catalogue, { unite }).suggestions];
  const mots = new Set(tokenize(nom));
  (Array.isArray(enBase) ? enBase : []).forEach(s => {
    const product = (catalogue || []).find(p => p && p.id === s?.produitId);
    if (!product || propositions.some(x => x.product.id === product.id)) return;
    if (!tokenize(product.nom).some(t => mots.has(t))) return;
    propositions.push({ product, confidence: Math.min(CONFIANCE_MAX_PROPOSEE, Number(s.confidence) || 0) });
  });
  return propositions;
}
