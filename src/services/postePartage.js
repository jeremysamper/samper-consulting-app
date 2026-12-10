// ─────────────────────────────────────────────────────────────────────────────
// Tablette partagée (mode PIN) : le jeton du poste, la fonction connexion-pin
// et les RPC des postes et des codes. Contrat : § 5 du document d'architecture
// du mode PIN (10.12.2026).
//
// Le seul secret gardé sur l'appareil est le jeton du poste. Le code PIN part
// dans la requête et n'est écrit nulle part ; le jeton d'ouverture de session
// (token_hash) ne vit que le temps de l'échange.
// ─────────────────────────────────────────────────────────────────────────────

import { AUTH_STORAGE_KEY, supabase } from './supabase.js';
import { readText, removeStorageKeys, UI_STORAGE_KEYS, writeJson } from '../utils/storage.js';
import { CLE_POSTE, ecrireSessionPin, effacerSessionPin, lireSessionPin, purgerSessionAppareil } from './sessionAppareil.js';
import { couperPushAppareil } from './pushNotifications.js';

export { CLE_POSTE };
const EVENEMENT_POSTE = 'sc-poste-partage';

// ── Jeton du poste ──────────────────────────────────────────────────────────
// { posteId, jeton, expireLe, etablissementId, nom }

let brutConnu;
let posteConnu = null;

function lirePosteBrut(brut) {
  try {
    const p = brut ? JSON.parse(brut) : null;
    if (!p || typeof p.jeton !== 'string' || !p.jeton || !p.posteId) return null;
    return p;
  } catch {
    return null;
  }
}

// Même objet tant que le stockage ne change pas (useSyncExternalStore).
export function lirePoste() {
  const brut = readText(CLE_POSTE, '');
  if (brut !== brutConnu) {
    brutConnu = brut;
    posteConnu = lirePosteBrut(brut);
  }
  return posteConnu;
}

function signalerPoste() {
  try { window.dispatchEvent(new Event(EVENEMENT_POSTE)); } catch { /* hors navigateur */ }
}

function ecrirePoste(poste) {
  writeJson(CLE_POSTE, poste);
  signalerPoste();
}

export function oublierPoste() {
  removeStorageKeys([CLE_POSTE]);
  signalerPoste();
}

export function ecouterPoste(rappel) {
  const surStockage = (e) => { if (!e.key || e.key.endsWith(CLE_POSTE)) rappel(); };
  window.addEventListener(EVENEMENT_POSTE, rappel);
  window.addEventListener('storage', surStockage);
  return () => {
    window.removeEventListener(EVENEMENT_POSTE, rappel);
    window.removeEventListener('storage', surStockage);
  };
}

// Ouverture d'une session en cours (entre le code et la confirmation) : l'app
// garde l'écran « Qui êtes-vous ? » tant que la session n'est pas bornée.
let ouverture = false;
const abonnesOuverture = new Set();

function poserOuverture(valeur) {
  ouverture = valeur;
  abonnesOuverture.forEach((rappel) => rappel());
}

export function ouvertureEnCours() {
  return ouverture;
}

export function ecouterOuverture(rappel) {
  abonnesOuverture.add(rappel);
  return () => abonnesOuverture.delete(rappel);
}

export function horsLigne() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

// ── Fonction connexion-pin ──────────────────────────────────────────────────
// Toute réponse est { ok: true, ... } ou { ok: false, erreur, ... }. Les codes
// propres au navigateur : HORS_LIGNE (aucun essai) et RESEAU (pas de réponse).

function lireReponse(data) {
  if (data && data.ok === true) return data;
  if (data && data.ok === false) return { ...data, erreur: String(data.erreur || 'ERREUR_SERVEUR') };
  return { ok: false, erreur: 'ERREUR_SERVEUR' };
}

async function appelerConnexionPin(action, corps = {}) {
  if (horsLigne()) return { ok: false, erreur: 'HORS_LIGNE' };
  try {
    const { data, error } = await supabase.functions.invoke('connexion-pin', { body: { action, ...corps } });
    if (!error) return lireReponse(data);
    // FunctionsHttpError : la réponse utile est dans le corps.
    const reponse = error.context;
    if (reponse && typeof reponse.json === 'function') {
      try { return lireReponse(await reponse.json()); } catch { return { ok: false, erreur: 'ERREUR_SERVEUR' }; }
    }
    return { ok: false, erreur: 'RESEAU' };
  } catch {
    return { ok: false, erreur: 'RESEAU' };
  }
}

// Un poste inconnu ou révoqué n'est plus une tablette partagée : l'appareil
// revient à la connexion par mot de passe.
function suivreErreurPoste(reponse) {
  if (!reponse.ok && (reponse.erreur === 'POSTE_INCONNU' || reponse.erreur === 'POSTE_REVOQUE')) oublierPoste();
  return reponse;
}

