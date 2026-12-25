import { navItems, regrouperEntreesHotel } from '../modules/moduleConfig.js';
import { lireConfig } from './menuConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les quatre espaces de travail (22.12.2026) : Cuisine, Salle, Chambres,
// Administratif, toujours dans cet ordre. Chaque espace a son accueil et son
// menu ; un module partagé (le planning, les groupes, l'inventaire) vit dans
// plusieurs espaces à la fois et reste une seule page : un montage, un
// abonnement, un badge, une donnée.
//
// Quatre choses distinctes, jamais mêlées :
//   activation    etablissements.modules_actifs (isModuleActiveForEtab)
//   permission    droits de la personne (getPermissionsForRole, peutOuvrirPage)
//   emplacements  dans quels espaces un module se montre (ici)
//   ordre         le rangement de chaque espace, celui de la personne d'abord
// Les emplacements n'ouvrent aucun droit : ce fichier ne reçoit que des modules
// déjà filtrés et ne rend que ceux-là.
//
// Stockage, à côté de l'ancien menu (utils/menuConfig.js, v 2), jamais à sa place :
//   établissement  reglages_maison.menu.espaces = { v: 3, depart, liste, horsMenu }
//   personne       user_settings, clé espaces_perso:<etablissement_id>, même forme
// Partout depuis le 24.12.2026, sans réglage pour revenir au menu par
// catégories. Une clé `actif` d'avant est gardée et ne se lit plus ; l'ancien
// menu d'un établissement donne encore l'ordre de départ (appliquerMenuV2).
//
// Fonctions pures : testées par espaces.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const VERSION_ESPACES = 3;

export const ESPACES = [
  { id: 'cuisine', label: 'Cuisine' },
  { id: 'salle', label: 'Salle' },
  { id: 'chambres', label: 'Chambres' },
  { id: 'administratif', label: 'Administratif' },
];
export const IDS_ESPACES = ESPACES.map((e) => e.id);
// Nom de l'accueil de chaque espace, première ligne de son menu.
export const ACCUEIL_ESPACE = {
  cuisine: 'Feuille de service', salle: 'Vue de la salle', chambres: 'Vue des chambres', administratif: 'À traiter',
};
export const libelleEspace = (id) => ESPACES.find((e) => e.id === id)?.label || '';

// Un spa sans hôtel : l'espace des Chambres n'a que ses soins, il en prend le
// nom et le picto (iconesEspaces.js).
const METIERS_HOTEL = ['hebergement', 'etages', 'demandes', 'activites', 'passations', 'repas', 'technique'];
const ESPACE_SPA = { label: 'Spa', accueil: 'Vue du spa', icone: 'spa' };
const spaSeul = (pages) => pages.some((i) => i.id === 'spa') && !pages.some((i) => METIERS_HOTEL.includes(i.id));

// Hors des espaces : visibles de partout, dans aucun menu d'espace.
export const MODULES_GLOBAUX = ['dashboard', 'messages', 'consultant_tools'];
// Ouvert à toute l'équipe, mais rangé dans un seul espace : il n'ouvre pas cet
// espace pour lui seul (25.12.2026, un cuisinier voyait Administratif pour sa
// seule boutique). Il suit alors la personne, en fin de son premier espace.
export const MODULES_DE_CHACUN = ['points'];

const repartir = (espaces, modules) => modules.map((m) => [m, espaces]);

// Emplacements par défaut de chaque module, l'espace prioritaire en premier :
// c'est lui qui s'ouvre quand rien ne dit d'où la personne vient.
export const REPARTITION = Object.fromEntries([
  ...repartir(['cuisine'], ['mep', 'kds']),
  ...repartir(['cuisine', 'salle'], ['haccp']),
  ...repartir(['cuisine', 'salle', 'administratif'], ['cartes', 'commande', 'catalogue', 'inventaire', 'pertes']),
  ...repartir(['salle'], ['caisse']),
  ...repartir(['salle', 'cuisine'], ['boissons', 'fiches_salle']),
  ...repartir(['salle', 'cuisine', 'chambres'], ['previsions']),
  ...repartir(['salle', 'cuisine', 'chambres', 'administratif'], ['groupes']),
  ...repartir(['salle', 'chambres', 'administratif'], ['bons_cadeaux']),
  ...repartir(['chambres'], ['hebergement', 'etages']),
  ...repartir(['chambres', 'salle'], ['demandes', 'activites', 'spa']),
  ...repartir(['chambres', 'cuisine', 'salle'], ['passations', 'repas']),
  ...repartir(['chambres', 'administratif'], ['technique']),
  ...repartir(['administratif'], ['comptabilite', 'notes_frais', 'journal', 'points']),
  ...repartir(['administratif', 'cuisine'], ['achats']),
  ...repartir(['administratif', 'cuisine', 'salle', 'chambres'], ['planning', 'documents', 'sop', 'statistiques']),
]);

