// Tutoriels de l'espace Administratif. La forme d'une étape est décrite dans cuisine.js.
const RETOUR = '.ecran-tete-retour';

const SEMAINE = [
  {
    cible: '.pl-ajouter',
    titre: 'Ajouter',
    texte: 'Cliquez sur « Ajouter », puis sur « Nouvel horaire ».',
  },
  {
    cible: '.pg-horaire',
    titre: 'Horaires',
    texte: 'Cliquez sur un horaire pour le modifier, par exemple 19:00 au lieu de 18:30.',
  },
  {
    cible: '.pl-selection',
    titre: 'Sélection rapide',
    texte: 'Cliquez sur « Sélection rapide » pour copier ou supprimer plusieurs horaires à la fois.',
  },
  {
    cible: '[data-a-traiter-pilule]',
    titre: 'À traiter',
    texte: 'Cliquez sur « À traiter » pour répondre à une demande de vacances ou à un échange.',
  },
  {
    cible: '[data-publication-semaine] .ui-btn',
    titre: 'Publication de la semaine',
    texte: 'Cliquez ici quand la semaine est prête. Nous prévenons les personnes concernées.',
  },
  {
    cible: '.pl-gerer',
    titre: 'Gérer',
    texte: 'Cliquez sur « Gérer » pour noter une absence ou exporter le planning.',
  },
];

