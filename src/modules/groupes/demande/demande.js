// ─────────────────────────────────────────────────────────────────────────────
// Une demande de groupe, du premier mot au téléphone jusqu'au groupe confirmé :
// le modèle, sans React ni base. L'écran, la file hors ligne et les essais
// passent par ces fonctions.
//
// La note se relit en entier à chaque frappe : ce qu'elle dit remplit les cases,
// ce qu'on y efface les vide. Une case remplie à la main n'est plus jamais
// touchée par la lecture (`mains`).
// ─────────────────────────────────────────────────────────────────────────────

import { sortAllergenes } from '../../../utils/allergenes.js';
import { accorder, deplacerRepas, genreMoment, heurePrincipale, lireMoments, momentEnClair, suivreLaCase } from '../deroule.js';
import { normalizeSearch } from '../../../utils/searchText.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { joursDe } from './disponibilite.js';
import { momentsDits, reprendreDeroule, suivreLaNote } from './momentsDits.js';
import { dansLeDeroule, questionsPour, reponsesEnClair, reponsesLues, typeDe } from './questions.js';

// « Liste jointe. Une allergie aux noix » : un point entre deux textes, jamais
// deux.
export const enPhrases = (textes) => textes.map((x) => String(x || '').trim().replace(/[.\s]+$/, '')).filter(Boolean).join('. ');

export const STATUTS_DEMANDE = ['en_cours', 'a_rappeler', 'option', 'confirmee', 'perdue'];
// Une demande encore vivante : on la montre, elle attend quelqu'un.
export const estOuverte = (d) => d.statut === 'en_cours' || d.statut === 'a_rappeler' || d.statut === 'option';

// La saisie a rejoint une autre demande ou un groupe : elle ne compte plus.
export const DOUBLON = 'Doublon';
export const MOTIFS_PERDUE = ['Date prise', 'Trop cher', 'A choisi ailleurs', 'Projet annulé', 'Sans nouvelles'];

// Les cases que la lecture d'une note remplit, et leur valeur vide.
const VIDES = {
  type: '', occasion: '', age: null,
  dates: [], periode: null, nbJours: null,
  heure: '', heureFin: '', moment: '',
  nbMin: null, nbMax: null, nbApero: null, enfants: null, vegetariens: null,
  nom: '', telephone: '', email: '', langue: '',
  budget: null, menuDit: null, allergenesIds: [], allergiesNote: '', chambres: null, surprise: null,
  // Les moments de la journée (deroule.js) : heure, lieu, nombre, plats.
  deroule: [],
};
// Des cases qui vont ensemble : corriger l'une tient l'autre.
const LIEES = { periode: 'dates', nbMin: 'nb', nbMax: 'nb', moment: 'heure' };
const cle = (champ) => LIEES[champ] || champ;

export function nouvelleDemande({ id, date = null, maintenant = null, auteur = '' }) {
  return {
    id, statut: 'en_cours', note: '', ...VIDES,
    dates: date ? [{ date, fin: null, jourDit: null }] : [],
    // Le jour touché dans le calendrier : la date tant que la note n'en dit pas
    // une autre.
    dateInitiale: date,
    // `menuType` : le menu vient d'un autre type que celui du groupe.
    menuNumero: null, menuType: null, modifications: '', lues: {}, reponses: {}, reste: [], demandes: [], brigade: null,
    // Ce qu'un ancien groupe apprend du client : vaut tant que la note ne dit pas
    // autre chose.
    acquis: {},
    // Les groupes que cette demande reporte, un par jour : à la confirmation, ils
    // reviennent avec leurs plats, leur devis et leurs factures.
    reporteDe: [],
    // `rdv` : c'est le client qui vient (visite, dégustation), au lieu d'un rappel.
    suite: '', echeanceDate: null, echeanceHeure: '', rdv: false, motif: '',
    // Un rappel ou un délai lus dans la note, pas encore notés. `dits` : tous ceux
    // qu'elle contient, mot pour mot ; `faits` : ceux des appels d'avant.
    luRappel: null, luLimite: null, dits: [], faits: [],
    // La clé de chaque groupe à créer, par jour : une confirmation reprise après
    // une coupure retrouve les mêmes.
    mains: [], cles: {}, groupeIds: [], devisId: null,
    // Notée par une version d'avant le déroulé : ce qui y manque n'a pas été
    // effacé, il n'a jamais été gardé.
    ancienne: false,
    // La dernière note lue par cette version, quand une ancienne l'a corrigée depuis.
    noteLue: null,
    auteur, creeLe: maintenant, majLe: maintenant,
  };
}

