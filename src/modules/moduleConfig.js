export const roles = {
  consultant:   { label: 'Consultant culinaire',  color: '#003042' },
  patron:       { label: 'Patron / Directeur',    color: '#1a5276' },
  resp_cuisine: { label: 'Responsable cuisine',   color: '#1e6b40' },
  cuisinier:    { label: 'Cuisinier',             color: '#6c3483' },
  serveur:      { label: 'Serveur / Serveuse',    color: '#2e7ab8' },
  hote:         { label: 'Hôte / Réception',      color: '#0e7490' },
  praticien_spa: { label: 'Praticien(ne) spa',    color: '#2f6f77' },
  // Branche Hôtel (lot H1) : réception, gouvernante, femmes et valets de
  // chambre, technique. Mêmes listes dans create-user (validation.ts),
  // ai-proxy (ALL_ROLES) et spa-mailer (ROLES_EQUIPE).
  receptionniste:   { label: 'Réceptionniste',       color: '#2874a6' },
  gouvernante:      { label: 'Gouvernante',          color: '#7d6608' },
  femme_de_chambre: { label: 'Femme / valet de chambre', color: '#b7950b' },
  technicien:       { label: 'Technicien(ne)',       color: '#616a6b' },
};

// Règle des pôles (25.12.2026, utils/poles.js) : un rôle ouvre les modules de
// son pôle et ceux de tous les pôles, jamais ceux d'un autre. poles.test.mjs le
// contrôle ici, et fermerHorsDuPole l'applique aux droits enregistrés en base.
// La base accepte encore le responsable de cuisine à la Caisse, aux Bons cadeaux
// et aux Notes de frais : un accès donné à une personne y marche donc.
// caisse (05.11.2026) : consultant, patron et serveur par défaut ; réglable par
// personne comme les autres clés.
// statistiques (12.11.2026) : consultant, patron, resp_cuisine et hote par
// défaut ; une clé absente de la table permissions prend ce défaut.
// points (14.11.2026) : ouvert à tous ; l'entrée n'apparaît pour un employé
// que si le système est allumé pour l'établissement et qu'il y participe
// (entreeMenuVisible, src/modules/points/bareme.js).
// bons_cadeaux (06.12.2026) : consultant, patron et serveur par défaut, comme la
// caisse (en base : bons_cadeaux_peut_utiliser).
// boissons (22.11.2026, Carte des boissons) : consultant, patron, resp_cuisine,
// serveur et hote par défaut ; une clé absente de la table permissions prend
// ce défaut. Modifier la carte demande en plus le droit d'action carte_boissons.
// notes_frais (18.12.2026, Notes de frais) : consultant et patron par défaut,
// clé stricte (en base : user_peut_ouvrir('notes_frais')).
export const defaultPermissions = {
  consultant:   { caisse: true, bons_cadeaux: true, boissons: true,  dashboard: true,  planning: true,  recettes: true,  inventaire: true,  pertes: true,  haccp: true,  sop: true,  fiches_salle: true,  documents: true,  catalogue: true,  consultant_tools: true,  faq: true,  previsions: true,  commande: true, mep: true,  kds: true,  messages: true, groupes: true, spa: true, journal: true, hebergement: true, etages: true , demandes: true, activites: true, passations: true, repas: true, technique: true, comptabilite: true, statistiques: true, points: true, notes_frais: true },
  patron:       { caisse: true, bons_cadeaux: true, boissons: true,  dashboard: true,  planning: true,  recettes: true,  inventaire: true,  pertes: true,  haccp: true,  sop: true,  fiches_salle: true,  documents: true,  catalogue: true,  consultant_tools: false, faq: false,  previsions: true,  commande: true, mep: true,  kds: false, messages: true, groupes: true, spa: true, journal: true, hebergement: true, etages: true , demandes: true, activites: true, passations: true, repas: true, technique: true, comptabilite: true, statistiques: true, points: true, notes_frais: true },
  resp_cuisine: { caisse: false, bons_cadeaux: false, boissons: true,  dashboard: true,  planning: true,  recettes: true,  inventaire: true,  pertes: true,  haccp: true,  sop: true,  fiches_salle: true,  documents: true,  catalogue: true,  consultant_tools: false, faq: false,  previsions: true,  commande: true, mep: true,  kds: true,  messages: true, groupes: true, spa: false, journal: false, hebergement: false, etages: false , demandes: false, activites: false, passations: true, repas: true, technique: false, comptabilite: false, statistiques: true, points: true, notes_frais: false },
  cuisinier:    { caisse: false, bons_cadeaux: false, boissons: false, dashboard: true,  planning: true,  recettes: true,  inventaire: false, pertes: true,  haccp: true,  sop: true,  fiches_salle: false, documents: true,  catalogue: true,  consultant_tools: false, faq: false,  previsions: false, commande: true, mep: true,  kds: true,  messages: true, groupes: true, spa: false, journal: false, hebergement: false, etages: false , demandes: false, activites: false, passations: true, repas: true, technique: false, comptabilite: false, statistiques: false, points: true, notes_frais: false },
  serveur:      { caisse: true, bons_cadeaux: true, boissons: true,  dashboard: true,  planning: true,  recettes: false, inventaire: false, pertes: false, haccp: false, sop: true,  fiches_salle: true,  documents: true,  catalogue: false, consultant_tools: false, faq: false,  previsions: true,  commande: true, mep: false, kds: false, messages: true, groupes: true, spa: true, journal: false, hebergement: false, etages: false , demandes: true, activites: true, passations: true, repas: true, technique: false, comptabilite: false, statistiques: false, points: true, notes_frais: false },
  // Hôte / réception (revue des rôles hôtel, 27.11.2026) : son planning et son
  // pointage comme toute l'équipe (il est planifié en Salle), et les SOP, où une
  // checklist peut déjà lui être désignée.
  hote:         { caisse: false, bons_cadeaux: false, boissons: true, dashboard: false, planning: true,  recettes: false, inventaire: false, pertes: false, haccp: false, sop: true,  fiches_salle: false, documents: false, catalogue: false, consultant_tools: false, faq: false, previsions: true,  commande: true, mep: false, kds: false, messages: true, groupes: true, spa: true, journal: false, hebergement: true, etages: true , demandes: true, activites: true, passations: true, repas: true, technique: true, comptabilite: false, statistiques: true, points: true, notes_frais: false },
  // Praticien(ne) spa : les soins en cabine. Spa & clients, son planning et la
  // messagerie ; rien de la cuisine ni de la salle. Dans un hôtel (27.11.2026) :
  // les Demandes et les Passations, qui ont un pôle Spa (poleDuRole) et un canal
  // spa en base (canal_participant) que personne de l'équipe du spa ne lisait.
  praticien_spa: { caisse: false, bons_cadeaux: false, boissons: false, dashboard: false, planning: true, recettes: false, inventaire: false, pertes: false, haccp: false, sop: false, fiches_salle: false, documents: false, catalogue: false, consultant_tools: false, faq: false, previsions: false, commande: false, mep: false, kds: false, messages: true, groupes: false, spa: true, journal: false, hebergement: false, etages: false , demandes: true,  activites: false, passations: true, repas: false, technique: false, comptabilite: false, statistiques: false, points: true, notes_frais: false },
  // Rôles hôtel (lot H1). La réception tient les séjours, les réservations de
  // table et les groupes ; la gouvernante et les femmes et valets de chambre
  // tiennent les étages (la gouvernante lit aussi les séjours pour préparer
  // les arrivées) ; la technique lit les étages (chambres hors service) en
  // attendant son module (lot H8). Revue du 27.11.2026 : la réception voit le
  // Spa (elle y prend les rendez-vous des clients de l'hôtel) ; la réception et la
  // technique ouvrent les SOP (checklists d'ouverture et de fermeture, tournée
  // technique), comme les étages ; chacun des quatre rôles peut s'y voir
  // désigner une checklist (SectionReglagesSop).
  receptionniste:   { caisse: false, bons_cadeaux: false, boissons: false, dashboard: true,  planning: true,  recettes: false, inventaire: false, pertes: false, haccp: false, sop: true, fiches_salle: false, documents: true,  catalogue: false, consultant_tools: false, faq: false, previsions: true,  commande: false, mep: false, kds: false, messages: true, groupes: true,  spa: true,  journal: false, hebergement: true,  etages: true , demandes: true, activites: true, passations: true, repas: true, technique: true, comptabilite: false, statistiques: false, points: true, notes_frais: false },
  gouvernante:      { caisse: false, bons_cadeaux: false, boissons: false, dashboard: true,  planning: true,  recettes: false, inventaire: false, pertes: false, haccp: false, sop: true,  fiches_salle: false, documents: true,  catalogue: false, consultant_tools: false, faq: false, previsions: false, commande: false, mep: false, kds: false, messages: true, groupes: false, spa: false, journal: false, hebergement: true,  etages: true , demandes: true, activites: false, passations: true, repas: false, technique: true, comptabilite: false, statistiques: false, points: true, notes_frais: false },
  femme_de_chambre: { caisse: false, bons_cadeaux: false, boissons: false, dashboard: false, planning: true,  recettes: false, inventaire: false, pertes: false, haccp: false, sop: true,  fiches_salle: false, documents: false, catalogue: false, consultant_tools: false, faq: false, previsions: false, commande: false, mep: false, kds: false, messages: true, groupes: false, spa: false, journal: false, hebergement: false, etages: true , demandes: true, activites: false, passations: true, repas: false, technique: true, comptabilite: false, statistiques: false, points: true, notes_frais: false },
  technicien:       { caisse: false, bons_cadeaux: false, boissons: false, dashboard: false, planning: true,  recettes: false, inventaire: false, pertes: false, haccp: false, sop: true, fiches_salle: false, documents: true,  catalogue: false, consultant_tools: false, faq: false, previsions: false, commande: false, mep: false, kds: false, messages: true, groupes: false, spa: false, journal: false, hebergement: false, etages: true , demandes: true, activites: false, passations: true, repas: false, technique: true, comptabilite: false, statistiques: false, points: true, notes_frais: false },
};

