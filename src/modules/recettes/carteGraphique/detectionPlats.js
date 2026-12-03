// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : repérer les plats dans la couche texte d'un PDF (lot 4).
//
// Règles pures, sans pdf.js ni navigateur : importCarte.js lit le texte de
// chaque page et le passe ici. Rien n'est deviné par une IA. Un plat est
// reconnu quand une ligne imprimée porte son nom (casse, accents, ponctuation
// et espaces mis à part), ou un nom très proche (au-dessus de SEUIL_APPROCHE).
// Pour chaque plat reconnu : une zone qui couvre le nom, la description qui
// suit et le prix, et les prix imprimés, comparés ensuite à ceux de l'app.
//
// Une page : { largeur, hauteur, morceaux: [{ texte, x, y, largeur, hauteur }] }.
// Les morceaux sont en fractions de la page (origine en haut à gauche), comme
// les zones ; largeur et hauteur de la page servent à mesurer les écarts.
// ─────────────────────────────────────────────────────────────────────────────
import { normalizeSearch } from '../../../utils/searchText.js';
import { gardee } from './zones.js';

// Rapprochement approché : au moins 85 % de lettres en commun (distance
// d'édition), et seulement pour un nom d'au moins 5 signes.
export const SEUIL_APPROCHE = 0.85;
const LONGUEUR_MIN_APPROCHE = 5;
// Sous 12 signes lisibles (un numéro de page, un filigrane), la page n'a pas
// de couche texte : image ou PDF scanné.
export const SIGNES_MIN_PAGE = 12;
// Marge autour d'une zone proposée, en fractions de la page.
const MARGE_X = 0.008;
const MARGE_Y = 0.005;
// Lignes de description suivies au plus sous le nom d'un plat.
const LIGNES_SUIVANTES_MAX = 4;

// ─── Morceaux de texte ───────────────────────────────────────────────────────
// Produit de deux matrices de pdf.js [a, b, c, d, e, f].
function multiplier(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

// Éléments de getTextContent() d'une page, ramenés en fractions de la page.
// viewport : { width, height, transform } (pdf.js, échelle 1). Le texte
// tourné (titre vertical, décor) est laissé de côté.
export function morceauxDePage(items, viewport) {
  const L = Number(viewport?.width) || 0;
  const H = Number(viewport?.height) || 0;
  if (!L || !H || !Array.isArray(items)) return { largeur: L, hauteur: H, morceaux: [] };
  const t = viewport.transform || [1, 0, 0, -1, 0, H];
  const echelle = Math.hypot(t[0], t[1]) || 1;
  const morceaux = [];
  for (const it of items) {
    const texte = String(it?.str ?? '');
    if (!texte.trim() || !Array.isArray(it.transform)) continue;
    const tx = multiplier(t, it.transform);
    const police = Math.hypot(tx[2], tx[3]);
    if (!(police > 0)) continue;
    if (Math.abs(tx[1]) > Math.abs(tx[0]) * 0.18) continue;
    const largeur = (Number(it.width) || 0) * echelle;
    const haut = tx[5] - police * 0.8;
    if (tx[4] > L || tx[4] + largeur < 0 || haut > H || haut + police < 0) continue;
    morceaux.push({ texte, x: tx[4] / L, y: haut / H, largeur: largeur / L, hauteur: police / H });
  }
  return { largeur: L, hauteur: H, morceaux };
}

export const signesLisibles = (page) => (page?.morceaux || [])
  .reduce((n, m) => n + String(m.texte || '').replace(/\s+/g, '').length, 0);

export const pageSansTexte = (page) => signesLisibles(page) < SIGNES_MIN_PAGE;

// ─── Normalisation et rapprochement ──────────────────────────────────────────
export const normaliserNom = (s) => normalizeSearch(String(s ?? '').replace(/&/g, ' et '))
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export function distance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const cour = [i];
    for (let j = 1; j <= b.length; j += 1) {
      cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prec = cour;
  }
  return prec[b.length];
}

// Ressemblance de deux noms normalisés, de 0 à 1.
export function ressemblance(a, b) {
  const n = Math.max(a.length, b.length);
  if (!n) return 0;
  if (Math.abs(a.length - b.length) / n > 1 - SEUIL_APPROCHE) return 0;
  return 1 - distance(a, b) / n;
}

