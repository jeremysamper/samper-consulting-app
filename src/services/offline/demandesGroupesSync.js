// ─────────────────────────────────────────────────────────────
// Demandes de groupe : gardées sur l'appareil à chaque frappe, envoyées dès
// que le réseau le permet (23.12.2026).
//
// Un appel coupé, une tablette qui s'éteint, une annexe sans réseau : ce que
// le client vient de dire est déjà écrit ici. localStorage et non IndexedDB :
// l'écriture est immédiate et tient même si l'onglet se ferme dans la seconde.
// La copie s'efface dès que la base l'a reçue : un poste partagé ne garde pas
// le numéro d'un client.
//
// Une copie est la ligne telle que la base l'attend (versBase, dans
// modules/groupes/demande/demande.js) : ce fichier est du paquet de lancement,
// il ne connaît pas le module.
//
// Table absente (migration 20261223_groupe_demandes pas encore appliquée) : les
// demandes restent sur l'appareil, l'écran le dit, rien n'est compté en attente.
// ─────────────────────────────────────────────────────────────

import { supabase } from '../supabase.js';
import { isNetworkError, withTimeout } from './offlineNet.js';
import { readJson, removeStorageKeys, writeJson } from '../../utils/storage.js';

const TABLE = 'groupe_demandes';
const CLE = 'sc_groupes_demandes';
const REPRISE_MS = 60 * 1000;
const TABLE_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);

const abonnes = new Set(); // l'écran et le bandeau hors ligne
const receveurs = new Set(); // la liste : la ligne telle que la base l'a gardée
let version = 0;
let absente = false;
let envoi = null; // l'envoi en route, partagé
let reprise = null;
let demarree = false;

// { [id]: { ligne, gardeLe, attente, refus } }
const lireCopies = () => { const c = readJson(CLE, {}); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; };
function ecrireCopies(copies) {
  if (Object.keys(copies).length) writeJson(CLE, copies);
  else removeStorageKeys([CLE]);
  version += 1;
  abonnes.forEach((f) => f());
}

const horsLigne = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Garde une demande sur l'appareil, tout de suite. */
export function garderDemande(ligne) {
  const copies = lireCopies();
  copies[ligne.id] = { ligne, gardeLe: new Date().toISOString(), attente: horsLigne() || Boolean(copies[ligne.id]?.attente), refus: '' };
  ecrireCopies(copies);
}

export function oublierDemande(id) {
  const copies = lireCopies();
  if (!(id in copies)) return;
  delete copies[id];
  ecrireCopies(copies);
}

/** Les copies d'un établissement, à lire comme des lignes de la base. */
export function demandesGardees(etabId) {
  return Object.values(lireCopies())
    .filter((c) => c?.ligne?.id && c.ligne.etablissement_id === etabId)
    .map((c) => ({ ...c.ligne, updated_at: c.gardeLe }));
}

export const tableDemandesAbsente = () => absente;

/** Combien attendent le réseau : ni celle que l'on tape, ni une refusée. */
export function getPendingDemandeCount() {
  return absente ? 0 : Object.values(lireCopies()).filter((c) => c?.attente && !c.refus).length;
}

export function subscribePendingDemandes(f) {
  abonnes.add(f);
  return () => abonnes.delete(f);
}
export const versionDemandes = () => version;

export function surDemandeEnvoyee(f) {
  receveurs.add(f);
  return () => receveurs.delete(f);
}

function reprendrePlusTard() {
  if (reprise || !getPendingDemandeCount()) return;
  reprise = setTimeout(() => { reprise = null; envoyerDemandes(); }, REPRISE_MS);
}

// Une copie qui a changé pendant son envoi reste à envoyer.
function apresEnvoi(id, gardeLe, changes) {
  const copies = lireCopies();
  const copie = copies[id];
  if (!copie) return;
  if (!changes && copie.gardeLe === gardeLe) delete copies[id];
  else copies[id] = { ...copie, ...(changes || { attente: false }) };
  ecrireCopies(copies);
}

async function envoyerUne({ ligne, gardeLe }) {
  try {
    const { data, error } = await withTimeout(supabase.from(TABLE).upsert(ligne, { onConflict: 'id' }).select().single());
    if (error) throw error;
    absente = false;
    if (data) receveurs.forEach((f) => f(data));
    apresEnvoi(ligne.id, gardeLe, null);
    return 'envoyee';
  } catch (erreur) {
    if (TABLE_ABSENTE.has(erreur?.code)) { absente = true; return 'absente'; }
    if (isNetworkError(erreur)) { apresEnvoi(ligne.id, gardeLe, { attente: true }); return 'attente'; }
    console.error('[groupe_demandes] refusée par la base', erreur);
    apresEnvoi(ligne.id, gardeLe, { attente: false, refus: String(erreur.code || '?') });
    return 'refusee';
  }
}

/**
 * Envoie ce qui est gardé. Rend { [id]: 'envoyee' | 'attente' | 'absente' |
 * 'refusee' }. Une demande refusée repart à sa prochaine modification.
 */
export async function envoyerDemandes() {
  if (envoi) { await envoi; }
  if (horsLigne()) return Object.fromEntries(Object.keys(lireCopies()).map((id) => [id, 'attente']));
  envoi = (async () => {
    const bilan = {};
    const { data } = await supabase.auth.getSession();
    if (!data?.session) return bilan;
    for (const copie of Object.values(lireCopies())) {
      if (!copie?.ligne?.id || copie.refus) continue;
      bilan[copie.ligne.id] = await envoyerUne(copie);
      if (bilan[copie.ligne.id] === 'absente') break;
    }
    return bilan;
  })();
  try {
    return await envoi;
  } catch (erreur) {
    console.warn('[groupe_demandes] envoi interrompu', erreur);
    return {};
  } finally {
    envoi = null;
    reprendrePlusTard();
  }
}

export function startDemandesSync() {
  if (demarree || typeof window === 'undefined') return;
  demarree = true;
  window.addEventListener('online', () => { envoyerDemandes(); });
  // Un autre onglet a gardé ou envoyé une demande.
  window.addEventListener('storage', (e) => { if (e.key === CLE) { version += 1; abonnes.forEach((f) => f()); } });
  if (Object.keys(lireCopies()).length) envoyerDemandes();
}
