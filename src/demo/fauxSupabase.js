// Mode démo : un Supabase complet, simulé dans le navigateur.
//
// - Le client de l'app pointe sur https://demo.invalid (domaine qui ne se
//   résout jamais) ; toute requête vers lui, ou vers *.supabase.co par
//   sécurité, est servie ici, sans réseau.
// - Auth : session fabriquée pour la personne du rôle choisi.
// - PostgREST : base en mémoire (src/demo/postgrest.js), gardée dans le
//   sessionStorage de l'onglet pour survivre à un changement de rôle.
// - RPC, fonctions Edge, stockage : réponses plausibles ou erreur claire.
// - Realtime : socket simulée qui accepte les abonnements et renvoie les
//   changements faits dans la démo.
// - IA : jamais d'appel à ai-proxy.
import { executer, erreurPg, uuid } from './postgrest.js';
import { decompterPortions, executerRpc, fonctionBorne, jetonTableDemo, portionsDeLigne, suivreTransfert } from './rpc.js';
import { consommerJetonPin, fonctionConnexionPin, sessionPinCoupee } from './pinDemo.js';
import { creerBase } from './donnees/index.js';
import EMPREINTE_JEU from 'virtual:demo-empreinte';
import { ETAB, EQUIPE, ROLES_DEMO, aujourdhui, jour, instant } from './donnees/base.js';
import { STOCKAGE, PREFIXE } from './isolation.js';
import { defaultPermissions } from '../modules/moduleConfig.js';
import { ROLES_POURBOIRES, REFUS_POURBOIRES, changementPourboiresRefuse } from '../modules/caisse/gardesCaisse.js';
import { modePrix, refusDevisAncienBundle, refusDevisPrix, refusFacturePrix, totalLignesDemo } from './gardesDevis.js';
import { ROLES_GERER_GROUPES, poserEtatGroupe, refusMajGroupe } from './gardesGroupes.js';
import { poserReservationDuGroupe } from './groupesVersReservations.js';
import { TABLES_CATALOGUE, refusCatalogue } from './gardesCatalogue.js';
import { journalQr, poserQr, refusQr } from './gardesQr.js';
import { poserNoteFrais } from './gardesNotesFrais.js';
import { poserSignalement } from './gardesSignalements.js';
import { refusMessagePrive } from './messagerieDemo.js';
import { poserIdentiteCaisse } from './ficheEtablissementDemo.js';
import { VUE_VERSIONS, lireVueVersions, poserCarteDigitale, refusCarteDigitale } from './gardesCarteDigitale.js';
import { REFUS_VERSIONS, TABLE_VERSIONS, versionnerDevis } from './versionsDevis.js';
import {
  journalEcriture, poserControle, poserDemande, refusChambrePrete, refusControle, refusDemande, refusSop,
} from './gardesControles.js';
import { TABLE_PUBLICATIONS, poserGardePointage, poserPublication, refusPublication } from './gardesPlanning.js';

export const DEMO_URL = 'https://demo.invalid';
const DEMO_HOTE = new URL(DEMO_URL).hostname;
const CLE_BASE = PREFIXE + 'base';
const CLE_ROLE = PREFIXE + 'role';
// Clé de la base gardée dans l'onglet : l'empreinte du jeu de départ
// (src/demo/donnees/, calculée par le plugin samper-demo-empreinte de
// vite.config.js) et le jour. Un jeu changé par un lot se recharge seul chez
// qui a déjà ouvert la démo dans la journée, au banc comme en production, sans
// numéro de version à monter à la main (le dernier était v24, 26.11.2026).
// Le préfixe « s » ne change que si la forme de la sauvegarde change.
const VERSION_BASE = 's1-' + EMPREINTE_JEU + '-' + aujourdhui();
// Lot 02 du panel : ?maisons=2 sème une seconde maison. Sa base gardée porte
// un suffixe, pour qu'un onglet ouvert sans le paramètre puis avec lui ne
// relise pas la base à une maison, et l'inverse.
let optionsBase = {};
const versionBase = () => VERSION_BASE + (optionsBase.maisons === 2 ? '-m2' : '');

// ── Rôle et session ──────────────────────────────────────────────────────────

export function roleCourant() {
  const r = STOCKAGE.getItem(CLE_ROLE);
  return ROLES_DEMO.some((x) => x.role === r) ? r : 'patron';
}

export function choisirRole(role) {
  STOCKAGE.setItem(CLE_ROLE, role);
}

const b64url = (obj) => btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function lireJeton(entete) {
  try {
    const jeton = String(entete || '').replace(/^Bearer\s+/i, '');
    const [, corps] = jeton.split('.');
    return JSON.parse(decodeURIComponent(escape(atob(corps.replace(/-/g, '+').replace(/_/g, '/')))));
  } catch {
    return null;
  }
}

function utilisateurAuth(profil) {
  return {
    id: profil.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: profil.email,
    email_confirmed_at: '2026-01-05T08:00:00Z',
    phone: '',
    confirmed_at: '2026-01-05T08:00:00Z',
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { prenom: profil.prenom, nom: profil.nom },
    identities: [],
    created_at: '2026-01-05T08:00:00Z',
    updated_at: '2026-11-01T08:00:00Z',
    is_anonymous: false,
  };
}

// methode : 'password' (connexion ordinaire) ou 'otp' (session ouverte par
// code PIN sur une tablette partagée, mode PIN). Personne n'a la double
// authentification dans la démo : toute session est en aal1, comme celle d'un
// patron en production. Le jeton de renouvellement garde sa méthode.
export function fabriquerSession(userId, { methode = 'password' } = {}) {
  const profil = EQUIPE.find((u) => u.id === userId) || EQUIPE[0];
  const maintenant = Math.floor(Date.now() / 1000);
  const exp = maintenant + 365 * 24 * 3600;
  const pin = methode === 'otp';
  const jeton = [
    b64url({ alg: 'HS256', typ: 'JWT' }),
    b64url({ sub: profil.id, aud: 'authenticated', role: 'authenticated', email: profil.email, exp, iat: maintenant, aal: 'aal1', amr: [{ method: pin ? 'otp' : 'password', timestamp: maintenant }], session_id: 'demo-' + (pin ? 'pin-' : '') + profil.id, is_anonymous: false }),
    'demo',
  ].join('.');
  return {
    access_token: jeton,
    token_type: 'bearer',
    expires_in: exp - maintenant,
    expires_at: exp,
    refresh_token: (pin ? 'demo-pin-renouvellement-' : 'demo-renouvellement-') + profil.id,
    user: utilisateurAuth(profil),
  };
}

// Session gardée dans le stockage isolé (clé de supabase-js), ou null.
function sessionGardee() {
  try {
    return JSON.parse(window.localStorage.getItem('samper-auth') || 'null');
  } catch {
    return null;
  }
}

// ── Base en mémoire ──────────────────────────────────────────────────────────

let db = null;
let minuterieSauvegarde = null;

// Le pilote a sa propre base fictive ; la démo habituelle et la vraie app sont inchangées.
const cleBase = () => optionsBase.piloteService ? CLE_BASE + '_pilote_service' : CLE_BASE;

function chargerBase() {
  try {
    const brut = STOCKAGE.getItem(cleBase());
    if (brut) {
      const lu = JSON.parse(brut);
      if (lu?.version === versionBase() && lu.tables) return lu.tables;
    }
  } catch { /* base illisible : on repart du jeu de départ */ }
  return creerBase(optionsBase);
}

function sauverMaintenant() {
  clearTimeout(minuterieSauvegarde);
  try {
    STOCKAGE.setItem(cleBase(), JSON.stringify({ version: versionBase(), tables: db }));
  } catch (e) {
    console.warn('[Démo] La base ne tient plus dans le stockage de l\'onglet ; elle reste en mémoire.', e);
  }
}

