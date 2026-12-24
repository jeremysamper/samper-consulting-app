// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 3 (D-1 à D-3) : la route https://jouanet.com/menu/<espace>
// sans réseau ni plateforme. api/menu.ts lit la requête, appelle
// carte_digitale_publique (POST /rest/v1/rpc, clé publique, délai de garde de
// 2,5 s) et rend ce que ces fonctions décident. Testé dans routeMenu.test.mjs.
//
// Adresses : /menu/<espace> (français), /menu/<espace>/en, /menu/<espace>/de.
// Jamais imprimées : le QR passe par /q/.
// Réponses :
//   - carte en ligne : 200, cache de 60 s au CDN, revalidation en arrière-plan ;
//   - aucune version en ligne : 200, page « La carte sera bientôt en ligne » ;
//   - espace mal formé ou inconnu : 404, page neutre, no-store ;
//   - base en panne ou trop lente : 503, no-store, page neutre en trois langues.
// Toutes : noindex, CSP propre à /menu/, sans aucun script.
// ─────────────────────────────────────────────────────────────────────────────
import { motValide, echapper } from '../qr/redirectionQr.js';
import { LANGUES_CARTE } from './langues.js';

export const DELAI_LECTURE_MS = 2500;
export const HOTE_STOCKAGE = 'ppmtoiqgajwcdkbnrcll.supabase.co';

export const CSP_MENU = `default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self' https://${HOTE_STOCKAGE}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
export const CACHE_CARTE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=600';

const motDuChemin = (brut) => {
  if (typeof brut !== 'string') return null;
  try { return decodeURIComponent(brut).trim().toLowerCase(); } catch { return null; }
};

// L'espace et la langue d'une requête. Le chemin d'origine fait foi quand la
// requête le porte encore, sinon les paramètres posés par la réécriture.
// Rend { espace, langue } ou null (forme refusée : 404 sans appel).
export function lireAdresseMenu(url) {
  let u;
  try { u = new URL(url, 'https://jouanet.com'); } catch { return null; }
  const morceaux = u.pathname.split('/').filter(Boolean);
  let espace;
  let langue;
  if (morceaux[0] && morceaux[0].toLowerCase() === 'menu') {
    if (morceaux.length < 2 || morceaux.length > 3) return null;
    espace = motDuChemin(morceaux[1]);
    langue = morceaux.length === 3 ? motDuChemin(morceaux[2]) : 'fr';
  } else {
    espace = motDuChemin(u.searchParams.get('espace'));
    langue = u.searchParams.has('langue') ? motDuChemin(u.searchParams.get('langue')) : 'fr';
    if (u.searchParams.has('langue') && langue === 'fr') return null;
  }
  if (!motValide(espace) || !LANGUES_CARTE.includes(langue)) return null;
  // /menu/<espace>/fr n'existe pas : le français est l'adresse nue.
  if (langue === 'fr' && morceaux.length === 3) return null;
  return { espace, langue };
}

export const corpsLecture = ({ espace, langue }) => JSON.stringify({ p_espace: espace, p_langue: langue });

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const siteSur = (site) => {
  if (typeof site !== 'string' || site.length > 500 || !/^[!-~]+$/.test(site)) return null;
  try {
    const u = new URL(site);
    return u.protocol === 'https:' && u.hostname && !u.username && !u.password ? u.href : null;
  } catch { return null; }
};

// La réponse de carte_digitale_publique, lue avec méfiance : toute autre forme
// est une panne.
export function lireCarte(corps) {
  if (!estObjet(corps)) return null;
  if (corps.statut === 'introuvable') return { statut: 'introuvable' };
  if (corps.statut === 'vide') {
    const maison = estObjet(corps.maison) ? corps.maison : {};
    return { statut: 'vide', maison: { nom: typeof maison.nom === 'string' ? maison.nom : '', site: siteSur(maison.site) } };
  }
  if (corps.statut !== 'ok') return null;
  if (!estObjet(corps.maison) || typeof corps.maison.nom !== 'string') return null;
  if (!estObjet(corps.version) || !estObjet(corps.version.contenu) || !Array.isArray(corps.version.contenu.volets)) return null;
  if (typeof corps.jour !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(corps.jour)) return null;
  return {
    ...corps,
    maison: { ...corps.maison, site: siteSur(corps.maison.site) },
    etats: estObjet(corps.etats) ? corps.etats : {},
    epuises_caisse: Array.isArray(corps.epuises_caisse) ? corps.epuises_caisse : [],
    suggestions: Array.isArray(corps.suggestions) ? corps.suggestions : [],
    allergenes: estObjet(corps.allergenes) ? corps.allergenes : { plats: {}, recettes: {} },
    traductions: estObjet(corps.traductions) ? corps.traductions : {},
  };
}

// ─── Pages neutres ──────────────────────────────────────────────────────────

const STYLE_NEUTRE = `
  :root { color-scheme: light; --papier:#f7f5f0; --encre:#1f2421; --doux:#5a5f59; --filet:#d8d4ca; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px; background:var(--papier); color:var(--encre); font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; }
  main { width:100%; max-width:440px; }
  section + section { margin-top:22px; padding-top:22px; border-top:1px solid var(--filet); }
  h1 { font-size:20px; font-weight:500; margin:0 0 8px; }
  p { font-size:15px; line-height:1.5; color:var(--doux); margin:0; }
  a { display:inline-block; margin-top:10px; min-height:44px; line-height:44px; color:var(--encre); font-weight:500; text-underline-offset:4px; overflow-wrap:anywhere; }
`;

function hoteDe(site) {
  try { return new URL(site).hostname.replace(/^www\./, ''); } catch { return site; }
}

function pageNeutre({ titre, maison, langues }) {
  const corps = langues.map((l) => `<section lang="${l.lang}"><h1>${echapper(l.titre)}</h1><p>${echapper(l.texte)}</p>${l.site ? `<a href="${echapper(l.site)}" rel="noopener">${echapper(l.lien)} ${echapper(hoteDe(l.site))}</a>` : ''}</section>`).join('');
  const nom = maison ? `${echapper(maison)}, ` : '';
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${nom}${echapper(titre)}</title><style>${STYLE_NEUTRE}</style></head><body><main>${corps}</main></body></html>`;
}

