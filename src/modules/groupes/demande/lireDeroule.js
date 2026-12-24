// ─────────────────────────────────────────────────────────────────────────────
// Lire le déroulé dans une note : « apéro à 17 h sur la terrasse avec 120
// personnes, repas à 19 h 30 en salle, soirée jusqu'à 2 h ». Un moment par bout
// de phrase, avec son heure, son lieu et son nombre quand ils sont dits.
//
// Un seul moment n'est pas un déroulé : « repas à 19 h » donne l'heure du groupe,
// comme avant. Il en faut deux.
// ─────────────────────────────────────────────────────────────────────────────

import { genreMoment, lireMoments } from '../deroule.js';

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
const majuscule = (s) => /^\p{Lu}/u.test(s);
const grande = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// heures : toutes celles de la note ({ a, b, debut, fin, finale, jusqua }) ;
// nombres : ceux des convives ({ a, b, max }) ; places : ses dates.
// Rend { deroule, pris } : ce qui a servi n'a plus à se relire.
export function lireDeroule(ctx, { heures, nombres, places, nbGroupe, vides }) {
  const { t } = ctx;
  const bouts = [];
  let debut = 0;
  for (const x of [...t.matchAll(COUPES), { index: t.length, 0: '' }]) {
    // Une question n'est pas une décision.
    if (x.index > debut && !x[0].includes('?')) bouts.push([debut, x.index]);
    debut = x.index + x[0].length;
  }
  const moments = [];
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
      const minuit = /(?<![a-z])(jusqu'a )?minuit(?![a-z])/.exec(t.slice(de, ou));
      dites.forEach((h) => pris.push([h.a, h.b]));
      if (minuit) pris.push([de + minuit.index, de + minuit.index + minuit[0].length]);
      const combien = nombres.filter(dedans);
      combien.forEach((n) => pris.push([n.a, n.b]));
      const lieu = lieuDit(ctx, de, ou);
      if (lieu) pris.push([lieu.a, lieu.b]);
      const heure = depart?.debut || (minuit && !minuit[1] ? '00:00' : '');
      // Sans heure, un mot perdu dans une phrase (« repas d'entreprise », « gâteau
      // apporté par la famille ») n'est pas un moment.
      const reste = pris.reduce((s, [x, y]) => s.slice(0, x - de) + ' '.repeat(y - x) + s.slice(y - de), masque(ctx, de, ou));
      if (!heure && !fin && [...reste.matchAll(/[a-z]{2,}|\d+/g)].some((x) => !vides.has(x[0]))) return;
      const titre = titreDe(m.mot);
      moments.push({
        a: m.a, pris, titre: titrePrecis(titre, m.mot, heure),
        heure, fin: depart?.fin || fin?.debut || (minuit?.[1] ? '00:00' : ''), lieu: lieu?.nom || '',
        nb: combien.length ? Math.max(...combien.map((n) => n.max)) : null,
        plats: titre === 'En-cas' && !/en.cas/.test(m.mot) ? grande(ctx.original(m.a, m.b)) : '',
      });
    });
  });
  // « Soirée d'anniversaire, repas à 19 h » : une soirée qui ouvre la note, sans
  // heure, ne nomme que la fête.
  while (moments.length && genreMoment(moments[0].titre) === 'soiree' && !moments[0].heure) moments.shift();
  const seuls = moments.filter((m, i) => m.heure || !moments.some((x, j) => j !== i && x.titre === m.titre));
  if (seuls.length < 2) return { deroule: null, pris: [] };
  // Deux jours, deux déroulés : la phrase reste à la brigade.
  const [de, ou] = [seuls[0].a, seuls[seuls.length - 1].a];
  const jours = places.filter((p) => p.role !== 'rappel' && p.role !== 'venue');
  if (jours.length > 1 && jours.some((p) => p.a > de && p.a < ou)) return { deroule: null, pris: [] };
  return {
    deroule: lireMoments(seuls.map(({ heure, fin, titre, lieu, nb, plats }, i) => ({ id: `m-${i + 1}`, heure, fin, titre, lieu, nb: nb && nb !== nbGroupe ? nb : null, plats }))),
    pris: seuls.flatMap((m) => m.pris),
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
