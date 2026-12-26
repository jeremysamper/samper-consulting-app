import { RENVOIS, SECTIONS, MODULES, ouvreLeModule, renvoisVisibles, sectionsVisibles } from './registreReglages.js';
import { peutSaisirHaccp } from '../haccp/gardesHaccp.js';
import { peutReglerPourboires } from '../caisse/gardesCaisse.js';
import { peutGererCartes } from '../recettes/gardesRecettes.js';
import { normalizeSearch, searchTokens } from '../../utils/searchText.js';

// ─────────────────────────────────────────────────────────────────────────────
// Navigation de la page des réglages (03.12.2026) : la projection de
// présentation du registre. Le registre (registreReglages.js) garde les
// sections, leurs gardes, leurs écrans et leurs signaux ; ce fichier dit où
// chacune se range et comment on la trouve, sans rien ouvrir à personne.
//
//   Réglages → sujet → destination utile
//
// Huit sujets au plus sur l'index, plus l'accès direct à Mon compte. Chaque
// section a un domicile (un sujet, un groupe) ; une destination précise
// (« Pourboires », « Thème ») ouvre la section de son domicile sur un repère
// (`cible`, data-reglage-ancre dans l'écran monté), et réutilise son
// formulaire. La donnée, son responsable et sa portée restent ceux de l'écran.
//
// Visibilité : une destination n'est visible que si la section qui la porte
// l'est (même garde, jamais recopiée), et si sa garde propre passe quand
// l'écran en a une plus fine (pourboires). Tout se calcule avant la recherche,
// sans appel réseau : un réglage d'un autre site ou d'un rôle plus large
// n'apparaît jamais, même brièvement.
//
// Recherche : titre métier, alias exacts, mots-clés, détail et chemin, avec
// les variantes de « QR code », de « no-show » et de « hors ligne » ramenées à
// un seul mot. Le texte cherché est celui de la navigation, jamais une donnée
// des maisons. Un mot cherché ici sans qu'aucun réglage le porte
// (« imprimante », « étiquette ») reçoit une phrase qui le dit (SANS_REGLAGE).
// ─────────────────────────────────────────────────────────────────────────────

// Portée d'un réglage, dite avant le contrôle et sur un résultat quand elle
// décide de l'étendue d'une modification.
export const PORTEES = {
  appareil: { court: 'Cet appareil' },
  personne: { court: 'Pour vous' },
  maison: { court: "Toute l'équipe" },
};

const consultant = (ctx) => ctx?.user?.role === 'consultant';
const gardeCartes = (ctx) => ouvreLeModule('cartes')(ctx) && peutGererCartes(ctx?.user?.role);

