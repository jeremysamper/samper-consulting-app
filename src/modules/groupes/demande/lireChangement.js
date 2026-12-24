// ─────────────────────────────────────────────────────────────────────────────
// Lire le changement d'un groupe : « finalement 45 personnes », « décalé d'une
// semaine », « 5 de plus, arrivée à 19h30 ». Tout se compte à partir du groupe
// tel qu'il est enregistré (`base`). Fonction pure et hors ligne, bâtie sur la
// lecture d'une demande.
//
// Une case mal lue ici déplace un vrai groupe. Un nombre, une date ou une heure
// ne sont pris que si leur phrase les annonce comme un changement, ou ne dit
// rien d'autre : « 3 personnes arrivent plus tard » reste une phrase pour la
// brigade.
// ─────────────────────────────────────────────────────────────────────────────

import { sortAllergenes } from '../../../utils/allergenes.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { genreMoment, heurePrincipale, momentPrincipal } from '../deroule.js';
import { enPhrases } from './demande.js';
import { joursDe } from './disponibilite.js';
import { dateIso, jourSemaine } from './jours.js';
import { J_LONGS, M_TOUS, UNITES_APRES } from './lireDates.js';
import { D, ENFANTS, G, LIAISONS, lireDemande, MOTS_VIDES, NB, plier, POINT, valeurNombre, VEGETARIENS } from './lireDemande.js';
import { titresDits } from './lireDeroule.js';
import { apparier, arriveeAPart, momentNomme } from './momentsDits.js';
import { COLLECTIFS, JOURS, UNITES_CONVIVES } from './motsDemande.js';

// Un nombre et son unité, nommés : `nA`, puis `uAP` (personnes), `uAE` (enfants)
// ou `uAV` (végétariens).
const nombre = (nom) => `(?<n${nom}>${NB.slice(1)}`;
const unite = (nom) => `(?:(?<u${nom}P>${UNITES_CONVIVES})|(?<u${nom}E>${ENFANTS})|(?<u${nom}V>${VEGETARIENS}))${D}`;
const sorte = (g, nom) => (g[`u${nom}E`] ? 'enfants' : g[`u${nom}V`] ? 'vegetariens' : 'nb');
const lire = (motif) => new RegExp(motif, 'g');

const PLUS = '(?:de plus|en plus|supplementaires?|additionnels?|more|extra|additional|mehr|zusatzlich\\w*|in piu)(?![a-z])';
const MOINS = '(?:de moins|en moins|less|fewer|weniger|in meno|desistements?|annulations?|malades?|absents?|excuses?|ne viennent (?:plus|pas)|annulent|se desistent|cancell?ed|dropped out)(?![a-z])';
const DONT = `(?:,? (?:dont|incluant|including|davon|di cui) ${nombre('C')} ?${unite('C')})?`;
// « au lieu de 60 », « plutôt que samedi », « statt um 18 Uhr ».
const AU_LIEU = "(?:au lieu|a la place|plutot que?|instead|rather than|anstatt|statt|invece)[ ,]?(?:(?:de|du|des|of|di|del|delle|dello|von|vom|dem|den|the|le|la|les|a|am|on|al|at|um|qu)(?: |')|d')*";
const JOUR_DU_MOIS = `(?:(?:${J_LONGS}) )?\\d{1,2}(?:er|st|nd|rd|th|\\.)?(?: (?:de )?(?:${M_TOUS})(?![a-z])|[./]\\d{1,2})(?:[ ./]?(?:20)?\\d{2}(?!\\d))?`;
const HEURE = '\\d{1,2} ?(?:h|uhr|heures?|:)(?: ?\\d{2})?(?![a-z0-9])|midi|minuit|(?:le )?soir|noon|(?:the )?evening|mittag|abend';

// ── Ce qui annonce un changement ───────────────────────────────────────────
const VERBE_DATE = 'report\\w*|decal\\w*|deplac\\w*|repouss\\w*|avanc\\w*|chang\\w*|mov\\w*|postpon\\w*|resched\\w*|verschieb\\w*|verschob\\w*|vorverleg\\w*|verleg\\w*|spost\\w*|rinvi\\w*|anticip\\w*';
const ANNONCE = new RegExp(`(?<![a-z])(?:finalement|au final|plutot|desormais|maintenant|nouvel\\w*|nouveau|${VERBE_DATE}|modif\\w*|sera|seront|serons|ce sera|passe(?:r|nt|ra)? (?:a|au)|instead|rather|now|will be|statt\\w*|jetzt|neue?s?|invece|adesso|sara)(?![a-z])`);
const ANNONCE_NB = new RegExp(`(?<![a-z])(?:finalement|au final|desormais|maintenant|now|jetzt|adesso|nouveau \\w+(?: de)?|nombre[^.,;\\n\\d]{0,28}|total[^.,;\\n\\d]{0,14}|number[^.,;\\n\\d]{0,20}|anzahl[^.,;\\n\\d]{0,20}|numero[^.,;\\n\\d]{0,20}|pass\\w* (?:a|de)|descend\\w* a|mont\\w* a|redui\\w* a|(?:on|nous|ils|elles) (?:est|sont|sera|seront|serons|sommes|serait|seraient)|(?:we|they) (?:are|will be)|there (?:are|will be)|(?:wir|es|sie) (?:sind|werden|kommen)|siamo|saremo|sono|saranno)(?: ?:| (?:que|plus que|finalement|au total|en tout|environ|donc|only|now|just|nur|jetzt|noch|zu|solo|in|a|de))* ?${NB}(?![a-z0-9])`);
// Une date ou une heure de travail : la livraison des fleurs n'est pas le repas.
const AUTRE_AFFAIRE = /livr|depos|install|apport|recuper|\bpa[iy]|verse|virement|factur|acompte|demont|\bmont(?:er|ent|e)\b|decor|repet|visit|\brdv\b|rendez|rappel|appel|repond|envoy|\bmail|signe|devis|degust|gouter|confirm|nombre|liste|choix|\bdj\b|musi|fleur|photo|gateau|ceremon|eglise|\bcar\b|\bbus\b|deliver|\bpay|deposit|liefer|bezahl|conferm|consegn/;

