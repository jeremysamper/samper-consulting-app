// ─────────────────────────────────────────────────────────────────────────────
// Notes de frais : règles pures (montant saisi, totaux, tri, mise en forme).
// Testées par regles.test.mjs, sans navigateur ni base.
// ─────────────────────────────────────────────────────────────────────────────

export const STATUT_A_TRAITER = 'a_traiter';
export const STATUT_TRAITE = 'traite';

// Bornes de la base (contrainte CHECK de notes_frais.montant).
export const MONTANT_MAX = 100000;

// Montant tapé au doigt : « 12,50 », « 12.5 », « CHF 1'234.50 », « 1 234,5 ».
// Rend un nombre à deux décimales, ou null s'il n'est pas lisible, nul,
// négatif ou au-dessus du plafond.
export function lireMontant(saisie) {
  if (saisie == null) return null;
  const brut = String(saisie)
    .replace(/chf/gi, '')
    .replace(/[\s'\u00a0\u202f]/g, '')
    .replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(brut)) return null;
  const n = Math.round(Number(brut) * 100) / 100;
  if (!Number.isFinite(n) || n <= 0 || n > MONTANT_MAX) return null;
  return n;
}

// Montant affiché à la suisse : 1'234.50.
export function chf(n) {
  const v = Number(n) || 0;
  const [ent, dec] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, '\'')}.${dec}`;
}

// Somme en centimes : pas d'erreur d'arrondi sur des dizaines de tickets.
export function total(notes) {
  const centimes = (notes || []).reduce((s, n) => s + Math.round((Number(n?.montant) || 0) * 100), 0);
  return centimes / 100;
}

// Les deux sections de l'écran, chacune avec son total et son nombre.
// À traiter : la plus ancienne en tête (elle attend depuis le plus
// longtemps). Traitées : la dernière traitée en tête.
export function sections(notes) {
  const liste = notes || [];
  const aTraiter = liste
    .filter((n) => n.statut !== STATUT_TRAITE)
    .sort((a, b) => cle(a.dateTicket, a.creeLe).localeCompare(cle(b.dateTicket, b.creeLe)));
  const traitees = liste
    .filter((n) => n.statut === STATUT_TRAITE)
    .sort((a, b) => String(b.traiteLe || b.modifieLe || '').localeCompare(String(a.traiteLe || a.modifieLe || '')));
  return {
    aTraiter: { notes: aTraiter, total: total(aTraiter), nombre: aTraiter.length },
    traitees: { notes: traitees, total: total(traitees), nombre: traitees.length },
  };
}

function cle(date, instant) {
  return `${date || ''}|${instant || ''}`;
}

// « 12.12.2026 » depuis « 2026-12-12 ».
export function dateSuisse(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

// Ce que la personne peut faire d'une note : la direction (droit « gérer »)
// tout ; l'auteur corrige et retire sa note tant qu'elle est à traiter. Même
// règle que les politiques de notes_frais (migration 20261218_notes_de_frais).
export function droitsSurNote(note, { userId, gere }) {
  const sienne = Boolean(note && userId && note.creePar === userId);
  const ouverte = note?.statut !== STATUT_TRAITE;
  const modifier = Boolean(gere || (sienne && ouverte));
  return { modifier, supprimer: modifier, traiter: Boolean(gere) };
}
