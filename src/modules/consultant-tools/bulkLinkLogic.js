// ─────────────────────────────────────────────────────────────
// bulkLinkLogic - rapprochement en masse des ingrédients de recettes
// avec le catalogue produits.
//
// Le problème que ça résout : les ingrédients sont saisis librement, recette
// après recette, et « Filet de boeuf » revient dans quinze fiches. Traiter les
// lignes une à une serait 2 700 décisions ; traiter les NOMS DISTINCTS en fait
// quelques centaines, et chaque décision se propage à toutes ses occurrences.
//
// Aucun appel IA ici : matchIngredient suffit pour l'écrasante majorité des
// cas, il est instantané et gratuit.
// ─────────────────────────────────────────────────────────────

import { choisirHomonyme, matchIngredient, nomsContraires, normalizeName, tokenize } from '../../services/recipeProductMatching.js';
import { applyProductToIngredient, resolvePrixProduit, convertPrix } from '../../services/prixResolution.js';
import { ajouterAllergenes } from '../../utils/allergenes.js';

// Clé de regroupement : les mots du nom plutôt que le nom normalisé.
//
// « Échalote », « echalotte » et « échalotes » désignent le même achat et doivent
// tenir sur une seule ligne à trancher. tokenize gomme accents, casse, pluriels,
// mots vides et variantes connues. L'ordre des mots compte : un geste relie tout
// le groupe, et « Mie de pain » n'est pas « Pain de mie », « Riz au lait » n'est
// pas « Lait de riz ».
//
// Retombe sur le nom normalisé quand il ne reste aucun token (nom fait de mots vides).
export function groupKey(nom) {
  const tk = tokenize(nom);
  return tk.length ? tk.join(' ') : normalizeName(nom);
}

// Un geste relie tout le groupe : deux écritures qui désignent deux aliments
// (« Pâte » et « Pâté », « Beurre noisette » et « Beurre de noisettes ») donnent
// deux groupes. Une écriture qui ne tranche pas (« pate ») garde alors le sien.
function separerEcritures(g) {
  const noms = [...g.graphies.keys()];
  const seContredit = (a) => noms.some(b => nomsContraires(a, b));
  const contraires = noms.filter(seContredit);
  if (!contraires.length) return [g];
  const paquets = [];
  contraires.forEach(nom => {
    const place = paquets.find(p => p.every(x => !nomsContraires(x, nom)));
    if (place) place.push(nom); else paquets.push([nom]);
  });
  const neutres = noms.filter(nom => !contraires.includes(nom));
  if (neutres.length) paquets.push(neutres);
  return paquets.map(paquet => ({
    key: g.key,
    nom: paquet[0],
    graphies: new Map(paquet.map(nom => [nom, g.graphies.get(nom)])),
    occurrences: g.occurrences.filter(o => paquet.includes(o.nom)),
  }));
}

// Une ligne est liée quand son produit existe : celle d'un produit supprimé garde
// un identifiant mort et un prix figé, elle est à relier. Catalogue vide ou non
// lu : on ne peut rien en dire, la ligne passe pour liée.
const idsConnus = (catalogue) => new Set((catalogue || []).map(p => p?.id).filter(Boolean));
export const estLiee = (ing, connus) => !!ing?.produitId && (!connus.size || connus.has(ing.produitId));

// Nombre de lignes nommées sans produit du catalogue.
export function compterNonLiees(recettes, catalogue) {
  const connus = idsConnus(catalogue);
  return (recettes || []).reduce(
    (s, r) => s + (r.ingredients || []).filter(i => i && !estLiee(i, connus) && String(i.nom || '').trim()).length,
    0,
  );
}

