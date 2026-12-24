// ─────────────────────────────────────────────────────────────────────────────
// Les dates d'une note : « le 12 ou le 19 juin », « du 12 au 14.06 », « samedi
// prochain », « un samedi de juin ». Fonctions pures, lues par lireDemande.js.
//
// `ctx` porte le texte plié (`t`), sa copie de travail (`m`, où ce qui est déjà
// lu est effacé) et `masquer(debut, fin)`.
// ─────────────────────────────────────────────────────────────────────────────

import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { dateIso, jourSemaine } from './jours.js';
import { JOURS, JOURS_COURTS, MOIS, MOIS_ANGLAIS, MOIS_SAISON, NOMBRES, SAISONS } from './motsDemande.js';

const parLongueur = (mots) => [...mots].sort((x, y) => y.length - x.length).join('|');
export const J_LONGS = parLongueur(Object.keys(JOURS));
const J_COURTS = parLongueur(Object.keys(JOURS_COURTS));
export const M_TOUS = parLongueur(Object.keys(MOIS));
// Les mois écrits en entier : un abrégé seul (« sept », « mars » mis à part) se
// confond avec un nombre ou un mot courant.
const M_LONGS = parLongueur(Object.keys(MOIS).filter((x) => x.length > 4 || ['mars', 'mai', 'juin', 'aout', 'june', 'july', 'marz', 'juni', 'juli', 'may'].includes(x)));
const M_ANGLAIS = parLongueur(MOIS_ANGLAIS);

// « Jeudi soir 18 février » : le moment peut se glisser entre le jour et sa date.
const JOUR = `(?:(?:(${J_LONGS})|(${J_COURTS})\\.?)[ ,]*(?:(?:(?:a |au )?midi|(?:au )?soir|matin|apres-midi|mittag|abend|lunch|evening|morning|night|sera|pranzo)[ ,]+)?(?:(?:le|the|den|dem|il) )?)?`;
const QUANTIEME = '(\\d{1,2}|premier|first)(?:er|st|nd|rd|th|\\.)?';
const quantieme = (s) => (/^\d/.test(s) ? Number(s) : 1);
const LIEN = "(?: ?(?:,|/|-|&|\\+) ?| (?:ou|et|au|a|oder|und|bis|or|and|to|o|e|al|jusqu'au) )";
const ARTICLE = '(?:(?:le|les|du|the|den|dem|il|dal|el) )?';
const AVANT = "(?<![a-z0-9'.,/:-])";

const LISTE_MOIS = new RegExp(
  `${AVANT}${JOUR}${QUANTIEME}(?:${LIEN}${ARTICLE}${JOUR}${QUANTIEME})* ?(?:de |d'|of |di |von )?(?:(${M_TOUS})\\.?)(?![a-z])(?:[ ,]{0,2}(?:de |')?(20\\d{2}|(?<=')\\d{2})(?!\\d))?`, 'g'
);
const UN_JOUR = new RegExp(`${JOUR}${QUANTIEME}`, 'g');
const MOIS_AVANT = new RegExp(
  `${AVANT}${JOUR}(${M_ANGLAIS})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?!\\d|:|h)(?:(?: ?- ?| to | or | and )(\\d{1,2})(?:st|nd|rd|th)?(?!\\d|:|h))?(?:,? (20\\d{2})(?!\\d))?`, 'g'
);
const CHIFFRES_ISO = /(?<![\d-])(20\d{2})-(\d{2})-(\d{2})(?![\d-])/g;
const CHIFFRES_LONGS = new RegExp(`${AVANT}${JOUR}(\\d{1,2})([./-])(\\d{1,2})\\4(20\\d{2})(?!\\d)`, 'g');
const CHIFFRES = new RegExp(`${AVANT}${JOUR}(\\d{1,2})([./-])(\\d{1,2})(?:\\4(\\d{2}))?(\\.)?(?![\\d/]|[.,:]\\d| ?(?:h|chf|fr|francs?|%)(?![a-z]))`, 'g');

