// ─────────────────────────────────────────────────────────────────────────────
// Barème du temps gagné (lot T, 18.11.2026). Fichier pur, lu par les tests.
//
// Chaque geste que l'app fait à la place de quelqu'un est inscrit dans la
// table temps_gagne (geste et nombre, jamais de durée). La durée vient d'ici :
// une estimation prudente, écrite avec ce qu'on faisait avant et la raison du
// chiffre retenu. Toutes les valeurs sont volontairement basses : le temps de
// relecture de ce que l'app a préparé est déduit, et aucun geste n'est compté
// s'il n'a pas abouti. À recaler sur un chronométrage en service.
//
// Un geste inconnu du barème (écrit par une version plus récente du front, ou
// retiré d'ici) compte pour zéro : jamais de durée inventée.
// ─────────────────────────────────────────────────────────────────────────────

export const BAREME = {
  fiche_importee: {
    secondes: 8 * 60,
    libelle: 'Fiches importées',
    unite: 'fiche',
    avant: 'Environ 30 champs à remplir. Nom, portions, huit ingrédients avec quantités et unités, puis étapes.',
    pourquoi: 'Saisie manuelle d’une fiche complète en 15 à 20 minutes. Après import et relecture, vous gagnez environ 8 minutes.',
  },
  horaire_copie: {
    secondes: 30,
    libelle: 'Horaires de planning copiés',
    unite: 'horaire',
    avant: 'Ouvrez la case. Indiquez le début, la fin et la pause. Enregistrez l’horaire.',
    pourquoi: 'Quatre gestes par horaire, soit 40 secondes à une minute. La copie vous fait gagner 30 secondes, vérification comprise.',
  },
  facture_lue: {
    secondes: 30,
    libelle: 'Lignes de facture lues',
    unite: 'ligne',
    avant: 'Taper chaque ligne de la facture : produit, quantité, prix.',
    pourquoi: 'Saisir une ligne prend 45 secondes à une minute. Vous gagnez environ 30 secondes, vérification comprise.',
  },
  passation_preparee: {
    secondes: 3 * 60,
    libelle: 'Passations préparées',
    unite: 'passation',
    avant: 'Notez de mémoire les pertes, relevés hors norme, tâches en attente et réservations à venir.',
    pourquoi: 'Une passation rédigée prend 3 à 5 minutes. On retient 3 minutes, relecture déduite.',
  },
  briefing_prepare: {
    secondes: 5 * 60,
    libelle: 'Briefings d’avant-service préparés',
    unite: 'briefing',
    avant: 'Avant le service, vérifiez les réservations, les notes clients, les absences et les frigos à surveiller.',
    pourquoi: 'La collecte sur plusieurs écrans prend 10 minutes. Gain estimé de 5 minutes par personne et par service.',
  },
  echange_valide: {
    secondes: 8 * 60,
    libelle: 'Échanges de service réglés',
    unite: 'échange',
    avant: 'Contactez vos collègues pour trouver un remplaçant. Mettez ensuite le planning à jour.',
    pourquoi: 'Un échange réglé par téléphone prend 10 à 15 minutes. On retient 8 minutes, compté à la validation.',
  },
  releve_photo: {
    secondes: 15,
    libelle: 'Relevés HACCP lus sur photo',
    unite: 'relevé',
    avant: 'Lire l’afficheur et taper la température, souvent avec des gants.',
    pourquoi: 'La saisie prend 20 à 30 secondes. On retient 15 secondes, compté quand la valeur est lue.',
  },
};

export const GESTES = Object.keys(BAREME);

export function estGeste(geste) {
  return Object.prototype.hasOwnProperty.call(BAREME, geste);
}

// Lignes de temps_gagne ({ geste, quantite }) vers le total et le détail par
// geste, du plus gros gain au plus petit. Quantité absente : 1 ; quantité non
// entière, nulle ou négative : la ligne est ignorée.
export function resumerTempsGagne(lignes) {
  const parGeste = new Map();
  for (const ligne of lignes || []) {
    const geste = ligne?.geste;
    if (!estGeste(geste)) continue;
    const q = ligne.quantite == null ? 1 : Number(ligne.quantite);
    if (!Number.isInteger(q) || q <= 0) continue;
    const prec = parGeste.get(geste) || { geste, quantite: 0, secondes: 0 };
    prec.quantite += q;
    prec.secondes += q * BAREME[geste].secondes;
    parGeste.set(geste, prec);
  }
  const detail = [...parGeste.values()]
    .map((d) => ({ ...d, libelle: BAREME[d.geste].libelle }))
    .sort((a, b) => b.secondes - a.secondes || a.libelle.localeCompare(b.libelle, 'fr'));
  return { totalSecondes: detail.reduce((s, d) => s + d.secondes, 0), detail };
}

// « 2 h 15 », « 45 min », « 0 min ». Arrondi à la minute inférieure : un
// compteur prudent n'arrondit jamais vers le haut.
export function formatDuree(secondes) {
  const minutes = Math.floor(Math.max(0, Number(secondes) || 0) / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

// Durée d'un geste du barème : « 30 s » sous la minute, sinon comme formatDuree.
export function formatDureeGeste(secondes) {
  const s = Math.max(0, Math.floor(Number(secondes) || 0));
  return s < 60 ? `${s} s` : formatDuree(s);
}