// La lecture d'une note, posée sur la demande sans toucher à ce qui a été
// rempli à la main. `avant` : la lecture précédente. Ce qu'elles disent toutes
// les deux reste comme c'était : une note écrite lundi (« samedi ») garde sa date
// quand on la complète jeudi.
const pareil = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const finDuSejour = (date, jours) => (jours > 1 ? zurichAjouterJours(date, jours - 1) : null);
// Ce que le déroulé change dans les cases : un repas de 80 après un apéritif de
// 120 ne se lit plus comme avant.
const AVEC_LE_DEROULE = new Set(['deroule', 'heure', 'heureFin', 'type', 'nbMin', 'nbMax', 'nbApero']);
// « Apéro à 18 h », dit d'un mariage que l'on refait : son apéritif, pas un
// apéritif dînatoire.
function sansFauxType(lu, connus, note) {
  const faux = lu?.type === 'apero_dinatoire' && connus.some((m) => genreMoment(m.titre) === 'repas') && !/dinatoire/.test(normalizeSearch(note));
  return faux ? { ...lu, type: undefined } : lu;
}
export function fusionner(d, lue, lueAvant = null) {
  const tenues = new Set(d.mains);
  const connus = (tenues.has('deroule') ? d.deroule : d.acquis?.deroule) || [];
  const [lu, avant] = [lue, lueAvant].map((x) => sansFauxType(x, connus, d.note));
  // « Le soir » : l'heure de l'ancien groupe ne vaut plus.
  const acquis = lu.moment && !lu.heure ? { ...d.acquis, heure: '' } : d.acquis || {};
  // Une demande notée avant le déroulé : sa note le dit déjà, il n'a jamais été
  // rangé.
  const aRanger = !tenues.has('deroule') && !d.deroule.length && lu.deroule?.length > 0;
  const neuf = (champ) => !avant || !pareil(lu[champ], avant[champ]) || (aRanger && AVEC_LE_DEROULE.has(champ));
  const suite = { ...d, reste: lu.reste || [], demandes: lu.demandes || [], dits: lu.dits || [] };
  if (neuf('rappel')) suite.luRappel = lu.rappel || null;
  if (neuf('limite')) suite.luLimite = lu.limite || null;
  Object.entries(VIDES).forEach(([champ, vide]) => {
    if (!tenues.has(cle(champ)) && neuf(champ)) suite[champ] = lu[champ] ?? acquis[champ] ?? vide;
  });
  // Un déroulé corrigé à la main reste : l'heure de la note déplace son repas, et
  // un moment qu'il n'a pas s'écrit pour la brigade.
  if (tenues.has('deroule')) {
    // Tout repart du déroulé tel qu'on l'a corrigé, et de ce que la note disait à
    // ce moment-là : « apéro à 18 », en route vers « 18 h », ne laisse rien.
    const repere = d.repere || { deroule: d.deroule, heure: d.heure, lu: avant, reste: d.reste };
    const suivi = suivreLaNote({ ...d, ...repere }, lu, repere.lu, suite.type);
    const { deroule, heure } = suivi;
    // Renommé ou retiré à la main : il ne revient pas. Celui que la brigade lisait déjà reste.
    const ecrit = (m) => (repere.reste || []).some((x) => genreMoment(x) === genreMoment(m.titre) || x.includes(m.titre));
    const retire = (m) => suivi.dejaDits.some((x) => x.titre === m.titre && x.heure === m.heure && !ecrit(x));
    const neufs = suivi.neufs.filter((m) => !retire(m));
    if (!tenues.has('heure')) suite.heure = heure || repere.heure;
    suite.deroule = deplacerRepas(deroule, repere.heure, suite.heure, suite.type);
    suite.repere = repere;
    if (lu.autreHeure && suite.heure !== lu.heure) suite.reste = lu.autreHeure;
    if (lu.deroule?.length) suite.reste = [...suite.reste, ...neufs.map((m) => enUneLigne(m, suite.nbMax)).filter((x) => !suite.reste.includes(x))];
    else suite.reste = sansLeSeul(suite.reste, lu, d.deroule, suite.type, neufs.length > 0);
  } else {
    // Celui d'un ancien groupe : les heures dites cette fois vont à leurs moments.
    let dite = lu.heure;
    if (d.acquis?.deroule?.length) {
      const repris = reprendreDeroule(d.acquis, lu, suite.type);
      suite.deroule = repris.deroule;
      dite = repris.heure;
      if (!tenues.has('heure')) suite.heure = repris.heure;
      suite.reste = sansLeSeul(suite.reste, lu, d.acquis.deroule, suite.type);
    }
    // Une heure corrigée à la main déplace le repas de la note, une seule fois : le
    // déroulé que la case a déjà déplacé n'est pas relu.
    if (tenues.has('heure') && suite.deroule !== d.deroule) suite.deroule = suivreLaCase(suite.deroule, dite, suite.heure, suite.type);
  }
  // Une allergie connue ne s'efface pas parce qu'une autre est dite.
  if (acquis.allergenesIds?.length && !tenues.has('allergenesIds')) suite.allergenesIds = sortAllergenes([...new Set([...acquis.allergenesIds, ...(lu.allergenesIds || [])])]);
  if (acquis.allergiesNote && !tenues.has('allergiesNote') && lu.allergiesNote) suite.allergiesNote = enPhrases([acquis.allergiesNote, lu.allergiesNote]);
  if (!tenues.has('dates') && !suite.dates.length && !suite.periode && d.dateInitiale) {
    suite.dates = [{ date: d.dateInitiale, fin: null, jourDit: null }];
  }
  // « Trois jours », dit après avoir touché la date.
  if (neuf('nbJours') && suite.dates.length === 1 && (tenues.has('dates') || !lu.dates?.length)) {
    const [jour] = suite.dates;
    if (jour.fin === finDuSejour(jour.date, avant?.nbJours)) suite.dates = [{ ...jour, fin: finDuSejour(jour.date, lu.nbJours) }];
  }
  suite.lues = reponsesLues(suite);
  return suite;
}