// Les modules de base de chaque espace, juste après son accueil et toujours
// dans cet ordre (demandé par Jérémy, 22.12.2026) : un ancien menu ne les
// déplace pas. Seul un rangement fait depuis, espace par espace, le peut.
// L'entrée « Chambres et séjours » réunit les quatre premiers des Chambres.
const BASE = {
  cuisine: ['cartes', 'previsions', 'groupes', 'planning', 'haccp'],
  salle: ['caisse', 'previsions', 'groupes', 'planning', 'fiches_salle', 'boissons'],
  chambres: ['hebergement', 'repas', 'activites', 'passations', 'spa', 'planning'],
  administratif: [],
};

// Ordre par défaut dans chaque espace : la base, puis ce qui sert le plus
// souvent, parce qu'au-delà de neuf modules le menu n'en montre que sept
// d'emblée.
const ORDRE_DEFAUT = {
  cuisine: [...BASE.cuisine, 'mep', 'kds', 'commande', 'inventaire', 'pertes', 'repas', 'passations', 'fiches_salle', 'boissons', 'catalogue', 'achats', 'sop', 'documents', 'statistiques'],
  salle: [...BASE.salle, 'bons_cadeaux', 'demandes', 'repas', 'passations', 'activites', 'spa', 'cartes', 'commande', 'haccp', 'pertes', 'inventaire', 'catalogue', 'sop', 'documents', 'statistiques'],
  chambres: [...BASE.chambres, 'etages', 'demandes', 'technique', 'previsions', 'groupes', 'bons_cadeaux', 'sop', 'documents', 'statistiques'],
  administratif: ['planning', 'comptabilite', 'achats', 'groupes', 'notes_frais', 'statistiques', 'documents', 'inventaire', 'points', 'bons_cadeaux', 'cartes', 'commande', 'catalogue', 'pertes', 'technique', 'sop', 'journal'],
};

export function espacesParDefaut() {
  return { v: VERSION_ESPACES, liste: IDS_ESPACES.map((id) => ({ id, modules: [...ORDRE_DEFAUT[id]] })) };
}

// Un module neuf, pas encore réparti : l'espace qui correspond à sa catégorie.
const ESPACE_DE_CATEGORIE = { cuisine: 'cuisine', salle: 'salle', administratif: 'administratif', hotel: 'chambres' };
export const espacesDuModule = (item) => REPARTITION[item.id] || [ESPACE_DE_CATEGORIE[item.categorie] || 'administratif'];

// ── Lecture et écriture ─────────────────────────────────────────────────────

const enObjet = (valeur) => {
  let brut = valeur;
  if (typeof brut === 'string') {
    try { brut = JSON.parse(brut); } catch { return null; }
  }
  return brut && typeof brut === 'object' && !Array.isArray(brut) ? brut : null;
};
const listeDeTextes = (v) => [...new Set((Array.isArray(v) ? v : []).filter((m) => typeof m === 'string' && m))];

// Lecture prudente : la valeur elle-même (v 3) ou celle rangée à côté de
// l'ancien menu (`espaces`). Les clés et les modules inconnus sont gardés : un
// front plus récent a pu les écrire. L'unicité est par espace, pas globale.
export function lireEspaces(valeur) {
  const objet = enObjet(valeur);
  if (!objet) return null;
  const brut = enObjet(objet.espaces) || (Array.isArray(objet.liste) ? objet : null);
  if (!brut) return null;
  const vus = new Set();
  const liste = [];
  (Array.isArray(brut.liste) ? brut.liste : []).forEach((e) => {
    if (!e || typeof e !== 'object' || !IDS_ESPACES.includes(e.id) || vus.has(e.id)) return;
    vus.add(e.id);
    liste.push({ ...e, modules: listeDeTextes(e.modules) });
  });
  return {
    ...brut,
    v: VERSION_ESPACES,
    liste,
    horsMenu: listeDeTextes(brut.horsMenu),
    depart: IDS_ESPACES.includes(brut.depart) ? brut.depart : null,
  };
}