function sauverPlusTard() {
  clearTimeout(minuterieSauvegarde);
  minuterieSauvegarde = setTimeout(sauverMaintenant, 400);
}

export function oublierBase() {
  STOCKAGE.removeItem(cleBase());
}

// Valeurs par défaut de la base, pour les insertions de l'app.
const DEFAUTS = {
  __sansId: ['apparence_compte', 'user_settings', 'permissions', 'permissions_utilisateurs', 'planning_groupe_membres', 'planning_groupe_roles', 'planning_masques', 'pointage_postes', 'demarrage_etapes', 'achats_hausses_vues', 'compta_reglages', 'caisse_reglages', 'reglages_maison', 'objectifs_maison', 'consultant_messages', 'points_reglages', 'reservation_en_ligne_parametres', 'spa_parametres', 'profile_contacts', 'app_settings', 'donnees_exemple', 'factures_compteurs', 'caisse_compteurs', 'espaces_publics', 'qr_passages', 'carte_digitale_etats', 'cartes_digitales_versions', 'hotel_reglages', 'caisse_commande_qr_parametres', 'demandes_qr_parametres', 'demandes_qr_chambres', 'reglages_modules', 'facturation_reglages', 'groupe_docs_compteurs'],
  reservations: { statut: 'confirme', origine: 'equipe', est_groupe: false, passeport_gourmand: false, created_by: () => sessionUid },
  shifts: { pause: 0, type_shift: 'simple', statut: 'confirmé', pointage_debut: null, pointage_fin: null, pointage_fin_auto: false, pointage_garde_par: null, pointage_garde_le: null },
  recettes: { statut: 'brouillon', version: 1, portions: 4, prix_vente: 0, allergenes_ids: [], ingredients: [], etapes: [], masquee: false, created_by: () => sessionUid },
  plats: { categorie: 'Plats', ordre: 0, actif: true },
  salles: { ordre: 0, actif: true, echelle_tables: 1 },
  // Lot 2 de la carte par QR : la base tire le jeton du QR de chaque table neuve.
  salle_tables: { jeton_qr: () => jetonTableDemo() },
  cartes: { plats: [], archive: false, masquee: false, ordre: 0, genre: 'mets' },
  plat_formats: { ordre: 0 },
  produits: { categorie: 'Autres', unite_ref: 'g', actif: true, allergenes: [], strategie_prix: 'max', prix_verrouille: false },
  sop_executions: { statut: 'en_cours', heure_debut: () => new Date().toISOString(), date_execution: () => aujourdhui(), total_etapes: 0, etapes_cochees: 0 },
  pertes: { quantite: 0, unite: 'pcs', valeur_unit: 0, valide: false, produit_id: null, recette_id: null, mep_item_id: null, source: 'saisie' },
  haccp_releves: {},
  documents: { roles_visibles: null },
  private_messages: { read_at: null, sender_id: () => sessionUid },
  caisse_tickets: { statut: 'ouvert', test: false, a_emporter: false, ouvert_par: () => sessionUid, retrait_nom: null, retrait_heure: null, retrait_numero: null },
  caisse_lignes: { quantite: 1, prix_unitaire: 0, suite: 1, statut: 'en_attente', options: [], a_emporter: false, remise_montant: 0, offert: false, formule_id: null, formule_groupe: null, formule_nom: null, envoye_at: null, envoye_par: null, annonce_at: null, reclame_at: null, pret_at: null, servi_at: null },
  // Bons au passe posés par les envois de la caisse (rpc.js, bonDemo).
  kds_orders: { status: 'open', completed_at: null, completed_by: null, couverts: null },
  kds_order_items: { active: true, a_suivre: false, bump_status: 'pending', bumped_at: null, bumped_by: null, modifiers: [] },
  // Lot 12 du panel (migration 20261126_panel_lot12_caisse_disponibilite).
  caisse_boutons: { epuise_durable: false, portions_le: null, portions_restantes: null, portions_posees_a: null },
  // Lot 09 du panel (migration 20261125_panel_lot09_caisse_formules).
  caisse_formules: { actif: true, archivee: false, ordre: 0, created_by: () => sessionUid },
  inventaires: { statut: 'en cours', valeur_totale: 0, lignes: [], nom: 'Général' },
  absences: { motif: 'conge', statut: 'acceptee', created_by: () => sessionUid },
  journal_activite: {},
  temps_gagne: { quantite: 1, fait_par: () => sessionUid },
  points_mouvements: { sens: 'credit' },
  // Lot 2 (migration 20261122_lot2a_reglages_modules) : défauts de la base.
  fournisseurs: { actif: true },
  // Lot 5 Hôtel (H13) : checklist du contrôle après ménage.
  sops: {
    roles_designes: [], rappel_actif: false, menage_checklist: false, menage_categories: [], menage_types: [],
    controle_double_validation: false, controle_photo_requise: false,
  },
  compta_reglages: { delai_paiement_jours: 30, categories_charges: [], exercice_debut_mois: 1, cartes_accueil: null },
  reglages_modules: { config: {}, updated_by: () => sessionUid },
  mep_modeles: { lignes: [], ordre: 0, actif: true, created_by: () => sessionUid },
  // Lot 4a (migration 20261122b_lot4a_commande_base) : colonnes gardées de la
  // mise en place (la commande par fournisseur ne part pas).
  mep_listes: { poste: null, modele_id: null, origine: 'manuel', base_calcul: null },
  mep_items: { quantite_suggeree: null, origine: null },
  // Lot 6a (D4) : branche Hôtel et Spa. Défauts des migrations hotel_h0 à h8 et
  // spa_module ; l'auteur est posé par les déclencheurs de la base.
  chambres: { statut_menage: 'a_faire', ordre: 0, actif: true, statut_menage_at: () => new Date().toISOString() },
  sejours: { statut: 'prevu', pension: 'aucune', nb_adultes: 1, nb_enfants: 0, created_by: () => sessionUid },
  chambres_minibar: { quantite: 1, par: () => sessionUid },
  objets_trouves: { statut: 'trouve', par: () => sessionUid },
  linge_mouvements: { sens: 'sale', quantite: 1, par: () => sessionUid },
  chambres_turndown: { fait_par: () => sessionUid, at: () => new Date().toISOString() },
  // Lot 5 Hôtel (H14) : acceptation, catégorie et vérification.
  demandes: {
    origine: 'hote', priorite: 'normale', statut: 'ouverte', escaladee: false, par_qr: false, cree_par: () => sessionUid,
    acceptee_par: null, acceptee_at: null, categorie: null, verification_requise: false, verifiee_par: null, verifiee_at: null,
  },
  // Lot 5 Hôtel (H13) : contrôles stricts. Statut, auteur et circuit posés par
  // controles_garde (poserControle), le journal par controles_journaliser.
  controles: {
    pole: 'etages', consignes: null, points: [], bloque: [], statut: 'a_faire', assignee: null, valideur: null, valideur_role: null,
    double_validation: false, photo_requise: false, photo_chemin: null, echeance: null, commentaire: null, action_corrective: null,
    motif: null, executants: [], execute_par: null, execute_at: null, valide_par: null, valide_at: null,
    derogation_par: null, derogation_at: null, derogation_motif: null, origine: 'manuel',
  },
  hotes: { langue: 'fr', vip: false, consentement_marketing: false, archive: false, created_by: () => sessionUid },
  tarifs: { pension: 'petit_dejeuner', personnes_incluses: 2, prix_personne_sup: 0, prix_enfant: 0, actif: true, ordre: 0 },
  sejour_occupants: { exonere_taxe: false, created_by: () => sessionUid },
  // montant : colonne calculée en base (quantité x prix unitaire).
  // origine, origine_id : lot 05 du panel (ligne venue de la Caisse).
  sejour_lignes: { quantite: 1, prix_unitaire: 0, montant: (l) => Math.round((Number(l.quantite ?? 1) * Number(l.prix_unitaire ?? 0)) * 100) / 100, origine: null, origine_id: null, created_by: () => sessionUid },
  forfaits: { prix_par_nuit: 0, actif: true, ordre: 0 },
  forfait_droits: { categorie: 'autre', ordre: 0 },
  activites: { prix: 0, inclus_forfait: true, annulee: false, created_by: () => sessionUid },
  activite_inscriptions: { nb_personnes: 1, statut: 'inscrit', created_by: () => sessionUid },
  consommations: { quantite: 1, at: () => new Date().toISOString(), par: () => sessionUid },
  passations: { service: 'matin', important: false, created_by: () => sessionUid },
  passation_lectures: { user_id: () => sessionUid, at: () => new Date().toISOString() },
  taches_recurrentes: { recurrence: 'quotidien', actif: true, ordre: 0 },
  taches_faites: { fait_par: () => sessionUid, at: () => new Date().toISOString() },
  room_service_commandes: { articles: [], total: 0, statut: 'recue', portee_sur_note: false, created_by: () => sessionUid },
  sejour_liens: { created_by: () => sessionUid },
  // Refonte Hôtel, lot 4 : défauts de vigilances et vigilance_lectures (H12).
  // L'auteur, la levée signée et l'horodatage viennent de vigilances_garde,
  // reproduit dans avantEcriture.
  vigilances: { allergenes: [], services: [], consentement: false, statut: 'active', debut: null, fin: null, detail: null, motif_levee: null, leve_par: null, leve_at: null },
  vigilance_lectures: { lu_par: () => sessionUid, lu_at: () => new Date().toISOString() },
  // QR permanents (migration 20261216_qr_permanents) : défauts de la base.
  qr_liens: { type_cible: 'url', actif: true, maintenance: false },
  equipements: { categorie: 'autre', actif: true },
  maintenance_plans: { categorie: 'autre', actif: true },
  ordres_travail: { categorie: 'autre', priorite: 'normale', statut: 'ouvert', created_by: () => sessionUid },
  spa_soins: { duree_min: 60, actif: true, en_ligne: true },
  spa_clients: { consentement_marketing: false, archive: false },
  spa_reservations: { duree_min: 60, statut: 'prevue', origine: 'equipe' },
  spa_bons: { motif: 'cadeau' },
  // Défauts des colonnes de groupe_evenements ; menu_personnalise : lot 3a des
  // devis (migration 20261202_groupes_menu_personnalise), nul = le menu modèle.
  // occasion, menu_type, menu_type_numero et deroule : migration 20261224_groupes_deroule.
  groupe_evenements: { statut: 'a_lire', annule: false, allergenes_ids: [], choix: {}, menu_personnalise: null, occasion: null, menu_type: null, menu_type_numero: null, deroule: null, created_by: () => sessionUid },
  // Demandes de groupe (migration 20261223_groupe_demandes).
  groupe_demandes: { statut: 'en_cours', groupe_ids: [], contenu: {}, created_by: () => sessionUid },
  // version_courante : lot 5a des devis (migration 20261204_devis_versions),
  // reposée par versionnerDevis à chaque écriture.
  // Lot 6a : prix_mode, défaut 'ttc' de la colonne (20261205_devis_prix_ht).
  groupe_devis: { statut: 'brouillon', lignes: [], total: 0, date_devis: () => aujourdhui(), contenu: null, version_courante: 1, prix_mode: 'ttc' },
  groupe_factures: { statut: 'prevue', type: 'totale', ordre: 1, lignes: [], relances: [], montant: 0, mode_prevu: 'virement', prix_mode: 'ttc' },
  groupe_paiements: { mode: 'virement', date_paiement: () => aujourdhui(), updated_at: null },
  // Lot 4a des devis (migration 20261203_devis_catalogue) : aucun taux par
  // défaut, un code de TVA nul reste nul.
  devis_categories: { tva_code_defaut: null, ordre: 0, actif: true },
  devis_catalogue: {
    categorie_id: null, description: null, prix_indicatif: null, quantite_lien: null,
    genre: 'prestation', tva_code: null, actif: true, ordre: 0,
  },
  devis_modeles: { type_groupe: null, actif: true },
};

