import { grouperParCategorie, libelleCategorie } from '../modules/moduleConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Menu rangé par l'établissement ou par la personne (02.12.2026).
//
// Une configuration, la même pour les deux :
//   { v: 2, categories: [{ id, label, icone, modules: [ids] }] }
// Le menu de l'établissement vit dans reglages_maison.menu (écrit par
// consultant et patron), le menu personnel dans user_settings
// (clé menu_perso:<etablissement_id>). Le plus proche l'emporte : menu de la
// personne, sinon celui de l'établissement, sinon les catégories du code
// (moduleConfig, CATEGORIES_MENU) dans l'ancien ordre global.
//
// Une configuration ne masque jamais un module : seuls les droits masquent.
// Un module qu'elle ne nomme pas (module ajouté au code depuis, caché à qui a
// rangé, activé depuis dans l'établissement) va dans sa catégorie d'origine ;
// si celle-ci a été supprimée, elle revient en fin de menu avec lui.
//
// Fonctions pures : testées par menuConfig.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const MAX_CATEGORIES = 12;
export const MAX_NOM_CATEGORIE = 40;
const MAX_ID = 40;

export function nettoyerNom(valeur) {
  return String(valeur || '').trim().replace(/\s+/g, ' ').slice(0, MAX_NOM_CATEGORIE);
}

