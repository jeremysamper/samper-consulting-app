import { supabase } from './supabase.js';
import { messageTpe } from '../modules/caisse/tpe/ecranTpe.js';
import { listTransactionsTicket } from './caisseTpeService.js';
import { MESSAGES_BONS_CADEAUX } from '../modules/caisse/bonsCadeaux/codeBon.js';
import { messagePortions } from '../modules/caisse/rupture.js';
import { isNetworkError } from './offline/offlineNet.js';
import { toutesLesPages } from '../utils/lirePages.js';
import { phraseBase } from '../utils/messagesBase.js';
import { signalementsDe } from '../modules/caisse/clients.js';

// ─────────────────────────────────────────────────────────────────────────────
// Caisse v1 : tickets, lignes, paiements (migration 20261105_caisse_v1).
//
// Toutes les lectures renvoient { data, error } et JAMAIS un tableau vide en
// cas d'échec : un service sans ticket et un service qu'on n'a pas réussi à
// lire ne se ressemblent pas à l'écran. Les écritures renvoient { data, error }
// ou { error } ; l'erreur est un message affichable.
//
// Les bons partent vers le KDS par la RPC caisse_envoyer_bon UNIQUEMENT :
// le client n'écrit jamais kds_orders / kds_order_items lui-même.
// ─────────────────────────────────────────────────────────────────────────────

const MESSAGES = {
  '42501': "Vous n’avez pas les droits pour cette action.",
  '23514': 'Valeur hors limites (quantité, prix ou suite invalide).',
  '23503': 'Ticket ou article introuvable.',
  '23505': 'Ce nom existe déjà.',
};

// Le refus que la base rend quand le poste n'est plus en mode test (mode
// expiré, ou quitté depuis un autre onglet). L'écran s'en sert pour revenir
// de lui-même en mode normal.
const MODE_TEST_INACTIF = 'caisse: mode test inactif sur ce poste';
const estRefusModeTest = (error) => String(error?.message || '') === MODE_TEST_INACTIF;