// Valeur à écrire dans reglages_maison.menu : l'ancien menu et les clés que ce
// front ne connaît pas restent tels quels.
export function ecrireEspaces(menuMaison, changements) {
  const avant = enObjet(menuMaison) || {};
  return {
    ...avant,
    v: avant.v || 2,
    categories: Array.isArray(avant.categories) ? avant.categories : [],
    espaces: { ...(lireEspaces(avant) || {}), ...changements, v: VERSION_ESPACES },
  };
}

// ── Ancien rangement repris dans les espaces ────────────────────────────────

// Les modules d'un ordre d'avant reprennent, entre eux, cet ordre, sans
// bouger les autres : la base de l'espace reste devant, et la caisse en tête
// de la Salle même si l'ancien menu commençait par la cuisine.
function reordonner({ id, modules }, ordre) {
  const rang = new Map(ordre.filter((m) => !BASE[id].includes(m)).map((m, i) => [m, i]));
  const tries = modules.filter((m) => rang.has(m)).sort((a, b) => rang.get(a) - rang.get(b));
  let k = 0;
  return modules.map((m) => (rang.has(m) ? tries[k++] : m));
}

// Ancien menu (v 2) posé sur des espaces : Hôtel devient Chambres, l'ordre de
// chaque catégorie est repris, un module déplacé à la main dans une autre
// catégorie se montre aussi dans l'espace qui lui correspond. Une catégorie sur
// mesure n'a pas d'espace à elle : ses modules gardent leurs emplacements.
function appliquerMenuV2(config, valeurV2) {
  const v2 = lireConfig(valeurV2);
  if (!v2) return config;
  const origine = new Map(navItems.map((i) => [i.id, i.categorie]));
  return {
    ...config,
    liste: config.liste.map((e) => {
      const categorie = v2.categories.find((c) => ESPACE_DE_CATEGORIE[c.id] === e.id);
      if (!categorie) return e;
      const arrives = categorie.modules.filter((m) => !e.modules.includes(m) && !MODULES_GLOBAUX.includes(m) && origine.has(m) && origine.get(m) !== categorie.id);
      return { ...e, modules: [...reordonner(e, categorie.modules), ...arrives] };
    }),
  };
}

// Ordre global d'avant les catégories (app_settings.nav_order), même règle.
function appliquerOrdreGlobal(config, ordre) {
  if (!ordre?.length) return config;
  const categorie = new Map(navItems.map((i) => [i.id, i.categorie]));
  return {
    ...config,
    liste: config.liste.map((e) => ({
      ...e,
      modules: reordonner(e, ordre.map((o) => o?.id || o).filter((id) => ESPACE_DE_CATEGORIE[categorie.get(id)] === e.id)),
    })),
  };
}

// Le rangement en vigueur : celui de la personne, sinon celui de
// l'établissement, sinon la répartition du code. L'ancien menu de chacun est
// repris tant qu'il n'a rien rangé par espaces.
export function resoudreEspaces({ maison = null, perso = null, persoV2 = null, ordreGlobal = null } = {}) {
  const lueMaison = lireEspaces(maison);
  const luePerso = lireEspaces(perso);
  const depart = { perso: luePerso?.depart || null, maison: lueMaison?.depart || null };
  if (luePerso?.liste.length) return { config: luePerso, source: 'perso', depart };
  let config;
  let source = 'defaut';
  if (lueMaison?.liste.length) {
    config = lueMaison;
    source = 'maison';
  } else {
    config = appliquerMenuV2(appliquerOrdreGlobal(espacesParDefaut(), ordreGlobal), maison);
    if (lireConfig(maison)) source = 'maison';
  }
  // `suivre` : la personne est revenue au menu de l'établissement.
  if (!luePerso?.suivre && lireConfig(persoV2)) {
    config = appliquerMenuV2(config, persoV2);
    source = 'perso';
  }
  return { config, source, depart };
}

// ── Construction ────────────────────────────────────────────────────────────