// Modules dont le droit « gérer » (modifier + supprimer) est configurable
// dans Rôles & accès (case « Modifier », réglée personne par personne ;
// le rôle donne la valeur de départ).
// `defaultRoles` : rôles autorisés tant qu'aucun droit explicite n'est stocké
// en base ; sans cette clé, defaultManageRoles s'applique. Les défauts
// reproduisent les gardes historiques de chaque module.
// groupes : « gérer » = créer / modifier / annuler un groupe. Faire avancer
// l'état (à lire → lu → prêt) reste ouvert à tous les rôles, c'est le principe
// du code couleur. Défaut calqué sur le trigger (migration 20260920, élargie
// au cuisinier par 20260926).
// Volontairement absents : dashboard et messages (aucune action à restreindre),
// commande (la génération = IA, consultant only), kds (écran opérationnel du
// passe) et les pages consultant-only (garde dure par rôle dans LegacyModuleHost).
export const manageableModules = [
  // planning : la gouvernante planifie les étages (revue des rôles hôtel,
  // 27.11.2026) ; le droit couvre tout le planning de la maison, comme pour le
  // responsable de cuisine. Mêmes rôles en base (migration
  // 20261127_roles_hotel_droits).
  { id: 'planning', label: 'Planning & Pointage', permet: 'Créer et modifier les horaires', defaultRoles: ['consultant', 'patron', 'resp_cuisine', 'gouvernante'] },
  { id: 'recettes', label: 'Cartes & Recettes', permet: 'Modifier les cartes', defaultRoles: ['consultant', 'patron', 'resp_cuisine'] },
  { id: 'inventaire', label: 'Inventaire', permet: 'Corriger, rouvrir ou supprimer un inventaire', defaultRoles: ['consultant', 'patron', 'resp_cuisine'] },
  { id: 'pertes', label: 'Pertes', permet: 'Valider ou supprimer une perte' },
  { id: 'haccp', label: 'HACCP', permet: 'Supprimer un relevé et exporter le dossier' },
  { id: 'sop', label: 'SOPs & Checklists', permet: 'Créer et modifier les procédures' },
  { id: 'fiches_salle', label: 'Fiches salle', permet: 'Créer et modifier les fiches' },
  { id: 'documents', label: 'Documents', permet: 'Ajouter, classer et supprimer des documents' },
  { id: 'catalogue', label: 'Catalogue produits', permet: 'Ajouter et modifier les produits' },
  // previsions et groupes : la réception tient aussi les réservations de table
  // et les groupes (27.11.2026, même migration).
  { id: 'previsions', label: 'Réservations', permet: 'Prendre et modifier les réservations', defaultRoles: ['consultant', 'patron', 'resp_cuisine', 'hote', 'receptionniste'] },
  { id: 'groupes', label: 'Groupes', permet: 'Créer et modifier les groupes', defaultRoles: ['consultant', 'patron', 'resp_cuisine', 'cuisinier', 'hote', 'receptionniste'] },
  { id: 'mep', label: 'Mise en place', permet: 'Préparer les listes et cocher les tâches', defaultRoles: ['resp_cuisine', 'cuisinier'] },
  // spa : prendre les rendez-vous, tenir les fiches clients, rédiger les
  // comptes rendus de séance. Ouvert à toute l'équipe du spa par défaut, et à
  // la réception d'un hôtel (27.11.2026). La base ne filtre ces écritures que
  // par établissement (spa_clients, spa_reservations, spa_seances).
  { id: 'spa', label: 'Spa', permet: 'Prendre les rendez-vous et suivre les clients', defaultRoles: ['consultant', 'patron', 'resp_cuisine', 'cuisinier', 'serveur', 'hote', 'praticien_spa', 'receptionniste'] },
  // Branche Hôtel (lot H0). hebergement : créer et modifier les séjours, les
  // chambres et leurs catégories. etages : changer le statut de ménage d'une
  // chambre, l'attribuer à quelqu'un, noter un motif hors service. La base lit
  // les mêmes cases (user_peut_gerer, migration 20261028_hotel_h0) : cochables
  // pour n'importe qui, sans verrou rolesEcritureBase.
  // Lot H1 : la réception gère les séjours ; gouvernante, femmes et valets de
  // chambre et réception changent les statuts (migration 20261028_hotel_h1,
  // mêmes rôles par défaut dans les policies).
  { id: 'hebergement', label: 'Hébergement', permet: 'Créer et modifier les séjours', defaultRoles: ['consultant', 'patron', 'receptionniste'] },
  { id: 'etages', label: 'Étages', permet: "Changer l'état des chambres", defaultRoles: ['consultant', 'patron', 'gouvernante', 'femme_de_chambre', 'receptionniste'] },
  // demandes (lot H2) : « gérer » = supprimer une demande ; créer et faire
  // avancer restent ouverts à toute l'équipe (RLS demandes_insert et _update).
  { id: 'demandes', label: 'Demandes', permet: 'Supprimer une demande', defaultRoles: ['consultant', 'patron', 'receptionniste'] },
  // activites (lot H5) : « gérer » = créer et modifier le programme, supprimer
  // une inscription ou une consommation ; inscrire et pointer restent ouverts à
  // toute l'équipe (RLS activite_inscriptions et consommations). Les forfaits
  // et leurs droits se modifient en direction seulement (policies).
  { id: 'activites', label: 'Activités et forfaits', permet: 'Créer et modifier les activités', defaultRoles: ['consultant', 'patron', 'receptionniste', 'hote'] },
  // passations (lot H6) : « gérer » = tenir les tâches récurrentes, corriger ou
  // supprimer la passation ou le message d'un autre ; écrire, lire et cocher
  // restent ouverts à toute l'équipe (RLS idem).
  { id: 'passations', label: 'Passations', permet: 'Régler les tâches et corriger les messages', defaultRoles: ['consultant', 'patron', 'receptionniste', 'gouvernante', 'resp_cuisine'] },
  // repas (lot H7) : « gérer » = corriger les articles d'une commande de room
  // service, la supprimer ; prendre une commande et la faire avancer restent
  // ouverts à toute l'équipe (RLS et déclencheur hotel_h7_coherence).
  { id: 'repas', label: 'Repas hôtel', permet: 'Corriger ou supprimer une commande', defaultRoles: ['consultant', 'patron', 'resp_cuisine', 'receptionniste', 'serveur'] },
  // technique (lot H8) : « gérer » = tenir les équipements et le préventif,
  // réassigner et supprimer un ordre de travail ; ouvrir un ordre et faire
  // avancer le sien restent ouverts à toute l'équipe (RLS et déclencheur
  // hotel_h8_coherence, mêmes rôles par défaut).
  { id: 'technique', label: 'Technique', permet: 'Suivre les équipements et répartir le travail', defaultRoles: ['consultant', 'patron', 'technicien', 'gouvernante'] },
  // points (lot P1) : « gérer » = allumer le système, régler les rôles et le
  // barème, tenir la boutique, traiter les commandes, ajuster un solde.
  // La base lit la même case (user_peut_gerer('points', …), migration
  // 20261114_points_boutique) : consultant et patron par défaut.
  { id: 'points', label: 'Points & boutique', permet: 'Régler les points et la boutique' },
  // boissons (22.11.2026) : « gérer » = ajouter, modifier et retirer les
  // boissons, leurs formats et les cartes de boissons, avec le droit d'action
  // carte_boissons. La base lit les mêmes cases depuis le lot C
  // (boissons_peut_modifier, migration 20261123_carte_boissons_droits) :
  // seule voie pour les formats et pour créer une carte de boissons ; sur une
  // carte de boissons, ses liens et ses plats, les droits des écrans qui les
  // écrivent aujourd'hui (recettes, fiches, chiffrage) restent acceptés
  // jusqu'au lot D.
  { id: 'boissons', label: 'Carte des boissons', permet: 'Modifier les boissons et leurs prix' },
  // notes_frais (18.12.2026) : « gérer » = voir les notes de toute l'équipe,
  // les passer traitées ou à traiter, les corriger et les supprimer. Sans la
  // case : ses propres notes, corrigées tant qu'elles sont à traiter. La base
  // lit la même case (user_peut_gerer('notes_frais', …), migration
  // 20261218_notes_de_frais), mêmes rôles par défaut : les tenir en phase.
  { id: 'notes_frais', label: 'Notes de frais', permet: "Traiter les notes de toute l'équipe" },
];

