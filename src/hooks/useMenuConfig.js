import React from 'react';
import { supabase } from '../services/supabase.js';
import { dbService } from '../services/dbService.js';
import { signalerReglage, useReglageModifie } from '../services/reglagesSignal.js';
import { readJson, writeJson } from '../utils/storage.js';
import { lireConfig } from '../utils/menuConfig.js';
import { ecrireBlocMaison } from './useReglagesMaison.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les deux menus rangés (utils/menuConfig.js) : celui de l'établissement
// (reglages_maison.menu, lu par l'équipe, écrit par consultant et patron) et
// celui de la personne dans cet établissement (user_settings, clé
// menu_perso:<etablissement_id>).
//
// Lus par la coque (useVisibleNav) et par la page des réglages (SectionMenu) :
// une lecture en vol par établissement, un cache de 30 s, une copie sur le
// poste pour que le menu s'affiche rangé dès le démarrage. Une écriture
// prévient tous les écrans montés (signal 'menu_maison' ou 'menu_perso'), et
// le temps réel de reglages_maison fait suivre l'équipe sans recharger.
//
// La colonne menu absente (front déployé avant la migration) : aucun menu de
// l'établissement, le menu par défaut s'applique, rien ne casse.
// ─────────────────────────────────────────────────────────────────────────────

const TTL_MS = 30000;
const SONDE_MS = 400;
const SONDE_ESSAIS = 40;
export const CLE_MENU_PERSO = (etabId) => `menu_perso:${etabId}`;
const LOCAL_MAISON = (etabId) => `sc_menu_maison:${etabId}`;
const LOCAL_PERSO = (userId, etabId) => `sc_menu_perso:${userId}:${etabId}`;

const cache = new Map(); // etabId -> { config, at }
const enVol = new Map(); // etabId -> Promise<config|null>

async function lireMaison(etabId, { force = false } = {}) {
  const c = cache.get(etabId);
  if (!force && c && Date.now() - c.at < TTL_MS) return c.config;
  if (enVol.has(etabId)) return enVol.get(etabId);
  const p = (async () => {
    const { data, error } = await supabase.from('reglages_maison').select('menu').eq('etablissement_id', etabId).maybeSingle();
    if (error) {
      // Lecture en échec : on garde ce qu'on sait (cache, copie du poste).
      if (!['42703', 'PGRST204'].includes(error.code)) console.error('[menu] lecture du menu de l\'établissement', error);
      const connu = c ? c.config : lireConfig(readJson(LOCAL_MAISON(etabId), null));
      return connu;
    }
    const config = lireConfig(data?.menu);
    cache.set(etabId, { config, at: Date.now() });
    writeJson(LOCAL_MAISON(etabId), config);
    return config;
  })().finally(() => enVol.delete(etabId));
  enVol.set(etabId, p);
  return p;
}

function lirePersoLocal(userId, etabId) {
  if (!userId || !etabId) return null;
  return lireConfig(readJson(LOCAL_PERSO(userId, etabId), null));
}

export function useMenuConfig({ etabId, userId }) {
  const [maison, setMaison] = React.useState(() => (etabId
    ? (cache.get(etabId)?.config ?? lireConfig(readJson(LOCAL_MAISON(etabId), null)))
    : null));
  const [perso, setPerso] = React.useState(() => lirePersoLocal(userId, etabId));

  const rechargerMaison = React.useCallback(async (force = true) => {
    if (!etabId) return;
    const config = await lireMaison(etabId, { force });
    setMaison(config);
  }, [etabId]);

  // Menu de l'établissement : copie du poste tout de suite, puis la base, puis
  // le temps réel.
  React.useEffect(() => {
    if (!etabId) { setMaison(null); return undefined; }
    let vivant = true;
    setMaison(cache.get(etabId)?.config ?? lireConfig(readJson(LOCAL_MAISON(etabId), null)));
    lireMaison(etabId).then((config) => { if (vivant) setMaison(config); });
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload
      ? realtime.subscribeReload(['reglages_maison'], () => { if (vivant) rechargerMaison(true); })
      : null;
    return () => { vivant = false; if (unsub) unsub(); };
  }, [etabId, rechargerMaison]);

  // Menu personnel : copie du poste, puis le cache des réglages de la personne
  // dès qu'il est hydraté (après la connexion).
  const lirePerso = React.useCallback(() => {
    if (!userId || !etabId) { setPerso(null); return true; }
    const db = dbService.getDb();
    if (!db?.isUserSettingsCacheReady?.()) return false;
    const config = lireConfig(db.getUserSettingSync(CLE_MENU_PERSO(etabId), null));
    writeJson(LOCAL_PERSO(userId, etabId), config);
    setPerso(config);
    return true;
  }, [userId, etabId]);

  React.useEffect(() => {
    setPerso(lirePersoLocal(userId, etabId));
    let vivant = true;
    let minuterie = null;
    let essais = 0;
    const sonder = () => {
      if (!vivant || lirePerso()) return;
      essais += 1;
      if (essais < SONDE_ESSAIS) minuterie = setTimeout(sonder, SONDE_MS);
    };
    sonder();
    return () => { vivant = false; clearTimeout(minuterie); };
  }, [userId, etabId, lirePerso]);

  useReglageModifie('menu_maison', () => {
    const c = etabId ? cache.get(etabId) : null;
    if (c) setMaison(c.config);
  });
  useReglageModifie('menu_perso', () => setPerso(lirePersoLocal(userId, etabId)));

  // config : la configuration à garder, ou null pour revenir au menu par
  // défaut. Rend { error } (message lisible) ou { error: null }.
  const enregistrerMaison = React.useCallback(async (config) => {
    if (!etabId) return { error: 'Aucun établissement choisi.' };
    const valeur = lireConfig(config);
    const r = await ecrireBlocMaison(etabId, 'menu', valeur || {});
    if (r.error) return { error: r.error };
    cache.set(etabId, { config: valeur, at: Date.now() });
    writeJson(LOCAL_MAISON(etabId), valeur);
    setMaison(valeur);
    signalerReglage('menu_maison');
    return { error: null };
  }, [etabId]);

  const enregistrerPerso = React.useCallback(async (config) => {
    if (!userId || !etabId) return { error: 'Aucun établissement choisi.' };
    const db = dbService.getDb();
    if (!db?.setUserSetting) return { error: 'Connexion indisponible. Réessayez.' };
    const valeur = lireConfig(config);
    try {
      await db.setUserSetting(CLE_MENU_PERSO(etabId), valeur || {});
    } catch (e) {
      console.error('[menu] écriture du menu personnel', e);
      return { error: "L'enregistrement a échoué. Réessayez." };
    }
    writeJson(LOCAL_PERSO(userId, etabId), valeur);
    setPerso(valeur);
    signalerReglage('menu_perso');
    return { error: null };
  }, [userId, etabId]);

  return { maison, perso, enregistrerMaison, enregistrerPerso };
}