export async function listerPersonnes() {
  const poste = lirePoste();
  if (!poste) return { ok: false, erreur: 'POSTE_INCONNU' };
  const r = await appelerConnexionPin('personnes', { jeton_poste: poste.jeton });
  if (r.ok && r.poste) {
    // Le serveur fait foi pour le nom, la maison et l'échéance (renouvelée ailleurs).
    const maj = {
      ...poste,
      nom: r.poste.nom ?? poste.nom,
      expireLe: r.poste.expire_le ?? poste.expireLe,
      etablissementId: r.poste.etablissement_id != null ? String(r.poste.etablissement_id) : poste.etablissementId,
    };
    if (maj.nom !== poste.nom || maj.expireLe !== poste.expireLe || maj.etablissementId !== poste.etablissementId) ecrirePoste(maj);
  }
  if (r.ok) return { ...r, personnes: Array.isArray(r.personnes) ? r.personnes : [] };
  return suivreErreurPoste(r);
}

async function fermerSessionLocale() {
  let erreur = null;
  try {
    // Ce poste seulement : les autres appareils de la personne restent ouverts.
    ({ error: erreur } = await supabase.auth.signOut({ scope: 'local' }));
  } catch (e) {
    erreur = e;
  }
  // Serveur injoignable ou session déjà refusée : le jeton ne reste pas sur le poste.
  if (erreur) removeStorageKeys([AUTH_STORAGE_KEY]);
}

async function ouvrirSession(poste, tokenHash, userId) {
  if (!tokenHash) return { ok: false, erreur: 'ERREUR_SERVEUR' };
  const marque = { userId: userId || null, posteId: poste.posteId, etablissementId: poste.etablissementId, expireLe: null, depuis: Date.now() };
  // La marque précède la session : l'app qui se monte à SIGNED_IN lit déjà la
  // maison du poste et ne propose aucune notification.
  ecrireSessionPin(marque);
  let session = null;
  try {
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
    if (!error) session = data?.session || null;
  } catch {
    session = null;
  }
  if (!session) {
    effacerSessionPin();
    return { ok: false, erreur: horsLigne() ? 'HORS_LIGNE' : 'SESSION_REFUSEE' };
  }
  marque.userId = session.user?.id || marque.userId;
  ecrireSessionPin(marque);
  const c = await appelerConnexionPin('confirmer', { jeton_poste: poste.jeton });
  if (!c.ok) {
    // Une session que le serveur n'a pas bornée à 4 h ne reste pas ouverte.
    await fermerSessionLocale();
    await purgerSessionAppareil();
    return { ok: false, erreur: c.erreur === 'HORS_LIGNE' || c.erreur === 'RESEAU' ? c.erreur : 'SESSION_INCONNUE' };
  }
  ecrireSessionPin({ ...marque, expireLe: c.expire_le || null });
  return { ok: true, expireLe: c.expire_le || null };
}

async function entrerPuisOuvrir(action, corps, userId) {
  const poste = lirePoste();
  if (!poste) return { ok: false, erreur: 'POSTE_INCONNU' };
  poserOuverture(true);
  try {
    const r = suivreErreurPoste(await appelerConnexionPin(action, { jeton_poste: poste.jeton, ...corps }));
    if (!r.ok) return r;
    return await ouvrirSession(poste, r.token_hash, userId);
  } finally {
    poserOuverture(false);
  }
}

export function entrerAvecPin(userId, pin) {
  return entrerPuisOuvrir('entrer', { user_id: String(userId), pin }, userId);
}

export function inscrireAvecCode(code, pin) {
  return entrerPuisOuvrir('inscrire', { code, pin }, null);
}

// Session ouverte par mot de passe : nouveau code à 4 chiffres. Une session PIN
// reçoit SESSION_PIN, un compte sans code PIN_REFUSE (le premier code passe par
// une invitation).
export function changerMonPin(nouveauPin) {
  return appelerConnexionPin('changer_pin', { nouveau_pin: nouveauPin });
}

// ── Changer de personne ─────────────────────────────────────────────────────
// La session se ferme sur ce poste, rien de la personne ne reste lisible, puis
// l'app repart de zéro sur la liste des prénoms. Sans réseau, rien ne change.

let changementEnCours = false;

async function repartirSurLaListe() {
  await fermerSessionLocale();
  await purgerSessionAppareil();
  // La personne suivante arrive sur sa propre page d'accueil.
  removeStorageKeys([UI_STORAGE_KEYS.page]);
  window.location.reload();
}

export async function changerDePersonne() {
  if (horsLigne()) return { ok: false, erreur: 'HORS_LIGNE' };
  if (changementEnCours) return { ok: true };
  changementEnCours = true;
  await repartirSurLaListe();
  return { ok: true };
}

