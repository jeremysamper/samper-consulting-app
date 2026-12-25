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
      texte: 'Cliquez sur le nom de la carte pour en choisir une autre.',
    },
    {
      cible: '.cf-tete .rg',
      titre: 'Catégories',
      texte: 'Cliquez sur une catégorie, par exemple « Desserts ».',
    },
    {
      cible: '.cf-tete [data-recherche-fiches]',
      titre: 'Recherche',
      texte: 'Écrivez le nom d’un plat, par exemple velouté.',
    },
    {
      cible: '.mo-ouvrir',
      titre: 'Plats',
      texte: 'Cliquez sur un plat pour ouvrir sa recette.',
      fermer: '.fr-retour',
      dedans: [
        {
          cible: '.fr-portions',
          titre: 'Nombre de portions',
          texte: 'Écrivez 20 pour 20 portions. Nous recalculons les quantités.',
        },
        {
          cible: '.fr-lignes > li',
          titre: 'Quantités',
          texte: 'Écrivez la quantité que vous avez, par exemple 3000 g. Nous recalculons la recette.',
        },
        {
          cible: '.fr-nom .fr-allergenes',
          titre: 'Allergènes',
          texte: 'Vérifiez ici les allergènes avant de répondre à un client.',
        },
        {
          cible: '[data-tuto="fiche-etiquette"]',
          titre: 'Étiquette DLC',
          texte: 'Cliquez sur « Étiquette DLC » pour imprimer la date limite.',
        },
      ],
    },
    {
      cible: '[data-geste="recettes-ajouter"]',
      titre: 'Ajouter',
      texte: 'Cliquez sur « Ajouter » pour créer un plat ou une fiche.',
    },
    {
      cible: '[data-geste="recettes-gerer"]',
      titre: 'Autres actions',
      texte: 'Cliquez ici pour exporter vos fiches en PDF ou chercher un allergène.',
    },
  ],

  mep: [
    {
      cible: '.mep-accueil-cartes .touches button',
      titre: 'Cartes',
      texte: 'Cliquez sur une carte pour préparer votre liste.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.mep-prep',
          titre: 'Recettes',
          texte: 'Cliquez sur chaque recette à préparer. Nous l’ajoutons à votre liste.',
        },
        {
          cible: ['.mep-feuille', '.mep-vue'],
          titre: 'Dans la liste',
          texte: 'Écrivez la quantité de chaque préparation, par exemple 2 kg.',
        },
        {
          cible: '.mep-pied .ui-btn--primary',
          titre: 'Terminé',
          texte: 'Cliquez sur « Terminé ». Votre liste est prête.',
        },
      ],
    },
    {
      cible: ['[data-tuto="mep-liste"]', '.mep-page .grille > button'],
      titre: 'Listes',
      texte: 'Cliquez sur une liste pour l’ouvrir. Vous voyez ce qui est déjà fait.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.mep-case',
          titre: 'Préparations',
          texte: 'Cochez une préparation quand elle est faite. Toute l’équipe le voit.',
        },
        {
          cible: '.mep-deux .groupe-titre',
          titre: 'Ordre de travail',
          texte: 'Commencez par « Urgent, non congelable ».',
        },
        {
          cible: '[id^="mep-jeter-"]',
          titre: 'Jeter',
          texte: 'Cliquez sur « Jeter » si vous jetez une préparation. Nous préparons la déclaration de perte.',
        },
      ],
    },
    {
      cible: '[data-tuto="mep-demain"]',
      titre: 'Mise en place de demain',
      texte: 'Cliquez sur « Mise en place de demain ». Nous vous proposons une liste selon vos ventes et les couverts prévus.',
    },
    {
      cible: '[data-tuto="mep-nouvelle"]',
      titre: 'Nouvelle liste',
      texte: 'Cliquez sur « Nouvelle liste », puis écrivez son nom, par exemple Brunch.',
    },
  ],

  kds: [
    {
      cible: '.kds-reperes',
      titre: 'Bons à faire',
      texte: 'Vous voyez ici les bons à faire et les bons en attente.',
    },
    {
      cible: '[data-kds-recap-bandeau]',
      titre: 'Récapitulatif',
      texte: 'Vous voyez ici le total par plat, par exemple 4 entrecôtes.',
    },
    {
      cible: '.kds-bon-tete',
      titre: 'Bon de la table',
      texte: 'Chaque table a son bon. Sa couleur change quand l’attente est longue.',
    },
    {
      cible: '[data-kds-allergies="oui"]',
      titre: 'Allergies',
      texte: 'Lisez les allergies avant de commencer les plats.',
    },
    {
      cible: '.kds-plat-geste',
      titre: 'Plats',
      texte: 'Cliquez sur un plat quand il est prêt. Cliquez à nouveau en cas d’erreur.',
    },
    {
      cible: '.kds-valider',
      titre: 'Valider',
      texte: 'Cliquez sur « Valider » quand tous les plats sont prêts.',
    },
    {
      cible: '.kds-tete .segmented-tab:last-child',
      titre: 'Terminés',
      texte: 'Cliquez sur « Terminés » pour rouvrir un bon en cas d’erreur.',
    },
    {
      cible: '[data-tuto="kds-plein"]',
      titre: 'Plein écran',
      texte: 'Cliquez ici pour afficher les bons sur tout l’écran.',
    },
  ],

  haccp: [
    {
      cible: '[data-haccp-action="releve"]',
      titre: 'Relevé des températures',
      texte: 'Cliquez sur « Faire un relevé » aux heures prévues.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.hr-ligne',
          titre: 'Température',
          texte: 'Écrivez la température lue sur l’appareil, par exemple 3.',
        },
        {
          cible: '[data-haccp-photo]',
          titre: 'Photo de l’afficheur',
          texte: 'Cliquez ici pour photographier l’afficheur. Nous lisons la température pour vous.',
        },
        {
          cible: '[data-haccp-enregistrer]',
          titre: 'Enregistrer',
          texte: 'Cliquez sur « Enregistrer ». Si une température est anormale, prévenez le chef, puis cochez l’action faite.',
        },
      ],
    },
    {
      cible: '[data-tuile="etiquettes"]',
      titre: 'Étiquettes',
      texte: 'Cliquez sur « Imprimer une étiquette », puis choisissez la préparation.',
    },
    {
      cible: '[data-tuile="tracabilite"]',
      titre: 'Photos des étiquettes',
      texte: 'Cliquez sur « Photographier une étiquette » quand vous recevez ou ouvrez un produit.',
    },
    {
      cible: '[data-tuile="controles"]',
      titre: 'Contrôles',
      texte: 'Cliquez sur « Cocher un contrôle » quand il est fait.',
    },
    {
      cible: '[data-tuile="releves"]',
      titre: 'Registre',
      texte: 'Cliquez sur « Registre » pour revoir vos relevés. Vous pouvez les présenter en cas de contrôle.',
    },
  ],

  commande: [
    {
      cible: '.commande-choix',
      titre: 'Carte et rayons',
      texte: 'Choisissez la carte, puis cliquez sur « Par rayon » ou « Par plat ».',
    },
    {
      cible: '.commande-plus',
      titre: 'Produits',
      texte: 'Cliquez sur un produit pour le commander. Cliquez à nouveau pour en ajouter.',
    },
    {
      cible: '.commande-saisie form',
      titre: 'Ajout à la main',
      texte: 'Écrivez par exemple 5 kg oignons, puis cliquez sur « Ajouter ».',
    },
    {
      cible: ['.commande-feuille', '.commande-vue'],
      titre: 'Ma commande',
      texte: 'Vérifiez votre commande. Cliquez sur une quantité pour la changer.',
    },
    {
      cible: '.commande-pied .ui-btn--primary',
      titre: 'Envoyer',
      texte: 'Cliquez sur « Envoyer ». Vous pouvez télécharger le PDF, imprimer la commande ou copier la liste.',
    },
  ],

  inventaire: [
    {
      cible: '[data-tuile="compte"]',
      titre: 'Compter le stock',
      texte: 'Cliquez sur « Compter le stock » pour commencer ou reprendre.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.cpt-total',
          titre: 'Avancement',
          texte: 'Vous voyez ici le nombre de produits comptés.',
        },
        {
          cible: '.inv-zone-ligne',
          titre: 'Zones',
          texte: 'Cliquez sur une zone, par exemple « Cave ».',
          fermer: RETOUR,
          dedans: [
            {
              cible: '.cpt-ligne',
              titre: 'Quantité comptée',
              texte: 'Écrivez la quantité en stock, par exemple 12. Si rien n’a changé, cliquez sur celle du dernier comptage.',
            },
            {
              cible: '.cpt-ajout',
              titre: 'Produit oublié',
              texte: 'Écrivez un produit qui n’est pas dans la liste, puis cliquez sur « Ajouter ».',
            },
          ],
        },
        {
          cible: '[data-tuto="inventaire-terminer"]',
          titre: 'Terminer le comptage',
          texte: 'Cliquez sur « Terminer le comptage » quand toutes les zones sont comptées.',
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
      texte: 'Cliquez sur « Écarts et documents » pour comparer le stock compté au stock attendu.',
    },
  ],

  pertes: [
    {
      cible: '[data-tuto="pertes-declarer"]',
      titre: 'Déclarer une perte',
      texte: 'Cliquez sur « Déclarer une perte » dès que vous jetez un produit.',
      fermer: '[data-tuto="pertes-fermer"]',
      dedans: [
        {
          cible: '[data-tuto="pertes-produit"]',
          titre: 'Produit',
          texte: 'Écrivez le produit, par exemple crème, puis choisissez-le dans la liste. Nous indiquons son prix.',
        },
        {
          cible: '[aria-labelledby="pertes-motif"]',
          titre: 'Motif',
          texte: 'Choisissez la raison, par exemple « Casse ».',
        },
        {
          cible: '[data-tuto="pertes-enregistrer"]',
          titre: 'Enregistrer la perte',
          texte: 'Cliquez sur « Enregistrer la perte ». Vous la retrouvez dans le registre.',
        },
      ],
    },
    {
      cible: '[data-perte-frequente]',
      titre: 'Produits fréquents',
      texte: 'Cliquez sur un produit que vous jetez souvent, puis vérifiez la quantité.',
    },
    {
      cible: '[data-pertes-couleurs]',
      titre: 'Valeur des pertes',
      texte: 'Vous voyez ici le coût de vos pertes et les catégories les plus concernées.',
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
      texte: 'Cliquez sur « Produits » ou « Fournisseurs ».',
    },
    {
      cible: '.cat-filtres',
      titre: 'Recherche',
      texte: 'Cherchez un produit, par exemple beurre, ou choisissez une catégorie.',
    },
    {
      cible: ['.cat-ligne', '.tableau tbody tr'],
      titre: 'Prix des produits',
      texte: 'Vérifiez le prix de chaque produit. Nous l’utilisons pour calculer le coût de vos recettes.',
    },
    {
      cible: '[data-tuto="catalogue-nouveau"]',
      titre: 'Nouveau produit',
      texte: 'Cliquez sur « Nouveau produit », puis écrivez son nom et son prix.',
    },
    {
      cible: '[data-geste="catalogue-importer"]',
      titre: 'Importer',
      texte: 'Cliquez sur « Importer » pour ajouter tous vos produits depuis un fichier Excel.',
    },
  ],
};