const CLES_PRIMAIRES = {
  user_settings: ['user_id', 'key'],
  apparence_compte: ['user_id'],
  permissions: ['role_key'],
  permissions_utilisateurs: ['user_id'],
  planning_groupe_membres: ['etablissement_id', 'user_id'],
  planning_groupe_roles: ['etablissement_id', 'role'],
  planning_masques: ['etablissement_id', 'user_id'],
  pointage_postes: ['etablissement_id', 'user_id'],
  demarrage_etapes: ['etablissement_id', 'etape'],
  achats_hausses_vues: ['etablissement_id', 'cle', 'vu_par'],
  compta_reglages: ['etablissement_id'],
  espaces_publics: ['etablissement_id'],
  qr_passages: ['lien_id', 'etablissement_id', 'jour', 'source'],
  carte_digitale_etats: ['etablissement_id', 'article_id'],
  caisse_reglages: ['etablissement_id'],
  reglages_maison: ['etablissement_id'],
  objectifs_maison: ['etablissement_id'],
  consultant_messages: ['etablissement_id'],
  points_reglages: ['etablissement_id'],
  reservation_en_ligne_parametres: ['etablissement_id'],
  spa_parametres: ['etablissement_id'],
  profile_contacts: ['user_id'],
  app_settings: ['key'],
  factures_compteurs: ['etablissement_id', 'date'],
  caisse_compteurs: ['etablissement_id', 'cle'],
  caisse_commande_qr_parametres: ['etablissement_id'],
  demandes_qr_parametres: ['etablissement_id'],
  demandes_qr_chambres: ['chambre_id'],
  reglages_modules: ['etablissement_id', 'module'],
  hotel_reglages: ['etablissement_id'],
  facturation_reglages: ['etablissement_id'],
};

let sessionUid = null;

// Ce que posent les déclencheurs des devis et factures des groupes (migration
// 20261123) : numéro DEV / FAC à la création ou à l'émission, total et
// montant depuis les lignes, horodatages des changements d'état, auteur.
function numeroDemo(etab, prefixe, dateIso) {
  const annee = Number(String(dateIso || aujourdhui()).slice(0, 4));
  if (!db.groupe_docs_compteurs) db.groupe_docs_compteurs = [];
  let c = db.groupe_docs_compteurs.find((x) => x.etablissement_id === etab && x.prefixe === prefixe && x.annee === annee);
  if (!c) { c = { etablissement_id: etab, prefixe, annee, dernier: 0 }; db.groupe_docs_compteurs.push(c); }
  c.dernier += 1;
  return `${prefixe}-${annee}-${String(c.dernier).padStart(4, '0')}`;
}

// Lot 12 du panel : le compteur de portions du jour, comme le déclencheur
// trg_caisse_ligne_portions (décompte, refus de la ligne de trop, portion
// rendue). Une seule règle, decompterPortions de rpc.js.
function majBouton(b, valeurs) {
  const avant = { ...b };
  Object.assign(b, valeurs);
  diffuser({ type: 'UPDATE', table: 'caisse_boutons', record: { ...b }, old_record: avant });
}