// Refus des RPC de la v5 (caisse_ouvrir_ticket, caisse_corriger_reservation) :
// la base les lève sans accents, l'écran les dit en clair.
const MESSAGES_RPC = {
  // Bons cadeaux : le paiement par bon passe par caisse_encaisser.
  ...MESSAGES_BONS_CADEAUX,
  'caisse: acces refuse': "Vous n’avez pas les droits pour cette action.",
  // Formats de vente (Carte des boissons, migration 20261122).
  'caisse: format inconnu pour ce plat': "Ce format n’existe plus pour ce produit. Rechargez la caisse et choisissez de nouveau.",
  'caisse: ce produit se vend dans un format': 'Touchez la case du produit pour choisir son format de vente.',
  'caisse: une ligne porte un seul format': 'Choisissez un seul format par ligne.',
  "caisse: le format d'une ligne ne change pas (retirer la ligne et la reposer)": 'Pour changer de format, retirez la ligne, puis ajoutez le produit au bon format.',
  'caisse: table inconnue pour cet etablissement': 'Cette table ne fait plus partie du plan de salle.',
  'caisse: reservation introuvable': 'Nous n’avons pas retrouvé cette réservation.',
  "caisse: reservation d'un autre jour": "Cette réservation n’est pas du jour.",
  "caisse: cette reservation n'est pas attendue": "Cette réservation n’est plus attendue (annulée, partie ou no-show).",
  'caisse: fiche client introuvable': 'Nous n’avons pas retrouvé cette fiche client ou archivée.',
  'caisse: nombre de couverts invalide': 'Indiquez le nombre de couverts, entre 1 et 99.',
  'caisse: le nom ne peut pas etre vide': 'Le nom ne peut pas être vide.',
  'caisse: nom trop long': 'Raccourcissez le nom.',
  'caisse: ticket introuvable': 'Nous n’avons pas retrouvé ce ticket.',
  'caisse: ce statut ne se pose pas depuis la caisse': 'Vous ne pouvez pas attribuer ce statut depuis la caisse.',
  'caisse: le statut de cette reservation ne se change pas ici': 'Vous pouvez changer le statut de cette réservation dans Réservations.',
  'caisse: reservation de groupe, nom et couverts se corrigent dans Groupes': "Modifiez le nom et le nombre de couverts de cette réservation dans Groupes.",
  'caisse: correction non enregistree': "La correction n’a pas été enregistrée. Réessayez dans un instant.",
  // Libérer la table (migration 20261126_caisse_liberer_table).
  'caisse: une table se libere sans ticket ouvert': "Annulez ou encaissez d’abord le ticket de cette table.",
  'caisse: un ticket ouvert porte encore cette reservation': 'Un ticket ouvert porte encore cette réservation : la table reste occupée.',
  // v6 : mode test, annonce des suites, retour « prêt ».
  [MODE_TEST_INACTIF]: "Le mode test n’est plus actif sur ce poste. Vous êtes revenu en mode réel.",
  'caisse: poste invalide': 'Ce poste est mal identifié. Rechargez la page.',
  "caisse: un ticket de test s'ouvre depuis un poste en mode test": "Pour ouvrir un ticket de test, utilisez un poste en mode test.",
  "caisse: le drapeau de test d'un ticket ne change jamais": "Un ticket de test reste un ticket de test.",
  'caisse: formation reservee au consultant': 'Pour démarrer ou terminer la formation en caisse, contactez votre consultant.',
  'caisse: un ticket de test et un ticket reel ne se reunissent pas': 'Vous ne pouvez pas réunir un ticket de test et un ticket réel.',
  "caisse: l'etat cuisine d'une ligne ne s'ecrit pas depuis l'ecran": "Vous ne pouvez pas modifier ici l’état de préparation de cette ligne.",
  "caisse: une ligne annoncee ne part que par l'envoi du bon": "Pour transmettre une ligne annoncée en cuisine, envoyez le bon.",
  // v7 : encaissement, remises, annulation tracée, clôture.
  'caisse: ticket deja encaisse': 'Ce ticket est déjà encaissé.',
  "caisse: un ticket vide ne s'encaisse pas": "Un ticket vide ne s’encaisse pas.",
  'caisse: paiements invalides': 'Paiement incomplet. Réessayez dans un instant.',
  'caisse: moyen de paiement inconnu': 'Nous n’avons pas reconnu ce moyen de paiement.',
  'caisse: montant de paiement invalide': 'Vérifiez le montant du paiement.',
  'caisse: especes recues insuffisantes': 'Les espèces reçues ne couvrent pas le montant dû.',
  "caisse: le prix d'une ligne se baisse par une remise, avec un motif": "Pour réduire le prix d’une ligne, appliquez une remise et indiquez son motif.",
  "caisse: la TVA, les remises et les offerts ne s'ecrivent pas depuis l'ecran": 'Seul un responsable peut accorder une remise ou offrir un article. Il doit en préciser le motif.',
  "caisse: pourboire, rendu et arrondi passent par l'encaissement": "Vous pouvez saisir le pourboire et la monnaie rendue au moment d’encaisser.",
  'caisse: un motif est obligatoire (3 a 200 caracteres)': 'Indiquez le motif pour continuer.',
  'caisse: un motif est obligatoire (3 a 300 caracteres)': 'Indiquez le motif pour continuer.',
  'caisse: pourcentage de remise invalide': 'Vérifiez le pourcentage de remise.',
  'caisse: montant de remise invalide': 'Vérifiez le montant de la remise.',
  'caisse: aucune ligne a remiser': 'Vous n’avez aucune ligne sur laquelle appliquer une remise.',
  'caisse: la remise depasse le montant (utiliser offert)': 'La remise dépasse le montant : utilisez « Offert ».',
  'caisse: ligne introuvable sur ce ticket': 'Nous n’avons pas retrouvé cette ligne sur ce ticket.',
  'caisse: ticket deja annule': 'Ce ticket est déjà annulé.',
  "caisse: seul un ticket encaisse s'annule ici": "Vous pouvez annuler ici uniquement les tickets déjà encaissés.",
  "caisse: un ticket de test ne s'annule pas ici": "Vous ne pouvez pas annuler un ticket de test.",
  "caisse: un ticket encaisse s'annule avec un motif, depuis l'historique": "Pour annuler un ticket encaissé, ouvrez l’historique et indiquez le motif.",
  'caisse: un ticket encaisse ne se modifie plus': 'Vous ne pouvez plus modifier ce ticket, car il est déjà encaissé.',
  'caisse: un ticket encaisse ne se supprime pas': 'Vous ne pouvez pas supprimer un ticket déjà encaissé.',
  "caisse: le paiement d'un ticket encaisse ne se retire pas": "Vous ne pouvez pas retirer le paiement d’un ticket déjà encaissé.",
  "caisse: ce jour n'a pas encore commence": "Ce jour n’a pas encore commencé.",
  'caisse: ce jour est deja cloture (une cloture complementaire demande un motif)': 'Ce jour est déjà clôturé. Une correction demande un motif.',
  'caisse: comptage des especes invalide': 'Vérifiez le comptage des espèces.',
  'caisse: motif invalide (3 a 300 caracteres)': 'Motif trop court ou trop long.',
  'caisse: plat inconnu pour cet etablissement': "Vous ne proposez plus ce produit sur votre carte.",
  // Lot 01 du panel : vente à emporter et commande d'avance.
  'caisse: heure de retrait invalide': "Cette heure de retrait n’est pas valable. Choisissez une heure d’aujourd’hui.",
  "caisse: le numero de retrait ne s'ecrit pas depuis l'ecran": 'Le numéro de retrait est attribué au premier envoi en cuisine.',
  "caisse: le retrait d'un ticket clos ne se modifie plus": "Ce ticket est clos. Vous ne pouvez plus en modifier le nom ni l’heure.",
  'caisse: un numero de retrait pose ne change plus': 'Le numéro de retrait ne change plus.',
  // Lot 09 du panel : formules à prix fixe.
  'caisse: connexion requise': 'Votre session a expiré. Reconnectez-vous.',
  'caisse: formule incomplete': 'Cette formule est incomplète. Choisissez un produit par étape.',
  'caisse: groupe de formule deja pris': 'Cette formule est déjà posée sur un autre ticket. Rouvrez la feuille et réessayez.',
  "caisse: le ticket n'est pas ouvert": "Ce ticket n’est plus ouvert.",
  'caisse: formule indisponible': "Cette formule n’est plus proposée. Rechargez la caisse.",
  'caisse: un produit par etape': 'Choisissez un produit par étape.',
  "caisse: produit hors de l'etape": "Ce produit ne fait plus partie de cette étape. Rechargez la caisse.",
  'caisse: produit indisponible': "Ce produit n’est plus en vente.",
  'caisse: produit en rupture': 'Ce produit est en rupture. Choisissez-en un autre.',
  'caisse: une formule se pose par sa fonction': 'Touchez la case de la formule pour l’ajouter en une fois.',
  "caisse: une ligne de formule se retire avec sa formule": 'Pour retirer une ligne de la formule, vous devez retirer la formule entière.',
  "caisse: la quantite d'une ligne de formule ne change pas": "La quantité d’une ligne de formule ne change pas.",
  'caisse: ticket fige, lignes comprises': 'Vous ne pouvez plus corriger ce ticket, car il est clos.',
  'caisse: ligne deja envoyee (retrait par la direction seulement)': 'Une ligne est déjà partie en cuisine. Pour retirer cette formule, adressez-vous à la direction.',
  'caisse: une formule porte de 1 a 6 etapes': 'Une formule compte de une à six étapes.',
  "caisse: le nom d'une etape compte de 1 a 30 caracteres": "Le nom d’une étape compte de 1 à 30 caractères.",
  "caisse: le mode d'une etape va de 1 a 9": "Le mode d’envoi d’une étape n’est pas valable.",
  'caisse: une etape propose de 1 a 40 produits': 'Une étape propose de 1 à 40 produits.',
  "caisse: produit d'etape illisible": "Un produit de l’étape est illisible. Cochez-le de nouveau.",
  'caisse: formule partagee entre deux tickets': 'Cette formule est répartie sur deux tickets. Réunissez les tickets avant de la retirer.',
  // Lot 12 du panel : disponibilité d'un produit (caisse_poser_disponibilite).
  'caisse: nombre de portions invalide': 'Le nombre de portions va de 1 à 999.',
  'caisse: etat de disponibilite inconnu': "Cet état n’existe pas. Rechargez la caisse.",
  // Lot 19 du panel : garde de la clé « pourboires » de caisse_reglages.
  'caisse: seuls le consultant et le patron changent la regle des pourboires': 'Pour modifier la règle de partage des pourboires, adressez-vous au patron ou au consultant.',
  // Lot 07 du panel : espèces gardées sans réseau, rejouées au retour.
  'caisse: hors ligne, especes seulement': "Sans connexion, votre appareil peut seulement conserver les encaissements en espèces.",
  'caisse: hors ligne, pas de ticket de test': "Un ticket de test ne s’encaisse pas hors ligne.",
};

// v9 : les refus qui parlent d'un terminal de paiement sont dits par
// messageTpe (un seul dictionnaire pour la base et l'Edge Function).
const REFUS_TERMINAL = /terminal|par carte|remboursement/;

