import { PAR_ID, POSTES } from './catalogue.js';

// ─────────────────────────────────────────────────────────────────────────────
// Disposition du tableau de bord en widgets : fonctions pures.
//
// Une disposition est une liste ordonnée { id, taille } par poste
// (ordinateur, tablette, téléphone), plus les raccourcis choisis. Comme sur un
// téléphone, pas de position libre : la personne choisit l'ordre et la
// taille, l'écran range seul en bandeaux (enBandes, tableau.css).
//
// Valeur gardée (user_settings, clé tdb_disposition) :
//   { v: 2, ordinateur: [...], tablette: [...], telephone: [...], raccourcis: [...] }
// Un poste absent : sa disposition d'origine. Les gardes ne sont pas écrites
// dans la valeur : un widget que la garde refuse ne se rend pas et garde sa
// place dans la liste (il revient si le module est rallumé).
//
// Version 2 (24.12.2026) : la disposition d'origine en bandeaux vaut d'office
// pour tout le monde. Une valeur de version 1, rangée pour l'ancienne grille,
// ne se lit plus, ni en base ni en copie locale : l'écran rend l'origine, et
// la prochaine personnalisation écrit par-dessus.
// ─────────────────────────────────────────────────────────────────────────────

export const VERSION = 2;
export const CLE = 'tdb_disposition';
export const CLE_LOCALE = 'sc_tdb_disposition';

export const estVisible = (id, ctx) => {
  const w = PAR_ID.get(id);
  return Boolean(w && ctx && w.visible(ctx));
};

// Taille d'un widget quand rien d'autre ne la dit : celle de l'origine du
// poste si elle est permise, sinon la première de ses tailles.
export function tailleParDefaut(id, poste) {
  const w = PAR_ID.get(id);
  if (!w) return null;
  const o = w.origine && w.origine[poste];
  return o && w.tailles.includes(o) ? o : w.tailles[0];
}

// Tailles d'un groupe de petits widgets (la rangée du haut, les chiffres de
// gestion). À l'ordinateur et à la tablette, une rangée se partage toujours
// toute la largeur : tous petits. Au téléphone, deux de front, et le dernier
// prend la ligne quand leur nombre est impair.
export function taillesDeGroupe(n, poste) {
  if (n <= 0) return [];
  const t = Array(n).fill('petit');
  if (poste === 'telephone' && n % 2) t[n - 1] = 'moyen';
  return t;
}

// Disposition d'origine (22.12.2026, à la demande de Jérémy) : des bandeaux
// de toute la largeur. Tout en haut, la rangée des couverts réservés, des
// groupes des prochaines semaines, des réservations du jour et des points ;
// puis « À faire maintenant », le récapitulatif et « Mes horaires ». Qui
// pointe a son service et ses horaires avant le récapitulatif. Chaque chiffre
// une fois : pas de repère ni de chiffre de gestion qui répète une carte
// posée, et une seule carte d'équipe : ses comptes à l'ordinateur et à la
// tablette, les noms, les heures et le téléphone de chacun au téléphone.
export function origine(poste, ctx) {
  const vu = (id) => estVisible(id, ctx);
  const tel = poste === 'telephone';
  const liste = [];
  const pose = (id, taille) => { if (vu(id)) liste.push({ id, taille }); };

  // Établissement neuf : la mise en route avant tout le reste.
  pose('mise-en-route', 'pleine');

  // La rangée du haut. Au téléphone, les couverts tiennent en un repère (la
  // carte de la semaine prendrait la moitié de l'écran). Une lecture en échec
  // garde le repère, qui le dit.
  const couverts = !tel && vu('semaine') ? 'semaine' : 'repere-couverts';
  const groupes = vu('groupes') ? 'groupes' : 'repere-groupes';
  const haut = [couverts, groupes, ...(tel ? [] : ['reservations']), 'mes-points'].filter(vu);
  taillesDeGroupe(haut.length, poste).forEach((taille, i) => liste.push({ id: haut[i], taille }));

  pose('pointage', 'pleine');
  pose('a-faire', 'pleine');
  // Hausses de prix : seulement quand il y en a une à dire (une carte vide
  // n'a rien à faire à l'origine).
  if (ctx.nbHaussesPrix > 0) pose('hausses-prix', 'pleine');
  if (vu('pointage')) {
    pose('mes-horaires', 'pleine');
    pose('a-venir', 'pleine');
  } else {
    pose('a-venir', 'pleine');
    pose('mes-horaires', 'pleine');
  }
  if (tel && vu('qui-travaille')) pose('qui-travaille', 'pleine');
  else if (vu('equipe')) pose('equipe', 'pleine');
  else if (tel) pose('semaine', 'moyen');
  else pose('qui-travaille', 'pleine');

  // Briefing du service : seulement un jour où des couverts sont réservés.
  if (ctx.couvertsDuJour > 0) pose('briefing', 'pleine');
  pose('hotel', 'pleine');
  // Mot du consultant : seulement quand un message est publié. Sans message, le
  // consultant l'écrit depuis la galerie.
  if (ctx.motPublie) pose('mot-consultant', 'pleine');
  // Temps gagné : avec les chiffres, seulement quand la semaine a déjà un gain.
  const semainePosee = liste.some((x) => x.id === 'semaine');
  const chiffres = ['chiffre-couverts', 'chiffre-heures', 'chiffre-pertes', 'chiffre-stock']
    .concat(ctx.tempsGagneSecondes > 0 ? ['temps-gagne'] : [])
    .filter((id) => vu(id) && !(id === 'chiffre-couverts' && semainePosee));
  taillesDeGroupe(chiffres.length, poste).forEach((taille, i) => liste.push({ id: chiffres[i], taille }));
  pose('regularite', 'pleine');
  return liste;
}

