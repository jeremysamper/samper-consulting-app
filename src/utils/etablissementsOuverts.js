// ─────────────────────────────────────────────────────────────────────────────
// Établissement désactivé (Réglages, Comptes, Établissement ; 26.12.2026) : il ne
// s'ouvre plus dans l'application pour son équipe. Le consultant le voit encore,
// c'est lui qui le réactive.
//
// Garde d'écran : la base ferme d'elle-même les cartes en ligne, les QR codes et
// la connexion d'un nouvel appareil, mais laisse lire les données aux comptes de
// l'établissement.
// ─────────────────────────────────────────────────────────────────────────────

export const estFerme = (etab) => etab?.actif === false;

export const etablissementsOuverts = (user, etablissements) => (
  user?.role === 'consultant' ? etablissements : etablissements.filter((e) => !estFerme(e))
);

// Aucun établissement ouvert parmi ceux de la personne. À ne pas confondre avec
// une liste vide, qui vient d'une session en cours de reconnexion.
export const tousFermes = (user, etablissements) => (
  etablissements.length > 0 && etablissementsOuverts(user, etablissements).length === 0
);

export const MESSAGE_FERME = 'Votre établissement est désactivé. Contactez votre consultant.';