const CREUX = new Set((
  'finalement final nouveau nouvelle nouvel changement changer change changent modifier modification modifie decaler decale decalent decalage deplacer deplace deplacent '
  + 'reporter reporte reportent report repousser repousse repoussent avancer avance avancent retarder retarde mettre met passer passe passent plutot maintenant desormais '
  + 'total definitif definitive exact arrivee arrive arrivent arriver arrivera arriveront debut commence commencer noter note numero contact joindre portable adresse '
  + 'elle il elles ils cliente client confirme confirmes confirmee confirmees confirment confirmer ajouter ajoute rajouter enlever enleve retirer retire seulement juste donc dejeuner diner souper repas service table '
  + 'groupe convives invites tous toutes monde heure heures horaire servi servir viennent vient venir soit fera aura lieu prevu prevue date jour pas meme memes reste restent inchange inchangee '
  + 'prefere preferent prefererait prefereraient mme mlle madame monsieur mademoiselle frau herr signora signor mrs miss '
  + 'reduire reduit reduisent monter monte montent descendre descend descendent augmenter augmente baisser baisse group everyone alle '
  + 'move moved change changed new instead now only arrive arrival verschieben verlegen neu neue neuer jetzt nur ankunft spostare nuovo nuova adesso solo arrivo'
).split(' '));
const utiles = (t) => (t.match(/[a-z]{3,}|(?<![a-z])(?:dj|tv)(?![a-z])|\d+/g) || []).filter((x) => LIAISONS.has(x) || (!MOTS_VIDES.has(x) && !CREUX.has(x)));

// La phrase autour d'une place : ce qui est devant, ce qui est derrière.
function phraseAutour(t, a, b) {
  const debut = Math.max(...['\n', ';', '!', '?', ', ', '. '].map((c) => { const i = t.lastIndexOf(c, a - 1); return i < 0 ? 0 : i + c.length; }));
  const fin = /[\n;!?]|, |\.(?: |$)|$/.exec(t.slice(b)).index + b;
  return { avant: t.slice(debut, a), apres: t.slice(b, fin), toute: t.slice(debut, fin), debut, fin };
}
const rienDAutre = (p) => !utiles(`${p.avant} ${p.apres}`).some((m) => !p.siens.has(m));

// Le texte, dont chaque morceau compris est remplacé : par « finalement » quand
// la suite de sa phrase reste à lire comme un changement.
const ANNONCER = ' finalement ';
function atelier(texte, nom) {
  // Les mots du nom du client : « Mme Rey préfère le vendredi ».
  const siens = new Set(utiles(plier(nom || '').t));
  let ecrit = texte;
  let plie = plier(ecrit);
  return {
    lire: () => ({ ecrit, ...plie }),
    prendre(motif, comprendre) {
      const pris = [];
      for (const x of plie.t.matchAll(lire(motif))) {
        const b = x.index + x[0].length;
        const autour = phraseAutour(plie.t, x.index, b);
        const suite = comprendre(x.groups || {}, { ...autour, dite: ecrit.slice(plie.place[autour.debut], plie.place[autour.fin]), siens }, x);
        if (suite) pris.push([plie.place[x.index], plie.place[b], suite === true ? ' ' : suite]);
      }
      pris.reverse().forEach(([a, b, suite]) => { ecrit = `${ecrit.slice(0, a)}${suite}${ecrit.slice(b)}`; });
      if (pris.length) plie = plier(ecrit);
    },
  };
}

