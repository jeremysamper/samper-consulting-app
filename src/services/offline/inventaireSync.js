// ─────────────────────────────────────────────────────────────
// Saisie d'inventaire hors-ligne : mise en file et rejeu.
//
// On compte les marchandises là où elles sont (chambre froide, cave, réserve
// au sous-sol), c'est-à-dire précisément là où il n'y a pas de réseau. Une
// quantité comptée ne doit donc jamais être perdue ni bloquée : elle est
// horodatée au moment du geste, stockée dans IndexedDB, puis rejouée au retour
// du réseau via la RPC inventaire_saisir_stock, idempotente par client_uuid.
//
// Le MÊME chemin sert en ligne et hors-ligne. La RPC fusionne une seule ligne
// dans l'état serveur au lieu de réécrire l'inventaire entier : deux personnes
// qui comptent le même inventaire chacune de leur côté ne s'écrasent plus, et
// une tablette restée deux heures hors-ligne ne supprime pas au réveil les
// produits ajoutés entre-temps.
//
// Conflit : le comptage le plus RÉCENT gagne, jamais le dernier synchronisé
// (arbitrage serveur sur `compteLe`, l'heure du geste). Une saisie périmée
// ressort en statut 'stale' et quitte la file sans rien écraser.
//
// Geste refusé au rejeu (P0-B-24, étape 4, décisions D-24-5 et D-24C-7) : un
// 'stale' ou un 'not_applied' quitte la file, la personne en est avertie par
// une phrase simple, l'écran Inventaire est relu (la quantité refusée quitte
// l'écran) et le geste est gardé dans la liste à régulariser de l'appareil
// (inventaireRegularisation.js). Même sort pour une saisie qu'une erreur
// métier refuse dix fois, et pour un élément sans auteur, qui n'est plus
// jamais rejoué sous la session présente.
//
// Déclencheurs de rejeu : événement `online`, démarrage de l'app, nouvelle
// mise en file, retry périodique tant que la file n'est pas vide.
// ─────────────────────────────────────────────────────────────

import { supabase } from '../supabase.js';
import { notify } from '../../components/toast/index.js';
import { cleSaisie, inventaireQueue } from './inventaireQueue.js';
import { generateUuid, isNetworkError, withTimeout } from './offlineNet.js';
import { ajouterRegularisation, annonceRejeu, elementDepuisFile } from './inventaireRegularisation.js';

// Une annonce de refus reste plus longtemps qu'un message ordinaire : elle
// arrive au retour du réseau, souvent loin de l'écran où le geste a été fait.
const DUREE_ANNONCE_MS = 12000;

const RETRY_DELAY_MS = 60 * 1000;
// Une saisie refusée par une erreur métier répétée finit par être abandonnée
// pour ne pas bloquer la file. Les erreurs RÉSEAU ne comptent jamais comme
// tentative : une quantité en attente de réseau est éternelle.
const MAX_BUSINESS_ATTEMPTS = 10;

// La RPC n'est pas encore déployée sur cette base, ou le JWT est en cours de
// rafraîchissement : la file reste intacte et on retentera.
const CODES_RETENTABLES = new Set(['PGRST202', 'PGRST301']);

const listeners = new Set();
const rejeuListeners = new Set();
let pendingCount = 0;
let syncing = false;
let retryTimer = null;
let started = false;

function emit() {
  listeners.forEach((listener) => {
    try { listener(pendingCount); } catch { /* listener défaillant : ignoré */ }
  });
}

async function refreshPendingCount() {
  try {
    pendingCount = await inventaireQueue.count();
  } catch {
    pendingCount = 0;
  }
  emit();
  scheduleRetry();
}

function scheduleRetry() {
  if (pendingCount > 0 && !retryTimer) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      syncPendingSaisies();
    }, RETRY_DELAY_MS);
  }
}

// `zone` : saisie d'une zone d'un produit rangé dans plusieurs zones (RPC
// inventaire_saisir_stock_zone, migration 20261106).
function appelRpc({ type, inventaireId, ligneId, zone, stockReel, compteLe, clientUuid, operation, valeurs, faitLe }) {
  // Modification d'un produit (ajout, nom, zones, annulation, suppression) :
  // RPC inventaire_modifier_ligne, migration 20261106b.
  if (type === 'modif') {
    return supabase.rpc('inventaire_modifier_ligne', {
      p_inventaire_id: inventaireId,
      p_ligne_id: ligneId,
      p_operation: operation,
      p_valeurs: valeurs || {},
      p_fait_le: faitLe,
      p_client_uuid: clientUuid,
    });
  }
  if (zone) {
    return supabase.rpc('inventaire_saisir_stock_zone', {
      p_inventaire_id: inventaireId,
      p_ligne_id: ligneId,
      p_zone: zone,
      p_stock_reel: stockReel,
      p_compte_le: compteLe,
      p_client_uuid: clientUuid,
    });
  }
  return supabase.rpc('inventaire_saisir_stock', {
    p_inventaire_id: inventaireId,
    p_ligne_id: ligneId,
    p_stock_reel: stockReel,
    p_compte_le: compteLe,
    p_client_uuid: clientUuid,
  });
}

