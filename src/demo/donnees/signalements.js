import { ETAB, aujourdhui, instant } from './base.js';
import { zurichAjouterJours } from '../../utils/zurichTime.js';

// Bugs et idées de la démo (24.12.2026) : un ou deux envois par personne, à
// chaque état. Sans photo : la démo ne sert aucun fichier.
const ID = (n) => `00000000-0000-4000-8000-0000000008${String(n).padStart(2, '0')}`;

export function genererSignalements() {
  const jour = (n) => zurichAjouterJours(aujourdhui(), n);
  const envoi = (n, { j, par, genre, page, message, bloquant = false, statut = 'nouveau', reponse = null, retourJ = null }) => ({
    id: ID(n), etablissement_id: ETAB, genre, message, page, bloquant, photo_path: null,
    contexte: { mode: 'tablette', largeur: 1180, hauteur: 820 },
    statut, reponse, cree_par: par, cree_le: instant(jour(j), '15:20'),
    traite_par: null, traite_le: retourJ == null ? null : instant(jour(retourJ), '10:05'),
  });
  return [
    envoi(1, { j: -1, par: 'demo-chef', genre: 'idee', page: 'mep', message: 'Imprimer la mise en place de demain depuis la tablette du passe.' }),
    envoi(2, { j: -6, par: 'demo-chef', genre: 'gene', page: 'pertes', message: 'Il faut trop de touches pour noter une perte pendant le service.', statut: 'fait', reponse: 'Les pertes les plus courantes sont maintenant en tête de la liste.', retourJ: -2 }),
    envoi(3, { j: -3, par: 'demo-serveur', genre: 'bug', page: 'caisse', message: 'Le nom du client ne reste pas sur la table quand je change de salle.', bloquant: true, statut: 'en_cours', reponse: 'Bien reçu. La correction arrive cette semaine.', retourJ: -2 }),
    envoi(4, { j: -4, par: 'demo-patron', genre: 'idee', page: 'planning', message: 'Voir le coût de la semaine à côté des heures prévues.', statut: 'en_cours', retourJ: -3 }),
    envoi(5, { j: -2, par: 'demo-hote', genre: 'gene', page: 'previsions', message: 'Les notes des clients sont difficiles à lire de loin.' }),
  ];
}