// Présentation des sections : titre de la ligne (le registre garde son
// libellé), titre du résultat quand il nomme une action, alias exacts,
// entrée commune (pilules) et onglet dans cette entrée.
const PRESENTATION = {
  mon_compte: { alias: ['mon compte', 'compte', 'profil', 'mot de passe', 'mon code pin', 'mon code de pointage', 'code personnel'] },
  apparence: { titre: 'Thème et confort visuel', alias: ['apparence', 'confort visuel', 'affichage'] },
  langue: { titre: "Langue d’affichage", alias: ['langue', 'traduction', 'anglais', 'english', 'espanol', 'deutsch', 'italiano', 'portugues'] },
  demarrage: { entree: 'demarrage_gestes', onglet: 'Démarrage', alias: ['page de demarrage', 'page au demarrage', 'accueil'] },
  menu_gestes: { entree: 'demarrage_gestes', onglet: 'Menu et gestes', alias: ['geste de retour', 'menu deplie', 'presentation du menu'] },
  mise_a_jour: { titre: "Mise à jour de l'app", alias: ['mise a jour', 'mises a jour', 'version', "version de l'app", 'forcer la mise a jour', "actualiser l'app", "recharger l'app"] },
  menu_perso: { titre: 'Mon menu', alias: ['menu', 'mon menu', 'ma navigation', 'ranger mes modules'] },
  menu_maison: { titre: "Navigation de l'équipe", alias: ['menu', "menu de l'etablissement", 'navigation commune', "navigation de l'equipe"] },
  logo: { alias: ['logo', 'logo de la maison', 'image de la maison'] },
  qr_permanents: { alias: ['qr permanent', 'qr permanents', 'carte digitale', 'qr imprime', 'destination du qr', 'changer la destination', 'passages qr'] },
  notifications: { titre: 'Notifications sur cet appareil', alias: ['notification', 'notifications', 'push'] },
  roles: { entree: 'comptes', onglet: 'Utilisateurs' },
  parametres: { entree: 'comptes', onglet: 'Établissement' },
  premiere_configuration: { alias: ['mise en route', 'premiere configuration', 'configurer', 'configuration'] },
  taxes_maison: { alias: ['tva', 'taxes', 'taux de tva', 'taxe'] },
  horaires_fermetures: { alias: ['horaires', 'fermetures', 'vacances', 'jours de fermeture'] },
  reprendre_reglages: { alias: ['copier les reglages', 'reprendre', 'autre etablissement'] },
  planning_groupes: { titre: "Catégories de l’équipe", alias: ['categories', 'categorie', "categories de l'equipe", 'salle', 'cuisine', 'groupes du planning', "roles d'office"] },
  planning_pointage: { titre: 'Pointage et borne', alias: ['borne de pointage', 'borne', 'badgeuse', 'pointage'] },
  points: { titre: 'Points et boutique', alias: ['points', 'boutique'] },
  caisse: { titre: 'Réglages de la caisse', alias: ['caisse', 'reglages de la caisse'] },
  reservation_en_ligne: { titre: 'Réservation de table en ligne', alias: ['reservation en ligne', 'reservation de table'] },
  plan_salle: { titre: 'Plan de salle', alias: ['plan de salle', 'tables', 'salle'] },
  previsions_couverts: { titre: 'Prévision des couverts', alias: ['prevision', 'couverts'] },
  groupes: { titre: 'Groupes : alertes et types', alias: ['groupes'] },
  fiches_salle: { alias: ['fiches salle', 'fiche salle'] },
  cartes: { titre: 'Cartes du restaurant', alias: ['menu', 'carte du restaurant', 'cartes', 'recettes'] },
  mep: { alias: ['mise en place', 'mep'] },
  kds: { titre: 'Passe et KDS', alias: ['kds', 'passe', 'ecran cuisine'] },
  haccp: { alias: ['haccp', 'temperatures', 'thermometre', 'frigo'] },
  sop: { titre: 'Procédures (SOP)', alias: ['sop', 'procedures', 'procedure'] },
  inventaire_gerer: { alias: ['inventaire', 'stock'] },
  pertes: { alias: ['pertes', 'gaspillage'] },
  catalogue: { alias: ['catalogue', 'unites'] },
  hebergement_tarifs: { titre: 'Tarifs et taxes', alias: ['tarifs', 'taxe de sejour', 'hesta'] },
  hebergement_chambres: { titre: 'Chambres', alias: ['chambres', 'chambre'] },
  etages: { titre: 'Étages et ménage', alias: ['etages', 'menage', 'linge'] },
  demandes: { titre: 'Demandes des hôtes', alias: ['demandes', 'demandes courantes'] },
  repas: { titre: 'Repas et room service', alias: ['room service', 'repas', 'petit-dejeuner'] },
  spa_en_ligne: { titre: 'Réservation des soins en ligne', alias: ['spa', 'reservation spa en ligne'] },
  spa_emails: { titre: 'E-mails du spa', alias: ['e-mails du spa', 'email spa'] },
  activites_forfaits: { titre: "Forfaits d'activités", alias: ['forfaits', 'activites'] },
  passations_taches: { titre: 'Tâches récurrentes', alias: ['passations', 'taches recurrentes'] },
  technique_equipements: { titre: 'Équipements suivis', alias: ['equipements', 'technique'] },
  technique_plans: { titre: 'Plans de préventif', alias: ['preventif', 'maintenance'] },
  achats_hausses: { alias: ['hausses de prix', 'hausse'] },
  achats_paiement: { alias: ['conditions de paiement', 'echeance fournisseur'] },
  achats_categories: { alias: ['categories de charges', 'charges fixes'] },
  comptabilite: { titre: 'Comptabilité et TVA', alias: ['comptabilite', 'tva', 'fiduciaire'] },
  groupes_facturation: { titre: 'Facturation des groupes : devis et factures', alias: ['devis', 'facture groupe', 'factures des groupes'] },
  factures_textes: { titre: 'Facturation consultant : textes du document', alias: ['facturation consultant'] },
  factures_email: { titre: "Facturation consultant : e-mail d’envoi", alias: ['e-mail de facture'] },
  objectifs: { alias: ['objectifs', 'cible', 'budget', 'marge'] },
  statistiques: { alias: ['statistiques', 'stats'] },
  journal: { alias: ['journal', "journal d'activite"] },
  alertes: { titre: "Règles d’alerte de votre établissement", alias: ['alertes', 'alerte', "regles d'alerte"] },
  connexions: { alias: ['connexions', 'lightspeed', 'brevo', 'integrations', 'integration'] },
};

// Entrées communes : deux sections réglées l'une près de l'autre, une seule
// ligne, et leurs pilules à l'ouverture.
const ENTREES = {
  demarrage_gestes: { titre: 'Démarrage, menu et gestes', detail: "Choisissez la page d’accueil, la présentation du menu et le geste de retour." },
  comptes: {
    titre: 'Comptes', detail: "Gérez les identifiants et accès de l’équipe et de l’établissement. Choisissez les modules disponibles.",
    alias: ['comptes', 'utilisateurs', 'personnes', 'roles', 'acces', 'droits', 'permissions', 'code pin', 'codes pin', 'pin'],
  },
};

