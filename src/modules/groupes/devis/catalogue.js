import { nouvelId } from '../facturation/calculs.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { NUMERO_COMPLEMENTS, TYPES_GROUPE, libelleGroupe } from '../typesGroupe.js';
import { FAMILLES, FAMILLE_DEFAUT, libelleFamille } from './referentiel.js';
import { tauxEnVigueur } from './tauxTva.js';
import {
  ajouterBloc, ajouterLigne, blocsAuMode, composantVide, ligneAuMode, ligneVide, mettreAJourTaux, nettoyer, normaliser, valeurConvives,
} from './gestes.js';

// ═══════════════════════════════════════════════════════════════════════════
// Le catalogue de l'établissement au devis (lot 4b, D9 à D11) : fonctions
// pures, sans React, sans réseau.
//
// Un référentiel ne change jamais un devis : une prestation ou un modèle est
// copié dans le contenu au moment de l'ajout, avec `source` pour information,
// et n'est jamais relu (plan 2.1).
//
// Catégories : un bloc porte l'id d'une catégorie de l'établissement ; un
// établissement sans catégorie, et les blocs enregistrés avant le lot, gardent
// un id de famille (FAMILLES). Rien n'est déduit d'un nom.
// ═══════════════════════════════════════════════════════════════════════════

const GENRES_SANS_TVA = new Set(['taxe', 'debours']);
const liste = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);

export const categorieDe = (categories, id) => (id ? liste(categories).find((c) => c.id === id) || null : null);

// Nom affiché de la catégorie d'un bloc : celle de l'établissement, sinon la
// famille (blocs d'avant le lot, établissement sans catégorie).
export function libelleCategorie(id, categories) {
  const c = categorieDe(categories, id);
  return c ? c.nom : libelleFamille(id);
}

// Famille d'un bloc, qui découle de sa catégorie.
export function familleDuBloc(id, categories) {
  const c = categorieDe(categories, id);
  if (c) return c.famille || FAMILLE_DEFAUT;
  return FAMILLES.some((f) => f.id === id) ? id : FAMILLE_DEFAUT;
}

// Les catégories qu'un bloc peut prendre : les actives, par ordre, plus celle
// qu'il porte déjà si elle a été désactivée depuis.
export function categoriesAuChoix(categories, actuelle = null) {
  return liste(categories)
    .filter((c) => c.actif || c.id === actuelle)
    .sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || String(a.nom).localeCompare(String(b.nom), 'fr'));
}

// Code de TVA d'une ligne neuve : celui de sa prestation, sinon le défaut de
// sa catégorie, sinon rien (« TVA à choisir »). Jamais de code deviné.
export const codeTvaDe = (prestation, categorie) => prestation?.tvaCode || categorie?.tvaCodeDefaut || null;

// Code et taux figés à la date (règle du lot 1) ; un code sans taux à cette
// date reste posé, sans taux, et l'écran le dit « à choisir ».
function tvaFigee(code, { taux, date }) {
  if (!code) return { tvaCode: null, tvaTaux: null };
  const t = tauxEnVigueur(taux, code, date);
  return { tvaCode: code, tvaTaux: t ? Number(t.taux) : null };
}

/**
 * Ligne copiée d'une prestation du catalogue.
 * @param {object} prestation  format camelCase du service (devisCatalogue.js)
 * @param {{ categories?: object[], convives?: object, taux?: object[], date?: string }} ctx
 */
export function ligneDepuisPrestation(prestation, { categories = [], convives = {}, taux = [], date = null } = {}) {
  const p = prestation || {};
  const genre = GENRES_SANS_TVA.has(p.genre) ? p.genre : 'prestation';
  const lien = p.quantiteLien || null;
  const categorie = categorieDe(categories, p.categorieId);
  // Une taxe ou un débours ne porte jamais de TVA (même forme que choisirTaux).
  const tva = genre === 'prestation' ? tvaFigee(codeTvaDe(p, categorie), { taux, date }) : { tvaCode: null, tvaTaux: 0 };
  const prix = Number(p.prixIndicatif);
  return {
    genre,
    libelle: String(p.nom || ''),
    detail: String(p.description || ''),
    quantite: valeurConvives(convives, lien) ?? 1,
    quantiteLien: lien,
    unite: p.unite || null,
    prixUnitaire: p.prixIndicatif === null || p.prixIndicatif === undefined || !Number.isFinite(prix) ? 0 : prix,
    categorieId: p.categorieId || null,
    ...tva,
    source: { catalogueId: p.id || null },
  };
}