// Rôles que la BASE laisse écrire dans un module (RLS fondée sur le rôle, relevée
// en prod le 30.09.2026). Un droit « gérer » accordé hors de ces rôles serait
// refusé par Supabase : canManageModule le refuse aussi, et Rôles & accès
// verrouille la case. Module absent = la base ne filtre que par établissement,
// ou suit elle-même la case « Modifier ».
//   mep        : mep_listes, mep_items
// Réservations (previsions) : retiré le 01.10.2026. La RLS de ses cinq tables
// appelle user_peut_gerer('previsions', …) (migration 20261001), qui lit la
// même case « Modifier » que le front : cochable pour n'importe qui.
// Groupes : retiré le 28.10.2026, même mécanique (user_peut_gerer('groupes', …)
// dans la politique INSERT et le trigger, migration 20261028).
export const rolesEcritureBase = {
  mep:        ['consultant', 'resp_cuisine', 'cuisinier'],
  // points (P2, F8) : points_gere exige le rôle consultant ou patron en plus
  // de la case ; hors direction, la case « Modifier » est verrouillée.
  points:     ['consultant', 'patron'],
};

// Rôles autorisés à gérer un module quand aucun droit explicite n'est défini.
export const defaultManageRoles = ['consultant', 'patron'];

// Droits d'action plus fins qu'un module entier, rattachés à un module. Même
// stockage que « gérer » (clé manage:<id> dans permissions et
// permissions_utilisateurs) : canManageModule(role, id) les lit côté front,
// user_peut_gerer(id, …) côté base.
//   factures_achat : marquer une facture d'achat réglée (Inventaire, onglet
//   Factures). Vérifié en base par le déclencheur achats_documents_garde_reglement
//   (migration 20261007), avec les mêmes rôles par défaut : les tenir en phase.
//   fiches : créer, modifier et dupliquer les fiches et les plats dans
//   Cartes & Recettes. Demande aussi « Modifier » du module (requiertGerer).
//   Garde de présentation pour les mets : recettes, plats, plat_recettes et
//   carte_plats ne vérifient en base que l'établissement (user_can_access_etab).
//   Pour les boissons, la base lit recettes et fiches comme droit hérité
//   (migration 20261123_carte_boissons_droits, retiré au lot D).
//   chiffrage : l'écran Chiffrage de Cartes & Recettes (coûts, prix de vente,
//   food cost, marges), venu des Outils consultant le 18.11.2026 pour que la
//   direction et la comptabilité chiffrent seules. Sans « Modifier » : on peut
//   chiffrer sans toucher aux fiches. Garde de présentation pour les mets ;
//   la base l'accepte pour réécrire un plat de boissons (lot C, durable).
export const droitsAction = [
  { id: 'factures_achat', module: 'inventaire', label: 'Suivre les factures et leur paiement', defaultRoles: ['consultant', 'patron'] },
  { id: 'fiches', module: 'recettes', label: 'Créer et modifier les plats et les fiches', defaultRoles: ['consultant', 'patron'], requiertGerer: true },
  { id: 'chiffrage', module: 'recettes', label: 'Voir les coûts et fixer les prix', defaultRoles: ['consultant', 'patron'] },
  //   inspection : passer une chambre « inspectée » (Étages, lot H1). Vérifié
  //   en base par le déclencheur chambres_garde_colonnes (migration
  //   20261028_hotel_h1), mêmes rôles par défaut : les tenir en phase.
  { id: 'inspection', module: 'etages', label: 'Inspecter les chambres', defaultRoles: ['consultant', 'patron', 'gouvernante'], requiertGerer: true },
  //   carte_boissons : ajouter et modifier les boissons, leurs formats, leurs
  //   prix et les cartes de boissons (Carte des boissons, 22.11.2026). Demande
  //   aussi « Modifier » du module. Vérifié en base depuis le lot C
  //   (boissons_peut_modifier, mêmes rôles par défaut : les tenir en phase).
  { id: 'carte_boissons', module: 'boissons', label: 'Modifier les boissons et leurs prix', defaultRoles: ['consultant', 'patron'], requiertGerer: true, uneCase: true },
  //   factures_groupes : devis, factures et paiements des groupes (onglet
  //   « Devis et factures » de Groupes). Vérifié en base par la RLS des tables
  //   groupe_devis, groupe_factures, groupe_paiements et la lecture de
  //   facturation_reglages (user_peut_gerer, migration 20261123), mêmes rôles
  //   par défaut : les tenir en phase. L'identité légale (IBAN) et les délais ne
  //   s'écrivent que par le consultant et le patron, case ou non.
  { id: 'factures_groupes', module: 'groupes', label: 'Faire les devis et les factures', defaultRoles: ['consultant', 'patron'] },
  //   categories_equipe : créer, renommer, ordonner et supprimer les catégories
  //   de l'équipe (Salle, Cuisine, Spa...) et régler leurs rôles d'office
  //   (Réglages, Établissement et équipe, 11.12.2026). Demande aussi
  //   « Modifier » du planning. Vérifié en base par les politiques de
  //   planning_groupes et planning_groupe_roles et par
  //   planning_groupe_supprimer (peut_gerer_categories_equipe, migration
  //   20261211_categories_equipe_schema), mêmes rôles par défaut : les tenir
  //   en phase. Changer une personne de catégorie reste à qui gère le planning.
  { id: 'categories_equipe', module: 'planning', label: "Modifier les catégories de l'équipe", defaultRoles: ['consultant', 'patron'], requiertGerer: true },
];

