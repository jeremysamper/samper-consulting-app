// ─────────────────────────────────────────────────────────────────────────────
// Le déroulé d'un groupe : autant de moments qu'il en faut, chacun avec son
// heure, son lieu, son nombre et ses plats. Fonctions pures, sans React ni base.
//
//   moment = { id, heure, fin, titre, lieu, nb, plats, liens }
//     nb     : null, le nombre du groupe ; sinon le sien (120 à l'apéritif)
//     plats  : le texte tel qu'il est tapé ou collé, un plat par ligne
//     liens  : { [clé du plat]: { platId } ou { recetteIds } }, la fiche de chacun
//
// Les plats restent le texte de l'équipe : platsDuMoment les relit à chaque fois
// et rien ne se perd entre ce qui est écrit et ce que la cuisine produit. Un
// menu entier écrit ainsi vaut un menu : productionEffective l'ajoute aux
// courses, à la synthèse et au PDF.
// ─────────────────────────────────────────────────────────────────────────────

import { normalizeSearch, searchTokens } from '../../utils/searchText.js';

const texte = (v, max) => String(v ?? '').trim().slice(0, max);
const HEURE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const heureValide = (v) => { const h = String(v ?? '').slice(0, 5); return HEURE.test(h) ? h : ''; };

// ── Les moments ────────────────────────────────────────────────────────────
// Ce qu'un moment est, d'après son titre : la rubrique de ses plats et l'heure
// du repas en dépendent. L'ordre compte : « café d'accueil » avant « accueil ».
const GENRES = [
  ['pause', /cafe d'accueil|pause|petit.dejeuner/],
  ['brunch', /brunch/],
  ['ceremonie', /ceremonie/],
  ['aperitif', /aper|vin d'honneur|cocktail|verre de l'amitie/],
  ['encas', /en.cas|soupe|snack|buffet de nuit/],
  ['gateau', /gateau|piece montee|dessert/],
  ['repas', /repas|souper|diner|dejeuner|banquet|buffet|lunch|menu/],
  ['soiree', /soiree|bal\b|\bdj\b|danse/],
  ['accueil', /accueil|arrivee/],
];
export const genreMoment = (titre) => GENRES.find(([, motif]) => motif.test(normalizeSearch(titre)))?.[0] || 'autre';

// Les moments à toucher, selon le type de groupe.
const PROPOSES = {
  mariage: ['Accueil des invités', 'Cérémonie', 'Apéritif', 'Repas', 'Gâteau', 'Soirée', 'En-cas', 'Brunch du lendemain'],
  anniversaire: ['Accueil des invités', 'Apéritif', 'Repas', 'Gâteau', 'Soirée'],
  seminaire: ["Café d'accueil", 'Pause du matin', 'Repas de midi', "Pause de l'après-midi", 'Apéritif', 'Repas du soir'],
  groupe: ['Accueil des invités', 'Apéritif', 'Repas', 'Gâteau'],
  apero_dinatoire: ['Accueil des invités', 'Apéritif', 'Gâteau', 'Soirée'],
};
export const momentsProposes = (type) => PROPOSES[type] || PROPOSES.groupe;
const ORDRE = ["Café d'accueil", 'Accueil des invités', 'Pause du matin', 'Cérémonie', 'Repas de midi', "Pause de l'après-midi", 'Apéritif', 'Repas', 'Repas du soir', 'Gâteau', 'Soirée', 'En-cas', 'Brunch du lendemain'];

let compteur = 0;
const cleMoment = () => { compteur += 1; return `m-${Date.now().toString(36)}-${compteur}`; };
export const nouveauMoment = (champs = {}) => ({ id: cleMoment(), heure: '', fin: '', titre: '', lieu: '', nb: null, plats: '', liens: {}, ...champs });

// Un moment ajouté prend sa place dans l'ordre d'une journée ; le reste ne bouge
// pas.
export function ajouterMoment(deroule, titre = '') {
  const moment = nouveauMoment({ titre });
  const rang = ORDRE.indexOf(titre);
  const place = rang < 0 ? -1 : deroule.findIndex((m) => ORDRE.indexOf(m.titre) > rang);
  return place < 0 ? [...deroule, moment] : [...deroule.slice(0, place), moment, ...deroule.slice(place)];
}

// Le repas ajouté prend l'heure déjà dite pour le groupe, comme l'accueil d'un
// séminaire. Rend { deroule, id }.
export function ajouterAuDeroule(d, titre = '') {
  const genre = genreMoment(titre);
  const premier = d.type === 'seminaire' ? !d.deroule.length && (genre === 'pause' || genre === 'accueil')
    : genre === 'repas' && !d.deroule.some((m) => genreMoment(m.titre) === 'repas');
  const suite = ajouterMoment(d.deroule, titre);
  const neuf = suite.find((m) => !d.deroule.includes(m));
  if (premier && d.heure) neuf.heure = d.heure;
  return { deroule: suite, id: neuf.id };
}
// Le moment où s'écrit un menu qui n'est pas à la carte : le repas, posé s'il
// manque.
export function momentDuMenu(d) {
  const genre = d.type === 'apero_dinatoire' ? 'aperitif' : 'repas';
  const deja = d.deroule.find((m) => genreMoment(m.titre) === genre);
  if (deja) return { deroule: d.deroule, id: deja.id };
  return ajouterAuDeroule(d, { apero_dinatoire: 'Apéritif', seminaire: 'Repas de midi' }[d.type] || 'Repas');
}

export const momentVide = (m) => !m.heure && !m.fin && !m.titre && !m.lieu && !m.nb && !m.plats;

function liensPropres(liens) {
  if (!liens || typeof liens !== 'object' || Array.isArray(liens)) return {};
  return Object.fromEntries(Object.entries(liens).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k, {
    platId: v.platId || null,
    recetteIds: Array.isArray(v.recetteIds) ? v.recetteIds.filter(Boolean).slice(0, 10) : [],
  }]));
}