// ── Les nombres ────────────────────────────────────────────────────────────
function lireNombres(atelier, base, pose) {
  const ecarts = { nb: 0, enfants: 0, vegetariens: 0 };
  // « 12 personnes de plus à l'apéro » : pas à table.
  const { horsDuRepas } = momentsDuGroupe(base);
  const note = { prendre: (motif, comprendre) => atelier.prendre(motif, (g, p, x) => (horsDuRepas(p.toute) ? false : comprendre(g, p, x))) };
  const bouger = (quoi, n) => {
    ecarts[quoi] += n;
    // Deux enfants de plus sont deux personnes de plus.
    if (quoi === 'enfants') ecarts.nb += n;
  };
  const dont = (g, sens) => { if (g.nC) ecarts[sorte(g, 'C')] += sens * valeurNombre(g.nC); };
  // « 60 -> 45 », « de 60 à 45 personnes ».
  note.prendre(`(?:${G}${nombre('A')}(?: ?${unite('A')})? ?)?[-=]> ?${nombre('B')}(?: ?${unite('B')})?(?![a-z0-9:./]| ?(?:h|heures?|uhr)(?![a-z]))`, (g) => {
    pose[sorte(g, 'B') === 'nb' ? sorte(g, 'A') : sorte(g, 'B')] = valeurNombre(g.nB);
    return ' ';
  });
  note.prendre(`(?<![a-z])(?:de|from|von|da) ${nombre('A')}(?: ?${unite('A')})? (?:a|to|auf|zu) ${nombre('B')}(?: ?${unite('B')})?(?![a-z0-9:.]| ?(?:h|heures?|uhr)(?![a-z]))`, (g, p) => {
    const quoi = sorte(g, 'B') === 'nb' ? sorte(g, 'A') : sorte(g, 'B');
    const [a, b] = [valeurNombre(g.nA), valeurNombre(g.nB)];
    if (a !== base[quoi] && a <= b && !/pass|descend|mont|redui|augment|chang|drop|go(?:es|ing)? |erhoh|reduz/.test(p.avant)) return false;
    pose[quoi] = b;
    return ' ';
  });
  // « 45 au lieu de 60 », « 45 et non 60 » : ce qui est devant se lit comme un changement.
  note.prendre(`${G}${nombre('A')}(?: ?${unite('A')})?(?: ${AU_LIEU}|,? (?:et |and |und |e )?(?:non|pas|not|nicht) (?:a |de )?)${nombre('B')}(?: ?${unite('B')})?(?![a-z0-9:.]| ?(?:h|heures?|uhr)(?![a-z]))`, (g, p, x) => {
    // « le 19 au lieu du 12 » parle de dates.
    if (!g.uAP && !g.uAE && !g.uAV && !g.uBP && !g.uBE && !g.uBV && /(?:du|del|vom|the|le|am) ?$/.test(x[0].slice(0, x[0].length - g.nB.length))) return false;
    if (/(?:^| )(?:le|du|au|am|den|the|il) $/.test(p.avant)) return false;
    pose[sorte(g, 'A') === 'nb' ? sorte(g, 'B') : sorte(g, 'A')] = valeurNombre(g.nA);
    return ' ';
  });
  // « Moins 5 personnes », mais « au moins 50 personnes ».
  note.prendre(`(?<!\\bau )(?<![a-z])moins ${nombre('A')} ${unite('A')}`, (g) => { bouger(sorte(g, 'A'), -valeurNombre(g.nA)); return ' '; });
  // « Une dizaine de personnes en moins ».
  note.prendre(`${G}(?:une? )?(?<col>${Object.keys(COLLECTIFS).join('|')})(?: (?:de |d')?(?:${UNITES_CONVIVES}))? (?:(?<plus>${PLUS})|${MOINS})`, (g) => { ecarts.nb += (g.plus ? 1 : -1) * COLLECTIFS[g.col]; return ' '; });
  note.prendre(`(?<![a-z])(?:aucune?|pas de|plus de|plus aucune?|no|no more|keine|nessun\\w*) (?:(?<uAV>${VEGETARIENS})|(?<uAE>${ENFANTS}))${D}`, (g) => { pose[g.uAV ? 'vegetariens' : 'enfants'] = 0; return ' '; });
  // « 5 personnes de plus, dont 2 enfants », « 3 désistements ».
  note.prendre(`${G}${nombre('A')}(?: ?${unite('A')})? ${PLUS}${DONT}`, (g) => { bouger(sorte(g, 'A'), valeurNombre(g.nA)); dont(g, 1); return ' '; });
  note.prendre(`${G}${nombre('A')}(?: ?${unite('A')})? ${MOINS}${DONT}`, (g) => { bouger(sorte(g, 'A'), -valeurNombre(g.nA)); dont(g, -1); return ' '; });
  // « ajouter 2 enfants », « 5 more people », « +5 ».
  note.prendre(`(?<![a-z])(?:r?ajout\\w*|add|aggiung\\w*|encore|weitere|noch|altr[ei]) ${nombre('A')} ${unite('A')}`, (g) => { bouger(sorte(g, 'A'), valeurNombre(g.nA)); return ' '; });
  note.prendre(`${G}${nombre('A')} (?:more|additional|extra|weitere|altr[ei]|autres) ${unite('A')}`, (g) => { bouger(sorte(g, 'A'), valeurNombre(g.nA)); return ' '; });
  note.prendre(`(?<![a-z])(?:enlev\\w*|retir\\w*|remove|togli\\w*) ${nombre('A')} ${unite('A')}`, (g) => { bouger(sorte(g, 'A'), -valeurNombre(g.nA)); return ' '; });
  note.prendre(`(?<![\\w.,+])\\+ ?(?<nA>\\d{1,3})(?: ?${unite('A')})?(?=[ ,.;\\n]|$)`, (g) => { bouger(sorte(g, 'A'), Number(g.nA)); return ' '; });
  // « -3 personnes » : personne n'annonce un groupe de 3 par un signe moins.
  note.prendre(`(?<![\\w.,-])- ?(?<nA>\\d{1,3}) ?(?:${UNITES_CONVIVES})${D}`, (g) => { if (Number(g.nA) * 2 > base.nb) return false; ecarts.nb -= Number(g.nA); return ' '; });
  return ecarts;
}

