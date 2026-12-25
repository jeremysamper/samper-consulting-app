// ─────────────────────────────────────────────────────────────────────────────
// Tutoriels de l'espace Cuisine. Une étape montre un élément du vrai écran :
//   cible  : son sélecteur, ou plusieurs, du préféré au repli (téléphone)
//   titre  : le nom de la chose, celui de l'écran quand il en porte un
//   texte  : le geste et ce qu'il donne, deux phrases courtes au plus
//   dedans : les étapes de l'écran que ce geste ouvre ; `fermer` dit quel
//            bouton en fait sortir
// Une cible absente (droit, données, téléphone) fait sauter son étape. Un geste
// qui écrit n'a jamais de `dedans` : le tutoriel ne touche que ce qui ouvre un
// écran. Les textes sont dans les cinq glossaires, d'un seul tenant.
// ─────────────────────────────────────────────────────────────────────────────

const RETOUR = '.ecran-tete-retour';

export const CUISINE = {
  cartes: [
    {
      cible: '.cf-tete-nom button',
      titre: 'Cartes',
      texte: 'Choisissez la carte à afficher. Vous retrouvez toutes vos recettes dans la bibliothèque.',
    },
    {
      cible: '.cf-tete .rg',
      titre: 'Catégories',
      texte: 'Affichez toute la carte, une seule catégorie ou les sous-recettes.',
    },
    {
      cible: '.cf-tete [data-recherche-fiches]',
      titre: 'Recherche',
      texte: 'Cherchez un plat ou une recette par son nom.',
    },
    {
      cible: '.mo-ouvrir',
      titre: 'Plats',
      texte: 'Touchez un plat pour ouvrir sa recette. Ses sous-recettes sont indiquées sous son nom.',
      fermer: '.fr-retour',
      dedans: [
        {
          cible: '.fr-portions',
          titre: 'Nombre de portions',
          texte: 'Changez le nombre de portions. Nous recalculons toutes les quantités.',
        },
        {
          cible: '.fr-lignes > li',
          titre: 'Quantités',
          texte: 'Indiquez la quantité dont vous disposez. Nous recalculons la recette sans modifier la fiche.',
        },
        {
          cible: '.fr-nom .fr-allergenes',
          titre: 'Allergènes',
          texte: 'Vérifiez ici les allergènes du plat avant de répondre à un client.',
        },
        {
          cible: '[data-tuto="fiche-etiquette"]',
          titre: 'Étiquette DLC',
          texte: 'Imprimez une étiquette avec la date limite de la préparation.',
        },
      ],
    },
    {
      cible: '[data-geste="recettes-ajouter"]',
      titre: 'Ajouter',
      texte: 'Ajoutez un plat à la carte ou créez une nouvelle fiche.',
    },
    {
      cible: '[data-geste="recettes-gerer"]',
      titre: 'Autres actions',
      texte: 'Exportez vos fiches en PDF, cherchez un allergène ou imprimez une étiquette.',
    },
  ],

  mep: [
    {
      cible: '.mep-accueil-cartes .touches button',
      titre: 'Cartes',
      texte: 'Choisissez une carte, puis préparez votre liste avec ses recettes.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.mep-prep',
          titre: 'Recettes',
          texte: 'Touchez chaque recette à préparer. Nous l’ajoutons aussitôt à votre liste.',
        },
        {
          cible: ['.mep-feuille', '.mep-vue'],
          titre: 'Dans la liste',
          texte: 'Vérifiez les préparations choisies. Vous pouvez modifier les quantités ou ajouter une autre préparation.',
        },
        {
          cible: '.mep-pied .ui-btn--primary',
          titre: 'Terminé',
          texte: 'Touchez ce bouton quand votre liste est complète. Vous pourrez ensuite cocher les préparations.',
        },
      ],
    },
    {
      cible: ['[data-tuto="mep-liste"]', '.mep-page .grille > button'],
      titre: 'Listes',
      texte: 'Vérifiez l’avancement de chaque liste. Touchez une liste pour l’ouvrir.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.mep-case',
          titre: 'Préparations',
          texte: 'Cochez une préparation quand elle est faite. Toute l’équipe voit le changement.',
        },
        {
          cible: '.mep-deux .groupe-titre',
          titre: 'Ordre de travail',
          texte: 'Commencez par les préparations qui ne se congèlent pas. Vous pouvez faire les autres à l’avance.',
        },
        {
          cible: '[id^="mep-jeter-"]',
          titre: 'Jeter',
          texte: 'Touchez ce bouton si vous jetez une préparation. Vous pourrez déclarer la perte sans ressaisir le produit.',
        },
      ],
    },
    {
      cible: '[data-tuto="mep-demain"]',
      titre: 'Mise en place de demain',
      texte: 'Nous vous proposons une liste selon vos ventes et les couverts prévus.',
    },
    {
      cible: '[data-tuto="mep-nouvelle"]',
      titre: 'Nouvelle liste',
      texte: 'Donnez un nom et une date à votre liste, puis ajoutez les préparations.',
    },
  ],

  kds: [
    {
      cible: '.kds-reperes',
      titre: 'Bons à faire',
      texte: 'Retrouvez le nombre de bons à faire et de bons en attente.',
    },
    {
      cible: '[data-kds-recap-bandeau]',
      titre: 'Récapitulatif',
      texte: 'Retrouvez la quantité totale de chaque plat pour toutes les tables.',
    },
    {
      cible: '.kds-bon-tete',
      titre: 'Bon de la table',
      texte: 'Vous recevez un seul bon pour chaque table. Sa couleur change quand l’attente est longue.',
    },
    {
      cible: '[data-kds-allergies="oui"]',
      titre: 'Allergies',
      texte: 'Vérifiez les allergies de la table avant de commencer les plats.',
    },
    {
      cible: '.kds-plat-geste',
      titre: 'Plats',
      texte: 'Touchez un plat quand il est prêt. En cas d’erreur, touchez-le une seconde fois.',
    },
    {
      cible: '.kds-valider',
      titre: 'Valider',
      texte: 'Validez quand tous les plats sont prêts. Si la table attend une suite, nous plaçons son bon après les autres.',
    },
    {
      cible: '.kds-tete .segmented-tab:last-child',
      titre: 'Terminés',
      texte: 'Retrouvez les bons terminés. Vous pouvez rouvrir un bon en cas d’erreur.',
    },
    {
      cible: '[data-tuto="kds-plein"]',
      titre: 'Plein écran',
      texte: 'Masquez le menu pour afficher les bons sur tout l’écran.',
    },
  ],

  haccp: [
    {
      cible: '[data-haccp-action="releve"]',
      titre: 'Relevé des températures',
      texte: 'Touchez ce bouton pour relever les températures aux heures prévues.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.hr-ligne',
          titre: 'Température',
          texte: 'Indiquez la température lue sur l’appareil. Les limites à respecter sont écrites sous son nom.',
        },
        {
          cible: '[data-haccp-photo]',
          titre: 'Photo de l’afficheur',
          texte: 'Vous pouvez aussi photographier l’afficheur. Nous lisons la température pour vous.',
        },
        {
          cible: '[data-haccp-enregistrer]',
          titre: 'Enregistrer',
          texte: 'Enregistrez votre relevé. Si une température est anormale, prévenez le chef, puis cochez l’action faite.',
        },
      ],
    },
    {
      cible: '[data-tuile="etiquettes"]',
      titre: 'Étiquettes',
      texte: 'Imprimez une étiquette pour chaque préparation mise en boîte.',
    },
    {
      cible: '[data-tuile="tracabilite"]',
      titre: 'Photos des étiquettes',
      texte: 'Photographiez l’étiquette des produits reçus ou ouverts.',
    },
    {
      cible: '[data-tuile="controles"]',
      titre: 'Contrôles',
      texte: 'Cochez chaque contrôle quand il est fait.',
    },
    {
      cible: '[data-tuile="releves"]',
      titre: 'Registre',
      texte: 'Retrouvez tous vos relevés, jour par jour. Vous pouvez les présenter en cas de contrôle.',
    },
  ],

  commande: [
    {
      cible: '.commande-choix',
      titre: 'Carte et rayons',
      texte: 'Choisissez une carte, puis affichez ses produits par rayon ou par plat.',
    },
    {
      cible: '.commande-plus',
      titre: 'Produits',
      texte: 'Touchez un produit pour l’ajouter à la commande. Touchez-le à nouveau pour augmenter la quantité.',
    },
    {
      cible: '.commande-saisie form',
      titre: 'Ajout à la main',
      texte: 'Ajoutez un produit qui ne figure pas sur la carte. Indiquez aussi sa quantité.',
    },
    {
      cible: ['.commande-feuille', '.commande-vue'],
      titre: 'Ma commande',
      texte: 'Vérifiez votre commande. Touchez une quantité pour la modifier.',
    },
    {
      cible: '.commande-pied .ui-btn--primary',
      titre: 'Envoyer',
      texte: 'Téléchargez la commande en PDF, imprimez-la ou copiez la liste dans un message.',
    },
  ],

  inventaire: [
    {
      cible: '[data-tuile="compte"]',
      titre: 'Compter le stock',
      texte: 'Commencez le comptage ou reprenez celui qui est en cours.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.cpt-total',
          titre: 'Avancement',
          texte: 'Suivez le nombre de produits déjà comptés.',
        },
        {
          cible: '.inv-zone-ligne',
          titre: 'Zones',
          texte: 'Ouvrez une zone pour compter ses produits.',
          fermer: RETOUR,
          dedans: [
            {
              cible: '.cpt-ligne',
              titre: 'Quantité comptée',
              texte: 'Indiquez la quantité en stock. Si elle n’a pas changé, touchez celle du dernier comptage.',
            },
            {
              cible: '.cpt-ajout',
              titre: 'Produit oublié',
              texte: 'Ajoutez un produit qui ne figure pas dans la liste.',
            },
          ],
        },
        {
          cible: '[data-tuto="inventaire-terminer"]',
          titre: 'Terminer le comptage',
          texte: 'Touchez ce bouton quand vous avez compté toutes les zones.',
        },
      ],
    },
    {
      cible: '[data-inventaire-carte]',
      titre: 'État de l’inventaire',
      texte: 'Vérifiez ce qu’il vous reste à compter dans chaque zone.',
    },
    {
      cible: '[data-tuile="ecarts"]',
      titre: 'Écarts et documents',
      texte: 'Comparez le stock compté au stock attendu. Vous retrouvez aussi vos anciens inventaires.',
    },
  ],

  pertes: [
    {
      cible: '[data-tuto="pertes-declarer"]',
      titre: 'Déclarer une perte',
      texte: 'Déclarez un produit dès que vous le jetez.',
      fermer: '[data-tuto="pertes-fermer"]',
      dedans: [
        {
          cible: '[data-tuto="pertes-produit"]',
          titre: 'Produit',
          texte: 'Écrivez le nom du produit. S’il figure dans votre catalogue, nous indiquons son prix.',
        },
        {
          cible: '[aria-labelledby="pertes-motif"]',
          titre: 'Motif',
          texte: 'Choisissez la raison de la perte.',
        },
        {
          cible: '[data-tuto="pertes-enregistrer"]',
          titre: 'Enregistrer la perte',
          texte: 'Enregistrez votre déclaration. Vous la retrouvez ensuite dans le registre.',
        },
      ],
    },
    {
      cible: '[data-perte-frequente]',
      titre: 'Produits fréquents',
      texte: 'Touchez un produit que vous jetez souvent. Il vous suffit ensuite de vérifier la quantité.',
    },
    {
      cible: '[data-pertes-couleurs]',
      titre: 'Valeur des pertes',
      texte: 'Suivez le coût de vos pertes. Vous voyez aussi les catégories les plus concernées.',
    },
    {
      cible: '.pertes-filtres',
      titre: 'Registre',
      texte: 'Cherchez une perte par produit ou par motif.',
    },
  ],

  catalogue: [
    {
      cible: ['.cat-tete .segmented-tabs', '.cat-tete .segmented-tabs-replie'],
      titre: 'Produits et fournisseurs',
      texte: 'Choisissez d’afficher vos produits ou vos fournisseurs.',
    },
    {
      cible: '.cat-filtres',
      titre: 'Recherche',
      texte: 'Cherchez un produit ou un fournisseur, puis choisissez une catégorie.',
    },
    {
      cible: ['.cat-ligne', '.tableau tbody tr'],
      titre: 'Prix des produits',
      texte: 'Vérifiez le prix de chaque produit. Nous l’utilisons pour calculer le coût de vos recettes.',
    },
    {
      cible: '[data-tuto="catalogue-nouveau"]',
      titre: 'Nouveau produit',
      texte: 'Ajoutez un produit avec son prix, son fournisseur et ses allergènes.',
    },
    {
      cible: '[data-geste="catalogue-importer"]',
      titre: 'Importer',
      texte: 'Importez tous vos produits en une seule fois depuis un fichier Excel.',
    },
  ],
};
