// ─────────────────────────────────────────────────────────────────────────────
// Catalogue des widgets du tableau de bord : ce que chacun est, sans son
// composant (registre.js l'y ajoute). Fichier sans JSX, lu par les tests.
//
//   id           identifiant gardé dans la disposition (user_settings)
//   nom          nom affiché dans la galerie et le mode « Personnaliser »
//   description  une ligne pour la galerie
//   famille      rangement de la galerie (FAMILLES)
//   page         module ouvert par un toucher sur le widget, et son picto
//   ecran        (facultatif) écran du module ouvert avec lui
//   tailles      tailles que le widget sait rendre (TAILLES), dans l'ordre
//   origine      taille dans la disposition d'origine, par poste ; null : le
//                widget n'y est pas (il attend dans la galerie)
//   visible(c)   garde : vraie quand le rôle, le module et la donnée le
//                permettent (le contexte est calculé par TableauDeBord.jsx,
//                avec les gardes d'avant, inchangées)
// ─────────────────────────────────────────────────────────────────────────────

export const TAILLES = ['petit', 'moyen', 'grand', 'pleine'];
export const POSTES = ['ordinateur', 'tablette', 'telephone'];
export const NOMS_TAILLES = { petit: 'Petit', moyen: 'Moyen', grand: 'Grand', pleine: 'Pleine largeur' };

export const FAMILLES = [
  { id: 'aujourdhui', nom: "Aujourd'hui" },
  { id: 'equipe', nom: 'Équipe' },
  { id: 'salle', nom: 'Salle' },
  { id: 'cuisine', nom: 'Cuisine' },
  { id: 'gestion', nom: 'Gestion' },
  { id: 'hotel', nom: 'Hôtel' },
  { id: 'raccourcis', nom: 'Raccourcis' },
];

const partout = (taille) => ({ ordinateur: taille, tablette: taille, telephone: taille });

