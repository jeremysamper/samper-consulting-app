// ─────────────────────────────────────────────────────────────────────────────
// Geste du pointage depuis un compte (lot D de l'audit du planning,
// 16.12.2026) : la carte « Mon service du jour » du tableau de bord et le pointage
// du module Planning lisent la même règle. La borne garde son système.
// Pur, testé par gestePointage.test.mjs.
//
// Le geste principal du jour :
//   - un horaire ouvert (arrivée pointée, départ non pointé) : son départ ;
//     s'il y en a plusieurs, celui du dernier, les autres gardent un geste
//     secondaire pour pointer leur départ ;
//   - bascule : un horaire ouvert et un horaire suivant le même jour, sans
//     arrivée. Le geste principal devient l'arrivée de l'horaire suivant à la
//     plus tôt de ces deux heures : la fin prévue de l'horaire ouvert plus
//     30 minutes, le début prévu de l'horaire suivant moins 30 minutes ;
//     jamais avant la fin prévue de l'horaire ouvert. L'horaire ouvert garde
//     un geste secondaire pour pointer son départ, et un départ pointé tard
//     tombe sous la règle du pointage à vérifier (pointageRegles.js) ;
//   - sinon l'arrivée du premier horaire sans arrivée ;
//   - sinon aucun : l'arrivée hors planning, offerte par l'écran.
// Chaque pointage demande une confirmation (19.12.2026, textesConfirmation).
// Elle porte un rappel dans deux cas :
//   - un départ moins de 10 minutes après l'arrivée du même horaire ;
//   - une arrivée hors planning moins de 10 minutes après le dernier départ
//     pointé du jour (un départ clos d'office n'a pas été pointé).
// Rien ne part avant la réponse : ni appel, ni affichage optimiste.
// Les heures sont celles que l'appareil connaît (heure de Zurich, horaires du
// jour tels qu'ils sont à l'écran) : hors ligne, la même règle joue.
// ─────────────────────────────────────────────────────────────────────────────

import { ecartCadran } from './pointageRegles.js';

export const MARGE_BASCULE_MIN = 30;
export const DELAI_CONFIRMATION_MIN = 10;

const enMinutes = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const hhmm = (t) => String(t ?? '').slice(0, 5);
const parDebut = (a, b) => (a.debut || '').localeCompare(b.debut || '');

// Heure du jour (minutes) où le geste principal passe de l'horaire ouvert à
// l'horaire suivant ; null si une heure prévue manque.
export function heureBascule(ouvert, suivant) {
  const debut = enMinutes(ouvert?.debut);
  let fin = enMinutes(ouvert?.fin);
  const debutSuivant = enMinutes(suivant?.debut);
  if (fin == null || debutSuivant == null) return null;
  if (debut != null && fin < debut) fin += 1440;
  return Math.max(fin, Math.min(fin + MARGE_BASCULE_MIN, debutSuivant - MARGE_BASCULE_MIN));
}

// Geste du jour d'une personne (ses horaires du jour, maintenant en minutes) :
//   { principal: { shift, action: 'arrivee' | 'depart' } | null,
//     precedents: [horaires ouverts dont le départ reste un geste secondaire] }
// Sans `maintenant`, la bascule n'a pas lieu.
export function gesteDuJour(shifts, maintenant = null) {
  const tri = [...(shifts || [])].filter(Boolean).sort(parDebut);
  const ouverts = tri.filter((s) => s.pointageDebut && !s.pointageFin);
  const dernier = ouverts[ouverts.length - 1] || null;
  if (dernier) {
    const suivant = tri.find((s) => !s.pointageDebut && (s.debut || '') > (dernier.debut || '')) || null;
    const t = suivant ? heureBascule(dernier, suivant) : null;
    if (t != null && maintenant != null && maintenant >= t) {
      return { principal: { shift: suivant, action: 'arrivee' }, precedents: ouverts };
    }
    return { principal: { shift: dernier, action: 'depart' }, precedents: ouverts.slice(0, -1) };
  }
  const prochain = tri.find((s) => !s.pointageDebut) || null;
  return { principal: prochain ? { shift: prochain, action: 'arrivee' } : null, precedents: [] };
}

