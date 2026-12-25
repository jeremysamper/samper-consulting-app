// Les vidéos des tutoriels, une par module : public/tutoriels/<page>.mp4 et son
// image .jpg. Fichier écrit par l'outil qui les tourne, jamais à la main.
//   duree   : en secondes
//   phrases : [instant, titre de l'étape]. Le texte affiché sous la vidéo est
//             celui de l'étape du même titre (registre.js), traduit comme elle.
export const VIDEOS = {
  cartes: { duree: 21, phrases: [[0, 'Catégories'], [3.3, 'Recherche'], [6.7, 'Plats'], [9.4, 'Nombre de portions'], [12.8, 'Quantités'], [17, 'Étiquette DLC']] },
  mep: { duree: 25, phrases: [[0, 'Cartes'], [3.3, 'Recettes'], [9.4, 'Dans la liste'], [14.1, 'Terminé'], [16.9, 'Ordre de travail'], [19.3, 'Préparations']] },
  kds: { duree: 18, phrases: [[0, 'Bon de la table'], [3.6, 'Plats'], [11.2, 'Valider'], [14.2, 'Terminés']] },
  haccp: { duree: 16, phrases: [[0, 'Relevé des températures'], [3.3, 'Température'], [6.4, 'Enregistrer'], [11.8, 'Étiquettes']] },
  commande: { duree: 26, phrases: [[0, 'Carte et rayons'], [4.7, 'Produits'], [11, 'Ajout à la main'], [16.6, 'Ma commande'], [20.1, 'Envoyer']] },
  inventaire: { duree: 24, phrases: [[0, 'Compter le stock'], [3.3, 'Zones'], [6.1, 'Quantité comptée'], [11.9, 'Produit oublié'], [19.7, 'Terminer le comptage']] },
  pertes: { duree: 18, phrases: [[0, 'Déclarer une perte'], [3.5, 'Produit'], [11, 'Motif'], [13.8, 'Enregistrer la perte']] },
  catalogue: { duree: 14, phrases: [[0, 'Recherche'], [5.3, 'Prix des produits'], [9.9, 'Nouveau produit']] },
};
