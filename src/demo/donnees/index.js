// Assemble la base de démonstration : une table par clé, des lignes au format
// de la base (snake_case), datées autour d'aujourd'hui.
import { ETABLISSEMENT, EQUIPE, ETAB, aujourdhui, instant, lundi } from './base.js';
import { zurichAjouterJours } from '../../utils/zurichTime.js';
import { FOURNISSEURS, PRODUITS, PRODUIT_FOURNISSEURS, PRODUIT_PRIX_HISTORIQUE } from './catalogue.js';
import { RECETTES, PLATS, PLAT_RECETTES, CARTES, CARTE_PLATS, FICHES_SALLE, CARTE_FICHES_SALLE } from './cuisine.js';
import { carteDemoGraphique, traductionsDemo } from '../../carte/demo.js';
import { genererConsultationsCarte } from './carteConsultations.js';
import { donneesQrDemo } from '../gardesQr.js';
import { publicationsDemo } from '../gardesPlanning.js';
import { donneesCarteDigitaleDemo } from '../gardesCarteDigitale.js';
import {
  SALLES, SALLE_TABLES, SALLE_ELEMENTS, RESA_CLIENTS, GROUPE_MENUS, RESERVATION_EN_LIGNE_PARAMETRES,
  genererReservations, genererGroupes, genererPrevisions,
} from './salle.js';
import {
  PLANNING_GROUPES, PLANNING_GROUPE_MEMBRES, PLANNING_GROUPE_ROLES, ABSENCES, CONTRATS_TRAVAIL, PLANNING_MODELES, genererShifts, genererEchanges,
  HACCP_ZONES, HACCP_CRENEAUX, HACCP_CTRL_TEMPLATES, HACCP_TRACABILITE, ETIQUETTES_PERSO, genererHaccp,
  genererInventaires, PERTES, COMMANDE_ITEMS, MEP_LISTES, MEP_ITEMS, SOPS, DOCUMENTS, genererMessages,
  PROFILE_CONTACTS, POINTS_REGLAGES, POINTS_CADEAUX, genererPointsMouvements, COMPTA_REGLAGES, CHARGES_FIXES,
  genererAchats, genererBanque, genererVentesJour, SALAIRES_ESTIMES, genererJournal,
} from './operations.js';
import { genererDemandesGroupes } from './demandesGroupes.js';
import { reservationDuGroupe } from '../groupesVersReservations.js';
import { genererCaisse, CARTE_VINS, CARTE_VINS_PLATS } from './caisse.js';
import { REGLAGES_MODULES, MEP_MODELES, CANAUX_MESSAGES } from './reglages.js';
import { genererPos } from './pos.js';
import {
  pertesLot4a, mepLot4a, ingredientsARelier,
} from './marchandise.js';
import { SOPS_HOTEL, genererHotel } from './hotel.js';
import { genererSpa } from './spa.js';
import { genererFacturation } from './facturation.js';
import { versionsDeDepart } from '../versionsDevis.js';
import { TVA_TAUX } from './tvaTaux.js';
import { genererCatalogueDevis } from './devisCatalogue.js';
import { empreinteDemo } from '../rpc.js';
import { ETABLISSEMENT_2, ETAB_2, bonsSecondeMaison, reglagesSecondeMaison } from './secondeMaison.js';
import { alertesCuisine, commandesCadeaux, executionsDuJour, fichesEnBrouillon, procedures, reglesAlerte } from './bureau.js';
import { genererNotesFrais } from './notesFrais.js';
import { genererSignalements } from './signalements.js';

// Codes de pointage de la brigade de démo (borne, lot L6) : Inès 4826,
// Sofia 5937, Hugo 3816. Seule l'empreinte est gardée, comme en base.
const CODES_POINTAGE = [['demo-cuisinier', '4826'], ['demo-serveur', '5937'], ['demo-cuis-2', '3816']]
  .map(([user_id, code]) => ({ user_id, etablissement_id: ETAB, code_empreinte: empreinteDemo(`${ETAB}:${code}`), maj_le: '2026-11-20T08:00:00Z' }));

const fournisseursEtab = FOURNISSEURS.map((f) => ({ ...f, etablissement_id: ETAB, actif: true, created_at: '2026-01-10T08:00:00Z', updated_at: '2026-01-10T08:00:00Z' }));

