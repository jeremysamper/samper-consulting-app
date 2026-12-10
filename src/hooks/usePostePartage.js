import { useSyncExternalStore } from 'react';
import { ecouterOuverture, ecouterPoste, lirePoste, ouvertureEnCours } from '../services/postePartage.js';

const sansPoste = () => null;
const sansOuverture = () => false;

// Tablette partagée : le poste de cet appareil (null s'il n'est pas verrouillé)
// et l'ouverture d'une session par code en cours.
export function usePostePartage() {
  const poste = useSyncExternalStore(ecouterPoste, lirePoste, sansPoste);
  const ouverture = useSyncExternalStore(ecouterOuverture, ouvertureEnCours, sansOuverture);
  return { poste, ouverture };
}