// Destinations précises : une section ouverte sur un repère, un renvoi vers
// un module, ou la carte interactive (choix de la carte, puis Cartes &
// Recettes). `resultat` nomme l'action dans la recherche ; `scan` dit ce que
// le client obtient en scannant ; `action` est le libellé de la ligne.
const PRECISES = {
  // ── QR codes et liens : ce que le client ouvre en scannant ──
  // QR permanents (lot 1b, 16.12.2026) : l'adresse imprimée ne change
  // jamais, sa destination se règle dans la section qr_permanents.
  qr_imprimes: {
    section: 'qr_permanents',
    titre: 'Carte digitale et QR codes', resultat: "Changer la destination d’un QR imprimé", scan: 'Choisissez la page à ouvrir. Inutile de réimprimer votre QR code.', action: 'Gérer les QR',
    alias: ['qr', 'qr permanent', 'qr permanents', 'carte digitale', 'qr imprime', 'destination du qr', 'changer la destination', 'telecharger le qr'],
  },
  qr_carte: {
    carte: ['publication'], garde: gardeCartes,
    titre: 'Carte du restaurant', resultat: 'Partager la carte du restaurant', scan: 'Retrouvez la carte publiée pour la partager avec vos clients.', action: 'Choisir la carte',
    alias: ['qr', 'qr carte', 'carte qr', 'qr menu', 'menu qr', 'partager la carte', 'carte en ligne', 'carte interactive'],
  },
  qr_chevalet: {
    carte: ['qr-tables', 'publication'], garde: gardeCartes,
    titre: 'Chevalets de table', resultat: 'Imprimer un chevalet de table', scan: 'Vos clients ouvrent la carte et leur table est reconnue automatiquement.', action: 'Choisir le chevalet',
    alias: ['qr', 'qr table', 'chevalet', 'chevalet table', 'chevalet de table', 'qr des tables', 'table qr', 'reimprimer un chevalet', 'imprimer un chevalet'],
  },
  qr_commande: {
    section: 'caisse', cible: 'qr',
    titre: 'Commande par QR', resultat: 'Prendre des commandes par QR', scan: "Vos clients peuvent passer commande en scannant l’affiche de votre établissement.", action: "Voir l'affiche",
    alias: ['qr', 'commande qr', 'qr commande', 'commande par qr', 'commander par qr', 'affiche qr'],
  },
  qr_resa_table: {
    section: 'reservation_en_ligne', cible: 'diffusion',
    titre: 'Réservation de table', resultat: 'Faire réserver une table', scan: 'Vos clients peuvent réserver une table au restaurant.', action: 'Voir le QR',
    alias: ['qr', 'qr table', 'qr reservation', 'qr reservation table', 'qr reserver une table', 'reserver une table', 'reservation table', 'qr resa'],
  },
  qr_resa_spa: {
    section: 'spa_en_ligne', cible: 'diffusion',
    titre: 'Réservation de soin', resultat: 'Faire réserver un soin', scan: 'Vos clients peuvent réserver un soin au spa.', action: 'Voir le QR',
    alias: ['qr', 'qr spa', 'spa qr', 'qr soin', 'reserver un soin', 'reservation spa', 'qr reservation spa'],
  },
  qr_chambre: {
    section: 'demandes', cible: 'qr-chambres',
    titre: 'Demandes en chambre', resultat: 'Recevoir une demande en chambre', scan: "Vos hôtes peuvent envoyer une demande à la réception.", action: 'Voir les QR des chambres',
    alias: ['qr', 'qr chambre', 'chambre qr', 'qr des chambres', 'demande en chambre'],
  },
  // ── Autres QR : nommés, après les supports clients ──
  qr_facture_groupes: {
    section: 'groupes_facturation', secondaire: true,
    titre: 'QR-facture des groupes', scan: 'Retrouvez le bulletin de paiement de vos devis et factures de groupe.', action: 'Ouvrir',
    alias: ['qr facture', 'qr-facture', 'bulletin qr', 'paiement facture', 'qr facture groupe'],
  },
  qr_facture_consultant: {
    section: 'factures_textes', secondaire: true,
    titre: 'QR-facture des factures consultant', scan: 'Retrouvez le bulletin de paiement de chaque client.', action: 'Ouvrir',
    alias: ['qr facture', 'qr-facture', 'bulletin qr', 'paiement facture'],
  },
  qr_connexion: {
    section: 'mon_compte', secondaire: true, garde: consultant,
    titre: 'Double authentification', scan: "Vous pouvez régler ce code dans votre compte. Il ne s’affiche pas ici.", action: 'Ouvrir',
    alias: ['qr connexion', 'qr de connexion', '2fa', 'authentification', 'double authentification', 'totp'],
  },

  // ── Salle et caisse : les sous-réglages de la caisse ──
  caisse_pourboires: {
    section: 'caisse', cible: 'pourboires', garde: (ctx) => peutReglerPourboires(ctx?.user?.role),
    titre: 'Pourboires', resultat: 'Régler les pourboires', detail: "Choisissez comment répartir les pourboires entre les catégories de votre équipe.",
    alias: ['pourboire', 'pourboires', 'tip', 'tips', 'partage des pourboires'],
  },
  caisse_no_show: {
    section: 'caisse', cible: 'no_show',
    titre: 'Absences clients (no-show)', resultat: 'Régler le délai de no-show', detail: "Fixez le délai après l’heure de réservation pour signaler qu’aucun ticket n’a été ouvert.",
    alias: ['no show', 'client absent', 'clients absents', 'absence client', 'absences clients'],
  },
  caisse_paiement: {
    section: 'caisse', cible: 'paiement',
    titre: 'Moyens de paiement', resultat: 'Régler les moyens de paiement', detail: "Choisissez les moyens de paiement à proposer au moment d’encaisser.",
    alias: ['paiement', 'moyens de paiement', 'twint', 'especes'],
  },
  caisse_terminal: {
    section: 'caisse', cible: 'terminal',
    titre: 'Terminal de paiement', resultat: 'Relier le terminal de paiement', detail: 'Retrouvez le terminal de paiement relié à votre caisse.',
    alias: ['tpe', 'terminal', 'terminal de paiement', 'sumup', 'mypos', 'adyen'],
  },
  // Trouvées par la recherche seulement (09.12.2026) : « formation » ne
  // rendait que le mode test d'un poste, « hors ligne » la réservation en
  // ligne. La formation de la maison s'ouvre dans l'onglet « Mode test », par
  // le consultant seul (la base refuse les autres rôles) ; les espèces sans
  // réseau se règlent dans « TVA et clôture », à leur repère.
  caisse_formation: {
    section: 'caisse', cible: 'test', garde: consultant, recherche: true,
    titre: 'Formation de la maison', resultat: 'Commencer ou terminer la formation de votre établissement',
    detail: 'Entraînez-vous sur tous les postes sans modifier vos chiffres.',
    alias: ['formation', 'mode formation', 'formation de la maison'],
  },
  caisse_hors_ligne: {
    section: 'caisse', cible: 'especes-sans-reseau', recherche: true,
    titre: 'Espèces sans réseau', resultat: 'Encaisser en espèces sans réseau',
    detail: "Vous pouvez encaisser les espèces même sans connexion.",
    alias: ['hors ligne', 'sans reseau', 'hors connexion', 'offline', 'especes sans reseau'],
  },

  // ── Apparence : chaque choix de la section, trouvé par son nom ──
  apparence_theme: {
    section: 'apparence', cible: 'theme', recherche: true,
    titre: 'Thème', resultat: 'Changer le thème', alias: ['theme', 'mode sombre', 'sombre', 'mode clair', 'clair', 'dark', 'dark mode', 'nuit'],
  },
  apparence_texte: {
    section: 'apparence', cible: 'texte', recherche: true,
    titre: 'Taille du texte', resultat: 'Agrandir le texte', alias: ['taille du texte', 'agrandir le texte', 'grossir le texte', 'texte plus grand', 'police', 'ecriture'],
  },
  apparence_densite: {
    section: 'apparence', cible: 'densite', recherche: true,
    titre: 'Densité', resultat: 'Régler la densité', alias: ['densite', 'compact', 'espacement'],
  },
  apparence_couleur: {
    section: 'apparence', cible: 'couleur', recherche: true,
    titre: 'Couleur des actions', resultat: 'Changer la couleur des actions dans Jouanet', alias: ['couleur', 'couleur des actions', 'couleur des boutons'],
  },
  apparence_animations: {
    section: 'apparence', cible: 'animations', recherche: true,
    titre: 'Animations', resultat: 'Réduire les animations', alias: ['animations', 'mouvement', 'reduire les animations'],
  },
  apparence_contraste: {
    section: 'apparence', cible: 'contraste', recherche: true,
    titre: 'Contraste', resultat: 'Renforcer le contraste', alias: ['contraste', 'contraste renforce', 'lisibilite'],
  },
  // La seconde pilule de Comptes, trouvée par ce qu'elle règle.
  compte_etablissement: {
    section: 'parametres', recherche: true,
    titre: "Compte de l'établissement", detail: 'Retrouvez la fiche de l’établissement, son identifiant, ses comptes affichés, ses appareils connectés et ses modules.',
    alias: ['etablissement', 'etablissements', 'parametres', 'modules', "modules de l'etablissement", 'activer un module', 'nom des modules', "connexion de l'etablissement", "compte de l'etablissement", 'identifiant', 'tablette partagee', 'poste partage', 'appareils connectes', 'comptes affiches', 'comptes masques', 'adresse', 'telephone', 'raison sociale', 'identite legale', 'identite de facturation', 'numero de tva', 'iban', 'semaine de travail', 'heures par semaine'],
  },
  mon_compte_code: {
    section: 'mon_compte', cible: 'code-pin', recherche: true,
    titre: 'Mon code PIN', resultat: 'Changer mon code PIN', detail: 'C’est le code que vous saisissez pour entrer sur les appareils de l’établissement et pour pointer.',
    alias: ['mon code pin', 'code de pointage', 'mon code', 'code personnel', 'code borne'],
  },
};