// Déclencheurs de la base qui refusent une écriture, rejoués avant qu'elle
// touche la base en mémoire (postgrest.js, option garde). Lot 19 : la clé
// « pourboires » de caisse_reglages, consultant et patron actifs seulement
// (trg_caisse_reglages_garde_pourboires), même message que la production.
function gardeEcriture(type, table, nouvelle, ancienne) {
  // Lot 5a des devis : groupe_devis_versions n'est écrite que par le
  // déclencheur des devis ; l'API n'a que la lecture, même message que la base.
  if (table === TABLE_VERSIONS) throw Object.assign(new Error(REFUS_VERSIONS), { code: '42501' });
  // Messages privés (migration 20261226c) : politique pm_insert.
  const prive = refusMessagePrive(type, table, nouvelle, { db, uid: sessionUid });
  if (prive) throw prive;
  // QR permanents (lot 1b) : politiques, gardes et contraintes du lot 1a.
  const qr = refusQr(type, table, nouvelle, ancienne, { db, uid: sessionUid });
  if (qr) throw qr;
  // Carte digitale (lot 2) : politiques, gel des versions en ligne, contraintes.
  const cd = refusCarteDigitale(type, table, nouvelle, ancienne, { db, uid: sessionUid, maintenant: new Date().toISOString() });
  if (cd) throw cd;
  // Planning, lot C : planning_publication_preparer, sa politique et sa
  // contrainte, dans l'ordre de la base (gardesPlanning.js).
  if (table === TABLE_PUBLICATIONS) {
    const pub = refusPublication(type, nouvelle || ancienne, { db, uid: sessionUid, aujourdhui: aujourdhui() });
    if (pub) throw pub;
    return;
  }
  // Refonte Hôtel, lot 5 : controles_garde et ses policies, sops_menage_garde,
  // demandes_avant_ecriture (H14), chambres_controle_bloquant.
  if (table === 'controles_journal') throw Object.assign(new Error('permission denied for table controles_journal'), { code: '42501' });
  const lot5 = table === 'controles' ? refusControle(type, nouvelle, ancienne, { db, uid: sessionUid })
    : table === 'sops' ? refusSop(type, nouvelle, ancienne, { db, uid: sessionUid })
      : table === 'demandes' ? refusDemande(type, nouvelle, ancienne, { db, uid: sessionUid })
        : table === 'chambres' && type === 'UPDATE' && sessionUid ? refusChambrePrete(db, ancienne, nouvelle?.statut_menage)
          : null;
  if (lot5) throw lot5;
  // Refonte Hôtel, H17 : contrainte vigilances_sans_detail, même code que la base.
  if (table === 'vigilances' && nouvelle?.detail != null) {
    throw Object.assign(new Error('new row for relation "vigilances" violates check constraint "vigilances_sans_detail"'), { code: '23514' });
  }
  // Lot 4a des devis : déclencheurs, contraintes et clé étrangère du catalogue.
  if (TABLES_CATALOGUE.includes(table)) {
    const refus = refusCatalogue(type, table, nouvelle, ancienne, db);
    if (refus) throw Object.assign(new Error(refus.message), { code: refus.code });
    return;
  }
  // Lot 1 des devis : refus de l'ancien bundle (groupe_devis_garde), posé ici
  // et non dans avantEcriture parce que la garde passe avant toute écriture :
  // un refus ne laisse aucune ligne à moitié copiée.
  // Lot 6a : mode de prix figé sur un devis accepté, puis le total à deux
  // modes (ligne sans taux en HT, mode inconnu), dans l'ordre de la garde :
  // contenu figé, ancien bundle, total.
  if (table === 'groupe_devis' && (type === 'INSERT' || type === 'UPDATE')) {
    const ancienBundle = type === 'UPDATE' ? refusDevisAncienBundle(nouvelle, ancienne) : null;
    const prix = refusDevisPrix(type, nouvelle, ancienne);
    const refus = (prix?.code === '42501' ? prix : null)
      || (ancienBundle ? { message: ancienBundle, code: '42501' } : null)
      || prix;
    if (refus) throw Object.assign(new Error(refus.message), { code: refus.code });
    return;
  }
  // Lot 6a : groupe_factures_garde, mode figé d'une facture émise ou annulée,
  // mode de la facture égal à celui de son devis, total à deux modes.
  if (table === 'groupe_factures' && (type === 'INSERT' || type === 'UPDATE')) {
    const refus = refusFacturePrix(type, nouvelle, ancienne, (id) => (db.groupe_devis || []).find((d) => d.id === id));
    if (refus) throw Object.assign(new Error(refus.message), { code: refus.code });
    return;
  }
  // Déclencheur groupe_evenements_avant_maj : le contenu d'un groupe (menu
  // ajusté au devis compris) demande le droit Modifier des groupes.
  if (table === 'groupe_evenements' && type === 'UPDATE') {
    const profil = (db.profiles || []).find((p) => p.id === sessionUid);
    const peutGerer = Boolean(profil && profil.actif !== false && ROLES_GERER_GROUPES.includes(profil.role));
    const refus = refusMajGroupe(nouvelle, ancienne, { connecte: Boolean(sessionUid), peutGerer });
    if (refus) throw Object.assign(new Error(refus), { code: '42501' });
    return;
  }
  if (table !== 'caisse_reglages') return;
  const profil = (db.profiles || []).find((p) => p.id === sessionUid);
  const estDirection = (etab) => Boolean(profil && profil.actif !== false
    && ROLES_POURBOIRES.includes(profil.role) && (profil.etablissement_ids || []).includes(etab));
  // En insertion, la garde relit la règle déjà en base pour l'établissement.
  const avant = type === 'INSERT'
    ? (db.caisse_reglages || []).find((r) => r.etablissement_id === nouvelle?.etablissement_id) || null
    : ancienne;
  if (changementPourboiresRefuse({ type, nouvelle, ancienne: avant, estDirection })) {
    throw Object.assign(new Error(REFUS_POURBOIRES), { code: '42501' });
  }
}

