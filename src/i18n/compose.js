// ─────────────────────────────────────────────────────────────────
// Ce que le glossaire ne peut pas porter mot pour mot : une date, un nombre au
// milieu d'une phrase, une suite de mots connus, un nom propre dans un libellé.
// Sans ce fichier, « 19 couverts », « 20 couverts » et « Mercredi 23 décembre »
// partent un par un au traducteur payant, chaque jour et dans chaque langue, et
// restent en français hors ligne. Avec lui, une entrée du glossaire sert à
// toutes les valeurs :
//   #        un nombre : « Dans # jours »
//   {x} {y}  ce qu'écrit l'équipe ou un client (un nom, un plat, une adresse) : il
//            garde son texte et ne part jamais au traducteur, « Supprimer {x} ».
//            {x} commence par une majuscule ou un chiffre, sauf entre guillemets :
//            « Supprimer la photo » est une phrase de l'app, pas un modèle.
//            {y} prend tout : à garder pour un modèle qui dit déjà plusieurs mots.
//   {m}      un mot de l'app ou une date, traduit à son tour : « Total {m} »
//   {n}      pareil, mais un mot inconnu garde son texte (un module renommé par la
//            maison, la raison d'un refus) : « Accès à {n} pour {x} »
// Fonctions pures, sans réseau ni DOM. Un texte non reconnu rend null.
// ─────────────────────────────────────────────────────────────────
import { DO_NOT_TRANSLATE, PLACE, aUnePlace, ditEnEntier, glossaryEntryCore, glossaryTable, isGlossaryReady, lookupGlossary, memeApostrophe } from './glossary.js';
import { LOCALES, dateEnClair, jourEtMois, moisEnClair, periodeEnClair } from './enClair.js';

// ── Dates ─────────────────────────────────────────────────────────
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURTS = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
const jourDe = (mot) => JOURS.findIndex((j) => j === mot.toLowerCase() || j.slice(0, 3) === mot.toLowerCase());
const moisDe = (mot) => { const m = mot.toLowerCase(); const i = MOIS.indexOf(m); return i < 0 ? MOIS_COURTS.indexOf(m) : i; };
const J = `(${JOURS.join('|')}|${JOURS.map((j) => j.slice(0, 3)).join('|')})\\.?`;
const M = `(${MOIS.join('|')}|${MOIS_COURTS.join('|')})\\.?`;
const HEURE = '(?:(,? | à )(\\d{1,2}(?::| h )\\d{2}|\\d{1,2} h))?';
const UN_JOUR = new RegExp(`^(?:${J},? )?(\\d{1,2})(?:er)? ${M}(?: (\\d{4}))?${HEURE}$`, 'iu');
const UN_MOIS = new RegExp(`^${M} (\\d{4})$`, 'iu');
const JOUR_CHIFFRE = new RegExp(`^${J} (\\d{1,2}(?:[./]\\d{1,2}(?:[./]\\d{2,4})?)?)$`, 'iu');
const PERIODE = new RegExp(`^(du )?(\\d{1,2})(?:er)?(?: ${M}(?: (\\d{4}))?)? au (\\d{1,2})(?:er)? ${M}(?: (\\d{4}))?$`, 'iu');

const deux = (n) => String(n).padStart(2, '0');
const iso = (a, m, j) => `${a}-${deux(m + 1)}-${deux(j)}`;
const existe = (a, m, j) => new Date(Date.UTC(a, m, j)).getUTCDate() === j;
const semaine = (a, m, j) => new Date(Date.UTC(a, m, j)).getUTCDay();
const majuscule = (texte) => texte.slice(0, 1).toUpperCase() + texte.slice(1);
const commeSource = (source, texte) => (/^\p{Lu}/u.test(source) ? majuscule(texte) : texte);
// Le point d'une abréviation revient avec les affixes du texte affiché.
const sansPoint = (texte) => texte.replace(/\.$/, '');
const abrege = (jour, langue, options) => new Intl.DateTimeFormat(LOCALES[langue], { ...options, timeZone: 'UTC' }).format(new Date(`${jour}T12:00:00Z`));