// Les renvois du registre (petits réglages rendus à leur module) : titre de
// la ligne et alias. Leur garde et leur page restent ceux du registre.
const PRESENTATION_RENVOIS = {
  renvoi_groupes_menus: { titre: 'Menus de groupe', resultat: 'Composer les menus de groupe', alias: ['menu', 'menus de groupe', 'menu groupe'] },
  renvoi_planning_masques: { titre: 'Personnes masquées du planning', alias: ['masquer', 'personnes masquees'] },
  // « formation » reste dans les mots-clés du renvoi : le mot nomme d'abord
  // la formation de la maison, pour qui peut l'ouvrir.
  renvoi_caisse_mode_test: { titre: 'Poste en mode test', resultat: 'Passer un poste en mode test', alias: ['mode test'] },
};

// Les sujets, dans l'ordre de l'index. `exemples` : un mot et les
// destinations qu'il nomme ; un mot n'apparaît que si l'une d'elles est
// visible (aucun exemple n'annonce ce que la personne ne peut pas ouvrir).
// Un groupe qui porte `portee` dit l'étendue de ses réglages (Apparence).
export const SUJETS = [
  {
    id: 'qr', libelle: 'QR codes et liens',
    alias: ['qr', 'qr codes et liens', 'liens', 'supports clients', 'support client', 'imprimer un qr'],
    exemples: [['Carte', ['qr_imprimes', 'qr_carte']], ['chevalets', ['qr_chevalet']], ['commande', ['qr_commande']], ['réservation', ['qr_resa_table', 'qr_resa_spa']], ['chambres', ['qr_chambre']], ['factures', ['qr_facture_groupes', 'qr_facture_consultant']]],
    groupes: [
      { id: 'clients', libelle: null, items: ['qr_imprimes', 'qr_carte', 'qr_chevalet', 'qr_commande', 'qr_resa_table', 'qr_resa_spa', 'qr_chambre'] },
      { id: 'autres', libelle: 'Autres usages du QR', items: ['qr_facture_groupes', 'qr_facture_consultant', 'qr_connexion'] },
    ],
  },
  {
    id: 'apparence', libelle: 'Apparence et navigation',
    alias: ['visuel', 'apparence', 'apparence et navigation', 'navigation', 'affichage'],
    exemples: [['Thème', ['apparence']], ['texte', ['apparence']], ['menus', ['menu_perso', 'menu_maison', 'demarrage_gestes']], ['logo', ['logo']], ['langue', ['langue']], ['mise à jour', ['mise_a_jour']]],
    groupes: [
      { id: 'appareil', libelle: 'Sur cet appareil', portee: 'appareil', items: ['apparence', 'langue', 'demarrage_gestes'] },
      { id: 'version', libelle: "Mise à jour de l'app", portee: 'appareil', items: ['mise_a_jour'] },
      { id: 'moi', libelle: 'Pour moi dans cet établissement', portee: 'personne', items: ['menu_perso'] },
      { id: 'equipe', libelle: "Pour toute l'équipe", portee: 'maison', items: ['logo', 'menu_maison'] },
    ],
    recherche: ['apparence_theme', 'apparence_texte', 'apparence_densite', 'apparence_couleur', 'apparence_animations', 'apparence_contraste'],
  },
  {
    id: 'equipe', libelle: 'Établissement et équipe',
    alias: ['etablissement', 'equipe', 'etablissement et equipe', 'maison'],
    exemples: [['Horaires', ['horaires_fermetures', 'planning_modeles']], ['comptes', ['comptes']], ['planning', ['planning_modeles', 'planning_groupes', 'planning_contrats', 'planning_pointage']], ['points', ['points']], ['reprise', ['reprendre_reglages']]],
    groupes: [
      { id: 'maison', libelle: 'Établissement', items: ['comptes', 'premiere_configuration', 'horaires_fermetures', 'qr_permanents', 'reprendre_reglages'] },
      { id: 'planning', libelle: 'Planning', items: ['planning_modeles', 'planning_groupes', 'planning_contrats', 'planning_pointage', 'renvoi_planning_masques'] },
      { id: 'points', libelle: 'Points', items: ['points'] },
    ],
    recherche: ['compte_etablissement'],
  },
  {
    id: 'salle', libelle: 'Salle et caisse',
    alias: ['salle', 'salle et caisse', 'service'],
    exemples: [['Tables', ['plan_salle']], ['caisse', ['caisse']], ['paiements', ['caisse_paiement']], ['pourboires', ['caisse_pourboires']], ['réservations', ['reservation_en_ligne']], ['groupes', ['groupes', 'renvoi_groupes_menus']]],
    groupes: [
      { id: 'caisse', libelle: 'Caisse', items: ['caisse', 'caisse_paiement', 'caisse_pourboires', 'caisse_no_show', 'caisse_terminal', 'qr_commande', 'renvoi_caisse_mode_test'] },
      { id: 'reservations', libelle: 'Réservations', items: ['reservation_en_ligne', 'plan_salle', 'previsions_couverts', 'qr_resa_table'] },
      { id: 'groupes', libelle: 'Groupes et fiches salle', items: ['groupes', 'renvoi_groupes_menus', 'fiches_salle'] },
    ],
    recherche: ['caisse_formation', 'caisse_hors_ligne'],
  },
  {
    id: 'cuisine', libelle: 'Cuisine et stocks',
    alias: ['cuisine', 'cuisine et stocks', 'stocks'],
    exemples: [['Recettes', ['cartes']], ['passe', ['kds']], ['inventaire', ['inventaire_gerer']], ['HACCP', ['haccp']], ['pertes', ['pertes']], ['mise en place', ['mep']]],
    groupes: [
      { id: 'cartes', libelle: 'Cartes et recettes', items: ['cartes'] },
      { id: 'production', libelle: 'Production', items: ['mep', 'kds', 'haccp', 'sop'] },
      { id: 'stocks', libelle: 'Stocks', items: ['inventaire_gerer', 'pertes', 'catalogue'] },
    ],
  },
  {
    id: 'hotel', libelle: 'Hôtel et spa',
    alias: ['hotel', 'hotel et spa', 'hebergement'],
    exemples: [['Chambres', ['hebergement_chambres']], ['soins', ['spa_en_ligne']], ['demandes', ['demandes']], ['activités', ['activites_forfaits']], ['tarifs', ['hebergement_tarifs']], ['maintenance', ['technique_equipements', 'technique_plans']]],
    groupes: [
      { id: 'hebergement', libelle: 'Hébergement', items: ['hebergement_tarifs', 'hebergement_chambres', 'etages', 'demandes', 'repas', 'qr_chambre'] },
      { id: 'spa', libelle: 'Spa', items: ['spa_en_ligne', 'spa_emails', 'qr_resa_spa'] },
      { id: 'activites', libelle: 'Activités et maintenance', items: ['activites_forfaits', 'passations_taches', 'technique_equipements', 'technique_plans'] },
    ],
  },
  {
    id: 'finances', libelle: 'Finances et pilotage',
    alias: ['finances', 'finances et pilotage', 'pilotage', 'argent'],
    exemples: [['Achats', ['achats_hausses', 'achats_paiement', 'achats_categories']], ['factures', ['groupes_facturation', 'factures_textes']], ['objectifs', ['objectifs']], ['statistiques', ['statistiques']], ['comptabilité', ['comptabilite']], ['journal', ['journal']]],
    groupes: [
      { id: 'achats', libelle: "Factures d'achat", items: ['achats_hausses', 'achats_paiement', 'achats_categories', 'comptabilite'] },
      { id: 'facturation', libelle: 'Facturation', items: ['groupes_facturation', 'factures_textes', 'factures_email', 'taxes_maison'] },
      { id: 'pilotage', libelle: 'Pilotage', items: ['objectifs', 'statistiques', 'journal'] },
    ],
  },
  {
    id: 'connexions', libelle: 'Notifications et connexions',
    alias: ['notifications et connexions', 'connexions', 'notifications'],
    exemples: [['Alertes', ['alertes']], ['notifications', ['notifications']], ['terminal', ['connexions']], ['intégrations', ['connexions']]],
    groupes: [
      { id: 'appareil', libelle: 'Sur cet appareil', items: ['notifications'] },
      { id: 'maison', libelle: 'Pour la maison', items: ['alertes', 'connexions'] },
    ],
  },
];