// Confirmation demandée avant un départ : { type: 'depart', heure } quand
// l'arrivée du même horaire date de moins de 10 minutes, sinon null.
export function confirmationDepart(shift, maintenant) {
  const arrivee = enMinutes(shift?.pointageDebut);
  if (arrivee == null || maintenant == null) return null;
  return ecartCadran(maintenant, arrivee) < DELAI_CONFIRMATION_MIN ? { type: 'depart', heure: hhmm(shift.pointageDebut) } : null;
}

// Confirmation demandée avant une arrivée hors planning :
// { type: 'horsPlanning', heure } quand un départ pointé du jour date de moins
// de 10 minutes (le plus proche), sinon null.
export function confirmationHorsPlanning(shifts, maintenant) {
  if (maintenant == null) return null;
  let proche = null;
  for (const s of shifts || []) {
    if (!s?.pointageFin || s.pointageFinAuto === true) continue;
    const depart = enMinutes(s.pointageFin);
    if (depart == null) continue;
    const ecart = ecartCadran(maintenant, depart);
    if (ecart < DELAI_CONFIRMATION_MIN && (!proche || ecart < proche.ecart)) proche = { ecart, heure: hhmm(s.pointageFin) };
  }
  return proche ? { type: 'horsPlanning', heure: proche.heure } : null;
}

// La confirmation qu'un geste demande, ou null :
//   geste : { action: 'arrivee' | 'depart' | 'horsPlanning', shift }
//   shifts : les horaires du jour de la personne.
export function confirmationAvant(geste, shifts, maintenant) {
  if (geste?.action === 'depart') return confirmationDepart(geste.shift, maintenant);
  if (geste?.action === 'horsPlanning') return confirmationHorsPlanning(shifts, maintenant);
  return null;
}

// Textes de la fenêtre qui précède chaque pointage (ConfirmationPointage.jsx),
// ou null pour un type inconnu :
//   type : 'arrivee', 'depart' ou 'horsPlanning' ;
//   pourMoi : la personne pointe pour elle-même (sinon la direction pointe
//     pour quelqu'un d'autre, dont la fenêtre affiche le nom) ;
//   rappel : ce que rend confirmationDepart ou confirmationHorsPlanning.
// L'heure enregistrée n'y figure pas : la base la pose à l'envoi.
export function textesConfirmation({ type, pourMoi = true, rappel = null } = {}) {
  const depart = type === 'depart';
  if (!depart && type !== 'arrivee' && type !== 'horsPlanning') return null;
  let phrase;
  if (!pourMoi) phrase = depart ? 'Vous allez pointer le départ de cette personne.' : "Vous allez pointer l’arrivée de cette personne.";
  else if (type === 'horsPlanning') phrase = 'Vous allez pointer une arrivée hors planning. Elle sera ajoutée au planning du jour.';
  else phrase = depart ? 'Vous allez pointer votre départ.' : 'Vous allez pointer votre arrivée.';
  let texteRappel = null;
  if (rappel?.heure && rappel.type === 'depart') texteRappel = 'Vous avez pointé votre arrivée à';
  if (rappel?.heure && rappel.type === 'horsPlanning') texteRappel = 'Vous avez pointé votre départ à';
  return {
    titre: pourMoi
      ? (depart ? 'Voulez-vous pointer votre départ ?' : 'Voulez-vous pointer votre arrivée ?')
      : (depart ? 'Voulez-vous pointer le départ de cette personne ?' : "Voulez-vous pointer l’arrivée de cette personne ?"),
    phrase,
    rappel: texteRappel,
    heure: "L’heure enregistrée sera celle de votre confirmation.",
    oui: pourMoi
      ? (depart ? 'Pointer mon départ' : 'Pointer mon arrivée')
      : (depart ? 'Pointer son départ' : 'Pointer son arrivée'),
  };
}