// Ce que la note disait à l'ouverture. Une ancienne version l'a corrigée depuis ? Elle y a
// déjà lu ses dates : « samedi » garde son jour, seul le reste se relit.
export function lectureDepart(d, lire) {
  const { dates, periode, rappel, limite } = lire(d.note || '');
  return { ...lire(d.noteLue ?? d.note ?? ''), dates, periode, rappel, limite };
}

// Une note corrigée sur une ancienne version : le déroulé gardé par la base est celui
// d'avant, la note se relit entièrement.
export function relireLaNote(d) {
  if (typeof d.noteLue !== 'string') return d;
  const suite = { ...d, noteLue: null };
  if (!d.mains.includes('deroule')) return { ...suite, deroule: [] };
  return d.mains.includes('heure') ? suite : { ...suite, heure: heurePrincipale(d.deroule, d.type) || d.heure };
}

const enUneLigne = (m, nbGroupe) => momentEnClair(m, { nbGroupe }).replace(/ {2,}/g, ' ');
// « Gâteau à 23 h » a rejoint le déroulé : il n'en reste rien à lire. Sa phrase
// entière va à la brigade quand il n'y est pas, ou quand elle dit autre chose.
function sansLeSeul(reste, lu, connus, type, entiere = false) {
  if (lu.deroule?.length || !momentsDits(lu, connus, type).length) return reste;
  const { dite, autour } = lu.seul;
  const autres = reste.filter((x) => !dite.toLowerCase().includes(x.toLowerCase()));
  return entiere || autour ? [...autres, dite] : autres;
}

// « Menu 2 », « le menu à 98 » : celui de la maison, s'il n'y en a qu'un.
export function menuDuChoix(dit, menus) {
  const trouves = dit ? menus.filter((m) => (dit.numero ? m.numero === dit.numero : Number(m.prixPax) === dit.prix)) : [];
  return trouves.length === 1 ? trouves[0].numero : null;
}

// Le menu dit, dans ceux du type ; un type sans menu cherche dans les autres.
export function menuDitPour(dit, type, { siens = [], autres = [] }) {
  const numero = menuDuChoix(dit, siens);
  if (numero || siens.length || !type) return { menuNumero: numero, menuType: null };
  const trouves = dit ? autres.filter((m) => menuDuChoix(dit, [m])) : [];
  return trouves.length === 1 ? { menuNumero: trouves[0].numero, menuType: trouves[0].typeGroupe } : { menuNumero: null, menuType: null };
}

// Le type du groupe change : un menu pris ailleurs reste, celui de l'ancien type
// aussi quand le nouveau n'en a aucun.
export function menuApresType(d, type, avecMenus) {
  if (!d.menuNumero) return { menuNumero: null, menuType: null };
  const origine = d.menuType || typeDe(d);
  if (origine === type) return { menuNumero: d.menuNumero, menuType: null };
  return d.menuType || !avecMenus ? { menuNumero: d.menuNumero, menuType: origine || null } : { menuNumero: null, menuType: null };
}