function avantEcriture(type, table, ligne, avant) {
  const maintenant = new Date().toISOString();
  // QR permanents : auteur et dates posés par qr_liens_garde et espaces_publics_garde.
  poserQr(type, table, ligne, avant, { uid: sessionUid, maintenant });
  poserCarteDigitale(type, table, ligne, avant, { uid: sessionUid, maintenant });
  // Lot 5 Hôtel : valeurs que posent controles_garde et demandes_avant_ecriture.
  if (table === 'controles') poserControle(type, ligne, avant, { uid: sessionUid, maintenant, cle: uuid() });
  if (table === 'demandes') poserDemande(type, ligne, avant, { uid: sessionUid, maintenant });
  // Notes de frais : déclencheur notes_frais_avant_ecriture.
  if (table === 'notes_frais') poserNoteFrais(type, ligne, avant, { uid: sessionUid, maintenant });
  // Bugs et idées : déclencheur signalements_avant_ecriture.
  if (table === 'signalements') poserSignalement(type, ligne, avant, { uid: sessionUid, maintenant });
  // Planning, lot C : numéro, auteur, instantané, écarts et destinataires.
  if (table === TABLE_PUBLICATIONS && type === 'INSERT') poserPublication(db, ligne, { uid: sessionUid, maintenant, cle: uuid() });
  // Planning, lot D : colonnes de garde du pointage, écrites par
  // pointage_garder seule ; une heure pointée changée efface la garde.
  if (table === 'shifts') poserGardePointage(type, ligne, avant);
  // Déclencheur trg_caisse_reglages_identite : la fiche de l'établissement l'emporte.
  if (table === 'caisse_reglages') poserIdentiteCaisse(db, ligne);
  // Lot 23 : déclencheur trg_chambres_statut_at. Une écriture directe qui
  // change le statut l'horodate ; personne ne pose cette heure à la main.
  if (table === 'chambres' && type === 'UPDATE') {
    ligne.statut_menage_at = ligne.statut_menage !== avant?.statut_menage ? maintenant : (avant?.statut_menage_at ?? null);
  }
  if (table === 'caisse_lignes') {
    // Migration 20261202 (trg_caisse_ligne_servi_at) : servi_at suit le statut,
    // jamais ce que l'écran écrit. Posée au passage à « servi », retirée au
    // retour à « envoyé ». Aucun autre chemin ne la pose.
    if (type === 'INSERT') ligne.servi_at = null;
    else if (ligne.statut === 'servi' && avant?.statut !== 'servi') ligne.servi_at = maintenant;
    else if (ligne.statut !== 'servi') ligne.servi_at = null;
    else ligne.servi_at = avant?.servi_at ?? null;
    const delta = portionsDeLigne(ligne.quantite) - (type === 'INSERT' ? 0 : portionsDeLigne(avant?.quantite));
    try {
      decompterPortions(db, [{ plat_id: ligne.plat_id, ticket_id: ligne.ticket_id, delta, created_at: avant?.created_at ?? ligne.created_at }], majBouton);
    } catch (e) {
      // PATCH : postgrest.js a déjà copié les valeurs neuves, la base n'écrit rien.
      if (avant) { Object.keys(ligne).forEach((k) => { if (!(k in avant)) delete ligne[k]; }); Object.assign(ligne, avant); }
      throw e;
    }
  }
  if (table === 'groupe_devis') {
    if (type === 'INSERT') { ligne.numero = numeroDemo(ligne.etablissement_id, 'DEV', ligne.date_devis); ligne.created_by = sessionUid; }
    if (ligne.statut !== avant?.statut) {
      if (ligne.statut === 'accepte') { ligne.accepte_le = maintenant; ligne.accepte_par = sessionUid; } else { ligne.accepte_le = null; ligne.accepte_par = null; }
      if (ligne.statut === 'envoye' && !ligne.envoye_le) ligne.envoye_le = maintenant;
      ligne.refuse_le = ligne.statut === 'refuse' ? maintenant : null;
    }
    ligne.total = totalLignesDemo(ligne.lignes, modePrix(ligne));
    // Lot 5a : déclencheur groupe_devis_versionner, après le total posé.
    versionnerDevis(db, type, ligne, avant, { id: uuid(), uid: sessionUid, maintenant });
  }
  if (table === 'groupe_factures') {
    if (type === 'INSERT') ligne.created_by = sessionUid;
    // Comme groupe_factures_garde : le montant suit les lignes à la création,
    // en prévue et en émise (lignes figées, une valeur forgée est reprise).
    if (!avant || avant.statut !== 'annulee') ligne.montant = totalLignesDemo(ligne.lignes, modePrix(ligne));
    if (ligne.statut === 'emise' && (!avant || avant.statut === 'prevue')) {
      if (!ligne.date_facture) ligne.date_facture = aujourdhui();
      ligne.emise_le = maintenant;
      ligne.emise_par = sessionUid;
    }
    if (ligne.statut === 'emise' && !ligne.numero) ligne.numero = numeroDemo(ligne.etablissement_id, 'FAC', ligne.date_facture);
    if (ligne.statut === 'annulee' && avant?.statut !== 'annulee') ligne.annulee_le = maintenant;
  }
  if (table === 'groupe_paiements' && type === 'INSERT') ligne.created_by = sessionUid;
  // vigilances_garde (H12) : l'auteur à la création, la levée signée et datée,
  // updated_at à chaque écriture.
  if (table === 'vigilances') {
    if (type === 'INSERT') { ligne.created_by = sessionUid; ligne.statut = 'active'; ligne.leve_par = null; ligne.leve_at = null; }
    if (type === 'UPDATE' && ligne.statut === 'levee' && avant?.statut !== 'levee') { ligne.leve_par = sessionUid; ligne.leve_at = maintenant; }
    ligne.updated_at = maintenant;
  }
  // set_updated_at des trois tables du catalogue des devis (lot 4a).
  if (TABLES_CATALOGUE.includes(table) && type === 'UPDATE') ligne.updated_at = maintenant;
  // Déclencheur groupe_evenements_avant_maj : à relire, horodatages de l'état
  // et colonnes système (le refus est passé par gardeEcriture).
  if (table === 'groupe_evenements' && type === 'UPDATE' && avant) poserEtatGroupe(ligne, avant, { uid: sessionUid, maintenant });
  // Déclencheur groupe_evenements_vers_reservation : sa ligne dans Réservations.
  if (table === 'groupe_evenements') poserReservationDuGroupe(db, ligne, avant, { id: uuid(), uid: sessionUid, maintenant });
  if (table === 'groupe_demandes') ligne.updated_at = maintenant;
}

// Lecture filtrée comme la RLS : messages privés des seuls participants,
// droits pour toute la maison.
function avantLecture(table, lignes) {
  if (table === 'private_messages') return lignes.filter((m) => m.sender_id === sessionUid || m.recipient_id === sessionUid);
  if (table === 'permissions' && !lignes.length) {
    return Object.entries(defaultPermissions).map(([role_key, perms]) => ({ role_key, perms, updated_at: '2026-11-01T08:00:00Z' }));
  }
  if (table === 'resa_clients_stats') return statsClients();
  // Carte digitale : la vue des versions, statut lu sur la date.
  if (table === VUE_VERSIONS) return lireVueVersions(db, new Date().toISOString());
  return lignes;
}

// Vue resa_clients_stats (migration 20261001_resa_clients) : chiffres de
// chaque fiche client, tirés de ses réservations au moment de la lecture.
function statsClients() {
  const jourJ = aujourdhui();
  const venue = (r) => ['confirme', 'arrive', 'parti'].includes(r.statut) && r.date_service <= jourJ;
  return (db.resa_clients || []).map((c) => {
    const resas = (db.reservations || []).filter((r) => r.client_id === c.id);
    const venues = resas.filter(venue);
    const avenir = resas.filter((r) => ['confirme', 'demande'].includes(r.statut) && r.date_service >= jourJ).map((r) => r.date_service).sort();
    return {
      client_id: c.id,
      etablissement_id: c.etablissement_id,
      nb_reservations: resas.filter((r) => r.statut !== 'annule').length,
      nb_venues: venues.length,
      nb_no_show: resas.filter((r) => r.statut === 'no_show').length,
      derniere_venue: venues.map((r) => r.date_service).sort().pop() || null,
      prochaine: avenir[0] || null,
      couverts_total: venues.reduce((s, r) => s + (Number(r.nb_couverts) || 0), 0),
    };
  });
}

// ── Realtime simulé ─────────────────────────────────────────────────────────

const sockets = new Set();
let idLiaison = 1;

function correspond(filtre, ligne) {
  if (!filtre) return true;
  const m = String(filtre).match(/^([a-z_]+)=([a-z]+)\.(.*)$/);
  if (!m || !ligne) return true;
  const [, col, op, val] = m;
  const v = ligne[col];
  if (op === 'eq') return String(v) === val;
  if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').includes(String(v));
  if (op === 'neq') return String(v) !== val;
  return true;
}

function diffuser(evt) {
  sauverPlusTard();
  const charge = {
    schema: 'public', table: evt.table, commit_timestamp: new Date().toISOString(), type: evt.type,
    record: evt.record || {}, old_record: evt.old_record || {}, columns: [], errors: null,
  };
  setTimeout(() => {
    for (const s of sockets) s.pousser(charge);
  }, 30);
}

