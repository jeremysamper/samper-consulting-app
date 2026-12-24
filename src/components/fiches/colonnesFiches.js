// ─────────────────────────────────────────────────────────────
// Rangement des fiches en colonnes, comme sur une carte de restaurant
// (Cartes & Recettes, bibliothèque, Fiches salle).
//
// Util pur (ni React ni DOM), testé par colonnesFiches.test.mjs : combien de
// colonnes tiennent dans la place donnée, quelle catégorie va dans quelle
// colonne, quelle fiche d'un plat est la sienne, lesquelles sont ses
// sous-recettes.
//
// La répartition est calculée une fois pour la largeur, jamais laissée aux
// colonnes CSS : elles se rééquilibrent au moindre changement, un plat
// changerait de colonne sous le doigt.
// ─────────────────────────────────────────────────────────────
import { normalizeSearch } from '../../utils/searchText.js';
import { categorieDuPlat } from '../../utils/categoriesPlat.js';
import { estCategorieTechnique, rangPreparation, recettesOuvrablesDuPlat } from './rangementFiches.js';

const LARGEUR_PISTE = 270;
const PISTES_MAX = 4;

export const nombreDePistes = (largeur) => Math.max(1, Math.min(PISTES_MAX, Math.floor((Number(largeur) || 0) / LARGEUR_PISTE)));

// Hauteur prise par un titre de catégorie, espace compris.
const TITRE = 60;
// Au-delà, les catégories se suivent en bandeaux de toute la largeur : dans
// une colonne si haute, il faudrait remonter la page pour lire la suivante.
export const HAUTEUR_BANDEAUX = 2600;

// Coupe une suite en k morceaux qui se suivent, le plus haut étant le plus
// bas possible (recherche de la plus petite hauteur qui tient en k morceaux).
export function couper(items, k, hauteur) {
  const liste = items || [];
  if (k <= 1 || liste.length <= 1) return [liste];
  const h = liste.map(hauteur);
  const enMorceaux = (max) => {
    const parts = [[]];
    let somme = 0;
    liste.forEach((it, i) => {
      if (parts[parts.length - 1].length && somme + h[i] > max) { parts.push([]); somme = 0; }
      parts[parts.length - 1].push(it);
      somme += h[i];
    });
    return parts;
  };
  let bas = Math.max(...h);
  let haut = h.reduce((a, b) => a + b, 0);
  while (haut - bas > 1) {
    const milieu = (bas + haut) / 2;
    if (enMorceaux(milieu).length <= k) haut = milieu; else bas = milieu;
  }
  return enMorceaux(enMorceaux(bas).length <= k ? bas : haut);
}

const hautDe = (items, hauteur) => items.reduce((s, it) => s + hauteur(it), 0);

// Un panneau : une ou plusieurs catégories dans une colonne, ou une seule
// catégorie coupée en plusieurs colonnes.
const panneau = (groupes, pistes, hauteur) => ({
  pistes,
  groupes: groupes.map(([titre, items]) => ({ titre, items, colonnes: couper(items, pistes, hauteur) })),
});

const hautPanneau = (groupes, pistes, hauteur) => (pistes > 1
  ? TITRE + Math.max(...couper(groupes[0][1], pistes, hauteur).map((c) => hautDe(c, hauteur)))
  : groupes.reduce((s, [, items]) => s + TITRE + hautDe(items, hauteur), 0));