// ─── Prix imprimés ───────────────────────────────────────────────────────────
// « 14 », « 14.50 », « 14,50 », « 14.- », « CHF 14 », « 14 CHF ». Un nombre
// suivi d'une unité (180 g, 5 dl, 2 pièces) n'est pas un prix, ni une année
// (Cornalin 2019), ni un nombre collé à une lettre ou à une fraction.
const NOMBRE_RE = /(\d{1,4})(?:[.,](\d{2}|-{1,2}|\u2013|\u2014))?/g;
const UNITE_RE = /^\s*(?:(?:g|gr|kg|mg|cl|dl|ml|l|lt|cm|mm|pces?|pcs|pc|pi[eè]ces?|pers|personnes?|min|ans?|x)(?!\p{L})|[%°])/iu;
const DEVISE_AVANT_RE = /(?:chf|sfr|fr)\.?\s*$/i;
const DEVISE_APRES_RE = /^\s*(?:chf|sfr|fr\b)/i;

export function prixDansTexte(texte) {
  const s = String(texte ?? '');
  const prix = [];
  for (const m of s.matchAll(NOMBRE_RE)) {
    const debut = m.index;
    const fin = debut + m[0].length;
    const avant = s.slice(0, debut);
    const apres = s.slice(fin);
    if (/[\p{L}\d/]$/u.test(avant) && !DEVISE_AVANT_RE.test(avant)) continue;
    if (/^\d/.test(apres) || /^[.,]\d/.test(apres) || /^\/\d/.test(apres)) continue;
    if (UNITE_RE.test(apres)) continue;
    const entier = Number(m[1]);
    const decimales = m[2];
    let valeur = null;
    if (decimales && /^\d{2}$/.test(decimales)) valeur = entier + Number(decimales) / 100;
    else if (decimales) valeur = entier;
    else {
      if (entier >= 1900 && entier <= 2099) continue;
      const devise = DEVISE_AVANT_RE.test(avant) || DEVISE_APRES_RE.test(apres);
      const dernier = /^[\s.,;:)*]*$/.test(apres) || /^\s*[/|]/.test(apres);
      if (!devise && !dernier) continue;
      valeur = entier;
    }
    if (!(valeur > 0) || valeur >= 10000) continue;
    prix.push({ valeur, debut, fin });
  }
  return prix;
}

// Texte fait seulement de prix (et de « CHF », de traits, de barres).
export function seulementPrix(texte) {
  const s = String(texte ?? '');
  const p = prixDansTexte(s);
  if (!p.length) return false;
  let reste = s;
  for (const x of [...p].reverse()) reste = reste.slice(0, x.debut) + reste.slice(x.fin);
  return /^[\s.,;:/|*-]*$/.test(reste.replace(/chf|sfr|fr\.?/gi, ''));
}

// Titre de rubrique : au moins trois lettres, toutes en capitales, sans prix.
function estTitre(texte) {
  const lettres = String(texte ?? '').replace(/[^\p{L}]/gu, '');
  return lettres.length >= 3 && lettres === lettres.toUpperCase() && lettres !== lettres.toLowerCase()
    && !prixDansTexte(texte).length;
}

