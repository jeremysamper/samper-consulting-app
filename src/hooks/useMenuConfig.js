import React from 'react';
import { supabase } from '../services/supabase.js';
import { dbService } from '../services/dbService.js';
import { signalerReglage, useReglageModifie } from '../services/reglagesSignal.js';
import { readJson, writeJson } from '../utils/storage.js';
import { lireConfig } from '../utils/menuConfig.js';
import { ecrireEspaces, lireEspaces } from '../utils/espaces.js';
import { ecrireBlocMaison } from './useReglagesMaison.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les quatre espaces rangés (utils/espaces.js) : ceux de l'établissement
// (reglages_maison.menu.espaces, lus par l'équipe, écrits par consultant et
// patron) et ceux de la personne dans cet établissement (user_settings, clé
// espaces_perso:<etablissement_id>).
//
// Lus par la coque (useVisibleNav) et par la page des réglages (SectionMenuEspaces) :
// une lecture en vol par établissement, un cache de 30 s, une copie sur le
// poste pour que le menu s'affiche rangé dès le démarrage. Une écriture
// prévient tous les écrans montés (signal 'menu_maison' ou 'menu_perso'), et
// le temps réel de reglages_maison fait suivre l'équipe sans recharger.
//
// Le menu par catégories d'avant (utils/menuConfig.js) n'est plus écrit : la
// colonne menu et la clé menu_perso:<etablissement_id> sont encore lues, leur
// ordre sert de départ aux espaces. Chaque écriture repart de la valeur lue en
// base juste avant et n'en change que sa part.
//
// La colonne menu absente (front déployé avant la migration) : aucun menu de
// l'établissement, le menu par défaut s'applique, rien ne casse.
// ─────────────────────────────────────────────────────────────────────────────

const TTL_MS = 30000;
const SONDE_MS = 400;
const SONDE_ESSAIS = 40;
export const CLE_MENU_PERSO = (etabId) => `menu_perso:${etabId}`;
export const CLE_ESPACES_PERSO = (etabId) => `espaces_perso:${etabId}`;
const LOCAL_MAISON = (etabId) => `sc_menu_maison:${etabId}`;
const LOCAL_PERSO = (userId, etabId) => `sc_menu_perso:${userId}:${etabId}`;
const LOCAL_ESPACES = (userId, etabId) => `sc_espaces_perso:${userId}:${etabId}`;

const cache = new Map(); // etabId -> { brut, at } ; brut = la colonne menu, telle quelle
const enVol = new Map(); // etabId -> Promise<brut|null>

const brutConnu = (etabId) => cache.get(etabId)?.brut ?? readJson(LOCAL_MAISON(etabId), null);

function retenir(etabId, brut) {
  cache.set(etabId, { brut, at: Date.now() });
  writeJson(LOCAL_MAISON(etabId), brut);
}

// Relit la colonne menu avant une écriture : ce qu'un autre poste vient d'y
// ranger n'est pas perdu. Lecture en échec : { error }.
async function relireBrut(etabId) {
  const { data, error } = await supabase.from('reglages_maison').select('menu').eq('etablissement_id', etabId).maybeSingle();
  if (error) {
    console.error('[menu] relecture avant écriture', error);
    return { error: "Vos modifications n’ont pas été enregistrées. Réessayez dans un instant." };
  }
  return { brut: data?.menu || null, error: null };
}

async function lireMaison(etabId, { force = false } = {}) {
  const c = cache.get(etabId);
  if (!force && c && Date.now() - c.at < TTL_MS) return c.brut;
  if (enVol.has(etabId)) return enVol.get(etabId);
  const p = (async () => {
    const { data, error } = await supabase.from('reglages_maison').select('menu').eq('etablissement_id', etabId).maybeSingle();
    if (error) {
      // Lecture en échec : on garde ce qu'on sait (cache, copie du poste).
      if (!['42703', 'PGRST204'].includes(error.code)) console.error('[menu] lecture du menu de l\'établissement', error);
      return brutConnu(etabId);
    }
    const brut = data?.menu || null;
    retenir(etabId, brut);
    return brut;
  })().finally(() => enVol.delete(etabId));
  enVol.set(etabId, p);
  return p;
}

function lirePersoLocal(userId, etabId) {
  if (!userId || !etabId) return null;
  return lireConfig(readJson(LOCAL_PERSO(userId, etabId), null));
}
function lireEspacesLocal(userId, etabId) {
  if (!userId || !etabId) return null;
  return lireEspaces(readJson(LOCAL_ESPACES(userId, etabId), null));
}