// Range les catégories ([[titre, items], …], dans l'ordre du service) sur
// `pistes` colonnes. Rend { mode: 'colonnes', panneaux } ou, quand la plus
// haute colonne serait trop longue, { mode: 'bandeaux', panneaux } avec une
// catégorie par bandeau. Aucune fiche ne se perd, aucune ne se répète.
export function rangerColonnes(groupes, pistes, hauteur) {
  const g = (groupes || []).filter(([, items]) => items?.length);
  if (!g.length) return { mode: 'colonnes', panneaux: [] };
  const n = Math.max(1, pistes || 1);
  if (n === 1) return { mode: 'colonnes', panneaux: [panneau(g, 1, hauteur)] };

  let choix;
  if (n === 2 && g.length > 1 && g.length <= 12) {
    // Deux colonnes : la première catégorie ouvre la gauche, les autres se
    // posent où elles équilibrent, chacune entière et dans l'ordre.
    let mieux = null;
    for (let masque = 1; masque < 2 ** (g.length - 1); masque += 1) {
      const gauche = g.filter((_, i) => i === 0 || !((masque >> (i - 1)) & 1));
      const droite = g.filter((_, i) => i > 0 && ((masque >> (i - 1)) & 1));
      const haut = Math.max(hautPanneau(gauche, 1, hauteur), hautPanneau(droite, 1, hauteur));
      if (!mieux || haut < mieux.haut - 1) mieux = { haut, parts: [[gauche, 1], [droite, 1]] };
    }
    choix = mieux;
  } else {
    // Au-delà : des catégories qui se suivent, une grande prenant plusieurs
    // colonnes à elle seule.
    const memo = new Map();
    const meilleur = (i, reste) => {
      if (i === g.length) return { haut: 0, parts: [] };
      if (reste === 0) return null;
      const cle = `${i}-${reste}`;
      if (memo.has(cle)) return memo.get(cle);
      let mieux = null;
      const essayer = (cats, k) => {
        const suite = meilleur(i + cats.length, reste - k);
        if (!suite) return;
        const haut = Math.max(hautPanneau(cats, k, hauteur), suite.haut);
        if (!mieux || haut < mieux.haut - 1) mieux = { haut, parts: [[cats, k], ...suite.parts] };
      };
      for (let j = i + 1; j <= g.length; j += 1) essayer(g.slice(i, j), 1);
      for (let k = 2; k <= reste && k <= g[i][1].length; k += 1) essayer([g[i]], k);
      memo.set(cle, mieux);
      return mieux;
    };
    choix = meilleur(0, n);
  }
  if (choix.haut > HAUTEUR_BANDEAUX) return { mode: 'bandeaux', panneaux: g.map((x) => panneau([x], 1, hauteur)) };
  return { mode: 'colonnes', panneaux: choix.parts.map(([cats, k]) => panneau(cats, k, hauteur)) };
}

// ── La fiche d'un plat et ses sous-recettes ─────────────────────────────────

const nomSimple = (s) => normalizeSearch(s).replace(/\s+/g, ' ').trim();
const commencePar = (a, b) => a.startsWith(b) && (a.length === b.length || /[^a-z0-9]/.test(a[b.length]));

// Fiches ouvrables d'un plat, séparées : la sienne (celle qui porte son nom,
// sinon celle marquée principale, sinon celle dont le nom prolonge le sien
// ou l'inverse), puis ses sous-recettes dans l'ordre de composition. Un plat
// à une seule fiche : c'est la sienne, quel que soit son nom, sauf si c'est
// une préparation (une sauce seule reste écrite sous le plat, par son nom).
export function fichesDuPlat(plat, recettesVisibles) {
  const ouvrables = recettesOuvrablesDuPlat(plat, recettesVisibles);
  const nom = nomSimple(plat?.nom);
  const roles = new Map((plat?.recettes || []).map((pr) => [pr.recetteId, pr.role]));
  const voisine = (r) => { const n = nomSimple(r.nom); return Boolean(n && nom) && (commencePar(n, nom) || commencePar(nom, n)); };
  const sienne = ouvrables.find((r) => nomSimple(r.nom) === nom)
    || ouvrables.find((r) => roles.get(r.id) === 'principal')
    || ouvrables.find(voisine)
    || (ouvrables.length === 1 && !estCategorieTechnique(ouvrables[0].categorie) ? ouvrables[0] : null);
  return { sienne, sousRecettes: ouvrables.filter((r) => r !== sienne) };
}

// Toutes les sous-recettes d'une carte, une fois chacune, rangées par
// catégorie : [[categorie, [{ recette, plats }]], …], les plats dans l'ordre
// reçu, les recettes par nom. Les préparations de base d'abord.
export function sousRecettesDeLaCarte(plats, recettesVisibles) {
  const vues = new Map();
  (plats || []).forEach((plat) => {
    fichesDuPlat(plat, recettesVisibles).sousRecettes.forEach((recette) => {
      if (!vues.has(recette.id)) vues.set(recette.id, { recette, plats: [] });
      vues.get(recette.id).plats.push(plat);
    });
  });
  const parCategorie = new Map();
  vues.forEach((ligne) => {
    const c = categorieDuPlat(ligne.recette);
    if (!parCategorie.has(c)) parCategorie.set(c, []);
    parCategorie.get(c).push(ligne);
  });
  return [...parCategorie.entries()]
    .map(([c, lignes]) => [c, lignes.sort((a, b) => String(a.recette.nom || '').localeCompare(String(b.recette.nom || ''), 'fr'))])
    .sort((a, b) => rangPreparation(a[0]) - rangPreparation(b[0]) || a[0].localeCompare(b[0], 'fr'));
}
