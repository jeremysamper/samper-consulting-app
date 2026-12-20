// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : règles pures de l'éditeur (zones, adresse publique).
//
// Une zone se mesure en fractions de 0 à 1 de sa page : elle tient à toute
// taille d'écran et à tout zoom, sans recalcul. La base refuse une zone qui
// sort de sa page (cartes_graphiques_zones_dans_la_page) ; ces fonctions la
// gardent dedans avant l'écriture.
// ─────────────────────────────────────────────────────────────────────────────
import { normalizeSearch } from '../../../utils/searchText.js';

// Plus petit côté d'une zone : 1,2 % de la page. En dessous, la zone ne se
// touche plus du doigt sur un téléphone.
export const ZONE_MIN = 0.012;

// Même forme que l'adresse de la commande par QR et que la contrainte en base.
export const ADRESSE_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export const adresseValide = (a) => ADRESSE_RE.test(String(a ?? ''));

const borne = (v, min, max) => Math.min(max, Math.max(min, v));
const arrondi = (v) => Math.round(v * 10000) / 10000;

// Adresse proposée depuis le nom de la maison et celui de la carte :
// « Woodland Village », « Carte d'automne » → « woodland-village-carte-d-automne ».
export function proposerAdresse(...noms) {
  const brut = noms
    .map((n) => String(n ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase())
    .join('-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const coupe = brut.slice(0, 40).replace(/-+$/g, '');
  return coupe.length >= 3 ? coupe : (coupe + '-carte').replace(/^-+/, '').slice(0, 40);
}

export const urlCarte = (adresse, origine) => `${String(origine || '').replace(/\/+$/, '')}/carte/${adresse}`;

// QR d'une table (lot 2) : l'adresse de la carte et le jeton de la table, rien
// d'autre. Une nouvelle carte publiée ne change donc aucun QR. Même forme que
// la contrainte salle_tables_jeton_qr_forme ; les signes sont sûrs dans une
// adresse, sans encodage.
export const JETON_TABLE_RE = /^[A-Za-z0-9_-]{22,64}$/;
export const jetonValide = (j) => JETON_TABLE_RE.test(String(j ?? ''));

// Jeton du QR de la table lu dans l'adresse (?t=), seulement s'il a la forme
// d'un jeton de la base ; sinon rien, et la page s'ouvre sans table. Lu par
// la carte publique (/carte) et par la commande par QR (/commande).
export function jetonDepuisRecherche(recherche) {
  let t = '';
  try { t = new URLSearchParams(String(recherche || '')).get('t') || ''; } catch { t = ''; }
  return jetonValide(t) ? t : '';
}

export const urlCarteTable = (adresse, origine, jeton) => (
  jetonValide(jeton) ? `${urlCarte(adresse, origine)}?t=${jeton}` : urlCarte(adresse, origine)
);

// Les chevalets imprimés et le code du site pointent toujours vers la
// production : faits depuis une préversion, ils doivent mener à jouanet.com.
export const ORIGINE_PUBLIQUE = 'https://jouanet.com';
export const codeWidgetCarte = (adresse) => (
  `<script src="${ORIGINE_PUBLIQUE}/widget-carte.js" data-carte="${adresse}" async></script>`
);

// « 12 » devient « Table 12 » ; un nom qui dit déjà « table » reste tel quel.
export function libelleTable(nom) {
  const n = String(nom ?? '').trim();
  if (!n) return '';
  return /^table\b/i.test(n) ? n : `Table ${n}`;
}

// Zone tracée entre deux points (fractions), gardée dans la page, au moins
// ZONE_MIN de côté. Rend null si le tracé est trop petit pour être voulu.
export function zoneDepuisPoints(a, b) {
  const x1 = borne(Math.min(a.x, b.x), 0, 1);
  const y1 = borne(Math.min(a.y, b.y), 0, 1);
  const x2 = borne(Math.max(a.x, b.x), 0, 1);
  const y2 = borne(Math.max(a.y, b.y), 0, 1);
  if (x2 - x1 < ZONE_MIN / 2 && y2 - y1 < ZONE_MIN / 2) return null;
  const largeur = Math.max(ZONE_MIN, x2 - x1);
  const hauteur = Math.max(ZONE_MIN, y2 - y1);
  return gardee({ x: x1, y: y1, largeur, hauteur });
}

// Garde une zone dans sa page : taille bornée à [ZONE_MIN, 1], position
// poussée vers l'intérieur, valeurs arrondies au dix-millième.
export function gardee(z) {
  const largeur = borne(Number(z.largeur) || ZONE_MIN, ZONE_MIN, 1);
  const hauteur = borne(Number(z.hauteur) || ZONE_MIN, ZONE_MIN, 1);
  const x = borne(Number(z.x) || 0, 0, 1 - largeur);
  const y = borne(Number(z.y) || 0, 0, 1 - hauteur);
  return { ...z, x: arrondi(x), y: arrondi(y), largeur: arrondi(largeur), hauteur: arrondi(hauteur) };
}

export const deplacee = (z, dx, dy) => gardee({ ...z, x: z.x + dx, y: z.y + dy });

// Poignée en bas à droite : le coin haut gauche reste en place.
export const agrandie = (z, dx, dy) => gardee({
  ...z,
  largeur: borne(z.largeur + dx, ZONE_MIN, 1 - z.x),
  hauteur: borne(z.hauteur + dy, ZONE_MIN, 1 - z.y),
});

// Copie décalée vers le bas (le plat suivant d'une colonne de carte), sinon
// vers le haut quand la page n'a plus de place.
export function dupliquee(z) {
  const bas = z.y + z.hauteur + 0.005;
  const y = bas + z.hauteur <= 1 ? bas : Math.max(0, z.y - z.hauteur - 0.005);
  return gardee({ ...z, y });
}

const nomCompare = (s) => normalizeSearch(s).replace(/\s+/g, ' ').trim();

// Fiche salle proposée pour un plat : celle qui porte exactement son nom
// (accents, casse et espaces mis à part). Aucune devinette au-delà. Jamais
// un brouillon : la carte en ligne ne le montre pas. Entre fiches du même
// nom : celle de la carte (carteId) d'abord.
export const ficheEnBrouillon = (f) => f?.statut === 'brouillon';
export function ficheProposee(plat, fiches, carteId = null) {
  const nom = nomCompare(plat?.nom);
  if (!nom) return null;
  const rang = (f) => (carteId && (f.carteIds || []).includes(carteId) ? 0 : 1);
  return (fiches || []).filter((f) => f && !ficheEnBrouillon(f) && nomCompare(f.nom) === nom).sort((a, b) => rang(a) - rang(b))[0] || null;
}

// Bilan affiché dans l'éditeur : zones sans plat, plats de la carte sans zone.
export function bilanZones(zones, platsCarte) {
  const places = new Set((zones || []).map((z) => z.plat_id).filter(Boolean));
  return {
    zones: (zones || []).length,
    sansPlat: (zones || []).filter((z) => !z.plat_id).length,
    platsSansZone: (platsCarte || []).filter((p) => p && p.actif !== false && !places.has(p.id)),
  };
}

// Plats proposés pour une zone : ceux de la carte d'abord, puis les autres
// plats actifs de la maison quand une recherche est tapée.
export function platsProposes(recherche, platsCarte, platsMaison, matcher) {
  const actifs = (l) => (l || []).filter((p) => p && p.actif !== false);
  const deLaCarte = actifs(platsCarte);
  if (!String(recherche || '').trim()) return deLaCarte;
  const ids = new Set(deLaCarte.map((p) => p.id));
  const tous = [...deLaCarte, ...actifs(platsMaison).filter((p) => !ids.has(p.id))];
  return tous.filter((p) => matcher(p.nom));
}