// Mon compte : hors des sujets, en accès direct sur l'index.
export const ID_COMPTE = 'mon_compte';

// ── Recherche : normalisation ──────────────────────────────────────────────

// Variantes d'un même mot métier, ramenées à une seule forme avant de
// découper : « QR code », « code QR », « qrcode » et « QR-code » valent
// « qr » ; « no show » et « no-show » valent « noshow ». « code » seul reste
// « code » : il ne devient pas tous les QR du produit. « hors ligne » et
// « hors-ligne » valent « horsligne » : découpé, « hors » se lisait dans
// « horaires » et « ligne » dans « en ligne », et la réservation en ligne
// répondait à qui cherchait le travail sans réseau.
function variantes(texte) {
  return normalizeSearch(texte)
    .replace(/\bqr[\s-]*codes?\b/g, 'qr')
    .replace(/\bcodes?[\s-]+qr\b/g, 'qr')
    .replace(/\bno[\s-]*shows?\b/g, 'noshow')
    .replace(/\bhors[\s-]*lignes?\b/g, 'horsligne');
}

export const motsDe = (texte) => searchTokens(variantes(texte));
const foin = (...textes) => variantes(textes.flat().filter(Boolean).join(' '));

// ── Construction ───────────────────────────────────────────────────────────

const parId = new Map(SECTIONS.map((s) => [s.id, s]));