export function traduireDate(source, langue) {
  const texte = source.replace(/[\u00a0\u202f]/g, ' ');
  let t = UN_JOUR.exec(texte);
  if (t) {
    const [, motJour, chiffre, motMois, an, lien, heure] = t;
    const m = moisDe(motMois);
    const j = Number(chiffre);
    const jour = motJour ? jourDe(motJour) : -1;
    // Sans année, n'importe laquelle où ce jour tombe ce jour-là : elle ne s'écrit pas.
    const annees = an ? [Number(an)] : Array.from({ length: 28 }, (_, i) => 2000 + i);
    const a = annees.find((x) => existe(x, m, j) && (jour < 0 || semaine(x, m, j) === jour));
    if (a === undefined) return null;
    const court = motMois.length < MOIS[m].length || (motJour && motJour.length === 3);
    const le = iso(a, m, j);
    const dit = court
      ? abrege(le, langue, { ...(jour < 0 ? {} : { weekday: 'short' }), day: 'numeric', month: 'short', ...(an ? { year: 'numeric' } : {}) })
      : jour < 0 ? jourEtMois(le, langue, { annee: Boolean(an) }) : dateEnClair(le, langue, { annee: Boolean(an) });
    const quand = heure ? `${lien === ' à ' ? ', ' : lien}${heure.replace(/ h (?=\d)/, ':').replace(/ h$/, ':00')}` : '';
    return commeSource(texte, heure ? dit + quand : sansPoint(dit));
  }
  t = PERIODE.exec(texte);
  if (t) {
    const [, du, j1, mois1, an1, j2, mois2, an2] = t;
    const m2 = moisDe(mois2);
    const m1 = mois1 ? moisDe(mois1) : m2;
    const a2 = Number(an2) || 2027;
    const a1 = Number(an1) || (m1 > m2 ? a2 - 1 : a2);
    if (!existe(a1, m1, Number(j1)) || !existe(a2, m2, Number(j2))) return null;
    return commeSource(texte, periodeEnClair(iso(a1, m1, Number(j1)), iso(a2, m2, Number(j2)), langue, { annee: Boolean(an2), du: Boolean(du) }));
  }
  t = UN_MOIS.exec(texte);
  if (t) return commeSource(texte, moisEnClair(`${t[2]}-${deux(moisDe(t[1]) + 1)}`, langue));
  t = JOUR_CHIFFRE.exec(texte);
  if (t) {
    // Le 2 janvier 2000 est un dimanche.
    const le = iso(2000, 0, 2 + jourDe(t[1]));
    return `${commeSource(texte, sansPoint(abrege(le, langue, { weekday: t[1].length === 3 ? 'short' : 'long' })))} ${t[2]}`;
  }
  return null;
}

// ── Modèles du glossaire ──────────────────────────────────────────
// « 1 758,94 », « 23.12.2026 » et « 19:30 » comptent pour un seul nombre.
const NOMBRE = '\\d+(?:[ \\u00a0\\u202f]\\d{3}(?!\\d))*(?:[.,:/\'’]\\d+)*';
const NOMBRES = new RegExp(NOMBRE, 'g');
// Une place se lit comme une lettre : la ponctuation autour d'un modèle tombe
// comme celle du texte affiché (affixes.js), jamais la place elle-même.
const PLACES = { '#': 'ǂ', '{x}': 'ǁ', '{y}': 'ǃ', '{m}': 'ǀ', '{n}': 'ʘ' };
const NOM = 'ǁǃ';
/** Un modèle, chaque place écrite par sa lettre (aussi lu par scripts/check-glossary-parity.mjs). */
export const tenir = (texte) => texte.replace(PLACE, (place) => PLACES[place]);
const echapper = (texte) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]");
// {x} : une majuscule, un chiffre, un téléphone ou une adresse. Entre guillemets, tout.
const LIRE_NOM = '((?:[\\p{Lu}\\p{N}«+]|\\S+@)[^]*?)';
// La fin d'une phrase et le début d'une autre, jamais une abréviation (« Dr. Martin »).
const FIN_DE_PHRASE = /(?:\p{L}{4}|(?<!\p{L})(?:pas|ici|lui|fin|non)|\p{Lu}{2}|[\p{N})»])\. (?=\p{Lu})/gu;
const phrases = (texte) => {
  const bouts = [];
  let debut = 0;
  for (const { 0: fin, index } of texte.matchAll(FIN_DE_PHRASE)) {
    bouts.push(texte.slice(debut, index + fin.length - 2), '. ');
    debut = index + fin.length;
  }
  return [...bouts, texte.slice(debut)];
};

