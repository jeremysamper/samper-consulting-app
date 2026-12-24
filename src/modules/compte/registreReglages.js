import { isPageActiveForEtab, peutAdministrerCompte, peutOuvrirPage } from '../moduleConfig.js';
import { peutChangerLogo } from '../../components/nav/gardesCoque.js';
import { peutHabillerCaisse } from '../caisse/gardesCaisse.js';
import { ROLES_MODE_TEST } from '../caisse/modeTest.js';
import { peutGererReservations, peutReglerEnLigne } from '../previsions/gardeEnLigne.js';
import { peutGererCartes } from '../recettes/gardesRecettes.js';
import { peutGererInventaire } from '../inventaire/gardesInventaire.js';
import { peutReglerFactures } from '../comptabilite/gardesCompta.js';
import { peutConfigurerHaccp } from '../haccp/gardesHaccp.js';
import { estDirectionSpa } from '../spa/gardesSpa.js';
import { estDirectionHotel } from '../hebergement/gardesHotel.js';
import { peutGererPassations } from '../passations/gardesPassations.js';
import { peutGererTechnique } from '../technique/gardesTechnique.js';
import { estDirectionPlanning, peutEcrirePlanning, peutOuvrirGroupes } from '../planning/gardesPlanning.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { estDirectionModules } from '../../utils/reglagesModules.js';
import { peutGererPoints } from '../points/bareme.js';
import { canManageModule } from '../../data/demoData.js';
import { estDirectionMaison } from './gardesMaison.js';
import { peutModifierQr } from '../../qr/liensQr.js';
import { NON_REPRISES, REPRENABLES, idsSources } from './reprise/repriseReglages.js';

// ─────────────────────────────────────────────────────────────────────────────
// Registre des réglages : tout ce qui se règle dans l'app, une section par
// réglage, dans la page 'compte' (Compte.jsx).
//
// Hiérarchie (15.11.2026) : quatre espaces, puis des entrées, puis les
// sections. Dans « Les modules », une entrée par module, qui porte toutes ses
// sections (pilules en tête du volet) ; ailleurs, une entrée par section.
//
//   id       : identifiant de la section. C'est aussi la valeur passée à
//              ouvrirCompte('<id>') par le raccourci du module, et celle du
//              signal de changement (services/reglagesSignal.js).
//   libelle  : nom de la section, seule ; detail : ce qu'on y règle.
//   groupe   : l'espace : 'moi' | 'appareil' | 'maison' | 'modules'.
//   module   : (espace « Les modules ») le module qui la porte : clé de
//              MODULES, une entrée de la liste par module.
//   onglet   : (module à plusieurs sections) le nom de sa pilule.
//   motsCles : (facultatif) d'autres mots qui la trouvent dans la recherche.
//   portee   : 'maison' (l'établissement ou toute l'app), 'personne', 'appareil'.
//   garde    : (ctx) => boolean, ctx = { user, permissions, etablissement,
//              shellMode }. C'est la garde d'aujourd'hui : celle du module
//              (peutOuvrirPage et module activé pour l'établissement), puis
//              celle de l'écran, IMPORTÉE du module et jamais recopiée. Une
//              section n'ouvre rien à personne et ne retire rien à personne.
//   charger  : import() de la section, qui monte l'écran d'origine tel quel.
//   signaux  : (facultatif) les signaux de changement émis pour cette section,
//              à la place de son id : 'table:<nom>' fait relire cette table à
//              tout module de la branche Hôtel resté monté (useTableHotel).
//
// Ajouter un réglage : exporter sa garde d'un fichier léger du module (pas
// d'import d'écran : ce registre est dans le bundle de départ), écrire sa
// section dans le dossier du module, l'inscrire ici avec son module et son
// onglet. Un réglage n'a qu'un endroit : jamais de raccourci en double.
//
// Règle de tri (18.11.2026) : un réglage vit dans son module, et non ici,
// seulement s'il est un seul contrôle (case, choix, geste sur un objet),
// propre à l'écran où l'on est, sans formulaire ni liste à gérer. Il entre
// alors dans le menu « Gérer » ou « Plus » du module, ou sur l'objet qu'il
// règle, jamais en bouton visible de plus. Tout le reste est approfondi et vit
// ici. Un réglage rendu à son module laisse un renvoi (RENVOIS) : la recherche
// le trouve encore et mène au module.
// ─────────────────────────────────────────────────────────────────────────────

// Ordre d'affichage : ce qui concerne chacun d'abord (son compte, son poste),
// puis la maison, puis les modules. Comptes, rangé dans « Établissement », reste
// au-dessus de la liste des modules.
export const GROUPES = [
  { id: 'moi', label: 'Mon compte' },
  { id: 'appareil', label: 'Cet appareil' },
  { id: 'maison', label: 'Établissement' },
  { id: 'modules', label: 'Modules' },
];

// Les modules qui ont des réglages, avec le nom de leur entrée.
export const MODULES = {
  caisse: 'Caisse',
  kds: 'KDS',
  planning: 'Planning',
  previsions: 'Réservations',
  inventaire: 'Inventaire',
  commande: 'Commande',
  pertes: 'Pertes',
  achats: 'Factures & achats',
  comptabilite: 'Comptabilité',
  haccp: 'HACCP',
  cartes: 'Cartes & Recettes',
  mep: 'Mise en place',
  groupes: 'Groupes',
  fiches_salle: 'Fiches salle',
  sop: 'SOP',
  catalogue: 'Catalogue',
  points: 'Points',
  journal: "Journal d'activité",
  statistiques: 'Statistiques',
  spa: 'Spa',
  hebergement: 'Hébergement',
  etages: 'Étages',
  demandes: 'Demandes',
  repas: 'Repas hôtel',
  activites: 'Activités',
  passations: 'Passations',
  technique: 'Technique',
  factures: 'Factures',
};

