// ─────────────────────────────────────────────────────────────────────────────
// Ventes de la Comptabilité, sans React ni DOM (testé par node --test,
// ventesCompta.test.mjs).
//
// Trois sources, par jour (règle D9 de la spec) :
//   - la saisie à la main du jour (ventes_jour, TVA comprise, par taux) : elle
//     corrige la caisse, elle la remplace donc pour ce jour ;
//     une ligne écrite par la clôture de la caisse native (source 'caisse',
//     caisse v8) tient la même place : le jour est dit « caisse » tant
//     qu'aucune de ses lignes n'est une saisie, et dès qu'une saisie existe
//     pour ce jour, c'est elle qui garde la main ;
//   - sinon la caisse (pos_sales) : la caisse ne distingue pas l'emporter, son
//     montant est compté à 8,1 % (dit à l'écran) ;
//   - plus les lignes de note de séjour de l'hôtel, par taux de la ligne, hors
//     encaissements et hors taxes de séjour et d'hébergement (perçues pour la
//     commune). Une remise, négative, diminue le jour. Une nuitée ou une
//     remise saisie à la main n'a pas de taux (SejourNote n'en pose un qu'aux
//     extras) : elle prend le taux d'hébergement des nuitées du même jour (le
//     plus fréquent), sinon celui des nuitées lues, sinon 3,8 %.
// Montants saisis TVA comprise (le ticket Z du soir) ; le compte de résultat
// est hors TVA. Le hors TVA d'un taux se calcule sur le total TTC du taux sur
// la période, arrondi au centime une fois (D8), comme un décompte.
// ─────────────────────────────────────────────────────────────────────────────

import { round2 } from '../inventaire/tvaAchats.js';
import { zurichLundi } from '../../utils/zurichTime.js';
import { listeJours, ajouterJours, nbJours } from './periodesCompta.js';

// Taux proposés à la saisie du chiffre du jour, dans l'ordre de l'écran.
export const TAUX_VENTES = [
  { cle: '8.1', taux: 8.1, label: 'Sur place (8,1 %)' },
  { cle: '2.6', taux: 2.6, label: 'À l\'emporter (2,6 %)' },
  { cle: '3.8', taux: 3.8, label: 'Hébergement (3,8 %)' },
];
export const TAUX_CAISSE = 8.1;
export const TAUX_HEBERGEMENT = 3.8;
const NOTES_EXCLUES = new Set(['paiement', 'taxe_sejour', 'taxe_hebergement']);
// Lignes de note qui suivent le taux d'hébergement quand elles n'en ont pas.
const NOTES_HEBERGEMENT = new Set(['nuitee', 'remise']);
const ORDRE_TAUX = TAUX_VENTES.map(t => t.taux);

const nombre = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
// Clé d'un taux : '8.1', '2.6', '3.8', '0'.
export const cleTaux = (t) => String(nombre(t) ?? 0);

