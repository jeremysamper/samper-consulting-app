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
import { CLE_POSTE, DELAI_OUVERTURE_PIN_MS, ecrireSessionPin, effacerSessionPin, lireSessionPin, purgerSessionAppareil } from './sessionAppareil.js';
import { couperPushAppareil } from './pushNotifications.js';

export { CLE_POSTE };
const EVENEMENT_POSTE = 'sc-poste-partage';

// ── Jeton du poste ──────────────────────────────────────────────────────────
// { posteId, jeton, expireLe, etablissementId, nom, etablissementNom, personnes }
// personnes : la dernière liste des comptes rendue par le serveur (prénom,
// initiale, code choisi ou non). L'écran la montre tout de suite, et la garde
// quand le réseau ou le serveur ne répond pas. Elle part avec le jeton.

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

// Drapeau lu par React (useSyncExternalStore).
function drapeau() {
  let valeur = false;
  const abonnes = new Set();
  return {
    lire: () => valeur,
    poser: (v) => { valeur = v; abonnes.forEach((rappel) => rappel()); },
    ecouter: (rappel) => { abonnes.add(rappel); return () => abonnes.delete(rappel); },
  };
}

// Ouverture d'une session en cours (entre le code et la confirmation) : l'app
// garde l'écran « Qui êtes-vous ? » tant que la session n'est pas bornée.
const ouverture = drapeau();
const poserOuverture = ouverture.poser;
export const ouvertureEnCours = ouverture.lire;
export const ecouterOuverture = ouverture.ecouter;

// Fermeture en cours (changement de personne, fin de session) : l'app ne
// montre plus rien de la personne jusqu'au rechargement.
const fermeture = drapeau();
export const fermetureEnCours = fermeture.lire;
export const ecouterFermeture = fermeture.ecouter;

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

// ── Compte de l'établissement (24.12.2026) ─────────────────────────────────
// L'identifiant et le mot de passe de la maison ouvrent l'appareil pour 30
// jours, depuis la page de connexion et sans session : il reçoit son jeton de
// poste, puis chacun choisit son prénom et saisit son code. Le mot de passe
// part dans la requête et n'est écrit nulle part.

// Le nom de départ de l'appareil, pour le reconnaître dans la liste des
// appareils connectés. Un iPad se présente comme un Mac qui a un écran tactile.
export function nomAppareil(nav = typeof navigator === 'undefined' ? null : navigator) {
  const ua = String(nav?.userAgent || '');
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Téléphone Android' : 'Tablette Android';
  return 'Ordinateur';
}

export async function ouvrirEtablissement(identifiant, motDePasse) {
  const r = await appelerConnexionPin('ouvrir', {
    identifiant: String(identifiant || '').trim(), mot_de_passe: String(motDePasse || ''), nom: nomAppareil(),
  });
  if (!r.ok) return r;
  if (!r.jeton || !r.poste?.id) return { ok: false, erreur: 'ERREUR_SERVEUR' };
  // L'appareil ne reçoit plus les notifications de la dernière personne connectée.
  await couperPushAppareil();
  ecrirePoste({
    posteId: String(r.poste.id),
    jeton: r.jeton,
    expireLe: r.poste.expire_le || null,
    etablissementId: String(r.poste.etablissement_id),
    nom: r.poste.nom || nomAppareil(),
    etablissementNom: r.poste.etablissement_nom || '',
  });
  return { ok: true };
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
      personnes: Array.isArray(r.personnes) ? r.personnes : [],
    };
    if (JSON.stringify(maj) !== JSON.stringify(poste)) ecrirePoste(maj);
  }
  if (r.ok) return { ...r, personnes: Array.isArray(r.personnes) ? r.personnes : [] };
  return suivreErreurPoste(r);
}

// Ferme la session sur ce poste seulement : les autres appareils de la
// personne restent ouverts. Fermer ne demande pas le réseau : sans lui, ou
// sans réponse du serveur sous quelques secondes, le jeton de session quitte
// le poste quand même. Le serveur coupe la session à sa borne de 4 h.
const ATTENTE_FERMETURE_MS = 4000;

