// ─────────────────────────────────────────────────────────────────────────────
// Lire une demande de groupe : ce que l'on tape pendant un appel, ce que l'on
// dicte, l'e-mail d'un client que l'on colle. Fonction pure et instantanée :
// ni réseau, ni service, ni IA. Elle marche donc hors ligne, et rien de ce que
// le client a dit ne quitte l'appareil pour être lu.
//
// Deux règles :
//   1. ce qui est ambigu n'est pas rempli : une case vide se demande au client,
//      une case fausse se découvre le jour du repas ;
//   2. rien ne se perd : ce que la lecture n'a pas su ranger revient dans
//      `reste`, mot pour mot, pour la brigade.
// ─────────────────────────────────────────────────────────────────────────────

import { resolveAllergene, sortAllergenes } from '../../../utils/allergenes.js';
import { LONGUEURS } from './jours.js';
import { lireDates, lireDatesLongues, placeDuRappel, roleDe } from './lireDates.js';
import { genreMoment, heureDeFin, heurePrincipale, minutesDuMoment, PETIT_DEJEUNER } from '../deroule.js';
import { lireDeroule } from './lireDeroule.js';
import {
  ALLERGENES_ETRANGERS, COLLECTIFS, MOIS, MOTS_COURANTS, MOTS_LANGUE, NOMBRES, OCCASIONS, TYPES, UNITES_CONVIVES,
} from './motsDemande.js';

// Ce qui est lu est remplacé par ce caractère : il ne fait ni un mot, ni un
// espace, ni un chiffre, et ne colle donc jamais deux morceaux du texte.
const TROU = String.fromCharCode(0xe000);
const APOSTROPHES = new Set([8216, 8217, 96, 180, 700]);
const ESPACES = new Set([160, 8239, 8201, 9]);
const TIRETS = new Set([8208, 8209, 8211, 8212, 8722]);
const DOUBLES = { [String.fromCharCode(339)]: 'oe', [String.fromCharCode(230)]: 'ae', [String.fromCharCode(223)]: 'ss' };

// Le texte en minuscules, sans accent, avec la place de chaque lettre dans
// l'original : ce qu'on recopie (un nom, une phrase) vient de l'original.
export function plier(texte) {
  let t = '';
  const place = [];
  for (let i = 0; i < texte.length; i += 1) {
    const code = texte.charCodeAt(i);
    let p;
    if (code >= 0x300 && code <= 0x36f) p = '';
    else if (APOSTROPHES.has(code)) p = "'";
    else if (ESPACES.has(code)) p = ' ';
    else if (TIRETS.has(code)) p = '-';
    else {
      const c = texte[i].toLowerCase();
      p = DOUBLES[c] || c.normalize('NFD')[0] || '';
    }
    for (let k = 0; k < p.length; k += 1) place.push(i);
    t += p;
  }
  place.push(texte.length);
  return { t, place };
}

// Un motif cherché partout : une copie à chaque fois, un motif global garde la
// place de sa dernière recherche.
const partout = (motif, s) => s.matchAll(new RegExp(motif.source, 'g'));
const contient = (motif, s) => new RegExp(motif.source).test(s);

function contexte(texte) {
  const { t, place } = plier(texte);
  const ctx = {
    texte, t, m: t, contacts: [],
    masquer(a, b) { if (b > a) ctx.m = ctx.m.slice(0, a) + TROU.repeat(b - a) + ctx.m.slice(b); },
    original: (a, b) => texte.slice(place[a], place[b]),
  };
  return ctx;
}

// ── Nombres ────────────────────────────────────────────────────────────────
const MOTS_NB = Object.keys(NOMBRES).sort((a, b) => b.length - a.length).join('|');
export const NB = `(\\d{1,4}|(?:${MOTS_NB}|[a-z]+und(?:zwanzig|dreissig|vierzig|funfzig|sechzig|siebzig|achtzig|neunzig))(?:(?:[ -](?:et|and)[ -]|[ -])(?:${MOTS_NB}))*)`;
export const G = "(?<![a-z0-9'.,])";
export const D = '(?![a-z0-9])';

export function valeurNombre(ecrit) {
  if (/^\d+$/.test(ecrit)) return Number(ecrit);
  const allemand = /^([a-z]+)und([a-z]+)$/.exec(ecrit);
  if (allemand && NOMBRES[allemand[1]] && NOMBRES[allemand[2]]) return NOMBRES[allemand[1]] + NOMBRES[allemand[2]];
  let total = 0;
  let courant = 0;
  for (const mot of ecrit.split(/[ -]+/)) {
    if (mot === 'et' || mot === 'and') continue;
    const n = NOMBRES[mot];
    if (n === undefined) return null;
    if (n === 100) { total += (courant || 1) * 100; courant = 0; } else if (n === 20 && courant === 4) courant = 80;
    else courant += n;
  }
  return total + courant || null;
}