export const ADMINISTRATIF = {
  planning: [
    {
      cible: '[data-tuile="pointer"]',
      titre: 'Pointage',
      texte: 'Cliquez ici quand vous arrivez. Cliquez à nouveau quand vous partez.',
    },
    {
      cible: '[data-tuile="horaires"]',
      titre: 'Mes horaires',
      texte: 'Cliquez sur « Mes horaires » pour voir vos services et demander un congé.',
    },
    {
      cible: '[data-tuile="equipe"]',
      titre: 'Équipe du jour',
      texte: 'Cliquez sur « Équipe du jour » pour voir qui est présent.',
    },
    {
      cible: '[data-tuile="planning"]',
      titre: 'Semaine de l\'équipe',
      texte: 'Cliquez ici pour voir les horaires de toute la semaine.',
      fermer: RETOUR,
      dedans: SEMAINE,
    },
    ...SEMAINE,
  ],

  comptabilite: [
    {
      cible: '.compta-barre-types',
      titre: 'Période',
      texte: 'Choisissez « Mois », « Trimestre » ou « Année ».',
    },
    {
      cible: '[data-tuile="jour"]',
      titre: 'Chiffre du jour',
      texte: 'Cliquez sur « Chiffre du jour » pour noter vos ventes.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.compta-saisie-champs',
          titre: 'Ventes par taux de TVA',
          texte: 'Écrivez le montant de chaque taux, par exemple 2450 francs à 8,1 %.',
        },
        {
          cible: '.compta-saisie .ui-btn--primary',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». Nous ajoutons ce montant aux ventes du mois.',
        },
      ],
    },
    {
      cible: '[data-tuile="charges"]',
      titre: 'Charges fixes',
      texte: 'Cliquez sur « Charges fixes », puis sur « Ajouter une charge », par exemple votre loyer.',
    },
    {
      cible: '[data-tuile="tva"]',
      titre: 'TVA',
      texte: 'Cliquez sur « TVA » pour voir le montant estimé à payer.',
    },
    {
      cible: '[data-manques]',
      titre: 'À compléter',
      texte: 'Vous voyez ici ce qui manque. Cliquez sur une ligne pour la compléter.',
    },
    {
      cible: '[data-tuile="fiduciaire"]',
      titre: 'Export fiduciaire',
      texte: 'Cliquez sur « Export fiduciaire » pour télécharger le fichier Excel de votre fiduciaire.',
    },
  ],

  achats: [
    {
      cible: '[data-tuile="livraison"]',
      titre: 'Livraison reçue',
      texte: 'Cliquez sur « Livraison reçue », puis photographiez le bon de livraison.',
    },
    {
      cible: '[data-tuile="facture"]',
      titre: 'Facture reçue',
      texte: 'Cliquez sur « Facture reçue ». Nous lisons les produits et les prix.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '[data-tuile-import="photo"]',
          titre: 'Photographier',
          texte: 'Cliquez sur « Photographier », puis prenez une page à la fois.',
        },
        {
          cible: '[data-tuile-import="fichier"]',
          titre: 'Choisir un PDF ou une photo',
          texte: 'Cliquez ici si vous avez reçu la facture par e-mail.',
        },
      ],
    },
    {
      cible: '[data-tuile="reglement"]',
      titre: 'Régler les factures',
      texte: 'Cliquez sur « Régler les factures » pour voir ce que vous devez.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '[data-facture] .rangee-gestes .ui-btn',
          titre: 'Marquer réglée',
          texte: 'Cliquez sur « Marquer réglée » quand vous avez payé la facture.',
        },
      ],
    },
    {
      cible: '[data-tuile="echeances"]',
      titre: 'Échéances',
      texte: 'Cliquez sur « Échéances » pour voir les prochaines dates de paiement.',
    },
    {
      cible: '[data-tuile="hausses"]',
      titre: 'Hausses de prix',
      texte: 'Cliquez sur « Hausses de prix » pour voir les produits qui ont augmenté.',
    },
  ],

  notes_frais: [
    {
      cible: '.ndf-tete .ui-btn--primary',
      titre: 'Nouvelle note',
      texte: 'Cliquez sur « Nouvelle note » après chaque achat pour le restaurant.',
      fermer: '.fenetre-tete button',
      dedans: [
        {
          cible: '[data-tuto="ndf-photo"]',
          titre: 'Photographier le ticket',
          texte: 'Cliquez sur « Photographier le ticket ». Vous pouvez aussi choisir un PDF.',
        },
        {
          cible: '[data-tuto="ndf-total"]',
          titre: 'Total du ticket',
          texte: 'Écrivez le total du ticket, par exemple 48.90 francs.',
        },
        {
          cible: '[data-tuto="ndf-enregistrer"]',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». La direction voit votre note.',
        },
      ],
    },
    {
      cible: '[data-ndf="a-traiter"] .ui-btn--success',
      titre: 'Traiter',
      texte: 'Cliquez sur « Traiter » quand vous avez remboursé la personne.',
    },
    {
      cible: '[data-ndf="traitees"] .rangee',
      titre: 'Traitées',
      texte: 'Cliquez sur une note pour revoir son ticket.',
    },
  ],

  statistiques: [
    {
      cible: ['[data-stat-analyses] .segmented-tabs', '[data-stat-analyses]'],
      titre: 'Analyses',
      texte: 'Cliquez sur un sujet, par exemple « Caisse » ou « Achats ».',
    },
    {
      cible: '[data-filtre="Période"]',
      titre: 'Période',
      texte: 'Choisissez la période, par exemple « 7 jours ».',
    },
    {
      cible: '[data-filtre="Comparer"]',
      titre: 'Comparer',
      texte: 'Choisissez « Période précédente » pour comparer vos chiffres.',
    },
    {
      cible: '.stat-tuile',
      titre: 'Chiffres',
      texte: 'Cliquez sur un chiffre pour voir son évolution sur le graphique.',
    },
    {
      cible: '[data-geste="stat-actions"]',
      titre: 'Plus',
      texte: 'Cliquez sur « Plus » pour exporter vos chiffres en Excel ou en PDF.',
    },
  ],

  documents: [
    {
      cible: '.docs-dossier',
      titre: 'Dossiers',
      texte: 'Cliquez sur un dossier pour l’ouvrir, par exemple HACCP.',
    },
    {
      cible: '.module-actions .search-toggle-btn',
      titre: 'Recherche',
      texte: 'Cliquez sur la loupe, puis écrivez un nom, par exemple contrat.',
    },
    {
      cible: '[data-tuto="documents-dossier"]',
      titre: 'Nouveau dossier',
      texte: 'Cliquez sur « Nouveau dossier », puis écrivez son nom, par exemple Assurances.',
    },
    {
      cible: '[data-tuto="documents-ajouter"]',
      titre: 'Ajouter',
      texte: 'Cliquez sur « Ajouter » pour ranger ici un PDF ou une photo.',
    },
    {
      cible: '[data-tuto="documents-actions"]',
      titre: 'Actions',
      texte: 'Cliquez ici pour renommer le dossier ou choisir qui peut le voir.',
    },
  ],

  points: [
    {
      cible: '.points-solde',
      titre: 'Mon solde',
      texte: 'Vous voyez ici vos points et votre prochain cadeau.',
    },
    {
      cible: '.points-case',
      titre: 'Commander',
      texte: 'Cliquez sur un cadeau, puis sur « Commander ».',
    },
    {
      cible: '[data-tuto="points-gagner"]',
      titre: 'Gagner des points',
      texte: 'Vous voyez ici ce qui vous rapporte des points.',
    },
    {
      cible: '[data-points-commandes]',
      titre: 'Cadeaux à remettre',
      texte: 'Cliquez sur « Remettre » quand vous donnez le cadeau.',
    },
    {
      cible: '[data-onglet="boutique"]',
      titre: 'Boutique',
      texte: 'Cliquez sur « Boutique », puis sur « Ajouter un cadeau ».',
    },
    {
      cible: '[data-onglet="equipe"]',
      titre: 'Équipe',
      texte: 'Cliquez sur « Équipe », puis sur une personne pour lui donner des points.',
    },
  ],

  sop: [
    {
      cible: '[data-tuto="sop-lancer"]',
      titre: 'Lancer',
      texte: 'Cliquez sur « Lancer », cochez chaque étape, puis cliquez sur « Valider ».',
    },
    {
      cible: '[data-tuile="historique"]',
      titre: 'Historique',
      texte: 'Cliquez sur « Historique » pour revoir les procédures faites.',
    },
    {
      cible: '[data-tuile="nouvelle"]',
      titre: 'Nouvelle procédure',
      texte: 'Cliquez sur « Nouvelle procédure » pour écrire la vôtre.',
      fermer: '[data-tuto="sop-retour"]',
      dedans: [
        {
          cible: '.sop-nom',
          titre: 'Titre',
          texte: 'Écrivez le titre, par exemple Fermeture du bar.',
        },
        {
          cible: '[data-tuto="sop-etape"]',
          titre: 'Ajouter une étape',
          texte: 'Cliquez sur « Ajouter une étape », puis écrivez par exemple Nettoyer la machine à café.',
        },
        {
          cible: '[data-tuto="sop-creer"]',
          titre: 'Créer',
          texte: 'Cliquez sur « Créer ». Votre équipe peut lancer la procédure.',
        },
      ],
    },
    {
      cible: '[data-tuile="modeles"]',
      titre: 'Modèles',
      texte: 'Cliquez sur « Modèles » pour reprendre une procédure déjà écrite.',
    },
  ],

  journal: [
    {
      cible: '.periode-nav',
      titre: 'Semaine',
      texte: 'Cliquez sur les flèches pour changer de semaine.',
    },
    {
      cible: '[data-journal-filtres] .search-toggle-btn',
      titre: 'Recherche',
      texte: 'Cliquez sur la loupe, puis écrivez un mot, par exemple crème.',
    },
    {
      cible: '[data-filtre="Action"]',
      titre: 'Action',
      texte: 'Choisissez une action, par exemple « Suppression ».',
    },
    {
      cible: '[data-journal-jour] .rangee',
      titre: 'Modifications',
      texte: 'Vous voyez ici qui a fait la modification, et à quelle heure.',
    },
    {
      cible: '[data-tuto="journal-exporter"]',
      titre: 'Exporter',
      texte: 'Cliquez sur « Exporter » pour télécharger la liste.',
    },
  ],
};