// ── Les heures ─────────────────────────────────────────────────────────────
const DUREE = "(?<duree>(?:une?|one|an|eine|un'|\\d{1,2}|deux|two|zwei|due) ?(?:h|heures?|hours?|stunden?|or[ae])(?: ?\\d{2}(?!\\d)| et demie?)?|(?:une )?demi[- ]?heure|half an hour|(?:eine )?halbe stunde|mezz'ora|\\d{1,3} ?(?:min|minutes?|minuten|minuti)|(?:un )?quart d'heure)(?![a-z0-9])";
const EN_AVANT = '(?:plus tot|avant|en avance|earlier|before|fruher|prima)';
const EN_ARRIERE = '(?:plus tard|apres|en retard|de retard|later|spater|dopo)';
function minutesDe(ecrit) {
  if (/quart/.test(ecrit)) return 15;
  if (/demi[- ]?heure|half an|halbe|mezz/.test(ecrit)) return 30;
  const x = /^(\d+|une?|one|an|eine|un'|deux|two|zwei|due) ?(min|h|or|st)?\w*(?: ?(\d{2})| et demi)?/.exec(ecrit);
  if (!x) return null;
  const n = /^\d/.test(x[1]) ? Number(x[1]) : /deux|two|zwei|due/.test(x[1]) ? 2 : 1;
  if (/min/.test(ecrit)) return n;
  return n * 60 + (Number(x[3]) || (/et demi/.test(ecrit) ? 30 : 0));
}
const deux = (n) => String(n).padStart(2, '0');
function decalerHeure(heure, minutes) {
  if (!heure || !minutes) return '';
  const [h, m] = heure.split(':').map(Number);
  const total = h * 60 + m + minutes;
  return total >= 0 && total < 24 * 60 ? `${deux(Math.floor(total / 60))}:${deux(total % 60)}` : '';
}
// Un groupe qui a son déroulé : l'heure d'un moment nommé est la sienne. Celle du
// repas est aussi celle du groupe, tant qu'elles vont ensemble ; « arrivée à 18 h »
// aussi, quand rien ne vient avant le repas.
const ARRIVEE = /(?<![a-z])(?:arriv\w*|ankunft|ankomm\w*)(?![a-z])/;
function momentsDuGroupe(base) {
  const connus = base.deroule || [];
  const principal = momentPrincipal(connus, base.type);
  const aPart = arriveeAPart(connus, base.type);
  // Un déroulé sans repas : celui que l'on nomme est celui du groupe, comme sans
  // déroulé.
  const sansRepas = base.type !== 'seminaire' && !connus.some((m) => genreMoment(m.titre) === 'repas');
  const leRepas = (titre) => sansRepas && genreMoment(titre) === 'repas';
  const nomme = (titre) => connus.length > 0 && (aPart || genreMoment(titre) !== 'accueil') && !leRepas(titre);
  const duGroupe = (m) => (principal ? m.id === principal.id && (!base.heure || m.heure === base.heure) : heurePrincipale([{ ...m, heure: '12:00' }], base.type) !== '');
  // Ceux qui mangent sont ceux du groupe, même si l'heure du groupe est celle de
  // l'arrivée ; un repas qui a son nombre à lui le garde.
  const compte = (m) => (base.type !== 'seminaire' && m.id === principal?.id ? !m.nb : duGroupe(m));
  return {
    connus, nomme, leRepas, duGroupe, compte, arriveeSeule: (t) => aPart && ARRIVEE.test(t),
    // La phrase parle d'un autre moment que le repas.
    horsDuRepas: (t) => titresDits(t).filter(nomme).some((titre) => { const m = momentNomme(connus, titre); return !m || !compte(m); }),
  };
}
const poserMoment = (pose, id, champs) => {
  pose.moments = [...(pose.moments || []).filter((m) => m.id !== id), { ...(pose.moments || []).find((m) => m.id === id), id, ...Object.fromEntries(Object.entries(champs).filter(([, v]) => v)) }];
};

const TOUT = /(?<![a-z])(?:tout(?! le monde)|toute la (?:soiree|journee|fete)|l'ensemble|everything|alles|tutto)(?![a-z])/;
// 23 h 30 et une heure de plus : 0 h 30.
const tourner = (heure, minutes) => { const [h, m] = heure.split(':').map(Number); const n = (h * 60 + m + minutes + 1440) % 1440; return `${deux(Math.floor(n / 60))}:${deux(n % 60)}`; };
function lireHeuresDecalees(note, base, pose) {
  const { connus, nomme, duGroupe } = momentsDuGroupe(base);
  const poser = (minutes, p) => {
    // « 3 personnes arrivent une heure plus tard » : pas tout le groupe.
    if (new RegExp(`${G}${NB} ?(?:${UNITES_CONVIVES})`).test(p.toute)) return false;
    // « L'apéro est décalé d'une heure » : lui, pas le repas.
    const titres = titresDits(p.toute).filter(nomme);
    const vise = titres.length === 1 ? momentNomme(connus, titres[0]) : null;
    if (titres.length && !(vise && duGroupe(vise))) {
      const sienne = decalerHeure(vise?.heure, minutes);
      if (sienne) { poserMoment(pose, vise.id, { heure: sienne }); return ANNONCER; }
      pose.aGarder.push(p.dite);
      return ', ';
    }
    const heure = decalerHeure(base.heure, minutes);
    if (!heure) return false;
    // « On décale tout d'une heure » : chaque moment, pas seulement le repas.
    const tout = !titres.length && TOUT.test(p.toute);
    const annonce = new RegExp(`${VERBE_DATE}|retard|finalement|plutot|(?:ils|elles|on|nous|le groupe|they|we|sie|wir) (?:arriv|vien|sera|seront|serons|will|komm)`).test(p.avant);
    if (!annonce && !vise && !rienDAutre(p)) return false;
    pose.heure = heure;
    if (tout) connus.filter((m) => m.heure).forEach((m) => poserMoment(pose, m.id, { heure: tourner(m.heure, minutes), fin: m.fin && tourner(m.fin, minutes) }));
    return ANNONCER;
  };
  note.prendre(`(?:d'|de |by |um |di )?${DUREE} (?:(?<tot>${EN_AVANT})|(?<tard>${EN_ARRIERE}))(?![a-z])`, (g, p) => poser(minutesDe(g.duree) * (g.tot ? -1 : 1), p));
  note.prendre(`(?<verbe>${VERBE_DATE}|retard\\w*|delay\\w*)(?<fil>[^.,;\\n\\d]{0,24}?) (?:d'|de |by |um |di )${DUREE}`, (g, p) => (/avanc|vorverleg|anticip/.test(g.verbe) ? poser(-minutesDe(g.duree), { ...p, avant: g.verbe }) : poser(minutesDe(g.duree), { ...p, avant: g.verbe })));
  // « à midi au lieu du soir », « 19h30 au lieu de 18h ».
  note.prendre(`${AU_LIEU}(?:${HEURE})`, () => ANNONCER);
}

// ── Les dates ──────────────────────────────────────────────────────────────
const UNITE_TEMPS = '(?:(?<uJ>jours?|days?|tage?n?|giorn[oi])|(?<uS>semaines?|weeks?|wochen?|settiman[ae])|(?<uM>mois|months?|monate?n?|mes[ei])|(?<uA>ans?|annees?|years?|jahre?n?|ann[oi]))(?![a-z])';

// Un mois ou un an de plus : le même jour de la semaine, à choisir dans le mois.
function memeJourAutreMois(date, mois) {
  const [a, m] = date.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + mois, 1));
  return { mois: [`${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}`], jours: [jourSemaine(date)], partie: null };
}
// Le jour de la semaine le plus proche de la date actuelle.
function jourProche(date, voulu, aujourdhui) {
  const ecart = ((voulu - jourSemaine(date) + 10) % 7) - 3;
  const iso = zurichAjouterJours(date, ecart);
  return iso < aujourdhui ? zurichAjouterJours(iso, 7) : iso;
}
// Un quantième sans mois : celui du groupe, ou le suivant s'il est passé.
function quantiemeProche(date, jour, aujourdhui, plusTard) {
  const [a, m] = date.split('-').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = new Date(Date.UTC(a, m - 1 + i, 1));
    const iso = dateIso(d.getUTCFullYear(), d.getUTCMonth() + 1, jour);
    if (iso && iso >= aujourdhui && (!plusTard || iso > date)) return iso;
  }
  return null;
}
// « Le 19 juin », sans année : l'année la plus proche de la date actuelle.
const SANS_ANNEE = new RegExp(`(?<![a-z])(?:${M_TOUS})(?![a-z])|\\d{1,2}[./]\\d{1,2}(?![./]?\\d)`);
function anneeDuGroupe(lue, date, aujourdhui) {
  const [, m, j] = lue.date.split('-').map(Number);
  const a = Number(date.slice(0, 4));
  const loin = (iso) => Math.abs(Date.parse(iso) - Date.parse(date));
  const possibles = [a - 1, a, a + 1].map((x) => dateIso(x, m, j)).filter((iso) => iso && iso >= aujourdhui);
  const dit = lue.jourDit && possibles.filter((iso) => jourSemaine(iso) === lue.jourDit);
  return [...(dit?.length ? dit : possibles)].sort((x, y) => loin(x) - loin(y))[0] || lue.date;
}