export function nouvelIdCategorie() {
  return `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Lecture prudente d'une configuration venue de la base ou du poste : rien
// d'illisible ne passe. Rend null quand il n'y a rien à appliquer (valeur
// absente, objet vide, aucune catégorie lisible) : le menu d'en dessous vaut.
export function lireConfig(valeur) {
  let brut = valeur;
  if (typeof brut === 'string') {
    try { brut = JSON.parse(brut); } catch { return null; }
  }
  if (!brut || typeof brut !== 'object' || !Array.isArray(brut.categories)) return null;
  const ids = new Set();
  const modulesVus = new Set();
  const categories = [];
  for (const c of brut.categories) {
    if (categories.length >= MAX_CATEGORIES) break;
    if (!c || typeof c !== 'object') continue;
    const id = typeof c.id === 'string' ? c.id.trim().slice(0, MAX_ID) : '';
    const label = nettoyerNom(c.label);
    if (!id || !label || ids.has(id)) continue;
    ids.add(id);
    const modules = [];
    (Array.isArray(c.modules) ? c.modules : []).forEach((m) => {
      if (typeof m !== 'string' || !m || modulesVus.has(m)) return;
      modulesVus.add(m);
      modules.push(m);
    });
    categories.push({ id, label, icone: typeof c.icone === 'string' && c.icone ? c.icone : null, modules });
  }
  return categories.length ? { v: 2, categories } : null;
}

// Range des modules déjà filtrés et ordonnés selon une configuration.
// Rend { tete, categories: [{ id, label, icone, items }] }, comme
// grouperParCategorie : les menus de la coque n'y voient pas de différence.
// Chaque module porte alors la catégorie où il est rangé (`categorie`) ; sa
// catégorie du code reste dans `categorieOrigine`.
export function construireMenu(modulesVisibles, config, { telephone = false } = {}) {
  let items = modulesVisibles;
  const caisse = telephone && modulesVisibles.find(item => item.id === 'caisse');
  if (caisse) {
    items = modulesVisibles.filter(item => item !== caisse);
    const apresTableau = items.findIndex(item => item.id === 'dashboard') + 1;
    items.splice(apresTableau, 0, { ...caisse, categorie: null, categorieOrigine: caisse.categorie });
  }
  const lue = lireConfig(config);
  if (!lue) {
    const { tete, categories } = grouperParCategorie(items);
    return {
      tete,
      categories: categories.map((c) => ({
        id: c.id, label: c.label, icone: null, items: c.items.map((item) => ({ ...item, categorieOrigine: item.categorie })),
      })),
    };
  }
  const tete = items.filter((item) => !item.categorie);
  const parId = new Map(items.filter((item) => item.categorie).map((item) => [item.id, item]));
  const ranges = new Set();
  const categories = lue.categories.map((c) => ({ id: c.id, label: c.label, icone: c.icone, items: [] }));
  const placer = (categorie, item, at = categorie.items.length) => {
    categorie.items.splice(at, 0, { ...item, categorie: categorie.id, categorieOrigine: item.categorie });
    ranges.add(item.id);
  };
  lue.categories.forEach((c, index) => {
    c.modules.forEach((id) => {
      const item = parId.get(id);
      if (item && !ranges.has(id)) placer(categories[index], item);
    });
  });
  // Modules que la configuration ne nomme pas, dans l'ordre reçu.
  items.forEach((item) => {
    if (!item.categorie || ranges.has(item.id)) return;
    // Entrée rattachée à un module (rattacheA) : juste après lui.
    if (item.rattacheA && ranges.has(item.rattacheA)) {
      const cat = categories.find((c) => c.items.some((i) => i.id === item.rattacheA));
      const at = cat.items.findIndex((i) => i.id === item.rattacheA);
      placer(cat, item, at + 1);
      return;
    }
    let cat = categories.find((c) => c.id === item.categorie);
    if (!cat) {
      cat = { id: item.categorie, label: libelleCategorie(item.categorie) || 'Autres', icone: null, items: [] };
      categories.push(cat);
    }
    placer(cat, item);
  });
  return { tete, categories: categories.filter((c) => c.items.length > 0) };
}

// Le menu aplati dans l'ordre affiché (raccourcis Alt + chiffre, palette,
// barre de la tablette).
export function aplatirMenu(menu) {
  return [...menu.tete, ...menu.categories.flatMap((c) => c.items)];
}

// Catégorie du menu où se trouve une page (null : tableau de bord, pages
// hors menu). Le pointage est une page du planning.
const PAGES_DU_MODULE = { pointage: 'planning' };
export function categorieDuMenu(menu, page) {
  const id = PAGES_DU_MODULE[page] || page;
  return menu.categories.find((c) => c.items.some((item) => item.id === id || item.pages?.includes(id)))?.id || null;
}

// État de départ de l'éditeur : les catégories du menu en vigueur qui ont un
// module montré à l'éditeur, avec ces modules.
export function groupesDepuisMenu(menu) {
  return menu.categories.map((c) => ({ id: c.id, label: c.label, icone: c.icone || null, ids: c.items.map((i) => i.id) }));
}

// Configuration à écrire depuis l'éditeur.
//   groupes   : [{ id, label, icone, ids }] tels que rangés à l'écran ;
//   menuAvant : le menu complet d'avant (tous les modules de la portée, même
//               ceux que l'éditeur ne montre pas), construireMenu ;
//   montres   : ids montrés dans l'éditeur ;
//   fusions   : { idSupprimé: idQuiARepris } des catégories supprimées.
// Un module que l'éditeur ne montrait pas garde sa catégorie (ou celle qui
// l'a reprise), en fin de catégorie. Une catégorie sans aucun module n'est
// pas gardée.
export function configDepuisEdition(groupes, { menuAvant = null, montres = null, fusions = {} } = {}) {
  const categories = groupes.map((g) => ({
    id: g.id, label: nettoyerNom(g.label), icone: g.icone || null, modules: [...g.ids],
  }));
  if (menuAvant && montres) {
    const presente = (id) => categories.some((c) => c.id === id);
    menuAvant.categories.forEach((c) => {
      c.items.forEach((item) => {
        if (montres.has(item.id)) return;
        let cible = c.id;
        for (let garde = 0; !presente(cible) && fusions[cible] && garde < 50; garde += 1) cible = fusions[cible];
        const cat = categories.find((x) => x.id === cible);
        if (cat && !cat.modules.includes(item.id)) cat.modules.push(item.id);
      });
    });
  }
  return { v: 2, categories: categories.filter((c) => c.label && c.modules.length > 0) };
}
