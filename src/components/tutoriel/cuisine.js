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
      texte: 'Choisissez la carte à afficher. La bibliothèque réunit toutes vos recettes.',
    },
    {
      cible: '.cf-tete .rg',
      titre: 'Catégories',
      texte: 'Affichez toute la carte, une seule catégorie ou les sous-recettes.',
    },
    {
      cible: '.cf-tete [data-recherche-fiches]',
      titre: 'Recherche',
      texte: 'Écrivez le nom d’un plat ou d’une recette pour le retrouver.',
    },
    {
      cible: '.mo-ouvrir',
      titre: 'Plats',
      texte: 'Touchez un plat pour ouvrir sa recette. Ses sous-recettes sont écrites juste en dessous.',
      fermer: '.fr-retour',
      dedans: [
        {
          cible: '.fr-portions',
          titre: 'Nombre de portions',
          texte: 'Changez le nombre de portions. Toutes les quantités suivent.',
        },
        {
          cible: '.fr-lignes > li',
          titre: 'Quantités',
          texte: 'Écrivez la quantité que vous avez pour recalculer la recette. La fiche enregistrée ne change pas.',
        },
        {
          cible: '.fr-nom .fr-allergenes',
          titre: 'Allergènes',
          texte: 'Vérifiez ici les allergènes du plat avant de répondre à un client.',
        },
        {
          cible: '[data-tuto="fiche-etiquette"]',
          titre: 'Étiquette DLC',
          texte: 'Imprimez l’étiquette de la préparation avec sa date limite.',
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
      texte: 'Touchez une carte pour remplir une liste avec ses recettes.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.mep-prep',
          titre: 'Recettes',
          texte: 'Touchez chaque recette à préparer. Elle s’ajoute à la liste et s’enregistre tout de suite.',
        },
        {
          cible: ['.mep-feuille', '.mep-vue'],
          titre: 'Dans la liste',
          texte: 'Retrouvez les préparations choisies. Vous pouvez régler les quantités ou en ajouter une à la main.',
        },
        {
          cible: '.mep-pied .ui-btn--primary',
          titre: 'Terminé',
          texte: 'Touchez ce bouton pour ouvrir la liste, prête à cocher.',
        },
      ],
    },
    {
      cible: ['[data-tuto="mep-liste"]', '.mep-page .grille > button'],
      titre: 'Listes',
      texte: 'Chaque liste montre son avancement. Touchez-la pour l’ouvrir.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.mep-case',
          titre: 'Préparations',
          texte: 'Cochez une préparation quand elle est faite. Toute l’équipe le voit aussitôt.',
        },
        {
          cible: '.mep-deux .groupe-titre',
          titre: 'Ordre de travail',
          texte: 'Commencez par ce qui ne se congèle pas. Préparez le reste en avance, les jours calmes.',
        },
        {
          cible: '[id^="mep-jeter-"]',
          titre: 'Jeter',
          texte: 'Déclarez ici une préparation jetée. Elle s’ajoute au registre des pertes.',
        },
      ],
    },
    {
      cible: '[data-tuto="mep-demain"]',
      titre: 'Mise en place de demain',
      texte: 'Nous vous proposons une liste à partir des ventes et des couverts prévus.',
    },
    {
      cible: '[data-tuto="mep-nouvelle"]',
      titre: 'Nouvelle liste',
      texte: 'Créez une liste vide avec son nom et sa date.',
    },
  ],

  kds: [
    {
      cible: '.kds-reperes',
      titre: 'Bons à faire',
      texte: 'Suivez ici les bons à faire et ceux qui attendent la suite.',
    },
    {
      cible: '[data-kds-recap-bandeau]',
      titre: 'Récapitulatif',
      texte: 'Lisez le total de chaque plat à sortir, toutes tables confondues.',
    },
    {
      cible: '.kds-bon-tete',
      titre: 'Bon de la table',
      texte: 'Chaque table a un seul bon. Sa couleur change quand l’attente devient longue.',
    },
    {
      cible: '[data-kds-allergies="oui"]',
      titre: 'Allergies',
      texte: 'Les allergies de la table sont écrites ici. Lisez-les avant de commencer.',
    },
    {
      cible: '.kds-plat-geste',
      titre: 'Plats',
      texte: 'Touchez un plat quand il est prêt. Touchez-le encore pour le remettre à faire.',
    },
    {
      cible: '.kds-valider',
      titre: 'Valider',
      texte: 'Validez quand tous les plats sont prêts. Si la table attend une suite, son bon passe à la fin.',
    },
    {
      cible: '.kds-tete .segmented-tab:last-child',
      titre: 'Terminés',
      texte: 'Retrouvez les bons terminés. Vous pouvez les rouvrir en cas d’erreur.',
    },
    {
      cible: '[data-tuto="kds-plein"]',
      titre: 'Plein écran',
      texte: 'Cachez le menu pour laisser toute la place aux bons.',
    },
  ],

  haccp: [
    {
      cible: '[data-haccp-action="releve"]',
      titre: 'Relevé des températures',
      texte: 'Relevez les températures aux heures indiquées. Touchez ce bouton pour commencer.',
      fermer: RETOUR,
      dedans: [
        {
          cible: '.hr-ligne',
          titre: 'Température',
          texte: 'Écrivez la température lue sur l’appareil. La plage à respecter est écrite sous son nom.',
        },
        {
          cible: '[data-haccp-photo]',
          titre: 'Photo de l’afficheur',
          texte: 'Vous pouvez aussi prendre l’afficheur en photo. Nous lisons la température pour vous.',
        },
        {
          cible: '[data-haccp-enregistrer]',
          titre: 'Enregistrer',
          texte: 'Enregistrez votre relevé. Si une température est anormale, cochez l’action faite et prévenez le chef.',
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
      texte: 'Gardez en photo l’étiquette de chaque produit reçu.',
    },
    {
      cible: '[data-tuile="controles"]',
      titre: 'Contrôles',
      texte: 'Cochez les contrôles du jour quand ils sont faits.',
    },
    {
      cible: '[data-tuile="releves"]',
      titre: 'Registre',
      texte: 'Retrouvez les relevés jour par jour. Ils servent de preuve en cas de contrôle.',
    },
  ],

  commande: [
    {
      cible: '.commande-choix',
      titre: 'Carte et rayons',
      texte: 'Choisissez la carte, puis rangez ses produits par rayon ou par plat.',
    },
    {
      cible: '.commande-plus',
      titre: 'Produits',
      texte: 'Touchez un produit pour le commander. Chaque toucher augmente la quantité.',
    },
    {
      cible: '.commande-saisie form',
      titre: 'Ajout à la main',
      texte: 'Écrivez un produit et sa quantité pour l’ajouter à la commande.',
    },
    {
      cible: ['.commande-feuille', '.commande-vue'],
      titre: 'Ma commande',
      texte: 'Relisez votre commande. Touchez une quantité pour la corriger.',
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
      texte: 'Touchez ici pour commencer ou continuer le comptage.',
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
              texte: 'Écrivez la quantité en stock. Vous pouvez aussi toucher celle du dernier comptage pour la reprendre.',
            },
            {
              cible: '.cpt-ajout',
              titre: 'Produit oublié',
              texte: 'Ajoutez un produit qui manque dans la liste.',
            },
          ],
        },
        {
          cible: '[data-tuto="inventaire-terminer"]',
          titre: 'Terminer le comptage',
          texte: 'Validez l’inventaire quand toutes les zones sont comptées.',
        },
      ],
    },
    {
      cible: '[data-inventaire-carte]',
      titre: 'État de l’inventaire',
      texte: 'Voyez ce qui est compté et ce qui reste à compter dans chaque zone.',
    },
    {
      cible: '[data-tuile="ecarts"]',
      titre: 'Écarts et documents',
      texte: 'Comparez le stock compté au stock attendu et retrouvez vos anciens inventaires.',
    },
  ],

  pertes: [
    {
      cible: '[data-tuto="pertes-declarer"]',
      titre: 'Déclarer une perte',
      texte: 'Touchez ce bouton dès que vous jetez un produit.',
      fermer: '[data-tuto="pertes-fermer"]',
      dedans: [
        {
          cible: '[data-tuto="pertes-produit"]',
          titre: 'Produit',
          texte: 'Écrivez le nom du produit. Son prix se remplit s’il est dans votre catalogue.',
        },
        {
          cible: '[aria-labelledby="pertes-motif"]',
          titre: 'Motif',
          texte: 'Choisissez la raison de la perte.',
        },
        {
          cible: '[data-tuto="pertes-enregistrer"]',
          titre: 'Enregistrer la perte',
          texte: 'Enregistrez votre déclaration. Elle s’ajoute au registre.',
        },
      ],
    },
    {
      cible: '[data-perte-frequente]',
      titre: 'Produits fréquents',
      texte: 'Touchez un produit souvent jeté pour le déclarer plus vite. Vérifiez seulement la quantité.',
    },
    {
      cible: '[data-pertes-couleurs]',
      titre: 'Valeur des pertes',
      texte: 'Suivez ce que coûtent les pertes et les catégories les plus touchées.',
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
      texte: 'Passez de la liste des produits à celle des fournisseurs.',
    },
    {
      cible: '.cat-filtres',
      titre: 'Recherche',
      texte: 'Cherchez un produit ou un fournisseur, puis choisissez une catégorie.',
    },
    {
      cible: ['.cat-ligne', '.tableau tbody tr'],
      titre: 'Prix des produits',
      texte: 'Vérifiez le prix et le fournisseur de chaque produit. Ils servent à calculer le coût de vos recettes.',
    },
    {
      cible: '[data-tuto="catalogue-nouveau"]',
      titre: 'Nouveau produit',
      texte: 'Ajoutez un produit avec son prix, son fournisseur et ses allergènes.',
    },
    {
      cible: '[data-geste="catalogue-importer"]',
      titre: 'Importer',
      texte: 'Ajoutez tous vos produits en une fois depuis un fichier Excel.',
    },
  ],
};