// Range des modules déjà filtrés (activation, droits) dans les espaces.
//   espaces   dans l'ordre fixe, chacun { id, label, items, pages, rattachees } :
//             items = les entrées du menu (l'hôtel regroupé dans chaque espace),
//             pages = les modules eux-mêmes, un par emplacement
//   globaux   tableau de bord, messages, outils du consultant
//   horsMenu  modules que quelqu'un a sortis de tous les espaces, encore
//             ouverts par la recherche et par les liens
// Un module que la configuration ne nomme nulle part prend ses emplacements par
// défaut. Un espace ne se montre que s'il sert : il porte un module qu'aucun
// autre espace n'offre à cette personne, ou c'est le premier emplacement d'un
// module encore sans espace. Un cuisinier ne voit pas Administratif pour son
// seul planning, déjà en Cuisine. `tous` : les quatre, pour l'éditeur.
export function construireEspaces(autorises, config, { tous = false } = {}) {
  const uniques = [...new Map((autorises || []).filter(Boolean).map((i) => [i.id, i])).values()];
  const globaux = MODULES_GLOBAUX.map((id) => uniques.find((i) => i.id === id)).filter(Boolean);
  const modules = uniques.filter((i) => !MODULES_GLOBAUX.includes(i.id));
  const parId = new Map(modules.map((i) => [i.id, i]));
  const lue = lireEspaces(config) || espacesParDefaut();
  const nommes = new Set(lue.liste.flatMap((e) => e.modules));
  const horsMenu = lue.horsMenu?.filter((id) => parId.has(id) && !nommes.has(id)) || [];
  const places = new Map(IDS_ESPACES.map((id) => [id, []]));
  lue.liste.forEach((e) => e.modules.forEach((id) => { if (parId.has(id)) places.get(e.id).push(id); }));
  // Modules que la configuration ne nomme pas, dans l'ordre par défaut de
  // l'espace, puis ceux que le code n'a pas encore ordonnés.
  const aPlacer = modules.filter((i) => !nommes.has(i.id) && !horsMenu.includes(i.id));
  IDS_ESPACES.forEach((espace) => {
    const ici = aPlacer.filter((i) => espacesDuModule(i).includes(espace)).map((i) => i.id);
    const rang = (id) => { const r = ORDRE_DEFAUT[espace].indexOf(id); return r < 0 ? ORDRE_DEFAUT[espace].length : r; };
    places.get(espace).push(...ici.sort((a, b) => rang(a) - rang(b)));
  });

  const utiles = new Set(tous ? IDS_ESPACES : []);
  if (!tous) {
    const ou = new Map(modules.map((i) => [i.id, IDS_ESPACES.filter((e) => places.get(e).includes(i.id))]));
    ou.forEach((espaces, id) => { if (espaces.length === 1 && !MODULES_DE_CHACUN.includes(id)) utiles.add(espaces[0]); });
    // Le module le moins partagé choisit d'abord : le Spa ouvre Chambres, et le
    // planning, présent partout, n'ouvre pas un espace de plus pour lui seul.
    const deChacun = (i) => MODULES_DE_CHACUN.includes(i.id);
    [...modules].sort((a, b) => deChacun(a) - deChacun(b) || ou.get(a.id).length - ou.get(b.id).length).forEach((i) => {
      const espaces = ou.get(i.id);
      if (!espaces.length || espaces.some((e) => utiles.has(e))) return;
      const premier = deChacun(i) && IDS_ESPACES.find((e) => utiles.has(e));
      if (premier) { places.get(premier).push(i.id); return; }
      utiles.add(espacesDuModule(i).find((e) => espaces.includes(e)) || espaces[0]);
    });
  }

  const espaces = ESPACES.filter((e) => utiles.has(e.id)).map((e) => {
    const pages = places.get(e.id).map((id) => parId.get(id));
    const { entrees, rattachees } = regrouperEntreesHotel(pages);
    return { ...e, ...(e.id === 'chambres' && spaSeul(pages) ? ESPACE_SPA : null), items: entrees, rattachees, pages };
  });
  return { espaces, globaux, horsMenu: horsMenu.map((id) => parId.get(id)) };
}

// Chaque couple (espace, module) du menu.
export const emplacements = (menu) => menu.espaces.flatMap((e) => e.pages.map((i) => ({ espace: e.id, module: i.id })));