// Ce que la base ou une ancienne demande contient, remis en forme. Un moment
// sans rien n'en est pas un.
export function lireMoments(v) {
  return (Array.isArray(v) ? v : []).filter((m) => m && typeof m === 'object' && !Array.isArray(m)).slice(0, 40).map((m, i) => {
    const nb = Math.round(Number(m.nb));
    return {
      id: texte(m.id, 60) || `m-${i + 1}`,
      heure: heureValide(m.heure), fin: heureValide(m.fin),
      titre: texte(m.titre, 80), lieu: texte(m.lieu, 160),
      nb: nb >= 1 && nb <= 5000 ? nb : null,
      plats: String(m.plats ?? '').slice(0, 6000).trimEnd(), liens: liensPropres(m.liens),
    };
  }).filter((m) => !momentVide(m));
}

// Dans l'ordre où la journée se passe : minuit et 2 h du matin finissent la
// soirée, le brunch du lendemain vient après. Un moment sans heure reste derrière
// celui qui le précède.
const duLendemain = (m) => /lendemain/.test(normalizeSearch(m.titre));
const minutes = (m) => { const [a, b] = m.heure.split(':').map(Number); return a * 60 + b + (a < 5 || duLendemain(m) ? 1440 : 0); };
export function trierDeroule(deroule) {
  let dernier = -1;
  return (deroule || []).map((m, i) => { if (m.heure) dernier = minutes(m); return { m, i, rang: dernier }; })
    .sort((a, b) => a.rang - b.rang || a.i - b.i).map((x) => x.m);
}
// Ce qui s'écrit : sans les lignes laissées vides, dans l'ordre.
export const derouleEcrit = (deroule) => trierDeroule(lireMoments(deroule));

// ── L'heure du groupe ──────────────────────────────────────────────────────
// Celle du premier repas : la table est mise à cette heure-là, et la réservation
// du jour la reprend. Un séminaire se dit par son arrivée, un apéritif dînatoire
// par son apéritif.
const principal = (deroule, type) => {
  const tries = trierDeroule(deroule).filter((m) => m.heure);
  if (type === 'seminaire') return tries[0] || null;
  const du = (genre) => tries.find((m) => genreMoment(m.titre) === genre);
  return du('repas') || (type === 'apero_dinatoire' ? du('aperitif') : null) || null;
};
// Celle de la fin : la soirée quand elle est dite, sinon le dernier moment.
export function heureDeFin(deroule) {
  const tries = trierDeroule(deroule).filter((m) => !duLendemain(m));
  return tries.find((m) => genreMoment(m.titre) === 'soiree' && m.fin)?.fin || tries[tries.length - 1]?.fin || '';
}
export const heurePrincipale = (deroule, type = '') => principal(deroule, type)?.heure || '';

// L'heure du groupe et celle de son repas vont ensemble : changer l'une change
// l'autre, tant qu'elles étaient les mêmes. Une heure de groupe écrite à la main
// ne suit plus : 18:00 pour l'arrivée, 19:30 pour le repas. Rend les champs à
// poser.
export function accorder(d, champs) {
  const type = champs.type ?? d.type;
  if ('deroule' in champs) {
    if ('heure' in champs || d.mains?.includes('heure')) return champs;
    const heure = heurePrincipale(champs.deroule, type);
    const avant = heurePrincipale(d.deroule, type);
    const suivait = !d.heure || d.heure === avant || (!avant && type !== 'seminaire');
    return heure && suivait && heure !== d.heure ? { ...champs, heure } : champs;
  }
  const deroule = 'heure' in champs ? deplacerRepas(d.deroule, d.heure, champs.heure, type) : d.deroule;
  return deroule === d.deroule ? champs : { ...champs, deroule };
}
export function deplacerRepas(deroule, avant, apres, type = '') {
  const repas = principal(deroule || [], type);
  if (!repas || !apres || avant === apres || repas.heure !== avant) return deroule;
  return deroule.map((m) => (m.id === repas.id ? { ...m, heure: apres } : m));
}

