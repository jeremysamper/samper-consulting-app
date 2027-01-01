// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 3 (D-8) : la page publique /menu/<espace>[/en|/de].
//
// pageCarte(lecture, { langue, langues }) rend une page HTML complète, sans
// script, depuis la réponse de carte_digitale_publique (statut ok) :
//   - direction A, « carte de papier » (choisie le 16.12.2026) : Lora et son
//     italique, tout centré sur le papier, rubriques entre deux filets fins,
//     suggestions dans un cadre au trait de l'accent, boutons du pied pleins ;
//   - couleurs et police de la maison (espaces_publics.identite), ou celles
//     par défaut ; polices servies par l'app (/fonts/menu/), aucun tiers ;
//   - ce que le client voit ce jour-là : vueDuJour (volets datés, masqués
//     retirés, épuisés marqués, suggestions du jour) ;
//   - allergènes calculés depuis les fiches (allergenesDuPlat), nommés par
//     libelleAllergene dans la langue de la page ; sans fiche : « demandez à
//     l'équipe » ;
//   - une langue s'affiche quand chacun de ses textes du jour est traduit ;
//     sinon la page reste en français, avec une phrase courte dans la langue
//     demandée. `langues` : les langues complètes, calculées par la route.
// Tout texte venu de la base passe par echapper. Les images ne viennent que du
// stockage de la base (la CSP de la page n'en permet pas d'autre).
//
// Util pur : la route (api/menu.ts) et l'aperçu de l'éditeur rendent la même
// page. Testé par pageCarte.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

import { allergenesDuPlat } from '../components/fiches/rangementFiches.js';
import { TEXTES, libelleAllergene } from '../carte/langues.js';
import { echapper } from '../qr/redirectionQr.js';
import { CHEMIN_POLICES, PAIRES, familleCarte, identiteAppliquee, pileCarte } from './identite.js';
import { LANGUES_CARTE, couverture, traduireTexte } from './langues.js';
import { vueDuJour } from './vueDuJour.js';

export const HOTE_IMAGES = 'ppmtoiqgajwcdkbnrcll.supabase.co';

// Phrases propres à la page, dans les trois langues de la carte. Celles des
// allergènes, de l'épuisé et des prix viennent de la carte interactive
// (src/carte/langues.js), déjà relues.
export const PHRASES = {
  fr: {
    locale: 'fr-CH', carte: 'La carte', suggestions: 'Suggestions du moment', suggestionsCourt: 'Suggestions', rubriques: 'Rubriques',
    reserver: 'Réserver une table', site: 'Voir le site', langues: 'Langue de la carte',
    vide: 'La carte du jour arrive. Demandez-la à l’équipe.',
    repli: '',
    regimes: { vegetarien: 'Végétarien', vegetalien: 'Végétalien', sans_gluten: 'Sans gluten' },
  },
  en: {
    locale: 'en-GB', carte: 'Menu', suggestions: 'Today\'s specials', suggestionsCourt: 'Specials', rubriques: 'Sections',
    reserver: 'Book a table', site: 'Visit the website', langues: 'Menu language',
    vide: 'Today\'s menu is on its way. Please ask our team.',
    repli: 'This menu is not available in English yet. Here it is in French.',
    regimes: { vegetarien: 'Vegetarian', vegetalien: 'Vegan', sans_gluten: 'Gluten-free' },
  },
  de: {
    locale: 'de-CH', carte: 'Speisekarte', suggestions: 'Aktuelle Empfehlungen', suggestionsCourt: 'Empfehlungen', rubriques: 'Rubriken',
    reserver: 'Tisch reservieren', site: 'Zur Website', langues: 'Sprache der Karte',
    vide: 'Die Karte des Tages folgt. Fragen Sie bitte unser Team.',
    repli: 'Diese Karte gibt es noch nicht auf Deutsch. Hier ist sie auf Französisch.',
    regimes: { vegetarien: 'Vegetarisch', vegetalien: 'Vegan', sans_gluten: 'Glutenfrei' },
  },
};
export const NOMS_LANGUES = { fr: 'Français', en: 'English', de: 'Deutsch' };

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const liste = (v) => (Array.isArray(v) ? v : []);

// ─── Lecture publique vers le modèle de vueDuJour ───────────────────────────