async function fermerSessionLocale() {
  let fermee = false;
  if (!horsLigne()) {
    let minuteur = null;
    try {
      const delai = new Promise((resoudre) => {
        minuteur = setTimeout(() => resoudre({ error: 'DELAI' }), ATTENTE_FERMETURE_MS);
      });
      const r = await Promise.race([supabase.auth.signOut({ scope: 'local' }), delai]);
      fermee = !r?.error;
    } catch {
      fermee = false;
    } finally {
      clearTimeout(minuteur);
    }
  }
  if (!fermee) removeStorageKeys([AUTH_STORAGE_KEY]);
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

// Session ouverte par mot de passe : choisir ou changer son code à 4 chiffres,
// le même pour entrer et pour pointer à la borne. Une session PIN reçoit
// SESSION_PIN ; un code trop simple, ou un compte de consultant, PIN_REFUSE.
export function changerMonPin(nouveauPin) {
  return appelerConnexionPin('changer_pin', { nouveau_pin: nouveauPin });
}

// ── Changer de personne ─────────────────────────────────────────────────────
// La session se ferme sur ce poste, rien de la personne ne reste lisible, puis
// l'app repart de zéro sur la liste des prénoms. Avec ou sans réseau : seule
// l'entrée de la personne suivante attend le serveur.

let changementEnCours = false;

async function repartirSurLaListe() {
  fermeture.poser(true);
  try {
    await fermerSessionLocale();
    await purgerSessionAppareil();
    // La personne suivante arrive sur sa propre page d'accueil.
    removeStorageKeys([UI_STORAGE_KEYS.page]);
  } finally {
    window.location.reload();
  }
}

export async function changerDePersonne() {
  if (changementEnCours) return;
  changementEnCours = true;
  await repartirSurLaListe();
}

// ── Fin de la session PIN ───────────────────────────────────────────────────
// La marque de session (sessionAppareil.js) dit quand la session se ferme.
// Elle se ferme sur ce poste, avec ou sans réseau :
// - à l'heure de fin rendue par confirmer (4 h, heure de Zurich) ;
// - si cette heure n'est pas arrivée dans les 2 minutes qui suivent
//   l'ouverture (application coupée entre le code et la confirmation) : une
//   session que le poste n'a jamais vue bornée ne reste pas ouverte ;
// - si la marque nomme une autre personne que la session.
// Le serveur coupe de son côté les sessions confirmées et celles ouvertes par
// code puis jamais confirmées (purge de 4 h 05).

function etatSessionPin(userId, maintenant = Date.now()) {
  const m = lireSessionPin();
  if (!m) return { etat: 'aucune' };
  if (m.userId && String(m.userId) !== String(userId)) return { etat: 'a-fermer' };
  if (m.userId && m.expireLe) {
    const fin = Date.parse(m.expireLe);
    if (!Number.isFinite(fin) || maintenant >= fin) return { etat: 'a-fermer' };
    return { etat: 'ouverte', dans: fin - maintenant };
  }
  const reste = Number(m.depuis) + DELAI_OUVERTURE_PIN_MS - maintenant;
  return reste > 0 ? { etat: 'ouverte', dans: reste } : { etat: 'a-fermer' };
}

// Lu au rendu : l'app ne montre rien d'une session à fermer.
export function sessionPinAFermer(userId) {
  return etatSessionPin(userId).etat === 'a-fermer';
}

export function surveillerFinSessionPin(userId) {
  if (!lireSessionPin()) return () => {};
  let minuteur = null;
  const verifier = () => {
    clearTimeout(minuteur);
    const { etat, dans } = etatSessionPin(userId);
    if (etat === 'a-fermer') changerDePersonne();
    else if (etat === 'ouverte') minuteur = setTimeout(verifier, Math.min(dans + 1000, 2147483647));
  };
  verifier();
  // Une tablette en veille fige les minuteurs : la fin se rejoue au réveil.
  const surVisible = () => { if (document.visibilityState === 'visible') verifier(); };
  document.addEventListener('visibilitychange', surVisible);
  return () => {
    clearTimeout(minuteur);
    document.removeEventListener('visibilitychange', surVisible);
  };
}

// Sans session gardée sur l'appareil, aucune marque ne reste : une marque ne
// vaut que pour l'ouverture en cours ou pour la session qu'elle borne. Restée
// d'une ouverture interrompue, elle fermerait la session suivante. Au
// démarrage hors ligne, la session expirée reste dans le stockage, et sa
// marque avec elle : la fin se rejoue au retour du réseau.
// Une session fermée par le serveur (balayage de 5 minutes, poste révoqué
// depuis un autre appareil, nouveau code) arrive ici par un renouvellement
// refusé, sans passer par le changement de personne. Sur une tablette
// verrouillée, il fait alors la purge et le rechargement : la personne
// suivante ne relit rien de la précédente, ni dans le stockage ni en mémoire.
// Il part hors du rappel d'auth, qui n'attend rien de Supabase. Au démarrage,
// une marque restée sans session (session fermée pendant que l'app dormait,
// ou ouverture interrompue) demande la même purge ; la page est neuve.
export function installerNettoyageMarquePin() {
  try {
    const { data } = supabase.auth.onAuthStateChange((evenement) => {
      if (evenement !== 'SIGNED_OUT' && evenement !== 'INITIAL_SESSION') return;
      if (ouvertureEnCours() || readText(AUTH_STORAGE_KEY, '')) return;
      if (evenement === 'SIGNED_OUT' && lirePoste()) {
        setTimeout(changerDePersonne, 0);
        return;
      }
      if (lireSessionPin()) purgerSessionAppareil();
    });
    return () => data?.subscription?.unsubscribe();
  } catch {
    return () => {};
  }
}

// ── RPC des postes et des codes ─────────────────────────────────────────────
// Un refus porte son code dans error.message (DROIT_REFUSE, AAL2_REQUIS,
// SESSION_PIN, POSTE_INCONNU, POSTE_REVOQUE, PERSONNE_REFUSEE) : il remonte en
// err.code.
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

// Gestes gardés par la base (changer l'accès de l'établissement, renouveler,
// révoquer un appareil, créer un code), décision du 11.12.2026 : le consultant
// avec la double authentification (sinon AAL2_REQUIS), le patron connecté par
// mot de passe, sans elle. Une session PIN ne les fait jamais (SESSION_PIN) et
// l'écran ne les y propose pas. La base refuse d'elle-même.
export function gestesPermis(role, niveau, sessionPin) {
  if (sessionPin) return false;
  return role === 'consultant' ? niveau === 'aal2' : role === 'patron';
}

// Accès de l'établissement : { identifiant, maj_le, derniere_ouverture_le }, ou
// null quand la maison n'en a pas. Le mot de passe n'est jamais relu : la base
// n'en garde que l'empreinte.
export async function lireAccesEtablissement(etablissementId) {
  return objet(await appelerRpc(() => supabase.rpc('etablissement_acces_lire', { p_etablissement_id: String(etablissementId) })));
}

// motDePasse vide : celui en place reste. Changer l'accès ne ferme aucun
// appareil déjà connecté.
export async function definirAccesEtablissement(etablissementId, identifiant, motDePasse) {
  return objet(await appelerRpc(() => supabase.rpc('etablissement_acces_definir', {
    p_etablissement_id: String(etablissementId), p_identifiant: String(identifiant || '').trim(), p_mot_de_passe: motDePasse || null,
  })));
}

export async function retirerAccesEtablissement(etablissementId) {
  await appelerRpc(() => supabase.rpc('etablissement_acces_retirer', { p_etablissement_id: String(etablissementId) }));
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

// Mêmes règles qu'en base : 60 caractères au plus, nom vide : « Tablette ».
// Cette tablette renommée ici prend son nouveau nom tout de suite.
export async function renommerPoste(posteId, nom) {
  const propre = (nom || '').trim().slice(0, 60);
  await appelerRpc(() => supabase.rpc('poste_renommer', { p_poste_id: String(posteId), p_nom: propre }));
  const local = lirePoste();
  if (local && String(local.posteId) === String(posteId)) ecrirePoste({ ...local, nom: propre || 'Tablette' });
  return propre || 'Tablette';
}

export async function listerPostes(etablissementId) {
  return liste(await appelerRpc(() => supabase.rpc('postes_lister', { p_etablissement_id: String(etablissementId) })));
}

// Les comptes masqués de l'établissement : identifiants des personnes qui ne
// s'affichent ni à la connexion ni à la borne. Tous les autres s'affichent.
export async function lireComptesMasques(etablissementId) {
  return liste(await appelerRpc(() => supabase.rpc('connexion_masques_lire', { p_etablissement_id: String(etablissementId) }))).map(String);
}

// Les personnes masquées dans le Planning (« Gérer », « Personnes masquées ») :
// la base les retire aussi de la connexion et de la borne.
export async function lireMasquesPlanning(etablissementId) {
  return liste(await appelerRpc(() => supabase.from('planning_masques').select('user_id').eq('etablissement_id', String(etablissementId)))).map((m) => String(m.user_id));
}

export async function definirComptesMasques(etablissementId, userIds) {
  return liste(await appelerRpc(() => supabase.rpc('connexion_masques_definir', {
    p_etablissement_id: String(etablissementId), p_user_ids: (userIds || []).map(String),
  }))).map(String);
}

// Le code d'invitation n'est rendu qu'une fois et remplace le précédent. Le code
// PIN en place reste valable jusqu'à ce que la personne en choisisse un autre.
export async function inviterPin(userId, etablissementId) {
  const d = objet(await appelerRpc(() => supabase.rpc('pin_inviter', { p_user_id: String(userId), p_etablissement_id: String(etablissementId) })));
  if (!d?.code) throw erreurCode('ERREUR_SERVEUR');
  return { code: String(d.code), expireLe: d.expire_le || null };
}

// Efface tout de suite le code PIN d'une personne et ferme ses sessions
// ouvertes par code. Son compte reste affiché.
export async function effacerPin(userId, etablissementId) {
  await appelerRpc(() => supabase.rpc('pin_effacer', { p_user_id: String(userId), p_etablissement_id: String(etablissementId) }));
}

// Mon propre code : { defini, maj_le }.
export async function etatDeMonPin() {
  return objet(await appelerRpc(() => supabase.rpc('pin_mon_etat'))) || { defini: false, maj_le: null };
}

export async function personnesPinMaison(etablissementId) {
  return liste(await appelerRpc(() => supabase.rpc('pin_personnes_maison', { p_etablissement_id: String(etablissementId) })));
}