// Préférences déjà vues : la note de nouveautés et la carte d'activation des
// alertes ne s'ouvrent pas devant le visiteur.
function reglagesUtilisateurs() {
  const vues = { v: 1, vues: { '2026-11-maj': '2026-11-15T08:00:00Z', 'points-equipe': '2026-11-15T08:00:00Z' } };
  return EQUIPE.flatMap((u) => [
    { user_id: u.id, key: 'nouveautes_vues', value: vues, updated_at: '2026-11-15T08:00:00Z' },
    { user_id: u.id, key: 'alertes_carte', value: { plus_tard: '2099-01-01T00:00:00.000Z' }, updated_at: '2026-11-15T08:00:00Z' },
    { user_id: u.id, key: 'current_etab_id', value: ETAB, updated_at: '2026-11-15T08:00:00Z' },
    { user_id: u.id, key: `cartes_default:${ETAB}`, value: 'carte-automne', updated_at: '2026-11-15T08:00:00Z' },
  ]).concat([
    // Lot 6b : la dernière facture émise pour la Brasserie Démo, que la
    // facturation du consultant propose de reprendre en un toucher.
    {
      user_id: 'demo-patron', key: `facture_derniere:${ETAB}`, updated_at: '2026-10-31T09:00:00Z',
      value: { numero: 'FAC-20261031-01', date: '2026-10-31', prestation: 'Mission de consulting culinaire, octobre 2026', montant: '2900', devise: 'CHF', htOuTtc: 'HT', referenceContratDevis: '20260224' },
    },
  ]);
}

// Carte interactive dans la démo de l'app (lot 4) : sur la carte d'automne en
// français, seules les entrées ont leur zone ; « Relire le PDF » propose celles
// des plats (cartePdfDemo.js), avec une alerte de prix. Les autres versions
// (anglais, midi) gardent leurs zones, comme la page publique /carte/demo
// (carteDemoPublique).
const ZONES_DEMO_APPLI = 4;
const PAGE_RELUE_DEMO = 'cgp-demo-automne-1';
function carteGraphiqueAppli() {
  const tables = carteDemoGraphique();
  const relue = tables.cartes_graphiques_zones.filter((z) => z.page_id === PAGE_RELUE_DEMO).slice(0, ZONES_DEMO_APPLI);
  const autres = tables.cartes_graphiques_zones.filter((z) => z.page_id !== PAGE_RELUE_DEMO);
  return { ...tables, cartes_graphiques_zones: [...relue, ...autres] };
}

// options.maisons === 2 (lot 02 du panel, ?maisons=2) : la base d'une maison,
// plus une seconde maison fictive au profil de toute l'équipe, avec ses
// réglages. Sans l'option, la base est celle d'avant, octet pour octet.
export function creerBase(options = {}) {
  const base = baseUneMaison();
  if (options.maisons !== 2) return base;
  const seconde = reglagesSecondeMaison();
  const bons = bonsSecondeMaison(aujourdhui());
  return {
    ...base,
    caisse_bons_cadeaux: [...(base.caisse_bons_cadeaux || []), ...bons.caisse_bons_cadeaux],
    caisse_bons_cadeaux_mouvements: [...(base.caisse_bons_cadeaux_mouvements || []), ...bons.caisse_bons_cadeaux_mouvements],
    etablissements: [...base.etablissements, ETABLISSEMENT_2],
    profiles: base.profiles.map((u) => ({ ...u, etablissement_ids: [...u.etablissement_ids, ETAB_2] })),
    reglages_maison: [...base.reglages_maison, ...seconde.reglages_maison],
    objectifs_maison: [...base.objectifs_maison, ...seconde.objectifs_maison],
    reglages_modules: [...base.reglages_modules, ...seconde.reglages_modules],
  };
}

// Lot 06 du panel : le séjour n° 6 (demi-pension, 2 personnes, du jour -1 au
// jour +3) est relié à la première réservation du soir, ni annulée ni
// no-show, d'aujourd'hui au jour +2 : ce soir-là, ses hôtes sont dans
// « Réservés » et pas dans « En pension ». Les identifiants des réservations
// changent chaque jour (graine du jour) : la réservation se cherche dans la
// liste générée. Sans réservation qui convient, aucun lien.
function hotelAvecLienDemo(hotel, reservations) {
  const sejour = (hotel.sejours || []).find((s) => s.id === '00000000-0000-4000-8000-000000060606');
  const debut = aujourdhui();
  const fin = zurichAjouterJours(debut, 2);
  const resa = [...(reservations || [])]
    .filter((r) => r.service === 'soir' && r.statut !== 'annule' && r.statut !== 'no_show' && r.date_service >= debut && r.date_service <= fin)
    .sort((a, b) => (a.date_service < b.date_service ? -1 : a.date_service > b.date_service ? 1 : 0))[0];
  if (!sejour || !resa) return hotel;
  return {
    ...hotel,
    sejour_liens: [{
      id: '00000000-0000-4000-8000-000000066001', etablissement_id: sejour.etablissement_id, sejour_id: sejour.id,
      type: 'reservation', cible_id: String(resa.id), created_by: 'demo-patron', created_at: instant(debut, '09:00'),
    }],
  };
}

