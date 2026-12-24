import { Armchair, Bed, Briefcase, ClipboardCheck, CookingPot, Hotel, NotebookText, UtensilsCrossed } from 'lucide-react';

// Pictos des accueils d'espace (barre latérale, première configuration). Repliée,
// la barre n'a pas de texte : aucun ne reprend celui d'un module de son espace.
export const ICONES_ACCUEIL = { cuisine: NotebookText, salle: Armchair, chambres: Hotel, administratif: ClipboardCheck };
// Pictos des espaces eux-mêmes, en bas de l'écran du téléphone.
export const ICONES_ESPACES = { cuisine: CookingPot, salle: UtensilsCrossed, chambres: Bed, administratif: Briefcase };
