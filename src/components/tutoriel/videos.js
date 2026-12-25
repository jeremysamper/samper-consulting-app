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
  planning: { duree: 25, phrases: [[0, 'Ajouter'], [8.7, 'Horaires'], [15, 'Publication de la semaine'], [19.1, 'À traiter']] },
  comptabilite: { duree: 25, phrases: [[0, 'Période'], [4.7, 'Chiffre du jour'], [7.6, 'Ventes par taux de TVA'], [11.3, 'Enregistrer'], [15.1, 'Charges fixes'], [20.4, 'Export fiduciaire']] },
  achats: { duree: 18, phrases: [[0, 'Facture reçue'], [3.6, 'Photographier'], [6.9, 'Régler les factures'], [10.3, 'Marquer réglée'], [13.7, 'Échéances']] },
  notes_frais: { duree: 18, phrases: [[0, 'Nouvelle note'], [3.6, 'Photographier le ticket'], [7.4, 'Total du ticket'], [10.8, 'Enregistrer'], [14, 'Traiter']] },
  statistiques: { duree: 17, phrases: [[0, 'Chiffres'], [3.4, 'Période'], [6.2, 'Comparer'], [9.5, 'Plus'], [13, 'Analyses']] },
  documents: { duree: 23, phrases: [[0, 'Dossiers'], [3.3, 'Ajouter'], [6.5, 'Nouveau dossier'], [13.8, 'Actions'], [17.2, 'Recherche']] },
  points: { duree: 15, phrases: [[0, 'Cadeaux à remettre'], [3.3, 'Boutique'], [7.7, 'Équipe']] },
  sop: { duree: 26, phrases: [[0, 'Lancer'], [7.6, 'Nouvelle procédure'], [10.6, 'Titre'], [14.9, 'Ajouter une étape'], [22.4, 'Créer']] },
  journal: { duree: 15, phrases: [[0, 'Modifications'], [3.3, 'Recherche'], [8.2, 'Action'], [11.1, 'Exporter']] },
  caisse: { duree: 30, phrases: [[0, 'Table libre'], [7.4, 'Articles'], [11.6, 'À suivre'], [16.3, 'Envoyer en cuisine'], [19.8, 'Encaisser'], [24.6, 'Clôture de caisse']] },
  previsions: { duree: 30, phrases: [[0, 'Demandes en ligne'], [3.3, 'Nouvelle réservation'], [6.6, 'Jour'], [9.3, 'Heure d’arrivée'], [12.2, 'Nombre de couverts'], [15, 'Nom'], [18.3, 'Réserver'], [21.8, 'Plan du jour'], [24.7, 'Placer']] },
  groupes: { duree: 26, phrases: [[0, 'Nouvelle demande'], [4, 'Demande'], [11.6, 'Calendrier'], [15.3, 'Groupes à venir'], [18.5, 'État de préparation'], [21.2, 'Devis et factures']] },
  fiches_salle: { duree: 15, phrases: [[0, 'Fiche du plat'], [3.4, 'Allergènes'], [8.1, 'Fiches à valider'], [11.5, 'Recherche']] },
  boissons: { duree: 23, phrases: [[0, 'Ajouter une boisson'], [3.6, 'Nom de la boisson'], [7.9, 'Rubrique'], [11.7, 'Ajouter un format'], [18.8, 'Ajouter la boisson']] },
  bons_cadeaux: { duree: 23, phrases: [[0, 'Nouveau bon cadeau'], [3.5, 'Montant'], [6.2, 'Bénéficiaire'], [13, 'Encaissement'], [17.5, 'Bons vendus']] },
};