// Regroupe les ingrédients NON LIÉS de toutes les recettes par nom normalisé.
// Les lignes déjà rattachées à un produit sont comptées mais pas proposées :
// ce serait redéfaire un travail déjà tranché.
export function collectIngredientGroups(recettes, catalogue) {
  const connus = idsConnus(catalogue);
  const groups = new Map();
  let dejaLies = 0;
  let total = 0;

  (recettes || []).forEach(r => {
    (r.ingredients || []).forEach(ing => {
      if (!ing) return;
      total += 1;
      if (estLiee(ing, connus)) { dejaLies += 1; return; }

      const nom = String(ing.nom || '').trim();
      const key = groupKey(nom);
      if (!key) return;

      if (!groups.has(key)) {
        groups.set(key, { key, nom, graphies: new Map(), occurrences: [] });
      }
      const g = groups.get(key);
      g.graphies.set(nom, (g.graphies.get(nom) || 0) + 1);
      g.occurrences.push({
        recetteId: r.id,
        recetteNom: r.nom,
        ingId: ing.id,
        nom,
        unite: ing.unite || '',
        prixUnit: Number(ing.prixUnit) || 0,
      });
    });
  });

  return {
    total,
    dejaLies,
    groups: [...groups.values()].flatMap(separerEcritures).map(g => {
      // Graphie affichée : la plus fréquente. « Échalote » l'emporte sur « echalotte »
      // quand douze recettes l'écrivent correctement et une seule se trompe.
      let nom = g.nom;
      let best = 0;
      g.graphies.forEach((n, graphie) => { if (n > best) { best = n; nom = graphie; } });
      const recettesTouchees = new Set(g.occurrences.map(o => o.recetteId));
      return {
        // Toutes les écritures dans la clé : un écran y range le produit choisi, et
        // relier un groupe ne doit pas passer ce choix au groupe voisin.
        key: [g.key, ...[...g.graphies.keys()].sort()].join('|'),
        nom,
        ecritures: [...g.graphies.keys()],
        occurrences: g.occurrences,
        nbOccurrences: g.occurrences.length,
        nbRecettes: recettesTouchees.size,
      };
    }).sort((a, b) => b.nbOccurrences - a.nbOccurrences || a.nom.localeCompare(b.nom)),
  };
}

// Rapproche un groupe du catalogue. Renvoie le groupe enrichi d'un statut.
//
// statut :
//   'auto'   même nom que le produit, pré-coché
//   'ambigu' plusieurs candidats, Jérémy tranche
//   'aucun'  rien au catalogue, proposition de création
//   'exclu'  ingrédient non commercial isolé (sel, poivre, eau) : on ne le lie pas
export function matchGroup(group, catalogue) {
  const res = matchIngredient(group.nom, catalogue, { unite: (group.occurrences || []).map(o => o.unite) });

  // « pate » réunit parfois un « Pâté » que le produit « Pâte » ne vaut pas :
  // le nom qui contredit s'affiche, et une personne tranche.
  const contraire = res.product && (group.ecritures || []).find(nom => !choisirHomonyme(nom, [res.product]));
  if (contraire) {
    return {
      ...group, nom: contraire, statut: 'ambigu', product: null,
      confidence: 80, suggestions: [{ product: res.product, confidence: 80 }],
    };
  }

  if (res.status === 'excluded') {
    return { ...group, statut: 'exclu', product: null, confidence: 0, suggestions: [] };
  }
  if (res.status === 'matched' && res.product) {
    return {
      ...group, statut: 'auto', product: res.product,
      confidence: res.confidence, suggestions: res.suggestions || [],
    };
  }
  if (res.status === 'ambiguous' && (res.suggestions || []).length) {
    return {
      ...group, statut: 'ambigu', product: null,
      confidence: res.confidence, suggestions: res.suggestions,
    };
  }
  return { ...group, statut: 'aucun', product: null, confidence: 0, suggestions: [] };
}

// Ce que les deux écrans de liaison disent avant d'écrire.
export const MOT_PRIX_NUL = "Produit sans prix au catalogue. Ajoutez d'abord son prix, sinon le coût des recettes tombe à zéro.";
export const MOT_SANS_CONVERSION = "Certaines lignes ont une unité qui ne se convertit pas. Le prix du catalogue ne s'y appliquera pas.";

