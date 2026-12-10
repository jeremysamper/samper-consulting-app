import { createClient } from '@supabase/supabase-js';
import { getBrowserWindow, readLegacyGlobal } from '../legacy/legacyApi.js';
import { configureNetProbe, resilientFetch } from './netResilience.js';

function readLegacyConfig() {
  return readLegacyGlobal('SUPABASE_CONFIG') || {};
}

function readEnvConfig() {
  return {
    url: import.meta.env.VITE_SUPABASE_URL,
    anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY
  };
}

// Fallback public - mêmes valeurs que components/config.js (la clé anon est
// publique par design, la sécurité repose sur la RLS). Sans lui, l'app Vite
// jette au chargement du module sur toute machine sans .env → écran blanc
// silencieux. Un .env local reste prioritaire pour pointer ailleurs.
const FALLBACK_CONFIG = {
  url: 'https://ppmtoiqgajwcdkbnrcll.supabase.co',
  anonKey: 'sb_publishable_Vp4K1VX34PBe4lID0qFS1w_JD2sc5Ov'
};

export function getSupabaseConfig() {
  // Mode démo (src/demo, page /demo) : un Supabase simulé dans le navigateur,
  // posé avant tout import de ce module. Jamais présent dans l'app réelle.
  const demo = readLegacyGlobal('SAMPER_DEMO_SUPABASE');
  if (demo?.url && demo?.anonKey) return { url: demo.url, anonKey: demo.anonKey, source: 'demo' };

  const env = readEnvConfig();
  const legacy = readLegacyConfig();

  const url = env.url || legacy.url || FALLBACK_CONFIG.url;
  const anonKey = env.anonKey || legacy.anonKey || FALLBACK_CONFIG.anonKey;
  const source = env.url && env.anonKey ? 'env' : legacy.url && legacy.anonKey ? 'legacy' : 'fallback';

  return { url, anonKey, source };
}

export function getSupabaseConfigState() {
  const config = getSupabaseConfig();

  return {
    ready: config.source !== 'missing',
    source: config.source
  };
}

const config = getSupabaseConfig();

if (config.source === 'fallback') {
  console.info('[Supabase] Config fallback utilisée (pas de .env ni window.SUPABASE_CONFIG).');
}