// Rôles par défaut du droit « gérer » d'un module ou d'un droit d'action
// (defaultRoles de l'entrée, sinon defaultManageRoles).
export function getDefaultManageRoles(moduleId) {
  const entry = manageableModules.find((m) => m.id === moduleId)
    || droitsAction.find((d) => d.id === moduleId);
  return entry?.defaultRoles || defaultManageRoles;
}

// ─────────────────────────────────────────────────────────────────────────────
// Modules mis de côté : leur code reste dans src/modules/<dossier>/, mais ils
// sortent du menu, de la palette de commandes, des liens des autres modules et
// des routes (une page mémorisée ou un lien tombe sur un écran « mis de côté »).
// Pour ressortir un module : retirer son id de cette liste, rien d'autre.
//   • faq  → FAQ & Assistant IA (src/modules/faq/), mis de côté le 29.09.2026.
//     La traduction de l'app passe aussi par ai-proxy mais pas par ce module :
//     elle n'est pas concernée.
// ─────────────────────────────────────────────────────────────────────────────
export const modulesEnPause = ['faq'];

// ─────────────────────────────────────────────────────────────────────────────
// Catégories du menu (refonte de la navigation, 01.12.2026) : cinq domaines
// métier, dans cet ordre, pour tous les comptes. Chaque module en porte une
// (champ `categorie` de tousLesNavItems) ; le tableau de bord n'en a pas : il
// reste en tête, page d'accueil de la coque. Une catégorie sans module visible
// pour la personne n'est pas affichée.
//
// Les catégories sont fixées ici : l'ordre enregistré autrefois dans les réglages
// (app_settings.nav_order, [{ id, group }]) ne range plus un module que dans
// sa catégorie, son champ `group` n'est plus lu (useNavOrder).
// Un module neuf : une ligne dans tousLesNavItems, avec sa catégorie.
// ─────────────────────────────────────────────────────────────────────────────
export const CATEGORIES_MENU = [
  { id: 'cuisine', label: 'Cuisine' },
  { id: 'salle', label: 'Salle' },
  { id: 'administratif', label: 'Administratif' },
  { id: 'hotel', label: 'Hôtel' },
  { id: 'consultant', label: 'Consultant' },
];