// Taux d'hébergement d'un jour : le plus fréquent des nuitées qui ont un taux
// ce jour-là, sinon sur toutes les nuitées lues, sinon 3,8 %.
function tauxHebergementParJour(notes) {
  const plusFrequent = (lignes) => {
    const n = new Map();
    lignes.forEach((l) => { const t = nombre(l.tvaTaux); n.set(t, (n.get(t) || 0) + 1); });
    return [...n.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
  };
  const nuitees = notes.filter(l => l.type === 'nuitee' && nombre(l.tvaTaux) != null);
  const general = plusFrequent(nuitees) ?? TAUX_HEBERGEMENT;
  return (j) => plusFrequent(nuitees.filter(l => l.jour === j)) ?? general;
}

// Une ligne par jour qui a au moins une source, triée par jour.
//   manuel : [{ jour, taux, montantTtc, source }]   (ventes_jour)
//   pos    : [{ jour, montantTtc }]         (pos_sales, revenue_cts / 100)
//   notes  : [{ jour, type, montant, tvaTaux, origine }]  (sejour_lignes)
//            une ligne d'origine « caisse… » (lot 05 du panel) est écartée : le
//            repas porté sur la chambre est déjà dans les ventes de la Caisse.
// → [{ jour, source: 'manuel' | 'caisse' | 'pos' | null, parTaux: { cle: ttc }, ttc,
//      posTtc (null sans caisse ce jour), notesTtc, avecNotes }]
export function ventesParJour({ manuel = [], pos = [], notes = [], debut = null, fin = null } = {}) {
  const dans = (j) => typeof j === 'string' && (!debut || j >= debut) && (!fin || j <= fin);
  const jours = new Map();
  const jour = (j) => {
    if (!jours.has(j)) jours.set(j, { jour: j, manuel: null, saisi: false, pos: null, notes: null });
    return jours.get(j);
  };
  (manuel || []).forEach((v) => {
    const m = nombre(v.montantTtc);
    if (!dans(v.jour) || m == null) return;
    const x = jour(v.jour);
    x.manuel = x.manuel || {};
    const k = cleTaux(v.taux);
    x.manuel[k] = (x.manuel[k] || 0) + m;
    if (v.source !== 'caisse') x.saisi = true;
  });
  (pos || []).forEach((v) => {
    const m = nombre(v.montantTtc);
    if (!dans(v.jour) || m == null) return;
    const x = jour(v.jour);
    x.pos = (x.pos || 0) + m;
  });
  const notesRetenues = (notes || []).filter(l => dans(l.jour) && nombre(l.montant) != null && !NOTES_EXCLUES.has(l.type)
    && !String(l.origine || '').startsWith('caisse'));
  const tauxHebergement = tauxHebergementParJour(notesRetenues);
  notesRetenues.forEach((l) => {
    const x = jour(l.jour);
    x.notes = x.notes || {};
    const taux = nombre(l.tvaTaux) == null && NOTES_HEBERGEMENT.has(l.type) ? tauxHebergement(l.jour) : l.tvaTaux;
    const k = cleTaux(taux);
    x.notes[k] = (x.notes[k] || 0) + nombre(l.montant);
  });

  return [...jours.values()].sort((a, b) => a.jour.localeCompare(b.jour)).map((x) => {
    const parTaux = {};
    const ajouter = (k, v) => { parTaux[k] = (parTaux[k] || 0) + v; };
    let source = null;
    if (x.manuel) { source = x.saisi ? 'manuel' : 'caisse'; Object.entries(x.manuel).forEach(([k, v]) => ajouter(k, v)); }
    else if (x.pos != null) { source = 'pos'; ajouter(cleTaux(TAUX_CAISSE), x.pos); }
    let notesTtc = 0;
    if (x.notes) Object.entries(x.notes).forEach(([k, v]) => { ajouter(k, v); notesTtc += v; });
    Object.keys(parTaux).forEach((k) => { parTaux[k] = round2(parTaux[k]); });
    return {
      jour: x.jour,
      source,
      parTaux,
      ttc: round2(Object.values(parTaux).reduce((s, v) => s + v, 0)),
      posTtc: x.pos == null ? null : round2(x.pos),
      notesTtc: round2(notesTtc),
      avecNotes: !!x.notes,
    };
  });
}

const rangTaux = (t) => {
  const i = ORDRE_TAUX.indexOf(t);
  return i === -1 ? ORDRE_TAUX.length : i;
};

// Totaux d'une période : TTC, hors TVA et TVA, par taux et en tout.
// Sans aucun jour connu : ttc, ht et tva valent null (affichés « n/a »).
export function totauxVentes(parJour) {
  const parTaux = new Map();
  const jours = { manuel: 0, pos: 0, notes: 0, caisse: 0 };
  let notesTtc = 0;
  (parJour || []).forEach((j) => {
    if (j.source === 'manuel') jours.manuel += 1;
    if (j.source === 'pos') jours.pos += 1;
    if (j.source === 'caisse') jours.caisse += 1;
    if (j.avecNotes) { jours.notes += 1; notesTtc += j.notesTtc || 0; }
    Object.entries(j.parTaux || {}).forEach(([k, v]) => parTaux.set(k, (parTaux.get(k) || 0) + v));
  });
  const lignes = [...parTaux.entries()].map(([k, brut]) => {
    const taux = Number(k);
    const ttc = round2(brut);
    const ht = round2(ttc / (1 + taux / 100));
    return { taux, ttc, ht, tva: round2(ttc - ht) };
  }).sort((a, b) => rangTaux(a.taux) - rangTaux(b.taux) || b.taux - a.taux);
  const connu = jours.manuel + jours.pos + jours.notes + jours.caisse > 0;
  const somme = (k) => round2(lignes.reduce((s, l) => s + l[k], 0));
  return {
    ttc: connu ? somme('ttc') : null,
    ht: connu ? somme('ht') : null,
    tva: connu ? somme('tva') : null,
    parTaux: lignes,
    jours,
    notesTtc: round2(notesTtc),
  };
}

// Jours attendus et jours manquants d'une période. Un jour est « ouvert »
// quand il a au moins un horaire au planning ; s'il n'y a aucun horaire sur le
// mois, tous les jours du mois comptent. Jusqu'à hier seulement : aujourd'hui ne
// compte que s'il est déjà saisi (la journée n'est pas finie). Un jour fermé
// qui a un chiffre compte quand même.
// Seule une saisie ou la caisse couvre un jour (D9), sauf `notesCouvrent` :
// un hôtel sans saisie ni caisse (pas de restaurant suivi), dont les notes de
// séjour sont tout le chiffre d'affaires ; un jour qui a des notes est alors
// couvert.
//   → { avec, attendus, manquants: [jour ISO] }
export function couvertureVentes({ parJour, joursOuverts, debut, finEffective, aujourdhui, notesCouvrent = false }) {
  const fin = finEffective && finEffective < aujourdhui ? finEffective : aujourdhui;
  const jours = listeJours(debut, fin);
  const ouverts = joursOuverts instanceof Set ? joursOuverts : new Set(joursOuverts || []);
  // Mois sans aucun horaire (planning pas encore tenu, ou pas lu) : tous ses
  // jours comptent, sinon un trimestre dont seul le dernier mois a des
  // horaires paraîtrait fermé deux mois sur trois.
  const moisAvecHoraires = new Set([...ouverts].map(j => String(j).slice(0, 7)));
  const avecChiffre = new Set((parJour || []).filter(j => j.source || (notesCouvrent && j.avecNotes)).map(j => j.jour));
  let avec = 0, attendus = 0;
  const manquants = [];
  jours.forEach((j) => {
    const aChiffre = avecChiffre.has(j);
    if (j === aujourdhui) {
      if (aChiffre) { avec += 1; attendus += 1; }
      return;
    }
    const ouvert = !moisAvecHoraires.has(j.slice(0, 7)) || ouverts.has(j);
    if (!ouvert && !aChiffre) return;
    attendus += 1;
    if (aChiffre) avec += 1;
    else manquants.push(j);
  });
  return { avec, attendus, manquants };
}

// Les jours ouverts passés d'une période qui n'ont aucun chiffre d'affaires.
export function joursSansChiffre(args) {
  return couvertureVentes(args).manquants;
}

// Résumé d'une période pour la synthèse : totaux plus couverture.
export function resumeVentes({ parJour, joursOuverts, debut, finEffective, aujourdhui, notesCouvrent = false }) {
  return { ...totauxVentes(parJour), ...couvertureVentes({ parJour, joursOuverts, debut, finEffective, aujourdhui, notesCouvrent }) };
}

// Les notes de séjour couvrent un jour (couvertureVentes) quand l'hébergement
// est actif et qu'aucune saisie ni caisse n'existe dans les jours lus.
export function notesCouvrentJours(parJour, hebergement) {
  return !!hebergement && !(parJour || []).some(j => j.source);
}

// Hors TVA d'un jour, à partir de ses montants par taux.
const htDuJour = (j) => Object.entries(j.parTaux || {}).reduce((s, [k, ttc]) => s + ttc / (1 + Number(k) / 100), 0);

// Les barres de l'accueil : le chiffre d'affaires hors TVA d'une période,
// découpé pour tenir en trois à sept barres. Par semaine jusqu'à 45 jours (un
// mois), par mois jusqu'à 135 (un trimestre), par trimestre au-delà (une
// année). La première tranche commence avec la période, une tranche à venir
// n'est pas rendue, une tranche sans aucun jour connu vaut null.
//   rend [{ debut, fin, genre: 'semaine' | 'mois' | 'trimestre', ht }]
export function tranchesVentes(parJour, periode, aujourdhui) {
  if (!periode) return [];
  const n = nbJours(periode.debut, periode.fin);
  const genre = n <= 45 ? 'semaine' : n <= 135 ? 'mois' : 'trimestre';
  const pas = genre === 'trimestre' ? 3 : 1;
  const suivante = (d) => (genre === 'semaine'
    ? ajouterJours(zurichLundi(d), 7)
    : new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1 + pas, 1)).toISOString().slice(0, 10));
  const connus = (parJour || []).filter(j => j.source || j.avecNotes);
  const tranches = [];
  for (let debut = periode.debut; debut <= periode.fin && debut <= aujourdhui; debut = suivante(debut)) {
    const dernier = ajouterJours(suivante(debut), -1);
    const fin = dernier > periode.fin ? periode.fin : dernier;
    const jours = connus.filter(j => j.jour >= debut && j.jour <= fin);
    tranches.push({ debut, fin, genre, ht: jours.length ? round2(jours.reduce((s, j) => s + htDuJour(j), 0)) : null });
  }
  return tranches;
}

// Les n derniers jours jusqu'à aujourd'hui, le plus récent d'abord
// (écran Chiffre du jour).
export function derniersJours(aujourdhui, n = 14) {
  return Array.from({ length: n }, (_, i) => ajouterJours(aujourdhui, -i));
}