// Une case remplie à la main.
export function poser(d, champs) {
  const mains = new Set(d.mains);
  const poses = accorder(d, champs);
  Object.keys(champs).forEach((c) => { if (c in VIDES) mains.add(cle(c)); });
  const suite = { ...d, ...poses, mains: [...mains] };
  if ('deroule' in champs || 'heure' in champs) suite.repere = null;
  suite.lues = reponsesLues(suite);
  return suite;
}

export function repondre(d, question, valeurs) {
  const reponses = { ...d.reponses, [question]: valeurs };
  return { ...d, reponses };
}

// ── Ce que la demande dit d'elle-même ──────────────────────────────────────
// Le jour retenu : le seul, ou aucun tant que le client hésite entre deux.
export const jourRetenu = (d) => (d.dates.length === 1 ? d.dates[0] : null);

// Un jour touché : la seule date. Un séjour garde sa durée.
export function jourChoisi(d, date) {
  const seule = jourRetenu(d);
  return { date, fin: finDuSejour(date, seule ? joursDe(seule).length : d.nbJours), jourDit: null };
}

export const estVide = (d) => !String(d.note || '').trim() && !d.mains.length && !Object.keys(d.reponses).length && !Object.keys(d.acquis || {}).length;

// Ce qui manque avant de créer le groupe : la date (une seule), le nombre, un
// nom.
export function manques(d) {
  const liste = [];
  if (!jourRetenu(d)) liste.push(d.dates.length ? 'choix' : 'date');
  if (!d.nbMax) liste.push('nombre');
  if (!String(d.nom).trim()) liste.push('nom');
  return liste;
}

// Un rappel, un délai, un rendez-vous ou une réponse vient d'être noté : ce que
// la note en disait a servi. Ce qu'on y ajoutera au prochain appel comptera.
export const conclure = (d, champs) => ({ ...d, suite: '', rdv: false, luRappel: null, luLimite: null, faits: d.dits, ...champs });

// Ce que l'on propose d'office au pied de l'écran. `etat` : l'état du jour
// retenu, quand il est connu.
export function suiteProposee(d, etat = '') {
  if (d.luRappel?.date) return 'a_rappeler';
  if (!d.dates.length || ['passee', 'ferme', 'complet'].includes(etat)) return 'a_rappeler';
  if (d.dates.length > 1 || d.luLimite) return 'option';
  // La date lui était gardée, par un délai ou par son rendez-vous : il revient
  // pour dire oui.
  if (d.statut === 'option' || d.rdv) return 'confirmee';
  // Trop juste : quelqu'un doit d'abord trouver les places qui manquent.
  if (d.type === 'mariage' || d.type === 'seminaire' || etat === 'option' || etat === 'juste') return 'option';
  return manques(d).length ? 'option' : 'confirmee';
}

const JOURS_OPTION = 7;
export function echeanceProposee(suite, d, aujourdhui) {
  const auPlusTot = (date) => (date < aujourdhui ? aujourdhui : date);
  if (suite === 'option') {
    const premiere = d.dates.map((x) => x.date).sort()[0];
    const dans = zurichAjouterJours(aujourdhui, JOURS_OPTION);
    const veille = premiere ? zurichAjouterJours(premiere, -1) : dans;
    const limite = d.luLimite && d.luLimite >= aujourdhui ? d.luLimite : dans;
    return { date: auPlusTot(limite < veille ? limite : veille), heure: '' };
  }
  if (suite === 'a_rappeler') {
    const dit = d.luRappel;
    return { date: auPlusTot(dit?.date || zurichAjouterJours(aujourdhui, dit?.heure ? 0 : 1)), heure: dit?.heure || '' };
  }
  return { date: null, heure: '' };
}

// La suite que l'écran met sur son bouton, avec son échéance. `d.suite` :
// 'confirmee' quand le groupe n'a pas pu être créé, faute de réseau. `rdv` : le
// rappel lu dans la note est une visite du client.
export function suiteEnVigueur(d, { etat = '', aujourdhui }) {
  const suite = d.suite || suiteProposee(d, etat);
  return { suite, rdv: suite === 'a_rappeler' && Boolean(d.luRappel?.rdv), ...echeanceProposee(suite, d, aujourdhui) };
}

// ── Vers le groupe ─────────────────────────────────────────────────────────
const phrase = (t) => { const s = String(t).trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; };