// Allergènes par plat : { ids, libres, sansFiche }, depuis plats -> recettes
// et recettes -> allergènes (recettes archivées absentes : écartées).
export function allergenesParPlat(allergenes) {
  const plats = estObjet(allergenes?.plats) ? allergenes.plats : {};
  const recettes = estObjet(allergenes?.recettes) ? allergenes.recettes : {};
  const actives = Object.entries(recettes).map(([id, ids]) => ({ id, allergenesIds: liste(ids).filter((x) => typeof x === 'string') }));
  const parPlat = new Map();
  Object.entries(plats).forEach(([platId, ids]) => {
    const plat = { recettes: liste(ids).map((recetteId) => ({ recetteId })) };
    const { ids: valides, libres, sansFiche } = allergenesDuPlat(plat, actives);
    parPlat.set(platId, { ids: valides, libres, sansFiche });
  });
  return parPlat;
}

// La vue du jour d'une lecture publique (statut ok).
export function vueDeLecture(lecture) {
  const jour = lecture.jour;
  const etats = Object.entries(estObjet(lecture.etats) ? lecture.etats : {}).map(([id, e]) => ({
    article_id: id,
    masque: e?.masque === true,
    epuise_le: e?.epuise === true ? jour : null,
  }));
  const disponibilites = new Map(liste(lecture.epuises_caisse).map((id) => [id, { epuise_durable: true }]));
  const suggestions = liste(lecture.suggestions).filter(estObjet).map((s, i) => ({ ...s, du: jour, au: jour, ordre: i }));
  return vueDuJour(lecture.version, etats, disponibilites, suggestions, allergenesParPlat(lecture.allergenes), jour);
}

// Les textes du jour à traduire : ceux que la page affiche.
export function textesDuJour(vue) {
  const t = [];
  (vue?.suggestions || []).forEach((s) => t.push(s.titre, s.description));
  (vue?.volets || []).forEach((v) => {
    t.push(v.titre);
    v.rubriques.forEach((r) => {
      t.push(r.titre);
      r.articles.forEach((a) => { t.push(a.nom, a.description); a.prix.forEach((p) => t.push(p.libelle)); });
    });
  });
  return t.filter(Boolean);
}

// Une lecture est-elle complète dans sa langue ? Le français l'est toujours.
export function langueComplete(lecture) {
  if (!lecture || lecture.statut !== 'ok') return false;
  if (lecture.langue === 'fr') return true;
  const vue = vueDeLecture(lecture);
  return Boolean(vue) && couverture(textesDuJour(vue), lecture.traductions).complete;
}

// ─── Couleurs dérivées ──────────────────────────────────────────────────────

const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const hex = (c) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
const lum = (h) => {
  const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = rgb(h);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const rapport = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// L'encre fondue dans le papier : part d'encre t de 0 à 1.
export const melange = (encre, papier, t) => hex(rgb(encre).map((c, i) => c * t + rgb(papier)[i] * (1 - t)));

// Encre douce (descriptions, libellés) : la plus claire qui garde 4,5 pour 1.
export function encreDouce(encre, papier) {
  for (const t of [0.72, 0.78, 0.84, 0.9]) {
    const c = melange(encre, papier, t);
    if (rapport(c, papier) >= 4.5) return c;
  }
  return encre;
}

// ─── Rendu ──────────────────────────────────────────────────────────────────

function jourEcrit(jour, locale) {
  try {
    const [a, m, j] = jour.split('-').map(Number);
    const t = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(a, m - 1, j)));
    return t.charAt(0).toUpperCase() + t.slice(1);
  } catch {
    return jour;
  }
}

function imageSure(url) {
  if (typeof url !== 'string' || url.length > 500) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === HOTE_IMAGES && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}

