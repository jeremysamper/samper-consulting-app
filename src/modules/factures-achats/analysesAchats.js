// ─────────────────────────────────────────────────────────────────────────────
// Analyses des factures d'achat, sans React (achats_documents).
//
// Règles communes (relevé L3a du 27.10.2026) :
//   - une dépense est une facture (type_document 'facture', ou réglée) que
//     personne n'a exclue à la main ; les bons de livraison et de commande
//     doubleraient la facture qui suit, ils ne sont pas additionnés ;
//   - montant d'une facture : total_ht, à défaut total_ttc, à défaut la somme
//     des lignes lues (lignes[].montantLigne) ; sans aucun des trois, elle
//     n'entre dans aucune somme et elle est comptée à part, à côté du total ;
//   - une période sans facture vaut null (affichée « n/a »), jamais 0 ;
//   - 12 mois glissants : le mois en cours (jour de Zurich) et les 11 d'avant.
// ─────────────────────────────────────────────────────────────────────────────

import { normalizeName } from '../../services/recipeProductMatching.js';
import { estFacture, statutPaiement } from '../inventaire/facturesLogic.js';
import { cleFournisseurArticle, nomDepuisLibelle } from '../inventaire/achatsLogic.js';
import { AUTRES, classerProduit, contexteClassement } from '../commande/classerProduit.js';
import { convertPrix } from '../../services/prixResolution.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const NON_CLASSE = 'Non classé';
const SANS_FOURNISSEUR = 'Fournisseur non lu';
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const nombre = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const arrondi = (v) => Math.round(v * 100) / 100;
export const perimetreDe = (d) => (d.perimetre || '').trim() || 'Général';

// Montant retenu d'une facture et sa source : 'ht' | 'ttc' | 'lignes' | null.
export function montantFacture(d) {
  const ht = nombre(d.totalHT);
  if (ht != null) return { montant: ht, source: 'ht' };
  const ttc = nombre(d.totalTTC);
  if (ttc != null) return { montant: ttc, source: 'ttc' };
  const lignes = (d.lignes || []).map(l => nombre(l.montantLigne)).filter(v => v != null);
  if (lignes.length) return { montant: arrondi(lignes.reduce((s, v) => s + v, 0)), source: 'lignes' };
  return { montant: null, source: null };
}

// Documents d'un périmètre ('' = tous) : factures retenues et ce qui est mis
// de côté (bons, factures exclues à la main), compté pour être dit.
export function trierDocuments(docs, perimetre = '') {
  const factures = [];
  let bons = 0;
  let exclues = 0;
  (docs || []).forEach((d) => {
    if (perimetre && perimetreDe(d) !== perimetre) return;
    if (!estFacture(d)) { bons += 1; return; }
    if (d.exclu) { exclues += 1; return; }
    factures.push(d);
  });
  return { factures, bons, exclues };
}