// Qui ouvre le module ouvre ses réglages, pas les autres : droit de la page et
// module activé pour l'établissement courant.
export const ouvreLeModule = (page) => (ctx) => (
  peutOuvrirPage(page, ctx.user, ctx.permissions) && isPageActiveForEtab(ctx.etablissement, page)
);

const administre = (ctx) => peutAdministrerCompte(ctx.user, ctx.permissions);
const gereLesComptes = (ctx) => administre(ctx) || ctx.user?.role === 'patron';
const toutLeMonde = () => true;

export const SECTIONS = [
  // ── Moi ──
  {
    id: 'mon_compte', libelle: 'Mon compte', detail: 'Modifiez votre nom, votre téléphone et votre mot de passe. Gérez la double authentification et le code de pointage.',
    motsCles: 'profil sécurité code pointage borne badgeuse déconnexion fond d’écran personnel image dépoli opaque', groupe: 'moi', portee: 'personne', garde: toutLeMonde,
    charger: () => import('./sections/SectionMonCompte.jsx'),
  },
  {
    // 02.12.2026 : le menu de la personne dans l'établissement ouvert
    // (user_settings), pour tout compte. Il l'emporte sur celui de la maison.
    id: 'menu_perso', libelle: 'Mon menu', detail: "Rangez les modules de vos espaces dans l’ordre qui vous convient. Ce choix ne concerne que vous.",
    motsCles: 'organiser ranger ordre barre latérale quatre espaces cuisine salle chambres administratif démarrage', groupe: 'moi', portee: 'personne',
    garde: (ctx) => Boolean(ctx.etablissement?.id),
    charger: () => import('./sections/SectionMenuEspaces.jsx').then((m) => ({ default: m.MenuEspacesPerso })),
  },

  // ── Cet appareil ──
  {
    id: 'apparence', libelle: 'Apparence', detail: 'Ajustez le thème, la taille du texte et la densité. Réglez la couleur des actions, les animations et le contraste.',
    motsCles: 'mode sombre clair police écriture couleur accessibilité', groupe: 'appareil', portee: 'appareil', garde: toutLeMonde,
    charger: () => import('./sections/SectionApparence.jsx'),
  },
  {
    id: 'langue', libelle: 'Langue', detail: "Choisissez la langue · Original, English, Español, Deutsch, Italiano ou Português.",
    motsCles: 'traduction anglais espagnol allemand italien portugais', groupe: 'appareil', portee: 'appareil', garde: toutLeMonde,
    charger: () => import('./sections/SectionLangue.jsx'),
  },
  {
    id: 'demarrage', libelle: 'Démarrage', detail: "Choisissez la page à afficher quand vous ouvrez Jouanet.",
    motsCles: 'accueil page de départ ouverture', groupe: 'appareil', portee: 'appareil', garde: toutLeMonde,
    charger: () => import('./sections/SectionDemarrage.jsx'),
  },
  {
    id: 'menu_gestes', libelle: 'Menu et gestes', detail: 'Personnalisez le menu et son ouverture par défaut. Réglez le geste de retour en bord d’écran.',
    motsCles: 'barre latérale tablette téléphone ordinateur glisser', groupe: 'appareil', portee: 'appareil', garde: toutLeMonde,
    charger: () => import('./sections/SectionMenuGestes.jsx'),
  },
  // L'app se met à jour seule à 4 h du matin (src/pwa/majAuto.js) : ici, on
  // cherche ou on installe sans attendre la nuit.
  {
    id: 'mise_a_jour', libelle: 'Mise à jour', detail: "Vérifiez si une mise à jour est disponible. Vous pouvez l’installer sans attendre la nuit.",
    motsCles: 'version actualiser rafraîchir recharger forcer installer nouveauté écran blanc bug', groupe: 'appareil', portee: 'appareil', garde: toutLeMonde,
    charger: () => import('./sections/SectionMiseAJour.jsx'),
  },
  // Ouverte à qui voit Réservations, ouvre la Caisse ou les Messages (plan 15,
  // lot 2 : l'avis d'un nouveau message) : un appareil abonné
  // reçoit les réservations en ligne (seulement si la personne voit
  // Réservations), les plats prêts de la caisse (seulement ceux qu'elle a
  // envoyés) et les alertes qui la visent. Aucun droit ne change.
  {
    id: 'notifications', libelle: 'Notifications', detail: 'Recevez une alerte pour les réservations en ligne, les plats prêts et les nouveaux messages.',
    motsCles: 'alerte vibration push message', groupe: 'appareil', portee: 'appareil',
    garde: (ctx) => ouvreLeModule('previsions')(ctx) || ouvreLeModule('caisse')(ctx) || ouvreLeModule('messages')(ctx),
    charger: () => import('../previsions/SectionNotificationsAppareil.jsx'),
  },

  // ── La maison ──
  // Comptes (24.12.2026) : une entrée, deux pilules. Le consultant règle les
  // personnes, les droits et les établissements. Un patron y trouve les codes PIN
  // de son équipe, l'identifiant de son établissement et ses appareils connectés
  // (gardes des RPC pin_*, etablissement_acces_* et poste_*).
  {
    id: 'roles', libelle: 'Utilisateurs', detail: 'Gérez les accès, les droits et les codes PIN de votre équipe.',
    motsCles: 'équipe personnes rôles droits permissions brigade prénoms invitation', groupe: 'maison', portee: 'maison', garde: gereLesComptes,
    charger: () => import('./sections/SectionRoles.jsx'),
  },
  {
    id: 'parametres', libelle: 'Établissement', detail: 'Retrouvez les coordonnées, l’identifiant, les appareils et les modules de votre établissement.',
    motsCles: 'paramètres module activer connexion mot de passe tablette partagée poste partagé appareil', groupe: 'maison', portee: 'maison', garde: gereLesComptes,
    charger: () => import('./sections/SectionParametres.jsx'),
  },
  // Comptes que la maison relie elle-même (01.12.2026) : Brevo (e-mails et SMS
  // automatiques), Lightspeed, terminal de paiement. Consultant et patron,
  // comme la fonction connexions_acces de la base.
  {
    id: 'connexions', libelle: 'Connexions', detail: 'Connectez Lightspeed, Brevo pour vos e-mails et SMS, et votre terminal de paiement.',
    motsCles: 'brevo lightspeed caisse reliée terminal tpe sms e-mail email intégration clé api adyen mypos sumup',
    groupe: 'maison', portee: 'maison',
    garde: (ctx) => Boolean(ctx.etablissement?.id) && estDirectionMaison(ctx.user?.role),
    charger: () => import('./connexions/SectionConnexions.jsx'),
  },
  // Première configuration (22.12.2026) : consultant et patron, comme la page.
  {
    id: 'premiere_configuration', libelle: 'Mise en route', detail: "Configurez votre établissement à votre rythme. Vous pouvez reprendre là où vous en étiez.",
    motsCles: 'première configuration commencer démarrer installation priorités type établissement', groupe: 'maison', portee: 'maison',
    garde: (ctx) => Boolean(ctx.etablissement?.id) && estDirectionMaison(ctx.user?.role),
    charger: () => import('./sections/SectionConfiguration.jsx'),
  },
  {
    id: 'taxes_maison', libelle: 'TVA et taxes', detail: 'Réglez votre statut TVA, les taux par prestation, leurs dates d’application et les taxes locales.',
    motsCles: 'tva taxe séjour hébergement taux assujetti commune impôt', groupe: 'maison', portee: 'maison',
    garde: (ctx) => Boolean(ctx.etablissement?.id) && estDirectionMaison(ctx.user?.role),
    charger: () => import('./sections/SectionTaxes.jsx'),
  },
  // Réglages de la maison (18.11.2026, table reglages_maison) : direction,
  // comme la RLS de la table. Lus par l'évaluateur d'alertes, le planning, le
  // tableau de bord et Statistiques.
  {
    id: 'horaires_fermetures', libelle: 'Horaires et fermetures', detail: 'Indiquez vos jours de fermeture et vos vacances. Vous n’aurez ni alerte ni relevé à faire ces jours-là.',
    motsCles: 'fermé fermeture vacances congés jour de repos ouverture', groupe: 'maison', portee: 'maison',
    garde: (ctx) => Boolean(ctx.etablissement?.id) && estDirectionMaison(ctx.user?.role),
    charger: () => import('./sections/SectionsMaison.jsx').then((m) => ({ default: m.SectionHorairesFermetures })),
    signaux: ['reglages_maison'],
  },
  {
    id: 'objectifs', libelle: 'Objectifs', detail: 'Fixez vos objectifs de coût matière, de personnel et de chiffre d’affaires. Suivez-les dans Statistiques.',
    motsCles: 'cible budget food cost ratio masse salariale chiffre affaires', groupe: 'maison', portee: 'maison',
    garde: (ctx) => Boolean(ctx.etablissement?.id) && estDirectionMaison(ctx.user?.role),
    charger: () => import('./sections/SectionsMaison.jsx').then((m) => ({ default: m.SectionObjectifs })),
    signaux: ['reglages_maison'],
  },
  // QR permanents (lot 1b, 16.12.2026) : adresses imprimées jouanet.com/q/…
  // dont la destination se change ici. Consultant et patron de la maison,
  // comme la RLS de qr_liens ; le consultant seul crée l'espace et les liens.
  {
    id: 'qr_permanents', libelle: 'Carte digitale et QR codes', detail: 'Choisissez la page que chaque QR code doit ouvrir, sans avoir à le réimprimer.',
    motsCles: 'qr permanent lien imprimé destination carte digitale carte interactive réservation scan passages', groupe: 'maison', portee: 'maison',
    garde: (ctx) => Boolean(ctx.etablissement?.id) && peutModifierQr(ctx.user?.role),
    charger: () => import('../../qr/EcranQr.jsx'),
  },
  {
    id: 'logo', libelle: "Logo de l'établissement", detail: "Retrouvez votre logo dans la barre latérale, sur la page d’accueil et sur vos factures.",
    motsCles: 'image marque', groupe: 'maison', portee: 'maison',
    garde: (ctx) => peutChangerLogo(ctx.user?.role, ctx.shellMode),
    charger: () => import('./sections/SectionCoque.jsx').then((m) => ({ default: m.SectionLogo })),
  },
  {
    // 02.12.2026 : le menu de l'établissement (reglages_maison.menu, écrit par
    // consultant et patron : RLS de la table), sur tous les appareils.
    id: 'menu_maison', libelle: "Menu de l'établissement", detail: "Choisissez l’ordre des modules dans les quatre espaces pour toute l’équipe.",
    motsCles: 'organiser ranger ordre barre latérale quatre espaces cuisine salle chambres administratif démarrage', groupe: 'maison', portee: 'maison',
    garde: (ctx) => Boolean(ctx.etablissement?.id) && estDirectionMaison(ctx.user?.role),
    charger: () => import('./sections/SectionMenuEspaces.jsx').then((m) => ({ default: m.MenuEspacesMaison })),
  },
  {
    id: 'alertes', libelle: 'Alertes', detail: "Choisissez dans quels cas prévenir la direction et l’équipe.",
    groupe: 'maison', portee: 'maison', garde: administre,
    charger: () => import('./sections/SectionAlertes.jsx'),
  },
  // Lot 02 du panel (25.11.2026) : copier ici les réglages d'un autre de ses
  // établissements. Pour qui en a au moins deux au profil et peut écrire au
  // moins une section reprenable ici ; chaque ligne de l'aperçu garde la garde
  // de sa section d'origine (gardeReprise, plus bas).
  {
    id: 'reprendre_reglages', libelle: "Reprendre d'un autre établissement",
    detail: "Vous pouvez reprendre les réglages d’un autre de vos établissements, une rubrique à la fois.",
    motsCles: 'copier dupliquer autre maison établissement site restaurant', groupe: 'maison', portee: 'maison',
    garde: (ctx) => gardeReprise(ctx),
    charger: () => import('./sections/SectionReprendre.jsx'),
  },

  // ── Les modules ──
  {
    id: 'caisse', libelle: 'Caisse', detail: 'Configurez les produits, les catégories et les modes de vente. Réglez les paiements, le terminal, la TVA, la clôture et les commandes par QR code.',
    motsCles: 'mode test tpe ticket qr commande boissons formule menu pourboires partage', groupe: 'modules', portee: 'maison', module: 'caisse',
    garde: (ctx) => ouvreLeModule('caisse')(ctx) && peutHabillerCaisse(ctx.user?.role),
    charger: () => import('../caisse/SectionReglagesCaisse.jsx'),
  },
  {
    id: 'planning_modeles', libelle: "Planning : modèles d’horaires", onglet: "Modèles d'horaires", detail: 'Indiquez les horaires de vos services Midi, Soir, Coupure et Longue.',
    groupe: 'modules', portee: 'maison', module: 'planning',
    garde: (ctx) => ouvreLeModule('planning')(ctx) && peutEcrirePlanning(ctx.user?.role),
    charger: () => import('../planning/SectionsPlanning.jsx').then((m) => ({ default: m.SectionModeles })),
  },
  {
    id: 'planning_groupes', libelle: "Planning : catégories de l’équipe", onglet: 'Catégories', detail: "Gardez Salle et Cuisine ou créez des équipes. Choisissez les rôles par défaut et les comptes de pointage partagés.",
    groupe: 'modules', portee: 'maison', module: 'planning',
    garde: (ctx) => ouvreLeModule('planning')(ctx) && peutOuvrirGroupes(ctx.user?.role),
    charger: () => import('../planning/SectionsPlanning.jsx').then((m) => ({ default: m.SectionGroupes })),
  },
  {
    id: 'planning_contrats', libelle: 'Planning : contrats', onglet: 'Contrats', detail: 'Renseignez le taux d’activité, les heures par semaine et les vacances de chaque personne.',
    groupe: 'modules', portee: 'maison', module: 'planning',
    garde: (ctx) => ouvreLeModule('planning')(ctx) && peutEcrirePlanning(ctx.user?.role),
    charger: () => import('../planning/SectionsPlanning.jsx').then((m) => ({ default: m.SectionContrats })),
  },
  {
    id: 'planning_pointage', libelle: 'Planning : pointage', onglet: 'Pointage', detail: 'Réglez les arrivées en avance, les arrondis, la borne de pointage et les codes personnels.',
    motsCles: 'pointer arrondi avance heures comptées salaires borne badgeuse tablette code', groupe: 'modules', portee: 'maison', module: 'planning',
    garde: (ctx) => ouvreLeModule('planning')(ctx) && estDirectionPlanning(ctx.user?.role),
    charger: () => import('../planning/SectionsReglesPlanning.jsx').then((m) => ({ default: m.SectionPointage })),
    signaux: ['reglages_maison'],
  },
  {
    id: 'reservation_en_ligne', libelle: 'Réservation en ligne', onglet: 'Réservation en ligne', detail: "Configurez la boîte d’envoi, les SMS, les horaires et la capacité. Retrouvez aussi le lien à partager.",
    motsCles: 'ouverture fermeture exceptionnelle date fermer ouvrir midi soir journée',
    groupe: 'modules', portee: 'maison', module: 'previsions',
    garde: (ctx) => ouvreLeModule('previsions')(ctx) && peutReglerEnLigne(ctx.user?.role),
    charger: () => import('../previsions/SectionReservationEnLigne.jsx'),
  },
  {
    id: 'plan_salle', libelle: 'Réservations : plan de salle', onglet: 'Plan de salle', detail: 'Placez les salles, tables, décors et places de bar sur votre plan de base.',
    groupe: 'modules', portee: 'maison', module: 'previsions',
    garde: (ctx) => ouvreLeModule('previsions')(ctx) && peutGererReservations(ctx.user?.role),
    charger: () => import('../previsions/SectionPlanSalle.jsx'),
  },
  // 25.11.2026, lot 06 du panel : sources de la prévision des couverts
  // (reglages_modules, module previsions). Direction de la maison (RLS), qui
  // ouvre Réservations, dans une maison avec Hébergement (sans séjours, la
  // source ne ferait rien).
  {
    id: 'previsions_couverts', libelle: 'Réservations : prévision des couverts', onglet: 'Prévision des couverts', detail: 'Choisissez si vous souhaitez inclure les hôtes en pension dans vos prévisions.',
    motsCles: 'prévision couverts pension demi-pension hôtes séjours hôtel', groupe: 'modules', portee: 'maison', module: 'previsions',
    garde: (ctx) => ouvreLeModule('previsions')(ctx) && estDirectionModules(ctx.user?.role) && isPageActiveForEtab(ctx.etablissement, 'hebergement'),
    charger: () => import('../previsions/SectionPrevisionCouverts.jsx'),
    signaux: ['reglages_modules:previsions'],
  },
  // Gestion de l'inventaire (14.11.2026) : la fenêtre « Gérer » de l'accueil du
  // module, avec sa garde (droit « Modifier » de l'Inventaire).
  {
    id: 'inventaire_gerer', libelle: 'Inventaire', detail: 'Réglez les périmètres, les produits maison et l’import Excel. Gérez la réouverture et la suppression des inventaires.',
    groupe: 'modules', portee: 'maison', module: 'inventaire',
    garde: (ctx) => ouvreLeModule('inventaire')(ctx) && peutGererInventaire(ctx.user?.role, ctx.permissions),
    charger: () => import('../inventaire/SectionGererInventaire.jsx'),
  },
  // Hausses de prix fournisseur (18.11.2026) : le seuil d'alerte de
  // l'établissement, pour qui voit les hausses dans Factures & achats.
  {
    id: 'achats_hausses', libelle: 'Hausses de prix', onglet: 'Hausses de prix', detail: "Choisissez à partir de quelle hausse de prix fournisseur vous souhaitez être prévenu.",
    motsCles: 'alerte augmentation fournisseur seuil facture', groupe: 'modules', portee: 'maison', module: 'achats',
    garde: (ctx) => ouvreLeModule('achats')(ctx) && peutReglerFactures(ctx.user?.role),
    charger: () => import('../factures-achats/SectionHaussesPrix.jsx'),
  },
  {
    id: 'achats_paiement', libelle: "Conditions de paiement", onglet: "Conditions de paiement", detail: "Fixez un délai de paiement pour votre établissement ou adaptez-le à chaque fournisseur.",
    motsCles: "échéance délai paiement fournisseur jours", groupe: 'modules', portee: 'maison', module: 'achats',
    garde: (ctx) => ouvreLeModule('achats')(ctx) && peutReglerFactures(ctx.user?.role),
    charger: () => import('../factures-achats/SectionConditionsPaiement.jsx'),
    signaux: ['achats_paiement','table:fournisseurs'],
  },
  {
    id: 'achats_categories', libelle: "Catégories de charges", onglet: "Catégories de charges", detail: "Choisissez les catégories proposées pour vos charges fixes et donnez-leur un nom.",
    motsCles: "charge fixe loyer énergie catégorie", groupe: 'modules', portee: 'maison', module: 'achats',
    garde: (ctx) => ouvreLeModule('achats')(ctx) && peutReglerFactures(ctx.user?.role),
    charger: () => import('../factures-achats/SectionCategoriesCharges.jsx'),
  },
  {
    id: 'comptabilite', libelle: 'Comptabilité', detail: 'Précisez votre méthode de TVA, vos charges sociales et votre coût horaire moyen.',
    groupe: 'modules', portee: 'maison', module: 'comptabilite',
    garde: (ctx) => ouvreLeModule('comptabilite')(ctx) && peutReglerFactures(ctx.user?.role),
    charger: () => import('../comptabilite/SectionReglagesCompta.jsx'),
  },
  {
    id: 'haccp', libelle: 'HACCP', detail: 'Ajoutez vos frigos et appareils. Choisissez les horaires des relevés et les contrôles.',
    motsCles: 'température relevé', groupe: 'modules', portee: 'maison', module: 'haccp',
    garde: (ctx) => ouvreLeModule('haccp')(ctx) && peutConfigurerHaccp(ctx.user?.role),
    charger: () => import('../haccp/SectionReglagesHaccp.jsx'),
  },
  // Plan 15, lot 2 (22.11.2026) : chaque module a sa section, même courte ;
  // dans le module, « Régler » (BoutonRegler) y mène en une touche. Les
  // réglages de reglages_modules s'écrivent par la direction de la maison
  // (consultant, patron, resp_cuisine), comme la RLS.
  {
    id: 'cartes', libelle: "Cartes & Recettes", detail: "Rangez les onglets, choisissez la carte d’accueil et gérez les cartes masquées ou archivées.",
    motsCles: "onglets ordre accueil par défaut cachée masquée archive", groupe: 'modules', portee: 'maison', module: 'cartes',
    garde: (ctx) => ouvreLeModule('cartes')(ctx) && peutGererCartes(ctx.user?.role),
    charger: () => import('../recettes/SectionReglagesCartes.jsx'),
  },
  {
    id: 'pertes', libelle: "Pertes", detail: "Définissez les motifs de perte, les personnes qui les valident et le seuil d’alerte.",
    motsCles: "motif valider alerte seuil gaspillage", groupe: 'modules', portee: 'maison', module: 'pertes',
    garde: (ctx) => ouvreLeModule('pertes')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../pertes/SectionReglagesPertes.jsx'),
    signaux: ['reglages_modules:pertes'],
  },
  {
    id: 'mep', libelle: "Mise en place", detail: "Organisez vos postes et préparez vos modèles de liste.",
    motsCles: "poste modèle liste préparation", groupe: 'modules', portee: 'maison', module: 'mep',
    garde: (ctx) => ouvreLeModule('mep')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../mep/SectionReglagesMep.jsx'),
    signaux: ['reglages_modules:mep','table:mep_modeles'],
  },
  {
    id: 'groupes', libelle: "Groupes", onglet: 'Alertes et types', detail: "Réglez le délai d’alerte, les étapes de préparation et les types de groupe.",
    motsCles: "alerte délai statut type mariage séminaire", groupe: 'modules', portee: 'maison', module: 'groupes',
    garde: (ctx) => ouvreLeModule('groupes')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../groupes/SectionReglagesGroupes.jsx'),
    signaux: ['reglages_modules:groupes'],
  },
  {
    id: 'sop', libelle: "SOP", detail: "Pour chaque procédure, choisissez la fréquence, la personne responsable et le rappel.",
    motsCles: "procédure checklist rappel fréquence rôle", groupe: 'modules', portee: 'maison', module: 'sop',
    garde: (ctx) => ouvreLeModule('sop')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../sop/SectionReglagesSop.jsx'),
    signaux: ['table:sops'],
  },
  {
    id: 'fiches_salle', libelle: "Fiches salle", detail: "Validation, brouillons, champs visibles en salle",
    motsCles: "brouillon valider accords allergènes temps", groupe: 'modules', portee: 'maison', module: 'fiches_salle',
    garde: (ctx) => ouvreLeModule('fiches_salle')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../fiches-salle/SectionReglagesFichesSalle.jsx'),
    signaux: ['reglages_modules:fiches_salle'],
  },
  {
    id: 'catalogue', libelle: "Catalogue", detail: "Définissez les catégories et les unités que vous utilisez dans votre établissement.",
    motsCles: "catégorie unité produit bouteille carton", groupe: 'modules', portee: 'maison', module: 'catalogue',
    garde: (ctx) => ouvreLeModule('catalogue')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../catalogue/SectionReglagesCatalogue.jsx'),
    signaux: ['reglages_modules:catalogue'],
  },
  {
    id: 'kds', libelle: "KDS", detail: "Choisissez le son et les postes à alerter pour les bons en attente ou en retard.",
    motsCles: "cuisine passe bon retard son poste", groupe: 'modules', portee: 'maison', module: 'kds',
    garde: (ctx) => ouvreLeModule('kds')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../kds/SectionReglagesKds.jsx'),
    signaux: ['reglages_modules:kds'],
  },
  {
    id: 'points', libelle: "Points", detail: "Activez les points, puis choisissez le barème, les plafonds et les participants.",
    motsCles: "points boutique cadeaux barème", groupe: 'modules', portee: 'maison', module: 'points',
    garde: (ctx) => ouvreLeModule('points')(ctx) && peutGererPoints(ctx.user?.role, canManageModule(ctx.user?.role, 'points')),
    charger: () => import('../points/SectionReglagesPoints.jsx'),
  },
  {
    // Lot 5 : le journal se lit par le consultant et le patron (garde dure de
    // la page) ; eux seuls règlent sa vue et son export.
    id: 'journal', libelle: "Journal d'activité", detail: "Choisissez la vue et le format d’export à utiliser par défaut.",
    motsCles: "journal activité export csv excel regrouper", groupe: 'modules', portee: 'maison', module: 'journal',
    garde: ouvreLeModule('journal'),
    charger: () => import('../journal/SectionReglagesJournal.jsx'),
    signaux: ['reglages_modules:journal'],
  },
  {
    // Lot 5 : la vue d'office de la maison ; écrite par la direction de la
    // maison qui ouvre le module (RLS de reglages_modules).
    id: 'statistiques', libelle: 'Statistiques', detail: "Choisissez la vue par défaut pour votre établissement.",
    motsCles: "statistiques vue défaut analyse question", groupe: 'modules', portee: 'maison', module: 'statistiques',
    garde: (ctx) => ouvreLeModule('statistiques')(ctx) && estDirectionModules(ctx.user?.role),
    charger: () => import('../statistiques/SectionReglagesStatistiques.jsx'),
    signaux: ['reglages_modules:statistiques'],
  },
  {
    id: 'spa_en_ligne', libelle: 'Spa : réservation en ligne', onglet: 'Réservation en ligne', detail: 'Réglez les horaires d’ouverture, les délais et les praticiens disponibles. Retrouvez le lien à partager.',
    groupe: 'modules', portee: 'maison', module: 'spa',
    garde: (ctx) => ouvreLeModule('spa')(ctx) && estDirectionSpa(ctx.user?.role),
    charger: () => import('../spa/SectionSpaEnLigne.jsx'),
    signaux: ['spa_parametres'],
  },
  {
    id: 'spa_emails', libelle: 'Spa : e-mails', onglet: 'E-mails', detail: "Réglez l’envoi des e-mails, l’adresse de réponse, la signature et les bons d’anniversaire.",
    groupe: 'modules', portee: 'maison', module: 'spa',
    garde: (ctx) => ouvreLeModule('spa')(ctx) && estDirectionSpa(ctx.user?.role),
    charger: () => import('../spa/SectionSpaEmails.jsx'),
    signaux: ['spa_parametres', 'spa_boite'],
  },
  {
    id: 'hebergement_tarifs', libelle: 'Hébergement : tarifs et taxes', onglet: 'Tarifs et taxes', detail: 'Indiquez vos tarifs par nuit, la taxe de séjour, la TVA et votre numéro HESTA.',
    groupe: 'modules', portee: 'maison', module: 'hebergement',
    garde: (ctx) => ouvreLeModule('hebergement')(ctx) && estDirectionHotel(ctx.user?.role),
    charger: () => import('../hebergement/SectionTarifsHotel.jsx'),
    signaux: ['table:tarifs', 'table:hotel_reglages'],
  },
  {
    id: 'hebergement_chambres', libelle: 'Hébergement : chambres', onglet: 'Chambres', detail: 'Gérez les numéros de chambre, les catégories et les capacités. Choisissez les chambres à mettre en service.',
    groupe: 'modules', portee: 'maison', module: 'hebergement',
    garde: (ctx) => ouvreLeModule('hebergement')(ctx) && estDirectionHotel(ctx.user?.role),
    charger: () => import('../hebergement/SectionChambresHotel.jsx'),
    signaux: ['table:chambres'],
  },
  // Plan 15, lot 6b (22.11.2026) : trois modules de l'hôtel réglés dans
  // reglages_modules (migration 20261122_lot6b_reglages_hotel). La base n'en
  // laisse écrire que la direction de l'hôtel (déclencheur) ; les sections ne
  // sont proposées qu'à elle, comme ses autres réglages.
  {
    id: 'etages', libelle: 'Étages', detail: 'Précisez le temps de ménage et le linge à prévoir pour chaque type de chambre.',
    motsCles: 'ménage temps tournée linge draps serviettes catégorie chambre', groupe: 'modules', portee: 'maison', module: 'etages',
    garde: (ctx) => ouvreLeModule('etages')(ctx) && estDirectionHotel(ctx.user?.role),
    charger: () => import('../etages/SectionReglagesEtages.jsx'),
    signaux: ['reglages_modules:etages', 'table:chambres'],
  },
  {
    id: 'demandes', libelle: 'Demandes', detail: 'Pour chaque demande habituelle, choisissez le pôle, la priorité et le délai de réponse.',
    motsCles: 'catégorie délai échéance priorité pôle demande courante', groupe: 'modules', portee: 'maison', module: 'demandes',
    garde: (ctx) => ouvreLeModule('demandes')(ctx) && estDirectionHotel(ctx.user?.role),
    charger: () => import('../demandes/SectionReglagesDemandes.jsx'),
    signaux: ['reglages_modules:demandes'],
  },
  {
    id: 'repas', libelle: 'Repas hôtel', detail: 'Réglez les horaires des repas et du service en chambre. Choisissez la carte du room service.',
    motsCles: 'horaire petit-déjeuner déjeuner dîner room service carte menu livraison frais', groupe: 'modules', portee: 'maison', module: 'repas',
    garde: (ctx) => ouvreLeModule('repas')(ctx) && estDirectionHotel(ctx.user?.role),
    charger: () => import('../repas/SectionReglagesRepas.jsx'),
    signaux: ['reglages_modules:repas'],
  },
  {
    id: 'activites_forfaits', libelle: 'Activités : forfaits', detail: 'Précisez ce que vous proposez dans chaque forfait.',
    groupe: 'modules', portee: 'maison', module: 'activites',
    garde: (ctx) => ouvreLeModule('activites')(ctx) && estDirectionHotel(ctx.user?.role),
    charger: () => import('../activites/SectionForfaits.jsx'),
    signaux: ['table:forfaits', 'table:forfait_droits'],
  },
  {
    id: 'passations_taches', libelle: 'Passations : tâches récurrentes', detail: 'Organisez les tâches régulières de chaque pôle.',
    groupe: 'modules', portee: 'maison', module: 'passations',
    garde: (ctx) => ouvreLeModule('passations')(ctx) && peutGererPassations(ctx.user?.role),
    charger: () => import('../passations/SectionTachesRecurrentes.jsx'),
    signaux: ['table:taches_recurrentes'],
  },
  {
    id: 'technique_equipements', libelle: 'Technique : équipements', onglet: 'Équipements', detail: 'Retrouvez les équipements que suit votre équipe technique.',
    groupe: 'modules', portee: 'maison', module: 'technique',
    garde: (ctx) => ouvreLeModule('technique')(ctx) && peutGererTechnique(ctx.user?.role),
    charger: () => import('../technique/SectionEquipements.jsx'),
    signaux: ['table:equipements'],
  },
  {
    id: 'technique_plans', libelle: 'Technique : plans de préventif', onglet: 'Plans de préventif', detail: 'Par tâche, précisez la fréquence, l’équipement et la date du dernier passage.',
    groupe: 'modules', portee: 'maison', module: 'technique',
    garde: (ctx) => ouvreLeModule('technique')(ctx) && peutGererTechnique(ctx.user?.role),
    charger: () => import('../technique/SectionPlansPreventif.jsx'),
    signaux: ['table:maintenance_plans'],
  },
  // Devis et factures des groupes : qui a le droit factures_groupes ; la
  // section ne laisse écrire l'identité (IBAN) qu'au consultant et au patron.
  {
    id: 'groupes_facturation', libelle: 'Groupes : devis et factures', onglet: 'Devis et factures',
    detail: 'Indiquez votre raison sociale, l’adresse, l’IBAN, la TVA et les conditions de paiement. Fixez les délais. Retrouvez ici le catalogue, les modèles et les messages types.',
    motsCles: 'facture devis acompte qr iban tva mariage séminaire catalogue prestation catégorie modèle', groupe: 'modules', portee: 'maison', module: 'groupes',
    garde: (ctx) => ouvreLeModule('groupes')(ctx) && canManageModule(ctx.user?.role, 'factures_groupes'),
    charger: () => import('../groupes/facturation/SectionFacturationGroupes.jsx'),
  },
  // Facturation client : l'écran Factures est réservé au consultant, ses deux
  // sections aussi (même garde que la page 'factures').
  {
    id: 'factures_textes', libelle: 'Factures : textes du document', onglet: 'Textes du document', detail: 'Adaptez à chaque client les coordonnées des deux parties, le paiement, la QR-facture et la signature.',
    groupe: 'modules', portee: 'personne', module: 'factures',
    garde: ouvreLeModule('factures'),
    charger: () => import('../factures/SectionsFactures.jsx').then((m) => ({ default: m.SectionFacturesTextes })),
  },
  {
    id: 'factures_email', libelle: "Factures : e-mail d’envoi", onglet: "E-mail d'envoi", detail: 'Choisissez comment prévenir le client. Adaptez l’objet, les destinataires en copie et le message.',
    groupe: 'modules', portee: 'personne', module: 'factures',
    garde: ouvreLeModule('factures'),
    charger: () => import('../factures/SectionsFactures.jsx').then((m) => ({ default: m.SectionFacturesEmail })),
  },
];