export function libelleCategorie(id) {
  return CATEGORIES_MENU.find((c) => c.id === id)?.label || '';
}

// Range une liste de modules (déjà filtrée et ordonnée) : la tête (modules
// sans catégorie), puis une entrée par catégorie qui a au moins un module, dans
// l'ordre de CATEGORIES_MENU. L'ordre des modules dans une catégorie est celui
// de la liste reçue.
export function grouperParCategorie(items) {
  const tete = items.filter((item) => !item.categorie);
  const categories = CATEGORIES_MENU
    .map((c) => ({ ...c, items: items.filter((item) => item.categorie === c.id) }))
    .filter((c) => c.items.length > 0);
  return { tete, categories };
}

// La même liste, aplatie dans l'ordre affiché (raccourcis Alt + chiffre,
// palette, barre de la tablette).
export function ordonnerParCategorie(items) {
  const { tete, categories } = grouperParCategorie(items);
  return [...tete, ...categories.flatMap((c) => c.items)];
}

// Catégorie d'une page (null : tableau de bord, pages hors menu). Le pointage
// est une page du planning.
const PAGES_DU_MODULE = { pointage: 'planning' };
export function categorieDePage(page) {
  const id = PAGES_DU_MODULE[page] || page;
  return tousLesNavItems.find((item) => item.id === id)?.categorie || null;
}

// Tous les modules, mis de côté compris (libellés des écrans « mis de côté »),
// rangés par catégorie : cet ordre est celui du menu tant qu'aucun ordre n'est
// enregistré.
export const tousLesNavItems = [
  // Pas de mobileLabel : sur la page d'accueil tactile, le bouton du tableau
  // de bord s'appelle « Tableau de bord » (l'accueil, c'est la page elle-même).
  { id: 'dashboard', label: 'Tableau de bord', icon: '◉', categorie: null, permKey: 'dashboard' },

  // Cuisine
  { id: 'cartes', label: 'Cartes & Recettes', mobileLabel: 'Recettes', icon: '◈', categorie: 'cuisine', permKey: 'recettes' },
  { id: 'mep', label: 'Mise en place', mobileLabel: 'Mise en place', icon: '◲', categorie: 'cuisine', permKey: 'mep' },
  { id: 'kds', label: 'KDS Cuisine', mobileLabel: 'KDS', icon: '▣', categorie: 'cuisine', permKey: 'kds' },
  { id: 'haccp', label: 'HACCP', mobileLabel: 'HACCP', icon: '◎', categorie: 'cuisine', permKey: 'haccp' },
  { id: 'commande', label: 'Commande', mobileLabel: 'Commande', icon: '◰', categorie: 'cuisine', permKey: 'commande' },
  { id: 'catalogue', label: 'Catalogue produits', icon: '◇', categorie: 'cuisine', permKey: 'catalogue' },
  { id: 'inventaire', label: 'Inventaire', icon: '▦', categorie: 'cuisine', permKey: 'inventaire' },
  // Factures & achats : entrée à part, rattachée aux droits de l'Inventaire
  // (même clé, comme le pointage sur le planning) : visible pour les mêmes
  // personnes, dans les mêmes établissements. `rattacheA` : pas de case à
  // elle dans Paramètres ni dans Rôles & accès, pas de chiffre Alt, placée
  // juste après son module tant que l'ordre du menu ne la range pas.
  { id: 'achats', label: 'Factures & achats', icon: '▧', categorie: 'cuisine', permKey: 'inventaire', rattacheA: 'inventaire' },
  { id: 'pertes', label: 'Pertes', icon: '◬', categorie: 'cuisine', permKey: 'pertes' },

  // Salle
  { id: 'previsions', label: 'Réservations', icon: '◐', categorie: 'salle', permKey: 'previsions' },
  { id: 'groupes', label: 'Groupes', icon: '▤', categorie: 'salle', permKey: 'groupes' },
  // Caisse v1 (05.11.2026) : prise de commande par table, bons vers le KDS,
  // ventes directes. Coexiste avec l'intégration Lightspeed (pos / kds).
  { id: 'caisse', label: 'Caisse', mobileLabel: 'Caisse', icon: '◫', categorie: 'salle', permKey: 'caisse' },
  // Carte des boissons (22.11.2026) : les cartes de boissons, leurs boissons,
  // leurs formats et leurs prix, vendus par la Caisse.
  // Bons cadeaux sans la caisse (06.12.2026) : vendre, lire et utiliser les bons
  // dans une maison qui encaisse sur sa propre caisse. Module « à activer » ;
  // dans une maison à Caisse Jouanet, l'écran garde le mode caisse.
  { id: 'bons_cadeaux', label: 'Bons cadeaux', icon: '◇', categorie: 'salle', permKey: 'bons_cadeaux' },
  { id: 'boissons', label: 'Carte des boissons', mobileLabel: 'Boissons', icon: '◍', categorie: 'salle', permKey: 'boissons' },
  { id: 'fiches_salle', label: 'Fiches salle', icon: '□', categorie: 'salle', permKey: 'fiches_salle' },

  // Administratif
  { id: 'planning', label: 'Planning & Pointage', mobileLabel: 'Planning', icon: '◷', categorie: 'administratif', permKey: 'planning' },
  { id: 'messages', label: 'Messages privés', mobileLabel: 'Messages', icon: '✉', categorie: 'administratif', permKey: 'messages' },
  { id: 'documents', label: 'Documents', icon: '◱', categorie: 'administratif', permKey: 'documents' },
  { id: 'sop', label: 'SOPs & Checklists', icon: '◻', categorie: 'administratif', permKey: 'sop' },
  // Comptabilité (30.10.2026) : tout ce qui touche à l'argent, pour la
  // direction. Consultant et patron par défaut, réglable par personne (Rôles &
  // accès) ; garde permissions.comptabilite === true dans LegacyModuleHost.
  { id: 'comptabilite', label: 'Comptabilité', mobileLabel: 'Compta', icon: '¤', categorie: 'administratif', permKey: 'comptabilite' },
  // Notes de frais (18.12.2026) : photo du ticket et son total, à traiter puis
  // traitées par la direction. Clé stricte (PAGES_CLE_STRICTE).
  { id: 'notes_frais', label: 'Notes de frais', icon: '¤', categorie: 'administratif', permKey: 'notes_frais' },
  // Statistiques (12.11.2026) : tous les chiffres que la personne voit ailleurs
  // dans l'app, sur un graphique. Consultant, patron, responsable de cuisine
  // et hôte par défaut, réglable par personne (Rôles & accès) ; garde
  // permissions.statistiques === true dans LegacyModuleHost. Dans le module,
  // une famille de chiffres ne s'ouvre qu'à qui voit son écran d'origine.
  { id: 'statistiques', label: 'Statistiques', mobileLabel: 'Stats', icon: '◔', categorie: 'administratif', permKey: 'statistiques' },
  // Journal d'activité : consultant et patron seulement (garde dure, miroir de la RLS).
  { id: 'journal', label: "Journal d'activité", mobileLabel: 'Journal', icon: '☰', categorie: 'administratif', permKey: 'journal' },
  // Points & boutique (lot P1, 14.11.2026) : les points des employés et la
  // boutique de cadeaux. Visible pour qui gère ; pour un employé, seulement
  // quand le système est allumé et qu'il participe (useVisibleNav).
  { id: 'points', label: 'Points & boutique', mobileLabel: 'Points', icon: '◇', categorie: 'administratif', permKey: 'points' },

  // Hôtel. Branche Hôtel (lot H0) : modules « à activer », cochés d'office
  // quand le type de l'établissement est Hôtel ou Hôtel-Restaurant (TYPES_HOTEL).
  // Refonte Hôtel (D1, 04.12.2026) : « Chambres et séjours », une entrée qui
  // regroupe Activités, Passations et Repas hôtel (regrouperEntreesHotel).
  { id: 'hebergement', label: 'Chambres et séjours', mobileLabel: 'Chambres', icon: '⌂', categorie: 'hotel', permKey: 'hebergement' },
  { id: 'etages', label: 'Étages', icon: '▥', categorie: 'hotel', permKey: 'etages' },
  // Lot H2 : demandes d'un hôte ou d'un collègue adressées à un pôle.
  { id: 'demandes', label: 'Demandes', icon: '◉', categorie: 'hotel', permKey: 'demandes' },
  // Lot H5 : programme d'activités, forfaits all inclusive et consommations.
  { id: 'activites', label: 'Activités', icon: '✦', categorie: 'hotel', permKey: 'activites' },
  // Lot H6 : cahier de passation, canaux de pôle, tâches récurrentes.
  { id: 'passations', label: 'Passations', icon: '✎', categorie: 'hotel', permKey: 'passations' },
  // Lot H7 : couverts des repas, room service, réservations liées au séjour.
  { id: 'repas', label: 'Repas hôtel', icon: '◌', categorie: 'hotel', permKey: 'repas' },
  // Lot H8 : ordres de travail, préventif, équipements, chambres hors service.
  { id: 'technique', label: 'Technique', icon: '⚙', categorie: 'hotel', permKey: 'technique' },
  // Spa & clients : rangé avec l'hôtel (choix de Jérémy, 01.12.2026), seul
  // aussi dans un établissement de type Spa.
  { id: 'spa', label: 'Spa & clients', mobileLabel: 'Spa', icon: '❀', categorie: 'hotel', permKey: 'spa' },

  // Consultant
  { id: 'consultant_tools', label: 'Outils consultant', mobileLabel: 'Outils', icon: '◆', categorie: 'consultant', permKey: 'consultant_tools' },
  { id: 'faq', label: 'FAQ & Assistant', mobileLabel: 'FAQ', icon: '✦', categorie: 'consultant', permKey: 'faq' },
];