function css(id) {
  const paire = PAIRES[id.police];
  const faces = paire.fichiers.map((f) => `@font-face{font-family:'${familleCarte(id.police)}';src:url(${CHEMIN_POLICES}${f.fichier}) format('woff2');font-weight:${f.graisse};font-style:${f.style};font-display:swap}`).join('');
  const doux = encreDouce(id.encre, id.papier);
  const filet = melange(id.encre, id.papier, 0.22);
  return `${faces}
:root{color-scheme:light;--papier:${id.papier};--encre:${id.encre};--accent:${id.accent};--doux:${doux};--filet:${filet}}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:64px}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
body{margin:0;background:var(--papier);color:var(--encre);font:400 17px/1.5 ${pileCarte(id.police)};-webkit-text-size-adjust:100%;text-rendering:optimizeLegibility}
a{color:inherit}
header{text-align:center;padding:40px 24px 22px}
header img{display:block;height:64px;width:auto;max-width:220px;margin:0 auto 16px;object-fit:contain}
header .k{font-style:italic;color:var(--doux);margin:0 0 6px;font-size:16px}
h1{font-weight:400;font-size:clamp(30px,7vw,44px);line-height:1.1;margin:0;overflow-wrap:anywhere}
header .j{margin:14px 0 0;font-style:italic;color:var(--accent);font-size:16px}
header .j::before,header .j::after{content:"";display:inline-block;width:28px;height:1px;background:var(--filet);vertical-align:middle;margin:0 12px}
.rp{max-width:560px;margin:0 auto 8px;padding:0 24px;text-align:center;font-style:italic;color:var(--doux);font-size:15px}
nav{position:sticky;top:0;z-index:2;background:var(--papier);border-top:1px solid var(--filet);border-bottom:1px solid var(--filet)}
nav .in{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;max-width:720px;margin:0 auto;padding:0 12px;justify-content:safe center}
nav .in::-webkit-scrollbar{display:none}
nav a{flex:none;display:flex;align-items:center;min-height:48px;padding:0 12px;font-style:italic;text-decoration:none;font-size:16px;white-space:nowrap}
nav a:hover,nav a:focus-visible{color:var(--accent)}
a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
main{max-width:640px;margin:0 auto;padding:8px 22px 24px}
section{padding-top:30px}
.vt{font-weight:400;font-style:italic;color:var(--accent);font-size:28px;margin:36px 0 0;text-align:center}
.rt{display:flex;align-items:center;gap:16px;font-weight:400;font-size:24px;margin:0 0 6px;text-align:center}
.rt::before,.rt::after{content:"";flex:1;height:1px;background:var(--filet)}
ul{list-style:none;margin:0;padding:0}
.a{padding:16px 0 10px;border-bottom:1px solid var(--filet)}
.a:last-child{border-bottom:0}
.l{display:flex;align-items:baseline;gap:12px}
.n{flex:1;margin:0;font-weight:400;font-size:18px;line-height:1.35;overflow-wrap:anywhere}
.px{display:flex;gap:14px;flex-wrap:wrap;justify-content:flex-end;flex-shrink:0}
.n{min-width:0}
@media (max-width:599px){.mp{flex-direction:column;align-items:stretch;gap:2px}.mp .px{flex-shrink:1}}
.p{white-space:nowrap}.pl{font-style:italic;color:var(--doux);font-size:15px}
.pc{font-variant-numeric:tabular-nums lining-nums;font-feature-settings:"tnum","lnum";min-width:3.6em;display:inline-block;text-align:right}
.d{margin:4px 0 0;font-style:italic;color:var(--doux);font-size:15.5px;max-width:34em;overflow-wrap:anywhere}
.m{margin:6px 0 0;font-size:14.5px;display:flex;flex-wrap:wrap;gap:4px 14px}
.r,.e{color:var(--accent);font-style:italic}
.ep .n,.ep .px{color:var(--doux)}
.ph{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;margin:10px 0 2px;background:var(--filet)}
details{font-size:14.5px;color:var(--doux)}
summary{display:inline-flex;align-items:center;min-height:44px;padding:10px 0;cursor:pointer;font-style:italic;text-decoration:underline;text-decoration-color:var(--filet);text-underline-offset:3px}
details p{margin:0 0 6px}
.sg{margin-top:26px;padding:0 20px 4px;border:1px solid var(--accent)}
.sg .rt{color:var(--accent);font-style:italic;font-size:20px;margin-top:-16px;justify-content:center}
.sg .rt::before,.sg .rt::after{display:none}
.sg .rt span{background:var(--papier);padding:0 12px}
.vd{text-align:center;font-style:italic;color:var(--doux);padding:24px 0}
footer{max-width:640px;margin:16px auto 0;padding:28px 22px 48px;border-top:1px solid var(--filet);text-align:center}
.act{display:flex;flex-direction:column;gap:10px;align-items:center}
.b{display:inline-flex;align-items:center;justify-content:center;min-height:48px;min-width:240px;max-width:100%;padding:0 22px;border:1px solid var(--encre);background:var(--encre);color:var(--papier);text-decoration:none;font-size:17px}
.lg{margin:18px 0 0;display:flex;gap:10px 22px;justify-content:center;flex-wrap:wrap;font-style:italic}
.lg a,.lg span{display:inline-flex;align-items:center;min-height:44px;padding:0 4px}
.lg span{text-decoration:underline;text-underline-offset:4px;color:var(--accent)}
.nb{margin:14px auto 0;font-size:14px;color:var(--doux);font-style:italic;max-width:30em}
@media (min-width:900px){nav .in{flex-wrap:wrap;justify-content:center;overflow:visible;max-width:960px}main{padding-top:16px}.n{font-size:19px}.act{flex-direction:row;justify-content:center}}
`;
}

