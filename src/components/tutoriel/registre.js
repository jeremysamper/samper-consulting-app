import { CUISINE } from './cuisine.js';
import { ADMINISTRATIF } from './administratif.js';
import { SALLE } from './salle.js';
import { CHAMBRES } from './chambres.js';

// Tous les tutoriels, par page : { [page]: [étapes] }. Un fichier par espace.
// La forme d'une étape est décrite dans tutorielLogique.js.
export const TUTORIELS = { ...CUISINE, ...ADMINISTRATIF, ...SALLE, ...CHAMBRES };