// Le domicile de chaque section : son sujet et son groupe. Une section
// n'en a qu'un (test du registre) ; une destination peut être rangée aussi
// ailleurs (accès secondaire), sous le même identifiant.
function domiciles() {
  const map = new Map();
  for (const sujet of SUJETS) {
    for (const groupe of sujet.groupes) {
      for (const id of groupe.items) if (!map.has(id)) map.set(id, { sujet, groupe });
    }
    for (const id of sujet.recherche || []) if (!map.has(id)) map.set(id, { sujet, groupe: null });
  }
  return map;
}
const DOMICILES = domiciles();

const entreeDe = (id) => PRESENTATION[id]?.entree || null;

// La rubrique où une section est rangée. La page l'allume quand un module ou
// une recherche ouvre la section sans passer par une ligne : la première ligne
// venue ne suffit pas, un même réglage étant aussi rappelé dans « QR codes et
// liens » (commande au QR, réservation, demandes des chambres).
export const sujetDeSection = (id) => DOMICILES.get(entreeDe(id) || id)?.sujet?.id || null;

// Une destination, résolue pour le contexte : null si elle n'est pas visible.
function resoudre(id, ctx, visibles, renvois) {
  const dom = DOMICILES.get(id);
  const sujet = dom?.sujet || null;
  const groupe = dom?.groupe || null;
  // Entrée commune : visible si l'une de ses sections l'est.
  if (ENTREES[id]) {
    const sections = SECTIONS.filter((s) => entreeDe(s.id) === id && visibles.has(s.id));
    if (!sections.length) return null;
    const e = ENTREES[id];
    return { id, type: 'section', section: sections[0].id, sujet: sujet?.id, groupe: groupe?.id, titre: e.titre, detail: e.detail, portee: sections[0].portee, alias: e.alias || [], motsCles: sections.map((s) => [s.libelle, s.motsCles].join(' ')).join(' ') };
  }
  if (parId.has(id)) {
    if (!visibles.has(id)) return null;
    const s = parId.get(id);
    const p = PRESENTATION[id] || {};
    return {
      id, type: 'section', section: id, sujet: sujet?.id, groupe: groupe?.id,
      titre: p.titre || (s.groupe === 'modules' && s.onglet && groupe && !groupe.portee ? s.onglet : s.libelle),
      detail: p.detail || s.detail, portee: s.portee, alias: p.alias || [],
      motsCles: [s.libelle, s.onglet, s.motsCles, s.module ? MODULES[s.module] : ''].filter(Boolean).join(' '),
    };
  }
  if (PRECISES[id]) {
    const d = PRECISES[id];
    if (d.section && !visibles.has(d.section)) return null;
    if (d.garde) { try { if (d.garde(ctx) !== true) return null; } catch { return null; } }
    const s = d.section ? parId.get(d.section) : null;
    return {
      id, type: d.carte ? 'carte' : 'section', section: d.section || null, cible: d.cible || null, ancres: d.carte || null,
      sujet: sujet?.id, groupe: groupe?.id, titre: d.titre, resultat: d.resultat, detail: d.detail || null, scan: d.scan || null, action: d.action || null,
      portee: s ? s.portee : 'maison', alias: d.alias || [], motsCles: '', secondaire: Boolean(d.secondaire), seulementRecherche: Boolean(d.recherche),
    };
  }
  const renvoi = renvois.get(id);
  if (renvoi) {
    const p = PRESENTATION_RENVOIS[id] || {};
    return {
      id, type: 'renvoi', page: renvoi.page, sujet: sujet?.id, groupe: groupe?.id,
      titre: p.titre || renvoi.libelle, resultat: p.resultat, detail: renvoi.ou, portee: 'maison', alias: p.alias || [], motsCles: renvoi.motsCles || '',
    };
  }
  return null;
}