// ── En-têtes d'un e-mail collé ─────────────────────────────────────────────
// « De : Marie Dupont <marie@…> » donne le nom et l'adresse ; « À : » et la date
// d'envoi ne disent rien du groupe.
function lireEntetes(ctx) {
  let nom = '';
  let email = '';
  const ligne = /(^|\n)[ >]*(de|from|von|da|a|to|an|cc|cci|bcc|envoye|sent|gesendet|inviato|date|datum|data|repondre a|reply-to) ?: ?([^\n]*)/g;
  const entetes = [...ctx.t.matchAll(ligne)];
  // Une seule ligne « Date : 12 juin » est une note, pas un en-tête d'e-mail.
  if (entetes.length >= 2 || entetes.some((x) => x[3].includes('@'))) {
    entetes.forEach((x) => {
      const a = x.index + x[0].length - x[3].length;
      const b = x.index + x[0].length;
      if (/^(?:de|from|von|da)$/.test(x[2])) {
        const valeur = ctx.original(a, b);
        const adresse = /[^\s<>[\]()]+@[^\s<>[\]()]+\.[a-z]{2,}/i.exec(valeur);
        if (adresse && !email) email = adresse[0];
        const affiche = valeur.split(/[<[(]/)[0].replace(/["']/g, '').trim();
        if (affiche && !affiche.includes('@') && !nom) nom = affiche;
      }
      ctx.masquer(x.index, b);
    });
  }
  for (const x of ctx.m.matchAll(/(?:^|\n)[ >]*(?:le|on|am|il giorno) [^\n]{6,120}(?:a ecrit|wrote|schrieb[^\n]{0,60}|ha scritto) ?:?/g)) ctx.masquer(x.index, x.index + x[0].length);
  for (const x of ctx.m.matchAll(/(?:envoye (?:de|depuis)|sent from|von meinem|inviato da|obtenir outlook|get outlook|telecharger outlook)[^\n]*/g)) ctx.masquer(x.index, x.index + x[0].length);
  return { nom, email };
}

// ── Téléphone et e-mail ────────────────────────────────────────────────────
function lireEmail(ctx) {
  const x = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+/.exec(ctx.m);
  if (!x) return '';
  for (const y of ctx.m.matchAll(/[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g)) {
    ctx.masquer(y.index, y.index + y[0].length);
    ctx.contacts.push({ a: y.index, b: y.index + y[0].length });
  }
  return ctx.original(x.index, x.index + x[0].length).toLowerCase();
}

const FORME_DATE = /^0\d([./-])\d{1,2}(?:\1\d{2})?(?![./-]?\d)/;

function lireTelephone(ctx) {
  for (const x of ctx.m.matchAll(/(?<![\d+a-z])(?:\+|00)(?=[1-9])|(?<![\d+a-z.,/:-])0(?=[1-9])/g)) {
    const pays = x[0] !== '0';
    if (!pays && FORME_DATE.test(ctx.m.slice(x.index))) continue;
    let chiffres = '';
    let fin = x.index + x[0].length;
    if (!pays) chiffres = '0';
    let voulu = pays ? 13 : 10;
    for (let i = fin; i < ctx.m.length && chiffres.length < voulu; i += 1) {
      const c = ctx.m[i];
      if (/\d/.test(c)) {
        chiffres += c;
        fin = i + 1;
        const indicatif = pays && Object.keys(LONGUEURS).find((k) => chiffres === k);
        if (indicatif) voulu = indicatif.length + LONGUEURS[indicatif];
        // Un numéro allemand a un chiffre de plus, collé aux autres.
        if (!pays && chiffres.length === 10 && /\d/.test(ctx.m[i + 1] || '') && !/\d/.test(ctx.m[i + 2] || '')) voulu = 11;
      } else if (c === '(' && ctx.m.slice(i, i + 3) === '(0)') i += 2;
      else if (!/[ ./()-]/.test(c) || i - fin >= 3) break;
    }
    if (chiffres.length < (pays ? 9 : 8)) continue;
    const ecrit = ctx.m.slice(x.index, fin);
    ctx.masquer(x.index, fin);
    ctx.contacts.push({ a: x.index, b: fin });
    return formaterTelephone(ecrit, chiffres, pays);
  }
  return '';
}

function formaterTelephone(ecrit, chiffres, pays) {
  if (pays && chiffres.startsWith('41') && chiffres.length === 11) {
    return `+41 ${chiffres.slice(2, 4)} ${chiffres.slice(4, 7)} ${chiffres.slice(7, 9)} ${chiffres.slice(9)}`;
  }
  const propre = ecrit.replace(/\(0\)/g, ' ').replace(/^00/, '+').replace(/[./()-]+/g, ' ').replace(/ +/g, ' ').trim();
  if (propre.includes(' ') || pays || chiffres.length !== 10) return propre;
  return `${chiffres.slice(0, 3)} ${chiffres.slice(3, 6)} ${chiffres.slice(6, 8)} ${chiffres.slice(8)}`;
}

// ── Heures ─────────────────────────────────────────────────────────────────
const deux = (n) => String(n).padStart(2, '0');
const heure = (h, m = 0) => (h >= 0 && h <= 23 && m >= 0 && m <= 59 ? `${deux(h)}:${deux(m)}` : null);
const HEURES = [
  // « de 9 à 17h », « 9h-17h »
  { motif: /(?<![\d.,:/])(\d{1,2})(?: ?(?:h|uhr) ?(\d{2})?)? ?(?:-|a|bis|to|alle) ?(\d{1,2}) ?(?:h(?:eures?)?|uhr)(?: ?(\d{2}))?(?![a-z0-9])/g, lire: (x) => [heure(+x[1], +(x[2] || 0)), heure(+x[3], +(x[4] || 0))] },
  { motif: /(?<![\d.,:/])(\d{1,2}):(\d{2}) ?(?:-|a|bis|to|alle) ?(\d{1,2}):(\d{2})(?!\d)/g, lire: (x) => [heure(+x[1], +x[2]), heure(+x[3], +x[4])] },
  { motif: /(?<![\d.,:/])(\d{1,2})(?:[:.](\d{2}))? ?(am|pm|a\.m\.|p\.m\.)(?![a-z])/g, lire: (x) => [heure((+x[1] % 12) + (x[3][0] === 'p' ? 12 : 0), +(x[2] || 0)), null] },
  // « 10h 55 personnes » : 55 ne sont pas des minutes.
  { motif: /(?<![\d.,:/])(\d{1,2}) ?(?:h|heures?|uhr)(?: ?(\d{2})(?!\d| ?(?:p\b|pers|pax|conv|couv|invit|adult|guest|people|gaste|enf)))?(?![a-z0-9])/g, lire: (x) => [heure(+x[1], +(x[2] || 0)), null], duree: true },
  { motif: /(?<![\d.,:/])(\d{1,2}):(\d{2})(?![\d:])/g, lire: (x) => [heure(+x[1], +x[2]), null] },
  { motif: /(?<=(?:^|[ (])(?:a|vers|des|pour|at|um|gegen|ab|alle|alle ore|ore|verso|around|from) )(\d{1,2})\.(\d{2})(?![\d.])/g, lire: (x) => [heure(+x[1], +x[2]), null] },
  { motif: /(?<=\b(?:alle|alle ore|ore) )(\d{1,2})(?!\d|[.:]\d)/g, lire: (x) => [heure(+x[1]), null] },
  { motif: /\bmidi (?:et demie?|trente)\b/g, lire: () => ['12:30', null] },
  { motif: /(?<!apres[ -])(?<=\b(?:a|vers|pour|des) )midi\b/g, lire: () => ['12:00', null] },
  { motif: /\bat (?:noon|midday)\b|\ba mezzogiorno\b/g, lire: () => ['12:00', null] },
];
const DUREE_AVANT = /(?<![a-z])(?:pendant|durant|duree|dure|dans|apres|for|wahrend|per|toutes les) (?:environ |a peu pres )?$/;
// « Repas 2h après », « apéro de 1h30 dès 17h », « 2h d'apéro » : un écart ou une durée,
// pas deux heures du matin. « À 2h », « dès 1h » restent des heures.
const ECART_AVANT = /(?<![a-z])(?:(?<!partir )(?:de |d')|(?:aper(?:o|itif)s?|pauses?|repas|lunch) \(?)$/;
const ECART_APRES = /^ (?:apres|avant|plus (?:tard|tot)|d'|de (?!l'apres-midi|la nuit))/;
const HEURE_AVANT = /(?<![a-z])(?:a|des|vers) $/;
const unEcart = (devant, derriere) => ECART_AVANT.test(devant) || (!HEURE_AVANT.test(devant) && ECART_APRES.test(derriere));
const REPAS_PRES = /arriv|accueil|aper|repas|diner|souper|dejeuner|lunch|dinner|ankunft|essen|cena|pranzo|table|chez vous|servi/;
const AILLEURS_PRES = /ceremonie|eglise|kirche|church|civil|depart|repart|fin |termin|train|car |bus/;
// « Départ impératif 13h30 » : l'heure de fin.
const FIN_PRES = /depart|repart|\bfin\b|termin|jusqu'a|leave by|abfahrt|partenza/;

function lireHeures(ctx, dates) {
  const lues = [];
  HEURES.forEach(({ motif, lire, duree }) => {
    for (const x of ctx.m.matchAll(motif)) {
      const devant = ctx.t.slice(Math.max(0, x.index - 30), x.index);
      if (duree && (DUREE_AVANT.test(devant) || (+x[1] <= 5 && unEcart(devant, ctx.t.slice(x.index + x[0].length))))) continue;
      const [debut, fin] = lire(x);
      if (!debut) continue;
      const a = x.index;
      const b = a + x[0].length;
      const pres = ctx.t.slice(Math.max(0, a - 28), a).split(/[,.;\n]/).pop();
      const jour = dates.places.filter((d) => d.b <= a).pop();
      const role = roleDe(ctx.t, a, b, jour?.b || 0);
      // L'heure d'un rappel ou d'un rendez-vous : juste derrière son jour, ou
      // derrière le mot qui le dit (« rappeler à 10h »).
      const duJour = (jour?.role === 'rappel' || jour?.role === 'venue') && a - jour.b < 14 ? jour : null;
      const visite = role === 'venue' && !/(?:rdv|rendez-vous|appointment|appuntamento)[^.\n;!?]*$/.test(pres);
      lues.push({
        a, b, debut, fin, finale: FIN_PRES.test(pres), jusqua: /(?:jusqu'a|until|till|bis|fino alle) (?:environ )?$/.test(devant),
        rappel: Boolean(duJour) || role === 'rappel' || (role === 'venue' && Boolean(dates.rappel?.rdv)), jour: duJour,
        poids: REPAS_PRES.test(pres) ? 2 : visite || AILLEURS_PRES.test(pres) || /jusqu'a/.test(pres) ? 0 : 1,
      });
      ctx.masquer(a, b);
    }
  });
  lues.sort((x, y) => x.a - y.a);
  const rappel = lues.find((h) => h.rappel && (!h.jour || h.jour === dates.rappel?.place));
  const repas = lues.filter((h) => !h.rappel);
  const choisie = repas.reduce((meilleure, h) => (!meilleure || h.poids > meilleure.poids ? h : meilleure), null);
  const retenue = choisie?.poids ? choisie : null;
  const finale = repas.find((h) => h.finale && h !== retenue && (!retenue || h.debut > retenue.debut));
  return {
    heure: retenue?.debut || '',
    heureFin: retenue?.fin || finale?.debut || '',
    heureRappel: rappel?.debut || '',
    placeRappel: rappel || null, retenue,
    toutes: repas,
    // Les autres heures (« cérémonie à 15h ») se relisent dans le reste ;
    // « jusqu'à 17h » n'y dirait rien de plus que l'heure de fin.
    autres: repas.filter((h) => h !== retenue && !(h === finale && h.jusqua)),
  };
}

// Midi ou soir. « Dîner » et « déjeuner » ne disent rien : en Suisse romande,
// on dîne à midi et on soupe le soir.
function lireMoment(ctx) {
  const midi = /(?<!apres[ -])\bmidi\b|\blunch\b|\bbrunch\b|\bmittag\w*\b|\bpranzo\b/.test(ctx.t);
  const soir = /\bsoir(?:ee)?\b|\bsouper\b|\bdinner\b|\bevening\b|\babend\w*\b|\bcena\b|\btonight\b/.test(ctx.t);
  if (midi && !soir) return 'midi';
  return soir && !midi ? 'soir' : '';
}

// ── Budget ─────────────────────────────────────────────────────────────────
const MONTANT = "(\\d{1,3}(?:[' ]\\d{3})+|\\d{1,6}(?:[.,]\\d{2})?)";
const DEVISE = '(?:chf|sfr\\.?|francs?|frs?\\.?|eur|euros?|\\u20ac|\\.-|,-)';
const PAR_PERSONNE = /^\)? ?(?:chf |francs? )?(?:par (?:personne|pers|tete|convive|couvert|invite)|\/ ?(?:pers|p\b|pax|tete)|p\.? ?p\b|per (?:person|head|persona)|pro (?:person|kopf)|a persona|each|la personne)/;
const BUDGETS = [
  // « Le menu à 98 » : un prix, pas 98 personnes.
  new RegExp(`\\bmenus? (?:a|de|zu|at|da) (\\d{2,3})(?![\\d:/h]|[.,]\\d| ?(?:${UNITES_CONVIVES}|plats?|h\\b))`, 'g'),
  new RegExp(`\\bbudget\\w*[^.\\n;\\d]{0,28}${MONTANT}(?: ?(?:-|a|et|ou|to|bis) ?${MONTANT})? ?${DEVISE}?`, 'g'),
  new RegExp(`${G}${MONTANT} ?(?:-|a|et|ou|to|bis) ?${MONTANT} ?${DEVISE}(?![a-z])`, 'g'),
  new RegExp(`\\b(?:chf|sfr|eur) ?${MONTANT}`, 'g'),
  new RegExp(`${G}${MONTANT} ?${DEVISE}(?![a-z])`, 'g'),
];
const montant = (s) => (s ? Math.round(Number(s.replace(/[' ]/g, '').replace(',', '.')) * 100) / 100 : null);

// « Menu 2 », « le menu à 98 » : le menu choisi, par son numéro ou par son prix.
// Deux menus cités restent une phrase pour la brigade.
const MENU_DIT = new RegExp(`(?<![a-z'-])(?:le |the |das |il )?menu (?:(?:n ?° ?|no ?|numero )?(\\d)(?![\\d°]|[.,:/]\\d| ?(?:${UNITES_CONVIVES}|enfants?|plats?|h|ou|et|x|a)(?![a-z]))|(?:a |de |at |zu |da )?(?:chf )?(\\d{2,3})(?:[.,]\\d{2})?(?: ?${DEVISE})?(?![\\d:/]| ?(?:${UNITES_CONVIVES}|enfants?|plats?|h|ou|et|a)(?![a-z])))`, 'g');
function lireMenuDit(ctx) {
  const [lu, autre] = [...ctx.m.matchAll(MENU_DIT)];
  if (!lu || autre || /(?<![a-z])menus? (?:n ?° ?|no ?|numero |a |de )?\d/.test(ctx.m.slice(lu.index + lu[0].length))) return null;
  // Le prix se lit encore comme un budget.
  if (lu[2]) return { prix: Number(lu[2]) };
  ctx.masquer(lu.index, lu.index + lu[0].length);
  return { numero: Number(lu[1]) };
}

function lireBudget(ctx) {
  let lu = null;
  BUDGETS.forEach((motif) => {
    for (const x of ctx.m.matchAll(motif)) {
      const devant = ctx.t.slice(Math.max(0, x.index - 24), x.index);
      if (/acompte|arrhes|depot|anzahlung|deposit|acconto/.test(devant)) continue;
      const premier = montant(x[1]);
      const second = montant(x[2]);
      const suite = ctx.t.slice(x.index + x[0].length, x.index + x[0].length + 26);
      const tete = PAR_PERSONNE.exec(suite);
      const total = /total|en tout|global|gesamt|overall|insgesamt|totale/.test(devant + suite.slice(0, 14));
      const b = x.index + x[0].length + (tete ? tete[0].length : 0);
      if (premier && !lu) {
        lu = {
          min: second ? Math.min(premier, second) : null,
          max: second ? Math.max(premier, second) : premier,
          par: tete || (!total && (second || premier) <= 400) ? 'personne' : 'total',
        };
      }
      ctx.masquer(x.index, b);
    }
  });
  return lu;
}

// ── Convives ───────────────────────────────────────────────────────────────
const ENV = "(?:(?:environ|env\\.?|a peu pres|autour de|dans les|plus ou moins|about|around|approximately|approx\\.?|roughly|ca\\.?|etwa|ungefahr|rund|circa|max\\.?|maximum|minimum|~) ?)?";
export const ENFANTS = '(?:petits? |jeunes? |small |kleine )?(?:enfants?|enf\\.?|kids?|children|child|kinder|kind|bambin[oi]|gamins?|bebes?)';
const ALLERGIQUE = '(?! ?(?:(?:est|sont|is|are|ist|sind|has|have|hat|haben) )?(?:une? |a |an )?(?:[a-z]+ )?(?:allerg|intoler|coelia|celia|zolia))';
export const VEGETARIENS = '(?:vegetariens?|vegetariennes?|veges?|vegans?|veganes?|vegetaliens?|vegetaliennes?|vegetarians?|vegetarier(?:innen|in)?|veganer|vegetarian[oaie])';
const PAS_CONVIVES = "(?![a-z0-9]|[.,:]\\d| ?(?:h|heures?|uhr|jours?|journees?|nuits?|semaines?|mois|ans|annees?|minutes?|min|km|m2|metres?|chambres?|chf|francs?|frs?|euros?|%|tables?|cars?|bus|menus?|plats?|days?|nights?|weeks?|years?|rooms?|tage|nachte|zimmer|jahre?|giorni|notti|camere|anni|salles?|services?|fois|e|eme|er|enfants?|enf|kids?|veg)(?![a-z]))";
const APERO_PRES = /aper|vin d'honneur|cocktail/;
const REPAS_PROCHE = /repas|souper|diner|essen|cena/;
// Loin de son mot, un nombre peut être celui de n'importe quel repas.
const REPAS_LOIN = /repas|souper|diner|essen|cena|dinner|lunch|brunch|banquet|buffet|raclette|fondue|menu|pranzo|dejeuner|suivi|follow|\bthen\b|\bdann\b/;
const DORMIR_PRES = /chambre|dorm|nuit|loge|zimmer|room|camer|ubernacht/;

function lireConvives(ctx) {
  const trouves = [];
  const noter = (x, min, max, poids) => {
    if (!max || max > 5000) return;
    const a = x.index;
    const b = a + x[0].length;
    const avant = ctx.t.slice(Math.max(0, a - 22), a).split(/[.;,\n]/).pop();
    // « Apéro à 17 h sur la terrasse avec 120 personnes » : le mot est loin, mais
    // dans la même phrase.
    const phrase = ctx.t.slice(Math.max(0, a - 90), a).split(/[.;,\n]| puis | et /).pop();
    const apres = ctx.t.slice(b, b + 24).split(/[.;,\n]| et | puis /)[0];
    const pres = APERO_PRES.test(avant);
    const suivi = (dit, repas) => APERO_PRES.test(dit) && !repas.test(`${dit.split(APERO_PRES).pop()} ${apres}`);
    trouves.push({
      a, b, min: Math.min(min, max), max: Math.max(min, max), poids,
      apero: APERO_PRES.test(apres) || (pres ? suivi(avant, REPAS_PROCHE) : suivi(phrase, REPAS_LOIN)),
      dormir: DORMIR_PRES.test(avant) || DORMIR_PRES.test(apres),
    });
    ctx.masquer(a, b);
  };
  const lire = (source, prendre, poids) => {
    for (const x of ctx.m.matchAll(new RegExp(source, 'g'))) prendre(x, poids);
  };

  let enfants = null;
  let ajoutes = false;
  lire(`(?:\\b(dont|incluant|y compris|incl\\.?|including|davon|di cui|avec|plus|et|and|und|e)|([+])) ?(?:environ )?${G}${NB} ${ENFANTS}${D}${ALLERGIQUE}|${G}${NB} ?${ENFANTS}${D}${ALLERGIQUE}`, (x) => {
    const n = valeurNombre(x[3] || x[4]);
    if (n && enfants === null) {
      enfants = n;
      ajoutes = Boolean(x[2]) || /^(?:plus|et|and|und|e)$/.test(x[1] || '');
    }
    ctx.masquer(x.index, x.index + x[0].length);
  });
  if (enfants === null && /\b(?:sans|pas d'|aucun|no|keine|senza) ?(?:enfants?|kids|children|kinder|bambini)\b/.test(ctx.t)) enfants = 0;

  let vegetariens = null;
  lire(`${G}${NB} ?(?:(?:${UNITES_CONVIVES}|enfants?) (?:sont |est |are |is |sind |ist |sono )?)?${VEGETARIENS}${D}`, (x) => {
    const n = valeurNombre(x[1]);
    if (n && vegetariens === null) vegetariens = n;
    ctx.masquer(x.index, x.index + x[0].length);
  });

  lire(`${G}(?:entre |de |zwischen |between |from |von |tra )?(\\d{1,4}) ?(?:-|/|a|et|ou|bis|und|to|and|or|oder|o|e) ?(\\d{1,4}) ?(?:${UNITES_CONVIVES})${D}`, (x) => noter(x, +x[1], +x[2], 9));
  lire(`${G}${NB} (?:a|ou|to|or|bis|oder) ${NB} (?:${UNITES_CONVIVES})${D}`, (x) => noter(x, valeurNombre(x[1]), valeurNombre(x[2]), 9));
  lire(`${G}(?:une? )?(${Object.keys(COLLECTIFS).join('|')})s?(?: (?:de|d')? ?(?:${UNITES_CONVIVES}))?${D}`, (x) => noter(x, COLLECTIFS[x[1]], COLLECTIFS[x[1]], 7));
  let adultes = false;
  lire(`${G}${NB} ?(${UNITES_CONVIVES})${D}${ALLERGIQUE}`, (x) => { adultes = adultes || /adult|erwachsen/.test(x[2]); noter(x, valeurNombre(x[1]), valeurNombre(x[1]), 8); });
  lire(`\\b(?:repas|souper|diner|banquet|dinner|essen|cena)(?: pour| de| a| for| fur| per)? ?:? ?(\\d{1,4})${PAS_CONVIVES}`, (x) => noter(x, +x[1], +x[1], 7));
  lire(`${G}(\\d{1,4}) (?=(?:au|pour le|a la|zum|for) ?(?:repas|souper|diner|banquet|soiree|essen|dinner))`, (x) => noter(x, +x[1], +x[1], 7));
  lire('(?<![\\d.,:/a-z])(\\d{1,3}) ?p\\.?(?![a-z0-9])', (x) => noter(x, +x[1], +x[1], 8));
  lire(`\\b(?:table|tablee|groupe|party|group|gruppe|gruppo|tavolo|tisch|equipe|team) (?:de|pour|of|for|von|fur|di|per) ${ENV}${NB}${PAS_CONVIVES}`, (x) => noter(x, valeurNombre(x[1]), valeurNombre(x[1]), 7));
  lire(`\\b(?:entre|between|zwischen|tra) ${NB} (?:et|and|und|e) ${NB}${PAS_CONVIVES}`, (x) => noter(x, valeurNombre(x[1]), valeurNombre(x[2]), 6));
  lire(`\\b(?:(?:on|nous|we|wir|ils|elles|they|nous) (?:est|sera|serait|sommes|serons|serions|sont|seront|seraient|are|will be|would be|sind|waren|werden)|siamo|saremo) (?:in )?${ENV}${NB}${PAS_CONVIVES}`, (x) => noter(x, valeurNombre(x[1]), valeurNombre(x[1]), 6));
  lire(`\\b(?:pour|for|fur|per) ${ENV}${NB}(?: a (\\d{1,4}))?${PAS_CONVIVES}`, (x) => noter(x, valeurNombre(x[1]), Number(x[2]) || valeurNombre(x[1]), 5));
  lire(`(?<![a-z])(?:environ|env\\.?|a peu pres|autour de|dans les|max\\.?|maximum|about|around|etwa|circa|ca\\.?) ?(\\d{1,4})${PAS_CONVIVES}`, (x) => noter(x, +x[1], +x[1], 4));

  // Une note jetée à la volée : « mariage 12 juin 80 dupont ». Un nombre seul,
  // et un seul, ne peut être que celui des convives.
  if (!trouves.length) {
    const etendue = [...ctx.m.matchAll(new RegExp(`(?<![a-z0-9.,:/'-])(\\d{1,3}) ?(?:-|/|a) ?(\\d{1,3})${PAS_CONVIVES}`, 'g'))];
    const seuls = etendue.length ? [] : [...ctx.m.matchAll(new RegExp(`(?<![a-z0-9.,:/'-])(?<!\\b(?:menu|n|no|num|numero|salle|table|chambre|etage) ?)(\\d{1,4})${PAS_CONVIVES}`, 'g'))].filter((x) => +x[1] >= 6 && +x[1] <= 1500 && !(enfants > +x[1]));
    if (etendue.length === 1 && +etendue[0][2] >= 6) noter(etendue[0], +etendue[0][1], +etendue[0][2], 1);
    else if (seuls.length === 1) noter(seuls[0], +seuls[0][1], +seuls[0][1], 1);
  }

  // « Une personne allergique, 80 invités » : une seule personne ne fait pas un
  // groupe, et le plus grand nombre est celui de la table.
  const repas = trouves.filter((x) => !x.apero && !x.dormir && x.max > 1);
  const meilleur = (repas.length ? repas : trouves.filter((x) => !x.dormir && x.max > 1)).reduce((g, x) => (!g || x.max > g.max ? x : g), null);
  const apero = repas.length ? trouves.find((x) => x.apero && x.max !== meilleur?.max) : null;
  let nbMin = meilleur?.min ?? null;
  let nbMax = meilleur?.max ?? null;
  if (nbMax && enfants && (adultes || ajoutes)) { nbMin += enfants; nbMax += enfants; }
  return {
    tous: trouves, meilleur,
    autres: trouves.filter((x) => x !== meilleur && x !== apero),
    nbMin, nbMax, nbApero: apero?.max || null,
    enfants: enfants !== null && nbMax ? Math.min(enfants, nbMax) : enfants,
    vegetariens: vegetariens !== null && nbMax ? Math.min(vegetariens, nbMax) : vegetariens,
  };
}

// ── Allergies ──────────────────────────────────────────────────────────────
// Dans une demande, « sans gluten » veut dire qu'un convive n'en mange pas :
// l'inverse d'une fiche recette. Les mots se lisent un par un derrière le mot
// qui annonce une allergie, et s'arrêtent au premier qui n'en est pas une :
// « allergique aux noix, menu poisson » ne déclare pas le poisson.
const ANNONCE = /allergi\w*|allergy|allergies|intoleran\w*|unvertraglich\w*|coeliaques?|celiaques?|coeliacs?|celiacs?|zoliakie|celiac[oi]|anaphyla\w*|epipen/g;
const SANS = /\b(?:sans|senza|ohne|no) (gluten|glutine|lactose|lattosio|laktose|lait|noix|arachides?|oeufs?|soja|sesame|crustaces?|fruits? a coques?)\b|\b(gluten|lactose|dairy|nut|laktose)[ -]?(?:free|frei)\b/g;
const SEPARE = /^[ :]*(?:[,/&+] *|(?:et|ou|and|or|und|oder|e|o) +)?(?:(?:aux?|a la|les?|la|du|des|de la|de|to|the|gegen|al|alla|agli|ai|contre) +|(?:a |de )?l' *|d' *)?/;

function idAllergene(mot) {
  const propre = mot.trim();
  if (!propre) return [];
  const connu = ALLERGENES_ETRANGERS[propre];
  if (connu) return [connu];
  const r = resolveAllergene(propre);
  return r.nuance ? [] : r.ids;
}

function lireAllergies(ctx) {
  const ids = new Set();
  const phrases = [];
  // La phrase qui le dit, telle que tapée : « 1 enfant allergique aux arachides ».
  const garder = (a, b) => {
    if (phrases.some((p) => a >= p.a && a < p.b)) return;
    const debut = Math.max(-1, ...['\n', '.', ';', '!', '?', ',', TROU].map((c) => ctx.m.lastIndexOf(c, a - 1))) + 1;
    const reste = ctx.t.slice(b);
    const fin = /[\n;!?]|\.(?: |$)|, (?!(?:aux? |les? |la |l'|et |de |du |des |sans )?(?:gluten|lait|lactose|noix|arach|oeuf|soja|sesame|crust|poisson|moll|cel|mout|sulf|lupin|fruit))|$/.exec(reste).index;
    phrases.push({ a: debut, b: b + Math.min(fin, 90) });
  };
  for (const x of partout(ANNONCE, ctx.t)) {
    let i = x.index + x[0].length;
    if (/^(?:coeli|celia|zoli)/.test(x[0])) ids.add('gluten');
    for (let tour = 0; tour < 8; tour += 1) {
      const saut = SEPARE.exec(ctx.t.slice(i))[0].length;
      const mots = /^[a-z]+(?:[ -][a-z]+){0,3}/.exec(ctx.t.slice(i + saut))?.[0].split(' ') || [];
      let pris = 0;
      for (let n = mots.length; n > 0 && !pris; n -= 1) {
        const dit = mots.slice(0, n).join(' ');
        const trouve = idAllergene(dit);
        if (trouve.length) { trouve.forEach((id) => ids.add(id)); pris = dit.length; }
      }
      if (!pris) break;
      i += saut + pris;
    }
    // « nut allergy » : le mot est devant.
    const devant = /([a-z]+)[ -]?$/.exec(ctx.t.slice(0, x.index))?.[1];
    if (devant) idAllergene(devant).forEach((id) => ids.add(id));
    garder(x.index, i);
  }
  for (const x of partout(SANS, ctx.t)) {
    idAllergene(x[1] || x[2]).forEach((id) => ids.add(id));
    garder(x.index, x.index + x[0].length);
  }
  const note = phrases.map((p) => ctx.original(p.a, p.b).trim().replace(/^(?:[,;:.\s-]+|(?:dont|et|avec|and|und|e)\s)+|[,;:\s]+$/g, '')).filter(Boolean);
  phrases.forEach((p) => ctx.masquer(p.a, p.b));
  return { allergenesIds: sortAllergenes([...ids]), allergiesNote: [...new Set(note)].join('. ') };
}

// ── Type et occasion ───────────────────────────────────────────────────────
function lireType(ctx) {
  const age = /(?<!\d)(\d{1,3}) ?ans\b(?! de mariage)|(?<!\d)(\d{1,3})(?:th|st|nd|rd) birthday|(?<!\d)(\d{1,3})\. geburtstag|\bturning (\d{1,3})\b/.exec(ctx.t);
  const ageLu = age && !/enfants?[^.,\n]{0,14}$/.test(ctx.t.slice(0, age.index)) ? Number(age[1] || age[2] || age[3] || age[4]) : null;
  let occasion = OCCASIONS.find((o) => contient(o.motif, ctx.t))?.nom || '';
  const sansFamille = ctx.t.replace(/reunions? de famille/g, 'famille');
  let type = TYPES.find((o) => contient(o.motif, sansFamille))?.type || '';
  if (occasion && (!type || type === 'apero_dinatoire' || type === 'groupe')) type = 'groupe';
  else if (occasion && type !== 'groupe') occasion = '';
  if (!type && ageLu && ageLu >= 1) type = 'anniversaire';
  // « 50 ans de Paul » se relit en entier : l'âge n'est effacé que s'il est seul.
  if (age && type === 'anniversaire' && ageLu && !/^ (?:de|d'|of|von) ?/.test(ctx.t.slice(age.index + age[0].length))) ctx.masquer(age.index, age.index + age[0].length);
  // Seuls les mots du type retenu sont lus : « apéro puis raclette » se relit
  // dans le reste d'un repas de groupe.
  [...OCCASIONS.filter((o) => o.nom === occasion), ...TYPES.filter((o) => o.type === type)]
    .forEach((o) => { for (const x of partout(o.motif, ctx.m)) ctx.masquer(x.index, x.index + x[0].length); });
  return { type, occasion, age: type === 'anniversaire' ? ageLu : null };
}

// ── Nom ────────────────────────────────────────────────────────────────────
const NOM_MOT = "[a-z][a-z'-]*[a-z]";
const PARTICULE = '(?:de|du|des|di|da|von|van|der|den|la|le|del|della)';
const TITRES = "(?:m\\. et mme|monsieur et madame|mr et mme|mme et m\\.|madame|monsieur|mademoiselle|mme|mlle|m\\.|mr\\.?|mrs\\.?|ms\\.?|miss|frau|herrn?|signora|signore|signor|sig\\.ra|sig\\.|famille|familie|famiglia|family|dr\\.?|docteur)";
const ANNONCES_NOM = [
  `\\b(?:je m'appelle|je suis|au nom de|de la part de|my name is|this is|mein name ist|ich heisse|mi chiamo|a nome di|on behalf of)`,
  `\\b(?:nom|name|nome|client|cliente|contact)(?: ?:| )`,
  "\\bc'est",
  // « Une entreprise de Sion » dit d'où elle vient, pas son nom.
  `\\b(?:entreprise|firma|company|ditta|agence)(?! (?:de|du|des|la|le|les|di|von|of) | d')`,
];
// « Commune de Sion », « Société de tir de Fully » : le nom se garde en entier.
const COLLECTIF = /(?<![a-z-])(?:office du tourisme|entreprise|cabinet|etude|atelier|garage|(?:ski|tennis|football|basket|yacht)-?club|club|association|amicale|societe|fanfare|choeur|chorale|commune|municipalite|paroisse|ecole|college|banque|fiduciaire|fondation|confrerie|syndicat)(?= )/g;
// Ceux-là ne font un nom que suivis d'un nom propre : « Entreprise Dupont SA ».
const SUIVI_DU_NOM = /^(?:entreprise|cabinet|etude|atelier|garage)$/;
const FORME = /^ (?:sa|sarl|ag|gmbh|sagl|snc)(?![a-z])/;
const LIEN_COLLECTIF = /^ (?:(?:de la|de l'|des|de|du|d'|la|le|les|l'|et|&) ?)?/;
const FETE_DE = '\\b(?:ans|anniversaire|mariage|bapteme|communion|fiancailles|fete|birthday|wedding|hochzeit|noces) (?:de |d\'|of |von )(?:ma |mon |notre |la |le )?';
// Un courriel recopié perd souvent ses retours à la ligne.
const SALUTATIONS = /(?:cordialement|(?:meilleures|cordiales|sinceres) salutations|salutations|bien a vous|a bientot|bonne (?:journee|soiree|semaine)|(?:kind |best |warm )?regards|sincerely|many thanks|thank you|freundliche[n]? grusse[n]?|liebe grusse|beste grusse|cordiali saluti|distinti saluti|grazie(?: mille)?|merci(?: d'avance| beaucoup)?)(?:[ ,.!]*\n+\s*|[ ,.!]+)(?=[^\n]{3})/g;

const majuscule = (s) => /^\p{Lu}/u.test(s);
const enNom = (s) => s.trim().split(/\s+/).map((mot) => (
  majuscule(mot) || new RegExp(`^${PARTICULE}$|^et$|^d'`, 'i').test(mot) ? mot
    : mot.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('-')
)).join(' ');

// « l'apéro », « jusqu'au » : un mot élidé est un mot courant, sauf devant une
// majuscule (« d'Amico »).
const ELISION = /^(?:l|d|c|j|n|s|m|t|qu|jusqu|aujourd|lorsqu|puisqu|quelqu)'/;
function motConnu(mot, ecrit) {
  if (ELISION.test(mot)) return !majuscule(ecrit.slice(mot.indexOf("'") + 1));
  return MOTS_COURANTS.has(mot) || NOMBRES[mot] !== undefined || COLLECTIFS[mot] !== undefined;
}

// Deux ou trois mots qui font un nom, à partir d'une place : ils s'arrêtent au
// premier mot courant, à la ponctuation ou à ce qui est déjà lu.
const SUITE_NOM = new RegExp(`^ *(?:(?:${PARTICULE}|d') ?(?=[a-z])|(?:et|&|and|und|e) )?(${NOM_MOT}|[a-z]\\.)`);
const DEBUT_PHRASE = /(?:^|[.!?\n]\s*)$/;
function nomDepuis(ctx, debut, { capitales = false, max = 3 } = {}) {
  let i = debut;
  let nom = null;
  // « Mme Rey préfère… » : après une majuscule tapée exprès, un mot sans majuscule
  // n'est plus le nom. En début de phrase, c'est le clavier qui la met.
  let propre = capitales;
  for (let pris = 0; pris < max; pris += 1) {
    const x = SUITE_NOM.exec(ctx.m.slice(i));
    if (!x) break;
    const place = i + x[0].length - x[1].length;
    const ecrit = ctx.original(place, place + x[1].length);
    if (motConnu(x[1], ecrit) || (propre && !majuscule(ecrit)) || (!pris && /^ *(?:et|&|and|und|e) /.test(x[0]))) break;
    if (!pris && majuscule(ecrit) && !DEBUT_PHRASE.test(ctx.t.slice(0, place))) propre = true;
    i += x[0].length;
    nom = { a: nom ? nom.a : i - x[0].trimStart().length, b: i };
  }
  return nom;
}

// Les mots d'une note qui pourraient être un nom : ni courants, ni déjà lus.
function nomsPossibles(ctx) {
  const liste = [];
  let apres = 0;
  for (const x of ctx.m.matchAll(new RegExp(`(?<![a-z0-9'-])${NOM_MOT}`, 'g'))) {
    if (x.index < apres) continue;
    const n = nomDepuis(ctx, x.index);
    if (!n) continue;
    apres = n.b;
    const devant = ctx.t.slice(0, n.a);
    const debutLigne = devant.lastIndexOf('\n') + 1;
    const finLigne = ctx.t.indexOf('\n', n.b) < 0 ? ctx.t.length : ctx.t.indexOf('\n', n.b);
    liste.push({
      ...n,
      capitale: majuscule(ctx.original(n.a, n.b)),
      debutPhrase: DEBUT_PHRASE.test(devant),
      // « Vu avec Paul » : quelqu'un de la maison.
      maison: /\b(?:avec|par|with|mit|con|(?:dit|demande|demander) a) $/.test(devant),
      lieu: /\b(?:de|a|en|depuis|vers|chez|from|to|in|at|aus|nach|da|hotel|gare|eglise|rue|avenue|chateau|chemin|route|salle|salon|chapelle) $/.test(devant),
      colle: ctx.contacts.some((c) => (c.a >= n.b && /^[ ,:()-]{0,3}$/.test(ctx.t.slice(n.b, c.a))) || (n.a >= c.b && /^[ ,:()-]{0,3}$/.test(ctx.t.slice(c.b, n.a)))),
      seul: ctx.t.slice(debutLigne, finLigne).trim() === ctx.t.slice(n.a, n.b).trim() && ctx.t.trim().includes('\n'),
    });
  }
  return liste;
}

function nomCollectif(ctx) {
  for (const x of ctx.m.matchAll(COLLECTIF)) {
    if (/\b(?:un|une|a|chez|dans|vers|depuis)(?: l'| la| le)? ?$/.test(ctx.t.slice(0, x.index))) continue;
    let fin = x.index + x[0].length;
    for (let pris = 0; pris < 4; pris += 1) {
      const lien = !pris && SUIVI_DU_NOM.test(x[0]) ? /^ /.exec(ctx.m.slice(fin)) : LIEN_COLLECTIF.exec(ctx.m.slice(fin));
      const mot = lien && /^[a-z][a-z'-]*[a-z]/.exec(ctx.m.slice(fin + lien[0].length));
      if (!mot) break;
      const a = fin + lien[0].length;
      const ecrit = ctx.original(a, a + mot[0].length);
      if (motConnu(mot[0], ecrit) || (lien[0] === ' ' && !majuscule(ecrit))) break;
      fin = a + mot[0].length;
    }
    if (fin > x.index + x[0].length || x[0].includes(' ')) {
      const forme = FORME.exec(ctx.m.slice(fin));
      if (forme && majuscule(ctx.original(fin + 1, fin + forme[0].length))) fin += forme[0].length;
      const dit = ctx.original(x.index, fin);
      return `${dit.charAt(0).toUpperCase()}${dit.slice(1)}`;
    }
  }
  return '';
}

// La signature d'un courriel.
function nomSigne(ctx) {
  for (const x of ctx.m.matchAll(SALUTATIONS)) {
    const debut = x.index + x[0].length;
    const n = nomDepuis(ctx, debut, { capitales: true });
    if (n && n.a - debut < 3) return n;
  }
  return null;
}

function lireNom(ctx, langue, dejaLu) {
  const garder = (n, devant = '') => `${devant}${enNom(ctx.original(n.a, n.b))}`.trim();
  if (dejaLu) return dejaLu;
  const collectif = nomCollectif(ctx);
  const signe = nomSigne(ctx);
  // Un titre : « mme dupont », « Familie Müller ».
  for (const x of ctx.m.matchAll(new RegExp(`(?<![a-z0-9])${TITRES} (?=[a-z])`, 'g'))) {
    const n = nomDepuis(ctx, x.index + x[0].length, { max: 2 });
    if (!n) continue;
    const titre = enNom(ctx.original(x.index, x.index + x[0].length).trim());
    ctx.masquer(x.index, x.index + x[0].length);
    const personne = garder(n, `${titre} `);
    return collectif ? `${collectif}, ${personne}` : personne;
  }
  if (collectif) {
    const autre = [signe, nomsPossibles(ctx).find((n) => n.colle && n.capitale)].find((n) => n && !plier(collectif).t.includes(ctx.t.slice(n.a, n.b)));
    return autre ? `${collectif}, ${garder(autre)}` : collectif;
  }
  for (const source of ANNONCES_NOM) {
    for (const x of ctx.m.matchAll(new RegExp(`${source} ?(?=[a-z])`, 'g'))) {
      const n = nomDepuis(ctx, x.index + x[0].length, { capitales: /suis|this is|c'est|contact|client/.test(x[0]) });
      if (n) return garder(n);
    }
  }
  if (signe) return garder(signe);
  // Un nom propre à côté du téléphone, puis « les 50 ans de Paul », puis un nom
  // propre au milieu d'une note. En allemand, tous les noms ont une majuscule.
  const possibles = nomsPossibles(ctx);
  const colle = possibles.find((n) => n.colle && n.capitale);
  if (colle) return garder(colle);
  for (const x of ctx.t.matchAll(new RegExp(FETE_DE, 'g'))) {
    const n = nomDepuis(ctx, x.index + x[0].length, { capitales: true });
    if (n) return garder(n);
  }
  if (ctx.t.split(/\s+/).length > 40) return '';
  const dernier = (langue !== 'de' && possibles.find((n) => n.capitale && !n.debutPhrase && !n.lieu && !n.maison))
    || possibles.find((n) => n.seul) || possibles.find((n) => n.colle && !n.lieu);
  return dernier ? garder(dernier) : '';
}

// Le nom, partout où il est écrit : il n'a plus rien à dire à la brigade.
function effacerNom(ctx, nom) {
  if (nom.includes(', ')) { nom.split(', ').forEach((x) => effacerNom(ctx, x)); return; }
  const cherche = plier(nom).t.replace(new RegExp(`^${TITRES} `), '');
  if (cherche.length < 3) return;
  for (let i = ctx.t.indexOf(cherche); i >= 0; i = ctx.t.indexOf(cherche, i + 1)) ctx.masquer(i, i + cherche.length);
}

// « marie.dupont@… » : le nom est dans l'adresse.
const ADRESSES_SERVICE = /^(?:info|contact|office|reservations?|admin|hello|mail|events?|secretariat|direction|noreply|no-reply|bonjour|welcome|sales|marketing|rh|hr)\b/;
export function nomDeLAdresse(email) {
  const locale = String(email || '').split('@')[0];
  const x = /^([a-z]{2,})[._-]([a-z]{3,})\d*$/i.exec(locale);
  if (!x || ADRESSES_SERVICE.test(locale)) return '';
  return enNom(`${x[1].toLowerCase()} ${x[2].toLowerCase()}`);
}

// ── Langue du client ───────────────────────────────────────────────────────
function lireLangue(ctx) {
  const dite = [
    [/\b(?:parle|en|langue) anglais\b|\banglophones?\b|\benglish speaking\b/, 'en'],
    [/\b(?:parle|en|langue) allemand\b|\bgermanophones?\b|\bsuisses? allemands?\b/, 'de'],
    [/\b(?:parle|en|langue) italien\b|\bitalophones?\b/, 'it'],
  ].find(([motif]) => motif.test(ctx.t));
  if (dite) return dite[1];
  const mots = ctx.t.match(/[a-z']+/g) || [];
  const compte = Object.fromEntries(Object.keys(MOTS_LANGUE).map((l) => [l, mots.filter((x) => MOTS_LANGUE[l].includes(x)).length]));
  const [premiere, seconde] = Object.entries(compte).sort((a, b) => b[1] - a[1]);
  return premiere[1] >= 3 && premiere[1] >= seconde[1] + 2 ? premiere[0] : '';
}

// « Nous aimerions fêter les 80 ans de notre mère le samedi 17 » : pour la
// brigade, « 80 ans de notre mère ».
function lireFete(ctx) {
  const x = new RegExp(`(?<!\\d)\\d{1,3} ?ans (?:de |d')[^${TROU},.;:!?\\n]+`).exec(ctx.m);
  if (!x) return '';
  ctx.masquer(x.index, x.index + x[0].length);
  return ctx.original(x.index, x.index + x[0].length).trim().replace(BORDS, '').trim();
}

// « Rappeler jeudi à 10h », « ils viennent visiter samedi » : la brigade n'a pas
// à le lire. Une dégustation, si : elle garde sa phrase, son jour et son heure.
function oublierLeRappel(ctx, dates, heures) {
  dates.places.filter((d) => d.role === 'rappel' || d.role === 'venue').forEach((d) => {
    const place = placeDuRappel(ctx.t, d);
    const h = heures.placeRappel?.jour === d ? heures.placeRappel : null;
    const fin = Math.max(place.b, h?.b || 0);
    if (/degust|gouter|tasting|probeess|assaggi/.test(ctx.t.slice(place.a, fin))) {
      ctx.m = ctx.m.slice(0, place.a) + ctx.t.slice(place.a, fin) + ctx.m.slice(fin);
    } else ctx.masquer(place.a, fin);
  });
}

// ── Ce qui reste ───────────────────────────────────────────────────────────
const POLITESSE = /^(?:bonjour|bonsoir|hello|hi|dear|chere?s?|madame|monsieur|merci|cordialement|meilleures|salutations|bien a vous|a bientot|bonne journee|sincerement|avec mes|dans l'attente|en vous remerciant|kind|best|thank|sehr geehrte|guten|freundliche|liebe|danke|buongiorno|cordiali|grazie|objet|subject|betreff|oggetto|envoye)/;

export const MOTS_VIDES = new Set((
  'le la les des de du un une au aux en et ou on il je ne se ce sa si ca je tu te ma mon mes son ses leur leurs notre nos votre vos qu pour avec sur dans chez vers par plus moins entre jusqu apres avant '
  + 'sera serait serons serions sont est etre suis sommes nous vous ils elles que qui mais donc car ainsi aussi comme quand oui non ok svp plait sil '
  + 'environ autour personnes personne pers pax convives couverts invites gens famille groupe adultes enfants dont incluant '
  + 'aimerait aimerions aimerais voudrait voudrions voudrais souhaite souhaitons souhaiterions veulent veut cherche cherchons demande demandent organiser organisons feter celebrer faire prevoir reserver reservation disponible disponibilite dispo possible '
  + 'date dates jour jours heure heures midi soir soiree matin demain prochain prochaine repas mois semaine lundi mardi mercredi jeudi vendredi samedi dimanche '
  + 'vient viennent venir passe passent passer annule annulee reporte reportee reporter finalement plutot lieu impossible '
  + 'nom telephone tel natel portable mail email contact contacts resp responsable client cliente appel appelle rappeler rappel option hesite budget max maximum min minimum restaurant '
  + 'elle appele appelee rappele rappelee rappelle rappellera telephonee fetons feterons celebrons concernant sujet propos pouvez pourriez auriez '
  + 'puis ensuite suivi suivie suivis followed by then prevu prevue prevus prevues they them come '
  + 'dinner lunch event party celebrate celebrating celebration looking venue available availability the and for with our are is we you would like please to of on at in be will have book people guests around about am an it us my your '
  + 'und fur mit wir den der die das dem ein eine am um im bei uns ihnen unsere unser unseren sind ist mochten gerne feiern wurden '
  + 'cena pranzo essen abendessen mittagessen geburtstag hochzeit '
  + 'per con noi il lo gli di da del della una vorremmo prenotare festeggiare nostro nostra siamo saremo alle'
).split(' '));
// Ils relient deux moments. Le changement d'un groupe sans déroulé garde leur
// phrase : « apéro à 17 h suivi du repas » n'est pas l'heure du groupe.
export const LIAISONS = new Set('puis ensuite suivi suivie suivis followed by then'.split(' '));
// Seuls dans leur phrase, ces mots n'apprennent rien : « il confirme ».
const MOTS_SEULS = new Set('dit disent prefere preferent prend prennent prendra prendront prendrons prenons confirme confirment confirmee confirmes confirmation accord interesse interessee interesses interessees'.split(' '));
// Ce que l'on écrit autour de la demande : la brigade n'a pas à le lire.
const QUI = '(?:je|nous|elle|il|elles|ils|on)';
const FORMULES = [
  "suite a (?:notre|votre|son|mon|l'|un|une) ?(?:appel|echange|conversation|e-?mail|mail|message|entretien|visite|discussion|rencontre)s?(?: (?:telephoniques?|de ce (?:jour|matin)|de cet apres-midi|de tout a l'heure|d'hier))*",
  'comme (?:convenu|discute|dit|prevu)(?: (?:au telephone|par telephone|par mail|ensemble|ce matin|hier))*',
  "(?:je|nous) (?:me |nous )?(?:permets|permettons) de (?:vous|te) (?:contacter|ecrire|solliciter|demander)",
  '(?:je|nous) (?:vous|te) (?:contacte|contactons|ecris|ecrivons|sollicite|sollicitons|appelle|appelons)',
  '(?:je|nous) (?:vous )?(?:confirme|confirmons) (?:notre|la|ma|cette) (?:venue|reservation|presence|participation)',
  `${QUI} (?:souhait|voudr|aimer|desir)[a-z]+ (?:avoir |recevoir |obtenir |connaitre )?(?:un |une |votre |vos |le |les |des )?(?:devis|offre|proposition|tarifs?|prix|renseignements?|informations?|infos?)`,
  "(?:me |nous |lui |leur )?(?:envoyer|faire|faire parvenir|preparer|etablir|adresser) (?:un|une|votre|le) (?:devis|offre|proposition)",
  "on (?:m'|nous )a (?:donne|transmis|recommande|conseille) (?:votre|vos) (?:nom|adresse|coordonnees|numero|contact|etablissement|restaurant|maison)",
  'message (?:laisse )?(?:sur|au) (?:le |mon |notre )?(?:repondeur|telephone)|message vocal|appel (?:manque|en absence)',
  `(?:(?:${QUI}|et) )?(?:nous )?(?:cherch|recherch)[a-z]+ (?:une |un |de la |des )?(?:salle|lieu|endroit|restaurant|place)s?`,
  "on vient de (?:m'|nous )appeler",
  'i am writing to (?:ask|enquire|inquire|book)(?: if| about| whether| for)?|we are (?:planning|looking for)|(?:i|we) would like to(?: (?:book|organi[sz]e|know|ask))?|(?:if )?(?:do )?you have (?:any |some )?(?:availability|space|room)',
  '(?:could|can|would) you (?:please |kindly )?(?:send|give|make|prepare) (?:me|us) (?:a |an |your )?(?:quote|offer|quotation|proposal|prices?)|(?:many|kind|best) (?:thanks|regards)',
  'konnen sie (?:uns|mir) (?:bitte )?(?:eine |ein |ihre )?(?:offerte|angebot|preise) (?:schicken|senden|machen|zustellen)|(?:wir|ich) (?:suchen?|mochten?|wurden?)(?: (?:gerne|eine|ein|einen))*|haben sie (?:noch )?(?:platz|einen termin)(?: frei)?',
  "potete (?:inviarci|farci|mandarci) (?:un |il )?(?:preventivo|offerta)|avete (?:ancora )?(?:posto|disponibilita)",
  '(?:avez|auriez)-vous (?:encore )?(?:de la place|une disponibilite|des disponibilites|une (?:salle|table)(?: (?:libre|disponible))?)',
].map((x) => new RegExp(`(?<![a-z'-])(?:${x})(?![a-z])`, 'g'));
const NEGATION = /(?<![a-z])(?:(?:elles?|ils?|on|nous|je) )?n(?:e |')$/;
const ABREGE = '(?<![a-z])(?:m|mr|mme|mrs|ms|dr|env|ca|approx|max|min|tel|no|nr|st|ste|av|p|pers|sig|bzw|usw|etc|resp)';
// Un point après un chiffre finit une phrase, sauf dans une date allemande.
export const POINT = new RegExp(`(?:(?<!\\d|${ABREGE})[.!?]+|(?<=\\d)[.!?]+(?! ?(?:${Object.keys(MOIS).join('|')}|geburtstag)))(?= |\\n|$)|\\n+|;+`, 'g');
const COMPLEMENT = /[a-z'-]+ (?:de |du |des |d')(?:(?:mon|ma|mes|son|sa|ses|leurs?|notre|nos|votre|vos|la|les?) |l')?$/;
const BORDS = /^(?:[,;:.()+\s-]+|(?:et|puis|avec|and|und|mit|with|le|la|les|de|du|a|au|pour)\s)+|(?:[,;:(\s-]+|\s(?:et|ou|le|la|les|de|du|d'|a|au|pour|avec|dont|on|at|am|um|the|for|and|und|per|il|alle|ces|vers))+$/g;

// « Elle demande si on peut danser et où garer un car » : deux questions, comme
// si elle les avait posées. « Demande un devis » n'en est pas une.
const INTERROGE = "(?:s'ils? |si |ou |combien |quand |comment |quel(?:le)?s? |jusqu'a quelle |a quelle |pourquoi |ce qu)";
const INDIRECTE = new RegExp(`(?:^|(?<=[ ,(]))(?:(?:elle|il|elles|ils|on|le client|la cliente) )?(?:(?:me |nous |se )?demand(?:e|ent|ait|aient|er)|(?:veu(?:t|lent)|voudrai(?:t|ent)|aimerai(?:t|ent)|voulai(?:t|ent)) (?:aussi )?savoir|questions? ?:) ?(?:aussi |egalement |encore )?(?=${INTERROGE})`);
const QUESTION_SUIVANTE = new RegExp(`(?:, (?:et )?| et )(?=${INTERROGE})`, 'g');
function questionsIndirectes(ctx, a, b) {
  const x = INDIRECTE.exec(ctx.t.slice(a, b));
  if (!x) return null;
  const debut = a + x.index + x[0].length;
  const bornes = [debut];
  for (const y of ctx.t.slice(debut, b).matchAll(QUESTION_SUIVANTE)) {
    // « le gâteau ou le vin » : sans « et » ni virgule, « ou » est un choix.
    bornes.push(debut + y.index, debut + y.index + y[0].length);
  }
  bornes.push(b);
  const questions = [];
  for (let i = 0; i < bornes.length; i += 2) {
    const dit = ctx.original(bornes[i], bornes[i + 1]).trim().replace(/^si /i, '').replace(/^s['’](?=ils? )/i, '').replace(/[\s.,;:]+$/, '');
    if (dit.length > 3) questions.push(`${dit.charAt(0).toUpperCase()}${dit.slice(1)} ?`);
  }
  return questions.length ? { a: a + x.index, questions } : null;
}

// Ce que la lecture n'a pas rangé, tel que tapé : les phrases qui disent encore
// quelque chose, pour la brigade, et les questions du client, pour lui répondre.
// Une phrase qui parle d'argent reste au bureau. `entiers` : les places dont la
// phrase se garde entière.
function lireReste(ctx, entiers = [], changement = false) {
  const reste = [];
  const demandes = [];
  const ajouter = (liste, a, b) => {
    const dit = ctx.original(a, b).trim().replace(BORDS, '').trim();
    if (dit.length > 1 && !liste.includes(dit)) liste.push(dit);
  };
  const parler = (a, b, question) => {
    const phrase = ctx.t.slice(a, b);
    if (!phrase.trim() || POLITESSE.test(phrase.trim())) return;
    if (/\bbudget|\d ?(?:chf|francs?|frs?\b|\.-)|\bchf\b/.test(phrase)) return;
    if (!question && entiers.some(([x, y]) => x >= a && y <= b)) { ajouter(reste, a, b); return; }
    const mots = [...ctx.m.slice(a, b).matchAll(/[a-z]{2,}|\d+/g)].filter((x) => !MOTS_VIDES.has(x[0]) || (changement && LIAISONS.has(x[0])));
    if (!mots.length || mots.every((x) => MOTS_SEULS.has(x[0]))) return;
    if (question) { ajouter(demandes, a, b); return; }
    // Un nombre ne se comprend qu'avec ce qui l'entoure : la phrase entière.
    if (mots.some((x) => /\d/.test(x[0]))) { ajouter(reste, a, b); return; }
    // Du premier au dernier mot non lu, sans déborder sur ce qui l'a été.
    const debut = a + mots[0].index;
    const dernier = mots[mots.length - 1];
    const fin = a + dernier.index + dernier[0].length;
    const trou = ctx.m.indexOf(TROU, fin);
    // « Enterrement de mon père » : « mon père » seul ne voudrait rien dire.
    const lien = COMPLEMENT.exec(ctx.t.slice(a, debut)) || NEGATION.exec(ctx.t.slice(a, debut));
    ajouter(reste, lien ? a + lien.index : Math.max(a, ctx.m.lastIndexOf(TROU, debut) + 1), trou < 0 ? b : Math.min(b, trou));
  };
  let debut = 0;
  for (const x of [...ctx.t.matchAll(POINT), { index: ctx.t.length, 0: '' }]) {
    const indirectes = x[0].includes('?') ? null : questionsIndirectes(ctx, debut, x.index);
    indirectes?.questions.forEach((q) => { if (!demandes.includes(q)) demandes.push(q); });
    const bout = indirectes ? indirectes.a : x.index;
    if (x[0].includes('?')) parler(debut, x.index, true);
    else {
      let a = debut;
      for (const v of [...ctx.t.slice(debut, bout).matchAll(/, /g), { index: bout - debut }]) {
        parler(a, debut + v.index, false);
        a = debut + v.index + 2;
      }
    }
    debut = x.index + x[0].length;
  }
  return { reste, demandes };
}

// ── La durée d'un séjour ───────────────────────────────────────────────────
// « Séminaire de 3 jours », mais ni « il reste 3 jours pour confirmer » ni
// « 5 jours avant ».
const JOURNEES = new RegExp(`(?:(?<![a-z])(?:(?:d'une )?duree(?: ?:| de)?|pendant|durant|during|wahrend) )?${G}${NB} (?:jours?|journees?|days?|tage|giorni)${D}`, 'g');
const PAS_DUREE = /(?:rest\w*|sous|d'ici|dans(?: les)?|jusqu'a|within|innerhalb|entro|delai(?: de)?|option(?: de| pour| sur)?|valable|garde\w*|bloqu\w*|apres|repon\w*|tou(?:s|tes) les) $/;
const PAS_DUREE_APRES = /^ (?:avant|apres|plus tard|a l'avance|pour (?:confirm|repondre|se decid|reflechi|decid)|before|after|later|in advance|to (?:confirm|decide)|vorher|davor|danach|prima|dopo)/;
function lireDuree(ctx) {
  for (const x of ctx.m.matchAll(JOURNEES)) {
    const b = x.index + x[0].length;
    if (PAS_DUREE.test(ctx.t.slice(0, x.index)) || PAS_DUREE_APRES.test(ctx.t.slice(b))) continue;
    ctx.masquer(x.index, b);
    const n = valeurNombre(x[1]);
    return n > 1 && n <= 14 ? n : null;
  }
  return null;
}

// Le petit mot devant une date ou une heure déjà lue : « à partir du 9 février ».
const DEVANT = new RegExp(`(?<![a-z])(?:a partir(?: du| de| d')?|starting|from|ab|dal|dalle) ?(?=${TROU})`, 'g');

// Une heure seule dans son bout de phrase (« 60 personnes à 20 h ») est celle du
// groupe, même quand un autre bout nomme l'apéritif.
const MIDI_SEUL = /(?<=(?:^|[ (])(?:a|vers|pour|des|samedi|dimanche|vendredi|jeudi|mercredi|mardi|lundi) )midi(?= ?(?:[,.;\n]|$))/;
const boutDe = (t, h) => [Math.max(-1, ...[...t.slice(0, h.a).matchAll(/[,;\n]|\.(?= )/g)].map((x) => x.index)) + 1, h.b + t.slice(h.b).search(/[,;\n]|\.(?= |$)|$/)];
// « On mange à 20 h », « décalé à 20 h » parlent de la table ; « le DJ arrive à 16 h », non.
const DE_LA_TABLE = /^(?:fete|mang|table|service|decal|avanc|recul|repouss|debut|commenc)/;
const autreAffaire = (ctx, h) => (ctx.m.slice(...boutDe(ctx.t, h)).match(/[a-z]{2,}/g) || []).some((m) => m === 'enfants' || !(MOTS_VIDES.has(m) || DE_LA_TABLE.test(m)));
function heureSeule(ctx, heures, nommes) {
  const seule = heures.find((h) => {
    if (h.finale || h.jusqua || !h.poids) return false;
    const [a, b] = boutDe(ctx.t, h);
    return !nommes.some(([x, y]) => x < b && y > a) && !(ctx.m.slice(a, b).match(/[a-z]{3,}/g) || []).some((m) => !MOTS_VIDES.has(m));
  });
  return seule?.debut || '';
}

// La livraison et l'installation ne sont pas l'arrivée du groupe.
const COULISSES = /livr|install|montage|acces|prepar|deliver|setup|set up|aufbau|liefer/;
// L'arrivée d'un séminaire, mais ni « début de l'apéro » ni « arrivée du conférencier ».
const ARRIVEE_DITE = /(?<![a-z])(?:accueil|cafe|rendez-vous|rdv|debut|commenc|arriv|start|begin|ankunft)/;
const PAS_L_ARRIVEE = /(?<![a-z])(?:pause|aper|soiree|souper|repas|diner|lunch|gateau|(?:de|en) plus|arriv\w* (?:du|de la) (?!groupe))/;
const phraseDe = (t, a, b) => `${t.slice(Math.max(0, a - 60), a).split(/[,.;\n]/).pop()}${t.slice(a, b + 30).split(/[,.;\n]/)[0]}`;

// ─────────────────────────────────────────────────────────────────────────────
// Le résultat ne porte que ce qui a été trouvé : une clé absente n'a pas été
// dite.
// ─────────────────────────────────────────────────────────────────────────────
// `sansDeroule` : rien n'est rangé, les moments nommés se rendent à part
// (`moments` ; `momentEcarte` : l'un d'eux est annulé, livré, pas encore décidé),
// pour un groupe qui a déjà son déroulé (lireChangement.js).
export function lireDemande(texte, { aujourdhui, faits = [], sansDeroule = false }) {
  const source = String(texte || '').slice(0, 8000);
  if (!source.trim()) return {};
  const ctx = contexte(source);
  const langue = lireLangue(ctx);
  const entetes = lireEntetes(ctx);
  const email = entetes.email || lireEmail(ctx);
  if (entetes.email) lireEmail(ctx);
  const longues = lireDatesLongues(ctx);
  const telephone = lireTelephone(ctx);
  const menuDit = lireMenuDit(ctx);
  const dates = lireDates(ctx, aujourdhui, longues, faits);
  const heures = lireHeures(ctx, dates);
  const moment = lireMoment(ctx);
  const type = lireType(ctx);
  const budget = lireBudget(ctx);
  const nbJours = lireDuree(ctx);
  const chambres = new RegExp(`${G}${NB} (?:chambres?|rooms?|zimmer|doppelzimmer|camere)${D}`).exec(ctx.m);
  if (chambres) ctx.masquer(chambres.index, chambres.index + chambres[0].length);
  const convives = lireConvives(ctx);
  // Les nombres et les heures qui ne sont ni la table ni le repas se relisent
  // avec leur phrase.
  [...heures.autres, ...convives.autres].forEach(({ a, b }) => { ctx.m = ctx.m.slice(0, a) + ctx.t.slice(a, b) + ctx.m.slice(b); });
  const allergies = lireAllergies(ctx);
  const nom = lireNom(ctx, langue, entetes.nom) || nomDeLAdresse(email);
  const fete = type.type === 'anniversaire' ? lireFete(ctx) : '';
  if (nom) effacerNom(ctx, nom);
  oublierLeRappel(ctx, dates, heures);
  for (const x of [...ctx.m.matchAll(DEVANT)]) ctx.masquer(x.index, x.index + x[0].length);
  FORMULES.forEach((motif) => { for (const x of ctx.t.matchAll(motif)) ctx.masquer(x.index, x.index + x[0].length); });
  const { deroule, moments, ecarte, pris, entiers, nommes } = lireDeroule(ctx, {
    heures: heures.toutes, nombres: convives.tous, principal: convives.meilleur, places: dates.places, nbGroupe: convives.nbMax, vides: MOTS_VIDES, changement: sansDeroule,
  });
  // « On arrive à 18h, repas à 19h30 » : l'heure du groupe est celle du repas, celle
  // de l'arrivée se relit avec sa phrase.
  const { retenue } = heures;
  if (deroule && retenue && !pris.some(([a]) => a === retenue.a)) ctx.m = ctx.m.slice(0, retenue.a) + ctx.t.slice(retenue.a, retenue.b) + ctx.m.slice(retenue.b);
  pris.forEach(([a, b]) => ctx.masquer(a, b));
  // « Apéro 18 h, repas 20 h » : un repas qui commence par un apéritif, pas un
  // apéritif dînatoire.
  if (type.type === 'apero_dinatoire' && deroule?.some((m) => genreMoment(m.titre) === 'repas')) type.type = null;
  const heureAPart = nommes.length && !sansDeroule ? heureSeule(ctx, heures.toutes, nommes) || (moment === 'midi' && MIDI_SEUL.test(ctx.t) ? '12:00' : '') : '';
  const { reste, demandes } = lireReste(ctx, entiers, sansDeroule);
  // `autreHeure` : ce qu'il reste à lire quand l'heure du groupe n'est pas celle-là.
  let autreHeure = null;
  if (retenue && !sansDeroule && !nommes.some(([a]) => a === retenue.a) && autreAffaire(ctx, retenue)) {
    ctx.m = ctx.m.slice(0, retenue.a) + ctx.t.slice(retenue.a, retenue.b) + ctx.m.slice(retenue.b);
    autreHeure = lireReste(ctx, entiers).reste;
  }
  if (fete) [reste, autreHeure].forEach((x) => x?.unshift(fete));

  if (dates.dates.length === 1 && !dates.dates[0].fin && nbJours) {
    const [a, m, j] = dates.dates[0].date.split('-').map(Number);
    dates.dates[0].fin = new Date(Date.UTC(a, m - 1, j + nbJours - 1)).toISOString().slice(0, 10);
  }
  // Un séminaire se dit par son arrivée : « de 9 h à 17 h, pause à 10 h ».
  // Le petit déjeuner de ceux qui dorment sur place n'est pas leur arrivée.
  const surPlace = type.type === 'seminaire' && Boolean(dates.dates[0]?.fin || nbJours > 1);
  const auReveil = (h) => surPlace && /petits?[- ]dej|breakfast|fruhstuck/.test(phraseDe(ctx.t, h.a, h.b));
  const possibles = type.type === 'seminaire' && deroule ? heures.toutes.filter((h) => !h.finale && !h.jusqua && h.debut >= '05:00' && !auReveil(h) && !COULISSES.test(phraseDe(ctx.t, h.a, h.b))) : [];
  // « Début 13 h 30 » : la pause de 10 h est celle du lendemain.
  const annonces = surPlace ? possibles.filter((h) => { const dite = phraseDe(ctx.t, h.a, h.b); return ARRIVEE_DITE.test(dite) && !PAS_L_ARRIVEE.test(dite); }) : [];
  const debutLu = (annonces.length ? annonces : possibles).map((h) => h.debut).sort()[0] || '';
  const sansReveil = surPlace ? (deroule || []).filter((m) => !PETIT_DEJEUNER.test(m.titre)) : deroule;
  const duDeroule = heurePrincipale(sansReveil, type.type) || heurePrincipale(deroule, type.type);
  const lu = {
    type: type.type, occasion: type.occasion, age: type.age,
    dates: dates.dates.length ? dates.dates : null, periode: dates.periode, nbJours,
    // « Samedi midi » sans heure : midi, sinon le groupe partirait au service
    // du soir dans Réservations.
    // Avec un déroulé, l'heure du groupe est celle de son repas, et la fin d'un
    // apéritif n'est pas la fin de la fête.
    heure: (duDeroule && debutLu && (annonces.length || debutLu < duDeroule) ? debutLu : duDeroule) || heures.heure || (moment === 'midi' ? '12:00' : ''),
    heureFin: (deroule?.some((m) => m.fin === heures.heureFin) ? '' : heures.heureFin) || heureDeFin(deroule), moment, deroule, heureAPart, autreHeure,
    // Un seul moment n'est pas un déroulé, mais il a le sien dans celui d'un
    // groupe déjà connu (momentsDits.js).
    seul: !sansDeroule && !deroule && moments.length === 1 ? moments[0] : null,
    moments: sansDeroule && moments.length ? moments : null, momentEcarte: (sansDeroule && ecarte) || null,
    nbMin: convives.nbMin, nbMax: convives.nbMax, nbApero: convives.nbApero,
    enfants: convives.enfants, vegetariens: convives.vegetariens,
    nom, telephone, email, budget, menuDit, langue,
    allergenesIds: allergies.allergenesIds.length ? allergies.allergenesIds : null, allergiesNote: allergies.allergiesNote,
    chambres: chambres ? valeurNombre(chambres[1]) : null,
    surprise: /\bsurprise\b|\buberraschung\b|\bsorpresa\b/.test(ctx.t) || null,
    rappel: dates.rappel || heures.heureRappel ? { date: dates.rappel?.date || null, heure: heures.heureRappel || null, ...(dates.rappel?.rdv ? { rdv: true } : {}) } : null,
    limite: dates.limite?.date || null, dits: dates.dits.length ? dates.dits : null,
    reste: reste.length ? reste : null, demandes: demandes.length ? demandes : null,
  };
  return Object.fromEntries(Object.entries(lu).filter(([, v]) => v !== null && v !== undefined && v !== ''));
}