const lus = {};
function modeles(langue) {
  if (lus[langue]) return lus[langue];
  const nombres = new Map();
  const libelles = [];
  for (const [fr, traduit] of Object.entries(glossaryTable(langue))) {
    if (!aUnePlace(fr)) continue;
    const { core, out: dit } = glossaryEntryCore(tenir(fr), tenir(traduit));
    if (!/[ǁǃǀʘ]/.test(core)) { nombres.set(memeApostrophe(core), dit); continue; }
    const places = [];
    const source = core.split(/([ǂǁǃǀʘ])/).map((bout, i, tout) => {
      if (i % 2 === 0) return echapper(bout);
      places.push(bout);
      if (bout === 'ǂ') return `(${NOMBRE})`;
      const libre = bout !== 'ǁ' || /« $/.test(tout[i - 1]) || (i === 1 && fr.startsWith('«'));
      return libre ? '([^]+?)' : LIRE_NOM;
    }).join('');
    libelles.push({ dit, places, fixe: core.replace(/[ǂǁǃǀʘ]/g, '').length, lire: new RegExp(`^${source}$`, 'u') });
  }
  // Le modèle qui dit le plus de mots d'abord : « Supprimer le dossier {x} » avant « Supprimer {x} ».
  libelles.sort((a, b) => b.fixe - a.fixe);
  lus[langue] = { nombres, libelles };
  return lus[langue];
}

// « 23.12.2026 à 19:30 » dit un moment, « 08:00 à 12:00 » une plage.
const MOMENT = /^(\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?) à (\d{1,2}(?::\d{2}| h(?: \d{2})?))$/;
const UNE_BORNE = /^-?\d+(?:[:.,]\d+)?(?: h(?: \d{2})?)?$/;

/** Le « à » seul dans son nœud, entre deux heures ou deux nombres : « to », « bis ». Sinon null. */
export function motDePlage(avant, apres, langue) {
  const bornes = [avant, apres].map((t) => String(t || '').trim());
  if (!isGlossaryReady(langue) || !bornes.every((b) => UNE_BORNE.test(b)) || bornes[0].includes(':') !== bornes[1].includes(':')) return null;
  return modeles(langue).nombres.get('ǂ à ǂ')?.replace(/ǂ/g, '').trim() || null;
}

