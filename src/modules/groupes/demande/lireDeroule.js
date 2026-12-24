// ─────────────────────────────────────────────────────────────────────────────
// Lire le déroulé dans une note : « apéro à 17 h sur la terrasse avec 120
// personnes, repas à 19 h 30 en salle, soirée jusqu'à 2 h ». Un moment par bout
// de phrase, avec son heure, son lieu et son nombre quand ils sont dits.
//
// Un seul moment n'est pas un déroulé : « repas à 19 h » donne l'heure du groupe,
// comme avant. Il en faut deux.
//
// Ce qui n'est pas sûr n'est pas rangé : un apéritif annulé, un gâteau livré à
// 15 h, une deuxième heure ou « en plus » restent une phrase entière pour la
// brigade.
// ─────────────────────────────────────────────────────────────────────────────

import { genreMoment, lireMoments, trierDeroule } from '../deroule.js';

// Le mot qui annonce chaque moment, et le nom qu'on lui donne. L'ordre compte :
// « café d'accueil » avant « accueil ».
const MOTS = [
  ["Café d'accueil", /cafe d'accueil|accueil cafe|welcome coffee|begrussungskaffee/],
  ['Pause du matin', /pause (?:du |le )?matin|pause-cafe du matin/],
  ["Pause de l'après-midi", /pause (?:de |l')?l?'?apres-midi/],
  ['Pause', /\bpauses?(?:[- ]cafe)?\b|\bcoffee break\b|\bkaffeepause\b/],
  ['Cérémonie', /ceremonie(?: (?:laique|civile|religieuse))?|\btrauung\b|\bceremony\b/],
  ['Apéritif', /\baper(?:o|itif)s?(?: (?:dinatoire|riche))?\b|vin d'honneur|\bcocktail\b/],
  ['Petit déjeuner', /petits?[- ]dejeuners?|\bbreakfast\b|\bfruhstuck\b/],
  ['Repas de midi', /(?:repas|lunch) (?:de |a |du )midi|mittagessen|\blunch\b|\bdejeuner\b/],
  ['Repas du soir', /repas (?:du |le )soir|abendessen/],
  ['Brunch', /\bbrunch\b(?: (?:le |du )lendemain)?/],
  ['Repas', /\b(?:repas|souper|diner|banquet|dinner)\b/],
  ['Gâteau', /\bgateau\b|piece montee|wedding cake|hochzeitstorte/],
  ['En-cas', /\ben-cas\b|\ben cas de minuit\b|soupe (?:a l'oignon|de minuit|de gruau)|buffet de nuit/],
  ['Soirée', /\bsoiree(?: dansante)?\b|\bbal\b|ouverture du bal/],
  ['Accueil des invités', /\baccueil\b|\barrivee\b/],
];
const UN_MOT = new RegExp(MOTS.map(([, m]) => `(?:${m.source})`).join('|'), 'g');
const titreDe = (mot) => MOTS.find(([, m]) => new RegExp(`^(?:${m.source})$`).test(mot))?.[0] || 'Repas';

// Où un bout de phrase s'arrête.
const COUPES = /[;\n!?]+|[.,](?=\s|$)|(?<![a-z])(?:puis|ensuite|suivie?s? (?:de |du |d'une? |d'))(?![a-z])/g;

const LIEUX = "(?:terrasse|jardin(?: d'hiver)?|salle|veranda|cave|caveau|carnotzet|chapelle|eglise|bar|lounge|salon|grange|tente|pergola|mezzanine|piscine|parc|cour|foyer|restaurant|rooftop|temple|mairie)";
const OU = new RegExp(`(?<![a-z])(?:sur|dans|en|au|a la|a l'|devant|sous|pres de)(?: ?(?:la|le|les|l'|notre|une|un))? ?(${LIEUX})(?![a-z])(?: ([a-z][a-z'-]+(?: [a-z][a-z'-]+)?))?`);
const DEHORS = /(?<![a-z])(dehors|en plein air|a l'exterieur|a l'interieur)(?![a-z])/;
// Une pause se nomme par son heure ; un brunch du lendemain, par son jour.
function titrePrecis(titre, mot, heure) {
  if (titre === 'Brunch' && mot.includes('lendemain')) return 'Brunch du lendemain';
  if (titre === 'Pause' && heure) return heure < '12:00' ? 'Pause du matin' : "Pause de l'après-midi";
  return titre;
}
// Annulé, pas encore décidé, ou corrigé par la suite de la note.
const PAS_DECIDE = /(?<![a-z])(?:annul\w*|cancel\w*|abgesagt|annullat\w*|option\w*|impossible|eventuel\w*|peut-etre|pas avant|maybe|perhaps|vielleicht|forse|non(?! ?-?alcool))(?![a-z])/;
// « Il hésite entre un apéro à 17 h et un repas à 19 h » : ni l'un ni l'autre.
const HESITE = /(?<![a-z])(?:hesit\w*|soit|ou bien|either|entweder)(?![a-z])/;
const CORRIGE = /(?<![a-z])(?:finalement|plutot|au lieu|instead|rather|doch)(?![a-z])/;
// Les coulisses : une livraison, une répétition, le repas du chauffeur.
const COULISSES = /(?<![a-z])(?:livr(?:e|es|ee|ees|er|aison|aisons|era|eur|eurs)|deliver\w*|repetition|rehearsal|traiteur)(?![a-z])/;
const APPORTE = /(?<![a-z])(?:apport\w*|depos\w*|recuper\w*|amen\w*)/;
const EQUIPE = /^ ?(?:(?:du|de la|de l'|des|pour(?: les?| la| l')?|for(?: the)?|fur(?: die| den)?) ?)?(?:chauffeurs?|staff|personnel|musiciens?|dj|prestataires?|photographes?|orchestre|bebes?|enfants?|guides?|drivers?|kids|children|kinder|musicians?|crew)(?![a-z])/;
const AUTRE_ARRIVEE = /^ (?:du|de la|de l'|des|de|d'|of(?: the)?|der|von) ?(?!(?:\d|vos |nos |mes |tous |toute |la |l')*(?:\d|invit|conviv|participant|groupe|gens|hote|client|monde|tous|guest|gaste|personnes))/;
function estUnMoment(titre, mot, bout, suite, changement) {
  if (PAS_DECIDE.test(bout) || COULISSES.test(bout) || (!changement && CORRIGE.test(bout))) return false;
  if (titre === 'Gâteau' && APPORTE.test(bout)) return false;
  if (titre === 'Accueil des invités' && AUTRE_ARRIVEE.test(suite)) return false;
  return !(['repas', 'brunch'].includes(genreMoment(titre)) && EQUIPE.test(suite));
}
// Les moments nommés dans la phrase d'un changement, sans leur heure.
export const titresDits = (t) => [...t.matchAll(UN_MOT)].map((x) => ({ titre: titreDe(x[0]), mot: x[0], b: x.index + x[0].length }))
  .filter((m) => estUnMoment(m.titre, m.mot, t, t.slice(m.b), true)).map((m) => m.titre);

// « 30 personnes en plus », « dont 5 en chaise roulante », « en tables de 8 » : pas
// le nombre du moment.
const PAS_TOUS_AVANT = /(?:dont|incluant|including|davon|di cui|tables? (?:rondes? )?(?:de|a|of)|par) (?:environ )?$/;
const PAS_TOUS_APRES = /^ ?(?:\w+ )?(?:en plus|de plus|supplement|en moins|de moins|more|extra|additional|mehr|zusatzlich|in piu|sans |allerg|intoler|en chaise|a mobilite|par table|per table|pro tisch)/;
const pourTous = (t, n) => !PAS_TOUS_AVANT.test(t.slice(Math.max(0, n.a - 24), n.a)) && !PAS_TOUS_APRES.test(t.slice(n.b, n.b + 40));

const majuscule = (s) => /^\p{Lu}/u.test(s);
const grande = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// heures : toutes celles de la note ({ a, b, debut, fin, finale, jusqua }) ;
// nombres : ceux des convives ({ a, b, max }), `principal` celui qui donne le
// nombre du groupe ; places : ses dates. `changement` : la note d'un groupe déjà
// pris, où « finalement » annonce ce qui est décidé.
// Rend { deroule, moments, ecarte, pris, entiers } : ce qui a servi n'a plus à se
// relire (`pris`) ; `entiers` : les mots dont la phrase dit encore autre chose, à
// garder entière. `ecarte` : un moment est nommé, mais pas décidé.
export function lireDeroule(ctx, { heures, nombres, principal = null, places, nbGroupe, vides, changement = false }) {
  const { t } = ctx;
  const bouts = [];
  let debut = 0;
  for (const x of [...t.matchAll(COUPES), { index: t.length, 0: '' }]) {
    // Une question n'est pas une décision.
    if (x.index > debut && !x[0].includes('?')) bouts.push([debut, x.index]);
    debut = x.index + x[0].length;
  }
  const moments = [];
  const ecartes = [];
  bouts.forEach(([a, b]) => {
    const mots = [...t.slice(a, b).matchAll(UN_MOT)].map((x) => ({ a: a + x.index, b: a + x.index + x[0].length, mot: x[0] }));
    if (!mots.length) return;
    const siennes = heures.filter((h) => h.a >= a && h.b <= b);
    // « 17h apéro 19h30 repas » : l'heure ouvre chaque moment. Sinon c'est le mot.
    const devant = siennes.length >= mots.length && siennes[0].a < mots[0].a && mots.every((m, i) => siennes[i].a < m.a);
    const bornes = mots.map((m, i) => (i === 0 ? a : devant ? siennes[i].a : m.a));
    mots.forEach((m, i) => {
      const [de, ou] = [bornes[i], bornes[i + 1] ?? b];
      const pris = [[m.a, m.b]];
      const dedans = (x) => x.a >= de && x.b <= ou;
      const dites = siennes.filter(dedans);
      const fin = dites.find((h) => h.jusqua || h.finale);
      const depart = dites.find((h) => h !== fin);
      const titre = titreDe(m.mot);
      if (HESITE.test(t.slice(a, b)) || !estUnMoment(titre, m.mot, t.slice(de, ou), t.slice(m.b, ou), changement)) { ecartes.push([m.a, m.b]); return; }
      const minuit = /(?<![a-z])(jusqu'a )?minuit(?![a-z])/.exec(t.slice(de, ou));
      [depart, fin].filter(Boolean).forEach((h) => pris.push([h.a, h.b]));
      if (minuit) pris.push([de + minuit.index, de + minuit.index + minuit[0].length]);
      // Le nombre du groupe est déjà celui de tous ; celui d'un repas n'est le
      // sien que s'il en réunit au moins la moitié.
      const duGroupe = (n) => !changement && n === principal;
      const [siens, autres] = [nombres.filter((n) => dedans(n) && duGroupe(n)), nombres.filter((n) => dedans(n) && !duGroupe(n))];
      const partie = ['repas', 'brunch'].includes(genreMoment(titre)) && !/midi|soir/.test(titre) && !m.mot.includes('lendemain');
      // « Finalement 75 personnes et repas à 20 h » : le nombre est dit à part.
      const aPart = (n) => n.b <= m.a && / (?:et|and|und|e) /.test(t.slice(n.b, m.a + 1));
      const combien = autres.filter((n) => !aPart(n) && pourTous(t, n) && (!partie || n.max * 2 >= (nbGroupe || 0))).sort((x, y) => y.max - x.max).slice(0, 1);
      [...siens, ...combien, ...(changement ? autres.filter(aPart) : [])].forEach((n) => pris.push([n.a, n.b]));
      const lieu = lieuDit(ctx, de, ou);
      if (lieu) pris.push([lieu.a, lieu.b]);
      const heure = depart?.debut || (minuit && !minuit[1] ? '00:00' : '');
      // Sans heure, un mot perdu dans une phrase (« repas d'entreprise », « gâteau
      // apporté par la famille ») n'est pas un moment.
      const reste = pris.reduce((s, [x, y]) => s.slice(0, x - de) + ' '.repeat(y - x) + s.slice(y - de), masque(ctx, de, ou));
      // Une deuxième heure, un nombre qui n'est pas le sien : lus ailleurs dans la
      // note, ils ne se voient plus dans ce reste.
      const servi = (x) => pris.some(([c]) => c === x.a);
      const autour = [
        ...[...reste.matchAll(/[a-z]{2,}|\d+/g)].map((x) => x[0]).filter((x) => !vides.has(x)),
        ...[...dites, ...nombres.filter(dedans)].filter((x) => !servi(x)).map((x) => (/\d+/.exec(t.slice(x.a, x.b)) || ['1'])[0]),
      ];
      if (!heure && !fin && autour.length) { if (changement) ecartes.push([m.a, m.b]); return; }
      moments.push({
        a: m.a, dite: ctx.original(a, b).trim(), pris, autour, titre: titrePrecis(titre, m.mot, heure),
        heure, fin: depart?.fin || fin?.debut || (minuit?.[1] ? '00:00' : ''), lieu: lieu?.nom || '',
        nb: combien[0]?.max || null,
        plats: titre === 'En-cas' && !/en.cas/.test(m.mot) ? grande(ctx.original(m.a, m.b)) : '',
      });
    });
  });
  // « Soirée d'anniversaire, repas à 19 h » : une soirée qui ouvre la note, sans
  // heure, ne nomme que la fête.
  while (!changement && moments.length && genreMoment(moments[0].titre) === 'soiree' && !moments[0].heure) moments.shift();
  const seuls = moments.filter((m, i) => m.heure || !moments.some((x, j) => j !== i && x.titre === m.titre));
  const lus = lireMoments(seuls.map(({ heure, fin, titre, lieu, nb, plats }, i) => ({ id: `m-${i + 1}`, heure, fin, titre, lieu, nb: nb && (changement || nb !== nbGroupe) ? nb : null, plats })));
  const rien = { deroule: null, moments: lus, ecarte: ecartes.length > 0, pris: [], entiers: [] };
  if (changement) return { ...rien, moments: lus.map((m, i) => ({ ...m, autour: seuls[i].autour.join(' ') })) };
  if (seuls.length < 2) return { ...rien, moments: lus.map((m, i) => ({ ...m, autour: seuls[i].autour.join(' '), dite: seuls[i].dite })) };
  // Deux jours, deux déroulés : la phrase reste à la brigade.
  const [de, ou] = [seuls[0].a, seuls[seuls.length - 1].a];
  const jours = places.filter((p) => p.role !== 'rappel' && p.role !== 'venue');
  if (jours.length > 1 && jours.some((p) => p.a > de && p.a < ou)) return { ...rien, moments: [] };
  return {
    ...rien, deroule: trierDeroule(lus),
    pris: seuls.flatMap((m) => m.pris),
    // « Apéro 17 h avec huîtres » : l'heure va au déroulé, la phrase à la brigade.
    // « Apéro annulé » : la phrase seulement.
    entiers: [...seuls.filter((m) => m.autour.length).map((m) => m.pris[0]), ...ecartes],
  };
}

// Ce que la lecture n'a pas encore pris, entre deux places.
const masque = (ctx, a, b) => ctx.m.slice(a, b);

// « en salle Mont Blanc » : le lieu, avec son nom propre s'il en a un.
function lieuDit(ctx, a, b) {
  const x = OU.exec(ctx.t.slice(a, b));
  if (x) {
    const debut = a + x.index + x[0].indexOf(x[1]);
    let fin = debut + x[1].length;
    if (x[2]) {
      const suite = fin + 1;
      const [un, deux] = x[2].split(' ');
      if (majuscule(ctx.original(suite, suite + un.length))) {
        fin = suite + un.length;
        if (deux && majuscule(ctx.original(fin + 1, fin + 1 + deux.length))) fin += 1 + deux.length;
      }
    }
    return { a: a + x.index, b: fin, nom: grande(ctx.original(debut, fin)) };
  }
  const y = DEHORS.exec(ctx.t.slice(a, b));
  return y ? { a: a + y.index, b: a + y.index + y[0].length, nom: grande(ctx.original(a + y.index, a + y.index + y[0].length)) } : null;
}