// Le prix du catalogue peut-il s'appliquer à cette ligne ? Sans unité écrite,
// oui : la ligne prend alors celle du produit.
const seConvertit = (o, product) => convertPrix(1, product.uniteRef || 'g', o.unite) !== null;

// Le prix du catalogue est-il à zéro alors que la ligne portait un prix saisi ?
// Lier écraserait le prix de repli et ferait tomber le coût de la recette à zéro
// sans que personne ne s'en aperçoive. On le signale avant d'appliquer. Une ligne
// dont l'unité ne se convertit pas garde son prix : elle ne perd rien.
export function detectPerteDePrix(group, product) {
  if (!product) return false;
  if (resolvePrixProduit(product) > 0) return false;
  return (group.occurrences || []).some(o => o.prixUnit > 0 && seConvertit(o, product));
}

// Des lignes du groupe sont-elles dans une unité que celle du produit ne
// convertit pas (des grammes face à des pièces) ? Le lien se pose, le prix non.
export function detectUniteSansPrix(group, product) {
  if (!product) return false;
  return (group.occurrences || []).some(o => !seConvertit(o, product));
}

// Prix à donner à un produit créé depuis un ingrédient : on récupère le prix
// déjà saisi dans les recettes plutôt que de créer une fiche à zéro. On prend le
// plus élevé des prix rencontrés, cohérent avec la stratégie « max » du catalogue.
export function prixSeedPourNouveauProduit(group, uniteRef) {
  let best = 0;
  (group.occurrences || []).forEach(o => {
    if (!(o.prixUnit > 0)) return;
    const converti = o.unite && o.unite !== uniteRef
      ? convertPrix(o.prixUnit, o.unite, uniteRef)
      : o.prixUnit;
    if (converti !== null && converti > best) best = converti;
  });
  return best;
}

// Unité à proposer pour un produit créé : celle qui domine dans les recettes.
export function uniteDominante(group, defaut = 'g') {
  const counts = new Map();
  (group.occurrences || []).forEach(o => {
    if (o.unite) counts.set(o.unite, (counts.get(o.unite) || 0) + 1);
  });
  let unite = defaut;
  let best = 0;
  counts.forEach((n, u) => { if (n > best) { best = n; unite = u; } });
  return unite;
}

// Traduit les décisions (clé de groupe -> produit) en upserts de recettes.
// Une recette = un upsert, même si dix de ses ingrédients sont concernés. Les
// allergènes des produits liés s'ajoutent à ceux de la fiche, aucun n'est retiré.
export function planLinkWrites(recettes, groups, decisions, catalogue) {
  const connus = idsConnus(catalogue);
  // recette et ligne -> produit : une fiche dupliquée garde les identifiants de
  // lignes de son modèle.
  const cle = (recetteId, ingId) => `${recetteId}|${ingId}`;
  const parIngredient = new Map();
  groups.forEach(g => {
    const product = decisions.get(g.key);
    if (!product) return;
    g.occurrences.forEach(o => parIngredient.set(cle(o.recetteId, o.ingId), { product, nom: o.nom }));
  });
  if (!parIngredient.size) return [];

  const writes = [];
  (recettes || []).forEach(r => {
    const lies = [];
    const ingredients = (r.ingredients || []).map(ing => {
      const choix = ing && !estLiee(ing, connus) && parIngredient.get(cle(r.id, ing.id));
      // Renommée depuis la lecture : le produit choisi valait pour l'ancien nom.
      if (!choix || String(ing.nom || '').trim() !== choix.nom) return ing;
      const { product } = choix;
      lies.push(product);
      // Produit supprimé : la ligne garde son prix figé si l'unité ne se convertit pas.
      return applyProductToIngredient({ ...ing, produitId: null }, product);
    });
    if (!lies.length) return;
    writes.push({
      recette: r, ingredients, nbLignes: lies.length,
      allergenesIds: ajouterAllergenes(r.allergenesIds, ...lies.map(p => p.allergenes)),
    });
  });
  return writes;
}
