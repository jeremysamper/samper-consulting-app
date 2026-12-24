// ─────────────────────────────────────────────────────────────────────────────
// QR permanents (lot 1b, 16.12.2026) : la logique de la redirection
// https://jouanet.com/q/<espace>/<code>, sans réseau ni plateforme. La route
// api/q.ts ne fait que la brancher : elle lit la requête, appelle
// qr_resoudre (POST /rest/v1/rpc/qr_resoudre, clé publique) et rend ce que ces
// fonctions décident. Testé dans redirectionQr.test.mjs.
//
// Ce qu'un QR imprimé ne doit jamais rencontrer : une 404, l'app à la place
// de la destination, une page mise en cache après un changement de
// destination. D'où :
//   - destination connue : 302, Cache-Control no-store ;
//   - lien désactivé ou inconnu : page neutre en 200, avec le site officiel
//     de la maison quand il est connu ;
//   - lien en maintenance : page « En cours de maintenance » en 200, avec le
//     site officiel quand il est connu ;
//   - base injoignable ou trop lente : la dernière destination connue de
//     l'instance (302), sinon une page de secours en 503 qui se recharge seule.
// Toutes les réponses portent noindex et une CSP sans script.
//
// Carte digitale (lot 3, D-6) : un lien de type carte_digitale se résout en
// { statut: 'ok', menu: <espace> } ; la route bâtit alors
// https://<hôte de la requête>/menu/<espace>. Aucun domaine dans la base.
// Source du passage : « carte » pour un lien suivi depuis la page de la carte
// (?depuis=carte), sinon « qr ».
//
// Comptage (décision Q-11 du brief) : jamais pour ?essai (bouton Tester), une
// requête HEAD, un hôte autre que jouanet.com (aperçus, ancien domaine) ni un
// robot d'aperçu de lien.
// ─────────────────────────────────────────────────────────────────────────────

export const HOTES_COMPTES = ['jouanet.com', 'www.jouanet.com'];
export const DELAI_RESOLUTION_MS = 2500;
export const RELANCE_SECONDES = 5;

// Forme d'un espace et d'un code : celle de qr_mot_valide en base.
const MOT = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
export const motValide = (mot) => typeof mot === 'string' && MOT.test(mot);

// Robots d'aperçu de lien des messageries et des moteurs : ils suivent le
// lien pour montrer une vignette, ils ne sont pas un passage.
const ROBOTS = /whatsapp|facebookexternalhit|facebot|twitterbot|slackbot|telegrambot|discordbot|linkedinbot|applebot|googlebot|bingbot|bot\b|bot\/|crawler|spider|preview/i;
export function estRobot(agent) {
  return typeof agent === 'string' && ROBOTS.test(agent);
}

// Un mot du chemin : décodé, en minuscules. Illisible : null.
function motDuChemin(brut) {
  if (typeof brut !== 'string') return null;
  try {
    return decodeURIComponent(brut).trim().toLowerCase();
  } catch {
    return null;
  }
}

// L'espace et le code d'une requête. La réécriture de vercel.json passe
// /q/<espace>/<code> à la route ; le chemin d'origine fait foi quand la
// requête le porte encore, sinon les paramètres posés par la réécriture.
// Majuscules et barre finale tolérées, ramenées à la forme canonique.
// Rend { espace, code } ou null (forme refusée : page neutre sans appel).
export function lireLien(url) {
  let u;
  try {
    u = new URL(url, 'https://jouanet.com');
  } catch {
    return null;
  }
  let espace = null;
  let code = null;
  const morceaux = u.pathname.split('/').filter(Boolean);
  if (morceaux[0] && morceaux[0].toLowerCase() === 'q') {
    if (morceaux.length !== 3) return null;
    espace = motDuChemin(morceaux[1]);
    code = motDuChemin(morceaux[2]);
  } else {
    espace = motDuChemin(u.searchParams.get('espace'));
    code = motDuChemin(u.searchParams.get('code'));
  }
  if (!motValide(espace) || !motValide(code)) return null;
  return { espace, code };
}