// Chaque module une fois, tableau de bord et modules sortis des espaces compris.
export function destinations(menu) {
  return [...new Map([...menu.globaux, ...menu.espaces.flatMap((e) => e.pages), ...menu.horsMenu].map((i) => [i.id, i])).values()];
}

// La liste à plat que lisent la palette « Aller à » et les raccourcis Alt +
// chiffre : le tableau de bord, l'espace ouvert, puis le reste, chaque module
// une fois. `rattacheA` prive de chiffre Alt ce qu'aucun menu ne montre.
export function visibleDepuisEspaces(menu, espaceCourant = null) {
  const vus = new Set();
  const liste = [];
  const ajouter = (item) => { if (item && !vus.has(item.id)) { vus.add(item.id); liste.push(item); } };
  const ordre = [...menu.espaces].sort((a, b) => Number(b.id === espaceCourant) - Number(a.id === espaceCourant));
  menu.globaux.filter((i) => i.id === 'dashboard').forEach(ajouter);
  ordre.forEach((e) => { e.items.forEach(ajouter); e.rattachees.forEach(ajouter); });
  menu.globaux.forEach(ajouter);
  menu.horsMenu.forEach((i) => ajouter({ ...i, rattacheA: i.rattacheA || 'dashboard' }));
  return liste;
}

// ── Pages d'accueil des espaces, espace d'une page ──────────────────────────

const PREFIXE_PAGE = 'espace_';
export const idPageEspace = (id) => `${PREFIXE_PAGE}${id}`;
export function espaceDeLaPage(page) {
  const id = typeof page === 'string' && page.startsWith(PREFIXE_PAGE) ? page.slice(PREFIXE_PAGE.length) : null;
  return IDS_ESPACES.includes(id) ? id : null;
}
export const PAGES_ESPACES = IDS_ESPACES.map(idPageEspace);

const PAGES_DU_MODULE = { pointage: 'planning' };

// L'entrée du menu qui porte la page ouverte (le pointage est une page du
// planning, une entrée de l'hôtel porte plusieurs pages).
export const entreeOuverte = (item, page) => item.id === (PAGES_DU_MODULE[page] || page) || Boolean(item.pages?.includes(page));

// Menu d'un espace : au-delà de neuf modules, les sept premiers restent en vue
// et la suite se déplie. Repliée, elle montre quand même le module ouvert.
export const MENU_ENTIER = 9;
export const MENU_EN_VUE = 7;
export function decouperEntrees(items, { page = null, deplie = false } = {}) {
  if (items.length <= MENU_ENTIER) return { enVue: items, reste: 0 };
  if (deplie) return { enVue: items, reste: 0 };
  const enVue = items.filter((item, i) => i < MENU_EN_VUE || entreeOuverte(item, page));
  return { enVue, reste: items.length - enVue.length };
}

// Les espaces où un module se montre, le prioritaire en premier.
export function espacesOuvrant(menu, page) {
  const id = PAGES_DU_MODULE[page] || page;
  const ouverts = menu.espaces.filter((e) => e.pages.some((i) => i.id === id)).map((e) => e.id);
  const priorite = REPARTITION[id] || [];
  return [...priorite.filter((e) => ouverts.includes(e)), ...ouverts.filter((e) => !priorite.includes(e))];
}

// L'espace affiché pour une page. `origine` : l'espace d'où la personne l'a
// ouverte, revalidé ici : un espace ou un emplacement perdu (droit retiré,
// autre compte, autre établissement) ne vaut plus rien.
export function espaceDePage(menu, page, origine = null) {
  const montre = (id) => menu.espaces.some((e) => e.id === id);
  const accueil = espaceDeLaPage(page);
  if (accueil && montre(accueil)) return accueil;
  const espaces = accueil ? [] : espacesOuvrant(menu, page);
  if (espaces.length) return espaces.includes(origine) ? origine : espaces[0];
  return montre(origine) ? origine : (menu.espaces[0]?.id || null);
}

const DEPART_DU_ROLE = {
  consultant: 'administratif', patron: 'administratif',
  resp_cuisine: 'cuisine', cuisinier: 'cuisine',
  serveur: 'salle', hote: 'salle',
  receptionniste: 'chambres', gouvernante: 'chambres', femme_de_chambre: 'chambres', technicien: 'chambres', praticien_spa: 'chambres',
};