export const CATALOGUE = [
  {
    id: 'repere-couverts', nom: 'Couverts du jour', description: 'Voyez combien de couverts sont réservés pour chaque service aujourd’hui.',
    famille: 'aujourdhui', page: 'previsions', tailles: ['petit', 'moyen'], origine: partout('petit'),
    visible: (c) => c.reperes.includes('couverts'),
  },
  {
    id: 'repere-groupes', nom: 'Groupes du jour', description: 'Retrouvez les groupes que vous accueillez aujourd’hui.',
    famille: 'aujourdhui', page: 'groupes', tailles: ['petit', 'moyen'], origine: null,
    visible: (c) => c.reperes.includes('groupes'),
  },
  {
    id: 'repere-equipe', nom: 'Équipe du jour', description: 'Voyez qui travaille aujourd’hui et qui est absent.',
    famille: 'aujourdhui', page: 'planning', tailles: ['petit', 'moyen'], origine: null,
    visible: (c) => c.reperes.includes('equipe'),
  },
  // Mise en route d'un établissement neuf (lot A1) : consultant et patron,
  // jusqu'à « Terminer la mise en route ». Posée en tête à l'origine.
  {
    id: 'mise-en-route', nom: 'Mise en route', description: "Suivez les étapes pour préparer Jouanet avant l’arrivée de votre équipe.",
    famille: 'aujourdhui', page: 'demarrage', tailles: ['moyen', 'pleine'], origine: partout('pleine'),
    visible: (c) => Boolean(c.avecMiseEnRoute),
  },
  // Briefing du service (lot C3) : qui ouvre les réservations ou le planning.
  // Posé à l'origine seulement quand des couverts sont réservés aujourd'hui.
  {
    id: 'briefing', nom: 'Briefing du service', description: "Faites le point sur les réservations, l’équipe et les sujets à surveiller.",
    famille: 'aujourdhui', page: 'briefing', tailles: ['moyen', 'pleine'], origine: partout('pleine'),
    visible: (c) => Boolean(c.avecBriefing),
  },
  {
    id: 'pointage', nom: 'Mon service du jour', description: 'Pointez à votre arrivée et à votre départ.',
    famille: 'aujourdhui', page: 'planning', tailles: ['grand', 'pleine'], origine: partout('pleine'),
    visible: (c) => c.montrerPointage,
  },
  // Les sept prochains jours de la personne (22.12.2026, demandé par Jérémy),
  // sur les horaires que le tableau de bord lit déjà.
  {
    id: 'mes-horaires', nom: 'Mes horaires', description: 'Retrouvez vos services des sept prochains jours.',
    famille: 'aujourdhui', page: 'planning', ecran: 'horaires', tailles: ['moyen', 'pleine'], origine: partout('pleine'),
    visible: (c) => c.avecPlanning,
  },
  {
    id: 'a-faire', nom: 'À faire maintenant', description: 'Commencez par les tâches les plus urgentes de la journée.',
    famille: 'aujourdhui', page: null, tailles: ['moyen', 'grand', 'pleine'], origine: partout('pleine'),
    visible: () => true, avant: true,
  },
  {
    id: 'equipe', nom: 'Équipe du jour', description: 'Voyez qui est arrivé, qui est encore attendu et qui est absent aujourd’hui.',
    famille: 'equipe', page: 'planning', tailles: ['moyen', 'grand', 'pleine'], origine: partout('pleine'),
    visible: (c) => c.carteEquipe,
  },
  {
    id: 'semaine', nom: 'Couverts de la semaine', description: 'Retrouvez les couverts réservés pour les sept prochains jours.',
    famille: 'salle', page: 'previsions', tailles: ['petit', 'moyen', 'grand'], origine: { ordinateur: 'petit', tablette: 'petit', telephone: 'moyen' },
    visible: (c) => c.cartesCouverts, avant: true,
  },
  {
    id: 'reservations', nom: 'Réservations du jour', description: 'Consultez le nombre de couverts de chaque service aujourd’hui.',
    famille: 'salle', page: 'previsions', tailles: ['petit', 'moyen', 'grand'], origine: { ordinateur: 'petit', tablette: 'petit', telephone: 'moyen' },
    visible: (c) => c.cartesCouverts, avant: true,
  },
  {
    id: 'qui-travaille', nom: 'Équipe du jour', description: 'Voyez qui travaille à chaque service aujourd’hui et qui est absent.',
    famille: 'equipe', page: 'planning', tailles: ['grand', 'pleine'], origine: partout('pleine'),
    visible: (c) => c.equipeAPart,
  },
  {
    id: 'hotel', nom: 'Aujourd\'hui à l\'hôtel', description: 'Préparez les arrivées et les départs du jour et vérifiez l’état des chambres.',
    famille: 'hotel', page: 'hebergement', tailles: ['pleine'], origine: partout('pleine'),
    visible: (c) => c.avecHotel,
  },
  {
    id: 'mot-consultant', nom: 'Mot du consultant', description: 'Retrouvez le message que votre consultant adresse à toute l’équipe.',
    famille: 'aujourdhui', page: null, tailles: ['moyen', 'pleine'], origine: partout('pleine'),
    visible: (c) => c.motVisible,
  },
  {
    id: 'a-venir', nom: 'Récapitulatif', description: 'Faites le point sur la journée, demain et le reste de la semaine.',
    famille: 'aujourdhui', page: null, tailles: ['pleine'], origine: partout('pleine'),
    visible: () => true,
  },
  {
    id: 'chiffre-couverts', nom: 'Couverts réservés', description: 'Retrouvez le total des couverts réservés pour les sept prochains jours.',
    famille: 'gestion', page: 'previsions', tailles: ['petit', 'moyen'], origine: partout('petit'),
    visible: (c) => c.direction && c.avecCouvertsLus,
  },
  {
    id: 'chiffre-heures', nom: 'Heures planifiées', description: 'Consultez les heures prévues pour les sept prochains jours.',
    famille: 'gestion', page: 'planning', tailles: ['petit', 'moyen'], origine: partout('petit'),
    visible: (c) => c.direction && c.avecPlanning,
  },
  {
    id: 'chiffre-pertes', nom: 'Pertes du mois', description: 'Suivez le coût des pertes du mois et retrouvez celles qui restent à valider.',
    famille: 'gestion', page: 'pertes', tailles: ['petit', 'moyen'], origine: partout('petit'),
    visible: (c) => c.direction && c.avecPertes,
  },
  {
    id: 'chiffre-stock', nom: 'Stock valorisé', description: 'Retrouvez la valeur de votre stock au dernier inventaire.',
    famille: 'gestion', page: 'inventaire', tailles: ['petit', 'moyen'], origine: partout('petit'),
    visible: (c) => c.direction && c.avecStock,
  },
  // Temps gagné de la semaine (lot T, services/tempsGagneBareme.js) :
  // consultant et patron, lecture de temps_gagne aboutie. Posé à l'origine,
  // dans le groupe des chiffres, seulement quand la semaine a déjà un gain.
  {
    id: 'temps-gagne', nom: 'Temps gagné', description: 'Voyez combien de temps vous avez gagné cette semaine pour chaque tâche.',
    famille: 'gestion', page: null, tailles: ['petit', 'moyen', 'grand'], origine: partout('petit'),
    visible: (c) => c.direction && Boolean(c.avecTempsGagne),
  },
  {
    id: 'regularite', nom: 'Régularité de l\'équipe', description: 'Repérez les retards du jour et les soldes d’heures négatifs.',
    famille: 'gestion', page: 'planning', tailles: ['moyen', 'pleine'], origine: partout('pleine'),
    visible: (c) => c.direction && c.avecRegularite,
  },
  // Hausses de prix fournisseur : les hausses à voir de Factures & achats
  // (factures-achats/haussesTableau.js), pour la direction qui les voit dans
  // le module (droit « Régler les factures »), lecture aboutie. Un toucher
  // ouvre leur écran. Posé à l'origine seulement quand une hausse est à dire.
  // L'id reste celui du 18.11.2026 : les dispositions enregistrées le gardent.
  {
    id: 'hausses-prix', nom: 'Hausses de prix', description: 'Repérez les hausses de prix et voyez ce qu’elles changent au coût de vos recettes.',
    famille: 'gestion', page: 'achats', ecran: 'hausses', tailles: ['moyen', 'grand', 'pleine'], origine: partout('pleine'),
    visible: (c) => c.direction && Boolean(c.avecHaussesPrix),
  },
  // Widgets neufs (lot W), sur des données que le tableau de bord lit déjà.
  {
    id: 'haccp-releves', nom: 'Relevés HACCP du jour', description: 'Vérifiez quelle part des relevés de température a déjà été faite aujourd’hui.',
    famille: 'cuisine', page: 'haccp', tailles: ['petit', 'moyen'], origine: null,
    visible: (c) => c.avecReleves,
  },
  {
    id: 'pertes-semaines', nom: 'Pertes du mois, par semaine', description: 'Suivez les pertes déclarées ce mois-ci, semaine par semaine.',
    famille: 'cuisine', page: 'pertes', tailles: ['moyen', 'grand'], origine: null,
    visible: (c) => c.direction && c.avecPertesLues,
  },
  {
    id: 'groupes', nom: 'Groupes à venir', description: 'Préparez l’accueil des groupes attendus au cours des quatre prochaines semaines.',
    famille: 'salle', page: 'groupes', tailles: ['petit', 'moyen', 'grand', 'pleine'], origine: partout('petit'),
    visible: (c) => c.avecGroupesListe,
  },
  {
    id: 'absences', nom: 'Absences', description: 'Retrouvez les absences d’aujourd’hui et des sept prochains jours.',
    famille: 'equipe', page: 'planning', tailles: ['moyen', 'grand'], origine: null,
    visible: (c) => c.avecAbsences,
  },
  {
    id: 'messages', nom: 'Messages non lus', description: 'Retrouvez les messages que vous n’avez pas encore lus.',
    famille: 'equipe', page: 'messages', tailles: ['petit', 'moyen'], origine: null,
    visible: (c) => c.avecMessages,
  },
  // Points & boutique : seulement quand le système est allumé, que la personne
  // participe et que son solde est lu. Posé à l'origine avec les repères du
  // jour (la direction ne participe jamais).
  {
    id: 'mes-points', nom: 'Mes points', description: 'Consultez vos points et découvrez votre prochain cadeau.',
    famille: 'equipe', page: 'points', tailles: ['petit', 'moyen', 'grand'], origine: partout('petit'),
    visible: (c) => Boolean(c.avecPoints),
  },
  {
    id: 'raccourcis', nom: 'Raccourcis', description: 'Accédez aux modules que vous utilisez le plus souvent.',
    famille: 'raccourcis', page: null, tailles: ['petit', 'moyen', 'grand', 'pleine'], origine: null,
    visible: (c) => c.modulesDuMenu.length > 0,
  },
];

export const PAR_ID = new Map(CATALOGUE.map((w) => [w.id, w]));
