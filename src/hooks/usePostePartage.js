import { useSyncExternalStore } from 'react';
import { ecouterFermeture, ecouterOuverture, ecouterPoste, fermetureEnCours, lirePoste, ouvertureEnCours } from '../services/postePartage.js';

const sansPoste = () => null;
const jamais = () => false;

// Tablette partagée : le poste de cet appareil (null s'il n'est pas verrouillé),
// l'ouverture d'une session par code en cours et la fermeture en cours.
export function usePostePartage() {
  const poste = useSyncExternalStore(ecouterPoste, lirePoste, sansPoste);
  const ouverture = useSyncExternalStore(ecouterOuverture, ouvertureEnCours, jamais);
  const fermeture = useSyncExternalStore(ecouterFermeture, fermetureEnCours, jamais);
  return { poste, ouverture, fermeture };
}