// Déclencheurs de la base que les écrans de l'hôtel attendent (lot 6a) :
// chambres_journal_statut, demandes_avant_ecriture et demandes_journal_ecrire.
function journaliser(evt) {
  const { type, table, record: r, old_record: o } = evt;
  if (type === 'DELETE' || !r) return;
  const maintenant = new Date().toISOString();
  const ajouter = (t, ligne) => {
    const l = { id: uuid(), etablissement_id: r.etablissement_id, par: sessionUid, at: maintenant, ...ligne };
    (db[t] ||= []).push(l);
    diffuser({ type: 'INSERT', table: t, record: { ...l } });
  };
  if (table === 'chambres' && (type === 'INSERT' || r.statut_menage !== o?.statut_menage)) {
    ajouter('chambres_statut_journal', { chambre_id: r.id, ancien: type === 'UPDATE' ? o.statut_menage : null, nouveau: r.statut_menage });
  }
  // Lot 5 : controles_journaliser (création, passage « en cours »).
  if (table === 'controles') {
    const l = journalEcriture(type, r, o, { id: uuid(), uid: sessionUid, maintenant });
    if (l) { (db.controles_journal ||= []).push(l); diffuser({ type: 'INSERT', table: 'controles_journal', record: { ...l } }); }
    return;
  }
  if (table !== 'demandes') return;
  // L'auteur et l'heure de la fin, la vérification et l'acceptation sont posés
  // avant l'écriture (poserDemande, lot 5).
  const ligne = db.demandes?.find((x) => x.id === r.id);
  if (ligne && r.escaladee && (type === 'INSERT' || !o?.escaladee)) ligne.escaladee_at = ligne.escaladee_at || maintenant;
  const trace = (action, detail) => ajouter('demandes_journal', { demande_id: r.id, action, detail });
  if (type === 'INSERT') { trace('creee', r.pole); return; }
  if (r.statut !== o?.statut) trace('statut', r.statut);
  if (r.assignee_a !== o?.assignee_a) trace('assignation', r.assignee_a);
  if (r.escaladee !== o?.escaladee) trace('escalade', r.escaladee ? 'oui' : 'non');
  if (r.echeance !== o?.echeance) trace('echeance', r.echeance);
  if (r.pole !== o?.pole) trace('pole', r.pole);
  if (r.acceptee_par && r.acceptee_par !== o?.acceptee_par) trace('acceptee', r.acceptee_par);
}

function apresEcriture(evt) {
  // postgrest.js n'appelle pas avantEcriture à la suppression : la portion
  // d'une ligne retirée est rendue ici.
  if (evt.type === 'DELETE' && evt.table === 'caisse_lignes' && evt.old_record) {
    const o = evt.old_record;
    decompterPortions(db, [{ plat_id: o.plat_id, ticket_id: o.ticket_id, delta: -portionsDeLigne(o.quantite), created_at: o.created_at }], majBouton);
  }
  // Un ticket déplacé emmène ses bons encore ouverts au passe.
  if (evt.type === 'UPDATE' && evt.table === 'caisse_tickets' && evt.record.table_id !== evt.old_record?.table_id) {
    suivreTransfert(contexte(), db.caisse_tickets.find((t) => t.id === evt.record.id) || evt.record);
  }
  // Lot 5a : les versions d'un devis supprimé partent avec lui (on delete cascade).
  if (evt.type === 'DELETE' && evt.table === 'groupe_devis' && evt.old_record && db[TABLE_VERSIONS]) {
    db[TABLE_VERSIONS] = db[TABLE_VERSIONS].filter((v) => v.devis_id !== evt.old_record.id);
  }
  // QR permanents : qr_liens_journal, une ligne par création et par changement.
  const histo = journalQr(evt, { uid: sessionUid, maintenant: new Date().toISOString(), cle: uuid() });
  if (histo) (db.qr_liens_historique ||= []).push(histo);
  journaliser(evt);
  diffuser(evt);
}

class SocketDemo {
  constructor(url) {
    this.url = String(url);
    this.vsn = new URL(this.url).searchParams.get('vsn') || '1.0.0';
    this.readyState = 0;
    this.protocol = '';
    this.extensions = '';
    this.bufferedAmount = 0;
    this.binaryType = 'arraybuffer';
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
    this.canaux = new Map();
    this.ecouteurs = { open: [], message: [], close: [], error: [] };
    sockets.add(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.emettre('open', new Event('open'));
    }, 15);
  }

  addEventListener(type, f) { (this.ecouteurs[type] ||= []).push(f); }
  removeEventListener(type, f) { this.ecouteurs[type] = (this.ecouteurs[type] || []).filter((x) => x !== f); }
  dispatchEvent() { return true; }

  emettre(type, evt) {
    const h = this['on' + type];
    if (typeof h === 'function') h.call(this, evt);
    for (const f of this.ecouteurs[type] || []) f.call(this, evt);
  }

  envoyer(msg) {
    if (this.readyState !== 1) return;
    const texte = this.vsn === '2.0.0'
      ? JSON.stringify([msg.join_ref ?? null, msg.ref ?? null, msg.topic, msg.event, msg.payload])
      : JSON.stringify(msg);
    setTimeout(() => this.emettre('message', new window.MessageEvent('message', { data: texte })), 5);
  }

  send(donnees) {
    if (typeof donnees !== 'string') return;
    let m;
    try {
      const brut = JSON.parse(donnees);
      m = Array.isArray(brut) ? { join_ref: brut[0], ref: brut[1], topic: brut[2], event: brut[3], payload: brut[4] } : brut;
    } catch { return; }
    const repondre = (response = {}) => this.envoyer({ join_ref: m.join_ref, ref: m.ref, topic: m.topic, event: 'phx_reply', payload: { status: 'ok', response } });
    if (m.topic === 'phoenix' && m.event === 'heartbeat') { repondre({}); return; }
    if (m.event === 'phx_join') {
      const liaisons = (m.payload?.config?.postgres_changes || []).map((f) => ({ ...f, id: idLiaison++ }));
      this.canaux.set(m.topic, { join_ref: m.join_ref, liaisons });
      repondre({ postgres_changes: liaisons });
      return;
    }
    if (m.event === 'phx_leave') { this.canaux.delete(m.topic); repondre({}); return; }
    if (m.ref != null && m.event !== 'access_token') repondre({});
  }

  pousser(charge) {
    for (const [topic, canal] of this.canaux) {
      const ids = canal.liaisons
        .filter((l) => (l.table === charge.table || l.table === '*' || !l.table)
          && (l.event === '*' || String(l.event).toUpperCase() === charge.type)
          && correspond(l.filter, charge.type === 'DELETE' ? charge.old_record : charge.record))
        .map((l) => l.id);
      if (ids.length) this.envoyer({ join_ref: canal.join_ref, ref: null, topic, event: 'postgres_changes', payload: { data: charge, ids } });
    }
  }

  close(code = 1000, raison = '') {
    if (this.readyState === 3) return;
    this.readyState = 3;
    sockets.delete(this);
    setTimeout(() => this.emettre('close', new window.CloseEvent('close', { code, reason: raison, wasClean: true })), 0);
  }
}
SocketDemo.CONNECTING = 0;
SocketDemo.OPEN = 1;
SocketDemo.CLOSING = 2;
SocketDemo.CLOSED = 3;

// ── Routage des requêtes ────────────────────────────────────────────────────

// Même hôte en https et en wss : on compare le nom d'hôte, pas l'origine.
const estSupabase = (url) => url.hostname === DEMO_HOTE || /\.supabase\.(co|in)$/i.test(url.hostname);