// Renvois : les petits réglages rendus à leur module (règle de tri en tête).
// Ils ne sont pas des sections : rien à charger, aucune place dans la liste
// des espaces. La recherche les rend avec leur endroit (`ou`, une phrase
// entière, traduite d'un bloc) et « Y aller » ouvre la page du module. Même
// garde que la section d'avant : la recherche ne montre à personne un
// réglage qu'il ne peut pas toucher.
export const RENVOIS = [
  // 22.11.2026 : la carte d'accueil des recettes est redevenue une section
  // (Cartes & Recettes, plan 15, lot 2). Les menus types des groupes sont du
  // contenu : ils restent dans le module, la recherche y mène.
  {
    id: 'renvoi_groupes_menus', libelle: 'Menus types des groupes', page: 'groupes',
    ou: "Dans Groupes, ouvrez l’onglet « Menus ».",
    motsCles: 'menu groupe mariage banquet composer',
    garde: (ctx) => ouvreLeModule('groupes')(ctx) && estDirectionModules(ctx.user?.role),
  },
  {
    id: 'renvoi_planning_masques', libelle: 'Personnes masquées du planning', page: 'planning',
    ou: 'Dans le Planning, ouvrez le menu « Gérer ».',
    motsCles: 'masquer cacher retirer équipier affichage',
    garde: (ctx) => ouvreLeModule('planning')(ctx) && estDirectionPlanning(ctx.user?.role),
  },
  {
    id: 'renvoi_caisse_mode_test', libelle: 'Passer un poste en mode test', page: 'caisse',
    ou: 'Dans la Caisse, ouvrez le menu « Plus ».',
    motsCles: 'essai formation test poste caisse',
    garde: (ctx) => ouvreLeModule('caisse')(ctx) && ROLES_MODE_TEST.includes(ctx.user?.role),
  },
];