// ─── Empreinte des marqueurs d'auth présents dans l'URL d'arrivée ──────────
// À lire ICI, avant createClient : dès que supabase-js a consommé le lien de
// réinitialisation, il efface le fragment (#access_token=…&type=recovery) de la
// barre d'adresse. Sans cette photo prise au tout premier import du module,
// l'app ne saurait plus, une fois React monté, qu'elle a été ouverte depuis un
// mail « mot de passe oublié ».
function readLandingAuthFlags() {
  const browserWindow = getBrowserWindow();
  const empty = { recovery: false, errorCode: null, errorDescription: null };
  if (!browserWindow?.location) return empty;

  const hash = new URLSearchParams(String(browserWindow.location.hash || '').replace(/^#/, ''));
  const query = new URLSearchParams(String(browserWindow.location.search || ''));

  // reset=true est NOTRE marqueur (posé dans redirectTo). Contrairement au
  // fragment, il survit aux deux flows (implicite et PKCE) ET au cas d'erreur :
  // sur lien périmé, Supabase renvoie un #error=… sans aucun type=recovery.
  const recovery = query.get('reset') === 'true'
    || hash.get('type') === 'recovery'
    || query.get('type') === 'recovery';

  // Lien expiré ou déjà utilisé : retour sur redirectTo avec
  // #error=access_denied&error_code=otp_expired&error_description=…
  //
  // Une erreur n'est retenue QUE si elle vient du fragment (c'est là que GoTrue
  // pose les siennes) ou qu'elle accompagne notre marqueur reset=true. Sans ce
  // garde-fou, n'importe quel ?error=… d'un autre flux ouvrirait l'écran de
  // réinitialisation devant un utilisateur qui n'a rien demandé.
  const fromQuery = query.get('reset') === 'true';
  const errorCode = hash.get('error_code') || hash.get('error')
    || (fromQuery ? (query.get('error_code') || query.get('error')) : null)
    || null;
  const errorDescription = hash.get('error_description')
    || (fromQuery ? query.get('error_description') : null)
    || null;

  return { recovery, errorCode, errorDescription };
}

const LANDING_AUTH_FLAGS = readLandingAuthFlags();

/** Marqueurs d'auth lus dans l'URL au démarrage (voir readLandingAuthFlags). */
export function getLandingAuthFlags() {
  return LANDING_AUTH_FLAGS;
}

/**
 * URL de retour du mail de réinitialisation. Elle doit être servie par l'app :
 * en prod tout est réécrit vers index.html (copie de vite-index.html au build),
 * en dev seul /vite-index.html porte l'app React.
 * Le `?reset=true` est ce qui déclenche l'écran « nouveau mot de passe ».
 */
export function buildPasswordResetRedirectUrl() {
  const browserWindow = getBrowserWindow();
  if (!browserWindow?.location) return undefined;
  const currentPath = browserWindow.location.pathname || '/';
  const resetPath = currentPath.includes('vite-index.html') ? '/vite-index.html' : '/';
  return `${browserWindow.location.origin}${resetPath}?reset=true`;
}

configureNetProbe({ url: config.url, apikey: config.anonKey });

export const AUTH_STORAGE_KEY = 'samper-auth';

/**
 * Utilisateur de la session PERSISTÉE par supabase-js, lu sans passer par le
 * client (donc sans réseau ni verrou). auth-js n'efface cette entrée que sur
 * une vraie fin de session (déconnexion, refresh token révoqué) : tant qu'elle
 * existe, un getSession() qui rend null veut dire « refresh impossible pour
 * l'instant » (réseau), pas « déconnecté ».
 */
export function readPersistedAuthUser() {
  try {
    const raw = getBrowserWindow()?.localStorage?.getItem(AUTH_STORAGE_KEY);
    const user = raw ? JSON.parse(raw)?.user : null;
    return user?.id ? user : null;
  } catch {
    return null;
  }
}

export const supabase = createClient(config.url, config.anonKey, {
  // fetch borné + porte de grâce au réveil, pour auth, PostgREST, storage et
  // functions d'un coup. Sans lui, un refresh de JWT parti sur un réseau pas
  // encore remonté ne se réglait jamais : auth-js gardait son verrou et toute
  // l'app restait en chargement infini jusqu'à être tuée (src/services/netResilience.js).
  global: { fetch: resilientFetch },
  auth: {
    persistSession: true,       // session conservée dans localStorage entre les ouvertures PWA
    autoRefreshToken: true,     // refresh silencieux du token - pas de reconnexion manuelle
    detectSessionInUrl: true,   // pour les magic links (si activés plus tard)
    storageKey: AUTH_STORAGE_KEY, // clé dédiée dans localStorage - évite les conflits multi-projet
  },
  realtime: {
    params: { eventsPerSecond: 10 }
  }
});

// ─────────────────────────────────────────
// Dédup in-flight + TTL court pour les lectures d'AMORÇAGE (boot)
// ─────────────────────────────────────────
// Même mécanique que le cache #4 (promesse partagée + TTL court + invalidation),
// mais placée ICI : c'est le module commun aux DEUX couches (services typés
// ci-dessous ET bridge legacySupabase). Les chemins redondants du login
// (useAuth, useCurrentEtablissement, hydrate, AppLayout) partagent ainsi UNE
// seule requête par endpoint au lieu de la refaire chacun de leur côté.
// Le fetcher DOIT throw sur erreur (pas de cache empoisonné) ; chaque appelant
// garde sa propre gestion d'erreur autour de l'appel.
const BOOT_READ_TTL = 8000;
const _bootReadCache = new Map(); // key -> { ts, promise }

export function bootDedupeRead(key, fetcher, ttl = BOOT_READ_TTL) {
  const hit = _bootReadCache.get(key);
  if (hit && (Date.now() - hit.ts) < ttl) return hit.promise;
  const promise = Promise.resolve()
    .then(fetcher)
    .catch((err) => { _bootReadCache.delete(key); throw err; });
  _bootReadCache.set(key, { ts: Date.now(), promise });
  return promise;
}

// Invalide une clé exacte, toutes les clés d'un préfixe, ou tout (sans argument).
export function invalidateBootRead(prefix) {
  if (prefix === undefined) { _bootReadCache.clear(); return; }
  for (const k of _bootReadCache.keys()) {
    if (k === prefix || k.startsWith(prefix)) _bootReadCache.delete(k);
  }
}

export const authService = {
  async signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  },

  async resetPassword(email) {
    const redirectTo = buildPasswordResetRedirectUrl();
    const { data, error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    return data;
  },

  // Pose le nouveau mot de passe du compte connecté. Deux appelants :
  // l'écran de récupération (session ouverte par le lien du mail) et la modale
  // « changer mon mot de passe » de l'app.
  async updatePassword(newPassword) {
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    return data;
  },

  // Revérifie le mot de passe actuel avant un changement volontaire : sans ça,
  // un appareil laissé déverrouillé en cuisine suffirait à prendre le compte.
  async verifyPassword(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return true;
  },

  async getSession() {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return data.session;
  },

  onAuthChange(callback) {
    const { data } = supabase.auth.onAuthStateChange((event, session) => callback(event, session));
    return () => data.subscription.unsubscribe();
  },

  // ─── Double authentification (TOTP) ───
  // Session aal1 d'un compte qui a un facteur vérifié : renvoie l'id du facteur
  // TOTP dont le code est dû, sinon null. Lecture locale (jeton et facteurs de
  // la session enregistrée), aucune requête ; un compte sans facteur s'arrête
  // à la première ligne, sans même lire le niveau.
  async pendingTotpFactorId(session) {
    const factor = (session?.user?.factors || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
    if (!factor) return null;
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    if (data?.currentLevel !== 'aal1' || data?.nextLevel !== 'aal2') return null;
    return factor.id;
  },

  async listTotpFactors() {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw error;
    return {
      verified: data?.totp || [],
      unverified: (data?.all || []).filter((f) => f.factor_type === 'totp' && f.status !== 'verified'),
    };
  },

  // Nouveau facteur. Les inscriptions laissées en plan (code jamais saisi) sont
  // retirées d'abord : elles ne servent à rien et Supabase en limite le nombre.
  async enrollTotp() {
    const { unverified } = await authService.listTotpFactors();
    for (const factor of unverified) {
      try { await supabase.auth.mfa.unenroll({ factorId: factor.id }); } catch (err) {
        console.warn('[MFA] facteur non vérifié impossible à retirer', err);
      }
    }
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      issuer: 'Samper Consulting',
      // Jamais affiché ; unique parce que Supabase refuse deux facteurs du même nom.
      friendlyName: `Samper ${new Date().toISOString()}`,
    });
    if (error) throw error;
    // auth-js colle le SVG brut derrière « data:image/svg+xml;utf-8, » : un « # »
    // y couperait l'image. On le réencode pour ne pas dépendre de son contenu.
    const prefix = 'data:image/svg+xml;utf-8,';
    const qr = data.totp.qr_code || '';
    const qrCode = qr.startsWith(prefix) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.slice(prefix.length))}` : qr;
    return { id: data.id, qrCode, secret: data.totp.secret };
  },

  // Défi + vérification. Un code juste fait passer la session en aal2
  // (événement MFA_CHALLENGE_VERIFIED).
  async verifyTotp(factorId, code) {
    const { data, error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (error) throw error;
    return data;
  },

  async unenrollFactor(factorId) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) throw error;
  }
};

function mapProfileFromDB(row) {
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    prenom: row.prenom,
    nom: row.nom,
    role: row.role,
    poste: row.poste,
    avatar: row.avatar || `${row.prenom?.[0] || ''}${row.nom?.[0] || ''}`.toUpperCase(),
    actif: row.actif,
    etablissementIds: row.etablissement_ids || row.etablissementIds || []
  };
}

function mapEtablissementFromDB(row) {
  if (!row) return null;

  return {
    id: row.id,
    nom: row.nom,
    type: row.type,
    adresse: row.adresse,
    tel: row.tel,
    email: row.email,
    couleur: row.couleur,
    actif: row.actif,
    notes: row.notes,
    ccntHeuresSemaine: row.ccnt_heures_semaine,
    logo_url: row.logo_url,
    // Modules proposés dans le menu (null = tous, cf. isModuleActiveForEtab).
    modulesActifs: Array.isArray(row.modules_actifs) ? row.modules_actifs : null
  };
}

export const profileService = {
  async getProfile(userId) {
    const data = await bootDedupeRead('profile:' + userId, async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw error;
      return data;
    });
    return mapProfileFromDB(data);
  },

  async listProfiles() {
    const data = await bootDedupeRead('profiles:all', async () => {
      const { data, error } = await supabase.from('profiles').select('*').order('nom');
      if (error) throw error;
      return data || [];
    });
    return data.map(mapProfileFromDB);
  },

  // « Mon compte » : prénom, nom et initiales de SON propre profil. Le trigger
  // profiles_verrou_champs_sensibles refuse côté base tout le reste (rôle,
  // établissements, statut, e-mail) hors consultant.
  async updateOwnIdentity(userId, { prenom, nom, avatar }) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ prenom, nom, avatar })
      .eq('id', userId)
      .select()
      .single();
    if (error) throw error;
    invalidateBootRead('profile:');
    invalidateBootRead('profiles:all');
    return mapProfileFromDB(data);
  },

  // Téléphone : table profile_contacts, lisible par soi, le consultant et le
  // patron d'un établissement commun, pas par les collègues (migration
  // 20260928_profile_contacts).
  async getOwnContact(userId) {
    const { data, error } = await supabase
      .from('profile_contacts')
      .select('tel')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return { tel: data?.tel || '' };
  },

  // Tous les numéros lisibles par l'appelant (RLS) : le consultant voit tout,
  // un patron ceux de ses établissements, les autres seulement le leur.
  // → { [userId]: tel }
  async listContacts() {
    const { data, error } = await supabase.from('profile_contacts').select('user_id, tel');
    if (error) throw error;
    return Object.fromEntries((data || []).filter((row) => row.tel).map((row) => [row.user_id, row.tel]));
  },

  async saveOwnContact(userId, tel) {
    const { error } = await supabase
      .from('profile_contacts')
      .upsert({ user_id: userId, tel: tel || null, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw error;
  }
};

export const settingsService = {
  async getUserSetting(key) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const { data, error } = await supabase
      .from('user_settings')
      .select('value')
      .eq('user_id', session.user.id)
      .eq('key', key)
      .maybeSingle();

    if (error) throw error;
    return data?.value ?? null;
  },

  async setUserSetting(key, value) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const payload = {
      user_id: session.user.id,
      key,
      value,
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from('user_settings')
      .upsert(payload, { onConflict: 'user_id,key' })
      .select()
      .single();

    if (error) throw error;
    return data;
  }
};

export const etablissementService = {
  async listForUser(user) {
    // La requête brute (tous les établissements) est partagée via le cache boot ;
    // le filtre par utilisateur s'applique APRÈS (côté client), hors cache.
    const data = await bootDedupeRead('etablissements:all', async () => {
      const { data, error } = await supabase.from('etablissements').select('*').order('nom');
      if (error) throw error;
      return data || [];
    });

    const rows = data.map(mapEtablissementFromDB);
    if (!user?.etablissementIds?.length) return rows;
    return rows.filter((etab) => user.etablissementIds.includes(etab.id));
  },

  async updateLogo(etabId, logoDataUrl) {
    const { error } = await supabase
      .from('etablissements')
      .update({ logo_url: logoDataUrl })
      .eq('id', etabId);

    if (error) throw error;
  }
};

export const supabaseService = {
  client: supabase,
  auth: authService,
  profiles: profileService,
  settings: settingsService,
  etablissements: etablissementService
};