const reponse = (status, corps, entetes = {}) => {
  const sansCorps = [204, 205, 304].includes(status);
  return new Response(sansCorps || corps == null ? null : (typeof corps === 'string' ? corps : JSON.stringify(corps)), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...entetes },
  });
};

async function lireCorps(input, init) {
  let corps = init?.body;
  if (corps == null && input instanceof Request) {
    try { corps = await input.clone().text(); } catch { corps = null; }
  }
  if (typeof corps === 'string') {
    try { return JSON.parse(corps); } catch { return corps; }
  }
  return corps ?? null;
}

// Contexte passé aux RPC : écriture avec diffusion realtime.
function contexte() {
  return {
    db,
    uid: sessionUid,
    inserer(table, ligne) {
      const r = executer(db, { methode: 'POST', table, params: new URLSearchParams(), entetes: new Headers({ Prefer: 'return=representation' }), corps: ligne }, { defauts: DEFAUTS, clesPrimaires: CLES_PRIMAIRES, apresEcriture: diffuser });
      return Array.isArray(r.corps) ? r.corps[0] : r.corps;
    },
    maj(table, ligne, valeurs) {
      const avant = { ...ligne };
      Object.assign(ligne, valeurs);
      diffuser({ type: 'UPDATE', table, record: { ...ligne }, old_record: avant });
    },
    // Lot 09 du panel : retrait d'une formule (caisse_retirer_formule).
    supprimer(table, ligne) {
      const i = (db[table] || []).indexOf(ligne);
      if (i < 0) return;
      db[table].splice(i, 1);
      apresEcriture({ type: 'DELETE', table, record: null, old_record: { ...ligne } });
    },
  };
}