// Hôte de la requête, sans port, en minuscules.
export function hoteDe(brut) {
  return String(brut || '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
}

// Ce que la route doit faire d'une requête, avant tout appel.
// requete = { methode, url, hote, agent }
export function preparerQr({ methode, url, hote, agent } = {}) {
  const lien = lireLien(url);
  let essai = false;
  let source = 'qr';
  try {
    const params = new URL(url, 'https://jouanet.com').searchParams;
    essai = params.has('essai');
    if (params.get('depuis') === 'carte') source = 'carte';
  } catch { /* adresse illisible : lien null, rien ne compte */ }
  const tete = String(methode || 'GET').toUpperCase() === 'HEAD';
  const compter = Boolean(lien) && !essai && !tete
    && HOTES_COMPTES.includes(hoteDe(hote)) && !estRobot(agent);
  return { lien, compter, tete, essai, source, hote: hoteDe(hote) };
}

// Hôtes qui servent l'app : jouanet.com et les aperçus Vercel du projet.
// Un en-tête d'hôte hors de cette liste ne bâtit jamais une adresse : la
// carte s'ouvre alors sur l'origine canonique.
export const ORIGINE_CANONIQUE = 'jouanet.com';
const APERCU = /^sc-app(?:-[a-z0-9-]+)?-samper-consulting\.vercel\.app$/;
export const hoteSur = (hote) => typeof hote === 'string'
  && (HOTES_COMPTES.includes(hote) || (hote.length <= 253 && APERCU.test(hote)));

// Adresse de la carte digitale d'un espace, sur l'hôte de la requête s'il
// sert l'app, sinon sur l'origine canonique.
export function adresseMenu(hote, espace) {
  if (!motValide(espace)) return null;
  return `https://${hoteSur(hote) ? hote : ORIGINE_CANONIQUE}/menu/${espace}`;
}

// La réponse de qr_resoudre, lue avec méfiance : toute autre forme est une
// panne (base injoignable, fonction absente, réponse tronquée).
// hote : celui de la requête, pour un lien vers la carte digitale.
export function lireResolution(corps, { hote } = {}) {
  if (!corps || typeof corps !== 'object') return null;
  const site = siteSur(corps.site);
  if (corps.statut === 'ok') {
    if (corps.menu !== undefined) {
      const cible = adresseMenu(hote, corps.menu);
      return cible ? { statut: 'ok', cible } : null;
    }
    return cibleSure(corps.cible) ? { statut: 'ok', cible: corps.cible } : null;
  }
  if (corps.statut === 'inactif' || corps.statut === 'introuvable' || corps.statut === 'maintenance') {
    return site ? { statut: corps.statut, site } : { statut: corps.statut };
  }
  return null;
}

// Une destination n'est suivie que si elle est une adresse https lisible,
// sans identifiant ni caractère de contrôle (la base l'a déjà vérifiée ; la
// route ne fait pas confiance pour autant).
export function cibleSure(cible) {
  if (typeof cible !== 'string' || cible.length > 500 || !/^[!-~]+$/.test(cible)) return false;
  try {
    const u = new URL(cible);
    return u.protocol === 'https:' && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}
const siteSur = (site) => (cibleSure(site) ? site : null);

// ─── Pages ──────────────────────────────────────────────────────────────────

export function echapper(texte) {
  return String(texte ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Aucun script, style en ligne seul : la CSP le tient.
export const CSP_QR = "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const STYLE = `
  :root { color-scheme: light dark; --fond:#f3f4f6; --carte:#ffffff; --encre:#1f2933; --doux:#52606d; --lien:#003042; }
  @media (prefers-color-scheme: dark) { :root { --fond:#101418; --carte:#1b2228; --encre:#eef1f4; --doux:#aab4be; --lien:#9fd3e0; } }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:24px; background:var(--fond); color:var(--encre); font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; }
  main { width:100%; max-width:440px; background:var(--carte); border-radius:20px; padding:28px 24px; }
  section + section { margin-top:20px; padding-top:20px; border-top:1px solid rgba(127,127,127,0.25); }
  h1 { font-size:20px; font-weight:500; margin:0 0 8px; }
  p { font-size:15px; line-height:1.5; color:var(--doux); margin:0; }
  a { display:inline-block; margin-top:12px; min-height:44px; line-height:44px; color:var(--lien); font-weight:500; overflow-wrap:anywhere; }
`;

function page({ titre, langues, rafraichir = false }) {
  const tete = rafraichir ? `<meta http-equiv="refresh" content="${RELANCE_SECONDES}">` : '';
  const corps = langues.map((l) => `<section lang="${l.lang}"><h1>${echapper(l.titre)}</h1><p>${echapper(l.texte)}</p>${l.lien || ''}</section>`).join('');
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">${tete}<title>${echapper(titre)}</title><style>${STYLE}</style></head><body><main>${corps}</main></body></html>`;
}

function lienSite(site, libelle) {
  if (!site) return '';
  let hote = site;
  try { hote = new URL(site).hostname.replace(/^www\./, ''); } catch { /* adresse affichée telle quelle */ }
  return `<a href="${echapper(site)}" rel="noopener">${echapper(libelle)} ${echapper(hote)}</a>`;
}

// Page neutre : lien désactivé ou adresse inconnue. Jamais une 404.
export function pageNeutre({ statut, site } = {}) {
  const inactif = statut === 'inactif';
  return page({
    titre: inactif ? 'Lien inactif' : 'Nous n’avons pas reconnu ce lien.',
    langues: [
      {
        lang: 'fr',
        titre: inactif ? "Ce lien n’est pas actif pour le moment." : 'Ce lien ne mène à aucune page.',
        texte: site ? "Vous trouverez toutes les informations sur le site de l’établissement." : 'Vérifiez le QR code ou demandez au personnel.',
        lien: lienSite(site, 'Aller sur'),
      },
      {
        lang: 'en',
        titre: inactif ? 'This link is not active at the moment.' : 'This link does not lead to any page.',
        texte: site ? 'You will find all the information on the website.' : 'Please check the QR code or ask the staff.',
        lien: lienSite(site, 'Go to'),
      },
      {
        lang: 'de',
        titre: inactif ? 'Dieser Link ist im Moment nicht aktiv.' : 'Dieser Link führt zu keiner Seite.',
        texte: site ? 'Alle Informationen finden Sie auf der Website.' : 'Bitte prüfen Sie den QR-Code oder fragen Sie das Personal.',
        lien: lienSite(site, 'Weiter zu'),
      },
    ],
  });
}

// Page de maintenance : lien actif mis en maintenance depuis les réglages.
export function pageMaintenance({ site } = {}) {
  return page({
    titre: 'En cours de maintenance',
    langues: [
      { lang: 'fr', titre: 'En cours de maintenance', texte: 'Revenez dans quelques instants.', lien: lienSite(site, 'Aller sur') },
      { lang: 'en', titre: 'Under maintenance', texte: 'Please come back in a few moments.', lien: lienSite(site, 'Go to') },
      { lang: 'de', titre: 'In Wartung', texte: 'Bitte versuchen Sie es in wenigen Augenblicken erneut.', lien: lienSite(site, 'Weiter zu') },
    ],
  });
}

// Page de secours : base injoignable, aucune destination en mémoire.
export function pageSecours() {
  return page({
    titre: 'Un instant',
    rafraichir: true,
    langues: [
      { lang: 'fr', titre: 'Un instant, s’il vous plaît.', texte: 'Le service est momentanément indisponible. La page se rechargera automatiquement dans quelques secondes.' },
      { lang: 'en', titre: 'One moment, please.', texte: 'The service is temporarily unavailable. This page will reload by itself in a few seconds.' },
      { lang: 'de', titre: 'Einen Moment, bitte.', texte: 'Der Dienst ist vorübergehend nicht erreichbar. Die Seite lädt sich in wenigen Sekunden von selbst neu.' },
    ],
  });
}

// ─── Réponse ────────────────────────────────────────────────────────────────

const ENTETES = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': CSP_QR,
};

// resolution : ce que lireResolution a rendu, ou null quand la base n'a pas
// répondu ; derniere : la dernière destination connue de l'instance pour ce
// lien. Rend { statut, entetes, corps } ; corps null pour HEAD et 302.
export function reponseQr({ resolution, derniere = null, tete = false } = {}) {
  if (resolution?.statut === 'ok' || (!resolution && cibleSure(derniere))) {
    const cible = resolution?.cible || derniere;
    return { statut: 302, entetes: { ...ENTETES, Location: cible }, corps: null };
  }
  const html = { ...ENTETES, 'Content-Type': 'text/html; charset=utf-8' };
  if (!resolution) {
    return { statut: 503, entetes: { ...html, 'Retry-After': String(RELANCE_SECONDES) }, corps: tete ? null : pageSecours() };
  }
  const corps = resolution.statut === 'maintenance' ? pageMaintenance(resolution) : pageNeutre(resolution);
  return { statut: 200, entetes: html, corps: tete ? null : corps };
}

// Mémoire de l'instance : la dernière destination connue de chaque lien, seule
// réponse possible quand la base ne répond pas. Une destination n'y entre que
// sur « ok » ; tout autre statut lu (désactivé, inconnu, maintenance) l'efface,
// pour qu'une panne ne rouvre jamais un lien qu'on vient de fermer. Rend la
// destination à suivre en cas de panne, sinon null.
export function retenirDestination(memoire, cle, resolution) {
  if (resolution?.statut === 'ok') {
    memoire.set(cle, resolution.cible);
    return null;
  }
  if (resolution) {
    memoire.delete(cle);
    return null;
  }
  return memoire.get(cle) || null;
}

// Corps de l'appel à qr_resoudre (POST obligatoire : un GET tourne en
// lecture seule et échouerait au comptage).
export const corpsResolution = ({ lien, compter, source }) => JSON.stringify({
  p_espace: lien.espace, p_code: lien.code, p_compter: Boolean(compter), p_source: source === 'carte' ? 'carte' : 'qr',
});