export function renvoisVisibles(ctx) {
  return RENVOIS.filter((renvoi) => {
    try { return renvoi.garde(ctx) === true; } catch { return false; }
  });
}

export function chercherRenvois(renvois, requete) {
  const correspond = makeSearchMatcher(requete);
  if (!correspond.active) return [];
  return renvois.filter((r) => correspond(r.libelle, r.ou, r.motsCles));
}

// Signaux de changement d'une section (services/reglagesSignal.js).
export function signauxDe(id) {
  const section = SECTIONS.find((s) => s.id === id);
  if (!section) return [];
  return section.signaux || [section.id];
}

// Reprise d'un autre établissement : les sections de la liste blanche (et
// celles dites non reprises) dont la garde passe ici. Parcourt ces seules
// sections, jamais sectionsVisibles, qui rappellerait la garde de la reprise.
const gardePasse = (id, ctx) => {
  const section = SECTIONS.find((s) => s.id === id);
  try { return Boolean(section) && section.garde(ctx) === true; } catch { return false; }
};
export const sectionsReprenables = (ctx) => REPRENABLES.filter((e) => gardePasse(e.section, ctx));
export const sectionsNonReprises = (ctx) => NON_REPRISES.filter((e) => gardePasse(e.section, ctx));
export function gardeReprise(ctx) {
  return idsSources(ctx?.user, ctx?.etablissement?.id).length > 0 && sectionsReprenables(ctx).length > 0;
}