// Bloc d'arrivée d'une prestation : le dernier bloc de lignes de sa catégorie,
// sinon le dernier bloc de lignes de sa famille (blocs d'avant le lot, bloc
// de départ d'un devis neuf), sinon null (un bloc de la catégorie naîtra).
export function blocDArrivee(contenu, categorieId, categories = []) {
  const deLignes = liste(contenu?.blocs).filter((b) => b.type === 'lignes');
  if (!categorieId) return deLignes.at(-1)?.id || null;
  const exact = deLignes.filter((b) => b.categorieId === categorieId).at(-1);
  if (exact) return exact.id;
  const c = categorieDe(categories, categorieId);
  const parFamille = c ? deLignes.filter((b) => b.categorieId === c.famille).at(-1) : null;
  return parFamille ? parFamille.id : null;
}

// Ajoute une prestation au devis, dans son bloc d'arrivée ou dans un bloc neuf
// de sa catégorie. Le prix indicatif est TTC : dans un devis en prix HT, il
// est converti au taux de la ligne, ou marqué prixEn tant que le taux est à
// choisir (gestes.js, ligneAuMode). Rend { contenu, id, blocId, blocNe }.
export function ajouterPrestation(contenu, prestation, ctx = {}) {
  const mode = contenu?.prixMode === 'ht' ? 'ht' : 'ttc';
  const partiel = ligneAuMode(ligneDepuisPrestation(prestation, { ...ctx, convives: contenu?.convives }), 'ttc', mode, ctx);
  let base = contenu;
  let blocId = blocDArrivee(base, prestation?.categorieId, ctx.categories);
  let blocNe = null;
  if (!blocId && prestation?.categorieId) {
    const c = categorieDe(ctx.categories, prestation.categorieId);
    const r = ajouterBloc(base, { titre: c?.nom || '', categorieId: prestation.categorieId });
    base = r.contenu;
    blocId = r.id;
    blocNe = r.id;
  }
  const r = ajouterLigne(base, blocId, partiel);
  return { contenu: r.contenu, id: r.id, blocId: blocId || r.contenu.blocs.filter((b) => b.type === 'lignes').at(-1)?.id || null, blocNe };
}

// Champs de TVA d'une ligne libre ajoutée à un bloc : le défaut de la
// catégorie du bloc, s'il est posé ; sinon aucun (« TVA à choisir »).
export function tvaDuBloc(contenu, blocId, { categories = [], taux = [], date = null } = {}) {
  const bloc = liste(contenu?.blocs).find((b) => b.id === blocId) || liste(contenu?.blocs).filter((b) => b.type === 'lignes').at(-1);
  const c = categorieDe(categories, bloc?.categorieId);
  return c?.tvaCodeDefaut ? tvaFigee(c.tvaCodeDefaut, { taux, date }) : {};
}

// Ligne libre (« Créer « texte » en ligne libre »), au dernier bloc de lignes.
export function ajouterLigneLibre(contenu, texte, ctx = {}) {
  const deLignes = liste(contenu?.blocs).filter((b) => b.type === 'lignes');
  const blocId = deLignes.at(-1)?.id || null;
  return ajouterLigne(contenu, blocId, { libelle: String(texte || '').trim(), ...tvaDuBloc(contenu, blocId, ctx) });
}

// ── Modèles de devis (D11) ───────────────────────────────────────────────────
// Un devis est vide quand il n'a ni menu, ni ligne remplie, ni forfait qui
// porte un prix ou un composant.
const forfaitVide = (b) => (b.prix?.montant === null || b.prix?.montant === undefined || b.prix?.montant === '')
  && liste(b.composants).every(composantVide);
export function devisVide(contenu) {
  return liste(contenu?.blocs).every((b) => b.type !== 'menu' && (b.type !== 'forfait' || forfaitVide(b)) && liste(b.lignes).every(ligneVide));
}

const sansNote = (o) => {
  if (!o || typeof o !== 'object') return o;
  const { noteInterne, ...reste } = o;
  return reste;
};

// Contenu d'un modèle : blocs et prix gardés ; ni client, ni dates, ni
// convives, ni notes internes (seuls ces champs du contenu sont repris).
export function contenuDeModele(contenu) {
  const propre = nettoyer(contenu || {});
  return {
    v: 2,
    prixMode: propre.prixMode || 'ttc',
    blocs: propre.blocs.map((b) => (b.type === 'lignes'
      ? { ...sansNote(b), lignes: liste(b.lignes).map(sansNote) }
      : sansNote(b))),
    remiseGlobale: propre.remiseGlobale || null,
  };
}