// ─── Lignes de la page ───────────────────────────────────────────────────────
// Les morceaux d'une même hauteur forment une rangée ; un grand blanc coupe la
// rangée en segments (deux colonnes, ou un nom et son prix posé à droite). Un
// segment fait seulement d'un prix s'attache au segment de gauche : c'est le
// prix de cette ligne.
const BORNES_RE = /\s*(?:[,;:(\[]|\s[-\u2013\u2014]\s|\.{2,}|…|_{2,}|\s\/\s)\s*/g;

export function lignesDePage(page) {
  const L = Number(page?.largeur) || 1;
  const H = Number(page?.hauteur) || 1;
  const abs = (page?.morceaux || [])
    .filter((m) => String(m.texte || '').trim())
    .map((m) => ({
      texte: String(m.texte),
      x0: m.x * L, x1: (m.x + m.largeur) * L,
      y0: m.y * H, y1: (m.y + m.hauteur) * H, h: m.hauteur * H,
    }))
    .sort((a, b) => ((a.y0 + a.y1) / 2) - ((b.y0 + b.y1) / 2) || a.x0 - b.x0);

  const rangees = [];
  for (const m of abs) {
    const c = (m.y0 + m.y1) / 2;
    const r = rangees[rangees.length - 1];
    if (r && Math.abs(c - r.c) <= 0.55 * Math.min(r.h, m.h)) {
      r.morceaux.push(m);
      r.h = Math.max(r.h, m.h);
    } else {
      rangees.push({ c, h: m.h, morceaux: [m] });
    }
  }

  const lignes = [];
  rangees.forEach((r, rang) => {
    const tri = r.morceaux.sort((a, b) => a.x0 - b.x0);
    const segments = [];
    let seg = null;
    for (const m of tri) {
      const ecart = seg ? m.x0 - seg.x1 : 0;
      if (!seg || ecart > 1.2 * Math.max(seg.h, m.h)) {
        seg = { texte: m.texte, x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, h: m.h };
        segments.push(seg);
      } else {
        const espace = ecart > 0.15 * m.h && !/\s$/.test(seg.texte) && !/^\s/.test(m.texte);
        seg.texte += (espace ? ' ' : '') + m.texte;
        seg.x1 = Math.max(seg.x1, m.x1);
        seg.y0 = Math.min(seg.y0, m.y0);
        seg.y1 = Math.max(seg.y1, m.y1);
        seg.h = Math.max(seg.h, m.h);
      }
    }
    let gauche = null;
    for (const s of segments) {
      s.texte = s.texte.replace(/\s+/g, ' ').trim();
      if (gauche && seulementPrix(s.texte)) {
        gauche.prixDroite.push(...prixDansTexte(s.texte).map((p) => p.valeur));
        gauche.x1 = Math.max(gauche.x1, s.x1);
        gauche.y0 = Math.min(gauche.y0, s.y0);
        gauche.y1 = Math.max(gauche.y1, s.y1);
        continue;
      }
      const ligne = { ...s, rang, prixDroite: [] };
      lignes.push(ligne);
      gauche = ligne;
    }
  });
  return lignes;
}

// Ligne suivante de la même colonne : en dessous, chevauchant la ligne d'au
// moins 30 % de la plus étroite, la plus haute.
function ligneSuivante(lignes, i) {
  const a = lignes[i];
  let meilleure = -1;
  for (let j = 0; j < lignes.length; j += 1) {
    const b = lignes[j];
    if (j === i || b.rang <= a.rang) continue;
    const commun = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    if (commun < 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0)) continue;
    if (meilleure < 0 || b.y0 < lignes[meilleure].y0) meilleure = j;
  }
  return meilleure;
}

// Noms possibles d'une ligne : son début coupé à chaque ponctuation, au
// premier prix et en entier. « Filet de bœuf, sauce au poivre 42.00 » donne
// « filet de boeuf », « filet de boeuf sauce au poivre » et la ligne entière.
function nomsDeLigne(texte) {
  const coupes = new Set([texte.length]);
  for (const m of texte.matchAll(BORNES_RE)) if (m.index > 0) coupes.add(m.index);
  const p = prixDansTexte(texte);
  if (p.length && p[0].debut > 0) coupes.add(p[0].debut);
  return [...coupes].sort((a, b) => a - b).slice(0, 6)
    .map((fin) => ({ nom: normaliserNom(texte.slice(0, fin)), fin }))
    .filter((c) => c.nom.length >= 3);
}

// ─── Détection ───────────────────────────────────────────────────────────────
// pages : [{ largeur, hauteur, morceaux }] ; plats : [{ id, nom }].
// Rend { trouves: [{ platId, page, zone, prix, approche }], pagesSansTexte }.
// page : rang de la page dans `pages` ; prix : nombres imprimés pour le plat.
export function detecterPlats(pages, plats) {
  const cibles = (plats || [])
    .filter((p) => p && p.id && p.actif !== false)
    .map((p) => ({ id: p.id, nom: normaliserNom(p.nom) }))
    .filter((p) => p.nom.length >= 3);
  const pagesSansTexte = [];
  const lignesParPage = (pages || []).map((page, rang) => {
    if (pageSansTexte(page)) { pagesSansTexte.push(rang); return []; }
    return lignesDePage(page);
  });

  // Toutes les paires plat, ligne qui tiennent, puis attribution gloutonne :
  // le meilleur score d'abord, un plat et une ligne servent une seule fois.
  const paires = [];
  lignesParPage.forEach((lignes, page) => {
    lignes.forEach((ligne, i) => {
      const noms = nomsDeLigne(ligne.texte);
      const j = ligneSuivante(lignes, i);
      const suite = j >= 0 && lignes[j].y0 - ligne.y1 <= 1.1 * Math.max(ligne.h, lignes[j].h) ? j : -1;
      for (const c of cibles) {
        let meilleur = null;
        for (const n of noms) {
          if (n.nom === c.nom) { meilleur = { score: 1, fin: n.fin }; break; }
          if (c.nom.length >= LONGUEUR_MIN_APPROCHE) {
            const r = ressemblance(c.nom, n.nom);
            if (r >= SEUIL_APPROCHE && (!meilleur || r * 0.99 > meilleur.score)) meilleur = { score: r * 0.99, fin: n.fin, approche: true };
          }
        }
        // Nom coupé sur deux lignes : la ligne entière commence le nom, la
        // suivante le finit.
        if (!meilleur && suite >= 0) {
          const debut = normaliserNom(ligne.texte);
          if (debut && c.nom.startsWith(`${debut} `)) {
            for (const n of nomsDeLigne(lignes[suite].texte)) {
              if (`${debut} ${n.nom}` === c.nom) { meilleur = { score: 0.995, fin: n.fin, deuxieme: suite }; break; }
            }
          }
        }
        if (meilleur) paires.push({ plat: c.id, page, ligne: i, ...meilleur });
      }
    });
  });
  paires.sort((a, b) => b.score - a.score || a.page - b.page || a.ligne - b.ligne);

  const platsPris = new Set();
  const lignesPrises = new Set();
  const retenues = [];
  for (const p of paires) {
    const cle = `${p.page}:${p.ligne}`;
    const cle2 = p.deuxieme != null ? `${p.page}:${p.deuxieme}` : null;
    if (platsPris.has(p.plat) || lignesPrises.has(cle) || (cle2 && lignesPrises.has(cle2))) continue;
    platsPris.add(p.plat);
    lignesPrises.add(cle);
    if (cle2) lignesPrises.add(cle2);
    retenues.push(p);
  }

  const trouves = retenues.map((p) => {
    const lignes = lignesParPage[p.page];
    const page = pages[p.page];
    const bloc = [lignes[p.ligne]];
    let derniere = p.ligne;
    let reste = lignes[p.ligne].texte.slice(p.deuxieme != null ? lignes[p.ligne].texte.length : p.fin);
    if (p.deuxieme != null) {
      bloc.push(lignes[p.deuxieme]);
      derniere = p.deuxieme;
      reste = lignes[p.deuxieme].texte.slice(p.fin);
    }
    const tete = lignes[derniere];
    let prix = [...prixDansTexte(reste).map((x) => x.valeur), ...bloc.flatMap((l) => l.prixDroite)];

    // Description et prix qui suivent, dans la même colonne.
    let courante = derniere;
    for (let n = 0; n < LIGNES_SUIVANTES_MAX; n += 1) {
      const j = ligneSuivante(lignes, courante);
      if (j < 0) break;
      const l = lignes[j];
      const prec = lignes[courante];
      if (l.y0 - prec.y1 > 1.1 * Math.max(prec.h, l.h)) break;
      if (lignesPrises.has(`${p.page}:${j}`) || estTitre(l.texte)) break;
      const sesPrix = [...prixDansTexte(l.texte).map((x) => x.valeur), ...l.prixDroite];
      if (prix.length && sesPrix.length) break;
      bloc.push(l);
      courante = j;
      if (sesPrix.length) {
        prix = sesPrix;
        if (seulementPrix(l.texte) || l.prixDroite.length) break;
      }
    }

    const L = Number(page.largeur) || 1;
    const H = Number(page.hauteur) || 1;
    const x0 = Math.min(...bloc.map((l) => l.x0)) / L - MARGE_X;
    const x1 = Math.max(...bloc.map((l) => l.x1)) / L + MARGE_X;
    const y0 = Math.min(...bloc.map((l) => l.y0)) / H - MARGE_Y;
    const y1 = Math.max(...bloc.map((l) => l.y1)) / H + MARGE_Y;
    const bx0 = Math.max(0, x0);
    const by0 = Math.max(0, y0);
    const zone = gardee({ x: bx0, y: by0, largeur: Math.min(1, x1) - bx0, hauteur: Math.min(1, y1) - by0 });
    return { platId: p.plat, page: p.page, zone, prix, approche: !!p.approche, ligne: tete.texte };
  });

  return { trouves, pagesSansTexte };
}

// ─── Propositions de zones ───────────────────────────────────────────────────
const surface = (z) => Math.max(0, z.largeur) * Math.max(0, z.hauteur);
function partCouverte(z, autre) {
  const l = Math.min(z.x + z.largeur, autre.x + autre.largeur) - Math.max(z.x, autre.x);
  const h = Math.min(z.y + z.hauteur, autre.y + autre.hauteur) - Math.max(z.y, autre.y);
  if (l <= 0 || h <= 0) return 0;
  return (l * h) / (surface(z) || 1);
}

// Zones proposées à partir des plats trouvés. pageIds[i] : la page de la carte
// qui correspond à la page i du PDF (absente : rien n'est proposé). Un plat
// qui a déjà une zone, sur n'importe quelle page, n'en reçoit pas d'autre ; une
// proposition couverte à plus de moitié par une zone déjà tracée est écartée.
export function propositionsDeZones(trouves, pageIds, zonesExistantes) {
  const existantes = zonesExistantes || [];
  const platsPlaces = new Set(existantes.map((z) => z.plat_id).filter(Boolean));
  return (trouves || [])
    .filter((t) => pageIds?.[t.page] && !platsPlaces.has(t.platId))
    .map((t) => ({ id: `proposition-${pageIds[t.page]}-${t.platId}`, pageId: pageIds[t.page], platId: t.platId, approche: t.approche, ...t.zone }))
    .filter((p) => !existantes.some((z) => z.page_id === p.pageId && partCouverte(p, z) > 0.5));
}

// ─── Prix à vérifier ─────────────────────────────────────────────────────────
const egal = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

// Prix de vente d'un plat dans l'app : son prix, et les prix de ses formats
// (boissons au verre et en bouteille).
export function prixDeLApp(plat, formats) {
  const liste = [];
  if (Number(plat?.prixVente) > 0) liste.push({ libelle: '', prix: Number(plat.prixVente) });
  for (const f of formats || []) if (Number(f?.prix) > 0) liste.push({ libelle: String(f.libelle || ''), prix: Number(f.prix) });
  return liste;
}

// Un plat est à vérifier quand un prix imprimé sur sa ligne ne se retrouve
// dans aucun prix de l'app, ou quand l'app n'a pas de prix. Sans prix imprimé
// lisible, rien n'est dit. C'est une information, jamais une correction.
export function comparerPrix(imprimes, plat, formats) {
  const lus = (imprimes || []).filter((v) => Number(v) > 0);
  if (!lus.length) return null;
  const app = prixDeLApp(plat, formats);
  const ecart = !app.length || lus.some((v) => !app.some((a) => egal(a.prix, v)));
  return ecart ? { imprimes: [...new Set(lus.map(Number))], app } : null;
}

// Liste « Prix à vérifier » : plats trouvés dont le prix diffère, dans l'ordre
// des pages. formatsParPlat : Map plat_id → formats.
export function prixAVerifier(trouves, plats, formatsParPlat) {
  const parId = new Map((plats || []).map((p) => [p.id, p]));
  const liste = [];
  for (const t of [...(trouves || [])].sort((a, b) => a.page - b.page || a.zone.y - b.zone.y)) {
    const plat = parId.get(t.platId);
    if (!plat) continue;
    const r = comparerPrix(t.prix, plat, formatsParPlat?.get?.(t.platId) || []);
    if (r) liste.push({ platId: plat.id, nom: plat.nom, page: t.page, ...r });
  }
  return liste;
}

// Montant écrit à la main (point décimal, deux chiffres) : même rendu sous
// Node, dans le navigateur et sur la carte imprimée.
export const montant = (v) => Number(v).toFixed(2);

export function libellePrixApp(app) {
  if (!app?.length) return 'Aucun prix';
  return app.map((a) => (a.libelle ? `${a.libelle} ${montant(a.prix)}` : montant(a.prix))).join(', ');
}