export function sectionsVisibles(ctx) {
  return SECTIONS.filter((section) => {
    try { return section.garde(ctx) === true; } catch { return false; }
  });
}

// Sections rangées par groupe, dans l'ordre du registre ; un groupe vide
// n'apparaît pas.
export function sectionsParGroupe(sections) {
  return GROUPES
    .map((groupe) => ({ ...groupe, sections: sections.filter((s) => s.groupe === groupe.id) }))
    .filter((groupe) => groupe.sections.length > 0);
}

// L'entrée de la liste qui porte une section : son module dans l'espace
// « Les modules », elle-même ailleurs.
export const idEntree = (section) => (section.groupe === 'modules' && section.module ? `module:${section.module}` : section.id);

// Les entrées de la liste, par espace. Une entrée de module porte ses sections
// visibles dans l'ordre du registre ; son détail les nomme (pilules), ou
// reprend celui de sa section unique.
export function entreesParGroupe(sections) {
  return sectionsParGroupe(sections).map((groupe) => {
    const entrees = [];
    groupe.sections.forEach((section) => {
      const id = idEntree(section);
      let entree = entrees.find((e) => e.id === id);
      if (!entree) {
        entree = {
          id,
          groupe: groupe.id,
          module: id.startsWith('module:') ? section.module : null,
          libelle: id.startsWith('module:') ? (MODULES[section.module] || section.libelle) : section.libelle,
          sections: [],
        };
        entrees.push(entree);
      }
      entree.sections.push(section);
    });
    // Détail d'une entrée de module : la liste de ses pilules, en morceaux
    // (chacun traduit par le glossaire, jamais une phrase assemblée).
    entrees.forEach((e) => {
      e.detail = e.sections.length > 1
        ? e.sections.map((s) => s.onglet || s.libelle)
        : e.sections[0].detail;
    });
    return { ...groupe, entrees };
  });
}

// Recherche dans les réglages : libellé, onglet, détail, mots-clés, nom du
// module et de l'espace. Rend les sections trouvées, dans l'ordre du registre.
export function chercherSections(sections, requete) {
  const correspond = makeSearchMatcher(requete);
  if (!correspond.active) return [];
  return sections.filter((s) => correspond(
    s.libelle, s.onglet, s.detail, s.motsCles,
    s.module ? MODULES[s.module] : '',
    GROUPES.find((g) => g.id === s.groupe)?.label,
  ));
}

// Le chemin d'une section, pour le fil au-dessus du titre et les résultats de
// recherche : l'espace, puis le module s'il y en a un.
export function cheminDe(section) {
  const groupe = GROUPES.find((g) => g.id === section.groupe)?.label || '';
  const module = section.groupe === 'modules' && section.module ? MODULES[section.module] : null;
  return module ? [groupe, module] : [groupe];
}
