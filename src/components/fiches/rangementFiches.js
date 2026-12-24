// ─────────────────────────────────────────────────────────────
// Rangement des fiches en vitrine (Cartes & Recettes, Fiches salle).
//
// Util pur (ni React ni DOM), testé par rangementFiches.test.mjs :
// quelle fiche s'ouvre depuis un plat, dans quels plats sert une
// fiche, quelle photo montrer, quels plats restent à compléter.
// Rien n'est écrit : tout se déduit des lectures déjà faites
// (recettes, plats + plat_recettes + carte_plats, fiches_salle).
// ─────────────────────────────────────────────────────────────
import { normalizeSearch } from '../../utils/searchText.js';
import { grouperParCategorie, platCatRank } from '../../utils/categoriesPlat.js';
import { partitionAllergenes, sortAllergenes } from '../../utils/allergenes.js';

// Catégories de préparations techniques : sauces, fonds, bases, garnitures,
// préparations. Ce ne sont pas des plats servis au client : elles ne donnent
// pas de fiche salle et ne prennent jamais la photo d'un plat (une photo de
// féra sur la fiche du beurre blanc tromperait). Liste reprise des Fiches
// salle, comparée sans accents.
const CATEGORIES_TECHNIQUES = ['sauce', 'sauces', 'fond', 'fonds', 'garniture', 'garnitures', 'base', 'bases', 'preparation', 'preparations'];

export const estCategorieTechnique = (categorie) => {
  const c = normalizeSearch(categorie).trim();
  if (!c) return false; // sans catégorie : traitée comme un plat servi
  return CATEGORIES_TECHNIQUES.some((x) => c === x || c.startsWith(x + ' '));
};

// Ordre de composition d'un plat : l'ordre saisi, puis la recette
// principale avant les composants, puis l'ordre d'arrivée.
const rangRole = (role) => (role === 'principal' ? 0 : 1);

const indexParId = (recettes) => (recettes instanceof Map ? recettes : new Map((recettes || []).map((r) => [r.id, r])));

// Fiches ouvrables d'un plat : ses recettes visibles (ni archivées ni
// cachées, c'est la liste passée), dans l'ordre de composition. La première
// est celle que la vignette du plat ouvre.
export function recettesOuvrablesDuPlat(plat, recettesVisibles) {
  const parId = indexParId(recettesVisibles);
  const vues = new Set();
  return (plat?.recettes || [])
    .map((pr, i) => ({ pr, i }))
    .sort((a, b) => (a.pr.ordre || 0) - (b.pr.ordre || 0) || rangRole(a.pr.role) - rangRole(b.pr.role) || a.i - b.i)
    .map(({ pr }) => parId.get(pr.recetteId))
    .filter((r) => {
      if (!r || vues.has(r.id)) return false;
      vues.add(r.id);
      return true;
    });
}

// Plats actifs qui contiennent une recette, dans l'ordre reçu (ordre des
// plats, puis nom, comme listPlats les rend).
export function platsDeRecette(recetteId, plats) {
  return (plats || []).filter((p) => p && p.actif !== false && (p.recettes || []).some((pr) => pr.recetteId === recetteId));
}

// Photo d'une fiche recette : la sienne ; sinon, pour une recette servie, la
// photo du plat dont elle est la première fiche ouvrable ; sinon aucune (le
// visuel de remplacement prend le relais).
export function photoDeRecette(recette, plats, recettesVisibles) {
  if (!recette) return null;
  if (recette.photoUrl) return recette.photoUrl;
  if (estCategorieTechnique(recette.categorie)) return null;
  const parId = indexParId(recettesVisibles);
  for (const p of plats || []) {
    if (!p || p.actif === false || !p.photoUrl) continue;
    const premiere = recettesOuvrablesDuPlat(p, parId)[0];
    if (premiere && premiere.id === recette.id) return p.photoUrl;
  }
  return null;
}

// Nom comparé sans accents ni casse, ligatures repliées (« Bœuf » = « boeuf »),
// espaces réduits.
const nomCompare = (s) => normalizeSearch(s).replace(/\s+/g, ' ').trim();

// Photo d'une fiche salle : la table n'a pas de colonne photo. La fiche porte
// le nom exact de son plat (la génération la crée ainsi) : photo du plat
// actif de même nom, sinon de la recette de même nom (ni archivée ni cachée).
export function photoDeFicheSalle(fiche, plats, recettes) {
  const cle = nomCompare(fiche?.nom);
  if (!cle) return null;
  const plat = (plats || []).find((p) => p && p.actif !== false && p.photoUrl && nomCompare(p.nom) === cle);
  if (plat) return plat.photoUrl;
  const recette = (recettes || []).find((r) => r && r.statut !== 'archivée' && r.masquee !== true && r.photoUrl && nomCompare(r.nom) === cle);
  return recette ? recette.photoUrl : null;
}