// L'espace ouvert au démarrage : le choix de la personne, puis celui de
// l'établissement pour la direction. L'équipe arrive à son poste.
export function espaceDeDepart(menu, { perso = null, maison = null, role = null } = {}) {
  const montre = (id) => id && menu.espaces.some((e) => e.id === id);
  const metier = DEPART_DU_ROLE[role];
  const direction = metier === 'administratif' || !metier;
  return [perso, ...(direction ? [maison, metier] : [metier, maison])].find(montre) || menu.espaces[0]?.id || null;
}

// La page à ouvrir quand il n'y a rien de mieux : l'accueil de l'espace, le
// tableau de bord, les messages, et à défaut de tout module les réglages, que
// chacun peut ouvrir. Un spa seul arrive sur son planning des soins.
export function pageDeRepli(menu, departs = {}) {
  const espace = espaceDeDepart(menu, departs);
  if (menu.espaces.find((e) => e.id === espace)?.icone === 'spa') return 'spa';
  if (espace) return idPageEspace(espace);
  return menu.globaux[0]?.id || 'compte';
}

// ── Édition ─────────────────────────────────────────────────────────────────

export const groupesEspaces = (menu) => menu.espaces.map((e) => ({ id: e.id, label: e.label, ids: e.pages.map((i) => i.id) }));

// Déplace un module d'un espace à l'autre, ou dans le sien. `index` se compte
// sans la ligne tenue. L'espace d'arrivée qui l'a déjà le garde une fois, à la
// nouvelle place.
export function deplacerDansEspaces(groupes, { espace, id }, vers) {
  return groupes.map((g) => {
    if (g.id !== espace && g.id !== vers.espace) return g;
    const ids = g.ids.filter((x) => x !== id);
    if (g.id !== vers.espace) return { ...g, ids };
    const at = Math.max(0, Math.min(vers.index, ids.length));
    return { ...g, ids: [...ids.slice(0, at), id, ...ids.slice(at)] };
  });
}

// Modules qui perdent leur dernier emplacement entre deux états de l'éditeur.
export function dernierAccesRetire(avant, apres) {
  const present = new Set(apres.flatMap((g) => g.ids));
  return [...new Set(avant.flatMap((g) => g.ids))].filter((id) => !present.has(id));
}

// Configuration à écrire depuis l'éditeur.
//   groupes     [{ id, ids }] tels que rangés à l'écran ;
//   menuAvant   les espaces d'avant sur tous les modules, même ceux que qui
//               range ne voit pas (construireEspaces, tous) ;
//   montres     ids montrés dans l'éditeur ;
//   configAvant la configuration lue, pour ses clés et modules inconnus.
export function configEspacesDepuisEdition(groupes, { menuAvant = null, montres = null, configAvant = null } = {}) {
  const avant = lireEspaces(configAvant);
  const connus = new Set(navItems.map((i) => i.id));
  const liste = IDS_ESPACES.map((id) => {
    const groupe = groupes.find((g) => g.id === id);
    const pagesAvant = menuAvant?.espaces.find((e) => e.id === id)?.pages.map((i) => i.id) || [];
    const caches = groupe ? pagesAvant.filter((m) => montres && !montres.has(m)) : pagesAvant;
    const ancien = avant?.liste.find((e) => e.id === id);
    const inconnus = (ancien?.modules || []).filter((m) => !connus.has(m));
    return { ...(ancien || {}), id, modules: listeDeTextes([...(groupe?.ids || []), ...caches, ...inconnus]) };
  });
  const poses = new Set(liste.flatMap((e) => e.modules));
  const sortis = [...(montres || []), ...(menuAvant?.horsMenu || []).map((i) => i.id)]
    .filter((id) => !poses.has(id) && !MODULES_GLOBAUX.includes(id));
  return { ...(avant || {}), v: VERSION_ESPACES, liste, horsMenu: listeDeTextes(sortis) };
}

// Les 24 ordres possibles des quatre espaces (test de non-dépendance à l'ordre).
export function permutationsEspaces(ids = IDS_ESPACES) {
  if (ids.length <= 1) return [ids];
  return ids.flatMap((id, i) => permutationsEspaces([...ids.slice(0, i), ...ids.slice(i + 1)]).map((r) => [id, ...r]));
}
