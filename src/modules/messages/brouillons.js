import React from 'react';

// Messages commencés, communs à la page Messages et au panneau de la barre du
// haut : un texte par personne (son id) et par fil d'équipe (cleFil). Gardés en
// mémoire seulement, jamais sur l'appareil : une tablette passe de main en main.
// Un autre compte repart de zéro.
const VIDE = {};
let etat = { userId: null, textes: VIDE };
const lecteurs = new Set();

export const cleFil = (canal) => `fil:${canal}`;
export const lireBrouillons = (userId) => (etat.userId === userId ? etat.textes : VIDE);

function ecrire(userId, textes) {
  etat = { userId, textes };
  lecteurs.forEach((fn) => fn());
}

export function poserBrouillon(userId, cle, texte) {
  const { [cle]: _avant, ...reste } = lireBrouillons(userId);
  ecrire(userId, texte ? { ...reste, [cle]: texte } : reste);
}

// Après un envoi : vidé seulement si le texte n'a pas changé entre-temps.
export function viderBrouillon(userId, cle, envoye) {
  if (lireBrouillons(userId)[cle] === envoye) poserBrouillon(userId, cle, '');
}

const suivre = (fn) => { lecteurs.add(fn); return () => { lecteurs.delete(fn); }; };

export function useBrouillons(userId) {
  React.useEffect(() => { if (etat.userId !== userId) ecrire(userId, VIDE); }, [userId]);
  return React.useSyncExternalStore(suivre, () => lireBrouillons(userId));
}