// ── Mois ──
export const cleMois = (iso) => String(iso || '').slice(0, 7);
const moisPlus = (cle, n) => {
  const [a, m] = cle.split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
export const libelleMois = (cle, { long = false, annee = false } = {}) => {
  const [a, m] = cle.split('-').map(Number);
  const nom = (long ? MOIS_LONGS : MOIS_COURTS)[m - 1];
  return annee ? `${nom} ${a}` : nom;
};

// Les 12 clés de mois qui finissent au mois de `aujourdhui` (ISO, Zurich).
export function douzeMois(aujourdhui) {
  const fin = cleMois(aujourdhui);
  return Array.from({ length: 12 }, (_, i) => moisPlus(fin, i - 11));
}

// Totaux d'une liste de factures : montant, nombre avec montant, sans montant.
function totaux(factures) {
  let montant = 0, n = 0, sansMontant = 0;
  factures.forEach((f) => {
    const m = montantFacture(f).montant;
    if (m == null) sansMontant += 1;
    else { montant += m; n += 1; }
  });
  return { montant: n ? arrondi(montant) : null, n, sansMontant, total: factures.length };
}

// Dépenses par mois sur 12 mois, et les mêmes mois un an plus tôt.
// Un mois sans facture, ou dont aucune facture n'a de montant : valeur null.
export function depensesParMois(factures, aujourdhui) {
  const mois = douzeMois(aujourdhui);
  const parMois = new Map();
  let sansDate = 0;
  factures.forEach((f) => {
    if (!ISO.test(String(f.dateDocument || ''))) { sansDate += 1; return; }
    const k = cleMois(f.dateDocument);
    if (!parMois.has(k)) parMois.set(k, []);
    parMois.get(k).push(f);
  });
  const ligne = (cle) => {
    const t = totaux(parMois.get(cle) || []);
    return { cle, ...t, valeur: t.montant };
  };
  const points = mois.map(ligne);
  const precedents = mois.map(k => ligne(moisPlus(k, -12)));
  const somme = (liste) => {
    const avec = liste.filter(p => p.valeur != null);
    return {
      montant: avec.length ? arrondi(avec.reduce((s, p) => s + p.valeur, 0)) : null,
      n: liste.reduce((s, p) => s + p.n, 0),
      sansMontant: liste.reduce((s, p) => s + p.sansMontant, 0),
      moisAvecDonnees: avec.length,
    };
  };
  return { mois, points, precedents, total: somme(points), totalPrecedent: somme(precedents), sansDate };
}

// Série (module Statistiques) : les dépenses de chaque tranche d'une période,
// par la règle de depensesParMois (montant retenu de chaque facture, date de
// facture, null quand aucune facture de la tranche n'a de montant).
//   tranches : [{ debut, fin }] en jours ISO, dans l'ordre, sans recouvrement.
// `factures` : les factures de la tranche, pour les ventilations
// (parFournisseur, parRayon) sur les mêmes pièces.
export function depensesParTranche(factures, tranches) {
  const datees = (factures || []).filter(f => ISO.test(String(f.dateDocument || '')));
  return (tranches || []).map((t) => {
    const dedans = datees.filter(f => f.dateDocument >= t.debut && f.dateDocument <= t.fin);
    const tot = totaux(dedans);
    return { debut: t.debut, fin: t.fin, ...tot, valeur: tot.montant, factures: dedans };
  });
}

// Factures des 12 mois (date de facture dans la fenêtre).
export function facturesDesDouzeMois(factures, aujourdhui) {
  const mois = new Set(douzeMois(aujourdhui));
  return factures.filter(f => ISO.test(String(f.dateDocument || '')) && mois.has(cleMois(f.dateDocument)));
}

// Par fournisseur, regroupé par normalizeName (accents et casse ; une faute
// de frappe reste un fournisseur à part). Libellé : la graphie la plus
// fréquente. Trié par montant décroissant.
export function parFournisseur(factures) {
  const groupes = new Map();
  factures.forEach((f) => {
    const brut = String(f.fournisseurNom || '').trim();
    const cle = normalizeName(brut) || '__sans__';
    if (!groupes.has(cle)) groupes.set(cle, { cle, graphies: new Map(), factures: [] });
    const g = groupes.get(cle);
    g.factures.push(f);
    if (brut) g.graphies.set(brut, (g.graphies.get(brut) || 0) + 1);
  });
  return [...groupes.values()].map((g) => {
    const graphies = [...g.graphies.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { cle: g.cle, label: graphies[0]?.[0] || SANS_FOURNISSEUR, graphies: graphies.map(x => x[0]), ...totaux(g.factures) };
  }).sort((a, b) => (b.montant || 0) - (a.montant || 0) || a.label.localeCompare(b.label));
}

// Par rayon : chaque ligne lue (montantLigne) rangée par le classeur de la
// commande (catalogue de l'établissement, puis mots-clés) sur son libellé
// nettoyé ; « Autres » y signifie « rien reconnu » : affiché « Non classé ».
// Les factures sans aucune ligne chiffrée ne sont pas réparties.
export function parRayon(factures, catalogue = []) {
  const ctx = contexteClassement({ catalogue });
  const rayons = new Map();
  let reparti = 0, nonRepartis = 0, montantNonReparti = null;
  factures.forEach((f) => {
    const lignes = (f.lignes || []).filter(l => nombre(l.montantLigne) != null);
    if (!lignes.length) {
      nonRepartis += 1;
      const m = montantFacture(f).montant;
      if (m != null) montantNonReparti = (montantNonReparti || 0) + m;
      return;
    }
    lignes.forEach((l) => {
      const r = classerProduit(nomDepuisLibelle(l.libelle, l.conditionnement), ctx);
      const nom = r === AUTRES ? NON_CLASSE : r;
      const m = nombre(l.montantLigne);
      if (!rayons.has(nom)) rayons.set(nom, { cle: nom, label: nom, montant: 0, lignes: 0 });
      const x = rayons.get(nom);
      x.montant += m;
      x.lignes += 1;
      reparti += m;
    });
  });
  // Du plus gros poste au plus petit, la part non classée en dernier.
  const liste = [...rayons.values()].map(x => ({ ...x, montant: arrondi(x.montant), nonClasse: x.cle === NON_CLASSE }))
    .sort((a, b) => (a.nonClasse - b.nonClasse) || b.montant - a.montant || a.cle.localeCompare(b.cle));
  return { rayons: liste, reparti: arrondi(reparti), nonRepartis, montantNonReparti: montantNonReparti == null ? null : arrondi(montantNonReparti) };
}

// Prix d'une ligne lue à l'unité de comparaison : montant / quantité totale
// livrée (unité de base de la lecture : g, ml ou pcs), ramené au kilo, au
// litre ou à la pièce par convertPrix (prixResolution.js, la seule conversion
// de prix de l'app). Le colisage n'y entre pas : 6 x 850 g et 12 x 850 g au
// même prix du kilo donnent le même prix. null sans montant, sans quantité
// totale ou dans une autre unité.
const UNITE_COMPARAISON = { g: 'kg', ml: 'L', pcs: 'pcs' };
const LIBELLE_UNITE = { kg: 'kg', L: 'L', pcs: 'pièce' };
function prixBaseLigne(l) {
  const m = nombre(l?.montantLigne);
  const total = nombre(l?.quantiteTotale);
  const unite = UNITE_COMPARAISON[l?.uniteTotale];
  if (m == null || m <= 0 || !total || total <= 0 || !unite) return null;
  const prix = convertPrix(m / total, l.uniteTotale, unite);
  return prix != null && Number.isFinite(prix) && prix > 0 ? { prix, unite: LIBELLE_UNITE[unite], montant: m, quantite: total } : null;
}

// Prix unitaire d'une ligne lue : montant / quantité totale, ramenée au kg,
// au litre ou à la pièce ; sinon par colis. null si rien ne se divise.
function prixLigne(l) {
  const m = nombre(l.montantLigne);
  if (m == null || m <= 0) return null;
  const base = prixBaseLigne(l);
  if (base) return { prix: base.prix, unite: base.unite };
  const colis = nombre(l.quantite);
  if (colis && colis > 0) return { prix: m / colis, unite: 'colis' };
  return null;
}

// Produits achetés et leurs prix datés : le produit rattaché à la main
// (produitNom), sinon le libellé nettoyé ; une unité par série. Trié : les
// produits à plusieurs dates d'abord.
export function prixParProduit(factures) {
  const series = new Map();
  factures.forEach((f) => {
    if (!ISO.test(String(f.dateDocument || ''))) return;
    (f.lignes || []).forEach((l) => {
      if ((l.issues || []).includes('ligne non produit') || l.lien === 'ignore') return;
      const p = prixLigne(l);
      if (!p) return;
      const nom = (l.lien === 'manuel' && l.produitNom) ? l.produitNom : nomDepuisLibelle(l.libelle, l.conditionnement);
      const cle = `${normalizeName(nom)}|${p.unite}`;
      if (!normalizeName(nom)) return;
      if (!series.has(cle)) series.set(cle, { cle, nom, unite: p.unite, points: [] });
      series.get(cle).points.push({ date: f.dateDocument, prix: Math.round(p.prix * 10000) / 10000, fournisseur: f.fournisseurNom || '' });
    });
  });
  return [...series.values()].map((s) => {
    const points = s.points.sort((a, b) => a.date.localeCompare(b.date));
    return { ...s, points, dates: new Set(points.map(x => x.date)).size };
  }).sort((a, b) => b.dates - a.dates || a.nom.localeCompare(b.nom));
}

// ── Hausses de prix fournisseur ──
// Une hausse : un article payé plus cher, à l'unité (kilo, litre, pièce), que
// la fois précédente chez le même fournisseur, d'au moins `seuilPct` pour cent.
//   - pièces lues : factures et bons de livraison, pas les bons de commande
//     (une commande n'est pas un prix payé), ni les pièces exclues à la main,
//     ni celles sans date ou sans fournisseur lu ;
//   - fournisseur : cleFournisseurArticle (« A. Walker AG » = « Walker AG ») ;
//   - article : le numéro d'article du fournisseur quand il est lu (il désigne
//     une référence et son colisage) ; sinon le produit rattaché à la main ou
//     le libellé nettoyé, ET le conditionnement lu : un bidon de 5 L et une
//     bouteille de 1 L n'ont pas le même prix du litre, passer de l'un à
//     l'autre n'est pas une hausse ;
//   - prix : prixBaseLigne, montant / quantité totale ramenés au kilo, au litre
//     ou à la pièce. Deux unités différentes ne se comparent jamais, une ligne
//     sans quantité totale (prix par colis seul) n'entre pas ;
//   - plusieurs lignes du même article sur une pièce : leur prix moyen pondéré ;
//   - « la fois précédente » : la pièce d'avant par date, puis par date
//     d'enregistrement, datée de moins d'un an (ANCIENNETE_PRIX_JOURS) avant
//     la pièce : un prix plus vieux n'est plus le prix du moment ;
// `depuis` (jour ISO) : seules les hausses portées par une pièce datée de ce
// jour ou après sont rendues ; la pièce d'avant peut être plus ancienne.
// Avec cette borne, les pièces datées d'au plus FENETRE_HAUSSES_JOURS +
// ANCIENNETE_PRIX_JOURS jours suffisent à rendre les mêmes hausses que tout
// l'historique (lecture du tableau de bord, haussesTableau.js).
// Rend les hausses, la plus récente d'abord. `cle` identifie la hausse pour
// achats_hausses_vues (pièce, fournisseur, article, unité) ; `reference`,
// `libelle` et `fournisseurId` servent à la relier au catalogue.
export const SEUIL_HAUSSE_DEFAUT = 5;
export const FENETRE_HAUSSES_JOURS = 90;
export const ANCIENNETE_PRIX_JOURS = 365;
const MS_JOUR = 86400000;
const ecartJours = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / MS_JOUR);
// Les pièces lues avant le 24.12.2026 gardent l'ancien libellé en base.
const DOUTES_LECTURE = ['Nous n’avons pas retrouvé le montant sur cette ligne.', 'montant non retrouve sur la ligne'];

const conditionnementNorme = (c) => String(c || '').toLowerCase().replace(/[×*]/g, 'x').replace(/,/g, '.').replace(/\s+/g, '');

function cleArticle(l) {
  const ref = String(l.referenceFourn || '').replace(/\s+/g, '').toUpperCase();
  if (ref.length >= 3) return `ref:${ref}`;
  const nom = (l.lien === 'manuel' && l.produitNom) ? l.produitNom : nomDepuisLibelle(l.libelle, l.conditionnement);
  const n = normalizeName(nom);
  return n ? `nom:${n}|${conditionnementNorme(l.conditionnement)}` : null;
}

export function haussesPrix(docs, { seuilPct = SEUIL_HAUSSE_DEFAUT, depuis = null } = {}) {
  const seuil = Number(seuilPct) > 0 ? Number(seuilPct) : SEUIL_HAUSSE_DEFAUT;
  const series = new Map();
  (docs || []).forEach((d) => {
    if (!d || d.exclu || !ISO.test(String(d.dateDocument || ''))) return;
    if (!estFacture(d) && d.typeDocument !== 'bon_livraison') return;
    const cf = cleFournisseurArticle(d.fournisseurNom);
    if (!cf) return;
    const parCle = new Map();
    (d.lignes || []).forEach((l) => {
      if (!l || (l.issues || []).includes('ligne non produit') || l.lien === 'ignore') return;
      const p = prixBaseLigne(l);
      const art = p && cleArticle(l);
      if (!art) return;
      const cle = `${cf}|${art}|${p.unite}`;
      const e = parCle.get(cle) || { montant: 0, quantite: 0, uniteTotale: l.uniteTotale, ligne: l, doute: false };
      e.montant += p.montant;
      e.quantite += p.quantite;
      if ((l.issues || []).some((i) => DOUTES_LECTURE.includes(i))) e.doute = true;
      parCle.set(cle, e);
    });
    parCle.forEach((e, cle) => {
      const p = prixBaseLigne({ montantLigne: e.montant, quantiteTotale: e.quantite, uniteTotale: e.uniteTotale });
      if (!p) return;
      const l = e.ligne;
      if (!series.has(cle)) series.set(cle, []);
      series.get(cle).push({
        docId: d.id, date: d.dateDocument, cree: String(d.createdAt || ''),
        prix: p.prix, unite: p.unite, montant: e.montant,
        nom: (l.lien === 'manuel' && l.produitNom) ? l.produitNom : nomDepuisLibelle(l.libelle, l.conditionnement),
        fournisseur: String(d.fournisseurNom || '').trim(), fournisseurId: d.fournisseurId || null,
        reference: String(l.referenceFourn || '').trim() || null, libelle: String(l.libelle || '').trim(),
        typeDocument: d.typeDocument || 'facture', numero: String(d.numero || '').trim(),
        doute: e.doute,
      });
    });
  });

  const hausses = [];
  series.forEach((points, cle) => {
    points.sort((a, b) => a.date.localeCompare(b.date) || a.cree.localeCompare(b.cree) || String(a.docId).localeCompare(String(b.docId)));
    for (let i = 1; i < points.length; i += 1) {
      const avant = points[i - 1];
      const p = points[i];
      if (depuis && p.date < depuis) continue;
      if (ecartJours(avant.date, p.date) > ANCIENNETE_PRIX_JOURS) continue;
      const ecartPct = ((p.prix - avant.prix) / avant.prix) * 100;
      if (!(ecartPct >= seuil - 1e-9)) continue;
      // Quantité de la pièce dans l'unité de comparaison : son montant / son prix.
      const quantite = p.montant / p.prix;
      hausses.push({
        cle: `${p.docId}|${cle}`,
        docId: p.docId, nom: p.nom, fournisseur: p.fournisseur, unite: p.unite,
        fournisseurId: p.fournisseurId, reference: p.reference, libelle: p.libelle,
        typeDocument: p.typeDocument, numero: p.numero, doute: p.doute,
        date: p.date, dateAvant: avant.date,
        prixAvant: avant.prix,
        prix: p.prix,
        ecartPct,
        ecartUnite: p.prix - avant.prix,
        // Ce que la pièce a coûté de plus qu'au prix d'avant.
        surcout: arrondi((p.prix - avant.prix) * quantite),
      });
    }
  });
  return hausses.sort((a, b) => b.date.localeCompare(a.date) || b.ecartPct - a.ecartPct || a.nom.localeCompare(b.nom));
}

// Échéancier des factures non réglées, en TTC (le montant à payer, comme
// « Régler les factures ») ; une facture sans TTC est comptée à part.
export const TRANCHES = [
  { id: 'retard', label: 'En retard' },
  { id: 'semaine', label: 'Cette semaine' },
  { id: 'prochaine', label: 'Semaine prochaine' },
  { id: 'mois', label: 'Dans 2 à 4 semaines' },
  { id: 'plus_tard', label: 'Plus tard' },
  { id: 'sans', label: 'Sans échéance' },
];
const jours = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
export function trancheEcheance(f, aujourdhui) {
  if (!ISO.test(String(f.dateEcheance || ''))) return 'sans';
  if (statutPaiement(f, aujourdhui) === 'en_retard') return 'retard';
  // Semaine du lundi au dimanche (jour de Zurich).
  const j = (new Date(`${aujourdhui}T12:00:00Z`).getUTCDay() + 6) % 7;
  const reste = 6 - j;
  const d = jours(aujourdhui, f.dateEcheance);
  if (d <= reste) return 'semaine';
  if (d <= reste + 7) return 'prochaine';
  if (d <= reste + 28) return 'mois';
  return 'plus_tard';
}
export function echeancier(docs, aujourdhui) {
  const aRegler = (docs || []).filter(d => estFacture(d) && !d.regleLe);
  const parTranche = new Map(TRANCHES.map(t => [t.id, { ...t, montant: 0, n: 0, sansTTC: 0, factures: [] }]));
  aRegler.forEach((f) => {
    const t = parTranche.get(trancheEcheance(f, aujourdhui));
    t.factures.push(f);
    const m = nombre(f.totalTTC);
    if (m == null) t.sansTTC += 1;
    else { t.montant += m; t.n += 1; }
  });
  const tranches = [...parTranche.values()].map(t => ({ ...t, montant: t.n ? arrondi(t.montant) : null }));
  return { tranches, aRegler: aRegler.length };
}

// Date de facture antérieure de plus d'un an à son enregistrement : année
// probablement mal lue (4 factures datées 2023 au Rucher, enregistrées en
// octobre 2026). Signalé, jamais corrigé d'office.
export function datesAVerifier(docs) {
  return (docs || []).filter((d) => {
    if (!ISO.test(String(d.dateDocument || '')) || !d.createdAt) return false;
    const enregistre = String(d.createdAt).slice(0, 10);
    return ISO.test(enregistre) && jours(d.dateDocument, enregistre) > 365;
  }).sort((a, b) => String(a.dateDocument).localeCompare(String(b.dateDocument)));
}