const ETENDUE = /^[ ,]*(?:-|au|jusqu'au|a|bis(?: zum)?|to|until|till|al|fino al) *(?:le |the |den |dem )?$/;
const ENUMERE = /^ *(?:,|\/|ou|et|or|and|oder|und|o|e)? *(?:le |the |den |il )?$/;
const ENSEMBLE = /^ *(?:et|und|and|e|&|\+) *(?:le |the |den |il )?$/;

// Ce qui entoure une date dit à quoi elle sert : un rappel, un rendez-vous (il
// vient voir la salle ou goûter le menu), une limite, une naissance, une date
// abandonnée. Sinon, c'est la date demandée.
// « Mme Dupont a rappelé : le 19 juin » raconte un appel, il n'en demande pas.
const RAPPEL = /(?:(?!(?<=[a-z'] (?:nous |m')?(?:a|ont) (?:deja )?)rappele(?![a-z]))rappel\w*|recontact\w*|relanc\w*|call\w*(?: \w+)? back|ring back|zuruckruf\w*|richiam\w*)[^.\n;!?]{0,26}$/;
const VENUE = /(?:rdv|rendez-vous|repass\w*|appointment|appuntamento|visit\w*|besichtig\w*|sopralluog\w*|degust\w*|tasting|probeess\w*|assaggi\w*)[^.\n;!?]{0,26}$/;
const VENUE_APRES = /^(?: ?(?:a|at|um|vers|alle) \d{1,2} ?(?:h|:|\.|uhr|am|pm)? ?(?:\d{2})?(?: uhr)?|(?: ?\d{1,2} ?h(?: ?\d{2})?))?[^.\n;!?,\d]{0,24}\b(?:visiter|besichtig\w*|anschauen|to (?:visit|see the \w+)|pour (?:une )?visite|gouter|deguster|(?:voir|vedere) (?:la |les? |l'|il |nos |votre |vos )(?:salles?|sala|lieux?|maison|restaurant|ristorante|cadre|terrasse|locaux))/;
// Un rendez-vous, même quand la note ne dit aucune autre date. « Visite de la
// cave le 12 juin, 30 personnes » est bien la date du groupe.
const VENUE_SURE = /rdv|rendez-vous|repass|appointment|appuntamento|besichtig|sopralluog|visiter|voir|vedere|anschauen|to see/;
const MARIAGE = /mariage|wedding|hochzeit|matrimonio|nozze/;
const LIMITE = /(?:jusqu'(?:au|a)|d'ici(?: au| a)?|avant|au plus tard|option[^.\n;!?]{0,14}|repon\w*[^.\n;!?]{0,10}|until|before|by|bis(?: zum| am)?|spatestens(?: am)?|entro) *(?:le |the |den |il )?$/;
const IGNOREE = /(?:\bnee?|born|geboren|nat[oa]|depuis|since|seit|l'an dernier|l'annee derniere|appele|ecrit|recu) *(?:le |en |au |on |am |il )?$/;
const ABANDON = /(?:au lieu|a la place|plutot que|instead of|rather than|statt|invece|(?:^|[ ,])(?:pas|non|not|nicht))(?: (?:du|de|on|am|vom|dem|del|di))? *(?:le |the |den |dem |il )?$/;
const ABANDON_APRES = /^[ ,:(]*(?:c'est |est |n'est |is |ist )?(?:annulee?s?|cancell?ed|abgesagt|annullat[oa]|impossible|(?:pas|plus|not|nicht|non) (?:possible|libre|dispo\w*|available|moglich|frei|possibile))(?![a-z])/;
// « Reporté du 12 au 19 juin » : ce n'est pas un séjour, seul le 19 compte.
const REPORT = /(?<![a-z])(?:report\w*|deplac\w*|decal\w*|repouss\w*|avanc\w*|chang\w*|mov\w*|postpon\w*|reschedul\w*|verschieb\w*|verschob\w*|verleg\w*|spost\w*|rinvi\w*)[^.\n;!?,]{0,30}$/;

// `depuis` : la fin de la date précédente. « Rappeler samedi, mariage le 12 » :
// le mot « rappeler » est pour samedi.
export function roleDe(t, a, b, depuis = 0) {
  const avant = t.slice(Math.max(depuis, a - 46), a);
  const apres = t.slice(b, b + 60);
  if (RAPPEL.test(avant)) return 'rappel';
  if (ABANDON.test(avant) || ABANDON_APRES.test(apres)) return 'ignoree';
  if (VENUE.test(avant) || VENUE_APRES.test(apres)) return 'venue';
  if (IGNOREE.test(avant)) return 'ignoree';
  if (LIMITE.test(avant)) return 'limite';
  return 'demandee';
}

// Ce qui parle du rappel, du rendez-vous ou du délai : du mot qui le dit
// jusqu'au bout.
export function placeDuRappel(t, { a, b, role }) {
  const depart = Math.max(0, a - 46);
  const x = { rappel: RAPPEL, venue: VENUE, limite: LIMITE }[role].exec(t.slice(depart, a));
  const y = role === 'venue' ? VENUE_APRES.exec(t.slice(b, b + 60)) : null;
  return { a: x ? depart + x.index : a, b: y ? b + y[0].length : b };
}

// L'année d'un jour sans année : la prochaine fois qu'il tombe.
function prochaine(mois, jour, aujourdhui, anneeDite) {
  if (anneeDite) return dateIso(anneeDite, mois, jour);
  const a = Number(aujourdhui.slice(0, 4));
  for (let i = 0; i <= 4; i += 1) {
    const iso = dateIso(a + i, mois, jour);
    if (iso && iso >= aujourdhui) return iso;
  }
  return null;
}

// Le prochain quantième, sans mois : « le 12 », « samedi 12 ».
function prochainQuantieme(jour, aujourdhui) {
  const [a, m] = aujourdhui.split('-').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = new Date(Date.UTC(a, m - 1 + i, 1));
    const iso = dateIso(d.getUTCFullYear(), d.getUTCMonth() + 1, jour);
    if (iso && iso >= aujourdhui) return iso;
  }
  return null;
}

const numeroJour = (long, court) => (long ? JOURS[long] : court ? JOURS_COURTS[court] : null);
const annee4 = (a) => (a ? Number(a.length === 2 ? `20${a}` : a) : null);

// Une année écrite seule vaut pour les dates qui n'en ont pas.
function anneeSeule(ctx, aujourdhui) {
  const m = /(?<![\d./-])(20[2-4]\d)(?![\d./-])/.exec(ctx.m);
  if (m && Number(m[1]) >= Number(aujourdhui.slice(0, 4))) return Number(m[1]);
  if (/\b(?:l'annee|an) prochaine?\b|\bl'an prochain\b|\bnext year\b|\bnachstes jahr\b|\bnachsten jahr\b|\bl'anno prossimo\b/.test(ctx.t)) return Number(aujourdhui.slice(0, 4)) + 1;
  return null;
}

// Les dates écrites avec leur année en quatre chiffres se lisent avant les
// numéros de téléphone, qui ont autant de chiffres qu'elles.
export function lireDatesLongues(ctx) {
  const lues = [];
  for (const x of ctx.m.matchAll(CHIFFRES_ISO)) {
    const iso = dateIso(Number(x[1]), Number(x[2]), Number(x[3]));
    if (iso) lues.push({ a: x.index, b: x.index + x[0].length, iso, jourDit: null });
  }
  for (const x of ctx.m.matchAll(CHIFFRES_LONGS)) {
    const iso = dateIso(Number(x[6]), Number(x[5]), Number(x[3]));
    if (iso) lues.push({ a: x.index, b: x.index + x[0].length, iso, jourDit: numeroJour(x[1], x[2]) });
  }
  lues.forEach((d) => ctx.masquer(d.a, d.b));
  return lues;
}

function lireListes(ctx, aujourdhui, anneeDite) {
  const lues = [];
  for (const x of ctx.m.matchAll(LISTE_MOIS)) {
    const groupes = x.slice(1);
    const annee = annee4(groupes[groupes.length - 1]) || anneeDite;
    const mois = MOIS[groupes[groupes.length - 2]];
    const corps = x[0].slice(0, x[0].lastIndexOf(groupes[groupes.length - 2]));
    let jours = [...corps.matchAll(UN_JOUR)].map((j) => ({
      a: x.index + j.index, b: x.index + j.index + j[0].length, jour: quantieme(j[3]), jourDit: numeroJour(j[1], j[2]),
    }));
    // « 20, 12 juin » : une virgule seule ne fait pas une liste de jours.
    if (jours.length === 2 && /^ ?, ?$/.test(ctx.t.slice(jours[0].b, jours[1].a)) && !/\b(?:le|les|du) $/.test(ctx.t.slice(0, jours[0].a))) jours = jours.slice(1);
    const garde = jours.filter((j) => j.jour >= 1 && j.jour <= 31);
    garde.forEach((j, i) => {
      const iso = prochaine(mois, j.jour, aujourdhui, annee);
      if (!iso) return;
      const fin = i === garde.length - 1 ? x.index + x[0].length : j.b;
      lues.push({ a: j.a, b: fin, iso, jourDit: j.jourDit });
    });
  }
  lues.forEach((d) => ctx.masquer(d.a, d.b));
  for (const x of ctx.m.matchAll(MOIS_AVANT)) {
    const annee = annee4(x[6]) || anneeDite;
    const mois = MOIS[x[3]];
    const debut = prochaine(mois, Number(x[4]), aujourdhui, annee);
    if (!debut) continue;
    const fin = x.index + x[0].length;
    const lie = x[5] ? prochaine(mois, Number(x[5]), aujourdhui, annee) : null;
    const suite = /-| to /.test(x[0].slice(x[0].indexOf(x[4])));
    lues.push({ a: x.index, b: fin, iso: debut, jourDit: numeroJour(x[1], x[2]), fin: lie && suite ? lie : undefined });
    if (lie && !suite) lues.push({ a: fin, b: fin, iso: lie, jourDit: null });
    ctx.masquer(x.index, fin);
  }
  return lues;
}

function lireChiffres(ctx, aujourdhui, anneeDite) {
  const lues = [];
  for (const x of ctx.m.matchAll(CHIFFRES)) {
    const jourDit = numeroJour(x[1], x[2]);
    const jour = Number(x[3]);
    const mois = Number(x[5]);
    const annee = annee4(x[6]) || anneeDite;
    const devant = ctx.t.slice(0, x.index);
    // « 24/7 », et un point sans rien qui dise une date : « 12.10 » peut être
    // un prix ou une heure.
    if (x[0] === '24/7' || x[0] === '7/7') continue;
    if (x[4] === '.' && !x[6] && !x[7] && !jourDit && !/(?:^|[ (])(?:le|du|au|ou|et|les|date ?:?|am|vom|bis|den|oder|und|on|the|il|dal|al|jusqu'au)[ ]$/.test(devant)) continue;
    if (x[4] === '-' && !x[6]) continue;
    if (/(?:^|[ (])(?:a|vers|des|um|at|alle|gegen) $/.test(devant) && x[4] === '.') continue;
    const iso = jour >= 1 && jour <= 31 && mois >= 1 && mois <= 12 ? prochaine(mois, jour, aujourdhui, annee) : null;
    if (iso) lues.push({ a: x.index, b: x.index + x[0].length, iso, jourDit });
  }
  lues.forEach((d) => ctx.masquer(d.a, d.b));
  return lues;
}

// « … ou le 19 » derrière une date qui porte le mois.
function lireSuites(ctx, lues) {
  const suites = [];
  const motif = new RegExp(`^(?: ?, ?| )(?:ou|et|puis|or|and|oder|und|o|e) (?:le |the |den |il |du )(?:(${J_LONGS}) )?(\\d{1,2})(?:er|th|st|nd|rd|\\.)?(?![\\d:/]| ?(?:h|heures?|uhr|pers|pax|personnes?)(?![a-z]))`);
  lues.forEach((d) => {
    let depart = d.b;
    let base = d.iso;
    for (let i = 0; i < 4; i += 1) {
      const x = motif.exec(ctx.m.slice(depart));
      if (!x) break;
      const [a, m, j] = base.split('-').map(Number);
      const q = Number(x[2]);
      const mois = new Date(Date.UTC(a, m - 1 + (q > j ? 0 : 1), 1));
      const iso = dateIso(mois.getUTCFullYear(), mois.getUTCMonth() + 1, q);
      if (!iso) break;
      const debut = depart + x[0].search(/(?:le|the|den|il|du) /);
      const fin = depart + x[0].length;
      suites.push({ a: debut, b: fin, iso, jourDit: x[1] ? JOURS[x[1]] : null });
      base = iso;
      depart = fin;
    }
  });
  suites.forEach((d) => ctx.masquer(d.a, d.b));
  return suites;
}

export const UNITES_APRES = "(?![\\d:/]|[.,]\\d| ?(?:h|heures?|uhr|pers|pax|personnes?|personen|people|ans|jours?|tage|days?|nuits?|menus?|francs?|chf|fr|e|eme|etage|fois|%)(?![a-z]))";
function lireSansMois(ctx, aujourdhui) {
  const lues = [];
  const jourNombre = new RegExp(`${AVANT}(${J_LONGS})(?: le| the| den| der| il)? (\\d{1,2})(?:er|st|nd|rd|th|\\.)?${UNITES_APRES}`, 'g');
  const seul = new RegExp(`${AVANT}(?:le|du|am|den|il) (\\d{1,2})(?:er)?${UNITES_APRES}`, 'g');
  for (const x of ctx.m.matchAll(jourNombre)) {
    const iso = prochainQuantieme(Number(x[2]), aujourdhui);
    if (iso) lues.push({ a: x.index, b: x.index + x[0].length, iso, jourDit: JOURS[x[1]] });
  }
  lues.forEach((d) => ctx.masquer(d.a, d.b));
  const seuls = [];
  for (const x of ctx.m.matchAll(seul)) {
    const iso = prochainQuantieme(Number(x[1]), aujourdhui);
    if (iso) seuls.push({ a: x.index, b: x.index + x[0].length, iso, jourDit: null });
  }
  seuls.forEach((d) => ctx.masquer(d.a, d.b));
  return [...lues, ...seuls];
}

const RELATIVES = [
  [/\bapres-demain\b|\bapres demain\b|\bday after tomorrow\b|\bubermorgen\b|\bdopodomani\b/g, 2],
  [/\bdemain\b|\btomorrow\b|(?<!guten |schonen |am )\bmorgen\b(?! ?(?:fruh|s\b))|\bdomani\b/g, 1],
  [/\baujourd'hui\b|\bce (?:soir|midi)\b|\btoday\b|\btonight\b|\bheute\b|\boggi\b|\bstasera\b/g, 0],
  [/\b(?:dans|in|tra|fra) (?:une? |un'|an |one |einer |una )?(?:(?:petite |demi-|demi |half an |halben |mezz'?)?(?:heure|hour|stunde|ora)|(?:\d{1,3}|deux|trois|two|three|zwei|drei|due|tre|quelques|einigen) ?(?:heures?|h|hours?|stunden|ore|min|minutes?|minuten|minuti))\b/g, 0],
];
function lireRelatives(ctx, aujourdhui) {
  const lues = [];
  RELATIVES.forEach(([motif, n]) => {
    for (const x of ctx.m.matchAll(motif)) {
      lues.push({ a: x.index, b: x.index + x[0].length, iso: zurichAjouterJours(aujourdhui, n), jourDit: null });
    }
    lues.forEach((d) => ctx.masquer(d.a, d.b));
  });
  for (const x of ctx.m.matchAll(/\b(?:dans|in|tra|fra) (\d{1,2}|une?|deux|trois|quatre|two|three|zwei|drei|due|tre|eine[rm]?) (jours?|semaines?|days?|weeks?|tagen?|wochen?|giorni|settiman[ae])\b/g)) {
    const n = /^\d/.test(x[1]) ? Number(x[1]) : NOMBRES[x[1]] || 1;
    const pas = /^(?:sem|week|woch|sett)/.test(x[2]) ? 7 : 1;
    lues.push({ a: x.index, b: x.index + x[0].length, iso: zurichAjouterJours(aujourdhui, n * pas), jourDit: null });
    ctx.masquer(x.index, x.index + x[0].length);
  }
  return lues;
}

const PARTIES = { debut: 'debut', early: 'debut', anfang: 'debut', inizio: 'debut', mi: 'milieu', mid: 'milieu', mitte: 'milieu', meta: 'milieu', fin: 'fin', late: 'fin', 'end of': 'fin', ende: 'fin', fine: 'fin' };
const UN_MOIS = new RegExp(`(?<![a-z0-9'])(?:(debut|mi|fin|early|mid|late|end of|anfang|mitte|ende|inizio|meta|fine)[ -](?:de |d'|of |di )?)?(${M_LONGS})(?![a-z])(?:,? (20\\d{2})(?!\\d))?`, 'g');
const UNE_SAISON = new RegExp(`(?:\\b(?:cet|cette|en|au|a l'|l'|d'|debut|fin|mi-|plein|this|next|in|im|diesen|nachsten|in|questa|in|la prossima)[ ]?(?:l'|the )?)(${Object.keys(SAISONS).join('|')})(?![a-z])(?: (prochaine?|20\\d{2}))?`, 'g');

const moisIso = (a, m) => dateIso(a, m, 1).slice(0, 7);
function anneeDuMois(mois, aujourdhui, dite) {
  const [a, m] = aujourdhui.split('-').map(Number);
  return dite || (mois >= m ? a : a + 1);
}

// Sans jour précis : les mois demandés, les jours de la semaine, la partie du
// mois. L'écran en tire les dates à proposer.
function lirePeriode(ctx, aujourdhui, anneeDite) {
  const trouves = [];
  for (const x of ctx.m.matchAll(UN_MOIS)) {
    const devant = ctx.t.slice(0, x.index);
    // « may » est aussi un verbe : il lui faut une année ou un mot de date.
    if (x[2] === 'may' && !x[3] && !x[1] && !/\b(?:in|of|this|next) $/.test(devant)) continue;
    const mois = MOIS[x[2]];
    trouves.push({ a: x.index, b: x.index + x[0].length, mois, annee: annee4(x[3]) || anneeDite, partie: x[1] ? PARTIES[x[1]] : null });
  }
  let mois = [];
  trouves.forEach((x, i) => {
    const avant = trouves[i - 1];
    const annee = x.annee || anneeDuMois(x.mois, aujourdhui, null);
    const lien = avant ? ctx.t.slice(avant.b, x.a) : '';
    const etendue = avant && /^ (?:a|et|to|and|bis|und|e) $|^ ?- ?$/.test(lien) && /\b(?:entre|de|between|from|von|zwischen|da|tra) $/.test(ctx.t.slice(0, avant.a));
    if (etendue) {
      let [a, m] = mois[mois.length - 1].split('-').map(Number);
      for (let k = 0; k < 11 && moisIso(a, m) < moisIso(annee < a || (annee === a && x.mois < m) ? a + 1 : annee, x.mois); k += 1) {
        m += 1;
        if (m > 12) { m = 1; a += 1; }
        mois.push(moisIso(a, m));
      }
    } else mois.push(moisIso(annee, x.mois));
    ctx.masquer(x.a, x.b);
  });
  if (!mois.length) {
    for (const x of ctx.m.matchAll(UNE_SAISON)) {
      const [premier, nombre] = MOIS_SAISON[SAISONS[x[1]]];
      const dite = x[2] && /^\d/.test(x[2]) ? Number(x[2]) : anneeDite;
      const [a, m] = aujourdhui.split('-').map(Number);
      const finie = (premier + nombre - 1 - 1) % 12 + 1 < m && premier + nombre <= 13;
      const annee = dite || (finie ? a + 1 : a);
      for (let k = 0; k < nombre; k += 1) {
        const rang = premier + k;
        mois.push(moisIso(annee + (rang > 12 ? 1 : 0), ((rang - 1) % 12) + 1));
      }
      ctx.masquer(x.index, x.index + x[0].length);
      break;
    }
  }
  mois = [...new Set(mois)].filter((x) => x >= aujourdhui.slice(0, 7)).slice(0, 12);
  if (!mois.length) return anneeDite ? { mois: [], jours: [], partie: null, annee: anneeDite } : null;
  const jours = [];
  for (const x of ctx.m.matchAll(new RegExp(`(?<![a-z0-9])(${J_LONGS})s?(?![a-z0-9])`, 'g'))) {
    // « Un samedi de juin, rappeler jeudi » : jeudi n'est pas un jour demandé.
    const devant = ctx.t.slice(0, x.index);
    if (roleDe(ctx.t, x.index, x.index + x[0].length) !== 'demandee' && !/\b(?:un|des|les|chaque|any|every|eine[nm]?|jeden) $/.test(devant)) continue;
    if (!jours.includes(JOURS[x[1]])) jours.push(JOURS[x[1]]);
    ctx.masquer(x.index, x.index + x[0].length);
  }
  if (!jours.length) {
    const fin = /\bweek-?ends?\b|\bwochenende\b|\bfine settimana\b/.exec(ctx.m);
    if (fin) { jours.push(6, 7); ctx.masquer(fin.index, fin.index + fin[0].length); }
  }
  if (!jours.length && /\ben semaine\b|\bunter der woche\b|\bweekdays?\b|\binfrasettimanale\b/.test(ctx.t)) jours.push(1, 2, 3, 4);
  return { mois, jours: jours.sort((x, y) => x - y), partie: trouves.length === 1 ? trouves[0].partie : null };
}

// Un jour de la semaine seul : le prochain. « samedi en huit », une semaine
// plus tard. « Samedi prochain » n'est pas le même jour pour tout le monde :
// les deux se proposent, le client choisit.
const PROCHAIN_APRES = /^ (?:prochain|prossimo)(?![a-z])/;
const PROCHAIN_AVANT = /(?:next|nachste[nr]?) $/;
function lireJoursSeuls(ctx, aujourdhui) {
  const lues = [];
  const motif = new RegExp(`(?<![a-z0-9'-])(?:(un|des|les|tous les|chaque|n'importe quel|any|every|some|einen?|jeden) )?(${J_LONGS})(s)?(?![a-z0-9])(?: (en (?:huit|8|quinze|15)))?`, 'g');
  for (const x of ctx.m.matchAll(motif)) {
    if (x[1] || x[3]) continue;
    const voulu = JOURS[x[2]];
    const ecart = ((voulu - jourSemaine(aujourdhui) + 7) % 7) || 7;
    const plus = x[4] ? (/8|huit/.test(x[4]) ? 7 : 14) : 0;
    const b = x.index + x[0].length;
    lues.push({ a: x.index, b, iso: zurichAjouterJours(aujourdhui, ecart + plus), jourDit: voulu });
    if (!plus && (PROCHAIN_APRES.test(ctx.t.slice(b)) || PROCHAIN_AVANT.test(ctx.t.slice(0, x.index)))) {
      lues.push({ a: b, b, iso: zurichAjouterJours(aujourdhui, ecart + 7), jourDit: voulu });
    }
  }
  lues.forEach((d) => ctx.masquer(d.a, d.b));
  return lues;
}

// Toutes les dates d'une note. `longues` vient de lireDatesLongues.
//   dates    : [{ date, fin, jourDit }] les dates demandées, dans l'ordre du texte
//   periode  : { mois, jours, partie } quand aucun jour n'est dit
//   rappel   : { date, rdv } quand le rappeler, ou quand il vient (rdv)
//   limite   : { date } jusqu'à quand il veut réfléchir
//   dits     : ces rappels et délais, mot pour mot
// `faits` : ceux que les appels d'avant ont déjà réglés. « Rappeler demain »
// reste dans la note et ne se propose plus.
export function lireDates(ctx, aujourdhui, longues = [], faits = []) {
  const anneeDite = anneeSeule(ctx, aujourdhui);
  const lues = [...longues, ...lireListes(ctx, aujourdhui, anneeDite)];
  lues.push(...lireChiffres(ctx, aujourdhui, anneeDite));
  lues.push(...lireSuites(ctx, lues));
  lues.push(...lireSansMois(ctx, aujourdhui));
  lues.push(...lireRelatives(ctx, aujourdhui));
  const periode = lirePeriode(ctx, aujourdhui, anneeDite);
  lues.push(...lireJoursSeuls(ctx, aujourdhui));
  lues.sort((x, y) => x.a - y.a);

  const suivies = [];
  lues.forEach((d) => {
    const avant = suivies[suivies.length - 1];
    const lien = avant ? ctx.t.slice(avant.b, d.a) : '';
    if (avant && ETENDUE.test(lien) && REPORT.test(ctx.t.slice(Math.max(0, avant.a - 46), avant.a))) {
      avant.role = 'ignoree';
    } else if (avant && !avant.fin && d.iso > avant.iso) {
      const deSuite = zurichAjouterJours(avant.iso, 1) === d.iso;
      if ((ETENDUE.test(lien) && d.iso <= zurichAjouterJours(avant.iso, 30)) || (ENSEMBLE.test(lien) && deSuite)) {
        avant.fin = d.iso;
        avant.b = d.b;
        return;
      }
    }
    suivies.push({ ...d, fin: d.fin || null });
  });

  const resultat = { dates: [], periode: null, rappel: null, limite: null, dits: [], places: suivies };
  const regles = [...faits];
  const demander = (d) => {
    if (resultat.dates.length < 6 && !resultat.dates.some((x) => x.date === d.iso)) resultat.dates.push({ date: d.iso, fin: d.fin, jourDit: d.jourDit });
  };
  suivies.forEach((d, i) => {
    const avant = suivies[i - 1];
    // « Rappeler le 12 ou le 13 » : les deux jours disent la même chose.
    d.role ||= avant && avant.role !== 'ignoree' && ENUMERE.test(ctx.t.slice(avant.b, d.a)) ? avant.role : roleDe(ctx.t, d.a, d.b, avant ? avant.b : 0);
    if (d.role === 'ignoree') return;
    if (d.role !== 'demandee') {
      const place = placeDuRappel(ctx.t, d);
      const dit = ctx.t.slice(place.a, place.b).trim();
      resultat.dits.push(dit);
      const deja = regles.indexOf(dit);
      if (deja >= 0) { regles.splice(deja, 1); return; }
    }
    if (d.iso < aujourdhui) return;
    if (d.role === 'limite') { resultat.limite ||= { date: d.iso }; return; }
    if (d.role === 'rappel' || d.role === 'venue') {
      // Le plus proche : c'est lui qui attend quelqu'un.
      if (!resultat.rappel || d.iso < resultat.rappel.date) resultat.rappel = { date: d.iso, rdv: d.role === 'venue', place: d };
      return;
    }
    demander(d);
  });
  const { rappel } = resultat;
  if (rappel?.rdv && !resultat.dates.length && !periode?.mois.length && !MARIAGE.test(ctx.t)
    && !VENUE_SURE.test(ctx.t.slice(Math.max(0, rappel.place.a - 46), rappel.place.b + 40))) {
    rappel.place.role = 'demandee';
    demander(rappel.place);
    resultat.rappel = null;
  }
  if (!resultat.dates.length) resultat.periode = periode;
  return resultat;
}