export const navItems = tousLesNavItems.filter((item) => !modulesEnPause.includes(item.id));

// ─────────────────────────────────────────────────────────────────────────────
// Entrée « Chambres et séjours » (refonte Hôtel, D1, 04.12.2026) : le menu
// Hôtel passe de huit entrées à cinq. Hébergement, Repas hôtel, Activités et
// Passations restent quatre pages, avec leurs droits, leur case dans
// Paramètres et dans Rôles & accès, et leur garde peutOuvrirPage ; le menu
// n'en montre qu'une, et des onglets en tête de chaque page mènent aux autres
// (OngletsHotel). Pas d'alias de page : un alias retirerait Repas hôtel à qui
// n'a pas Hébergement (cuisinier, serveur).
//
// L'entrée est la première page permise dans l'ordre ci-dessous : Hébergement
// quand la personne l'a, sinon Repas hôtel (cuisine et salle), puis les
// autres. Les pages qu'elle porte (`pages`) allument l'entrée dans le menu. Les
// autres sortent du menu mais restent dans la palette « Aller à », rattachées
// à l'entrée (`rattacheA` : pas de chiffre Alt).
// ─────────────────────────────────────────────────────────────────────────────
export const PAGES_ENTREE_HOTEL = ['hebergement', 'repas', 'activites', 'passations'];

export function regrouperEntreesHotel(items) {
  const membres = PAGES_ENTREE_HOTEL.map((id) => items.find((item) => item.id === id)).filter(Boolean);
  if (membres.length < 2) return { entrees: items, rattachees: [] };
  const [tete] = membres;
  const pages = membres.map((item) => item.id);
  const entree = { ...tete, pages };
  return {
    entrees: items.flatMap((item) => (item === tete ? [entree] : (pages.includes(item.id) ? [] : [item]))),
    rattachees: membres.slice(1).map((item) => ({ ...item, rattacheA: tete.id })),
  };
}

// Onglets des pages de l'entrée, pour la page ouverte : ceux que la personne
// peut ouvrir dans cet établissement, dans l'ordre de l'entrée. Moins de deux :
// aucun onglet.
export const LIBELLES_ONGLETS_HOTEL = { hebergement: 'Chambres', repas: 'Repas', activites: 'Activités', passations: 'Passations' };
export function ongletsHotel(etablissement, user, permissions = {}) {
  const onglets = PAGES_ENTREE_HOTEL
    .filter((id) => isPageActiveForEtab(etablissement, id) && peutOuvrirPage(id, user, permissions))
    .map((id) => ({ id, label: LIBELLES_ONGLETS_HOTEL[id] }));
  return onglets.length < 2 ? [] : onglets;
}