// Allergènes d'une fiche salle lus depuis les recettes de son plat (le plat du
// même nom, comme la photo) : la copie gardée sur la fiche peut dater. Union
// des recettes du plat et de la fiche, jamais moins que la fiche : un
// allergène ne se perd pas. Recettes masquées comprises (calcul de sécurité).
// Sans plat relié par le nom ou sans recette lue : la liste de la fiche.
export function allergenesDeFicheSalle(fiche, plats, recettes) {
  const propres = fiche?.allergenes || [];
  const cle = nomCompare(fiche?.nom);
  const plat = cle ? (plats || []).find((p) => p && p.actif !== false && nomCompare(p.nom) === cle) : null;
  if (!plat) return propres;
  const parId = new Map((recettes || []).filter(Boolean).map((r) => [r.id, r]));
  const lues = (plat.recettes || []).map((pr) => parId.get(pr.recetteId)).filter(Boolean);
  if (!lues.length) return propres;
  return [...new Set([...lues.flatMap((r) => r.allergenesIds || []), ...propres])];
}

// Allergènes d'un plat : SOURCE UNIQUE de la vitrine de la carte et des
// documents pour le client (carte pour la table, tableau des allergènes).
// Les recettes passées sont les recettes actives, cachées comprises : cacher
// une préparation ne retire jamais un allergène d'un plat servi. Le calcul
// s'arrête aux recettes liées au plat (plat_recettes est une liste plate).
// Rend :
//   recettes  : les recettes actives trouvées pour le plat ;
//   valeurs   : l'union dédoublonnée de leurs allergenesIds, telle quelle ;
//   ids       : les valeurs du référentiel, dans son ordre ;
//   libres    : les valeurs hors référentiel, gardées telles quelles ;
//   sansFiche : aucune recette active trouvée (allergènes inconnus).
export function allergenesDuPlat(plat, recettesActives) {
  const parId = indexParId(recettesActives);
  const recettes = (plat?.recettes || []).map((pr) => parId.get(pr?.recetteId)).filter(Boolean);
  const valeurs = [...new Set(recettes.flatMap((r) => r.allergenesIds || []))];
  const { valides, inconnus } = partitionAllergenes(valeurs);
  return { recettes, valeurs, ids: sortAllergenes(valides), libres: inconnus, sansFiche: recettes.length === 0 };
}

// a commence par b, au mot près (« tarte aux pruneaux maison » commence par
// « tarte aux pruneaux », « tartelette » ne commence pas par « tarte »).
const commencePar = (a, b) => a.startsWith(b) && (a.length === b.length || /[^a-z0-9]/.test(a[b.length]));

// Plats à écrire sous une fiche (« Plat : … ») : on tait celui qui porte le
// nom de la fiche ou qui le prolonge, la ligne ne ferait que répéter le
// titre. Restent ceux qui apprennent quelque chose : le beurre blanc sert
// dans « Filet de féra, beurre blanc ».
export function platsAEcrire(recette, plats) {
  const nom = nomCompare(recette?.nom);
  if (!nom) return plats || [];
  return (plats || []).filter((p) => {
    const n = nomCompare(p?.nom);
    return !n || !(commencePar(n, nom) || commencePar(nom, n));
  });
}

// Ordre des préparations de base entre elles, celui où la cuisine les prépare ;
// une autre catégorie passe après, dans l'ordre du service.
const ORDRE_BASES = ['fond', 'base', 'sauce', 'preparation', 'garniture'];
export const rangPreparation = (categorie) => {
  if (!estCategorieTechnique(categorie)) return ORDRE_BASES.length + platCatRank(categorie);
  const c = normalizeSearch(categorie).trim();
  return ORDRE_BASES.findIndex((b) => c.startsWith(b));
};

// Sections de la bibliothèque : les fiches servies par catégorie, dans l'ordre
// de service, puis les préparations de base (fonds, sauces, garnitures), une
// section chacune : les titres se rangent en colonnes, ils ne coûtent plus une
// rangée, et une sauce se cherche sous « Sauces ».
export function sectionsDeFiches(fiches) {
  const servies = [];
  const techniques = [];
  (fiches || []).forEach((r) => (estCategorieTechnique(r?.categorie) ? techniques : servies).push(r));
  return [
    ...grouperParCategorie(servies),
    ...grouperParCategorie(techniques).sort((a, b) => rangPreparation(a[0]) - rangPreparation(b[0]) || a[0].localeCompare(b[0], 'fr')),
  ];
}

// Plats actifs à compléter : sans fiche visible (raison « sansFiche »), ou
// avec fiche mais sur aucune carte (raison « horsCarte »).
export function platsACompleter(plats, recettesVisibles) {
  const parId = indexParId(recettesVisibles);
  return (plats || [])
    .filter((p) => p && p.actif !== false)
    .map((plat) => {
      if (recettesOuvrablesDuPlat(plat, parId).length === 0) return { plat, raison: 'sansFiche' };
      if ((plat.carteIds || []).length === 0) return { plat, raison: 'horsCarte' };
      return null;
    })
    .filter(Boolean);
}