// Fin de la session PIN à l'heure dite (4 h, heure de Zurich), même si le
// jeton d'accès vit encore. Sans réseau la personne continue ; la fin se
// rejoue au retour du réseau et au retour au premier plan.
export function surveillerFinSessionPin(userId) {
  const m = lireSessionPin();
  if (!m || !m.expireLe || (m.userId && String(m.userId) !== String(userId))) return () => {};
  const fin = Date.parse(m.expireLe);
  if (!Number.isFinite(fin)) return () => {};
  let minuteur = null;
  const verifier = () => {
    if (Date.now() < fin || horsLigne()) return;
    changerDePersonne();
  };
  const reste = fin - Date.now();
  if (reste > 0) minuteur = setTimeout(verifier, Math.min(reste + 1000, 2147483647));
  else verifier();
  const surVisible = () => { if (document.visibilityState === 'visible') verifier(); };
  window.addEventListener('online', verifier);
  document.addEventListener('visibilitychange', surVisible);
  return () => {
    clearTimeout(minuteur);
    window.removeEventListener('online', verifier);
    document.removeEventListener('visibilitychange', surVisible);
  };
}

// ── RPC des postes et des codes ─────────────────────────────────────────────
// Un refus porte son code dans error.message (DROIT_REFUSE, AAL2_REQUIS,
// POSTE_INCONNU, POSTE_REVOQUE, PERSONNE_REFUSEE) : il remonte en err.code.
// Chaque appel écrit le nom de sa RPC en toutes lettres : npm run lint:demo
// les retrouve et vérifie que la démo les simule.

function erreurCode(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

async function appelerRpc(appel) {
  if (horsLigne()) throw erreurCode('HORS_LIGNE');
  let reponse;
  try {
    reponse = await appel();
  } catch {
    throw erreurCode('RESEAU');
  }
  if (reponse.error) {
    const code = String(reponse.error.message || '').trim();
    throw erreurCode(/^[A-Z0-9_]+$/.test(code) ? code : 'ERREUR_SERVEUR');
  }
  return reponse.data;
}

function objet(data) {
  return Array.isArray(data) ? data[0] || null : data || null;
}

function liste(data) {
  if (Array.isArray(data)) return data;
  return data ? [data] : [];
}

export async function niveauSession() {
  try {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    return data?.currentLevel || 'aal1';
  } catch {
    return 'aal1';
  }
}

// Verrouille cette tablette pour 30 jours. Le jeton n'est rendu qu'une fois :
// il est rangé aussitôt. La personne qui verrouille sort ensuite, et la
// tablette passe à la liste des prénoms.
export async function verrouillerCetteTablette(etablissementId, nom) {
  const d = objet(await appelerRpc(() => supabase.rpc('poste_verrouiller', { p_etablissement_id: String(etablissementId), p_nom: (nom || '').trim() })));
  if (!d?.jeton || !d?.poste_id) throw erreurCode('ERREUR_SERVEUR');
  // La tablette ne reçoit plus les notifications de qui l'a verrouillée.
  await couperPushAppareil();
  ecrirePoste({
    posteId: String(d.poste_id),
    jeton: d.jeton,
    expireLe: d.expire_le || null,
    etablissementId: String(etablissementId),
    nom: (nom || '').trim() || 'Tablette',
  });
  changementEnCours = true;
  await repartirSurLaListe();
}

export async function renouvelerPoste(posteId) {
  const d = objet(await appelerRpc(() => supabase.rpc('poste_renouveler', { p_poste_id: String(posteId) })));
  const local = lirePoste();
  if (local && String(local.posteId) === String(posteId) && d?.expire_le) ecrirePoste({ ...local, expireLe: d.expire_le });
  return d?.expire_le || null;
}

export async function revoquerPoste(posteId) {
  await appelerRpc(() => supabase.rpc('poste_revoquer', { p_poste_id: String(posteId) }));
  const local = lirePoste();
  if (local && String(local.posteId) === String(posteId)) oublierPoste();
}

export async function listerPostes(etablissementId) {
  return liste(await appelerRpc(() => supabase.rpc('postes_lister', { p_etablissement_id: String(etablissementId) })));
}

// userIds null : tout le monde.
export async function definirComptesAffiches(posteId, userIds) {
  await appelerRpc(() => supabase.rpc('poste_comptes_definir', {
    p_poste_id: String(posteId),
    p_user_ids: Array.isArray(userIds) ? userIds.map(String) : null,
  }));
}

// Le code n'est rendu qu'une fois ; il remplace le précédent et efface le code
// PIN en cours de la personne.
export async function inviterPin(userId, etablissementId) {
  const d = objet(await appelerRpc(() => supabase.rpc('pin_inviter', { p_user_id: String(userId), p_etablissement_id: String(etablissementId) })));
  if (!d?.code) throw erreurCode('ERREUR_SERVEUR');
  return { code: String(d.code), expireLe: d.expire_le || null };
}

export async function personnesPinMaison(etablissementId) {
  return liste(await appelerRpc(() => supabase.rpc('pin_personnes_maison', { p_etablissement_id: String(etablissementId) })));
}