// Met une quantité en file, horodatée MAINTENANT. Recompter le même produit
// avant la synchronisation remplace la saisie en attente (clé = inventaire +
// ligne) : seule la dernière quantité comptée a un sens.
export async function queueSaisie({ inventaireId, ligneId, zone = '', stockReel, produit, unite, userId, etablissementId }) {
  const item = {
    cle: cleSaisie(inventaireId, ligneId, zone),
    clientUuid: generateUuid(),
    inventaireId,
    ligneId,
    ...(zone ? { zone } : {}),
    produit: produit || '',
    unite: unite || '',
    stockReel,
    compteLe: new Date().toISOString(),
    userId: userId || null,
    etablissementId: etablissementId || null,
    createdAt: Date.now(),
    attempts: 0,
  };
  await inventaireQueue.put(item);
  await refreshPendingCount();
  return item;
}

// Rejoue la file en FIFO. S'arrête au premier échec réseau (on retentera).
// Retire l'élément sur tout statut renvoyé par la RPC ('applied', 'duplicate',
// 'stale', 'not_applied') : le garder en file ne ferait que le rejouer sans
// fin. La base journalise chaque geste qu'elle a jugé, refus compris, avec son
// motif ; une erreur levée avant le jugement (quantité invalide) n'y laisse
// rien. Un geste refusé n'est donc pas perdu en silence : il est annoncé et
// gardé dans la liste à régulariser de l'appareil.
export async function syncPendingSaisies() {
  if (syncing) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  syncing = true;
  const gardes = [];
  try {
    const { data } = await supabase.auth.getSession();
    const sessionUserId = data?.session?.user?.id || null;
    if (!sessionUserId) return;

    const file = await inventaireQueue.list();

    // Élément sans auteur (ancien bundle, profil pas encore chargé au moment du
    // geste) : jamais rejoué sous la session présente, qui n'est peut-être pas
    // celle de la personne qui a compté (réserve R3). Il quitte la file pour la
    // liste à régulariser, où il se voit et se recompte.
    for (const item of file.filter((x) => !x.userId)) {
      if (await inventaireQueue.removeIfUnchanged(item.cle, item.clientUuid)) {
        gardes.push(elementDepuisFile(item, 'sans_identite'));
      }
    }

    const items = file
      .filter((item) => item.userId && item.userId === sessionUserId)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    for (const item of items) {
      const { data: reponse, error } = await appelRpc(item);

      if (!error) {
        // removeIfUnchanged : si le produit a été recompté pendant l'envoi, la
        // nouvelle quantité reste en file au lieu d'être perdue ; elle sera
        // jugée à son tour, et l'ancienne, remplacée, n'est pas à régulariser.
        const retire = await inventaireQueue.removeIfUnchanged(item.cle, item.clientUuid);
        const statut = reponse?.status || 'applied';
        if (retire && (statut === 'stale' || statut === 'not_applied')) {
          gardes.push(elementDepuisFile(item, statut === 'stale' ? 'stale' : (reponse?.raison || 'inconnu')));
        }
        continue;
      }

      if (isNetworkError(error) || CODES_RETENTABLES.has(error.code)) break;

      const attempts = (item.attempts || 0) + 1;
      if (attempts >= MAX_BUSINESS_ATTEMPTS) {
        console.error('[inventaireSync] Saisie abandonnée après erreurs métier répétées', item, error);
        if (await inventaireQueue.removeIfUnchanged(item.cle, item.clientUuid)) {
          gardes.push(elementDepuisFile(item, 'abandon'));
        }
      } else {
        await inventaireQueue.put({ ...item, attempts });
      }
    }
  } catch (err) {
    console.warn('[inventaireSync] Rejeu interrompu', err);
  } finally {
    syncing = false;
    if (gardes.length) {
      ajouterRegularisation(gardes);
      try { notify(annonceRejeu(gardes), 'warning', { duration: DUREE_ANNONCE_MS }); } catch { /* hors écran : la liste suffit */ }
      rejeuListeners.forEach((listener) => {
        try { listener({ gardes: gardes.length }); } catch { /* abonné défaillant : ignoré */ }
      });
    }
    await refreshPendingCount();
  }
}

// Fin d'un rejeu qui a refusé ou gardé des gestes : l'écran Inventaire s'y
// abonne pour relire l'inventaire, sinon la quantité refusée resterait
// affichée.
export function subscribeRejeuInventaire(listener) {
  rejeuListeners.add(listener);
  return () => rejeuListeners.delete(listener);
}