// ── Bandeaux ───────────────────────────────────────────────────────────────
// La liste rangée en bandeaux de toute la largeur : un widget « pleine
// largeur » fait un bandeau à lui seul ; les plus petits qui se suivent
// partagent le leur, quatre parts au plus (petit une, moyen et grand deux).
// L'ordre de la liste ne change jamais.
//
// Chaque case reçoit son ton (data-ton, tableau.css). Les cases se touchent :
// deux grandes voisines n'ont jamais le même fond, c'est lui qui les sépare,
// sans filet. Une rangée de petits chiffres garde un seul fond d'un bord à
// l'autre (pas de damier). nuit : « À faire maintenant », la seule bande sombre. page : le fond
// de la page, pour les bandeaux qui portent leurs propres cases (récapitulatif,
// horaires) et après un bandeau à plusieurs fonds. Les cartes pastel gardent
// leur couleur ; leur ton ne sert que quand elles n'ont rien à dire.
const PARTS = { petit: 1, moyen: 2, grand: 2 };
const TONS_FIXES = { 'a-faire': 'nuit', 'a-venir': 'page', 'mes-horaires': 'page' };

export function enBandes(liste) {
  const bandes = [];
  let ouverte = null;
  let parts = 0;
  (liste || []).forEach((x) => {
    if (x.taille === 'pleine') { bandes.push({ pleine: true, items: [x] }); ouverte = null; return; }
    const p = PARTS[x.taille] || 1;
    if (!ouverte || parts + p > 4) { ouverte = { pleine: false, items: [] }; bandes.push(ouverte); parts = 0; }
    ouverte.items.push(x);
    parts += p;
  });
  let precedent = 'page';
  return bandes.map((b) => {
    if (b.pleine) {
      const [x] = b.items;
      const ton = TONS_FIXES[x.id] || (precedent === 'blanc' || precedent === 'mele' ? 'page' : 'blanc');
      precedent = x.id === 'a-venir' ? 'mele' : ton;
      return { ...b, items: [{ ...x, ton }] };
    }
    const clair = precedent === 'blanc' ? 'page' : 'blanc';
    let ton = PAR_ID.get(b.items[0].id)?.avant || precedent === 'blanc' ? 'doux' : clair;
    if (b.items.length > 1 && b.items.every((x) => x.taille === 'petit' && !PAR_ID.get(x.id)?.avant)) {
      precedent = ton;
      return { ...b, items: b.items.map((x) => ({ ...x, ton })) };
    }
    precedent = 'mele';
    return {
      ...b,
      items: b.items.map((x) => {
        const sien = TONS_FIXES[x.id] === 'nuit' ? 'nuit' : ton;
        ton = ton === 'doux' ? clair : 'doux';
        return { ...x, ton: sien };
      }),
    };
  });
}

// Lecture prudente d'une liste : identifiant inconnu retiré, doublon retiré,
// taille non permise ramenée à celle de l'origine. Pas une liste : null.
export function normaliserListe(liste, poste) {
  if (!Array.isArray(liste)) return null;
  const vus = new Set();
  const sortie = [];
  liste.forEach((x) => {
    const id = x && typeof x === 'object' ? x.id : null;
    const w = typeof id === 'string' ? PAR_ID.get(id) : null;
    if (!w || vus.has(id)) return;
    vus.add(id);
    sortie.push({ id, taille: w.tailles.includes(x.taille) ? x.taille : tailleParDefaut(id, poste) });
  });
  return sortie;
}