function repondreAuth(chemin, methode, url, corps, entetes) {
  if (chemin === '/auth/v1/token') {
    const type = url.searchParams.get('grant_type');
    let userId = sessionUid;
    if (type === 'password') {
      const email = String(corps?.email || '').toLowerCase();
      userId = EQUIPE.find((u) => u.email === email)?.id || ROLES_DEMO.find((r) => r.role === roleCourant())?.userId;
    }
    sessionUid = userId;
    const pin = type !== 'password' && String(corps?.refresh_token || '').startsWith('demo-pin-');
    // Session ouverte par code que le serveur a coupée : GoTrue refuse le
    // renouvellement dès la coupure (pinDemo.js, sessionPinCoupee).
    if (pin && sessionPinCoupee(db, userId)) {
      return reponse(403, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' });
    }
    return reponse(200, fabriquerSession(userId, { methode: pin ? 'otp' : 'password' }));
  }
  // Mode PIN : le token_hash rendu par connexion-pin ouvre une session, une fois.
  if (chemin === '/auth/v1/verify') {
    const userId = consommerJetonPin(db, corps?.token_hash);
    sauverMaintenant();
    if (!userId) return reponse(403, { code: 403, error_code: 'otp_expired', msg: 'Le lien de connexion a expiré ou a déjà servi.' });
    sessionUid = userId;
    return reponse(200, fabriquerSession(userId, { methode: 'otp' }));
  }
  if (chemin === '/auth/v1/user') {
    const claims = lireJeton(entetes.get('Authorization'));
    const profil = EQUIPE.find((u) => u.id === claims?.sub);
    if (!profil) return reponse(401, { code: 401, error_code: 'no_authorization', msg: 'Session absente.' });
    if (methode === 'PUT') return reponse(200, utilisateurAuth(profil));
    return reponse(200, utilisateurAuth(profil));
  }
  if (chemin === '/auth/v1/logout') return reponse(204, null);
  if (chemin === '/auth/v1/recover' || chemin === '/auth/v1/otp') return reponse(200, {});
  if (chemin.startsWith('/auth/v1/factors')) return reponse(400, { code: 400, error_code: 'demo', msg: 'La double authentification n\'est pas disponible dans la démo.' });
  if (chemin === '/auth/v1/health' || chemin === '/auth/v1/settings') return reponse(200, { name: 'GoTrue', version: 'demo', external: {}, disable_signup: true });
  return reponse(200, {});
}

const IA_FERMEE = { error: 'L\'assistant IA n\'est pas ouvert dans la démo. Il l\'est dans l\'application.' };

async function repondreFonction(nom, corps, entetes) {
  // Mode PIN : doublure de la fonction, sur la base de la démo (pinDemo.js).
  // Statut 200 pour toute réponse { ok }, refus compris, comme la vraie.
  if (nom === 'connexion-pin') {
    const borne = corps?.action === 'borne_personnes' || corps?.action === 'pointer';
    const r = borne ? fonctionBorne(contexte(), corps) : fonctionConnexionPin(db, corps, lireJeton(entetes?.get('Authorization')));
    sauverMaintenant();
    return reponse(r.erreur === 'REQUETE_INVALIDE' ? 400 : 200, r);
  }
  if (nom === 'ai-proxy') {
    const tache = corps?.task;
    if (tache === 'translate') {
      // Pas de traduction automatique dans la démo : le glossaire suffit, le
      // reste garde son texte d'origine. Jamais d'appel au vrai service.
      const textes = corps?.payload?.texts || [];
      return reponse(200, { result: { t: textes.map(() => '') }, target: corps?.payload?.target || 'en' });
    }
    if (tache === 'dedupe-commande') return reponse(200, { result: { groupes: [] } });
    return reponse(200, IA_FERMEE);
  }
  if (nom === 'create-user') {
    const c = corps || {};
    const id = 'demo-' + uuid().slice(0, 8);
    db.profiles.push({
      id, email: c.email || `${id}@brasserie-demo.ch`, prenom: c.prenom || '', nom: c.nom || '', avatar: ((c.prenom?.[0] || '') + (c.nom?.[0] || '')).toUpperCase(),
      role: c.role || 'cuisinier', poste: c.poste || null, etablissement_ids: c.etablissement_ids || c.etablissementIds || [ETAB], actif: true,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    diffuser({ type: 'INSERT', table: 'profiles', record: db.profiles[db.profiles.length - 1] });
    return reponse(200, { user: { id }, id, ok: true });
  }
  if (nom === 'update-user') return reponse(200, { ok: true });
  if (nom === 'delete-user') {
    const id = corps?.user_id;
    const p = db.profiles.find((x) => x.id === id);
    if (p) { p.actif = false; diffuser({ type: 'UPDATE', table: 'profiles', record: { ...p } }); }
    return reponse(200, { ok: true });
  }
  if (nom === 'upload-recette-photo' || nom === 'upload-haccp-photo') {
    if (corps instanceof FormData) {
      const f = corps.get('file');
      const url = f instanceof Blob ? URL.createObjectURL(f) : null;
      return reponse(200, { path: 'demo/' + uuid(), url, signedUrl: url });
    }
    return reponse(200, { ok: true });
  }
  if (nom === 'notifications') {
    return reponse(200, corps?.action === 'cle' ? { cle: null, erreur: 'Notifications indisponibles dans la démo.' } : { ok: false, envoyes: 0, echecs: 0, expires: 0 });
  }
  if (nom === 'pos-oauth') {
    // Caisse Lightspeed simulée : l'état de la connexion de démo, rien d'autre.
    if (corps?.action === 'status') {
      const c = db.pos_connections.find((x) => x.etablissement_id === corps.etablissementId) || null;
      return reponse(200, c ? { ...c, connected: true } : { status: 'disconnected' });
    }
    return reponse(400, { error: 'La connexion à une caisse Lightspeed n\'est pas disponible dans la démo.' });
  }
  if (nom === 'pos-backfill' || nom === 'pos-sync') return reponse(400, { error: 'La synchronisation Lightspeed n\'est pas disponible dans la démo.' });
  if (nom === 'spa-mailer') return reponse(200, { ok: true, demo: true });
  if (nom === 'caisse-tpe') return reponse(400, { error: 'Aucun terminal de paiement n\'est relié dans la démo.' });
  // Envoi par Brevo : jamais relié dans la démo, le bouton « Envoyer » ne s'affiche pas.
  if (nom === 'connexions') {
    return corps?.action === 'etat'
      ? reponse(200, { brevo: null, terminaux: [] })
      : reponse(400, { error: 'Les comptes ne se relient pas dans la démo.' });
  }
  if (nom === 'envoi-documents') return reponse(200, corps?.action === 'etat' ? { configure: false } : { error: 'L\'envoi par e-mail n\'est pas disponible dans la démo.' });
  return reponse(200, { error: 'Ce service n\'est pas disponible dans la démo.' });
}

function repondreStockage(chemin, methode) {
  if (chemin.includes('/object/list/')) return reponse(200, []);
  if (chemin.includes('/object/sign/')) {
    // Aucun fichier dans la démo : jamais d'URL vers le vrai stockage.
    return reponse(400, { statusCode: '404', error: 'not_found', message: 'Les fichiers ne sont pas disponibles dans la démo.' });
  }
  if (methode === 'POST' || methode === 'PUT') return reponse(200, { Key: chemin.split('/object/')[1] || 'demo', Id: uuid() });
  if (methode === 'DELETE') return reponse(200, []);
  return reponse(404, { statusCode: '404', error: 'not_found', message: 'Fichier absent de la démo.' });
}

function repondreMeteo() {
  const heures = [];
  const jours = [];
  const base = new Date(instant(aujourdhui(), '00:00')).getTime();
  for (let h = 0; h < 7 * 24; h += 1) {
    const t = new Date(base + h * 3600000).toISOString();
    const heure = h % 24;
    const pluie = (h > 50 && h < 62) ? 0.6 : 0;
    const soleil = heure > 8 && heure < 17 && pluie === 0 ? 45 : 0;
    heures.push([t, pluie, soleil]);
  }
  for (let d = 0; d < 7; d += 1) jours.push([jour(d), d === 2 ? 4.5 : 0, 9 - (d % 3), -1 + (d % 2)]);
  return reponse(200, { source: 'MeteoSwiss', run: new Date().toISOString(), point: { id: 'demo', nom: 'Sion', npa: '1950', altitude: 491 }, heures, jours, station: null, historique: [] });
}

async function servir(url, input, init) {
  const methode = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const entetes = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  const chemin = url.pathname;
  const corps = await lireCorps(input, init);
  await new Promise((ok) => setTimeout(ok, 20 + Math.random() * 40));

  if (chemin.startsWith('/auth/v1/')) return repondreAuth(chemin, methode, url, corps, entetes);
  if (chemin.startsWith('/functions/v1/')) return repondreFonction(chemin.slice('/functions/v1/'.length).split('/')[0], corps, entetes);
  if (chemin.startsWith('/storage/v1/')) return repondreStockage(chemin, methode);
  if (chemin.startsWith('/realtime/v1/')) return reponse(200, {});
  if (chemin.startsWith('/rest/v1/rpc/')) {
    const nom = chemin.slice('/rest/v1/rpc/'.length);
    const args = methode === 'GET' ? Object.fromEntries(url.searchParams) : (corps || {});
    try {
      // Le jeton de la session (aal, méthode) sert aux gardes du mode PIN.
      const ctx = { ...contexte(), jwt: lireJeton(entetes.get('Authorization')) };
      const r = executerRpc(ctx, nom, args);
      // Mode PIN : la page peut se recharger aussitôt après.
      if (/^(poste_|postes_|pin_|connexion_masques_|etablissement_acces_)/.test(nom)) sauverMaintenant(); else sauverPlusTard();
      // Un résultat texte (une date, par exemple) part encodé en JSON, comme
      // PostgREST : reponse() enverrait sinon la chaîne brute, illisible.
      return reponse(200, r === undefined ? null : (typeof r === 'string' ? JSON.stringify(r) : r));
    } catch (e) {
      return reponse(e.code === '42501' ? 403 : 400, { code: e.code || 'P0001', message: e.message, details: null, hint: e.hint || null });
    }
  }
  if (chemin.startsWith('/rest/v1/')) {
    const table = decodeURIComponent(chemin.slice('/rest/v1/'.length));
    try {
      const r = executer(db, { methode, table, params: url.searchParams, entetes, corps }, { defauts: DEFAUTS, clesPrimaires: CLES_PRIMAIRES, avantLecture, garde: gardeEcriture, avantEcriture, apresEcriture });
      return reponse(r.status, r.corps, r.entetes);
    } catch (e) {
      // Refus levé par un déclencheur simulé (compteur de portions, lot 12 ;
      // règle des pourboires, lot 19). PostgREST rend 403 pour un 42501 et
      // 409 pour une clé étrangère (catégorie de devis qui sert, lot 4a).
      if (!e?.code) throw e;
      const statut = e.code === '42501' ? 403 : (e.code === '23503' ? 409 : 400);
      return reponse(statut, { code: e.code, message: e.message, details: null, hint: e.hint || null });
    }
  }
  const e = erreurPg(404, 'Chemin inconnu de la démo : ' + chemin);
  return reponse(e.status, e.corps);
}

// ── Installation ────────────────────────────────────────────────────────────

export function installerFauxSupabase(options = {}) {
  optionsBase = { maisons: options.maisons === 2 ? 2 : undefined, piloteService: options.piloteService === true };
  db = chargerBase();
  if (optionsBase.piloteService) db.caisse_formation = [{ etablissement_id: ETAB, depuis: '2026-01-01T00:00:00Z', par_nom: 'Démo' }];
  const role = roleCourant();
  sessionUid = ROLES_DEMO.find((r) => r.role === role)?.userId || 'demo-patron';
  // Tablette partagée (mode PIN) : la session gardée fait foi (celle de la
  // personne entrée par son code), et sans elle personne n'est connecté.
  if (window.localStorage.getItem('sc_poste_partage')) sessionUid = sessionGardee()?.user?.id || null;

  const fetchReel = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    let url;
    try { url = new URL(input instanceof Request ? input.url : String(input), location.href); } catch { return fetchReel(input, init); }
    if (estSupabase(url)) return servir(url, input, init);
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/meteo') return repondreMeteo();
      return reponse(200, { error: 'Service indisponible dans la démo.' });
    }
    return fetchReel(input, init);
  };

  // XMLHttpRequest et sendBeacon : aucune sortie vers Supabase, par construction.
  const ouvrirReel = window.XMLHttpRequest.prototype.open;
  window.XMLHttpRequest.prototype.open = function ouvrir(methode, adresse, ...reste) {
    const u = new URL(String(adresse), location.href);
    if (estSupabase(u)) throw new Error('Requête vers Supabase refusée par la démo.');
    return ouvrirReel.call(this, methode, adresse, ...reste);
  };
  if (navigator.sendBeacon) {
    const beaconReel = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (adresse, donnees) => (estSupabase(new URL(String(adresse), location.href)) ? false : beaconReel(adresse, donnees));
  }

  const WsReel = window.WebSocket;
  function WebSocketDemo(adresse, protocoles) {
    const u = new URL(String(adresse), location.href);
    if (estSupabase(u)) return new SocketDemo(adresse);
    return new WsReel(adresse, protocoles);
  }
  WebSocketDemo.prototype = WsReel.prototype;
  Object.assign(WebSocketDemo, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  window.WebSocket = WebSocketDemo;

  return { sessionUid, role };
}

export function sessionDemo() {
  return fabriquerSession(sessionUid);
}

export const ETAB_DEMO = ETAB;