// Clé de destination : deux lignes qui ouvrent le même écran au même endroit
// ne font qu'un résultat.
export function cleDe(d) {
  if (d.type === 'carte') return `carte:${d.ancres.join(',')}`;
  if (d.type === 'renvoi') return `page:${d.page}:${d.id}`;
  if (d.type === 'sujet') return `sujet:${d.id}`;
  return `section:${d.section}${d.cible ? `#${d.cible}` : ''}`;
}

// Chemin d'un résultat : le sujet, le groupe quand il nomme un endroit (pas
// une portée), puis le titre quand le résultat nomme une action.
function cheminDe(d, sujet, groupe) {
  const chemin = [sujet?.libelle];
  if (groupe?.libelle && !groupe.portee) chemin.push(groupe.libelle);
  if (d.resultat && d.titre && d.resultat !== d.titre) chemin.push(d.titre);
  return chemin.filter(Boolean);
}

// Tout ce que la personne peut atteindre ici, calculé une fois par rendu :
// les sujets non vides (leurs groupes non vides), l'accès au compte, et
// l'index de recherche.
export function navigationVisible(ctx) {
  const sections = sectionsVisibles(ctx);
  const visibles = new Set(sections.map((s) => s.id));
  const renvois = new Map(renvoisVisibles(ctx).map((r) => [r.id, r]));
  const destinations = new Map();
  const obtenir = (id) => {
    if (!destinations.has(id)) destinations.set(id, resoudre(id, ctx, visibles, renvois));
    return destinations.get(id);
  };

  const sujets = [];
  const index = [];
  const vus = new Set();
  const indexer = (d) => {
    if (!d || vus.has(d.id)) return;
    vus.add(d.id);
    const sujet = SUJETS.find((x) => x.id === d.sujet) || null;
    const groupe = sujet?.groupes.find((g) => g.id === d.groupe) || null;
    index.push({ ...d, cle: cleDe(d), chemin: cheminDe(d, sujet, groupe) });
  };

  for (const sujet of SUJETS) {
    const groupes = sujet.groupes
      .map((g) => ({ id: g.id, libelle: g.libelle, portee: g.portee || null, items: g.items.map(obtenir).filter(Boolean) }))
      .filter((g) => g.items.length > 0);
    const recherche = (sujet.recherche || []).map(obtenir).filter(Boolean);
    if (!groupes.length) continue;
    const exemples = sujet.exemples
      .filter(([, ids]) => ids.some((id) => obtenir(id)))
      .slice(0, 4)
      // La liste commence par une capitale, même quand le premier mot prévu
      // n'est pas visible (« Alertes » réservé au consultant).
      .map(([mot], i) => (i === 0 ? mot.charAt(0).toUpperCase() + mot.slice(1) : mot));
    sujets.push({ id: sujet.id, libelle: sujet.libelle, exemples, groupes });
    index.push({ id: sujet.id, type: 'sujet', sujet: sujet.id, titre: sujet.libelle, detail: exemples, alias: sujet.alias, motsCles: '', cle: `sujet:${sujet.id}`, chemin: ['Réglages'] });
    groupes.forEach((g) => g.items.forEach(indexer));
    recherche.forEach(indexer);
  }

  const compte = obtenir(ID_COMPTE) && { ...obtenir(ID_COMPTE), titre: 'Mon compte' };
  if (compte) {
    index.push({ ...compte, cle: cleDe(compte), chemin: ['Réglages'] });
    const code = obtenir('mon_compte_code');
    if (code) index.push({ ...code, cle: cleDe(code), chemin: ['Mon compte'] });
  }

  return {
    sections, sujets, compte: compte || null, index,
    destination: (id) => index.find((d) => d.id === id) || null,
    sansReglage: (requete) => phraseSansReglage(requete, ctx),
  };
}

