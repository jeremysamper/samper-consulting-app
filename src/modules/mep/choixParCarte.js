import { fichesDuPlat } from '../../components/fiches/colonnesFiches.js';
import { sectionsDeFiches } from '../../components/fiches/rangementFiches.js';
import { grouperParCategorie } from '../../utils/categoriesPlat.js';
import { makeSearchMatcher, normalizeSearch } from '../../utils/searchText.js';

// ─────────────────────────────────────────────────────────────────────────────
// Remplir une liste de mise en place depuis une carte, sans React ni Supabase
// (testé par choixParCarte.test.mjs) : quelles cartes proposer, ce que chaque
// plat donne à toucher, ce qu'un toucher change, quelle liste se remplit.
//
//   préparation : { cle, nom, recetteId, congelable }     ce qui se touche
//   bloc        : { id, nom, categorie, carteIds, tete, suite }
//                 un plat : sa fiche (son nom seul s'il n'en a pas), puis ses
//                 sous-recettes
//   ligne       : une ligne de mep_items (mapMepItemFromDB)
//   changement  : { id, apres }, apres null : la ligne s'efface
// ─────────────────────────────────────────────────────────────────────────────

// Le choix « Autres recettes », à la suite des cartes.
export const AUTRES = 'autres';

const nomCompare = (s) => normalizeSearch(s).replace(/\s+/g, ' ').trim();

// ── Ce qui se touche ─────────────────────────────────────────────────────────

export const cleDe = (ligne) => (ligne.recetteId ? `r:${ligne.recetteId}` : `n:${nomCompare(ligne.label)}`);

// Une recette qui ne dit pas si elle se congèle est urgente : on n'annonce
// jamais d'office qu'une préparation peut se congeler.
export const preparationDe = (recette) => ({ cle: `r:${recette.id}`, nom: recette.nom, recetteId: recette.id, congelable: recette.congelable ?? false });

// Un nom écrit à la main : la recette de la maison qui le porte, sinon le nom seul.
export function preparationEcrite(nom, recettes = []) {
  const propre = String(nom || '').trim();
  const cle = nomCompare(propre);
  if (!cle) return null;
  const recette = recettes.find((r) => nomCompare(r.nom) === cle);
  return recette ? preparationDe(recette) : { cle: `n:${cle}`, nom: propre, recetteId: null, congelable: false };
}

const blocDeRecette = (recette) => ({ id: recette.id, nom: recette.nom, categorie: recette.categorie, carteIds: [], tete: preparationDe(recette), suite: [] });
const aUneRecette = (bloc) => Boolean(bloc.tete.recetteId) || bloc.suite.length > 0;

// Les plats servis, chacun avec ce qu'il y a à préparer. Les recettes cachées en
// font partie : Cartes & Recettes le promet à qui les cache.
export function blocsDesPlats(plats, recettes) {
  const parId = new Map((recettes || []).map((r) => [r.id, r]));
  return (plats || []).filter((p) => p.actif !== false && nomCompare(p.nom)).map((p) => {
    const { sienne, sousRecettes } = fichesDuPlat(p, parId);
    return {
      id: p.id, nom: p.nom, categorie: p.categorie, carteIds: p.carteIds || [],
      tete: sienne ? preparationDe(sienne) : { cle: `n:${nomCompare(p.nom)}`, nom: p.nom, recetteId: null, congelable: false },
      suite: sousRecettes.map(preparationDe),
    };
  });
}

// ── Les cartes ───────────────────────────────────────────────────────────────

// D'une carte de boissons, seulement ce qui se prépare : un vin ne se met pas
// en place.
const blocsDeLaCarte = (blocs, carte) => blocs.filter((b) => b.carteIds.includes(carte.id) && (carte.genre !== 'boissons' || aUneRecette(b)));

// Les cartes où il y a quelque chose à toucher.
export const cartesAChoisir = (cartes, blocs) => (cartes || []).filter((c) => blocsDeLaCarte(blocs, c).length > 0);

// [[catégorie, blocs]], dans l'ordre du service.
export const sectionsDeCarte = (blocs, carte) => grouperParCategorie(blocsDeLaCarte(blocs, carte));

// Les recettes qu'aucune carte ne montre : reliées à aucun plat servi, ou à un
// plat sans carte.
export function sectionsHorsCarte(recettes, blocs) {
  const vues = new Set(blocs.filter((b) => b.carteIds.length).flatMap((b) => [b.tete, ...b.suite]).map((p) => p.cle));
  return sectionsDeFiches((recettes || []).filter((r) => !vues.has(`r:${r.id}`))).map(([titre, fiches]) => [titre, fiches.map(blocDeRecette)]);
}

// Recherche dans toute la maison : les plats des cartes visibles, avec leurs
// préparations, puis les autres recettes qui portent ces mots.
export function chercher(texte, blocs, recettes, idsCartes) {
  const va = makeSearchMatcher(texte);
  const noms = new Set();
  const plats = blocs.filter((b) => {
    const cle = `${nomCompare(b.nom)}|${b.tete.cle}`;
    if (noms.has(cle) || !b.carteIds.some((id) => idsCartes.has(id)) || !va(b.nom)) return false;
    return noms.add(cle);
  });
  const vues = new Set(plats.flatMap((b) => [b.tete, ...b.suite]).map((p) => p.cle));
  const seules = (recettes || []).filter((r) => va(r.nom) && !vues.has(`r:${r.id}`)).map(blocDeRecette);
  return [['Plats', plats], ['Recettes', seules]].filter(([, trouves]) => trouves.length);
}