function baseUneMaison() {
  const { reservations, tags, liens } = genererReservations();
  // Chaque groupe tient sa ligne dans Réservations, comme en base.
  const groupes = genererGroupes();
  reservations.push(...groupes.filter((g) => !g.annule).map((g) => reservationDuGroupe(g, { id: `resa-${g.id}`, uid: g.created_by, maintenant: g.created_at })));
  const { releves, controles } = genererHaccp();
  const { plats_boissons: boissons, tickets_chambre: ticketsChambre, ...caisse } = genererCaisse();
  // Lots 4a et 4b : pertes reliées, liste J+1 (la commande par fournisseur ne part pas).
  const mep = mepLot4a(MEP_LISTES, MEP_ITEMS);
  const pos = genererPos();
  const facturation = genererFacturation();
  const banque = genererBanque();
  const catalogueDevis = genererCatalogueDevis();
  const shifts = genererShifts();
  return {
    etablissements: [ETABLISSEMENT],
    profiles: EQUIPE.map((u) => ({ ...u })),
    profile_contacts: PROFILE_CONTACTS,
    permissions: [],
    permissions_utilisateurs: [],
    user_settings: reglagesUtilisateurs(),
    apparence_compte: [],
    app_settings: [],
    // Libellés de modules renommés : aucun dans la démo, les noms d'origine s'affichent.
    module_labels: [],
    fournisseurs: fournisseursEtab,
    produits: PRODUITS,
    produit_fournisseurs: PRODUIT_FOURNISSEURS,
    produit_prix_historique: PRODUIT_PRIX_HISTORIQUE,
    produit_alias: [],
    recettes: ingredientsARelier(RECETTES),
    plats: [...PLATS, ...boissons],
    plat_recettes: PLAT_RECETTES,
    cartes: [...CARTES, CARTE_VINS],
    carte_plats: [...CARTE_PLATS, ...CARTE_VINS_PLATS],
    // Lot 5 : deux fiches en brouillon, à publier en un geste.
    fiches_salle: fichesEnBrouillon(FICHES_SALLE),
    carte_fiches_salle: CARTE_FICHES_SALLE,
    // Carte interactive : la carte d'automne, dessinée, publiée à l'adresse
    // « demo » (même carte que la page publique /carte/demo).
    ...carteGraphiqueAppli(),
    salles: SALLES,
    salle_tables: SALLE_TABLES,
    salle_elements: SALLE_ELEMENTS,
    salle_tables_service: [],
    resa_clients: RESA_CLIENTS,
    // Vue de la base, recalculée à chaque lecture (avantLecture de fauxSupabase.js).
    resa_clients_stats: [],
    reservations,
    reservation_tags: tags,
    // La salle a déjà posé deux tables pour le groupe Atelier Nord.
    reservation_tables: [...liens, ...['9', '7'].map((n) => ({ id: `rtb-ge-2-${n}`, reservation_id: 'resa-ge-2', table_id: SALLE_TABLES.find((t) => t.nom === n).id, created_at: groupes[0].created_at }))],
    reservation_en_ligne_parametres: RESERVATION_EN_LIGNE_PARAMETRES,
    groupe_menus: GROUPE_MENUS,
    groupe_evenements: groupes,
    groupe_demandes: genererDemandesGroupes(),
    groupe_devis: facturation.devis,
    groupe_factures: facturation.factures,
    groupe_paiements: facturation.paiements,
    // Lot 5a des devis : version 1 de chaque devis envoyé ou accepté, comme la
    // reprise de la migration 20261204_devis_versions.
    groupe_devis_versions: versionsDeDepart(facturation.devis),
    facturation_reglages: facturation.reglages,
    groupe_docs_compteurs: facturation.compteurs,
    // Lot 1 des devis : taux de TVA datés, mêmes lignes que la migration.
    tva_taux: TVA_TAUX.map((t) => ({ ...t })),
    // Lot 4a des devis : catégories, catalogue et modèles par établissement.
    devis_categories: catalogueDevis.categories,
    devis_catalogue: catalogueDevis.catalogue,
    devis_modeles: catalogueDevis.modeles,
    previsions_jour: genererPrevisions(reservations),
    planning_groupes: PLANNING_GROUPES,
    planning_groupe_membres: PLANNING_GROUPE_MEMBRES,
    planning_groupe_roles: PLANNING_GROUPE_ROLES,
    planning_masques: [],
    planning_modeles: PLANNING_MODELES,
    pointage_postes: [],
    shifts,
    // Planning, lot C : la semaine en cours publiée dix jours avant son lundi,
    // deux changements depuis ; la suivante pas encore publiée.
    planning_publications: publicationsDemo({
      shifts, etab: ETAB, semaine: lundi(), publieAt: instant(zurichAjouterJours(lundi(), -10), '17:30'), auteur: 'demo-patron',
    }),
    absences: ABSENCES,
    contrats_travail: CONTRATS_TRAVAIL,
    echanges_horaires: genererEchanges(shifts),
    // Remplacer un absent (lot RH-R1) : vide, la fonction est éteinte dans la démo.
    remplacement_demandes: [],
    remplacement_propositions: [],
    haccp_zones: HACCP_ZONES,
    haccp_creneaux: HACCP_CRENEAUX,
    haccp_ctrl_templates: HACCP_CTRL_TEMPLATES,
    haccp_releves: releves,
    haccp_controls: controles,
    haccp_tracabilite: HACCP_TRACABILITE,
    etiquettes_perso: ETIQUETTES_PERSO,
    inventaires: genererInventaires(),
    pertes: pertesLot4a(PERTES, mep.mep_items),
    commande_items: COMMANDE_ITEMS,
    mep_listes: mep.mep_listes,
    mep_items: mep.mep_items,
    mep_modeles: MEP_MODELES,
    // Lot 5 : une procédure rappelée à l'heure qu'il est, une commencée par Inès.
    // Lot 5 Hôtel : la checklist du contrôle après ménage s'y ajoute.
    sops: [...procedures(SOPS), ...SOPS_HOTEL],
    sop_executions: executionsDuJour(SOPS).executions,
    sop_step_states: [],
    kit_items: [],
    documents: DOCUMENTS,
    private_messages: genererMessages(),
    canaux_messages: CANAUX_MESSAGES,
    consultant_messages: [],
    points_reglages: POINTS_REGLAGES,
    points_cadeaux: POINTS_CADEAUX,
    points_mouvements: genererPointsMouvements(),
    points_commandes: commandesCadeaux(POINTS_CADEAUX),
    compta_reglages: COMPTA_REGLAGES,
    charges_fixes: CHARGES_FIXES,
    achats_documents: genererAchats(),
    achats_hausses_vues: [],
    salaires_estimes: SALAIRES_ESTIMES,
    releves_bancaires: banque.releves,
    releve_lignes: banque.lignes,
    // Notes de frais (18.12.2026) : trois à traiter, quatre traitées.
    notes_frais: genererNotesFrais(),
    // Bugs et idées (24.12.2026) : cinq envois, à chaque état.
    signalements: genererSignalements(),
    ventes_jour: genererVentesJour(),
    journal_activite: genererJournal(),
    // Lot 5 : la semaine en cours du journal (vue de la base), mêmes lignes.
    journal_activite_semaine: genererJournal(),
    demarrage_etapes: ['etablissement', 'recettes', 'catalogue', 'planning', 'exemple'].map((etape) => ({ etablissement_id: ETAB, etape, fait_le: '2026-03-01T08:00:00Z', fait_par: 'demo-patron' })),
    alert_rules: reglesAlerte(),
    alert_instances: alertesCuisine(),
    alert_reads: [],
    push_abonnements: [],
    // Cache du traducteur de l'interface : vide dans la démo.
    traductions: [],
    // Lot 4 de la carte par QR : les plats de la carte d'automne en anglais
    // (version demo-en de la carte interactive) et les consultations anonymes.
    carte_traductions: traductionsDemo(),
    carte_consultations: genererConsultationsCarte(),
    // QR permanents (lot 1b) : un espace, deux liens, leur historique et
    // 90 jours de passages.
    ...donneesQrDemo({ etab: ETAB, jour: (n) => zurichAjouterJours(aujourdhui(), n), instant }),
    // Carte digitale (lot 2) : une version en ligne, une archivée, une
    // programmée, un brouillon, deux états du jour et une suggestion.
    ...donneesCarteDigitaleDemo({ etab: ETAB, jour: (n) => zurichAjouterJours(aujourdhui(), n), instant, cartes: CARTES, plats: PLATS, cartePlats: CARTE_PLATS }),
    temps_gagne: [],
    // Les quatre espaces de travail sont allumés dans la démo (utils/espaces.js).
    reglages_maison: [{
      etablissement_id: ETAB, fermetures: {}, pointage: {}, updated_at: '2026-12-01T08:00:00Z',
      menu: { v: 2, categories: [], espaces: { v: 3, actif: true } },
    }],
    reglages_modules: REGLAGES_MODULES,
    bornes_pointage: [],
    bornes_pointage_essais: [],
    pointage_codes: CODES_POINTAGE,
    objectifs_maison: [],
    donnees_exemple: [],
    print_agents: [],
    print_jobs: [],
    pos_providers: [{ id: 'pp-lightspeed', slug: 'lightspeed', label: 'Lightspeed Restaurant' }],
    kds_orders: [],
    kds_order_items: [],
    factures_compteurs: [],
    scans_facture: [],
    ...caisse,
    ...pos,
    ...hotelAvecLienDemo(genererHotel({ ticketsChambre }), reservations),
    ...genererSpa(),
  };
}