// ── Recherche : mots sans réglage ──────────────────────────────────────────

// Ce que l'on cherche ici et qu'aucun réglage ne porte : la recherche le dit
// en clair, plutôt que de laisser croire à une faute de frappe. La phrase
// qui nomme un écran n'est dite qu'à qui peut y faire le geste (HACCP ouvert
// dans la maison, et un rôle qui y saisit).
const SANS_REGLAGE = [
  {
    mots: ['imprimante', 'impression'],
    phrase: () => "Choisissez votre imprimante dans la fenêtre d’impression de votre appareil.",
  },
  {
    mots: ['etiquette'],
    phrase: (ctx) => (ouvreLeModule('haccp')(ctx) && peutSaisirHaccp(ctx?.user?.role)
      ? "Pour imprimer vos étiquettes, ouvrez HACCP, puis « Imprimer une étiquette »."
      : "Vous n’avez pas de réglage d’étiquettes à faire dans Jouanet."),
  },
];

// La phrase à dire quand la recherche ne trouve rien, ou null : le premier
// mot connu de la requête décide.
export function phraseSansReglage(requete, ctx) {
  const mots = motsDe(requete);
  const entree = SANS_REGLAGE.find((e) => e.mots.some((m) => mots.includes(m)));
  if (!entree) return null;
  try { return entree.phrase(ctx) || null; } catch { return null; }
}

// ── Recherche : pertinence ─────────────────────────────────────────────────

// Score d'une destination pour une requête (0 : hors des résultats). Ordre
// proposé par le brief : intention ou alias exact, titre qui contient les
// mots, mots-clés, détail, chemin. Un renvoi secondaire (autre usage du QR)
// passe après les supports clients.
export function scoreDe(d, mots) {
  if (!mots.length) return 0;
  const exact = mots.join(' ');
  const egal = (t) => t && motsDe(t).join(' ') === exact;
  const malus = d.secondaire ? 5 : 0;
  if (egal(d.titre) || egal(d.resultat) || (d.alias || []).some(egal)) return 100 - malus;
  const champs = [
    [foin(d.titre, d.resultat), 80],
    [foin(d.alias, d.motsCles), 60],
    [foin(d.detail, d.scan), 40],
    [foin(d.chemin), 20],
  ];
  let meilleur = 0;
  for (const [texte, poids] of champs) {
    if (poids > meilleur && mots.every((m) => texte.includes(m))) meilleur = poids;
  }
  if (!meilleur) {
    const tout = champs.map(([t]) => t).join(' ');
    if (mots.every((m) => tout.includes(m))) meilleur = 10;
  }
  return meilleur ? meilleur - malus : 0;
}

// Résultats d'une requête, regroupés par sujet (une requête générique, « QR »
// ou « menu », se lit par usage) : groupes rangés par leur meilleur score,
// résultats par score puis dans l'ordre des sujets. Deux destinations vers
// le même écran au même endroit n'en font qu'une.
export function chercher(index, requete) {
  const mots = motsDe(requete);
  if (!mots.length) return [];
  const notes = index
    .map((d, rang) => ({ d, rang, score: scoreDe(d, mots) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.rang - b.rang);
  const garde = new Map();
  for (const x of notes) if (!garde.has(x.d.cle)) garde.set(x.d.cle, x);
  const groupes = [];
  for (const x of garde.values()) {
    const cle = x.d.sujet || 'compte';
    let g = groupes.find((y) => y.id === cle);
    if (!g) {
      g = { id: cle, libelle: SUJETS.find((s) => s.id === cle)?.libelle || 'Mon compte', meilleur: x.score, items: [] };
      groupes.push(g);
    }
    g.items.push({ ...x.d, score: x.score });
  }
  return groupes;
}

// Les sections d'une même entrée (pilules) : l'entrée commune, ou le module
// dans l'espace « Les modules », comme avant.
export function fratrieDe(sectionId, sections) {
  const s = sections.find((x) => x.id === sectionId);
  if (!s) return [];
  const entree = entreeDe(s.id);
  if (entree) return sections.filter((x) => entreeDe(x.id) === entree);
  if (s.groupe === 'modules' && s.module) return sections.filter((x) => x.groupe === 'modules' && x.module === s.module);
  return [s];
}

export const ongletDe = (s) => PRESENTATION[s.id]?.onglet || s.onglet || PRESENTATION[s.id]?.titre || s.libelle;
export const titreEntree = (sectionId) => ENTREES[entreeDe(sectionId)]?.titre || titreSection(parId.get(sectionId) || { id: sectionId, libelle: '' });
export const titreSection = (s) => PRESENTATION[s.id]?.titre || s.libelle;

// Pour les tests : toutes les références des sujets, et les renvois.
export const _pourTests = { PRESENTATION, PRECISES, ENTREES, PRESENTATION_RENVOIS, DOMICILES, RENVOIS };
