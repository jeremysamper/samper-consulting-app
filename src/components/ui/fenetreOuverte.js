// Les fenêtres à l'écran, de la plus basse à la plus haute. Celle d'un module
// quitté, cachée avec lui (Portail.jsx), ne compte pas : elle ne retient ni Échap
// ni le clavier de l'écran qu'on voit.
export const fenetresVisibles = (selecteur = '[data-fenetre], [role="dialog"], [role="alertdialog"]') => (
  [...document.querySelectorAll(selecteur)].filter((e) => e.getClientRects().length > 0)
);
export const fenetreOuverte = (selecteur) => fenetresVisibles(selecteur).length > 0;