// Les blocs d'un modèle, avec des ids neufs : un modèle appliqué deux fois
// ne double aucun id.
function blocsDuModele(modele) {
  const nouvelIdBloc = () => nouvelId().replace(/^l-/, 'b-');
  return liste(modele?.contenu?.blocs)
    .filter((b) => typeof b === 'object')
    .map((b) => {
      const copie = JSON.parse(JSON.stringify(b));
      if (copie.type === 'lignes') copie.lignes = liste(copie.lignes).map((l) => ({ ...l, id: nouvelId() }));
      return { ...copie, id: nouvelIdBloc(), source: { ...(copie.source || {}), modeleId: modele.id || null } };
    });
}

/**
 * Applique un modèle : sur un devis vide, il le remplit (blocs, mode de prix,
 * remise) ; sur un devis rempli, ses blocs s'ajoutent à la suite, leurs prix
 * convertis au mode du devis s'il diffère (lot 6, blocsAuMode). Les taux
 * figés sont remis à la date du devis quand la liste des taux est donnée.
 * Rend { contenu, ids, remplace }.
 */
export function appliquerModele(contenu, modele, { taux = null, date = null } = {}) {
  const blocs = blocsDuModele(modele);
  const remplace = devisVide(contenu);
  const m = modele?.contenu || {};
  const modeDevis = contenu?.prixMode === 'ht' ? 'ht' : 'ttc';
  const modeModele = m.prixMode === 'ht' || m.prixMode === 'ttc' ? m.prixMode : null;
  let suivant = normaliser(remplace
    ? { ...contenu, blocs, prixMode: modeModele || contenu?.prixMode, remiseGlobale: m.remiseGlobale || null }
    : { ...contenu, blocs: [...liste(contenu?.blocs), ...blocsAuMode(blocs, modeModele || modeDevis, modeDevis, { taux: taux || [], date })] });
  if (Array.isArray(taux) && taux.length) suivant = mettreAJourTaux(suivant, { taux, date }).contenu;
  return { contenu: suivant, ids: blocs.map((b) => b.id), remplace };
}

// Modèles proposés pour un type de groupe : actifs, du type ou pour tous.
export const modelesDuType = (modeles, typeGroupe) => liste(modeles)
  .filter((m) => m.actif && (!m.typeGroupe || m.typeGroupe === typeGroupe));

// ── Recherche du champ « Ajouter » (D10) ─────────────────────────────────────
const ordreType = (t) => {
  const i = TYPES_GROUPE.findIndex((x) => x.id === t);
  return i < 0 ? TYPES_GROUPE.length : i;
};

/**
 * Résultats groupés du champ Ajouter : Catalogue, Menus, Modèles.
 * Requête vide : tout le catalogue actif, les menus et modèles du type du
 * devis. Requête posée : recherche par mots (makeSearchMatcher) partout.
 * Rend { catalogue, menus, modeles } (objets d'origine).
 */
export function resultatsAjout(requete, { prestations = [], categories = [], menus = [], modeles = [], typeGroupe = null } = {}) {
  const match = makeSearchMatcher(requete);
  const cats = new Map(liste(categories).map((c) => [c.id, c]));
  const rangCat = (p) => {
    const c = cats.get(p.categorieId);
    return c ? (c.ordre || 0) : Number.MAX_SAFE_INTEGER;
  };
  const catalogue = liste(prestations)
    .filter((p) => p.actif && (!p.categorieId || cats.get(p.categorieId)?.actif !== false))
    .filter((p) => match(p.nom, p.description, cats.get(p.categorieId)?.nom))
    .sort((a, b) => rangCat(a) - rangCat(b) || (a.ordre || 0) - (b.ordre || 0) || String(a.nom).localeCompare(String(b.nom), 'fr'));
  const menusTrouves = liste(menus)
    .filter((m) => m.numero !== NUMERO_COMPLEMENTS)
    .filter((m) => (match.active
      ? match(m.nom, libelleGroupe(m.typeGroupe, m.numero), liste(m.lignes).map((l) => l.libelle))
      : m.typeGroupe === typeGroupe))
    .sort((a, b) => (a.typeGroupe === typeGroupe ? 0 : 1) - (b.typeGroupe === typeGroupe ? 0 : 1)
      || ordreType(a.typeGroupe) - ordreType(b.typeGroupe) || a.numero - b.numero);
  const modelesTrouves = (match.active ? liste(modeles).filter((m) => m.actif && match(m.nom)) : modelesDuType(modeles, typeGroupe))
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'));
  return { catalogue, menus: menusTrouves, modeles: modelesTrouves };
}
