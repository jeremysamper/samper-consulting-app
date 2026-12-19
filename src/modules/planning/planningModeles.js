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

import { dureeHeures, dureeMinutes } from './dureeHoraire.js';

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

// Refus d'un modèle à l'enregistrement (ModelesModal.jsx), ou null quand il
// peut partir. Une fin avant le début tombe le lendemain : 22:00 à 02:00 est
// un service de nuit, comme dans dureeHoraire.js et chevauche ; la fonction
// de base planning_modeles_remplacer l'accepte depuis la migration
// 20261219_planning_modeles_nuit. Restent refusées une heure vide et une fin
// égale au début : le créneau ne durerait rien.
export const refusModele = (m) => {
  const nom = String(m?.nom || '').trim();
  const pour = nom ? `Pour « ${nom} »` : 'Pour un modèle sans nom';
  const segments = m?.segments || [];
  if (segments.some(s => !s?.debut || !s?.fin)) return `${pour}, indiquez l'heure de début et l'heure de fin.`;
  if (segments.some(s => dureeMinutes(s.debut, s.fin) === 0)) return `${pour}, le début et la fin sont à la même heure. Changez l'une des deux.`;
  return null;
};

// Fin d'un créneau en minutes depuis le début de son jour : son début plus sa
// durée, pause non déduite, selon la règle de dureeHoraire.js. Une fin avant
// le début tombe le lendemain (22:00 à 02:00 finit à 26:00, 18:00 à 00:00 à
// 24:00) ; une fin égale au début ne dure rien, jamais 24 h : l'horaire d'un
// pointage hors planning naît avec fin = début (migrations 20260930 et
// 20261122) et ne doit pas occuper toute la journée.
const finCreneau = (debut, fin) => minutes(debut) + (dureeMinutes(debut, fin) ?? 0);

// Deux créneaux du même jour se chevauchent-ils ? Bornes adjacentes (fin =
// début) : non. Un midi et un soir coexistent, le service coupé reste possible.
// Une fin après minuit compte jusqu'au lendemain : 22:00 à 02:00 chevauche
// 23:00 à 01:00. Les deux créneaux sont lus sur la même date : la nuit d'un
// horaire de la veille n'est pas comparée ici.
export const chevauche = (aDebut, aFin, bDebut, bFin) =>
  minutes(aDebut) < finCreneau(bDebut, bFin) && minutes(bDebut) < finCreneau(aDebut, aFin);

// Horaires à créer pour poser `modele` chez `userId` le `date`, en laissant de
// côté les segments qui chevauchent un horaire existant. Retourne
// { aCreer: [shift…], ignores: n }.
export const horairesDuModele = (modele, { userId, date, etablissementId, existants = [], poste = '' }) => {
  const aCreer = [];
  let ignores = 0;
  (modele?.segments || []).forEach((s) => {
    const occupe = existants.some(e => e.userId === userId && e.date === date && chevauche(e.debut, e.fin, s.debut, s.fin));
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