// ── Les plats d'un moment ──────────────────────────────────────────────────
// Un titre de rubrique, seul sur sa ligne ou suivi du plat (« Dessert : tarte »),
// vaut pour les lignes d'après.
const RUBRIQUES = [
  ['aperitif', "amuse.bouches?|mises? en bouche|aperitifs?|aperos?"],
  ['pieces_froides', 'pieces? froides?|froid'],
  ['pieces_chaudes', 'pieces? chaudes?|chaud'],
  ['pieces_sucrees', 'pieces? sucrees?|sucre'],
  ['stations', 'stations?|animations?|ateliers?'],
  ['entree', 'entrees?'],
  ['poisson', 'poissons?'],
  ['trou', 'trou (?:valaisan|normand)'],
  ['plat', 'plats?(?: principa(?:l|ux))?|viandes?|garnitures?|accompagnements?|vegetariens?|menus?'],
  ['fromage', 'fromages?'],
  ['dessert', 'desserts?'],
  ['gateau', 'gateaux?|pieces? montees?'],
  ['mignardises', 'mignardises?'],
].map(([id, mots]) => [id, new RegExp(`^(?:${mots})$`)]);
const SECTION_DU_GENRE = { aperitif: 'aperitif', gateau: 'gateau', pause: 'autre', accueil: 'autre' };
const rubriqueDe = (mots) => { const t = normalizeSearch(mots).trim(); return RUBRIQUES.find(([, motif]) => motif.test(t))?.[0] || null; };

const PUCES = new RegExp(`^[\\s*+${String.fromCharCode(8226, 183, 8211, 8212)}-]+`);
const COUVERTS = '(?:personnes?|pers\\.?|couverts?|portions?|pax|convives?|x)';
const PAR_PERSONNE = /[\s,(]*(\d{1,2}(?:[.,]\d)?)\s*(?:pi[eè]ces?\s*)?(?:par personne|par pers\.?|\/\s?pers\.?|p\.\s?p\.?)\)?$/i;
const NOMBRE_DEVANT = /^(\d{1,4})\s?[x×]\s+(.+)$/i;
const NOMBRE_DERRIERE = new RegExp(`^(.*[^\\s,:(])\\s*(?::\\s*(\\d{1,4})|\\(\\s*(\\d{1,4})\\s*${COUVERTS}?\\s*\\)|[,\\s]\\s*(\\d{1,4})\\s*${COUVERTS})$`, 'i');

// « 45 x bœuf », « Bœuf : 45 », « Bœuf (45) » : 45 assiettes. « 3 par personne » :
// trois par convive. Le reste est le nom du plat, tel qu'écrit.
function quantiteDite(ligne) {
  const pp = PAR_PERSONNE.exec(ligne);
  if (pp && pp.index > 0) return { libelle: ligne.slice(0, pp.index).trim(), parPersonne: Number(pp[1].replace(',', '.')) || 1, nombre: null };
  const devant = NOMBRE_DEVANT.exec(ligne);
  if (devant) return { libelle: devant[2].trim(), parPersonne: 1, nombre: Number(devant[1]) || null };
  const derriere = NOMBRE_DERRIERE.exec(ligne);
  if (derriere) return { libelle: derriere[1].trim(), parPersonne: 1, nombre: Number(derriere[2] || derriere[3] || derriere[4]) || null };
  return { libelle: ligne, parPersonne: 1, nombre: null };
}

export const clePlat = (libelle) => normalizeSearch(libelle).replace(/[^a-z0-9]+/g, ' ').trim();

// Rend [{ id, libelle, section, parPersonne, nombre, platId, recetteIds, relie }].
export function platsDuMoment(moment) {
  let section = SECTION_DU_GENRE[genreMoment(moment?.titre)] || 'plat';
  const plats = [];
  String(moment?.plats || '').split('\n').forEach((brute) => {
    let ligne = brute.replace(PUCES, '').trim().replace(/[;.,]+$/, '').trim();
    if (!ligne) return;
    const seule = rubriqueDe(ligne.replace(/\s*:$/, ''));
    if (seule) { section = seule; return; }
    const deux = /^([^:]{3,24})\s*:\s*(\S.*)$/.exec(ligne);
    const dite = deux && !/^\d{1,4}$/.test(deux[2]) ? rubriqueDe(deux[1]) : null;
    if (dite) { section = dite; ligne = deux[2]; }
    const { libelle: dit, parPersonne, nombre } = quantiteDite(ligne);
    if (!dit) return;
    // « Entrée : tartare de truite » : le plat garde sa majuscule.
    const libelle = dit.charAt(0).toUpperCase() + dit.slice(1);
    const lien = moment.liens?.[clePlat(libelle)] || null;
    plats.push({
      id: `${moment.id}:${plats.length + 1}`, libelle, section, parPersonne, nombre,
      platId: lien?.platId || null, recetteIds: lien?.recetteIds || [], relie: Boolean(lien?.platId || lien?.recetteIds?.length),
    });
  });
  return plats;
}