// Lecture prudente d'une valeur gardée. Illisible (pas un objet, autre
// version, aucune liste lisible) : null, et l'écran rend l'origine.
export function normaliser(valeur) {
  let v = valeur;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.v !== VERSION) return null;
  const sortie = { v: VERSION };
  POSTES.forEach((p) => {
    const l = normaliserListe(v[p], p);
    if (l) sortie[p] = l;
  });
  if (Array.isArray(v.raccourcis)) sortie.raccourcis = [...new Set(v.raccourcis.filter((x) => typeof x === 'string' && x))];
  if (!POSTES.some((p) => sortie[p]) && !sortie.raccourcis) return null;
  return sortie;
}

// La liste du poste : la sienne si elle est gardée, sinon l'origine.
export function listeDuPoste(disposition, poste, ctx) {
  return (disposition && disposition[poste]) || origine(poste, ctx);
}

// Widgets réellement rendus pour ce poste (liste gardée ou origine, gardes
// ouvertes) : un widget ou l'en-tête ne redit pas un chiffre qu'un autre
// widget affiché porte déjà (les couverts du jour, ceux de la semaine).
export function widgetsAffiches(disposition, poste, ctx) {
  return new Set(listeDuPoste(disposition, poste, ctx).filter((x) => estVisible(x.id, ctx)).map((x) => x.id));
}

// ── Gestes du mode « Personnaliser » ───────────────────────────────────────

export function ajouter(liste, id, poste) {
  if (!PAR_ID.has(id) || liste.some((x) => x.id === id)) return liste;
  return [...liste, { id, taille: tailleParDefaut(id, poste) }];
}

export const retirer = (liste, id) => liste.filter((x) => x.id !== id);

export function changerTaille(liste, id, taille) {
  const w = PAR_ID.get(id);
  if (!w || !w.tailles.includes(taille)) return liste;
  return liste.map((x) => (x.id === id ? { ...x, taille } : x));
}

// Un cran vers l'avant (sens 1) ou l'arrière (sens -1), par-dessus les widgets
// que la garde cache (vu(id) faux) : la flèche déplace toujours ce qu'on voit.
export function deplacer(liste, id, sens, vu = () => true) {
  const i = liste.findIndex((x) => x.id === id);
  if (i < 0) return liste;
  let j = i + sens;
  while (j >= 0 && j < liste.length && !vu(liste[j].id)) j += sens;
  if (j < 0 || j >= liste.length) return liste;
  const copie = [...liste];
  const [x] = copie.splice(i, 1);
  copie.splice(j, 0, x);
  return copie;
}

// Glisser : le widget prend la place de la cible (après elle en avançant,
// avant elle en reculant).
export function deplacerA(liste, id, cibleId) {
  const i = liste.findIndex((x) => x.id === id);
  const k = liste.findIndex((x) => x.id === cibleId);
  if (i < 0 || k < 0 || i === k) return liste;
  const copie = [...liste];
  const [x] = copie.splice(i, 1);
  copie.splice(k, 0, x);
  return copie;
}

export const memeListe = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

// ── Raccourcis ─────────────────────────────────────────────────────────────

// Sans choix gardé : les quatre premiers modules du menu.
export const RACCOURCIS_PAR_DEFAUT = 4;
const HORS_RACCOURCIS = new Set(['dashboard', 'accueil']);

export function raccourcisAffiches(choisis, modulesDuMenu) {
  const menu = (modulesDuMenu || []).filter((m) => !HORS_RACCOURCIS.has(m.id));
  if (!Array.isArray(choisis)) return menu.slice(0, RACCOURCIS_PAR_DEFAUT);
  const parId = new Map(menu.map((m) => [m.id, m]));
  return choisis.map((id) => parId.get(id)).filter(Boolean);
}

// Combien de raccourcis montre chaque taille (le reste se règle dans le mode
// « Personnaliser »).
export const CAPACITE_RACCOURCIS = { petit: 2, moyen: 4, grand: 8, pleine: Infinity };

// Les modules du menu de la personne : le filtre de useVisibleNav (droits,
// modules de l'établissement, réservés au consultant), sans ses badges ni ses
// lectures. L'ordre est celui du menu, lu dans sa copie locale.
export function modulesDuMenu({ items, ordre, role, perms, defautsRole, actif }) {
  return (ordre || items).filter((item) => {
    if ((item.id === 'faq' || item.id === 'consultant_tools') && role !== 'consultant') return false;
    if (item.id === 'kds' && !['consultant', 'resp_cuisine', 'cuisinier'].includes(role)) return false;
    if (item.id === 'journal' && !['consultant', 'patron'].includes(role)) return false;
    if (!actif(item.permKey)) return false;
    const p = (perms || {})[item.permKey];
    if (p === false) return false;
    if (p === true) return true;
    return (defautsRole || {})[item.permKey] !== false;
  });
}
