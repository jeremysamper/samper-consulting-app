// ─────────────────────────────────────────────────────────────────────────────
// Fin d'une session sur cet appareil : ce que la personne suivante ne doit pas
// pouvoir relire. Une seule purge, appelée par la déconnexion (App.jsx,
// handleLogout) et par le changement de personne d'une tablette partagée
// (postePartage.js).
//
// La file des pointages (IndexedDB) n'est volontairement pas purgée : elle
// repart à la prochaine session de son compte, jamais sous un autre (le rejeu
// filtre sur la personne de la session et la RPC re-vérifie côté base).
// ─────────────────────────────────────────────────────────────────────────────

import { purgeAllDataCaches } from './offline/offlineCaches.js';
import { clearTranslationCache } from '../i18n/domTranslator.js';
import { effacerChoix } from './vueRole.js';
import { dbService } from './dbService.js';
import { readJson, removeStorageKeys, writeJson } from '../utils/storage.js';

// Marque d'une session ouverte par code PIN sur ce poste. Elle ne porte ni le
// code ni un jeton : la personne, le poste, sa maison et l'heure de fin.
export const CLE_SESSION_PIN = 'sc_session_pin';
// Jeton du poste d'une tablette partagée (lu et écrit par postePartage.js).
export const CLE_POSTE = 'sc_poste_partage';
const CLE_PROFIL = 'sc_profile_snapshot';
// Une marque posée juste avant l'ouverture de la session ne connaît encore ni
// la personne (code d'invitation) ni l'heure de fin rendue par le serveur :
// sans elles, elle ne vaut que ce délai (postePartage.js ferme ensuite).
export const DELAI_OUVERTURE_PIN_MS = 2 * 60 * 1000;

export async function purgerSessionAppareil() {
  try { effacerChoix(); } catch { /* rien à effacer */ }
  try { dbService.getDb()?.clearUserSettingsCache?.(); } catch { /* pont absent */ }
  removeStorageKeys([CLE_PROFIL, CLE_SESSION_PIN]);
  // Le cache de traduction contient des noms de recettes.
  try { clearTranslationCache(); } catch { /* best effort */ }
  // Caches de données du service worker : rien ne se relit hors ligne.
  try { await purgeAllDataCaches(); } catch { /* best effort */ }
}

// Cet appareil est-il une tablette partagée (jeton de poste présent) ?
export function tablettePartagee() {
  const p = readJson(CLE_POSTE, null);
  return Boolean(p && typeof p.jeton === 'string' && p.jeton && p.posteId);
}

export function lireSessionPin() {
  const m = readJson(CLE_SESSION_PIN, null);
  return m && typeof m === 'object' && m.posteId ? m : null;
}

export function ecrireSessionPin(marque) {
  writeJson(CLE_SESSION_PIN, marque);
}

export function effacerSessionPin() {
  removeStorageKeys([CLE_SESSION_PIN]);
}

// La session de cette personne a-t-elle été ouverte par son code PIN sur ce
// poste ? Sert à l'interface seulement (maison du poste, Mon compte, aucune
// notification) : la base refuse d'elle-même ce qu'une session PIN ne peut pas.
export function estSessionPin(userId) {
  const m = lireSessionPin();
  if (!m) return false;
  if (m.userId) return !userId || String(m.userId) === String(userId);
  return Date.now() - Number(m.depuis || 0) < DELAI_OUVERTURE_PIN_MS;
}
