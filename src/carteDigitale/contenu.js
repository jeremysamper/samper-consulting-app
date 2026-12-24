// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 2 : forme du contenu d'une version (contrat C-5).
//
// Une version de carte digitale porte tout son contenu dans un jsonb :
//   { volets: [{ id, titre, du, au, rubriques: [{ id, titre, articles: [
//     { id, plat_id, nom, description, prix: [{ libelle, chf }], photo,
//       regimes, en_avant } ] }] }] }
// Toute autre clé est refusée, à tout niveau. La base tient la même règle
// (contrainte check par carte_digitale_contenu_valide) ; celle-ci la dit en
// phrases avant l'envoi.
//
// Util pur : ni React, ni DOM, ni pont SB. Le lot 3 l'importera depuis api/.
// Testé par contenu.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const REGIMES = ['vegetarien', 'vegetalien', 'sans_gluten'];
export const LIBELLES_REGIMES = { vegetarien: 'Végétarien', vegetalien: 'Végétalien', sans_gluten: 'Sans gluten' };

export const LIMITES = {
  volets: 12,
  rubriques: 40,
  articles: 150,
  prix: 6,
  titre: 80,
  nom: 120,
  description: 600,
  libelle: 40,
  photo: 500,
  chf: 10000,
  octets: 400 * 1024,
};

