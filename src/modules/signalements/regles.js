import { zurichDateHeure } from '../../utils/zurichTime.js';

// ─────────────────────────────────────────────────────────────────────────────
// Bugs et idées : règles pures (genres, états, tri, contexte de l'appareil).
// Testées par regles.test.mjs, sans navigateur ni base. Les identifiants sont
// ceux des contraintes de la table signalements (20261224_signalements).
// ─────────────────────────────────────────────────────────────────────────────

export const GENRES = [
  { id: 'bug', label: 'Bug', exemple: "Ex. Le total de la table ne change pas quand j'ajoute un café." },
  { id: 'gene', label: 'Gêne', exemple: 'Ex. Il faut trop de touches pour noter une perte.' },
  { id: 'idee', label: 'Idée ou manque', exemple: 'Ex. Un bouton pour échanger un service avec un collègue.' },
  { id: 'autre', label: 'Autre', exemple: 'Votre message' },
];

export const STATUT_NOUVEAU = 'nouveau';
export const STATUTS = [
  { id: STATUT_NOUVEAU, label: 'À traiter', ton: 'warning' },
  { id: 'en_cours', label: 'En cours', ton: 'info' },
  { id: 'fait', label: 'Fait', ton: 'success' },
  { id: 'sans_suite', label: 'Sans suite', ton: 'neutre' },
];

// Bornes de la base (contraintes CHECK de signalements.message et reponse).
export const MESSAGE_MIN = 3;
export const MESSAGE_MAX = 4000;

export const libelleGenre = (id) => (GENRES.find((g) => g.id === id) || GENRES[GENRES.length - 1]).label;

// L'état tel que le lit la personne : son envoi pas encore lu est « Envoyé »,
// le même est « À traiter » chez le consultant.
export function etatDe(signalement, { consultant = false } = {}) {
  const statut = STATUTS.find((s) => s.id === signalement?.statut) || STATUTS[0];
  if (statut.id === STATUT_NOUVEAU && !consultant) return { label: 'Envoyé', ton: 'neutre' };
  return { label: statut.label, ton: statut.ton };
}

// « Bloque le travail » ne se dit que d'un bug ou d'une gêne.
export const peutBloquer = (genre) => genre === 'bug' || genre === 'gene';

// Écrans proposés : ceux que la personne ouvre, puis les réglages ; en tête,
// l'application entière (valeur vide).
export const TOUT = { id: '', label: "Toute l'application" };
export function optionsEcran(modules, getLabel = (_id, label) => label) {
  return [TOUT, ...(modules || []).map((m) => ({ id: m.id, label: getLabel(m.id, m.label) })), { id: 'compte', label: 'Réglages' }];
}

// Page d'où vient la personne, si elle est dans la liste. Une page rattachée
// (pointage) prend son module.
const PAGE_DU_MENU = { pointage: 'planning', recettes: 'cartes' };
export function ecranDepart(page, options) {
  const id = PAGE_DU_MENU[page] || page || '';
  return options.some((o) => o.id === id) ? id : '';
}

// Ce que l'appareil sait dire sans rien demander. Aucun nom, aucune adresse.
export function contexteAppareil({ mode = null, langue = null, fenetre = globalThis } = {}) {
  const nav = fenetre.navigator || {};
  return {
    mode,
    largeur: Math.round(fenetre.innerWidth || 0) || null,
    hauteur: Math.round(fenetre.innerHeight || 0) || null,
    installee: Boolean(fenetre.matchMedia?.('(display-mode: standalone)')?.matches || nav.standalone),
    langue,
    navigateur: String(nav.userAgent || '').slice(0, 300) || null,
  };
}

const MODES = { ordinateur: 'Ordinateur', tablette: 'Tablette', telephone: 'Téléphone' };
export const libelleAppareil = (contexte) => MODES[contexte?.mode] || null;
export const tailleEcran = (contexte) => (contexte?.largeur && contexte?.hauteur ? `${contexte.largeur} × ${contexte.hauteur}` : null);

export const dateDe = (iso) => (iso ? zurichDateHeure(iso).date : '');
export const dateHeureDe = (iso) => { const d = iso ? zurichDateHeure(iso) : null; return d ? `${d.date}, ${d.heure}` : ''; };

const instant = (iso) => (iso ? new Date(iso).getTime() : 0);
const recent = (a, b) => instant(b) - instant(a);

// Chez l'équipe : ce qui a bougé en dernier d'abord, une réponse reçue remonte.
export function triEquipe(liste) {
  return [...liste].sort((a, b) => recent(a.traiteLe || a.creeLe, b.traiteLe || b.creeLe));
}

// Chez le consultant : à traiter (ce qui bloque d'abord, puis le plus ancien),
// en cours, traités.
export function sectionsConsultant(liste) {
  return {
    aTraiter: liste.filter((s) => s.statut === STATUT_NOUVEAU)
      .sort((a, b) => Number(b.bloquant) - Number(a.bloquant) || recent(b.creeLe, a.creeLe)),
    enCours: liste.filter((s) => s.statut === 'en_cours').sort((a, b) => recent(a.traiteLe, b.traiteLe)),
    traites: liste.filter((s) => s.statut === 'fait' || s.statut === 'sans_suite').sort((a, b) => recent(a.traiteLe, b.traiteLe)),
  };
}

// Dernière réponse ou dernier changement d'état reçu : l'heure du serveur, celle
// que l'on garde comme « vue ». L'horloge de l'appareil n'entre pas en compte.
export function dernierRetour(liste) {
  return liste.reduce((max, s) => (instant(s.traiteLe) > instant(max) ? s.traiteLe : max), null);
}

export function retoursNonVus(dates, vuLe) {
  return dates.filter((d) => instant(d) > instant(vuLe)).length;
}
