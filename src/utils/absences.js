// ═══════════════════════════════════════════════════════════════════════════
// Absences de l'équipe : motifs et lecture « qui est absent tel jour ».
//
// Source unique pour le Planning (saisie, grille) et le tableau de bord. Les ids
// sont ceux de la contrainte CHECK des migrations 20260929 et 20261030 : en
// ajouter un ici sans toucher à la base ferait échouer l'enregistrement.
//
// « Absence » couvre volontairement maladie, accident ou raison personnelle sans
// la nommer. C'est le seul motif qui ne crédite pas d'heures au solde
// (soldesHeures.js).
//
// Motif confidentiel (P0-B-03, migrations 20261203_absences_motifs_*) : le
// motif réel vit dans la table absences_motifs, lue par la personne concernée
// et par le droit absences_motifs (« Voir les motifs des absences »).
// absences.motif ne porte plus que la valeur neutre 'absence' : le front ne la
// lit jamais et ne calcule rien dessus. Un motif non communiqué vaut null :
// l'écran dit « Absent », un solde n'est pas calculé (soldesHeures.js).
// ═══════════════════════════════════════════════════════════════════════════

import { parseLocalDate } from './dateHelpers.js';

export const MOTIFS_ABSENCE = [
  { id: 'conge',     label: 'Congé',     etat: 'en congé',     fond: 'var(--info-bg)',    texte: 'var(--info-text)',    bordure: 'var(--info-bd)' },
  { id: 'vacances',  label: 'Vacances',  etat: 'en vacances',  fond: 'var(--success-bg)', texte: 'var(--success-text)', bordure: 'var(--success-bd)' },
  { id: 'ferie',     label: 'Jour férié', etat: 'jour férié',  fond: 'var(--warning-bg)', texte: 'var(--warning-text)', bordure: 'var(--warning-bd)' },
  { id: 'formation', label: 'Formation', etat: 'en formation', fond: 'var(--accent-light)', texte: 'var(--accent)',    bordure: 'var(--accent-bd)' },
  { id: 'absence',   label: 'Absence',   etat: 'absence',       fond: 'var(--surface2)',   texte: 'var(--text2)',        bordure: 'var(--border2)' },
];

const PAR_ID = MOTIFS_ABSENCE.reduce((acc, m) => { acc[m.id] = m; return acc; }, {});

// Ce que montrent les vues de l'équipe (grille, tableau de bord, exports du
// planning) : la personne est absente, sans dire pourquoi ni le laisser
// deviner par une couleur.
export const MOTIF_RESERVE = { id: null, label: 'Absent', etat: 'absent', fond: 'var(--surface2)', texte: 'var(--text2)', bordure: 'var(--border2)' };
export const metaMotif = (id) => (id == null ? MOTIF_RESERVE : PAR_ID[id] || PAR_ID.absence);

// Colonnes lues dans absences : jamais motif (valeur neutre), jamais '*'.
export const COLONNES_ABSENCES = 'id, etablissement_id, user_id, date_debut, date_fin, statut, created_by, created_at, updated_at';
// Le motif confidentiel, par la relation absences_motifs (même RLS que la
// table : la personne concernée ou le droit). Une ligne sans motif lisible
// arrive avec absences_motifs à null.
export const COLONNES_ABSENCES_MOTIFS = `${COLONNES_ABSENCES}, absences_motifs(motif)`;
// Relation absente (Expand pas encore appliqué) : PostgREST rend PGRST200 ;
// on relit alors sans motif (« Absent » partout, aucun solde calculé).
export const RELATION_MOTIFS_ABSENTE = new Set(['PGRST200']);

function motifConfidentiel(row) {
  const rel = Array.isArray(row?.absences_motifs) ? row.absences_motifs[0] : row?.absences_motifs;
  const m = rel?.motif;
  return PAR_ID[m] ? m : null;
}

// Statut d'une ligne (migration 20261122) : 'demande' (posée par l'employé,
// en attente), 'acceptee' (une absence), 'refusee'. Une ligne sans statut,
// lue avant la migration, est une absence acceptée. Seules les absences
// acceptées comptent partout (grille, tableau de bord, soldes, exports,
// statistiques) : les lecteurs filtrent par estAcceptee.
export const STATUTS_ABSENCE = ['demande', 'acceptee', 'refusee'];
export const estAcceptee = (a) => Boolean(a) && (a.statut || 'acceptee') === 'acceptee';
export const estDemande = (a) => Boolean(a) && a.statut === 'demande';

// motif : celui de absences_motifs, ou celui que l'écran vient d'écrire
// (options.motif) ; null sinon. row.motif n'est jamais lu.
export function mapAbsenceFromDB(row, options = {}) {
  if (!row) return null;
  const motif = options.motif !== undefined ? options.motif : motifConfidentiel(row);
  return {
    id: row.id,
    etablissementId: row.etablissement_id,
    userId: row.user_id,
    motif: PAR_ID[motif] ? motif : null,
    dateDebut: row.date_debut,
    dateFin: row.date_fin,
    statut: STATUTS_ABSENCE.includes(row.statut) ? row.statut : 'acceptee',
    createdBy: row.created_by || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

// Vue de l'équipe d'une absence : sans motif.
export const sansMotif = (a) => (a && a.motif != null ? { ...a, motif: null } : a);

// L'absence couvre-t-elle ce jour ? (dates ISO, bornes incluses)
export const couvre = (a, dateISO) => Boolean(a && dateISO && a.dateDebut <= dateISO && a.dateFin >= dateISO);

// Ces deux lectures ne voient que les absences acceptées : une demande en
// attente ou refusée n'est pas une absence.
export const absencesDuJour = (absences, dateISO) => (absences || []).filter((a) => estAcceptee(a) && couvre(a, dateISO));

export const absenceDe = (absences, userId, dateISO) =>
  (absences || []).find((a) => a.userId === userId && estAcceptee(a) && couvre(a, dateISO)) || null;

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// « 4 octobre », « 1er mai »
export function jourMois(dateISO) {
  const d = parseLocalDate(dateISO);
  if (!d) return '';
  const jour = d.getDate();
  return `${jour === 1 ? '1er' : jour} ${MOIS[d.getMonth()]}`;
}

// Période lisible : « le 4 octobre », « du 4 au 12 octobre », « du 28 septembre au 3 octobre »
export function periodeAbsence(a) {
  if (!a) return '';
  if (a.dateDebut === a.dateFin) return `le ${jourMois(a.dateDebut)}`;
  const d = parseLocalDate(a.dateDebut);
  const f = parseLocalDate(a.dateFin);
  if (d && f && d.getMonth() === f.getMonth() && d.getFullYear() === f.getFullYear()) {
    return `du ${d.getDate() === 1 ? '1er' : d.getDate()} au ${jourMois(a.dateFin)}`;
  }
  return `du ${jourMois(a.dateDebut)} au ${jourMois(a.dateFin)}`;
}

// Ce qu'il reste de l'absence vue depuis un jour : « jusqu'au 4 octobre »,
// « aujourd'hui seulement », ou la période complète si elle n'a pas commencé.
export function resteAbsence(a, aujourdhuiISO) {
  if (!a) return '';
  if (a.dateDebut > aujourdhuiISO) return periodeAbsence(a);
  if (a.dateFin === aujourdhuiISO) return "aujourd'hui";
  return `jusqu'au ${jourMois(a.dateFin)}`;
}