const CLES = {
  racine: ['volets'],
  volet: ['id', 'titre', 'du', 'au', 'rubriques'],
  rubrique: ['id', 'titre', 'articles'],
  article: ['id', 'plat_id', 'nom', 'description', 'prix', 'photo', 'regimes', 'en_avant'],
  prix: ['libelle', 'chf'],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

export const estUuid = (v) => typeof v === 'string' && UUID.test(v);

// Jour « AAAA-MM-JJ » qui existe au calendrier (pas de 2026-02-30).
export function jourValide(v) {
  if (typeof v !== 'string' || !JOUR.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// Longueur en caractères, comme char_length de la base (pas en unités UTF-16).
export const longueur = (v) => [...v].length;

// Texte qui n'est pas fait que d'espaces (btrim de la base n'ôte que l'espace).
const nonBlanc = (v) => typeof v === 'string' && /[^ ]/.test(v);

// Adresse d'une photo, même règle que la base (et que les QR) : ASCII visible,
// sans barre oblique inverse, https://hôte[:port][/...]. La saisie passe par
// new URL(saisie).href avant d'être posée.
const PHOTO = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$/;
export function photoValide(v) {
  return typeof v === 'string' && longueur(v) <= LIMITES.photo && /^[!-~]+$/.test(v) && !v.includes('\\') && PHOTO.test(v);
}

// Adresse saisie ramenée à la forme que la base lit, ou null si illisible.
export function photoNormalisee(saisie) {
  const t = typeof saisie === 'string' ? saisie.trim() : '';
  if (!t) return null;
  try {
    const href = new URL(t).href;
    return photoValide(href) ? href : null;
  } catch { return null; }
}

// Montant en CHF : nombre de 0 à 10 000, deux décimales au plus, lues sur le
// nombre tel qu'il part en JSON (0.1 + 0.2 part avec 17 décimales : refusé,
// comme la base le refuse).
export function chfValide(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > LIMITES.chf) return false;
  const s = String(v);
  if (/e/i.test(s)) return v === 0;
  const decimales = s.split('.')[1];
  return !decimales || decimales.length <= 2;
}

// Montant ramené à deux décimales (prix des fiches, saisie), ou null.
export function arrondiChf(v) {
  const n = typeof v === 'string' ? Number(v.replace(',', '.').trim()) : Number(v);
  if (v == null || v === '' || !Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

const texteDe = (v) => (typeof v === 'string' ? v.trim() : '');
const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Séparateurs de structure : le texte d'un jsonb met une espace après chaque
// « : » de clé et chaque « , » entre éléments ou clés.
function separateurs(v) {
  if (Array.isArray(v)) return Math.max(0, v.length - 1) + v.reduce((n, x) => n + separateurs(x), 0);
  if (v !== null && typeof v === 'object') {
    const cles = Object.keys(v).filter((k) => v[k] !== undefined);
    return cles.length + Math.max(0, cles.length - 1) + cles.reduce((n, k) => n + separateurs(v[k]), 0);
  }
  return 0;
}

// Taille du contenu en octets, mesurée comme la base (octet_length du texte
// du jsonb) : JSON.stringify en UTF-8, plus un octet par séparateur.
export function tailleContenu(contenu) {
  const s = JSON.stringify(contenu ?? null);
  const octets = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : unescape(encodeURIComponent(s)).length;
  return octets + separateurs(contenu ?? null);
}

// Identifiant neuf (uuid v4). Le navigateur et Node 22 ont crypto.randomUUID.
export function idNeuf() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const h = () => Math.floor(Math.random() * 16).toString(16);
  const t = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx';
  return t.replace(/[xy]/g, (c) => (c === 'x' ? h() : ((8 + Math.floor(Math.random() * 4)).toString(16))));
}

export const contenuVide = () => ({ volets: [] });
export const nouveauVolet = (titre = 'La carte', nouvelId = idNeuf) => ({ id: nouvelId(), titre, du: null, au: null, rubriques: [] });
export const nouvelleRubrique = (titre = 'Rubrique', nouvelId = idNeuf) => ({ id: nouvelId(), titre, articles: [] });
export const nouvelArticle = (champs = {}, nouvelId = idNeuf) => ({
  id: nouvelId(),
  plat_id: null,
  nom: '',
  description: null,
  prix: [],
  photo: null,
  regimes: [],
  en_avant: false,
  ...champs,
});

// Où se trouve une erreur, en mots : « Volet 2 (Les vins), rubrique 1, article 3 (Tartare) ».
function lieu(iv, volet, ir, rubrique, ia, article) {
  const nomme = (n, x) => (texteDe(x?.titre || x?.nom) ? `${n} (${texteDe(x.titre || x.nom)})` : n);
  const parts = [];
  if (iv != null) parts.push(nomme(`Volet ${iv + 1}`, volet));
  if (ir != null) parts.push(nomme(`rubrique ${ir + 1}`, rubrique));
  if (ia != null) parts.push(nomme(`article ${ia + 1}`, article));
  return parts.join(', ');
}

function clesEnTrop(obj, permises) {
  return Object.keys(obj).filter((k) => !permises.includes(k));
}

function clesManquantes(obj, attendues) {
  return attendues.filter((k) => !Object.prototype.hasOwnProperty.call(obj, k));
}

// Valide un contenu entier. Rend { ok, erreurs: [{ chemin, message }] } :
// chemin dit où (« volets[1].rubriques[0].articles[2].prix »), message le dit
// en phrase simple. Une forme fausse à un niveau arrête la descente sous lui.
export function validerContenu(contenu) {
  const erreurs = [];
  const err = (chemin, message) => erreurs.push({ chemin, message });

  if (!estObjet(contenu)) {
    err('', 'Nous n’avons pas pu lire ce contenu de la carte.');
    return { ok: false, erreurs };
  }
  clesEnTrop(contenu, CLES.racine).forEach((k) => err(k, `Champ inconnu « ${k} » : il n’a pas sa place dans une carte.`));
  if (!Array.isArray(contenu.volets)) {
    err('volets', 'La carte n’a pas de liste de volets.');
    return { ok: false, erreurs };
  }
  if (contenu.volets.length > LIMITES.volets) err('volets', `Une carte compte ${LIMITES.volets} volets au plus.`);

  contenu.volets.forEach((volet, iv) => {
    const cv = `volets[${iv}]`;
    if (!estObjet(volet)) { err(cv, `${lieu(iv)} : forme illisible.`); return; }
    const ici = lieu(iv, volet);
    clesEnTrop(volet, CLES.volet).forEach((k) => err(`${cv}.${k}`, `${ici} : champ inconnu « ${k} ».`));
    clesManquantes(volet, CLES.volet).forEach((k) => err(`${cv}.${k}`, `${ici} : le champ « ${k} » manque.`));
    if (!estUuid(volet.id)) err(`${cv}.id`, `${ici} : identifiant invalide.`);
    if (!nonBlanc(volet.titre)) err(`${cv}.titre`, `${ici} : donnez un titre au volet.`);
    else if (longueur(volet.titre) > LIMITES.titre) err(`${cv}.titre`, `${ici} : le titre dépasse ${LIMITES.titre} caractères.`);
    const du = volet.du ?? null;
    const au = volet.au ?? null;
    if (du !== null && !jourValide(du)) err(`${cv}.du`, `${ici} : la date de début est invalide.`);
    if (au !== null && !jourValide(au)) err(`${cv}.au`, `${ici} : la date de fin est invalide.`);
    if ((du === null) !== (au === null)) err(`${cv}.du`, `${ici} : donnez les deux dates, ou aucune.`);
    else if (du !== null && jourValide(du) && jourValide(au) && au < du) err(`${cv}.au`, `${ici} : la date de fin précède la date de début.`);
    if (!Array.isArray(volet.rubriques)) { err(`${cv}.rubriques`, `${ici} : la liste des rubriques manque.`); return; }
    if (volet.rubriques.length > LIMITES.rubriques) err(`${cv}.rubriques`, `${ici} : ${LIMITES.rubriques} rubriques au plus par volet.`);

    volet.rubriques.forEach((rubrique, ir) => {
      const cr = `${cv}.rubriques[${ir}]`;
      if (!estObjet(rubrique)) { err(cr, `${lieu(iv, volet, ir)} : forme illisible.`); return; }
      const icr = lieu(iv, volet, ir, rubrique);
      clesEnTrop(rubrique, CLES.rubrique).forEach((k) => err(`${cr}.${k}`, `${icr} : champ inconnu « ${k} ».`));
      clesManquantes(rubrique, CLES.rubrique).forEach((k) => err(`${cr}.${k}`, `${icr} : le champ « ${k} » manque.`));
      if (!estUuid(rubrique.id)) err(`${cr}.id`, `${icr} : identifiant invalide.`);
      if (!nonBlanc(rubrique.titre)) err(`${cr}.titre`, `${icr} : donnez un titre à la rubrique.`);
      else if (longueur(rubrique.titre) > LIMITES.titre) err(`${cr}.titre`, `${icr} : le titre dépasse ${LIMITES.titre} caractères.`);
      if (!Array.isArray(rubrique.articles)) { err(`${cr}.articles`, `${icr} : la liste des articles manque.`); return; }
      if (rubrique.articles.length > LIMITES.articles) err(`${cr}.articles`, `${icr} : ${LIMITES.articles} articles au plus par rubrique.`);

      rubrique.articles.forEach((article, ia) => {
        const ca = `${cr}.articles[${ia}]`;
        if (!estObjet(article)) { err(ca, `${lieu(iv, volet, ir, rubrique, ia)} : forme illisible.`); return; }
        const ica = lieu(iv, volet, ir, rubrique, ia, article);
        clesEnTrop(article, CLES.article).forEach((k) => err(`${ca}.${k}`, `${ica} : champ inconnu « ${k} ».`));
        clesManquantes(article, CLES.article).forEach((k) => err(`${ca}.${k}`, `${ica} : le champ « ${k} » manque.`));
        if (!estUuid(article.id)) err(`${ca}.id`, `${ica} : identifiant invalide.`);
        if (article.plat_id !== null && article.plat_id !== undefined && (typeof article.plat_id !== 'string' || !article.plat_id || longueur(article.plat_id) > 200)) {
          err(`${ca}.plat_id`, `${ica} : le plat lié est invalide.`);
        }
        if (!nonBlanc(article.nom)) err(`${ca}.nom`, `${ica} : donnez un nom à l’article.`);
        else if (longueur(article.nom) > LIMITES.nom) err(`${ca}.nom`, `${ica} : le nom dépasse ${LIMITES.nom} caractères.`);
        if (article.description !== null && article.description !== undefined) {
          if (typeof article.description !== 'string') err(`${ca}.description`, `${ica} : la description est illisible.`);
          else if (longueur(article.description) > LIMITES.description) err(`${ca}.description`, `${ica} : la description dépasse ${LIMITES.description} caractères.`);
        }
        if (!Array.isArray(article.prix)) err(`${ca}.prix`, `${ica} : la liste des prix manque.`);
        else {
          if (article.prix.length > LIMITES.prix) err(`${ca}.prix`, `${ica} : ${LIMITES.prix} prix au plus.`);
          article.prix.forEach((p, ip) => {
            const cp = `${ca}.prix[${ip}]`;
            if (!estObjet(p)) { err(cp, `${ica} : prix ${ip + 1} illisible.`); return; }
            clesEnTrop(p, CLES.prix).forEach((k) => err(`${cp}.${k}`, `${ica} : prix ${ip + 1}, champ inconnu « ${k} ».`));
            clesManquantes(p, CLES.prix).forEach((k) => err(`${cp}.${k}`, `${ica} : prix ${ip + 1}, le champ « ${k} » manque.`));
            if (typeof p.libelle !== 'string') err(`${cp}.libelle`, `${ica} : prix ${ip + 1}, le libellé est illisible.`);
            else if (longueur(p.libelle) > LIMITES.libelle) err(`${cp}.libelle`, `${ica} : prix ${ip + 1}, le libellé dépasse ${LIMITES.libelle} caractères.`);
            if (!chfValide(p.chf)) err(`${cp}.chf`, `${ica} coûte actuellement ${p.chf ?? '?'}. Saisissez un prix de 0 à 10 000 CHF avec deux décimales au maximum.`);
          });
        }
        if (article.photo !== null && article.photo !== undefined && !photoValide(article.photo)) {
          err(`${ca}.photo`, `${ica} Utilisez un lien photo https sans espace ni accent. Limite de ${LIMITES.photo} caractères.`);
        }
        if (!Array.isArray(article.regimes)) err(`${ca}.regimes`, `${ica} : la liste des régimes manque.`);
        else if (article.regimes.some((r) => !REGIMES.includes(r)) || new Set(article.regimes).size !== article.regimes.length) {
          err(`${ca}.regimes`, `${ica} : régime inconnu ou répété.`);
        }
        if (typeof article.en_avant !== 'boolean') err(`${ca}.en_avant`, `${ica} : la mise en avant est illisible.`);
      });
    });
  });

  if (!erreurs.length && tailleContenu(contenu) > LIMITES.octets) {
    err('', 'La carte est trop lourde (400 Ko au plus). Raccourcissez des descriptions ou partagez-la en deux versions.');
  }
  return { ok: erreurs.length === 0, erreurs };
}

// Tous les articles d'un contenu, à plat, avec leur volet et leur rubrique.
export function articlesDe(contenu) {
  const sortie = [];
  (contenu?.volets || []).forEach((volet, iv) => (volet?.rubriques || []).forEach((rubrique, ir) => (rubrique?.articles || []).forEach((article, ia) => {
    sortie.push({ article, volet, rubrique, iv, ir, ia });
  })));
  return sortie;
}

// Copie profonde d'un contenu (les écrans le modifient sans toucher l'original).
export const copieContenu = (contenu) => JSON.parse(JSON.stringify(contenu ?? contenuVide()));
