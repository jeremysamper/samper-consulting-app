// ─────────────────────────────────────────────────────────────────────────────
// Ce qu'écrivent la fenêtre « Modifier l'horaire » (FenetreHoraire.jsx) et la
// correction du pointage (FenetreDetail.jsx). Pur, testé par
// saisieHoraire.test.mjs.
//
// Règles :
//   - la fenêtre n'écrit que les champs qu'elle montre et que la personne a
//     changés depuis son ouverture. Les heures pointées n'en font jamais
//     partie : un pointage fait pendant que la fenêtre est ouverte reste celui
//     de la base. Elles s'écrivent par le pointage ou par la correction ;
//   - la correction accepte un départ avant l'arrivée : il tombe le lendemain,
//     comme dans dureeHoraire.js (service fini après minuit). Elle refuse
//     seulement un départ sans arrivée.
// ─────────────────────────────────────────────────────────────────────────────

// Champs de la fenêtre, dans l'ordre de l'écran.
export const CHAMPS_FENETRE = ['userId', 'typeShift', 'date', 'debut', 'fin', 'pause', 'statut', 'poste'];

const valeur = (v) => String(v ?? '');

// Champs changés entre l'horaire à l'ouverture de la fenêtre et la saisie ;
// un objet vide quand rien n'a changé.
export function champsModifies(ouverture, saisie) {
  const changes = {};
  for (const champ of CHAMPS_FENETRE) {
    if (valeur(saisie?.[champ]) !== valeur(ouverture?.[champ])) changes[champ] = saisie[champ];
  }
  return changes;
}

const enMinutes = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// Le départ saisi tombe-t-il le lendemain (avant l'heure d'arrivée) ?
export function departLendemain(debut, fin) {
  const d = enMinutes(debut);
  const f = enMinutes(fin);
  return d != null && f != null && f < d;
}

// Refus de la correction, ou null quand elle peut partir.
export function refusCorrection(debut, fin) {
  if (fin && !debut) return 'Renseignez d\'abord l\'heure d\'arrivée.';
  return null;
}
