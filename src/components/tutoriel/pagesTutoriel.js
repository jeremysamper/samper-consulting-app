// Les pages qui ont leur tutoriel. Lue au démarrage par la coque, cette liste
// évite d'y charger les textes (registre.js, chargé à l'ouverture du
// tutoriel). registre.test.mjs vérifie que les deux disent la même chose.
export const PAGES_TUTORIEL = [
  // Cuisine
  'cartes', 'mep', 'kds', 'haccp', 'commande', 'inventaire', 'pertes', 'catalogue',
  // Administratif
  'planning', 'comptabilite', 'achats', 'notes_frais', 'statistiques', 'documents', 'points', 'sop', 'journal',
  // Salle
  'caisse', 'previsions', 'groupes', 'fiches_salle', 'boissons', 'bons_cadeaux',
  // Chambres
  'hebergement', 'etages', 'demandes', 'activites', 'passations', 'repas', 'technique', 'spa',
];

// Écrans de service : le tutoriel ne s'y propose jamais de lui-même, il
// s'ouvre au bouton.
export const SANS_INVITATION = new Set(['kds', 'caisse']);