// Flux de saisie partagé. Tente l'écriture online via la RPC sous timeout ;
// en cas de défaillance RÉSEAU uniquement, bascule en file hors-ligne.
//
// `sauvegardeHistorique` est le repli utilisé tant que la migration
// 20260810_inventaire_saisie_offline n'est pas appliquée (RPC absente,
// PGRST202) : on réécrit l'inventaire entier comme avant. Le front reste donc
// déployable avant la migration, sans que la brigade perde la saisie.
//
// Retourne { mode: 'online' | 'repli' | 'queued', statut?, raison? }. En
// ligne, statut est celui de la RPC ('applied', 'duplicate', 'stale',
// 'not_applied') et raison le motif d'un refus (inventaire_valide,
// droit_absent, inventaire_absent, ligne_absente) : l'appelant le dit et
// réaffiche la valeur serveur sur 'stale' et 'not_applied'.
export async function saisirStockOnlineOrQueue({
  inventaireId, ligneId, zone = '', stockReel, produit, unite, userId, etablissementId, sauvegardeHistorique,
}) {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const clientUuid = generateUuid();
    try {
      const { data, error } = await withTimeout(appelRpc({
        inventaireId, ligneId, zone, stockReel, compteLe: new Date().toISOString(), clientUuid,
      }));
      if (!error) {
        if (getPendingSaisieCount() > 0) syncPendingSaisies();
        return { mode: 'online', statut: data?.status || 'applied', raison: data?.raison };
      }
      if (error.code === 'PGRST202' && typeof sauvegardeHistorique === 'function') {
        await sauvegardeHistorique();
        return { mode: 'repli' };
      }
      // Erreur métier : remontée à l'appelant, qui garde son affichage d'erreur.
      if (!isNetworkError(error)) throw error;
    } catch (err) {
      if (!isNetworkError(err)) throw err;
    }
  }
  const queued = await queueSaisie({ inventaireId, ligneId, zone, stockReel, produit, unite, userId, etablissementId });
  return { mode: 'queued', queued };
}

// Modification d'un produit : même flux que la saisie d'une quantité. En
// ligne, la RPC fusionne la ligne tout de suite ; sans réseau, l'opération
// attend dans la même file, dans l'ordre des gestes (une par geste, jamais
// remplacée : renommer puis changer de zone sont deux opérations).
export async function queueModif({ inventaireId, ligneId, operation, valeurs, faitLe, userId, etablissementId }) {
  const clientUuid = generateUuid();
  const item = {
    type: 'modif',
    cle: `${inventaireId}::${ligneId}::op::${clientUuid}`,
    clientUuid,
    inventaireId,
    ligneId,
    operation,
    valeurs: valeurs || {},
    faitLe,
    userId: userId || null,
    etablissementId: etablissementId || null,
    createdAt: Date.now(),
    attempts: 0,
  };
  await inventaireQueue.put(item);
  await refreshPendingCount();
  return item;
}

export async function modifierOnlineOrQueue({
  inventaireId, ligneId, operation, valeurs, faitLe, userId, etablissementId, sauvegardeHistorique,
}) {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      const { data, error } = await withTimeout(appelRpc({
        type: 'modif', inventaireId, ligneId, operation, valeurs, faitLe, clientUuid: generateUuid(),
      }));
      if (!error) {
        if (getPendingSaisieCount() > 0) syncPendingSaisies();
        return { mode: 'online', statut: data?.status || 'applied', raison: data?.raison };
      }
      // RPC absente (migration pas encore appliquée) : écriture historique.
      if (error.code === 'PGRST202' && typeof sauvegardeHistorique === 'function') {
        await sauvegardeHistorique();
        return { mode: 'repli' };
      }
      if (!isNetworkError(error)) throw error;
    } catch (err) {
      if (!isNetworkError(err)) throw err;
    }
  }
  const queued = await queueModif({ inventaireId, ligneId, operation, valeurs, faitLe, userId, etablissementId });
  return { mode: 'queued', queued };
}

// Compteur d'attente : abonnement pour l'UI (bandeau + module Inventaire).
// Compatible useSyncExternalStore (le listener est rappelé à chaque variation).
export function subscribePendingSaisies(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPendingSaisieCount() {
  return pendingCount;
}

// Quantités encore en file : le module les réapplique par-dessus les données
// serveur (ou celles du cache hors-ligne), sinon la ligne réaffiche l'ancienne
// valeur au rechargement et le comptage semble perdu.
// Sans argument : toute la file. Avec : un seul inventaire.
export async function listPendingSaisies(inventaireId) {
  try {
    const items = await inventaireQueue.list();
    return inventaireId ? items.filter((item) => item.inventaireId === inventaireId) : items;
  } catch {
    return [];
  }
}

// « Annuler la saisie » : les quantités encore en file pour cette ligne (ou
// cette zone de la ligne) sont retirées, sinon elles reviendraient au
// prochain rejeu. Sans zone : toutes les saisies de la ligne.
export async function retirerSaisiesEnAttente(inventaireId, ligneId, zone = '') {
  try {
    const items = await inventaireQueue.list();
    const aRetirer = items.filter((item) => item.type !== 'modif'
      && item.inventaireId === inventaireId && item.ligneId === ligneId
      && (!zone || item.zone === zone));
    for (const item of aRetirer) await inventaireQueue.remove(item.cle);
  } catch {
    // File illisible : rien à retirer.
  }
  await refreshPendingCount();
}

// Démarre les déclencheurs de rejeu. Appelé une fois au boot de l'app,
// sans effet aux appels suivants.
export function startInventaireSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('online', () => { syncPendingSaisies(); });
  refreshPendingCount().then(() => {
    if (pendingCount > 0) syncPendingSaisies();
  });
}
