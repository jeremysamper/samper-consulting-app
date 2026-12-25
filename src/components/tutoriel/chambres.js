// Tutoriels de l'espace Chambres. La forme d'une étape est décrite dans cuisine.js.
const RETOUR = '.ecran-tete-retour';

export const CHAMBRES = {
  hebergement: [
    {
      cible: '[data-tuile="aujourdhui"]',
      titre: 'Aujourd\'hui',
      texte: 'Cliquez sur « Aujourd\'hui » pour voir ce que vous devez traiter.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '[data-point]',
          titre: 'À traiter maintenant',
          texte: 'Cliquez sur une ligne pour l’ouvrir, par exemple une fuite dans une chambre.',
        },
      ],
    },
    {
      cible: '[data-tuile="nouveau"]',
      titre: 'Nouveau séjour',
      texte: 'Cliquez sur « Nouveau séjour » quand un hôte réserve.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="sejour-nom"]',
          titre: 'Nom de l\'hôte',
          texte: 'Écrivez le nom de l’hôte, par exemple Martin.',
        },
        {
          cible: '[data-tuto="sejour-arrivee"]',
          titre: 'Dates',
          texte: 'Choisissez le jour d’arrivée, puis le jour de départ.',
        },
        {
          cible: '[data-tuto="sejour-chambre"]',
          titre: 'Chambre',
          texte: 'Choisissez la chambre, par exemple 204.',
        },
        {
          cible: '[data-tuto="sejour-enregistrer"]',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». Le séjour apparaît dans le plan d’occupation.',
        },
      ],
    },
    {
      cible: '[data-tuile="arrivees"]',
      titre: 'Arrivées du jour',
      texte: 'Cliquez sur « Arrivées du jour » pour voir les hôtes attendus.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.hotel-sejour',
          titre: 'Check-in',
          texte: 'Cliquez sur l’hôte et demandez ses allergies. Cliquez ensuite sur « Check-in ».',
        },
      ],
    },
    {
      cible: '[data-tuile="departs"]',
      titre: 'Départs du jour',
      texte: 'Cliquez sur « Départs du jour », puis sur l’hôte. Cliquez ensuite sur « Check-out ».',
    },
    {
      cible: '[data-tuile="plan"]',
      titre: 'Plan d\'occupation',
      texte: 'Cliquez sur « Plan d\'occupation » pour voir les chambres libres.',
    },
  ],

  etages: [
    {
      cible: '[data-tuto="etage-menage"]',
      titre: 'Ménage',
      texte: 'Cliquez sur « Commencer » quand vous entrez dans la chambre. Cliquez sur « Terminer » à la fin.',
    },
    {
      cible: '[data-tuto="etage-controler"]',
      titre: 'Contrôle',
      texte: 'Cliquez sur « Contrôler », vérifiez chaque point, puis cliquez sur « Conforme ».',
    },
    {
      cible: '.hotel-case-gestes [aria-haspopup="dialog"]',
      titre: 'Gérer',
      texte: 'Cliquez sur « Gérer » pour donner la chambre à une personne ou la mettre hors service.',
    },
    {
      cible: '.segmented-tabs-replie .pilule-deroulante',
      titre: 'Autres écrans',
      texte: 'Cliquez ici pour ouvrir un autre écran, par exemple « Ma tournée ».',
    },
    {
      cible: '[data-onglet="tournee"]',
      titre: 'Ma tournée',
      texte: 'Cliquez sur « Ma tournée » pour voir vos chambres dans le bon ordre.',
    },
    {
      cible: '[data-onglet="objets"]',
      titre: 'Objets trouvés',
      texte: 'Cliquez sur « Objets trouvés », puis sur « Déclarer un objet », par exemple un chargeur oublié.',
    },
    {
      cible: '[data-onglet="linge"]',
      titre: 'Linge du jour',
      texte: 'Cliquez sur « Linge du jour » pour voir le linge noté aujourd’hui, par exemple les draps.',
    },
  ],

  demandes: [
    {
      cible: '[data-tuto="demande-nouvelle"]',
      titre: 'Nouvelle demande',
      texte: 'Cliquez sur « Nouvelle demande » quand un hôte vous demande quelque chose.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '.segmented-tabs--retour',
          titre: 'Demandes courantes',
          texte: 'Cliquez sur une demande courante, par exemple « Serviettes en plus ».',
        },
        {
          cible: '[data-tuto="demande-chambre"]',
          titre: 'Chambre',
          texte: 'Choisissez la chambre de l’hôte, par exemple 203.',
        },
        {
          cible: '[data-tuto="demande-envoyer"]',
          titre: 'Envoyer',
          texte: 'Cliquez sur « Envoyer ». La bonne équipe reçoit la demande.',
        },
      ],
    },
    {
      cible: '[data-demande]',
      titre: 'Demande',
      texte: 'Cliquez sur une demande, puis sur « Prendre la demande ». Cliquez sur « Faite » quand vous avez terminé.',
    },
    {
      cible: '.ligne-choix .segmented-tabs',
      titre: 'Pôle',
      texte: 'Cliquez sur votre pôle, par exemple « Étages », pour voir ses demandes.',
    },
    {
      cible: '[data-onglet="faites"]',
      titre: 'Faites et annulées',
      texte: 'Cliquez sur « Faites et annulées » pour retrouver une demande terminée.',
    },
  ],

  activites: [
    {
      cible: '[data-tuile="nouvelle"]',
      titre: 'Nouvelle activité',
      texte: 'Cliquez sur « Nouvelle activité » pour en ajouter une au programme.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="activite-titre"]',
          titre: 'Titre',
          texte: 'Écrivez le titre, par exemple Yoga du matin.',
        },
        {
          cible: '[data-tuto="activite-places"]',
          titre: 'Nombre de places',
          texte: 'Écrivez le nombre de places, par exemple 8.',
        },
        {
          cible: '[data-tuto="activite-enregistrer"]',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». L’activité apparaît dans le programme.',
        },
      ],
    },
    {
      cible: '[data-tuile="programme"]',
      titre: 'Programme',
      texte: 'Cliquez sur « Programme » pour voir les activités du jour.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '[data-activite]',
          titre: 'Inscrire',
          texte: 'Cliquez sur une activité et choisissez l’hôte. Cliquez ensuite sur « Inscrire ».',
        },
      ],
    },
    {
      cible: '[data-tuile="pointage"]',
      titre: 'Pointer une consommation',
      texte: 'Cliquez sur « Pointer une consommation », puis sur l’hôte. Cliquez ensuite sur « Pointer ».',
    },
  ],

  passations: [
    {
      cible: '.hotel-mot-gestes .ui-btn--success',
      titre: 'À lire',
      texte: 'Lisez le message de l’équipe précédente, puis cliquez sur « Marquer comme lu ».',
    },
    {
      cible: '[data-tuile="nouvelle"]',
      titre: 'Nouvelle passation',
      texte: 'Cliquez sur « Nouvelle passation » à la fin de votre service.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="passation-texte"]',
          titre: 'À transmettre',
          texte: 'Nous préparons le texte. Relisez-le et ajoutez vos consignes, par exemple Clé de la 203 à la réception.',
        },
        {
          cible: '[data-tuto="passation-enregistrer"]',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». L’équipe suivante lit votre message à son arrivée.',
        },
      ],
    },
    {
      cible: '[data-tuile="taches"]',
      titre: 'Tâches du jour',
      texte: 'Cliquez sur « Tâches du jour », puis cochez chaque tâche terminée.',
    },
    {
      cible: '[data-tuile="cahier"]',
      titre: 'Cahier de passation',
      texte: 'Cliquez sur « Cahier de passation » pour relire les jours précédents.',
    },
  ],

  repas: [
    {
      cible: '[data-tuile="cuisine"]',
      titre: 'Récapitulatif cuisine',
      texte: 'Cliquez sur « Récapitulatif cuisine » pour voir les couverts et les allergies.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '[data-onglet="diner"]',
          titre: 'Repas',
          texte: 'Cliquez sur le repas, par exemple « Dîner ».',
        },
        {
          cible: '[data-tuto="repas-imprimer"]',
          titre: 'Imprimer',
          texte: 'Cliquez sur « Imprimer » pour donner la feuille à la cuisine.',
        },
      ],
    },
    {
      cible: '[data-tuile="couverts"]',
      titre: 'Couverts du jour',
      texte: 'Cliquez sur « Couverts du jour » pour voir qui mange à l’hôtel.',
    },
    {
      cible: '[data-tuile="nouvelle"]',
      titre: 'Nouvelle commande',
      texte: 'Cliquez sur « Nouvelle commande » quand un hôte appelle depuis sa chambre.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="repas-sejour"]',
          titre: 'Séjour',
          texte: 'Choisissez l’hôte, par exemple Antoine Perrin, chambre 203.',
        },
        {
          cible: '.repas-carte',
          titre: 'Carte du room service',
          texte: 'Cliquez sur les articles demandés, par exemple un club sandwich et un café.',
        },
        {
          cible: '[data-tuto="repas-enregistrer"]',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». La commande apparaît dans « Room service ».',
        },
      ],
    },
    {
      cible: '[data-tuile="room_service"]',
      titre: 'Room service',
      texte: 'Cliquez sur « Room service », puis sur « En cuisine ». Cliquez sur « Livrée » quand l’hôte a reçu sa commande.',
    },
  ],

  technique: [
    {
      cible: '[data-ordre]',
      titre: 'Priorités',
      texte: 'Cliquez sur une panne, par exemple une fuite. Cliquez sur « Terminer l\'ordre » après la réparation.',
    },
    {
      cible: '[data-tuile="nouveau"]',
      titre: 'Nouvel ordre',
      texte: 'Cliquez sur « Nouvel ordre » pour signaler une panne.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="ordre-titre"]',
          titre: 'Titre',
          texte: 'Écrivez le problème, par exemple Lampe de chevet en panne.',
        },
        {
          cible: '[data-tuto="ordre-priorite"]',
          titre: 'Priorité',
          texte: 'Choisissez la priorité, par exemple « Haute ».',
        },
        {
          cible: '[data-tuto="ordre-chambre"]',
          titre: 'Chambre',
          texte: 'Choisissez la chambre à réparer, par exemple 202.',
        },
        {
          cible: '[data-tuto="ordre-enregistrer"]',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». Le technicien voit la panne dans sa liste.',
        },
      ],
    },
    {
      cible: '[data-tuile="preventif"]',
      titre: 'Préventif',
      texte: 'Cliquez sur « Préventif », puis sur « Créer l\'ordre », par exemple pour l’entretien de la chaudière.',
    },
    {
      cible: '[data-tuile="hors_service"]',
      titre: 'Chambres hors service',
      texte: 'Cliquez sur « Chambres hors service », puis sur « Remettre à faire » quand la chambre est réparée.',
    },
  ],

  spa: [
    {
      cible: '[aria-labelledby="spa-demandes"] .spa-ligne',
      titre: 'Demandes en ligne',
      texte: 'Cliquez sur une demande, puis sur « Confirmer la demande ». Le client est prévenu par e-mail.',
    },
    {
      cible: '[data-tuto="spa-reserver"]',
      titre: 'Réserver un soin',
      texte: 'Cliquez sur « Réserver un soin » quand un client appelle.',
      fermer: '.spa-fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="spa-client"]',
          titre: 'Client',
          texte: 'Écrivez le début du nom, par exemple Bonvin, puis cliquez sur la bonne personne.',
        },
        {
          cible: '.spa-choix-soin',
          titre: 'Soin',
          texte: 'Cliquez sur le soin, par exemple Massage suédois.',
        },
        {
          cible: '.spa-jours',
          titre: 'Jour et heure',
          texte: 'Cliquez sur le jour, par exemple « Demain », puis sur l’heure.',
        },
        {
          cible: '[data-tuto="spa-enregistrer"]',
          titre: 'Réserver',
          texte: 'Cliquez sur « Réserver ». Le soin apparaît dans l’agenda.',
        },
      ],
    },
    {
      cible: '.spa-rdv',
      titre: 'Rendez-vous',
      texte: 'Cliquez sur un rendez-vous, puis sur « Terminer la séance » après le soin.',
    },
    {
      cible: '.segmented-tabs-replie .pilule-deroulante',
      titre: 'Autres écrans',
      texte: 'Cliquez ici pour ouvrir un autre écran, par exemple « Clients ».',
    },
    {
      cible: '[data-onglet="clients"]',
      titre: 'Clients',
      texte: 'Cliquez sur « Clients » pour retrouver une personne et ses séances.',
    },
    {
      cible: '[data-onglet="bons"]',
      titre: 'Bons cadeaux',
      texte: 'Cliquez sur « Bons cadeaux » pour vendre un bon, par exemple un massage offert.',
    },
    {
      cible: '[data-onglet="soins"]',
      titre: 'Carte des soins',
      texte: 'Cliquez sur « Carte des soins » pour changer un prix ou ajouter un soin.',
    },
  ],
};