// Une fiche choisie à la main pour un plat, ou aucune.
export const relierPlat = (moment, libelle, lien) => ({ ...moment, liens: { ...moment.liens, [clePlat(libelle)]: { platId: lien.platId || null, recetteIds: lien.recetteIds || [] } } });

// Le même nom à la carte ou aux fiches : le lien se fait seul. « Croûtes au
// fromage » trouve « Croûte au fromage ». Deux fiches du même nom n'en désignent
// aucune, et un choix fait à la main ne bouge plus.
const nomCompare = (nom) => searchTokens(nom).join(' ');
export function relierDeroule(deroule, { plats = [], recettes = [] } = {}) {
  if (!deroule?.length || (!plats.length && !recettes.length)) return deroule || [];
  const parNom = (liste, champ) => {
    const noms = new Map();
    liste.forEach((x) => { const k = nomCompare(x.nom); if (k) noms.set(k, noms.has(k) ? null : (champ === 'platId' ? { platId: x.id, recetteIds: [] } : { platId: null, recetteIds: [x.id] })); });
    return noms;
  };
  const carte = parNom(plats.filter((p) => p.actif !== false), 'platId');
  const fiches = parNom(recettes, 'recetteIds');
  return deroule.map((m) => {
    const neufs = {};
    platsDuMoment(m).forEach((p) => {
      const k = clePlat(p.libelle);
      const nom = nomCompare(p.libelle);
      const lien = !m.liens?.[k] && (carte.get(nom) || fiches.get(nom));
      if (lien) neufs[k] = lien;
    });
    return Object.keys(neufs).length ? { ...m, liens: { ...m.liens, ...neufs } } : m;
  });
}

// Les fiches des plats effacés ne restent pas derrière eux.
export const sansLiensPerdus = (deroule) => deroule.map((m) => {
  const cles = new Set(platsDuMoment(m).map((p) => clePlat(p.libelle)));
  return { ...m, liens: Object.fromEntries(Object.entries(m.liens || {}).filter(([k]) => cles.has(k))) };
});

// ── Ce que la cuisine produit ──────────────────────────────────────────────
export const aDesPlats = (deroule) => (deroule || []).some((m) => platsDuMoment(m).length > 0);

// Un poste par plat, au format de postesProduction : pour le nombre du moment,
// ou celui du plat quand il est dit.
export function postesDuDeroule(groupe) {
  const convives = Math.max(0, Number(groupe?.nbPax) || 0);
  return trierDeroule(groupe?.deroule).flatMap((m) => platsDuMoment(m).map((p) => {
    const couverts = p.nombre || m.nb || convives;
    return {
      section: p.section, sectionLabel: m.titre || 'Déroulé', ligneId: p.id, libelle: p.libelle,
      platId: p.platId, recetteIds: p.recetteIds, parPersonne: p.parPersonne,
      portions: Math.ceil(couverts * p.parPersonne), couverts, emprunt: false, menuServi: m.titre || '', moment: m.id,
    };
  })).filter((p) => p.portions > 0);
}

// ── En une ligne ───────────────────────────────────────────────────────────
// « 17:00 à 19:00 » se dit sans traduction : l'heure, puis l'heure.
export const heuresDuMoment = (m) => [m.heure, m.fin].filter(Boolean).join('-');

// Pour le PDF et les textes : « 17:00 Apéritif, Terrasse, 120 personnes ».
export function momentEnClair(m, { nbGroupe = 0 } = {}) {
  const nb = m.nb && m.nb !== nbGroupe ? `${m.nb} ${m.nb > 1 ? 'personnes' : 'personne'}` : '';
  return [heuresDuMoment(m).replace(/:/g, 'h'), [m.titre, m.lieu, nb].filter(Boolean).join(', ')].filter(Boolean).join('  ');
}

// Les lieux déjà écrits par la maison, les plus fréquents d'abord : proposés à la
// saisie.
export function lieuxConnus(groupes = []) {
  const compte = new Map();
  groupes.forEach((g) => (g.deroule || []).forEach((m) => { if (m.lieu) compte.set(m.lieu, (compte.get(m.lieu) || 0) + 1); }));
  return [...compte.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).slice(0, 30).map(([lieu]) => lieu);
}