export function pageIntrouvable() {
  return pageNeutre({
    titre: 'Nous n’avons pas retrouvé cette carte.',
    langues: [
      { lang: 'fr', titre: 'Cette adresse ne mène à aucune carte.', texte: 'Vérifiez le QR code ou demandez au personnel.' },
      { lang: 'en', titre: 'This address does not lead to any menu.', texte: 'Please check the QR code or ask the staff.' },
      { lang: 'de', titre: 'Diese Adresse führt zu keiner Karte.', texte: 'Bitte prüfen Sie den QR-Code oder fragen Sie das Personal.' },
    ],
  });
}

export function pageBientot({ maison } = {}) {
  const site = maison?.site || null;
  return pageNeutre({
    titre: 'La carte',
    maison: maison?.nom,
    langues: [
      { lang: 'fr', titre: 'La carte sera bientôt en ligne.', texte: site ? "En attendant, vous trouverez toutes les informations sur le site du restaurant." : 'Demandez la carte au personnel.', site, lien: 'Aller sur' },
      { lang: 'en', titre: 'The menu will be online soon.', texte: site ? "In the meantime, you will find all the information on the restaurant's website." : 'Please ask the staff for the menu.', site, lien: 'Go to' },
      { lang: 'de', titre: 'Die Karte ist bald online.', texte: site ? 'Bis dahin finden Sie alle Informationen auf der Website des Restaurants.' : 'Bitte fragen Sie das Personal nach der Karte.', site, lien: 'Weiter zu' },
    ],
  });
}

export function pagePanne({ site = null } = {}) {
  return pageNeutre({
    titre: 'Un instant',
    langues: [
      { lang: 'fr', titre: "La carte n’est pas disponible pour le moment.", texte: 'Réessayez dans quelques instants, ou demandez la carte au personnel.', site, lien: 'Aller sur' },
      { lang: 'en', titre: 'The menu is not available at the moment.', texte: 'Please try again in a few moments, or ask the staff for the menu.', site, lien: 'Go to' },
      { lang: 'de', titre: 'Die Karte ist im Moment nicht verfügbar.', texte: 'Bitte versuchen Sie es in wenigen Augenblicken erneut oder fragen Sie das Personal.', site, lien: 'Weiter zu' },
    ],
  });
}

// ─── Réponse ────────────────────────────────────────────────────────────────

const ENTETES = {
  'Content-Type': 'text/html; charset=utf-8',
  'X-Robots-Tag': 'noindex',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': CSP_MENU,
};

// adresse : ce que lireAdresseMenu a rendu (ou null) ; lecture : ce que
// lireCarte a rendu, ou null quand la base n'a pas répondu ; site : le
// dernier site connu de la maison (mémoire de l'instance) ; rendre : la
// fonction qui écrit la page d'une carte en ligne (pageCarte) ; langues : les
// langues complètes de la carte, que la page propose.
// Rend { statut, entetes, corps } ; corps null pour HEAD.
export function reponseMenu({ adresse, lecture, site = null, tete = false, rendre, origine = '', langues = null } = {}) {
  const corps = (html) => (tete ? null : html);
  if (!adresse || lecture?.statut === 'introuvable') {
    return { statut: 404, entetes: { ...ENTETES, 'Cache-Control': 'no-store' }, corps: corps(pageIntrouvable()) };
  }
  if (!lecture) {
    return { statut: 503, entetes: { ...ENTETES, 'Cache-Control': 'no-store', 'Retry-After': '30' }, corps: corps(pagePanne({ site })) };
  }
  if (lecture.statut === 'vide') {
    return { statut: 200, entetes: { ...ENTETES, 'Cache-Control': CACHE_CARTE }, corps: corps(pageBientot(lecture)) };
  }
  let html = null;
  try {
    html = rendre(lecture, { langue: adresse.langue, origine, langues });
  } catch {
    html = null;
  }
  if (typeof html !== 'string') {
    return { statut: 503, entetes: { ...ENTETES, 'Cache-Control': 'no-store', 'Retry-After': '30' }, corps: corps(pagePanne({ site: lecture.maison?.site || site })) };
  }
  return { statut: 200, entetes: { ...ENTETES, 'Cache-Control': CACHE_CARTE }, corps: corps(html) };
}

// Le site de la maison à retenir pour une panne future.
export const siteDeLecture = (lecture) => (lecture && lecture.statut !== 'introuvable' ? lecture.maison?.site || null : null);
