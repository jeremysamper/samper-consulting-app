// ─────────────────────────────────────────────────────────────────────────────
// Modèles d'horaires du Planning : ce qu'on pose en un geste sur une case.
//
// Un modèle porte un ou plusieurs segments. « Coupure » en porte deux (midi et
// soir) : il crée deux horaires le même jour, qui ne se chevauchent pas, comme
// un service coupé saisi à la main. Le type d'un segment (`typeShift`) est la
// valeur écrite dans shifts.type_shift (colonne texte libre, sans contrainte).
//
// Les modèles réglés par établissement viennent de usePlanningModeles ; ceux-ci
// servent tant que l'établissement n'a rien réglé.
// ─────────────────────────────────────────────────────────────────────────────

import { dureeHeures } from './dureeHoraire.js';

// Libellé et couleur de chaque type d'horaire, partout dans le module. Les
// cases restent sur un fond neutre : le type se lit au filet gauche de 2 px
// (`filet`), dans des teintes *-text qui gardent un contraste d'au moins 3:1
// sur --surface2 dans les deux thèmes.
export const TYPES_HORAIRE = {
  midi: { label: 'Midi', filet: 'var(--warning-text)' },
  soir: { label: 'Soir', filet: 'var(--info-text)' },
  longue: { label: 'Longue', filet: 'var(--success-text)' },
  simple: { label: 'Continue', filet: 'var(--text3)' },
};

// Filet gauche du type, en ombre portée interne : il ne touche ni à la bordure
// (sélection) ni à la taille de la case.
export const filetType = (t) => `inset 2px 0 0 ${t.filet}`;

export const typeHoraire = (typeShift) => TYPES_HORAIRE[typeShift] || TYPES_HORAIRE.simple;

export const MODELES_DEFAUT = [
  { id: 'midi', nom: 'Midi', segments: [{ typeShift: 'midi', debut: '10:00', fin: '15:00', pause: 0 }] },
  { id: 'soir', nom: 'Soir', segments: [{ typeShift: 'soir', debut: '17:00', fin: '23:00', pause: 0 }] },
  {
    id: 'coupure',
    nom: 'Coupure',
    segments: [
      { typeShift: 'midi', debut: '10:00', fin: '15:00', pause: 0 },
      { typeShift: 'soir', debut: '17:00', fin: '23:00', pause: 0 },
    ],
  },
  { id: 'longue-matin', nom: 'Longue matin', segments: [{ typeShift: 'longue', debut: '08:00', fin: '16:00', pause: 45 }] },
  { id: 'longue-soir', nom: 'Longue soir', segments: [{ typeShift: 'longue', debut: '16:00', fin: '23:00', pause: 45 }] },
];

// Date ISO décalée de n jours (midi local : jamais de saut à la journée voisine).
export const ajouterJours = (iso, n) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

export const minutes = (t) => {
  const [h, m] = String(t || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

// Moment du jour d'un horaire, lu à son heure de début : le matin jusqu'à
// 15 h, le soir à partir de 15 h. Le fond de la case le dit, avec les jetons
// de service (--svc-midi-bg, --svc-soir-bg) ; sans heure de début, le fond
// reste neutre (null).
export const BASCULE_SOIR = 15 * 60;
export const momentHoraire = (debut) => {
  if (!debut) return null;
  return minutes(debut) < BASCULE_SOIR ? 'matin' : 'soir';
};
export const fondMoment = (debut) => {
  const m = momentHoraire(debut);
  if (!m) return null;
  return m === 'matin' ? 'var(--svc-midi-bg)' : 'var(--svc-soir-bg)';
};

// Durée travaillée d'un segment, en heures (pause déduite, fin après minuit au
// lendemain : dureeHoraire.js) ; 0 si une heure manque.
export const heuresSegment = (s) => dureeHeures(s?.debut, s?.fin, s?.pause) ?? 0;

export const heuresModele = (m) => (m?.segments || []).reduce((t, s) => t + heuresSegment(s), 0);

// « 5 h », « 7 h 15 » : la durée se lit comme on la dit.
export const formatDuree = (h) => {
  const totalMin = Math.round((Number(h) || 0) * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return mm ? `${hh} h ${String(mm).padStart(2, '0')}` : `${hh} h`;
};

export const libelleSegment = (s) => `${s.debut} à ${s.fin}`;

// « 10:00 à 15:00 et 17:00 à 23:00, pause 45 min »
export const libelleModele = (m) => {
  const segs = m?.segments || [];
  const heures = segs.map(libelleSegment).join(' et ');
  const pause = segs.reduce((t, s) => t + (Number(s.pause) || 0), 0);
  return pause ? `${heures}, pause ${pause} min` : heures;
};

// Plage d'un créneau en minutes depuis le début de sa date, avec la règle de
// durée de l'app (dureeHoraire.js) : une fin avant le début tombe le lendemain
// (22:00 à 02:00 finit à 26:00), une fin égale au début est un créneau vide.
const JOUR_MIN = 1440;
const plageMinutes = (debut, fin, decalage = 0) => {
  const d = minutes(debut);
  const f = minutes(fin);
  return [d + decalage, (f < d ? f + JOUR_MIN : f) + decalage];
};
const plagesRecoupees = ([a0, a1], [b0, b1]) => a0 < a1 && b0 < b1 && a0 < b1 && b0 < a1;

// Deux créneaux du même jour se chevauchent-ils ? Bornes adjacentes (fin =
// début) : non. Un midi et un soir coexistent, le service coupé reste
// possible. Un créneau de nuit (18:00 à 01:30) recoupe ce qui suit dans la
// soirée (20:00 à 23:00) ; un créneau vide ne recoupe rien. Même règle que le
// serveur (planning_appliquer, étapes 9 et 10, lot P0-B-E3).
export const chevauche = (aDebut, aFin, bDebut, bFin) =>
  plagesRecoupees(plageMinutes(aDebut, aFin), plageMinutes(bDebut, bFin));

// Écart en jours entre deux dates 'YYYY-MM-DD' (b moins a).
const ecartJours = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

// Deux horaires { date, debut, fin } se chevauchent-ils, la veille et le
// lendemain compris ? Un horaire de nuit du lundi (22:00 à 03:00) recoupe le
// mardi de 01:00 à 05:00. Plus d'un jour d'écart : jamais.
export const chevaucheHoraire = (a, b) => {
  const ecart = ecartJours(a.date, b.date);
  if (!Number.isFinite(ecart) || Math.abs(ecart) > 1) return false;
  return plagesRecoupees(plageMinutes(a.debut, a.fin), plageMinutes(b.debut, b.fin, ecart * JOUR_MIN));
};

// Horaires à créer pour poser `modele` chez `userId` le `date`, en laissant de
// côté les segments qui chevauchent un horaire existant. Retourne
// { aCreer: [shift…], ignores: n }.
export const horairesDuModele = (modele, { userId, date, etablissementId, existants = [], poste = '' }) => {
  const aCreer = [];
  let ignores = 0;
  (modele?.segments || []).forEach((s) => {
    const occupe = existants.some(e => e.userId === userId && chevaucheHoraire(e, { date, debut: s.debut, fin: s.fin }));
    if (occupe) { ignores += 1; return; }
    aCreer.push({
      etablissementId,
      userId,
      date,
      debut: s.debut,
      fin: s.fin,
      pause: Number(s.pause) || 0,
      poste: poste || '',
      typeShift: s.typeShift || 'simple',
      statut: 'confirmé',
      pointageDebut: null,
      pointageFin: null,
    });
  });
  return { aCreer, ignores };
};