// Toutes les préparations d'un écran, une fois chacune.
export function preparationsDe(sections) {
  const vues = new Map();
  sections.forEach(([, blocs]) => blocs.forEach((b) => [b.tete, ...b.suite].forEach((p) => { if (!vues.has(p.cle)) vues.set(p.cle, p); })));
  return [...vues.values()];
}

// ── Les lignes de la liste ───────────────────────────────────────────────────

// Ce qui est dans la liste et reste à faire : une préparation déjà faite se
// redemande.
export const dansLaListe = (lignes) => new Set(lignes.filter((l) => !l.fait).map(cleDe));

export function ajouter(lignes, listeId, preparations, nouvelId) {
  const dedans = dansLaListe(lignes);
  let ordre = lignes.reduce((m, l) => Math.max(m, l.ordre || 0), -1);
  return preparations.filter((p) => !dedans.has(p.cle) && dedans.add(p.cle)).map((p) => {
    const id = nouvelId();
    ordre += 1;
    return {
      id,
      apres: {
        id, listeId, recetteId: p.recetteId, label: p.nom, quantite: null, unite: null, congelable: p.congelable,
        fait: false, faitPar: null, faitAt: null, ordre, createdAt: null,
      },
    };
  });
}

// Un toucher met la préparation dans la liste, le suivant l'en retire.
export function toucher(lignes, listeId, preparation, nouvelId) {
  const siennes = lignes.filter((l) => !l.fait && cleDe(l) === preparation.cle);
  return siennes.length ? siennes.map((l) => ({ id: l.id, apres: null })) : ajouter(lignes, listeId, [preparation], nouvelId);
}

export function appliquer(lignes, changements) {
  const suite = new Map(lignes.map((l) => [l.id, l]));
  changements.forEach(({ id, apres }) => { if (apres) suite.set(id, apres); else suite.delete(id); });
  return [...suite.values()].sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
}

// Ce qui défait des changements. Une ligne retirée revient telle quelle, à
// recréer (createdAt null) : la base l'a peut-être déjà effacée.
export const defaire = (avant, changements) => changements.map(({ id, apres }) => {
  const ligne = avant.find((l) => l.id === id) || null;
  return { id, apres: ligne && !apres ? { ...ligne, createdAt: null } : ligne };
});

// « 2,5 » : la virgule vaut le point. null : rien d'écrit ; undefined : ce n'est
// pas une quantité.
export function lireQuantite(texte) {
  const t = String(texte ?? '').trim().replace(',', '.');
  if (!t) return null;
  return /^(\d{1,6}(\.\d{0,3})?|\.\d{1,3})$/.test(t) ? Number(t) : undefined;
}
export const ecrireQuantite = (q) => (q == null || q === '' ? '' : String(q).replace('.', ','));

// ── Les listes ───────────────────────────────────────────────────────────────

const jourDe = (liste) => (liste.dateService ? String(liste.dateService).slice(0, 10) : '');
const reste = (liste) => (liste.itemsCount || 0) > (liste.itemsFaits || 0);
const finie = (liste) => (liste.itemsCount || 0) > 0 && !reste(liste);
const parCreation = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));

export const listesDuJour = (listes, jour) => (listes || []).filter((l) => jourDe(l) === jour).sort(parCreation);

// La liste qui se remplit un jour donné : la dernière créée, d'abord parmi
// celles qui ne sont pas finies.
export function listeDuJour(listes, jour) {
  const siennes = listesDuJour(listes, jour);
  return siennes.filter((l) => !finie(l)).pop() || siennes.pop() || null;
}

// Dès 21 h, la mise en place que l'on note est celle du lendemain.
export const jourARemplir = (jour, demain, minutes) => (minutes >= 21 * 60 ? demain : jour);

// Les listes à remplir depuis une carte : aujourd'hui et demain. Un jour sans
// liste en propose une, que le premier ajout crée ; un jour à plusieurs listes
// les nomme, en morceaux que le traducteur lit un à un.
export function listesARemplir(listes, [jour, demain], provisoire) {
  return [[jour, "Aujourd'hui"], [demain, 'Demain']].flatMap(([date, mot]) => {
    const siennes = listesDuJour(listes, date);
    if (siennes.length > 1) return siennes.map((liste) => ({ id: liste.id, label: date === jour ? [liste.nom] : [mot, ', ', liste.nom], liste }));
    const liste = siennes[0] || provisoire(date);
    return [{ id: liste.id, label: [mot], liste }];
  });
}

// L'accueil montre ce qui sert : aujourd'hui et la suite, puis les listes sans
// date, puis celles de la semaine passée où il reste à faire. Le reste attend
// derrière « Listes passées », la plus récente d'abord.
export function rangerListes(listes, jour, ilYASeptJours) {
  const rang = (l) => { const d = jourDe(l); return !d ? 1 : d >= jour ? 0 : 2; };
  const enCours = (l) => rang(l) < 2 || (reste(l) && jourDe(l) >= ilYASeptJours);
  const parDate = (a, b) => rang(a) - rang(b)
    || (rang(a) === 2 ? jourDe(b).localeCompare(jourDe(a)) : jourDe(a).localeCompare(jourDe(b)))
    || parCreation(a, b);
  const rangees = [...(listes || [])].sort(parDate);
  return { enCours: rangees.filter(enCours), passees: rangees.filter((l) => !enCours(l)) };
}
