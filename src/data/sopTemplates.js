// ═══════════════════════════════════════════════════════════════
// SOP TEMPLATES - Bibliothèque de SOPs pré-faites pour Samper Consulting
// ═══════════════════════════════════════════════════════════════
// Conçues pour la restauration suisse pro (gastro/brasserie/hôtel-restaurant)
// L'utilisateur peut dupliquer puis personnaliser pour chaque client.
// ═══════════════════════════════════════════════════════════════

export const SOP_TEMPLATES = [
  // ─── 1. Ouverture matinale cuisine ───
  {
    titre: 'Ouverture matinale cuisine',
    description: 'Suivez ces étapes pour ouvrir la cuisine avant le service.',
    categorie: 'Ouverture / Fermeture',
    frequence: 'quotidienne',
    tags: ['HACCP', 'Cuisine'],
    sections: [
      {
        id: 's1', titre: 'Sécurité & équipement',
        etapes: [
          { id: 'e1', label: 'Avant l’allumage, vérifiez que les vannes de gaz sont fermées.', critique: true },
          { id: 'e2', label: 'Mettez les hottes et la ventilation en marche.', critique: false },
          { id: 'e3', label: 'Allumez les fourneaux et les fours pour les préchauffer.', critique: false },
          { id: 'e4', label: 'Vérifiez que vous pouvez accéder aux extincteurs.', critique: true },
        ]
      },
      {
        id: 's2', titre: 'Contrôles HACCP',
        etapes: [
          { id: 'e5', label: 'Relevez la température des chambres froides.', critique: true, info: 'Vérifiez que la température est de 4 °C ou moins.' },
          { id: 'e6', label: 'Relevez la température des congélateurs.', critique: true, info: 'Vérifiez que la température est de -18 °C ou moins.' },
          { id: 'e7', label: 'Vérifiez que les plans de travail sont propres.', critique: false },
          { id: 'e8', label: 'Désinfectez-vous les mains et mettez un tablier propre.', critique: true },
        ]
      },
      {
        id: 's3', titre: 'Mise en place produit',
        etapes: [
          { id: 'e9',  label: 'Sortez les viandes et les abats dont vous avez besoin.', critique: false },
          { id: 'e10', label: 'Préparez vos fonds et vos bouillons.', critique: false },
          { id: 'e11', label: 'Lavez et préparez les légumes.', critique: false },
          { id: 'e12', label: 'Repérez les produits à réapprovisionner.', critique: false },
        ]
      },
    ]
  },

  // ─── 2. Mise en place service midi ───
  {
    titre: 'Mise en place service midi',
    description: 'Organisez votre mise en place avant le service de midi.',
    categorie: 'Service',
    frequence: 'quotidienne',
    tags: ['Service'],
    sections: [
      {
        id: 's1', titre: 'Cuisine chaude',
        etapes: [
          { id: 'e1', label: 'Préchauffez les fourneaux et les plaques.', critique: false },
          { id: 'e2', label: 'Préparez vos sauces et vos émulsions.', critique: false },
          { id: 'e3', label: 'Lancez les cuissons longues, notamment les rôtis et les plats mijotés.', critique: false },
          { id: 'e4', label: 'Préparez les garnitures principales.', critique: false },
        ]
      },
      {
        id: 's2', titre: 'Cuisine froide',
        etapes: [
          { id: 'e5', label: 'Préparez les entrées. Si la recette s’y prête, commencez à dresser les assiettes.', critique: false },
          { id: 'e6', label: 'Préparez les mises en bouche.', critique: false },
          { id: 'e7', label: 'Préparez les sauces froides et les vinaigrettes.', critique: false },
          { id: 'e8', label: 'Remplissez les bacs réfrigérés pour le service.', critique: false },
        ]
      },
      {
        id: 's3', titre: 'Pâtisserie & desserts',
        etapes: [
          { id: 'e9',  label: 'Préparez la mise en place des desserts du jour.', critique: false },
          { id: 'e10', label: 'Vérifiez votre stock de glaces et de sorbets pour le service.', critique: false },
        ]
      },
      {
        id: 's4', titre: 'Briefing équipe',
        etapes: [
          { id: 'e11', label: 'Prenez 5 min en équipe pour revoir les plats du jour, les allergies et les ruptures.', critique: true },
          { id: 'e12', label: 'Pour chaque suggestion en quantité limitée, vérifiez combien de portions il vous reste.', critique: false },
        ]
      },
    ]
  },

  // ─── 3. Nettoyage fin de service ───
  {
    titre: 'Nettoyage fin de service',
    description: 'Après le service, nettoyez et désinfectez la cuisine.',
    categorie: 'Hygiène',
    frequence: 'quotidienne',
    tags: ['HACCP', 'Hygiène'],
    sections: [
      {
        id: 's1', titre: 'Plans de travail',
        etapes: [
          { id: 'e1', label: 'Débarrassez tous les plans de travail.', critique: false },
          { id: 'e2', label: 'Dégraissez et désinfectez les surfaces avec un produit adapté au contact alimentaire.', critique: true },
          { id: 'e3', label: 'Rangez les ustensiles et la batterie de cuisine une fois propres.', critique: false },
        ]
      },
      {
        id: 's2', titre: 'Équipements chauds',
        etapes: [
          { id: 'e4', label: 'Nettoyez les grilles, les plaques et l’intérieur des fourneaux.', critique: false },
          { id: 'e5', label: 'Nettoyez les friteuses et filtrez ou changez l’huile selon le planning.', critique: false },
          { id: 'e6', label: 'Nettoyez les hottes et les filtres selon le planning.', critique: false },
          { id: 'e7', label: 'Vérifiez que le gaz est bien coupé et que les plaques sont éteintes.', critique: true },
        ]
      },
      {
        id: 's3', titre: 'Frigos et stockage',
        etapes: [
          { id: 'e8',  label: 'Filmez chaque bac et indiquez le nom du produit et la date sur l’étiquette.', critique: true, info: 'Norme HACCP' },
          { id: 'e9',  label: 'Rangez les produits par famille au frigo. Placez les dates les plus proches devant.', critique: true },
          { id: 'e10', label: 'Videz et nettoyez les poubelles de la cuisine.', critique: false },
        ]
      },
      {
        id: 's4', titre: 'Sols et finitions',
        etapes: [
          { id: 'e11', label: 'Balayez les sols, puis lavez-les.', critique: false },
          { id: 'e12', label: 'Nettoyez les portes et les poignées des frigos.', critique: false },
          { id: 'e13', label: 'Désinfectez les lavabos et les siphons.', critique: true },
        ]
      },
    ]
  },

  // ─── 4. Fermeture du restaurant ───
  {
    titre: 'Fermeture du restaurant',
    description: 'Avant de partir, vérifiez chaque point de la fermeture.',
    categorie: 'Ouverture / Fermeture',
    frequence: 'quotidienne',
    tags: ['Sécurité'],
    sections: [
      {
        id: 's1', titre: 'Cuisine',
        etapes: [
          { id: 'e1', label: 'Vérifiez que tous les appareils de cuisson sont éteints.', critique: true },
          { id: 'e2', label: 'Coupez l’arrivée principale de gaz.', critique: true },
          { id: 'e3', label: 'Vérifiez que toutes les portes des frigos sont bien fermées.', critique: true },
          { id: 'e4', label: 'Éteignez les hottes et la ventilation.', critique: false },
        ]
      },
      {
        id: 's2', titre: 'Salle',
        etapes: [
          { id: 'e5', label: 'Dressez les tables pour le lendemain.', critique: false },
          { id: 'e6', label: 'Vérifiez que la caisse est fermée et clôturée.', critique: true },
          { id: 'e7', label: 'Mettez de côté le linge à laver.', critique: false },
          { id: 'e8', label: 'Passez la climatisation ou le chauffage en mode nuit.', critique: false },
        ]
      },
      {
        id: 's3', titre: 'Sécurité',
        etapes: [
          { id: 'e9',  label: 'Éteignez les lumières dont vous n’avez plus besoin.', critique: false },
          { id: 'e10', label: 'Verrouillez les portes et les fenêtres.', critique: true },
          { id: 'e11', label: 'Activez l’alarme.', critique: true },
        ]
      },
    ]
  },

  // ─── 5. Inventaire hebdomadaire ───
  {
    titre: 'Inventaire hebdomadaire',
    description: 'Faites le point sur vos stocks pour préparer les commandes.',
    categorie: 'Stock',
    frequence: 'hebdomadaire',
    tags: ['Stock'],
    sections: [
      {
        id: 's1', titre: 'Préparation',
        etapes: [
          { id: 'e1', label: 'Ouvrez votre feuille d’inventaire ou imprimez-la.', critique: false },
          { id: 'e2', label: 'Préparez la balance et le matériel de comptage.', critique: false },
        ]
      },
      {
        id: 's2', titre: 'Comptage',
        etapes: [
          { id: 'e3', label: 'Comptez les viandes, les poissons et les produits laitiers de la chambre froide positive.', critique: false },
          { id: 'e4', label: 'Comptez les produits dans les congélateurs.', critique: false },
          { id: 'e5', label: 'Inventoriez l’épicerie sèche, y compris les céréales, les conserves et les produits secs.', critique: false },
          { id: 'e6', label: 'Comptez les vins, les alcools et les boissons sans alcool de la cave.', critique: false },
          { id: 'e7', label: 'Comptez les consommables, notamment le papier et les produits d’entretien.', critique: false },
        ]
      },
      {
        id: 's3', titre: 'Saisie & commandes',
        etapes: [
          { id: 'e8',  label: 'Saisissez les quantités dans le module Inventaire.', critique: false },
          { id: 'e9',  label: 'Repérez les produits en rupture et ceux qui approchent du seuil minimum.', critique: true },
          { id: 'e10', label: 'Préparez les commandes à passer à vos fournisseurs.', critique: false },
        ]
      },
    ]
  },

  // ─── 6. Réception fournisseur ───
  {
    titre: 'Réception fournisseur',
    description: 'À la livraison, vérifiez la qualité des produits et faites les contrôles HACCP.',
    categorie: 'Stock',
    frequence: 'ponctuelle',
    tags: ['HACCP', 'Stock'],
    sections: [
      {
        id: 's1', titre: 'Contrôle administratif',
        etapes: [
          { id: 'e1', label: 'Comparez le bon de livraison à votre commande.', critique: true },
          { id: 'e2', label: 'Pesez ou comptez les produits pour vérifier les quantités.', critique: true },
        ]
      },
      {
        id: 's2', titre: 'Contrôle qualité produits',
        etapes: [
          { id: 'e3', label: 'À l’aide de la sonde, vérifiez que les produits frais sont à 4 °C ou moins.', critique: true, info: 'Si la température dépasse 4 °C, refusez le produit concerné.' },
          { id: 'e4', label: 'Vérifiez que les produits surgelés sont à -18 °C ou moins.', critique: true, info: 'Si la température dépasse -15 °C, refusez le produit concerné.' },
          { id: 'e5', label: 'Examinez les produits pour repérer les signes d’une rupture de la chaîne du froid.', critique: true },
          { id: 'e6', label: 'Vérifiez les dates limites de consommation (DLC) et les dates de durabilité minimale (DDM).', critique: true },
          { id: 'e7', label: 'Vérifiez que les emballages sont intacts et les produits en bon état.', critique: false },
        ]
      },
      {
        id: 's3', titre: 'Stockage',
        etapes: [
          { id: 'e8',  label: 'Rangez immédiatement les produits par famille, selon la méthode PEPS ou FEFO.', critique: true, info: 'Utilisez d’abord les produits entrés en stock les premiers.' },
          { id: 'e9',  label: 'Si vous reconditionnez un produit, indiquez son nom et la date sur l’étiquette.', critique: true },
          { id: 'e10', label: 'Signez le bon de livraison et archivez-le.', critique: false },
        ]
      },
    ]
  },
];
export default SOP_TEMPLATES;