function mapError(error, fallback) {
  if (!error) return null;
  console.error('[caisseService]', error);
  const brut = String(error.message || '');
  if (MESSAGES_RPC[brut]) return MESSAGES_RPC[brut];
  if (/^caisse: /.test(brut) && REFUS_TERMINAL.test(brut)) return messageTpe(brut);
  if (/^caisse: ticket \w+ fige$/.test(brut)) return 'Vous ne pouvez plus corriger ce ticket, car il est clos.';
  if (/^caisse: les paiements ne font pas le total/.test(brut)) return 'Le total des paiements ne correspond pas au montant du ticket. Rechargez le ticket, puis réessayez.';
  const portions = messagePortions(brut);
  if (portions) return portions;
  if (/^caisse: chaine d'integrite rompue/.test(brut)) return "La chaîne d’intégrité de la caisse est rompue. Prévenez le consultant avant d’encaisser.";
  const code = String(error.code || '');
  if (MESSAGES[code]) return MESSAGES[code];
  // Les gardes de la base (déclencheurs caisse_*) lèvent des messages en
  // français lisible : dits par messagesBase.js, ou tels quels s'ils sont neufs.
  if (/^caisse/.test(brut)) return phraseBase(brut) || error.message;
  return fallback || 'Nous avons rencontré un problème technique. Réessayez dans un instant.';
}

// Tickets ouverts de l'établissement, avec leurs lignes.
// v6 : un poste normal ne lit jamais un ticket de test, un poste en mode test
// ne lit que ceux-là. Le filtre est toujours posé (fermé par défaut).
export async function listTicketsOuverts(etablissementId, { test = false } = {}) {
  const { data, error } = await supabase
    .from('caisse_tickets')
    .select('*, caisse_lignes(*)')
    .eq('etablissement_id', etablissementId)
    .eq('statut', 'ouvert')
    .eq('test', Boolean(test))
    .order('created_at', { ascending: true });
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos tickets. Réessayez dans un instant.') };
  const tickets = (data || []).map((t) => ({
    ...t,
    lignes: [...(t.caisse_lignes || [])].sort((a, b) =>
      (a.suite - b.suite) || String(a.created_at).localeCompare(String(b.created_at))),
  }));
  return { data: tickets, error: null };
}

export async function creerTicket(etablissementId, tableId) {
  const { data, error } = await supabase
    .from('caisse_tickets')
    .insert({ etablissement_id: etablissementId, table_id: tableId || null })
    .select()
    .single();
  if (error) return { data: null, error: mapError(error) };
  return { data, error: null };
}

// ── Vente à emporter et commande d'avance (lot 01 du panel) ──
// Ouvre un ticket sans table au nom de qui retire la commande, avec l'heure
// promise et le mode à emporter. Une insertion directe, comme creerTicket :
// les policies de l'établissement s'appliquent, aucune colonne réservée n'est
// écrite. Idempotente au double toucher : la feuille tire ticketId à son
// ouverture ; si l'insertion rend 23505 (second toucher, réponse perdue), le
// ticket se relit par cet id et ne se rend que s'il est du même
// établissement, sans table et encore ouvert. Sinon : l'erreur ordinaire.
export async function creerVenteDirecte({ etablissementId, ticketId, nom = null, heure = null, aEmporter = false }) {
  const { data, error } = await supabase
    .from('caisse_tickets')
    .insert({
      id: ticketId,
      etablissement_id: etablissementId,
      table_id: null,
      retrait_nom: nom || null,
      retrait_heure: heure || null,
      a_emporter: Boolean(aEmporter),
    })
    .select()
    .single();
  if (!error) return { data, error: null };
  if (String(error.code || '') === '23505' && ticketId) {
    const relu = await supabase.from('caisse_tickets').select('*').eq('id', ticketId).maybeSingle();
    const t = relu.data;
    if (!relu.error && t && t.etablissement_id === etablissementId && !t.table_id && t.statut === 'ouvert') {
      return { data: t, error: null };
    }
    // nouvelId : l'identifiant est pris, la feuille en tire un neuf.
    return { data: null, error: "Nous n’avons pas pu ouvrir le ticket. Réessayez dans un instant.", nouvelId: true };
  }
  return { data: null, error: mapError(error) };
}

// ── Qui est à la table (v5, migration 20261110_caisse_v5) ──
// Ouvre le ticket d'une table au nom d'une réservation, d'un client de passage
// ou d'une fiche du fichier clients. UNE RPC : le rôle serveur n'écrit pas les
// réservations lui-même. Idempotente au double tap (le second appel rend le
// ticket du premier, deja_ouvert vrai). La vente directe reste creerTicket.
// qui = 'reservation' | 'passage' | 'compte'.
// v6, mode test : test = true, le nom du poste et sa clé (rendue par
// testEntrer, gardée sur l'appareil). La base ouvre alors un ticket de test,
// sans rien écrire dans les réservations ni dans le fichier clients ; la table
// devient facultative (vente directe d'essai). Si le poste n'est plus en mode
// test, le refus est signalé par modeTestInactif.
export async function ouvrirTicket({
  etablissementId, tableId = null, qui = null, reservationId = null, clientId = null, couverts = null,
  test = false, poste = null, posteCle = null,
}) {
  const { data, error } = await supabase.rpc('caisse_ouvrir_ticket', {
    p_etablissement_id: etablissementId,
    p_table_id: tableId,
    p_qui: qui,
    p_reservation_id: reservationId,
    p_client_id: clientId,
    p_couverts: couverts,
    ...(test ? { p_test: true, p_poste: poste, p_poste_cle: posteCle } : null),
  });
  if (error) {
    return {
      data: null,
      error: mapError(error, "Nous n’avons pas pu ouvrir la table. Réessayez dans un instant."),
      modeTestInactif: estRefusModeTest(error),
    };
  }
  return { data, error: null };
}

// ── Mode test (v6, migration 20261110_caisse_v6) ──
// Entrer : consultant, patron, resp_cuisine. La base rend alors la clé du
// poste (data.cle), une seule fois : l'appareil la garde, c'est elle qui
// prouve ensuite qu'il est bien le poste passé en mode test. Sortir :
// l'appareil qui tient la clé (toute personne qui a la caisse), ou un des
// trois rôles ; vider en sortant, ou vider seul : les trois mêmes rôles.
// Chaque geste laisse une ligne au journal du mode test.
export async function testEntrer(etablissementId, poste) {
  const { data, error } = await supabase.rpc('caisse_test_entrer', {
    p_etablissement_id: etablissementId, p_poste: poste,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu activer le mode test. Réessayez dans un instant.") };
  return { data, error: null };
}

export async function testSortir(etablissementId, poste, cle, vider = false) {
  const { data, error } = await supabase.rpc('caisse_test_sortir', {
    p_etablissement_id: etablissementId, p_poste: poste, p_cle: cle || null, p_vider: Boolean(vider),
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu quitter le mode test. Réessayez dans un instant.") };
  return { data, error: null };
}

// Supprime TOUS les tickets de test de la maison, pas seulement ceux de ce
// poste (lignes, paiements et bons de cuisine de test compris). Rend
// { tickets, montant }.
export async function viderTests(etablissementId, poste) {
  const { data, error } = await supabase.rpc('caisse_vider_tests', {
    p_etablissement_id: etablissementId, p_poste: poste,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu vider les tickets de test. Réessayez dans un instant.") };
  return { data, error: null };
}

// L'état du poste vu par la base : { actif, tickets }.
export async function testEtat(etablissementId, poste, cle) {
  const { data, error } = await supabase.rpc('caisse_test_etat', {
    p_etablissement_id: etablissementId, p_poste: poste, p_cle: cle || null,
  });
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu vérifier si le mode test est actif.') };
  return { data, error: null };
}

// ── Mode formation (migration 20261203_caisse_formation) ──
// Toute la maison en mode test, sans échéance, jusqu'au vrai démarrage : la
// base fait de chaque ticket un ticket de test et accepte la clé de formation
// sur tous les postes. Lecture : toute personne de la maison ; ouverture et
// fermeture : le consultant seul (la fermeture vide les tickets de test).
// Rend { depuis, par_nom }, ou null hors formation.
export async function lireFormation(etablissementId) {
  const { data, error } = await supabase
    .from('caisse_formation')
    .select('depuis, par_nom')
    .eq('etablissement_id', etablissementId)
    .maybeSingle();
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu charger la formation à la caisse.') };
  return { data: data || null, error: null };
}

export async function reglerFormation(etablissementId, actif) {
  const { data, error } = await supabase.rpc('caisse_formation_regler', {
    p_etablissement_id: etablissementId, p_actif: Boolean(actif),
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu configurer la formation. Réessayez dans un instant.") };
  return { data, error: null };
}

// Journal du mode test : lisible par consultant et patron (RLS), vide pour
// les autres rôles.
export async function listJournalTests(etablissementId, limite = 30) {
  const { data, error } = await supabase
    .from('caisse_tests_journal')
    .select('id, action, poste, auteur_nom, auteur_role, nombre, montant, detail, created_at')
    .eq('etablissement_id', etablissementId)
    .order('created_at', { ascending: false })
    .limit(limite);
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu ouvrir le journal du mode test.') };
  return { data: data || [], error: null };
}

// Correction d'une réservation par le service : rattachement du ticket, nom,
// couverts, statut vers 'arrive' ou 'no_show', ou vers 'parti' pour libérer la
// table (sans ticket, quand plus aucun ticket ouvert ne porte la réservation).
// Rien d'autre ne s'écrit par ce chemin, et chaque correction laisse une ligne
// au Journal d'activité. Sans ticket (bandeau du service) : ticketId absent.
export async function corrigerReservation({ etablissementId, reservationId, ticketId = null, nom = null, couverts = null, statut = null }) {
  const { data, error } = await supabase.rpc('caisse_corriger_reservation', {
    p_etablissement_id: etablissementId,
    p_reservation_id: reservationId,
    p_ticket_id: ticketId,
    p_nom: nom,
    p_couverts: couverts,
    p_statut: statut,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu enregistrer la correction. Réessayez dans un instant.") };
  return { data, error: null };
}

// Réservations des jours donnés (aujourd'hui, et la veille pour un service qui
// passe minuit), annulées exclues, avec les tables posées et ce que la salle
// doit savoir du client. Ni e-mail ni téléphone : la caisse ne les lit pas.
export async function listReservations(etablissementId, dates) {
  const { data, error } = await supabase
    .from('reservations')
    .select('id, nom, nb_couverts, heure_arrivee, date_service, service, statut, origine, client_id, groupe_evenement_id, notes_libres, reservation_tables(table_id), reservation_tags(type_tag, valeur), resa_clients(prenom, nom, allergies)')
    .eq('etablissement_id', etablissementId)
    .in('date_service', dates)
    .neq('statut', 'annule')
    .order('date_service', { ascending: true })
    .order('heure_arrivee', { ascending: true });
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos réservations. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

// Allergènes des fiches techniques de la maison : Map recette_id -> ids du
// référentiel. Fiches cachées et archivées comprises : un calcul de sécurité
// alimentaire n'en écarte aucune. Sert à l'alerte d'un plat commandé pour une
// table qui a signalé un allergène. Par pages : au-delà de 1000 fiches, une
// lecture d'un seul tenant en perdait sans le dire.
export async function listAllergenesFiches(etablissementId) {
  const { data, error } = await toutesLesPages((de, a) => supabase
    .from('recettes')
    .select('id, allergenes_ids')
    .eq('etablissement_id', etablissementId)
    .order('id')
    .range(de, a));
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu récupérer les allergènes indiqués sur les fiches.') };
  return { data: new Map((data || []).map((r) => [r.id, Array.isArray(r.allergenes_ids) ? r.allergenes_ids : []])), error: null };
}

// Fichier clients pour la recherche de la caisse : nom, prénom, allergies.
// Les coordonnées ne quittent pas la base. Tout le fichier, par pages : le
// serveur ne rend jamais plus de 1000 lignes, et un client au-delà manquait
// à la recherche sans le dire.
export async function listClients(etablissementId) {
  const { data, error } = await toutesLesPages((de, a) => supabase
    .from('resa_clients')
    .select('id, prenom, nom, allergies')
    .eq('etablissement_id', etablissementId)
    .eq('archive', false)
    .order('nom', { ascending: true })
    .order('id', { ascending: true })
    .range(de, a));
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu ouvrir votre fichier clients. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

// Tickets d'un client pour sa fiche : ceux rattachés à sa fiche, et ceux
// ouverts sur l'une de ses réservations (un ticket pris avant le rattachement
// de la fiche garde client_id à null). Tickets annulés exclus. Lecture
// ouverte à tout membre de l'établissement (policy caisse_tickets_select).
export async function listTicketsClient(clientId, reservationIds = []) {
  // Le filtre .or() de PostgREST est du texte : seuls des identifiants simples
  // y entrent (lettres, chiffres, tirets), jamais une chaîne saisie.
  const simple = (id) => /^[\w-]+$/.test(String(id));
  if (!simple(clientId)) return { data: [], error: null };
  const ids = (reservationIds || []).filter(simple);
  let requete = supabase
    .from('caisse_tickets')
    .select('id, statut, created_at, closed_at, couverts, table_id, reservation_id, salle_tables(nom), caisse_lignes(libelle, quantite, prix_unitaire)')
    .neq('statut', 'annule')
    // v6 : jamais un ticket de test sur une fiche client.
    .eq('test', false)
    .order('created_at', { ascending: false })
    .limit(200);
  requete = ids.length
    ? requete.or(`client_id.eq.${clientId},reservation_id.in.(${ids.join(',')})`)
    : requete.eq('client_id', clientId);
  const { data, error } = await requete;
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos tickets. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

export async function majTicket(id, partial) {
  const { data, error } = await supabase
    .from('caisse_tickets')
    .update(partial)
    .eq('id', id)
    .select()
    .single();
  if (error) return { data: null, error: mapError(error) };
  return { data, error: null };
}

// Suppression d'un ticket ouvert encore vide (table ouverte par erreur).
export async function supprimerTicket(id) {
  const { error } = await supabase.from('caisse_tickets').delete().eq('id', id);
  if (error) return { error: mapError(error) };
  return { error: null };
}

export async function ajouterLigne(ligne) {
  const { data, error } = await supabase
    .from('caisse_lignes')
    .insert({
      ticket_id: ligne.ticketId,
      plat_id: ligne.platId || null,
      libelle: ligne.libelle,
      quantite: ligne.quantite ?? 1,
      prix_unitaire: ligne.prixUnitaire ?? 0,
      suite: ligne.suite ?? 1,
      note: ligne.note || null,
      // Format de vente (Carte des boissons) : la base en lit le prix et le
      // libellé. Sans options, la colonne garde son défaut.
      ...(Array.isArray(ligne.options) && ligne.options.length ? { options: ligne.options } : {}),
    })
    .select()
    .single();
  if (error) return { data: null, error: mapError(error) };
  return { data, error: null };
}

export async function majLigne(id, partial) {
  const { data, error } = await supabase
    .from('caisse_lignes')
    .update(partial)
    .eq('id', id)
    .select()
    .single();
  if (error) return { data: null, error: mapError(error) };
  return { data, error: null };
}

export async function supprimerLigne(id) {
  const { error } = await supabase.from('caisse_lignes').delete().eq('id', id);
  if (error) return { error: mapError(error) };
  return { error: null };
}

// Derniers « sans ... » poses dans l'etablissement (rappel en chips de la
// fiche de ligne). Lu depuis les options des lignes recentes, aucun stockage
// double ; jamais bloquant : une erreur rend simplement une liste vide.
export async function listSansRecents(etablissementId, limite = 8) {
  const { data, error } = await supabase
    .from('caisse_lignes')
    .select('options, created_at, caisse_tickets!inner(etablissement_id, test)')
    .eq('caisse_tickets.etablissement_id', etablissementId)
    // v6 : les essais du mode test ne nourrissent pas les rappels de la maison.
    .eq('caisse_tickets.test', false)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) { console.warn('[caisseService] listSansRecents', error); return { data: [] }; }
  const vus = [];
  (data || []).forEach((r) => (Array.isArray(r.options) ? r.options : []).forEach((o) => {
    if (o && o.type === 'sans' && o.valeur && !vus.includes(o.valeur)) vus.push(o.valeur);
  }));
  return { data: vus.slice(0, limite) };
}

// Habillage des boutons produits (caisse_boutons, v3) : une ligne par plat.
// Lecture pour tout membre ; ecriture reservee en RLS a consultant, patron
// et resp_cuisine. Rend une table plat_id -> ligne.
export async function listBoutons(etablissementId) {
  const { data, error } = await supabase
    .from('caisse_boutons')
    .select('*')
    .eq('etablissement_id', etablissementId);
  if (error) { console.warn('[caisseService] listBoutons', error); return { data: {} }; }
  const parPlat = {};
  (data || []).forEach((b) => { parPlat[b.plat_id] = b; });
  return { data: parPlat };
}

// Habillage vide (ni nom court, ni couleur, ni picto) : les trois colonnes
// repassent a null. La ligne reste : depuis la v4 elle porte aussi la
// categorie et le rang du produit, qu'un habillage vide ne doit pas emporter.
// L'upsert ne nomme que les colonnes d'habillage : categorie_id et ordre ne
// sont jamais touches ici.
// photoUrl (21.11.2026) : null = photo de la fiche, '' = sans photo, sinon
// l'adresse publique rendue par upload-recette-photo. Absent de l'appel : la
// colonne n'est pas nommée, la photo en place reste.
export async function upsertBouton({ etablissementId, platId, nomCourt, couleur, picto, photoUrl }) {
  const { error } = await supabase
    .from('caisse_boutons')
    .upsert({
      etablissement_id: etablissementId,
      plat_id: platId,
      nom_court: nomCourt || null,
      couleur: couleur || null,
      picto: picto || null,
      ...(photoUrl !== undefined ? { photo_url: photoUrl } : null),
    }, { onConflict: 'plat_id' });
  if (error) return { error: mapError(error, "Nous n’avons pas pu enregistrer l’habillage.") };
  return { error: null };
}

// Rupture d'un produit (lot L2) : la RPC caisse_poser_rupture n'écrit que
// caisse_boutons.rupture_le (le jour de Zurich, pris côté serveur, ou null
// pour remettre en vente ; règle de lecture dans modules/caisse/rupture.js).
// Consultant, patron, resp_cuisine et serveur (décision de Jérémy du
// 22.11.2026) ; l'habillage reste aux trois premiers par la RLS. Rend le jour
// posé, ou null.
export async function poserRupture({ etablissementId, platId, mettre }) {
  const { data, error } = await supabase.rpc('caisse_poser_rupture', {
    p_etablissement_id: etablissementId, p_plat_id: platId, p_rupture: Boolean(mettre),
  });
  if (error) return { error: mapError(error, mettre ? "Nous n’avons pas pu enregistrer la rupture." : "Nous n’avons pas pu remettre en vente le produit.") };
  return { error: null, data: data ?? null };
}

// Lot 12 : pose l'un des quatre états d'un produit (RPC caisse_poser_disponibilite) :
// 'en_vente', 'rupture_jour', 'epuise' ou 'portions' (portions de 1 à 999).
// Le jour de Zurich est pris par la base. Mêmes rôles que poserRupture.
export async function poserDisponibilite({ etablissementId, platId, etat, portions = null }) {
  const { data, error } = await supabase.rpc('caisse_poser_disponibilite', {
    p_etablissement_id: etablissementId, p_plat_id: platId, p_etat: etat,
    p_portions: etat === 'portions' ? Number(portions) : null,
  });
  if (error) return { error: mapError(error, "Nous n’avons pas pu enregistrer la disponibilité.") };
  return { error: null, data: data ?? null };
}

// ── Catégories de caisse (caisse_categories, v4) ──
// Lecture pour tout membre ; écriture réservée en RLS à consultant, patron et
// resp_cuisine. Une lecture en échec rend error (jamais une liste vide) :
// l'écran garde alors les dernières catégories connues.
export async function listCategories(etablissementId) {
  const { data, error } = await supabase
    .from('caisse_categories')
    .select('*')
    .eq('etablissement_id', etablissementId)
    .order('ordre', { ascending: true });
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos catégories. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

// Crée une ou plusieurs catégories (la première écriture d'une maison pose
// d'un coup les catégories par défaut du code). Rend les lignes créées.
export async function creerCategories(etablissementId, categories) {
  const lignes = (categories || []).map((c) => ({
    etablissement_id: etablissementId,
    nom: String(c.nom || '').trim(),
    ordre: c.ordre ?? 0,
    couleur: c.couleur || null,
    picto: c.picto || null,
  }));
  const { data, error } = await supabase.from('caisse_categories').insert(lignes).select();
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu créer la catégorie.") };
  return { data: data || [], error: null };
}

// Une écriture qui n'atteint aucune ligne (RLS) n'est pas un succès : sans
// ligne rendue, le droit manque.
export async function majCategorie(id, partial) {
  const { data, error } = await supabase.from('caisse_categories').update(partial).eq('id', id).select();
  if (error) return { error: mapError(error, "Nous n’avons pas pu modifier la catégorie.") };
  if (!data?.length) return { error: MESSAGES['42501'] };
  return { error: null };
}

export async function supprimerCategorie(id) {
  const { data, error } = await supabase.from('caisse_categories').delete().eq('id', id).select();
  if (error) return { error: mapError(error, "Nous n’avons pas pu supprimer la catégorie.") };
  if (!data?.length) return { error: MESSAGES['42501'] };
  return { error: null };
}

// Nouvel ordre des catégories : ids dans l'ordre voulu, un rang par ligne.
export async function ordonnerCategories(ids) {
  const resultats = await Promise.all((ids || []).map((id, i) =>
    supabase.from('caisse_categories').update({ ordre: i }).eq('id', id).select('id')));
  const rate = resultats.find((r) => r.error || !r.data?.length);
  if (rate) return { error: rate.error ? mapError(rate.error, "Nous n’avons pas pu enregistrer l’ordre.") : MESSAGES['42501'] };
  return { error: null };
}

// Range des produits dans une catégorie (ou les en retire : categorieId null).
// Une ligne caisse_boutons par plat ; l'upsert ne nomme que categorie_id, donc
// l'habillage et le rang déjà posés restent.
export async function rangerProduits(etablissementId, platIds, categorieId) {
  const lignes = (platIds || []).map((platId) => ({
    etablissement_id: etablissementId, plat_id: platId, categorie_id: categorieId || null,
  }));
  if (!lignes.length) return { error: null };
  const { data, error } = await supabase.from('caisse_boutons').upsert(lignes, { onConflict: 'plat_id' }).select('plat_id');
  if (error) return { error: mapError(error, "Nous n’avons pas pu enregistrer le rangement.") };
  if ((data || []).length !== lignes.length) return { error: MESSAGES['42501'] };
  return { error: null };
}

// Ordre des produits dans leur catégorie : ids de plats dans l'ordre voulu.
export async function ordonnerProduits(etablissementId, platIds) {
  const lignes = (platIds || []).map((platId, i) => ({
    etablissement_id: etablissementId, plat_id: platId, ordre: i,
  }));
  if (!lignes.length) return { error: null };
  const { data, error } = await supabase.from('caisse_boutons').upsert(lignes, { onConflict: 'plat_id' }).select('plat_id');
  if (error) return { error: mapError(error, "Nous n’avons pas pu enregistrer l’ordre.") };
  if ((data || []).length !== lignes.length) return { error: MESSAGES['42501'] };
  return { error: null };
}

// ── Réglages de la caisse (caisse_reglages, v4) ──
// Rend la config telle qu'en base ({} sans ligne) ; la fusion sur les défauts
// se fait dans modules/caisse/reglages.js.
export async function getReglages(etablissementId) {
  const { data, error } = await supabase
    .from('caisse_reglages')
    .select('config')
    .eq('etablissement_id', etablissementId)
    .maybeSingle();
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos réglages. Réessayez dans un instant.') };
  return { data: data?.config || {}, error: null };
}

export async function saveReglages(etablissementId, config) {
  const { data, error } = await supabase
    .from('caisse_reglages')
    .upsert({ etablissement_id: etablissementId, config }, { onConflict: 'etablissement_id' })
    .select('etablissement_id');
  if (error) return { error: mapError(error, "Nous n’avons pas pu enregistrer les réglages.") };
  if (!data?.length) return { error: MESSAGES['42501'] };
  return { error: null };
}

// ── Formules à prix fixe (lot 09 du panel, migration 20261125_panel_lot09) ──
// Lecture des formules de la maison, archivées comprises (les réglages les
// listent à part), rangées par date de création.
export async function listFormules(etablissementId) {
  const { data, error } = await supabase
    .from('caisse_formules')
    .select('*')
    .eq('etablissement_id', etablissementId)
    .order('created_at', { ascending: true });
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos formules. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

// Insertion (sans id) ou mise à jour (avec id). L'écran n'envoie que nom,
// prix, étapes, actif et archivee, plus l'établissement à la création :
// l'auteur et les dates sont posés par la base. Une écriture que la RLS
// refuse rend zéro ligne : on la dit comme un refus.
export async function enregistrerFormule(formule) {
  const corps = {
    nom: formule.nom,
    prix: formule.prix,
    etapes: formule.etapes,
    actif: formule.actif !== false,
    archivee: formule.archivee === true,
  };
  const requete = formule.id
    ? supabase.from('caisse_formules').update(corps).eq('id', formule.id)
    : supabase.from('caisse_formules').insert({ ...corps, etablissement_id: formule.etablissementId });
  const { data, error } = await requete.select('*');
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu enregistrer la formule.") };
  if (!data?.length) return { data: null, error: MESSAGES['42501'] };
  return { data: data[0], error: null };
}

export async function archiverFormule(id) {
  const { data, error } = await supabase
    .from('caisse_formules')
    .update({ archivee: true })
    .eq('id', id)
    .select('id');
  if (error) return { error: mapError(error, "Nous n’avons pas pu archiver la formule.") };
  if (!data?.length) return { error: MESSAGES['42501'] };
  return { error: null };
}

// Pose d'une formule : UNE RPC. L'écran n'envoie que des identifiants ; la
// base répartit le prix et pose une ligne par étape. Idempotente par groupe :
// un double toucher ne pose qu'une formule. Rend { groupe, lignes, total }.
export async function poserFormule({ ticketId, formuleId, choix, groupe }) {
  const { data, error } = await supabase.rpc('caisse_poser_formule', {
    p_ticket_id: ticketId, p_formule_id: formuleId, p_choix: choix, p_groupe: groupe,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu ajouter la formule. Réessayez dans un instant.") };
  return { data, error: null };
}

// Retrait de toutes les lignes d'une formule. Rend le nombre retiré (0 au
// second appel).
export async function retirerFormule({ ticketId, groupe }) {
  const { data, error } = await supabase.rpc('caisse_retirer_formule', {
    p_ticket_id: ticketId, p_groupe: groupe,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu retirer la formule. Réessayez dans un instant.") };
  return { data, error: null };
}

// Envoi du bon : UNE RPC, idempotente au double tap (le second appel trouve
// zéro ligne en attente et ne crée aucun bon). Rend { bon_id, lignes }.
export async function envoyerBon(ticketId, suite) {
  const { data, error } = await supabase.rpc('caisse_envoyer_bon', {
    p_ticket_id: ticketId,
    p_suite: suite,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu envoyer le bon. Réessayez dans un instant.") };
  return { data, error: null };
}

// Réclamer une suite (v6) : UNE RPC, même garde et même idempotence que
// l'envoi. Les plats annoncés en cuisine au premier envoi y sont libérés (pas
// recréés), ceux ajoutés depuis y partent. Rend { bon_id, lignes, annonces }.
export async function reclamerSuite(ticketId, suite) {
  const { data, error } = await supabase.rpc('caisse_reclamer_suite', {
    p_ticket_id: ticketId,
    p_suite: suite,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu réclamer la suite. Réessayez dans un instant.") };
  return { data, error: null };
}

// Fait passer les lignes en attente d'une suite à la suivante (« À suivre »).
export async function passerSuiteSuivante(ticketId, suite) {
  const { error } = await supabase
    .from('caisse_lignes')
    .update({ suite: Math.min(9, suite + 1) })
    .eq('ticket_id', ticketId)
    .eq('suite', suite)
    .eq('statut', 'en_attente');
  if (error) return { error: mapError(error) };
  return { error: null };
}

// Suite et ordre de saisie des lignes dont le KDS affiche les plats (clé
// « caisse:<id de ligne> »). Le KDS ne sait d'un plat que « tenu ou non » :
// c'est la ligne qui dit s'il est « À suivre » ou « À suivre 2 ». Lecture
// seule, par paquets (la liste part dans l'URL). Rend une Map
// id -> { suite, ordre }, ou { data: null, error } : jamais une Map vide en
// cas d'échec, l'écran garde alors ce qu'il savait.
export async function listSuitesLignes(ligneIds) {
  const ids = [...new Set(ligneIds || [])].filter(Boolean);
  const lignes = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const { data, error } = await supabase
      .from('caisse_lignes')
      .select('id, suite, created_at, plat_id')
      .in('id', ids.slice(i, i + 80));
    if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher les suites. Réessayez dans un instant.') };
    (data || []).forEach((l) => lignes.set(l.id, { suite: Number(l.suite) || 1, ordre: l.created_at || '', platId: l.plat_id || null }));
  }
  return { data: lignes, error: null };
}

// Allergies et régimes des tables qui ont un bon au passe (KDS) : ceux de la
// réservation du ticket (étiquettes, note) et de la fiche client. Rend une Map
// id de ticket -> { allergies, regimes }, ou { data: null, error } : jamais une
// Map vide en cas d'échec, « pas lu » n'est pas « aucune allergie ».
export async function listSignalementsTickets(ticketIds) {
  const ids = [...new Set(ticketIds || [])].filter(Boolean);
  const tickets = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const { data, error } = await supabase
      .from('caisse_tickets')
      .select('id, resa_clients(allergies), reservations(id, origine, groupe_evenement_id, notes_libres, reservation_tags(type_tag, valeur), resa_clients(allergies))')
      .in('id', ids.slice(i, i + 80));
    if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher les allergies signalées à vos tables. Réessayez dans un instant.') };
    (data || []).forEach((t) => tickets.set(t.id, signalementsDe(t)));
  }
  return { data: tickets, error: null };
}

// Catégorie de carte (plats.categorie) de quelques plats, pour ranger leurs
// lignes au poste de cuisine comme la grille de la caisse les range (KDS,
// lot L4). Rend Map id de plat -> catégorie (null si le plat n'en a pas).
export async function listCategoriesPlats(platIds) {
  const ids = [...new Set(platIds || [])].filter(Boolean);
  const plats = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const { data, error } = await supabase
      .from('plats')
      .select('id, categorie')
      .in('id', ids.slice(i, i + 80));
    if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos plats. Réessayez dans un instant.') };
    (data || []).forEach((p) => plats.set(p.id, p.categorie || null));
  }
  return { data: plats, error: null };
}

// (v7) L'ancien encaissement en deux écritures (paiement inséré, puis statut)
// n'est plus appelé par cet écran : la base l'accepte encore pour les postes
// restés sur l'ancienne version, et le scelle de la même façon.

// ── Caisse v7 (migration 20261110_caisse_v7) ──
// Encaissement : UNE RPC, une transaction. La base contrôle les paiements,
// calcule l'arrondi des espèces et le rendu, fige le taux de chaque ligne,
// pose le numéro du ticket sous verrou et son empreinte. Rend
// { numero, annee, total, rendu, arrondi, pourboire, test }.
//   paiements : [{ moyen, libelle, montant, recu, pourboire, tpe }]
//     tpe : v9, l'identifiant de la transaction de terminal qui justifie un
//     paiement par carte « terminal relié » (absent pour une carte saisie à
//     la main). La base refuse un lien sans transaction approuvée du même
//     ticket et du même montant.
//   aEmporter : null = ce que porte déjà le ticket.
export async function encaisserTicket(ticketId, paiements, aEmporter = null) {
  const { data, error } = await supabase.rpc('caisse_encaisser', {
    p_ticket_id: ticketId,
    p_paiements: (paiements || []).map((p) => ({
      moyen: p.moyen,
      libelle: p.libelle || null,
      montant: p.montant,
      recu: p.recu == null || p.recu === '' ? null : p.recu,
      pourboire: p.pourboire || 0,
      ...(p.tpe ? { tpe: p.tpe } : null),
      ...(p.bonCadeau ? { bon_cadeau: p.bonCadeau } : null),
    })),
    p_a_emporter: aEmporter,
  });
  // reseau : l'appel n'a pas atteint la base (pas de code). L'écran passe
  // alors en « sans réseau » (lot 07) ; rien n'est mis en file sans un geste.
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu encaisser ce ticket. Vérifiez le paiement avant de réessayer."), reseau: isNetworkError(error) };
  return { data, error: null };
}

// Rejeu d'une vente en espèces gardée sans réseau (lot 07 du panel). La RPC
// appelle caisse_encaisser telle quelle et journalise le rejeu ; elle est
// idempotente par clientUuid. Rend l'erreur BRUTE (code compris) : le rejeu
// (caisseSync) doit distinguer le réseau d'un refus de la caisse.
//   data : { statut: 'rejoue' | 'deja_encaisse' | 'refuse', numero, annee,
//            motif, doublon, ... }
export async function encaisserHorsLigne({ clientUuid, etablissementId, ticketId, paiements, aEmporter, gesteAt, poste }) {
  try {
    const { data, error } = await supabase.rpc('caisse_encaisser_hors_ligne', {
      p_client_uuid: clientUuid,
      p_etablissement_id: etablissementId,
      p_ticket_id: ticketId,
      p_paiements: (paiements || []).map((p) => ({
        moyen: p.moyen,
        libelle: p.libelle || null,
        montant: p.montant,
        recu: p.recu == null || p.recu === '' ? null : p.recu,
        pourboire: p.pourboire || 0,
      })),
      p_a_emporter: Boolean(aEmporter),
      p_geste_at: gesteAt,
      p_poste: poste || null,
    });
    return { data: error ? null : data, error: error || null };
  } catch (err) {
    // fetch qui lève au lieu de rendre une erreur : réseau, sans code.
    return { data: null, error: { message: String(err?.message || err), code: '' } };
  }
}

// Le motif d'un refus de la base, dit en clair (carte des ventes en attente).
export function messageRefus(motif) {
  const brut = String(motif || '');
  if (MESSAGES_RPC[brut]) return MESSAGES_RPC[brut];
  if (/^caisse: ticket \w+ fige$/.test(brut)) return 'Vous ne pouvez plus corriger ce ticket, car il est clos.';
  if (/^caisse: les paiements ne font pas le total/.test(brut)) return 'Les paiements ne font pas le total du ticket.';
  if (/^caisse: /.test(brut) && REFUS_TERMINAL.test(brut)) return messageTpe(brut);
  return phraseBase(brut) || brut.replace(/^caisse: /, '') || 'La caisse a refusé la vente. Vérifiez le ticket avant de poursuivre.';
}

// Remise ou offert, avec motif (consultant, patron, resp_cuisine).
//   genre : 'pourcent' | 'montant' | 'offert' | 'retirer' ; ligneId null = tout le ticket.
export async function remise({ ticketId, ligneId = null, genre, valeur = null, motif = null }) {
  const { data, error } = await supabase.rpc('caisse_remise', {
    p_ticket_id: ticketId, p_ligne_id: ligneId, p_genre: genre, p_valeur: valeur, p_motif: motif,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu appliquer la remise. Réessayez dans un instant.") };
  return { data, error: null };
}

// Annulation tracée d'un ticket encaissé (consultant, patron), motif obligatoire.
export async function annulerTicket(ticketId, motif) {
  const { data, error } = await supabase.rpc('caisse_annuler_ticket', { p_ticket_id: ticketId, p_motif: motif });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu annuler le ticket. Réessayez dans un instant.") };
  return { data, error: null };
}

// Où en est la caisse (consultant, patron, resp_cuisine) :
// { jour, cloture, tickets_du_jour, a_cloturer: [{ jour, tickets }], ouverts }.
export async function journee(etablissementId) {
  const { data, error } = await supabase.rpc('caisse_journee', { p_etablissement_id: etablissementId });
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu vérifier l’état de votre caisse.') };
  return { data, error: null };
}

// Clôture du jour : fige les totaux, le comptage et l'écart. Rend la clôture.
export async function cloturerJour({ etablissementId, jour, especesComptees, fondCaisse = 0, motif = null }) {
  const { data, error } = await supabase.rpc('caisse_cloturer_jour', {
    p_etablissement_id: etablissementId, p_jour: jour, p_especes_comptees: especesComptees,
    p_fond_caisse: fondCaisse, p_motif: motif,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu enregistrer la clôture. Réessayez dans un instant.") };
  return { data, error: null };
}

export async function listClotures(etablissementId, limite = 31) {
  const { data, error } = await supabase
    .from('caisse_clotures')
    .select('*')
    .eq('etablissement_id', etablissementId)
    .order('numero', { ascending: false })
    .limit(limite);
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher vos clôtures. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

// Contrôle de la chaîne d'intégrité : { ok, maillons, tickets, annulations,
// clotures, defauts }. La base contrôle par tranches (rang_suivant) : on
// enchaîne jusqu'au bout, les défauts s'additionnent.
export async function verifierChaine(etablissementId) {
  let depuis = 1;
  const defauts = [];
  for (let tour = 0; tour < 200; tour += 1) {
    const { data, error } = await supabase.rpc('caisse_verifier_chaine', {
      p_etablissement_id: etablissementId, p_depuis: depuis,
    });
    if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu lancer le contrôle. Réessayez dans un instant.") };
    defauts.push(...(data?.defauts || []));
    if (data?.complet !== false || !data?.rang_suivant) {
      return { data: { ...data, defauts: defauts.slice(0, 20), ok: defauts.length === 0 }, error: null };
    }
    depuis = data.rang_suivant;
  }
  return { data: null, error: 'Le contrôle est trop long. Réessayez plus tard.' };
}

// Historique : les tickets numérotés (encaissés, annulés depuis compris) d'un
// jour d'exploitation, ou d'un numéro. Jamais un ticket de test.
const COLONNES_HISTORIQUE = 'id, numero, annee, statut, total_ttc, closed_at, jour_exploitation, service, a_emporter, couverts, table_id, annule_motif, annule_at, salle_tables(nom)';
export async function listTicketsHistorique(etablissementId, { jour = null, numero = null } = {}) {
  let requete = supabase
    .from('caisse_tickets')
    .select(COLONNES_HISTORIQUE)
    .eq('etablissement_id', etablissementId)
    .eq('test', false)
    .not('numero', 'is', null)
    .order('annee', { ascending: false })
    .order('numero', { ascending: false })
    .limit(300);
  if (numero != null) requete = requete.eq('numero', numero);
  else if (jour) requete = requete.eq('jour_exploitation', jour);
  const { data, error } = await requete;
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu ouvrir votre historique. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

// Un ticket avec ses lignes et ses paiements, pour la quittance.
export async function getTicketComplet(id) {
  const { data, error } = await supabase
    .from('caisse_tickets')
    .select('*, caisse_lignes(*), caisse_paiements(*), salle_tables(nom)')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return { data: null, error: mapError(error || { message: 'caisse: ticket introuvable' }, 'Nous n’avons pas pu afficher ce ticket. Réessayez dans un instant.') };
  const tri = (a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id));
  // v9 : un paiement « terminal relié » porte sa transaction (marque, quatre
  // derniers chiffres, autorisation, remboursement). Lue seulement si le
  // ticket en a une ; une lecture en échec fait échouer le ticket, pour ne
  // jamais montrer une carte reliée comme une carte saisie à la main.
  let transactions = [];
  if ((data.caisse_paiements || []).some((p) => p.tpe_transaction_id)) {
    const lu = await listTransactionsTicket(id);
    if (lu.error) return { data: null, error: lu.error };
    transactions = lu.data;
  }
  return {
    data: {
      ...data,
      lignes: [...(data.caisse_lignes || [])].sort(tri),
      paiements: [...(data.caisse_paiements || [])].sort(tri).map((p) => (p.tpe_transaction_id
        ? { ...p, transaction: transactions.find((t) => t.id === p.tpe_transaction_id) || null }
        : p)),
      tableNom: data.salle_tables?.nom || null,
    },
    error: null,
  };
}

// Taux de TVA d'une catégorie de caisse et droit au taux réduit à l'emporter.
export async function majTvaCategorie(id, { tauxTva, emporterReduit }) {
  const partial = {};
  if (tauxTva != null) partial.taux_tva = tauxTva;
  if (emporterReduit != null) partial.emporter_reduit = emporterReduit;
  return majCategorie(id, partial);
}

// Fusion : les lignes du ticket source rejoignent le ticket cible, puis le
// ticket source (vide) est supprimé. Les deux doivent être ouverts (garde en
// base). Si la suppression échoue, la fusion des lignes reste valable : le
// ticket source vide se supprime depuis la liste des tickets.
export async function fusionnerTickets(sourceId, cibleId) {
  const { error: e1 } = await supabase
    .from('caisse_lignes')
    .update({ ticket_id: cibleId })
    .eq('ticket_id', sourceId);
  if (e1) return { error: mapError(e1, 'Nous n’avons pas pu réunir les tickets. Réessayez dans un instant.') };
  const { error: e2 } = await supabase.from('caisse_tickets').delete().eq('id', sourceId);
  if (e2) return { error: mapError(e2, 'Les lignes ont été regroupées. Il vous reste à supprimer l’ancien ticket manuellement.') };
  return { error: null };
}

// v8 : les données des rapports pour une fenêtre de 62 jours au plus (RPC
// caisse_rapport_donnees). La base ne rend que de vrais tickets numérotés, et
// ce que le rôle peut lire : tout pour consultant et patron, les tickets et
// leurs lignes pour le responsable de cuisine, un refus pour les autres.
export async function rapportDonnees(etablissementId, debut, fin) {
  const { data, error } = await supabase.rpc('caisse_rapport_donnees', {
    p_etablissement_id: etablissementId, p_debut: debut, p_fin: fin,
  });
  if (error) {
    const message = String(error.message || '') === 'caisse: periode de rapport invalide'
      ? 'Vérifiez les dates du rapport.'
      : mapError(error, 'Nous n’avons pas pu ouvrir votre rapport. Réessayez dans un instant.');
    return { data: null, error: message };
  }
  return { data, error: null };
}

// La clôture du jour (pas une complémentaire) d'un jour d'exploitation, ou
// null : numéro et net figé. Lue par la Comptabilité (Chiffre du jour). Un
// rôle qui ne lit pas les clôtures reçoit null, comme un jour sans clôture.
export async function clotureDuJour(etablissementId, jour) {
  const { data, error } = await supabase
    .from('caisse_clotures')
    .select('numero, jour_exploitation, totaux')
    .eq('etablissement_id', etablissementId)
    .eq('jour_exploitation', jour)
    .is('complement_de', null)
    .maybeSingle();
  if (error || !data) return { data: null, error: error ? mapError(error, 'Nous n’avons pas pu lire cette clôture.') : null };
  return { data: { numero: data.numero, jour: data.jour_exploitation, netTtc: Number(data.totaux?.net?.ttc ?? 0) }, error: null };
}