export function useMenuConfig({ etabId, userId }) {
  const [maisonBrut, setMaisonBrut] = React.useState(() => (etabId ? brutConnu(etabId) : null));
  const [perso, setPerso] = React.useState(() => lirePersoLocal(userId, etabId));
  const [persoEspaces, setPersoEspaces] = React.useState(() => lireEspacesLocal(userId, etabId));
  // La base a répondu pour cet établissement : avant, un menu vide peut
  // seulement vouloir dire « pas encore lu ».
  const [luPour, setLuPour] = React.useState(() => (cache.has(etabId) ? etabId : null));

  const rechargerMaison = React.useCallback(async (force = true) => {
    if (!etabId) return;
    const brut = await lireMaison(etabId, { force });
    setMaisonBrut(brut);
  }, [etabId]);

  // Menu de l'établissement : copie du poste tout de suite, puis la base, puis
  // le temps réel.
  React.useEffect(() => {
    if (!etabId) { setMaisonBrut(null); return undefined; }
    let vivant = true;
    setMaisonBrut(brutConnu(etabId));
    lireMaison(etabId).then((brut) => { if (vivant) { setMaisonBrut(brut); setLuPour(etabId); } });
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload
      ? realtime.subscribeReload(['reglages_maison'], () => { if (vivant) rechargerMaison(true); })
      : null;
    return () => { vivant = false; if (unsub) unsub(); };
  }, [etabId, rechargerMaison]);

  // Menu personnel : copie du poste, puis le cache des réglages de la personne
  // dès qu'il est hydraté (après la connexion).
  const lirePerso = React.useCallback(() => {
    if (!userId || !etabId) { setPerso(null); setPersoEspaces(null); return true; }
    const db = dbService.getDb();
    if (!db?.isUserSettingsCacheReady?.()) return false;
    const config = lireConfig(db.getUserSettingSync(CLE_MENU_PERSO(etabId), null));
    writeJson(LOCAL_PERSO(userId, etabId), config);
    setPerso(config);
    const espaces = lireEspaces(db.getUserSettingSync(CLE_ESPACES_PERSO(etabId), null));
    writeJson(LOCAL_ESPACES(userId, etabId), espaces);
    setPersoEspaces(espaces);
    return true;
  }, [userId, etabId]);

  React.useEffect(() => {
    setPerso(lirePersoLocal(userId, etabId));
    setPersoEspaces(lireEspacesLocal(userId, etabId));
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
    if (c) setMaisonBrut(c.brut);
  });
  useReglageModifie('menu_perso', () => {
    setPerso(lirePersoLocal(userId, etabId));
    setPersoEspaces(lireEspacesLocal(userId, etabId));
  });

  // Écrit la colonne menu à partir de sa valeur en base, relue à l'instant.
  const ecrireMaison = React.useCallback(async (transformer) => {
    if (!etabId) return { error: 'Choisissez l’établissement que vous souhaitez utiliser.' };
    const relu = await relireBrut(etabId);
    if (relu.error) return { error: relu.error };
    const valeur = transformer(relu.brut);
    const r = await ecrireBlocMaison(etabId, 'menu', valeur);
    if (r.error) return { error: r.error };
    retenir(etabId, valeur);
    setMaisonBrut(valeur);
    signalerReglage('menu_maison');
    return { error: null };
  }, [etabId]);

  // Espaces de l'établissement : `changements` = { depart, liste, horsMenu }, en
  // tout ou partie ; `autres` = clés du menu écrites dans la même écriture (la
  // première configuration). Rend { error } (message lisible) ou { error: null }.
  const enregistrerEspacesMaison = React.useCallback((changements, autres = null) => (
    ecrireMaison((brut) => ({ ...ecrireEspaces(brut, changements), ...(autres || {}) }))
  ), [ecrireMaison]);

  // Espaces de la personne, pour elle seule dans cet établissement ; null :
  // elle suit de nouveau l'établissement.
  const enregistrerEspacesPerso = React.useCallback(async (config) => {
    if (!userId || !etabId) return { error: 'Choisissez l’établissement que vous souhaitez utiliser.' };
    const db = dbService.getDb();
    if (!db?.setUserSetting) return { error: 'Vous ne pouvez pas vous connecter pour le moment. Réessayez plus tard.' };
    const valeur = config ? lireEspaces(config) : null;
    try {
      await db.setUserSetting(CLE_ESPACES_PERSO(etabId), valeur || {});
    } catch (e) {
      console.error('[menu] écriture des espaces de la personne', e);
      return { error: "Vos modifications n’ont pas été enregistrées. Réessayez dans un instant." };
    }
    writeJson(LOCAL_ESPACES(userId, etabId), valeur);
    setPersoEspaces(valeur);
    signalerReglage('menu_perso');
    return { error: null };
  }, [userId, etabId]);

  return {
    maisonBrut, perso, persoEspaces, lu: Boolean(etabId) && luPour === etabId,
    enregistrerEspacesMaison, enregistrerEspacesPerso,
  };
}