// « Le vendredi » est celui de sa semaine ; « vendredi prochain » part d'aujourd'hui.
function dateDite(lue, t, date, aujourdhui) {
  if (SANS_ANNEE.test(t)) return /20\d\d|\d[./]\d{1,2}[./]\d/.test(t) ? lue.date : anneeDuGroupe(lue, date, aujourdhui);
  const seul = lue.jourDit && !/\d|prochain|next|nachst|prossim|demain|tomorrow|morgen|domani|aujourd|today|heute|oggi/.test(t);
  return seul ? jourProche(date, lue.jourDit, aujourdhui) : lue.date;
}

function lireDatesDecalees(note, base, aujourdhui, pose) {
  const retenir = (iso, jourDit = null) => {
    if (!iso) return false;
    pose.dates = [{ date: iso, fin: null, jourDit }];
    return ANNONCER;
  };
  const annonce = (p) => (new RegExp(`(?<![a-z])(?:${VERBE_DATE}|finalement|plutot|ce sera|passe(?:r|nt)? (?:a|au)|instead|rather|jetzt|invece)`).test(p.toute) && !AUTRE_AFFAIRE.test(p.toute)) || rienDAutre(p);
  const decaler = (g, sens, p) => {
    if (!annonce(p)) return false;
    const n = sens * (/^(?:la|une?|one|an?|eine[rnm]?|un'?)$/.test(g.nT || 'une') ? 1 : valeurNombre(g.nT) || 1);
    if (g.uM || g.uA) { pose.periode = memeJourAutreMois(base.date, n * (g.uA ? 12 : 1)); return ANNONCER; }
    return retenir(zurichAjouterJours(base.date, n * (g.uS ? 7 : 1)));
  };
  const N = `(?<nT>${NB.slice(1)}`;
  note.prendre(`(?<![a-z])(?:d'|de |by |um |di )?(?:${N}|(?<=[ ']|^)(?:an?|einen?)) ${UNITE_TEMPS} (?:(?<tot>${EN_AVANT})|${EN_ARRIERE})(?![a-z])`, (g, p) => decaler(g, g.tot ? -1 : 1, p));
  note.prendre(`(?<verbe>${VERBE_DATE})[^.,;\\n\\d]{0,24}? (?:d'|de |by |um |di )(?:${N}|an?|einen?) ${UNITE_TEMPS}`, (g, p) => decaler(g, /avanc|vorverleg|anticip/.test(g.verbe) ? -1 : 1, p));
  note.prendre("(?<![a-z])(?:(?:a|de|vers|sur) )?la semaine (?:(?<apres>suivante|d'apres)|(?<avant>d'avant|precedente))", (g, p) => (annonce(p) ? retenir(zurichAjouterJours(base.date, g.apres ? 7 : -7)) : false));
  note.prendre("(?<![a-z])(?:(?:au|le|la) )?(?:(?<apres>lendemain|jour (?:suivant|d'apres)|next day|day after|tag danach|giorno dopo)|(?<avant>veille|jour (?:d'avant|precedent)|day before|vortag|giorno prima))(?![a-z])", (g, p) => (annonce(p) ? retenir(zurichAjouterJours(base.date, g.apres ? 1 : -1)) : false));
  // « De samedi à dimanche ».
  note.prendre(`(?<![a-z])(?:de|du) (?:${J_LONGS}) (?:a|au) (?<jour>${J_LONGS})(?! (?:le |the |den |\\d))(?![a-z])`, (g, p) => (annonce(p) ? retenir(jourProche(base.date, JOURS[g.jour], aujourdhui)) : false));
  // « samedi 19 », « au 19 », « 19 au lieu du 12 ».
  note.prendre(`(?<![a-z0-9'.,/:-])(?:(?<jour>${J_LONGS}) )?(?:le |au )?(?<q>\\d{1,2}) ${AU_LIEU}(?:(?:${J_LONGS}) )?\\d{1,2}(?:er|\\.)?(?! ?(?:h|:|${UNITES_CONVIVES}|${M_TOUS})(?![a-z]))`, (g, p, x) => {
    if (!/(?:du|del|vom|the|le|am) (?:\w+ )?\d{1,2}(?:er|\.)?$/.test(x[0])) return false;
    return retenir(quantiemeProche(base.date, Number(g.q), aujourdhui), g.jour ? JOURS[g.jour] : null);
  });
  note.prendre(`${AU_LIEU}(?:${JOUR_DU_MOIS}|\\d{1,2}(?:er)?(?=[ ,.;\\n]|$)|(?:${J_LONGS}|${M_TOUS})(?![a-z]))`, () => ANNONCER);
  note.prendre(`(?<![a-z0-9'.,/:-])(?:(?<jour>${J_LONGS}) (?:le |the |den )?|(?:au|le|am|den|the|al|il) )(?<q>\\d{1,2})(?:er|st|nd|rd|th|\\.)?${UNITES_APRES}(?! ?(?:de |of )?(?:${M_TOUS})(?![a-z]))(?!\\.? ?(?:${M_TOUS})(?![a-z]))`, (g, p) => {
    if (!annonce(p)) return false;
    return retenir(quantiemeProche(base.date, Number(g.q), aujourdhui, /report|repouss|postpon|rinvi/.test(p.avant)), g.jour ? JOURS[g.jour] : null);
  });
  // « au dimanche », « le samedi suivant ». « Samedi prochain » part d'aujourd'hui.
  note.prendre(`(?<![a-z])(?:(?:au|le|un|on|am|il|to|al) )?(?<jour>${J_LONGS})(?! (?:prochain|le |the |den |\\d))(?: (?:(?<apres>suivant|d'apres)|(?<avant>d'avant|precedent)))?(?![a-z])`, (g, p) => {
    if (!annonce(p)) return false;
    const voulu = JOURS[g.jour];
    if (!g.apres && !g.avant) return voulu === jourSemaine(base.date) ? false : retenir(jourProche(base.date, voulu, aujourdhui));
    const ecart = ((voulu - jourSemaine(base.date) + 7) % 7) || 7;
    return retenir(zurichAjouterJours(base.date, g.apres ? ecart : ecart - 7 || -7));
  });
}

// ── La durée d'un séjour ───────────────────────────────────────────────────
// « Un jour de plus », « un seul jour ». « Ils restent 3 jours » ne fait pas trois
// repas d'un repas de groupe : il faut un séminaire, ou un séjour déjà noté.
const JOURNEE = '(?:jours?|journees?|days?|tag(?:en?)?|giorn[oi]|giornat[ae])';
const plusieursJours = (base) => base.jours > 1 || base.type === 'seminaire';
function lireDuree(note, base, pose) {
  if (!plusieursJours(base)) return;
  note.prendre("(?<![a-z])(?:un seul jour|une seule journee|qu'un(?:e)? jour(?:nee)?|(?:only )?one day(?: only)?|nur einen? tag|un solo giorno)(?![a-z])", () => { pose.nbJours = 1; return ' '; });
  note.prendre(`${G}${nombre('A')} ${JOURNEE} (?:(?<plus>${PLUS})|(?:de moins|en moins|less|fewer|weniger|in meno)(?![a-z]))`, (g) => {
    pose.nbJours = Math.max(1, base.jours + (g.plus ? 1 : -1) * valeurNombre(g.nA));
    return ' ';
  });
}

// ── Phrase par phrase ──────────────────────────────────────────────────────
const COUPURES = new RegExp(`${POINT.source}|, `, 'g');
function phrasesDe({ ecrit, t, place }) {
  const liste = [];
  let debut = 0;
  const poser = (a, b, fin) => { const s = ecrit.slice(place[a], place[b]).trim(); if (/[\p{L}\d]/u.test(s)) liste.push(fin.includes('?') ? `${s} ?` : s); };
  for (const x of t.matchAll(COUPURES)) { poser(debut, x.index, x[0]); debut = x.index + x[0].length; }
  poser(debut, t.length, '');
  return liste;
}

const APPEL = "(?<![a-z])(?:(?:il|elle|ils|elles|on|le client|la cliente|client|cliente) )?(?:nous |me |m')?(?:a|ont|vient de|viennent de) (?:(?:re|r)?appeler?|telephoner?|ecrire|ecrit|dit|demander?|informer?)(?: (?:pour|que|de))?(?: ?:)?(?![a-z])|(?<![a-z])r?appell?ent? pour(?![a-z])";
const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// « Merci, Marie Dupont » : la signature d'un message, pas une consigne.
const MERCI = /^(?:merci|cordialement|salutations|meilleures|bien a vous|bonne |a bientot|thank|many thanks|regards|kind |best |danke|vielen dank|freundlich|grazie|cordiali|saluti)/;
const signature = (phrase, avant, nom) => /^\p{Lu}[\p{L}'.-]*(?: \p{Lu}[\p{L}'.-]*){0,3}$/u.test(phrase.trim())
  && (MERCI.test(avant) || utiles(plier(phrase).t).some((m) => utiles(plier(nom || '').t).includes(m)));

// « Menu 3 », « passer au menu 3 », « le menu 3 au lieu du 2 ».
const MENU = "(?:le |au |du )?menu(?: (?:n ?° ?|no ?|numero ))? ?";
// « Menu 2 et 3 végétariens de plus », « menu 2 à 19h » : la suite se lit seule.
const SUITE_DU_MENU = new RegExp(`^ (?:(?:et|avec|pour|a|le) )*(?:${NB} ?(?:${UNITES_CONVIVES}|${ENFANTS}|${VEGETARIENS})|${JOUR_DU_MOIS}|${HEURE})`);
// « Ils prennent le menu 2 » ne dit rien de plus.
const CHOISIR = /(?<![a-z])(?:prend(?:s|re|ra|ront|rait|raient)?|prennent|pris|choisi\w*|opt(?:e|ent|er)|part(?:ent|ir|ons)?|take|prefer|nehmen|prendono|preferiscono)(?![a-z])/g;
const sansVerbe = (p) => ({ ...p, avant: p.avant.replace(CHOISIR, ' '), apres: p.apres.replace(CHOISIR, ' ') });
function lireMenu(note, base, pose) {
  const menus = base.menus || [];
  const prendre = (g, phrase) => {
    if (!menus.some((m) => m.numero === Number(g.m))) return false;
    const p = sansVerbe(phrase);
    const suite = SUITE_DU_MENU.test(p.apres) && rienDAutre({ ...p, apres: '' });
    if (!suite && !rienDAutre(p)) return false;
    pose.menuNumero = Number(g.m);
    return suite ? ', ' : ' ';
  };
  note.prendre(`(?<![a-z])${MENU}\\d{1,2} (?:pour|par|contre|a|en|vers) ${MENU}(?<m>\\d{1,2})(?![a-z0-9:.])`, prendre);
  // « Menu 2 pour les adultes, menu 3 pour les enfants » : deux menus à la fois.
  const cites = [...note.lire().t.replace(lire(`${AU_LIEU}(?:menu )?\\d{1,2}`), ' ').matchAll(lire(`(?<![a-z])${MENU}(\\d{1,2})(?![a-z0-9:.])`))].map((x) => x[1]);
  if (new Set(cites).size > 1) return;
  note.prendre(`(?<![a-z])${MENU}(?<m>\\d{1,2})(?: ${AU_LIEU}(?:menu )?\\d{1,2})?(?![a-z0-9:.])`, prendre);
  // « Le menu à 98 » : par son prix, quand un seul menu le porte.
  note.prendre(`(?<![a-z])(?:le |au |du )?menu (?:a |de |at |zu |da )?(?<prix>\\d{2,3})(?:[.,]\\d{2})?(?: ?(?:chf|sfr|francs?|frs?|eur|euros?)(?![a-z])\\.?|\\.-)?(?: ${AU_LIEU}(?:menu )?(?:a )?\\d{2,3})?(?![\\d:/]| ?(?:h|ou|${UNITES_CONVIVES})(?![a-z]))`, (g, p) => {
    const trouves = menus.filter((m) => m.prix === Number(g.prix));
    if (trouves.length !== 1 || !rienDAutre(sansVerbe(p))) return false;
    pose.menuNumero = trouves[0].numero;
    return ' ';
  });
}

// « Reporté », « date à définir » : il viendra, sans dire quand.
const REPORT = /(?<![a-z])(?:report(?:er|ee?s?|ent|ons)?|repouss\w*|postpon\w*|verschieb\w*|verschob\w*|rinvi\w*|(?:nouvelle )?date (?:a (?:definir|confirmer|fixer|revoir|trouver|choisir)|inconnue|pas (?:encore )?(?:connue|fixee|definie))|sans (?:nouvelle )?date)(?![a-z])/g;
const QUAND = /date|quand|sai[st]|savent|ulterieur|plus tard|when|later|wann|spater|quando/;
const GROUPE = /mariage|groupe|seminaire|anniversaire|apero|repas/g;

// base : { nom, type, date, jours, heure, nb, enfants, vegetariens, telephone,
//          email, menus: [{ numero, prix }], allergenesIds, allergiesNote, deroule }
// Le résultat ne porte que ce qui change ; `moments` : ceux du déroulé qui
// changent d'heure, de lieu ou de nombre, par leur id ; `reste` : pour la brigade.
export function lireChangement(texte, { aujourdhui, base }) {
  const source = String(texte || '').slice(0, 8000);
  if (!source.trim()) return {};
  const note = atelier(source, base.nom);
  const pose = { aGarder: [] };
  const { connus, nomme, leRepas, duGroupe, compte, arriveeSeule, horsDuRepas } = momentsDuGroupe(base);
  note.prendre(APPEL, () => ', ');
  lireMenu(note, base, pose);
  lireDuree(note, base, pose);
  const ecarts = lireNombres(note, base, pose);
  lireHeuresDecalees(note, base, pose);
  lireDatesDecalees(note, base, aujourdhui, pose);

  const duClient = new Set(utiles(plier(base.nom || '').t));
  const dits = (t) => utiles(t).filter((m) => !duClient.has(m) && !(connus.length && LIAISONS.has(m)));
  const chiffres = (s) => String(s || '').replace(/\D/g, '').replace(/^(?:00|0)?(?:41)?0?/, '');
  const reste = [];
  const heures = [];
  const demandes = [];
  const ids = new Set();
  const allergies = [];
  let annule = false;
  let reporte = false;
  const garder = (s, toujours = false) => {
    const propre = s.replace(/\s+/g, ' ').replace(/^[\s,;:.-]+|[\s,;:]+$/g, '').trim();
    const dit = toujours || dits(plier(propre).t).some((m) => !/^(?:nombre|nb|number|anzahl|numero)$/.test(m));
    const deja = pose.aGarder.some((x) => x !== s && x.toLowerCase().includes(propre.toLowerCase()));
    if (dit && propre && !deja && !reste.includes(majuscule(propre))) reste.push(majuscule(propre));
  };
  pose.aGarder.forEach((s) => garder(s, true));
  let avant = '';
  phrasesDe(note.lire()).forEach((phrase) => {
    const { t } = plier(phrase);
    const signee = signature(phrase, avant, base.nom);
    avant = t;
    if (signee) return;
    const sansReport = t.replace(REPORT, ' ');
    if (sansReport !== t && !AUTRE_AFFAIRE.test(sansReport) && (QUAND.test(sansReport) || !dits(sansReport.replace(GROUPE, ' ')).length)) { reporte = true; return; }
    const x = lireDemande(phrase, { aujourdhui, sansDeroule: true });
    if (/(?<![a-z])(?:annule\w*|cancell?\w*|absag\w*|abgesagt|disdi\w*)(?![a-z])/.test(t) && !x.nbMax && utiles(t.replace(/annule\w*|cancell?\w*|absag\w*|abgesagt|disdi\w*|tout|mariage|groupe|seminaire|anniversaire/g, ' ')).length === 0) { annule = true; return; }
    if (x.demandes) { demandes.push(...x.demandes); return; }
    (x.allergenesIds || []).forEach((id) => ids.add(id));
    if (x.allergiesNote) allergies.push(x.allergiesNote);
    // Un groupe confirmé n'a pas de rappel à lui : la phrase reste écrite.
    if (x.rappel) { garder(phrase, true); return; }
    // « Le menu à 98 », sans menu à ce prix : à décider, donc à lire.
    if (x.budget && !x.nbMax) { garder(phrase, true); return; }
    const sans = x.reste || [];
    const autres = sans.length ? dits(plier(sans.join(' ')).t) : [];
    // « 3 personnes arrivent à 20h » : quelques-uns, pas le groupe.
    const quelques = Boolean(x.heure || x.dates?.length)
      && ((x.nbMax && x.nbMax * 2 < base.nb) || /(?<![a-z\d])(?:une?|1|one|eine?|una?) (?:personne|convive|invitee?|couvert|enfant|person|guest|gast|kind|ospite)(?![a-z])/.test(t));
    // Les moments nommés, face au déroulé du groupe.
    const nommes = quelques ? [] : (x.moments || []).filter((m) => nomme(m.titre));
    const { paires, neufs } = apparier(connus, nommes);
    const clairs = nommes.length > 0 && !neufs.length && nommes.every((m) => !dits(m.autour).length || (ANNONCE.test(t) && !AUTRE_AFFAIRE.test(m.autour)));
    // « Plus de gâteau », « gâteau avant le repas » : rien n'en est tiré, la phrase reste.
    const muet = (m) => !m.heure && !m.fin && !m.lieu && !m.nb && /(?<![a-z])(?:plus|moins|sans|avec|avant|apres|pendant|par|pour)(?![a-z])/.test(t);
    const compris = clairs && nommes.every((m) => !dits(m.autour).length && !muet(m));
    // « Apéro avec 120 personnes » : son nombre, pas celui du groupe.
    const aLui = clairs && [...paires].some(([id, m]) => m.nb && !compte(connus.find((c) => c.id === id)));
    // Un menu que lireMenu n'a pas pris : « menu 2 pour les adultes ».
    let refuse = Boolean(quelques || x.menuDit || x.limite || (x.nbApero && !aLui) || x.chambres || (x.heureFin && !compris) || x.surprise);
    // La phrase cite un nom : elle se garde entière.
    let entiere = Boolean(x.nom) && autres.length > 0;

    if (!quelques && (x.dates?.length || x.periode)) {
      if (!autres.length || (ANNONCE.test(t) && !AUTRE_AFFAIRE.test(t))) {
        if (x.dates?.length) (pose.dates ||= []).push(...x.dates.map((d) => ({ date: dateDite(d, t, base.date, aujourdhui), fin: null, jourDit: d.jourDit })).filter((d) => !pose.dates.some((y) => y.date === d.date)));
        else pose.periode = x.periode;
      } else refuse = true;
    }
    // « Du 16 au 18 février » dit la date et la durée.
    const etendue = !refuse && x.dates?.find((j) => j.fin);
    if (etendue) pose.nbJours ??= joursDe(etendue).length;
    else if (x.nbJours) {
      if (plusieursJours(base) && !quelques && (!autres.length || ANNONCE.test(t))) pose.nbJours ??= x.nbJours;
      else refuse = true;
    }
    // Sans heure dite, « à midi » et « le soir » changent le service.
    const heure = x.heure || (x.moment === 'soir' && base.heure && base.heure < '16:00' ? '19:00' : '');
    // « Pas d'apéro », « ils arrivent à 16 h 30 » avant l'apéritif : à lire, sans
    // rien déplacer.
    const aLire = !quelques && ((connus.length > 0 && Boolean(x.momentEcarte)) || (!nommes.length && Boolean(heure) && arriveeSeule(t)) || (nommes.length > 0 && !clairs));
    if (aLire || nommes.length) {
      if (aLire) refuse = true;
      else {
        paires.forEach((m, id) => {
          const connu = connus.find((c) => c.id === id);
          if (duGroupe(connu) && m.heure) heures.push({ heure: m.heure, phrase });
          const champs = { heure: m.heure, fin: m.fin, lieu: m.lieu, nb: compte(connu) ? null : m.nb };
          if (Object.values(champs).some(Boolean)) poserMoment(pose, id, champs);
        });
        // « Apéro à 18 h et repas à 20 h », quand le déroulé n'a que l'apéritif.
        (x.moments || []).filter((m) => leRepas(m.titre)).forEach((m) => {
          if (m.heure) heures.push({ heure: m.heure, phrase });
          if (m.nb) pose.nb ??= m.nb;
        });
      }
    } else if (heure && !quelques) {
      if (!autres.length || (ANNONCE.test(t) && !AUTRE_AFFAIRE.test(t))) heures.push({ heure, phrase });
      else refuse = true;
    }
    // Le nombre d'un moment que le déroulé n'a pas n'est pas celui du groupe.
    if (x.nbMax && !quelques && !aLui && !(aLire && horsDuRepas(t))) {
      const pareils = autres.filter((m) => /^\d/.test(m) && Number(m) < 1000 && Number(m) !== x.nbMax && Number(m) * 2 >= x.nbMax);
      const maigre = x.nbMax * 2 < base.nb;
      const seul = (t.match(/\d+/g) || []).filter((m) => Number(m) === x.nbMax).length < 2;
      if (!autres.length || (ANNONCE_NB.test(t) && !pareils.length && !maigre && seul)) {
        pose.nb ??= x.nbMax;
        // La lecture n'a pas su détacher le nombre : la phrase entière suit.
        entiere = autres.some((m) => Number(m) === x.nbMax);
      } else refuse = true;
    }
    // « Il y a 2 bébés » ne dit pas le nombre d'enfants, déjà connu.
    if (x.enfants !== undefined && base.enfants && /(?<![a-z])bebes?(?![a-z])/.test(t)) refuse = true;
    else if (x.enfants !== undefined) pose.enfants ??= x.enfants;
    if (x.vegetariens !== undefined) pose.vegetariens ??= x.vegetariens;
    // Un numéro ou une adresse de plus : celui du client, ou celui du DJ.
    if (x.telephone) {
      if (chiffres(x.telephone) === chiffres(base.telephone)) { /* le sien, déjà noté */ } else if (!base.telephone || /nouve|numero|telephone|\btel\b|natel|portable|joindre|joignable|new number|neue|nuovo/.test(t)) pose.telephone = x.telephone;
      else refuse = true;
    }
    if (x.email) {
      if (x.email === String(base.email || '').toLowerCase()) { /* la sienne */ } else if (!/factur|rechnung|invoice|compta/.test(t) && (!base.email || /nouve|mail|adresse|ecrire|new|neue|nuov/.test(t))) pose.email = x.email;
      else refuse = true;
    }
    if (refuse || entiere) garder(phrase, aLire);
    else if (nommes.length && !compris) garder(phrase, true);
    else if (!compris) sans.forEach((s) => garder(s));
  });

  // « Apéro 18h, repas 20h », sans déroulé : le groupe arrive à la première, la
  // brigade lit les deux.
  pose.heure ??= heures[0]?.heure;
  if (heures.length > 1) heures.forEach((h) => garder(h.phrase));

  const compter = (quoi, moins = 0) => {
    // « 10 de plus que les 60 » : le nombre actuel, redit, n'est pas le neuf.
    if (pose[quoi] !== undefined && !(ecarts[quoi] && pose[quoi] === base[quoi])) return pose[quoi];
    return ecarts[quoi] ? Math.max(moins, (base[quoi] || 0) + ecarts[quoi]) : undefined;
  };
  const connues = String(base.allergiesNote || '').trim();
  const neuves = allergies.filter((a) => !connues.toLowerCase().includes(a.toLowerCase())).map(majuscule);
  const lu = {
    dates: pose.dates, periode: pose.dates ? undefined : pose.periode, nbJours: pose.nbJours, heure: pose.heure,
    nb: compter('nb', 1), enfants: compter('enfants'), vegetariens: compter('vegetariens'),
    telephone: pose.telephone, email: pose.email, menuNumero: pose.menuNumero, moments: pose.moments,
    langue: lireDemande(source, { aujourdhui, sansDeroule: true }).langue,
    allergenesIds: ids.size ? sortAllergenes([...new Set([...(base.allergenesIds || []), ...ids])]) : undefined,
    allergiesNote: neuves.length ? enPhrases([connues, ...neuves]) : undefined,
    // « Annulé, reporté au 26 juin » : le groupe vient, un autre jour.
    annule: (annule && !pose.dates && !pose.periode && !reporte) || undefined,
    reporte: (reporte && !pose.dates && !pose.periode) || undefined,
    reste: reste.length ? reste : undefined, demandes: demandes.length ? demandes : undefined,
  };
  return Object.fromEntries(Object.entries(lu).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}
