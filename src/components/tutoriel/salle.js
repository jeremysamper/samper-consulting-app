// Tutoriels de l'espace Salle. La forme d'une étape est décrite dans cuisine.js.
const RETOUR = '.ecran-tete-retour';

export const SALLE = {
  caisse: [
    {
      cible: '[data-table-etat="libre"]',
      titre: 'Table libre',
      texte: 'Cliquez sur une table libre, puis sur « Client de passage ». Cliquez ensuite sur le nombre de couverts, par exemple 2.',
    },
    {
      cible: '[data-table-ouverte]',
      titre: 'Table occupée',
      texte: 'Cliquez sur une table occupée pour voir sa commande.',
      fermer: ['[data-tuto="caisse-retour"]', '[data-tuto="caisse-tables"]'],
      dedans: [
        {
          cible: '.caisse-case[data-produit]',
          titre: 'Articles',
          texte: 'Cliquez sur un plat pour l’ajouter à la commande.',
        },
        {
          cible: '[data-caisse-entete] .segmented-tabs',
          titre: 'À suivre',
          texte: 'Cliquez sur « À suivre », puis ajoutez les plats à servir plus tard.',
        },
        {
          cible: '[data-caisse-action="envoyer"]',
          titre: 'Envoyer en cuisine',
          texte: 'Cliquez sur « Envoyer en cuisine ». La cuisine reçoit la commande.',
        },
        {
          cible: '[data-tuto="caisse-encaisser"]',
          titre: 'Encaisser',
          texte: 'Cliquez sur « Encaisser », puis sur « Espèces » ou « Carte bancaire ».',
        },
        {
          cible: '.service-caisse [data-caisse-resume]',
          titre: 'Résumé de la commande',
          texte: 'Cliquez sur « Voir le récap », puis sur « Envoyer au passe ». Cliquez sur « Encaisser » à la fin du repas.',
        },
      ],
    },
    {
      cible: '[data-a-faire]',
      titre: 'À faire maintenant',
      texte: 'Vous voyez ici les plats prêts à servir. Cliquez sur une ligne pour ouvrir la table.',
    },
    {
      cible: '[data-tuto="caisse-directe"]',
      titre: 'Vente directe',
      texte: 'Cliquez sur « Vente directe » pour un client sans table, par exemple un café à emporter.',
    },
    {
      cible: '[data-geste="caisse-plus"]',
      titre: 'Historique et quittances',
      texte: 'Cliquez sur « Plus », puis sur « Historique et quittances » pour retrouver un ticket.',
    },
    {
      cible: '.caisse-plus-cloture',
      titre: 'Clôture de caisse',
      texte: 'En fin de journée, cliquez sur « Plus », puis sur « Clôture de caisse ».',
    },
  ],

  previsions: [
    {
      cible: '[data-tuto="resa-confirmer"]',
      titre: 'Demandes en ligne',
      texte: 'Cliquez sur « Confirmer » pour accepter la demande du client.',
    },
    {
      cible: '.resa-principal',
      titre: 'Nouvelle réservation',
      texte: 'Cliquez sur « Nouvelle réservation » quand un client appelle.',
      fermer: ['.fenetre-tete button', '.resa-plein .ui-fermer'],
      dedans: [
        {
          cible: '.resa-bande',
          titre: 'Jour',
          texte: 'Choisissez le jour, par exemple « demain ».',
        },
        {
          cible: '[data-tuto="resa-heure"]',
          titre: 'Heure d’arrivée',
          texte: 'Cliquez sur l’heure d’arrivée, par exemple 19:30.',
        },
        {
          cible: '[data-tuto="resa-couverts"]',
          titre: 'Nombre de couverts',
          texte: 'Cliquez sur le nombre de personnes, par exemple 4.',
        },
        {
          cible: '[data-tuto="resa-nom"]',
          titre: 'Nom',
          texte: 'Écrivez le nom du client, par exemple Martin.',
        },
        {
          cible: '[data-tuto="resa-allergies"]',
          titre: 'Allergies',
          texte: 'Cliquez sur une allergie, par exemple « Gluten ».',
        },
        {
          cible: '[data-tuto="resa-reserver"]',
          titre: 'Réserver',
          texte: 'Cliquez sur « Réserver ». La réservation apparaît dans la semaine.',
        },
      ],
    },
    {
      cible: '.sem-resa',
      titre: 'Réservation',
      texte: 'Cliquez sur une réservation, puis sur « Arrivé » quand le client est là.',
    },
    {
      cible: '[data-tuto="resa-plan"]',
      titre: 'Plan du jour',
      texte: 'Cliquez sur « Plan du jour » pour voir vos tables.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '[data-plan-etat]',
          titre: 'Table',
          texte: 'Cliquez sur une table, puis sur « Client de passage » ou « Réserver la table ».',
        },
        {
          cible: '[data-tuto="resa-placer"]',
          titre: 'Placer',
          texte: 'Cliquez sur « Placer ». Nous proposons une table pour chaque réservation.',
        },
      ],
    },
    {
      cible: '[data-tuto="resa-clients"]',
      titre: 'Clients',
      texte: 'Cliquez sur « Clients » pour retrouver une personne et ses allergies.',
    },
  ],

  groupes: [
    {
      cible: '[data-tuto="groupe-demande"]',
      titre: 'Nouvelle demande',
      texte: 'Cliquez sur « Nouvelle demande » quand un client vous contacte pour un groupe.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.dmg-note',
          titre: 'Demande',
          texte: 'Écrivez la demande, par exemple mariage le 12 juin, 80 personnes. Nous remplissons la date et le nombre de personnes.',
        },
        {
          cible: '.dmg-mois',
          titre: 'Calendrier',
          texte: 'Cliquez sur un jour libre. Un point montre qu’un groupe est déjà prévu.',
        },
        {
          cible: '[data-tuto="demande-confirmer"]',
          titre: 'Confirmer le groupe',
          texte: 'Cliquez sur « Confirmer le groupe » quand le client a dit oui.',
        },
      ],
    },
    {
      cible: '.dmg-liste .rangee-bouton',
      titre: 'Demandes en cours',
      texte: 'Cliquez sur une demande pour la compléter ou confirmer la date.',
    },
    {
      cible: '.grp-anticiper-liste .grp-fiche',
      titre: 'Groupes à venir',
      texte: 'Cliquez sur un groupe pour voir son menu et ses allergies.',
      fermer: '.modal-full .ui-fermer',
      dedans: [
        {
          cible: '[data-tuto="groupe-statut"]',
          titre: 'État de préparation',
          texte: 'Cliquez sur « Prêt » quand tout est préparé.',
        },
        {
          cible: '[data-onglet="courses"]',
          titre: 'Liste de courses',
          texte: 'Cliquez sur « Liste de courses » pour voir les quantités à commander.',
        },
      ],
    },
    {
      cible: '.segmented-tabs-replie .pilule-deroulante',
      titre: 'Autres écrans',
      texte: 'Cliquez ici pour ouvrir un autre écran, par exemple « Menus ».',
    },
    {
      cible: '[data-onglet="menus"]',
      titre: 'Menus',
      texte: 'Cliquez sur « Menus » pour créer un menu, par exemple pour un mariage.',
    },
    {
      cible: '[data-onglet="synthese"]',
      titre: 'Synthèse',
      texte: 'Cliquez sur « Synthèse » pour voir combien de plats vous devez préparer.',
    },
    {
      cible: '[data-onglet="facturation"]',
      titre: 'Devis et factures',
      texte: 'Cliquez sur « Devis et factures », puis sur « Nouveau devis ».',
    },
  ],

  fiches_salle: [
    {
      cible: '.cf-tete-fiche',
      titre: 'Fiche du plat',
      texte: 'Cliquez sur un plat pour lire sa description et ses allergènes.',
    },
    {
      cible: '[data-tuto="fiches-allergenes"]',
      titre: 'Choix des allergènes',
      texte: 'Cliquez sur « Allergènes », puis sur un allergène, par exemple « Gluten ».',
    },
    {
      cible: '.al-damier',
      titre: 'Allergènes',
      texte: 'Cliquez sur un allergène, par exemple « Gluten ». Nous montrons les plats avec et sans gluten.',
    },
    {
      cible: '.cf-tete .rc-recherche-champ',
      titre: 'Recherche',
      texte: 'Écrivez le nom d’un plat, par exemple risotto.',
    },
    {
      cible: '.cf-bandeau .cf-ligne-bouton',
      titre: 'Fiches à valider',
      texte: 'Cliquez sur « Publier » pour montrer la fiche à toute l’équipe.',
    },
    {
      cible: '[data-geste="fiches-ajouter"]',
      titre: 'Ajouter',
      texte: 'Cliquez sur « Ajouter », puis sur « Depuis une recette ». Nous reprenons ses allergènes.',
    },
  ],

  boissons: [
    {
      cible: '.boissons-ligne',
      titre: 'Boissons',
      texte: 'Cliquez sur une boisson pour changer son prix.',
    },
    {
      cible: '[data-tuto="boisson-ajouter"]',
      titre: 'Ajouter une boisson',
      texte: 'Cliquez sur « Ajouter une boisson », par exemple pour un nouveau vin.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="boisson-nom"]',
          titre: 'Nom de la boisson',
          texte: 'Écrivez le nom, par exemple Fendant du Valais.',
        },
        {
          cible: '[data-tuto="boisson-rubrique"]',
          titre: 'Rubrique',
          texte: 'Écrivez la rubrique, par exemple Vins blancs.',
        },
        {
          cible: '[data-tuto="boisson-format"]',
          titre: 'Ajouter un format',
          texte: 'Cliquez sur « Ajouter un format », puis écrivez par exemple 1 dl et 5.50 francs.',
        },
        {
          cible: '[data-tuto="boisson-enregistrer"]',
          titre: 'Ajouter la boisson',
          texte: 'Cliquez sur « Ajouter la boisson ». Elle apparaît sur la carte.',
        },
      ],
    },
    {
      cible: '.pile-tete .search-toggle-btn',
      titre: 'Recherche',
      texte: 'Cliquez sur la loupe, puis écrivez un nom, par exemple Fendant.',
    },
    {
      cible: '[data-geste="boissons-gerer"]',
      titre: 'Gérer',
      texte: 'Cliquez sur « Gérer » pour créer une autre carte, par exemple une carte des cocktails.',
    },
  ],

  bons_cadeaux: [
    {
      cible: '[data-tuto="bon-nouveau"]',
      titre: 'Nouveau bon cadeau',
      texte: 'Cliquez sur « Nouveau bon cadeau » quand un client achète un bon.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="bon-montant"]',
          titre: 'Montant',
          texte: 'Cliquez sur le montant, par exemple 100 francs.',
        },
        {
          cible: '[data-tuto="bon-nom"]',
          titre: 'Bénéficiaire',
          texte: 'Écrivez le nom, par exemple Marie Dupont, puis son téléphone.',
        },
        {
          cible: '[data-tuto="bon-encaisser"]',
          titre: 'Encaissement',
          texte: 'Encaissez la vente sur votre caisse, puis cliquez ici. Vous pouvez alors imprimer le bon.',
        },
      ],
    },
    {
      cible: '[data-bon]',
      titre: 'Bons vendus',
      texte: 'Cliquez sur un bon, puis sur « Débiter le bon » quand le client l’utilise.',
    },
    {
      cible: '[data-tuto="bon-lire"]',
      titre: 'Lire un bon',
      texte: 'Cliquez sur « Lire un bon », puis montrez le code du client à la caméra.',
    },
    {
      cible: '.groupe-tete .search-toggle-btn',
      titre: 'Recherche',
      texte: 'Cliquez sur la loupe, puis écrivez un nom, par exemple Dupont.',
    },
    {
      cible: '[data-onglet="registre"]',
      titre: 'Registre du mois',
      texte: 'Cliquez sur « Registre du mois » pour voir les bons vendus et dépensés.',
    },
  ],
};