function traduireNombres(texte, langue) {
  const moment = MOMENT.exec(texte);
  if (moment) return `${moment[1]} ${lookupGlossary('à', langue)} ${moment[2]}`;
  const nombres = texte.match(NOMBRES);
  if (!nombres) return null;
  const { nombres: connus } = modeles(langue);
  const cle = memeApostrophe(texte.replace(NOMBRES, 'ǂ'));
  const enTete = connus.get(cle.slice(0, 1).toLowerCase() + cle.slice(1));
  // Un nombre en tête ou en queue se passe de modèle : « 19 couverts » est « couverts ».
  const modele = connus.get(cle) ?? (enTete ? majuscule(enTete) : lookupGlossary(texte.replace(NOMBRES, '#'), langue)?.replace(/#/g, 'ǂ'));
  if (!modele || modele.split('ǂ').length !== nombres.length + 1) return null;
  let i = 0;
  return modele.replace(/ǂ/g, () => nombres[i++]);
}

/** Un nombre et son unité, sans mot à traduire : « CHF 39.20 », « 5 kg », « 19:00 ». */
export const sansMot = (texte) => {
  const mots = texte.replace(NOMBRES, ' ').split(/[^\p{L}\p{N}°%]+/u).filter(Boolean);
  return mots.every((mot) => DO_NOT_TRANSLATE.has(mot));
};

// ── Une suite de morceaux connus ──────────────────────────────────
const morceau = (texte, langue) => lookupGlossary(texte, langue) ?? traduireDate(texte, langue) ?? traduireNombres(texte, langue) ?? (sansMot(texte) ? texte : null);

function traduireSuite(morceaux, langue, un) {
  if (morceaux.length < 3 || morceaux.length > 25) return null;
  let dit = '';
  for (let i = 0; i < morceaux.length; i += 1) {
    // L'espace devant deux points ou un point-virgule est française.
    if (i % 2) { dit += morceaux[i] === ' et ' ? ` ${lookupGlossary('et', langue)} ` : morceaux[i].replace(/^ ([:;]) $/, '$1 '); continue; }
    const m = un(morceaux[i], langue);
    if (m === null) return null;
    dit += m;
  }
  return dit;
}
// Les grandes coupures d'abord : « Patron / Directeur » est un seul rôle.
const unOuDeux = (texte, langue) => morceau(texte, langue) ?? traduireSuite(texte.split(/( \/ | et )/), langue, morceau);
const traduireListe = (texte, langue) => traduireSuite(texte.split(/(, | : | ; )/), langue, unOuDeux)
  ?? traduireSuite(texte.split(/( \/ | et )/), langue, morceau);

// ── Un nom dans un libellé ────────────────────────────────────────
function traduireLibelle(texte, langue) {
  for (const { dit, places, lire } of modeles(langue).libelles) {
    const t = lire.exec(texte);
    if (!t) continue;
    const valeurs = {};
    const nombres = [];
    const connu = places.every((place, i) => {
      if (place === 'ǂ') { nombres.push(t[i + 1]); return true; }
      const dedans = t[i + 1];
      if (NOM.includes(place)) valeurs[place] = phrases(dedans).length > 1 ? null : dedans;
      else valeurs[place] = morceau(dedans, langue) ?? traduireCompose(dedans, langue) ?? (place === 'ʘ' ? dedans : null);
      return valeurs[place] !== null;
    });
    if (!connu) continue;
    let i = 0;
    return dit.replace(/[ǂǁǃǀʘ]/g, (place) => (place === 'ǂ' ? nombres[i++] : valeurs[place]));
  }
  return null;
}

// ── Ponctuation ───────────────────────────────────────────────────
// Le moteur remet autour d'une traduction la ponctuation du français. Une citation
// entière prend les guillemets de la langue ; ouverte dans un nœud et fermée dans un
// autre, elle garde ceux du français des deux côtés. L'espace devant « ? », « ! »,
// « : » et « ; » est française : les cinq langues n'en mettent pas.
export const ponctuation = (texte, langue) => (/[«»]|\s[?!:;]/.test(texte)
  ? texte
    .replace(/[«“]\s?([^«»“”]*?)\s?[»”]/g, langue === 'en' ? '“$1”' : '«$1»')
    .replace(/(\S)\s+(?=[?!:;](?:\s|$))/g, '$1')
  : texte);

// La traduction entre ses affixes. Le point d'une abréviation ne revient pas derrière une
// traduction qui a le sien (« sem. » donne « Wo. ») ni derrière un mot entier (« auj. » donne « heute »).
export const assembler = (pre, dit, post, langue, source = '') => {
  const sansLePoint = /^\.(?!\.)/.test(post) && (dit.endsWith('.') || ditEnEntier(source, langue));
  return ponctuation(pre + dit + (sansLePoint ? post.slice(1) : post), langue);
};

// « : » seul dans son nœud, entre un titre et un nom : l'espace devant est française aussi.
export const signeSeul = (texte) => texte.replace(/^\s+(?=[?!:;]\s*$)/, '');

// ── Tout ensemble ─────────────────────────────────────────────────
const traduirePhrase = (texte, langue) => traduireDate(texte, langue) ?? traduireNombres(texte, langue) ?? traduireListe(texte, langue) ?? traduireLibelle(texte, langue);
const dejaDit = {};
const PLAFOND = 4000;

/**
 * Traduction d'un texte que le glossaire ne connaît pas tel quel.
 * @param {string} texte cœur affiché, sans ses affixes (affixes.js)
 * @param {'en'|'es'|'de'|'it'|'pt'} langue
 * @returns {string|null} null quand un morceau reste inconnu
 */
export function traduireCompose(texte, langue) {
  if (!isGlossaryReady(langue)) return null;
  const memoire = (dejaDit[langue] ||= new Map());
  if (memoire.has(texte)) return memoire.get(texte);
  // Plusieurs phrases à la suite, chacune connue ; sinon le texte entier.
  const dit = traduireSuite(phrases(texte), langue, (phrase) => lookupGlossary(phrase, langue) ?? traduirePhrase(phrase, langue))
    ?? traduirePhrase(texte, langue);
  if (memoire.size >= PLAFOND) memoire.clear();
  memoire.set(texte, dit);
  return dit;
}