const MOTS_CREUX = new Set(['avec', 'pour', 'dans', 'chez', 'sans', 'leur', 'leurs', 'notre', 'votre', 'petit', 'petite', 'aussi', 'avoir', 'aura', 'prevoir', 'prevu', 'besoin', 'faut', 'voudrait', 'souhaite', 'merci']);

// La langue du client, dite à la brigade ; le groupe la garde ainsi pour les
// messages suivants.
const LANGUES = { en: 'anglais', de: 'allemand', it: 'italien' };
const LANGUE_DU_CLIENT = 'Langue du client : ';
export function langueNotee(texte) {
  const dite = String(texte || '').split(LANGUE_DU_CLIENT)[1];
  return Object.keys(LANGUES).find((l) => dite?.startsWith(LANGUES[l])) || '';
}

// Ce que la brigade lira, une idée par ligne : les précisions du nombre, les
// réponses, puis ce que la note disait encore. Ni prix ni budget.
const motsUtiles = (t) => (t.match(/[a-z]{4,}|\d+/g) || []).some((x) => !MOTS_CREUX.has(x));
export function pourLaBrigade(d) {
  const lignes = [];
  if (LANGUES[d.langue]) lignes.push(`${LANGUE_DU_CLIENT}${LANGUES[d.langue]}`);
  if (d.surprise) lignes.push("C’est une surprise. Gardez le secret jusqu’à l’arrivée.");
  if (d.age && d.type === 'anniversaire' && !d.reste.some((r) => r.includes(`${d.age} ans`))) lignes.push(`Pour ses ${d.age} ans`);
  if (d.nbMin && d.nbMax && d.nbMin !== d.nbMax) lignes.push(`Entre ${d.nbMin} et ${d.nbMax} personnes annoncées`);
  // Un menu dit, mais que la maison n'a pas pour ce type de groupe.
  if (d.menuDit?.numero && !d.menuNumero) lignes.push(`Menu ${d.menuDit.numero}`);
  if (d.nbApero && !d.deroule.some((m) => m.nb && genreMoment(m.titre) === 'aperitif')) lignes.push(`Apéritif : ${d.nbApero} personnes`);
  lignes.push(...reponsesEnClair(d));
  if (d.chambres) lignes.push(`Chambres : ${d.chambres}`);
  const ecrite = (label) => lignes.some((l) => normalizeSearch(l).includes(normalizeSearch(label)));
  // Un bout de note que l'une des réponses dit déjà ne se répète pas :
  // « projecteur » tombe, « cocktail dehors » reste.
  const motifs = questionsPour(d).filter((q) => d.lues?.[q.id]?.length && !(q.id in d.reponses))
    .flatMap((q) => (q.reponses || []).filter(([label, m]) => m && d.lues[q.id].includes(label) && (!q.deroule || dansLeDeroule(label, d.deroule) || ecrite(label))).map(([, m]) => m));
  d.reste.forEach((bout) => {
    const plie = normalizeSearch(bout);
    if (motifs.some((m) => m.test(plie) && !motsUtiles(plie.replace(m, ' ')))) return;
    if (d.surprise && /^(?:c'est |ce sera |en |avec )?(?:une |la )?surprise$/.test(plie)) return;
    lignes.push(phrase(bout));
  });
  return lignes.join('\n');
}

export const texteBrigade = (d) => (d.brigade === null || d.brigade === undefined ? pourLaBrigade(d) : d.brigade);

// Téléphone et e-mail seulement : la base range ce champ dans la réservation
// du jour, et y lit un numéro dès qu'elle trouve six chiffres.
export const contactDe = (d) => [d.telephone, d.email].map((x) => String(x || '').trim()).filter(Boolean).join(', ');

// Un numéro fixe suisse (027, 022, +41 27) ne reçoit pas de SMS. « 06 12 34 56 78 »
// est un mobile français, pas l'indicatif 061 d'Olten ou de Bâle.
export const estFixe = (telephone) => /^(?:0|(?:\+|00)41\s*(?:\(0\)\s*)?)(?:2[1-7]|3[1-4]|4[1-4]|5[1-8]|6[12](?=\D)|71|81|91)/.test(String(telephone || '').trim());

// Un groupe par jour : un séminaire de trois jours en fait trois.
export function versGroupes(d) {
  const jour = jourRetenu(d);
  if (!jour) return [];
  const jours = joursDe(jour);
  const commun = {
    heure: d.heure || '', typeGroupe: typeDe(d) || 'groupe', menuNumero: d.menuNumero || null,
    occasion: d.occasion || '', menuType: d.menuType || null, deroule: d.deroule || [],
    nom: String(d.nom).trim(), contact: contactDe(d), nbPax: d.nbMax,
    allergenesIds: sortAllergenes(d.allergenesIds), allergiesNote: d.allergiesNote || '', modifications: d.modifications || '',
  };
  const convives = {
    nbEnfants: d.enfants !== null ? Math.min(d.enfants, d.nbMax) : null,
    nbVegetariens: d.vegetariens !== null ? Math.min(d.vegetariens, d.nbMax) : null,
  };
  return jours.map((date, i) => ({
    groupe: { ...commun, dateEvenement: date, commentaires: [jours.length > 1 ? `Jour ${i + 1} sur ${jours.length}` : '', texteBrigade(d)].filter(Boolean).join('\n') },
    convives,
  }));
}

// Vers un devis : les mêmes champs que depuis un groupe.
export function versDevis(d, groupeId = null) {
  const jour = d.dates[0] || null;
  const enfants = d.enfants || 0;
  return {
    ...(groupeId ? { groupeEvenementId: groupeId } : {}),
    clientNom: String(d.nom).trim(), clientEmail: d.email || '', clientTelephone: d.telephone || '',
    typeGroupe: d.type || 'groupe', dateEvenement: jour?.date || null, heure: d.heure || '',
    nbPax: d.nbMax || null,
    convives: { adultes: d.nbMax ? Math.max(0, d.nbMax - enfants) : null, enfants: d.enfants, vegetariens: d.vegetariens },
    // Un devis lit son menu dans le type du groupe.
    menuNumero: (!d.menuType || d.menuType === (d.type || 'groupe')) && d.menuNumero ? d.menuNumero : null,
  };
}

// ── Le même client ? ───────────────────────────────────────────────────────
export const cleTelephone = (t) => String(t || '').replace(/\(0\)/g, '').replace(/\D/g, '').replace(/^00/, '').replace(/^41(?=\d{9}$)/, '').replace(/^0/, '');
const cleNom = (n) => normalizeSearch(n).replace(/^(?:m\.|mme|mlle|mr|madame|monsieur|famille|familie|frau|herr) +/, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Le même numéro, la même adresse, ou le même nom : `fort` pour les deux
// premiers, qui ne trompent pas.
export function memeClient(d, autre) {
  const tel = cleTelephone(d.telephone);
  const mail = String(d.email || '').trim().toLowerCase();
  const nom = cleNom(d.nom);
  if (tel.length >= 9 && cleTelephone(autre.telephone) === tel) return 'fort';
  if (mail.includes('@') && String(autre.email || '').trim().toLowerCase() === mail) return 'fort';
  if (nom.length >= 3 && cleNom(autre.nom) === nom) return 'nom';
  return '';
}

// Le contact d'un groupe est un seul texte : son numéro et son adresse.
export function contactDuGroupe(g) {
  const contact = String(g.contact || '');
  const email = (contact.match(/[^\s,;]+@[^\s,;]+/) || [''])[0];
  const telephone = (contact.replace(email, '').match(/\+?[\d][\d\s./()-]{6,}\d/) || [''])[0].trim();
  return { nom: g.nom, telephone, email };
}

// Une autre demande, ou un groupe à venir, du même client. Le nom seul ne
// suffit que pour la même date ou le même type. Une demande classée sans suite
// ne se montre que faute de mieux : il rappelle, finalement.
export function dejaConnue(d, { groupes = [], demandes = [], aujourdhui }) {
  const dates = new Set(d.dates.flatMap(joursDe));
  const proche = (memeDate, memeType, force) => force === 'fort' || (force === 'nom' && (memeDate || memeType));
  const sienne = (x) => x.id !== d.id && x.motif !== DOUBLON && proche(x.dates.some((j) => joursDe(j).some((k) => dates.has(k))), Boolean(d.type) && x.type === d.type, memeClient(d, x));
  const demande = demandes.find((x) => estOuverte(x) && sienne(x));
  if (demande) return { genre: 'demande', demande };
  const groupe = groupes.find((g) => !g.annule && g.dateEvenement >= aujourdhui && !d.groupeIds.includes(g.id)
    && proche(dates.has(g.dateEvenement), Boolean(d.type) && g.typeGroupe === d.type, memeClient(d, contactDuGroupe(g))));
  if (groupe) return { genre: 'groupe', groupe };
  const classee = demandes.find((x) => x.statut === 'perdue' && sienne(x));
  return classee ? { genre: 'demande', demande: classee } : null;
}

// « Comme l'an dernier » : ce qu'un ancien groupe apprend, posé seulement dans
// les cases vides. La date et le nombre se redemandent.
export function commeAvant(d, groupe) {
  const ancien = contactDuGroupe(groupe);
  const champs = {
    type: groupe.typeGroupe, occasion: d.type ? '' : groupe.occasion || '', nom: groupe.nom, telephone: ancien.telephone, email: ancien.email,
    allergenesIds: groupe.allergenesIds || [], allergiesNote: groupe.allergiesNote || '',
  };
  const aPoser = Object.fromEntries(Object.entries(champs).filter(([k, v]) => (Array.isArray(v) ? v.length && !d[k].length : v && !d[k])));
  // Le même déroulé, au nombre de cette fois ; un déroulé déjà corrigé à la main reste.
  const sien = (groupe.deroule || []).map((m) => ({ ...m, nb: null }));
  const reprendre = sien.length > 0 && !(d.deroule.length && d.mains.includes('deroule'));
  const suite = { ...d, ...aPoser, acquis: { ...d.acquis, ...aPoser, ...(reprendre ? { deroule: sien } : {}) } };
  // Son repas vient à l'heure dite cette fois ; sans heure dite, le groupe prend
  // celle de son repas. Les moments que la note nomme prennent leurs heures.
  if (reprendre) {
    const repris = reprendreDeroule({ deroule: sien }, { heure: d.heure, moment: d.moment, deroule: d.deroule }, suite.type);
    suite.deroule = repris.deroule;
    if (!d.heure) suite.heure = repris.heure;
  }
  suite.lues = reponsesLues(suite);
  if (!suite.menuNumero && groupe.menuNumero && suite.type === groupe.typeGroupe) {
    suite.menuNumero = groupe.menuNumero;
    suite.menuType = groupe.menuType || null;
  }
  return suite;
}

// ── Vers la base et retour ─────────────────────────────────────────────────
// Les colonnes que la base lit (échéance, date, client) ; tout le reste dans
// `contenu`.
const COLONNES = ['id', 'statut', 'echeanceDate', 'echeanceHeure', 'nom', 'telephone', 'email', 'motif', 'groupeIds', 'devisId', 'creeLe', 'majLe'];

// Un menu pris dans un autre type se range à part, comme pour un groupe
// (menuVersDB, hooks/useGroupes.js) : un appareil encore sur l'ancienne version lit
// « menu à définir », jamais le menu du même numéro d'un autre type. Les trois
// clés partent toujours : la base garde celles qu'une ancienne version n'envoie
// pas.
function menuVersContenu({ menuNumero, menuType, type }) {
  const ailleurs = Boolean(menuNumero && menuType && menuType !== type);
  return { menuNumero: ailleurs ? null : menuNumero || null, menuType: ailleurs ? menuType : null, menuTypeNumero: ailleurs ? menuNumero : null };
}
const menuDuContenu = ({ menuNumero, menuType, menuTypeNumero }) => (menuNumero || !menuType || !menuTypeNumero
  ? { menuNumero: menuNumero || null, menuType: null } : { menuNumero: menuTypeNumero, menuType });

// Le déroulé en toutes lettres, dans le seul champ qu'une ancienne version donne à la
// brigade : un groupe confirmé là-bas garde ses heures, ses lieux et ses plats.
const pourAncienne = (deroule) => deroule.map((m) => [
  enUneLigne(m), String(m.plats || '').split('\n').map((x) => x.trim()).filter(Boolean).join(', '),
].filter(Boolean).join(' : '));
// Ce qui ne sert qu'à l'écran ouvert : la base ne le garde pas.
const DE_L_ECRAN = ['enAttente', 'heureVidee', 'repasVide', 'avantCase', 'noteLue', 'repere'];

export function versBase(d, etablissementId) {
  const contenu = Object.fromEntries(Object.entries(d).filter(([k]) => !COLONNES.includes(k) && !DE_L_ECRAN.includes(k)));
  contenu.reste = [...d.reste, ...pourAncienne(lireMoments(d.deroule))];
  // Ce que cette version a lu : la base le garde quand une ancienne réécrit la demande.
  contenu.vu = { note: String(d.noteLue ?? d.note ?? '').slice(0, 8000), heure: d.heure || '' };
  Object.assign(contenu, menuVersContenu(d));
  contenu.note = String(contenu.note || '').slice(0, 8000);
  const jours = d.dates.map((x) => x.date).sort();
  const fins = d.dates.map((x) => x.fin || x.date).sort();
  return {
    id: d.id, etablissement_id: etablissementId, statut: d.statut,
    echeance_date: d.echeanceDate || null, echeance_heure: d.echeanceHeure || null,
    date_debut: jours[0] || null, date_fin: fins[fins.length - 1] || null,
    client_nom: String(d.nom || '').trim().slice(0, 200) || null,
    client_telephone: String(d.telephone || '').trim().slice(0, 60) || null,
    client_email: String(d.email || '').trim().slice(0, 200) || null,
    motif: d.motif || null, groupe_ids: d.groupeIds || [], devis_id: d.devisId || null,
    contenu,
  };
}

export function depuisBase(ligne) {
  if (!ligne?.id) return null;
  const contenu = ligne.contenu && typeof ligne.contenu === 'object' && !Array.isArray(ligne.contenu) ? ligne.contenu : {};
  const base = nouvelleDemande({ id: ligne.id });
  const lu = Object.fromEntries(Object.entries(contenu).filter(([k, v]) => k in base && v !== undefined));
  const liste = (v) => (Array.isArray(v) ? v : []);
  const vu = contenu.vu && typeof contenu.vu === 'object' ? contenu.vu : null;
  const garde = lireMoments(lu.deroule);
  const redits = new Set(pourAncienne(garde));
  const noteLue = typeof vu?.note === 'string' && vu.note !== String(lu.note || '') ? vu.note : null;
  return {
    ...base, ...lu, ...menuDuContenu(contenu), noteLue, ancienne: lu.ancienne === true || !('deroule' in contenu),
    dates: liste(lu.dates).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x?.date || '')),
    allergenesIds: liste(lu.allergenesIds), reste: liste(lu.reste).filter((x) => !redits.has(x)), demandes: liste(lu.demandes), reporteDe: liste(lu.reporteDe), mains: liste(lu.mains), dits: liste(lu.dits), faits: liste(lu.faits),
    // L'heure corrigée sur une ancienne version déplace le repas ; quand la note l'est
    // aussi, elle seule ne le déplacerait pas dans un déroulé tenu à la main.
    deroule: vu && (noteLue === null || (liste(lu.mains).includes('heure') && liste(lu.mains).includes('deroule'))) ? suivreLaCase(garde, vu.heure, lu.heure, lu.type) : garde,
    cles: lu.cles && typeof lu.cles === 'object' ? lu.cles : {},
    acquis: lu.acquis && typeof lu.acquis === 'object' && !Array.isArray(lu.acquis) ? lu.acquis : {},
    reponses: lu.reponses && typeof lu.reponses === 'object' ? lu.reponses : {},
    lues: lu.lues && typeof lu.lues === 'object' ? lu.lues : {},
    statut: STATUTS_DEMANDE.includes(ligne.statut) ? ligne.statut : 'en_cours',
    echeanceDate: ligne.echeance_date || null, echeanceHeure: ligne.echeance_heure ? String(ligne.echeance_heure).slice(0, 5) : '',
    nom: ligne.client_nom || '', telephone: ligne.client_telephone || '', email: ligne.client_email || '',
    motif: ligne.motif || '', groupeIds: liste(ligne.groupe_ids), devisId: ligne.devis_id || null,
    creeLe: ligne.created_at || null, majLe: ligne.updated_at || null,
  };
}

// Les lignes du serveur et les copies de l'appareil pas encore envoyées : la
// copie de l'appareil est la plus récente tant qu'elle n'est pas partie.
export function rassembler(serveur, locales) {
  const par = new Map(serveur.map((d) => [d.id, d]));
  locales.forEach((d) => par.set(d.id, { ...d, enAttente: true }));
  return [...par.values()];
}

// ── L'accueil du module ────────────────────────────────────────────────────
// Ce qui attend quelqu'un : en retard et du jour d'abord, puis ce qui a été
// commencé sans suite, puis le reste dans l'ordre des échéances.
export function trierDemandes(demandes, aujourdhui) {
  const rang = (d) => {
    if (d.statut === 'en_cours') return 1;
    return d.echeanceDate && d.echeanceDate <= aujourdhui ? 0 : 2;
  };
  const moment = (d) => `${d.echeanceDate || '9999'} ${d.echeanceHeure || '99'}`;
  return demandes.filter(estOuverte).sort((a, b) => rang(a) - rang(b)
    || (rang(a) === 1 ? String(b.majLe || '').localeCompare(String(a.majLe || '')) : moment(a).localeCompare(moment(b))));
}

export const attendAujourdhui = (d, aujourdhui) => d.statut === 'en_cours' || (estOuverte(d) && Boolean(d.echeanceDate) && d.echeanceDate <= aujourdhui);