// ─────────────────────────────────────────────────────────────────────────────
// Modules activés par établissement (colonne etablissements.modules_actifs).
// Le consultant choisit, établissement par établissement, les modules proposés
// dans le menu. Se cumule avec les permissions par rôle : un module doit être
// activé pour l'établissement ET permis au rôle pour apparaître.
//
// Toujours présents, jamais désactivables : le tableau de bord (page d'accueil,
// point de chute de toute navigation ; sauf dans un spa, voir TYPE_SPA) et les
// outils du consultant, qui travaillent sur tous ses établissements.
// ─────────────────────────────────────────────────────────────────────────────
// points : le système s'allume établissement par établissement dans le module
// lui-même (points_reglages.actif) ; une case de plus dans Paramètres le
// cacherait au patron qui doit l'allumer.
export const alwaysOnModuleKeys = ['dashboard', 'consultant_tools', 'faq', 'journal', 'points'];

// Modules que le consultant peut activer ou non, dans l'ordre du menu par défaut.
// Une entrée rattachée suit la case de son module.
export const etabToggleableModules = navItems.filter((item) => !alwaysOnModuleKeys.includes(item.permKey) && !item.rattacheA);

// Modules « à activer » : hors du périmètre restaurant, ils ne s'affichent que
// dans un établissement qui les a explicitement cochés. Un établissement jamais
// réglé (modules_actifs NULL) ne les voit donc pas : le spa n'apparaît pas au
// Rucher le jour de sa mise en ligne, ni Hébergement et Étages aux hôtels déjà
// en base tant que le consultant ne les a pas cochés.
export const optInModuleKeys = ['spa', 'hebergement', 'etages', 'demandes', 'activites', 'passations', 'repas', 'technique', 'bons_cadeaux', 'remplacements'];

// Fonctions à activer : une clé de modules_actifs sans entrée de menu, qui
// allume une fonction dans un module (lot RH-R1 : « Remplacer un absent »
// dans le Planning). Toujours « à activer » : NULL ne les allume pas. La base
// lit la même clé (remplacement_actif).
export const fonctionsActivables = [
  { id: 'remplacements', permKey: 'remplacements', label: 'Remplacer un absent', detail: "Dans le Planning : proposer le service d’un absent à l’équipe." },
];

// Modules d'un établissement jamais réglé (modules_actifs NULL).
export const defaultEtabModuleKeys = etabToggleableModules
  .map((item) => item.permKey)
  .filter((key) => !optInModuleKeys.includes(key));

// ─────────────────────────────────────────────────────────────────────────────
// Types d'établissement (colonne etablissements.type, texte libre en base).
//
// Un spa n'a pas l'outillage d'un restaurant : à sa création, seuls « Spa &
// clients » et « Planning & Pointage » sont cochés, et il n'a PAS de tableau de
// bord (sa page d'accueil est le module Spa). Le consultant garde ses outils.
// ─────────────────────────────────────────────────────────────────────────────
export const TYPE_SPA = 'Spa';
export const TYPES_ETABLISSEMENT = [
  'Restaurant', 'Restaurant gastronomique', 'Brasserie', 'Bistrot', 'Hôtel-Restaurant', 'Hôtel', 'Café-Restaurant',
  'Traiteur', 'Collectivité', TYPE_SPA, 'Autre',
];
export const MODULES_SPA = ['spa', 'planning'];

const normaliserType = (type) => String(type || '').trim().toLowerCase();
export const estTypeSpa = (type) => normaliserType(type) === TYPE_SPA.toLowerCase();
export const estEtablissementSpa = (etablissement) => estTypeSpa(etablissement?.type);

// Branche Hôtel (lot H0) : un hôtel garde tout l'outillage restaurant et reçoit
// en plus Hébergement et Étages. Le type ne ferme rien : il préremplit
// modules_actifs au choix du type, le consultant ajuste ensuite. Un hôtel déjà
// en base ne change pas tant que ses modules ne sont pas recochés.
export const TYPES_HOTEL = ['Hôtel', 'Hôtel-Restaurant'];
export const MODULES_HOTEL = ['hebergement', 'etages', 'demandes', 'activites', 'passations', 'repas', 'technique'];
export const estTypeHotel = (type) => TYPES_HOTEL.some((t) => t.toLowerCase() === normaliserType(type));
export const estEtablissementHotel = (etablissement) => estTypeHotel(etablissement?.type);

// Modules cochés d'office quand on choisit un type (null = modules standard).
export const modulesParDefautDuType = (type) => {
  if (estTypeSpa(type)) return [...MODULES_SPA];
  if (estTypeHotel(type)) return [...defaultEtabModuleKeys, ...MODULES_HOTEL];
  return null;
};

// modulesActifs null / absent = tous les modules sauf ceux « à activer ».
export function isModuleActiveForEtab(etablissement, permKey) {
  if (permKey === 'dashboard' && estEtablissementSpa(etablissement)) return false;
  if (!permKey || alwaysOnModuleKeys.includes(permKey)) return true;
  const actifs = etablissement?.modulesActifs;
  if (!Array.isArray(actifs)) return !optInModuleKeys.includes(permKey);
  return actifs.includes(permKey);
}

// Même règle à partir d'un identifiant de page (raccourcis, liens internes).
// Les pages hors menu (paramètres, rôles, factures) ne sont jamais filtrées.
const pagePermKeys = { pointage: 'planning' };
export function estEnPause(page) {
  return modulesEnPause.includes(normalizePage(page));
}

export function isPageActiveForEtab(etablissement, page) {
  const id = normalizePage(page);
  if (modulesEnPause.includes(id)) return false;
  const permKey = pagePermKeys[id] || navItems.find((item) => item.id === id)?.permKey;
  return isModuleActiveForEtab(etablissement, permKey);
}

// ─────────────────────────────────────────────────────────────────────────────
// Modules consultant-only - non présents dans navItems ni defaultPermissions.
// Leur accès est géré par peutOuvrirPage (plus bas), lue par LegacyModuleHost :
//   user.role === 'consultant' && permissions.consultant_tools !== false
//
//   • factures    → Facturation client        src/modules/factures/
//   • parametres  → Paramètres établissement  src/modules/parametres/
//   • roles       → Gestion rôles & accès     src/modules/roles/
// La page 'compte' (les réglages) s'ouvre à tous : voir peutOuvrirCompte.
// ─────────────────────────────────────────────────────────────────────────────