function prix(liste_, tr) {
  return liste_.filter((p) => p && p.texte).map((p) => `<span class="p">${p.libelle ? `<span class="pl">${echapper(tr(p.libelle))}</span> ` : ''}<span class="pc">${echapper(p.texte)}</span></span>`).join('');
}

function allergenesTexte(a, langue, t) {
  if (!a || a.sansFiche) return t.sansFiche;
  const mots = [...(a.ids || []).map((id) => libelleAllergene(id, langue)), ...(a.libres || [])];
  return mots.length ? mots.join(', ') : t.aucunAllergene;
}

function article({ nom, description, prix: p, epuise, regimes = [], allergenes, photo }, ctx, niveau) {
  const { tr, langue, t, ph } = ctx;
  const img = imageSure(photo);
  const marques = [
    epuise ? `<span class="e">${echapper(t.epuiseAujourdhui)}</span>` : '',
    ...regimes.map((r) => `<span class="r">${echapper(ph.regimes[r.id] || r.libelle)}</span>`),
  ].filter(Boolean).join('');
  const plusieursPrix = (p || []).filter((x) => x && x.texte).length > 1;
  return `<li class="a${epuise ? ' ep' : ''}"><div class="l${plusieursPrix ? ' mp' : ''}"><h${niveau} class="n">${echapper(tr(nom))}</h${niveau}><div class="px">${prix(p, tr)}</div></div>`
    + `${description ? `<p class="d">${echapper(tr(description))}</p>` : ''}`
    + `${img ? `<img class="ph" src="${echapper(img)}" alt="" width="640" height="360" loading="lazy" decoding="async">` : ''}`
    + `${marques ? `<p class="m">${marques}</p>` : ''}`
    + `<details><summary>${echapper(t.allergenes)}</summary><p>${echapper(allergenesTexte(allergenes, langue, t))}</p></details></li>`;
}

// La page entière. lecture : réponse ok de carte_digitale_publique, lue par
// lireCarte. langue : celle demandée ; langues : celles qui sont complètes.
export function pageCarte(lecture, { langue = 'fr', langues = null } = {}) {
  if (!lecture || lecture.statut !== 'ok') throw new Error('lecture');
  const vue = vueDeLecture(lecture);
  if (!vue) throw new Error('vue');
  return pageDeVue(vue, {
    jour: lecture.jour, espace: lecture.espace, maison: lecture.maison, identite: lecture.identite,
    traductions: lecture.traductions, langueLecture: lecture.langue, langue, langues,
  });
}