// Page des réglages (page hors menu 'compte', src/modules/compte/). Née le
// 28.10.2026 comme espace Compte du consultant (Paramètres, Rôles & accès,
// Alertes) ; depuis le 12.11.2026 elle porte tous les réglages de l'app, une
// section par réglage, chacune sous la garde de son module (registre :
// compte/registreReglages.js).
//
// peutAdministrerCompte : la garde des trois sections d'origine, inchangée
// (qui ouvre les Outils consultant). L7 les ouvrira au patron (D16) : cette
// fonction est le seul endroit à changer.
export function peutAdministrerCompte(user, permissions = {}) {
  return user?.role === 'consultant' && permissions?.consultant_tools !== false;
}

// Mise en route d'un établissement (lot LD) : page `demarrage`, hors menu,
// ouverte par la carte du tableau de bord. Consultant et patron, comme la RLS
// de demarrage_etapes et donnees_exemple. normalizePage la laisse passer
// telle quelle, comme `compte`.
// Lecture des fiches en photo par l'IA (tâche ocr-recipe) : ouverte le
// 18.11.2026 au patron et au resp_cuisine (décision de Jérémy), miroir des
// AUTHORING_ROLES d'ai-proxy. Le reste de l'IA reste au consultant.
export const ROLES_IA_FICHES = ['consultant', 'patron', 'resp_cuisine'];
export function peutLireFichesParIA(user) {
  return ROLES_IA_FICHES.includes(user?.role);
}

export function peutOuvrirDemarrage(user) {
  return user?.role === 'consultant' || user?.role === 'patron';
}

// La page s'ouvre à toute personne connectée : chacune y a au moins ses
// préférences (thème, langue, son compte) et n'y voit que ses sections.
export function peutOuvrirCompte(user) {
  return Boolean(user?.role);
}

// Entrée « Réglages » de la palette Ctrl+K : hors du menu (pas de case de
// droit ; rattacheA la prive de chiffre Alt, comme Factures & achats).
export const ENTREE_COMPTE = { id: 'compte', label: 'Réglages', rattacheA: 'dashboard' };

// « Bugs et idées » : au pied du menu, au-dessus des réglages. Toute personne
// connectée y signale un bug, une gêne ou un manque ; aucune case de droit ne la
// retire, aucun établissement ne l'éteint.
export const ENTREE_SIGNALEMENTS = { id: 'signalements', label: 'Bugs et idées', rattacheA: 'dashboard' };

// « Tutoriels » : juste au-dessus, pour toute personne connectée aussi. La page
// ne montre que les modules que la personne ouvre déjà.
export const ENTREE_TUTORIELS = { id: 'tutoriels', label: 'Tutoriels', rattacheA: 'dashboard' };

// ─────────────────────────────────────────────────────────────────────────────
// Accès à une page : la condition d'ouverture de chaque page, en un seul
// endroit. LegacyModuleHost la lit pour monter le module ou afficher le refus ;
// le registre des réglages la lit pour qu'une section ne s'ouvre qu'à qui ouvre
// son module. `permissions` = droits de la personne (getPermissionsForRole).
// L'activation du module pour l'établissement se vérifie à part
// (isPageActiveForEtab).
//
//   clé stricte  : une clé absente ne vaut jamais « ouvert » (direction,
//                  réservations, caisse) ;
//   garde dure   : rôle exigé quel que soit le droit stocké (journal et KDS,
//                  miroirs de la RLS ; pages et IA du consultant) ;
//   autres pages : ouvertes sauf droit explicitement retiré. Une page inconnue
//                  affiche le tableau de bord, donc s'ouvre.
// ─────────────────────────────────────────────────────────────────────────────
const PAGES_CLE_STRICTE = ['comptabilite', 'statistiques', 'previsions', 'caisse', 'bons_cadeaux', 'notes_frais'];
const PAGES_DU_CONSULTANT = ['consultant_tools', 'factures', 'parametres', 'roles'];
const CLES_DE_PAGE = { pointage: 'planning', cartes: 'recettes', achats: 'inventaire' };

export function peutOuvrirPage(page, user, permissions = {}) {
  const role = user?.role;
  const droits = permissions || {};
  // Accueil d'un espace (utils/espaces.js) : la page ne porte aucun droit, elle
  // ne montre que des modules que la personne ouvre déjà.
  if (page === 'dashboard' || page === 'accueil' || String(page).startsWith('espace_')) return true;
  if (['compte', ENTREE_SIGNALEMENTS.id, ENTREE_TUTORIELS.id].includes(page)) return peutOuvrirCompte(user);
  if (page === 'demarrage') return peutOuvrirDemarrage(user);
  if (page === 'faq') return role === 'consultant';
  if (PAGES_DU_CONSULTANT.includes(page)) return peutAdministrerCompte(user, droits);
  if (page === 'journal') return ['consultant', 'patron'].includes(role) && droits.journal !== false;
  if (page === 'kds') return ['consultant', 'resp_cuisine', 'cuisinier'].includes(role) && droits.kds !== false;
  if (PAGES_CLE_STRICTE.includes(page)) return droits[page] === true;
  return droits[CLES_DE_PAGE[page] || page] !== false;
}

// Onglets d'administration des Outils consultant passés dans Compte : un
// ancien lien vers l'un d'eux ouvre Compte sur l'onglet correspondant.
const ongletsCompteDepuisOutils = { roles: 'roles', etablissements: 'parametres', alertes: 'alertes' };
export function ongletCompteDepuisOutils(tab) {
  return ongletsCompteDepuisOutils[tab] || null;
}

const pageAliases = {
  recettes: 'cartes',
  outils: 'consultant_tools',
  outils_consultant: 'consultant_tools',
  // Le Chiffrage (ex-Simulation) vit dans Cartes & Recettes depuis le 18.11.2026.
  simulation: 'cartes',
  simulation_carte: 'cartes',
  roles_acces: 'roles',
  etablissements: 'parametres',
  assistant: 'faq',
  assistant_ia: 'faq',
  faq_ia: 'faq',
  compta: 'comptabilite'
};

// Les Outils consultant n'ont plus d'onglet à choisir depuis le 18.11.2026
// (Factures seules, le Chiffrage est parti dans Cartes & Recettes).
const consultantToolsTabAliases = {};

export function normalizePage(page) {
  return pageAliases[page] || page || 'dashboard';
}

export function getConsultantToolsTabForPage(page) {
  return consultantToolsTabAliases[page] || null;
}