// La page d'une vue du jour (vueDuJour). L'aperçu de l'éditeur passe par ici
// avec les données de l'équipe, en français, sans lien de pied.
export function pageDeVue(vue, {
  jour, espace: espaceBrut = '', maison = {}, identite = null, traductions = {}, langueLecture = 'fr', langue = 'fr', langues = null,
} = {}) {
  if (!vue) throw new Error('vue');
  const demandee = LANGUES_CARTE.includes(langue) ? langue : 'fr';
  const complete = demandee === 'fr' || (langueLecture === demandee && couverture(textesDuJour(vue), traductions).complete);
  const rendu = complete ? demandee : 'fr';
  const t = TEXTES[rendu];
  const ph = PHRASES[rendu];
  const tr = (s) => (rendu === 'fr' ? s : traduireTexte(s, traductions));
  const ctx = { tr, langue: rendu, t, ph };
  const id = identiteAppliquee(identite);
  const espace = String(espaceBrut || '');
  const nom = maison?.nom || '';
  const logo = imageSure(maison?.logo);
  const plusieurs = vue.volets.length > 1;
  const nR = plusieurs ? 3 : 2;

  const ancres = [];
  const sugg = vue.suggestions.length
    ? `<section class="sg" id="suggestions" aria-labelledby="t-sg"><h2 class="rt" id="t-sg"><span>${echapper(ph.suggestions)}</span></h2><ul>${vue.suggestions.map((s) => article({ nom: s.titre, description: s.description, prix: s.prix ? [{ libelle: '', texte: s.prix.texte }] : [], epuise: s.epuise, allergenes: s.allergenes }, ctx, 3)).join('')}</ul></section>`
    : '';
  if (sugg) ancres.push(['suggestions', ph.suggestionsCourt]);
  let n = 0;
  const volets = vue.volets.map((v, iv) => {
    if (plusieurs) ancres.push([`v-${iv}`, tr(v.titre)]);
    const titreVolet = plusieurs ? `<h2 class="vt" id="v-${iv}">${echapper(tr(v.titre))}</h2>` : '';
    const rubriques = v.rubriques.map((r) => {
      n += 1;
      if (!plusieurs) ancres.push([`r-${n}`, tr(r.titre)]);
      return `<section id="r-${n}" aria-labelledby="t-r-${n}"><h${nR} class="rt" id="t-r-${n}">${echapper(tr(r.titre))}</h${nR}><ul>${r.articles.map((a) => article(a, ctx, nR + 1)).join('')}</ul></section>`;
    }).join('');
    return titreVolet + rubriques;
  }).join('');

  const nav = ancres.length > 1
    ? `<nav aria-label="${echapper(ph.rubriques)}"><div class="in">${ancres.map(([ancre, titre]) => `<a href="#${ancre}">${echapper(titre)}</a>`).join('')}</div></nav>`
    : '';
  const corps = sugg || volets ? sugg + volets : `<p class="vd">${echapper(ph.vide)}</p>`;

  const actions = [
    maison?.reservation === true && espace ? `<a class="b" href="/q/${encodeURIComponent(espace)}/reservation?depuis=carte">${echapper(ph.reserver)}</a>` : '',
    maison?.site ? `<a class="b" href="${echapper(maison.site)}" rel="noopener">${echapper(ph.site)}</a>` : '',
  ].filter(Boolean).join('');
  const offertes = [...new Set(['fr', ...(Array.isArray(langues) ? langues : []), ...(complete ? [rendu] : [])])].filter((l) => LANGUES_CARTE.includes(l));
  const chemin = (l) => `/menu/${encodeURIComponent(espace)}${l === 'fr' ? '' : `/${l}`}`;
  const choixLangues = offertes.length > 1
    ? `<p class="lg" aria-label="${echapper(ph.langues)}">${LANGUES_CARTE.filter((l) => offertes.includes(l)).map((l) => (l === rendu
      ? `<span aria-current="true" lang="${l}">${NOMS_LANGUES[l]}</span>`
      : `<a href="${chemin(l)}" hreflang="${l}" lang="${l}">${NOMS_LANGUES[l]}</a>`)).join('')}</p>`
    : '';
  const repli = rendu !== demandee ? `<p class="rp" lang="${demandee}">${echapper(PHRASES[demandee].repli)}</p>` : '';
  const kicker = rendu === 'fr' && vue.titre ? vue.titre : ph.carte;
  const prechargement = PAIRES[id.police].fichiers.filter((f) => f.style === 'normal')
    .map((f) => `<link rel="preload" href="${CHEMIN_POLICES}${f.fichier}" as="font" type="font/woff2" crossorigin>`).join('');

  return '<!DOCTYPE html>'
    + `<html lang="${rendu}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>${echapper(nom)}, ${echapper(ph.carte.toLowerCase())}</title>${prechargement}<style>${css(id)}</style></head><body>`
    + `<header>${logo ? `<img src="${echapper(logo)}" alt="" height="64">` : ''}<p class="k">${echapper(kicker)}</p><h1 translate="no">${echapper(nom)}</h1><p class="j">${echapper(jourEcrit(jour, ph.locale))}</p></header>`
    + repli + nav
    + `<main>${corps}</main>`
    + `<footer>${actions ? `<div class="act">${actions}</div>` : ''}${choixLangues}<p class="nb">${echapper(t.prixChf)} ${echapper(t.allergiesCarte)}</p></footer>`
    + '</body></html>';
}
