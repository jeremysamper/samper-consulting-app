import { setLegacySB } from '../legacy/legacyApi.js';
import { toutesLesPages } from '../utils/lirePages.js';
import { bootDedupeRead, buildPasswordResetRedirectUrl, getSupabaseConfig, invalidateBootRead, supabase } from './supabase.js';
import { resilientFetch } from './netResilience.js';
import { subscribeResume } from './resumeCoordinator.js';
import { readText, writeText } from '../utils/storage.js';

// ═══════════════════════════════════════════════════════════════
// MODULE SUPABASE - Client + helpers pour auth et data
// ═══════════════════════════════════════════════════════════════
// Vite compatibility layer: keeps the legacy SB API while using the central
// Supabase client from services/supabase.js.
// ═══════════════════════════════════════════════════════════════

// Durée de vie en jours : entier strictement positif, comme les CHECK SQL
// (recettes_duree_vie_*_positive). Une saisie vide ou aberrante retombe sur le
// défaut plutôt que de faire échouer l'enregistrement de toute la recette.
function joursValides(value, defaut) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : defaut;
}

// ═══════════════════════════════════════════════════════════════
// RÉVEIL DE L'APPAREIL - re-jouer les refetch des modules montés
// ═══════════════════════════════════════════════════════════════
// Une tablette mise en veille (ou laissée de côté une heure) perd son canal
// realtime et peut voir son JWT expirer. Au réveil, plus aucun event Postgres
// n'arrive : les modules restent sur les données d'avant la veille - ou sur un
// écran vide si la lecture du réveil a échoué. Comme le shell garde les 3
// derniers modules visités montés, l'écran reste figé jusqu'au rechargement de
// l'app. C'était la cause du bug « Aucune carte » de Cartes & Recettes.
//
// On rejoue donc les refetch enregistrés par subscribeReload quand l'appareil
// revient. C'est sûr par construction : le contrat de subscribeReload est
// justement que reloadFn soit un refetch complet et idempotent.
//
// QUAND rejouer est décidé par src/services/resumeCoordinator.js, commun avec
// le hook useResumeRefresh : réveil, retour en ligne, réseau revenu après un
// échec - et seulement une fois la session saine. Hors-ligne il ne rejoue RIEN :
// les lectures du bridge rendent [] en cas d'échec, un refetch sans réseau
// remplacerait des données encore affichées par du vide.

export function installLegacySupabase() {
  const client = supabase;

  // Cache mémoire des user_settings de l'utilisateur courant (Map<key, value>).
  // null = pas hydraté. Hydraté via db.loadAllUserSettings() après login.
  // Vidé via db.clearUserSettingsCache() au logout.
  let _userSettingsCache = null;

  // ─────────────────────────────────────────
  // ÉCHEC DE LECTURE : silencieux par défaut, remontable en mode strict
  // ─────────────────────────────────────────
  // Historiquement toutes les lectures de liste renvoient [] quand la requête
  // échoue. Résultat : un 401 (JWT expiré pendant la veille d'une tablette) ou
  // une coupure réseau est indiscernable d'un établissement réellement vide, et
  // l'écran annonce « Aucune carte » alors que les données existent en base.
  // `{ strict: true }` fait remonter l'erreur : l'appelant garde sa dernière
  // liste valide, affiche un état « indisponible » et réessaie.
  // À utiliser dans tout nouvel appel ; le défaut reste [] pour ne pas casser
  // les appelants historiques qui n'ont pas de gestion d'erreur.
  function _readFailed(label, error, strict) {
    console.error(label, error);
    if (strict) throw error;
    return [];
  }


  // Relation absente : la migration qui crée la table n'est pas encore
  // appliquée. Ce n'est PAS un échec de lecture : aucun réessai ne la fera
  // apparaître, et l'appelant doit voir un référentiel vide plutôt qu'un état
  // « indisponible » permanent. Distinction indispensable dès qu'une lecture
  // passe en strict sur une table déployée après le front.
  const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);
  const _relationAbsente = (error) => RELATION_ABSENTE.has(error?.code);

  // Colonne absente : même logique que RELATION_ABSENTE, à la colonne près. Sert
  // aux écritures qui portent un champ ajouté par une migration pas encore
  // appliquée : l'appelant réécrit sans ce champ au lieu de perdre la saisie.
  // 42703 = undefined_column (Postgres), PGRST204 = colonne inconnue du cache
  // de schéma PostgREST.
  const _colonneAbsente = (error, colonne) => (
    (error?.code === '42703' || error?.code === 'PGRST204') &&
    new RegExp(`\\b${colonne}\\b`).test(String(error?.message || ''))
  );

  // ─────────────────────────────────────────
  // CACHE COURT + DÉDUP IN-FLIGHT pour les lectures lourdes
  // ─────────────────────────────────────────
  // Objectif : absorber les clics rapides entre modules qui chargent tous la
  // même grosse liste (produits 800+ lignes + jointures). Deux montages
  // rapprochés partagent UNE seule requête réseau + UN seul remap.
  //
  // Garde-fous :
  //   - clé par etabId : aucune fuite inter-établissement (cacheKey = name:etabId).
  //   - TTL court (3 s) : juste de quoi couvrir une rafale de navigation.
  //   - invalidation IMMÉDIATE sur écriture locale (upsert/delete) → l'utilisateur
  //     voit sa saisie tout de suite, jamais l'ancienne liste.
  //   - invalidation par event realtime via le MÊME flux que subscribeReload
  //     (cf. _invalidateForTables appelé dans schedule()) → un seul chemin de
  //     rafraîchissement, pas de divergence cache/realtime.
  const READ_CACHE_TTL = 3000;
  const _readCache = new Map(); // cacheKey -> { ts, promise }

  const _cacheKey = (name, etabId) => `${name}:${etabId || '∅'}`;

  // Lecture dédupée + mise en cache courte. fetcher() n'est appelé qu'en cas de
  // miss ou d'entrée expirée ; sinon on renvoie la promesse en vol / récente.
  function _cachedRead(name, etabId, fetcher) {
    const key = _cacheKey(name, etabId);
    const hit = _readCache.get(key);
    if (hit && (Date.now() - hit.ts) < READ_CACHE_TTL) return hit.promise;
    const promise = Promise.resolve()
      .then(fetcher)
      .then((result) => {
        // DEV uniquement : on gèle le tableau mis en cache. Comme la promesse est
        // partagée entre appelants concurrents (dédup in-flight), une mutation en
        // place (.push/.sort/.splice) corromprait la vue de TOUS les modules.
        // Object.freeze transforme cette régression silencieuse en erreur bruyante.
        if (import.meta.env?.DEV && Array.isArray(result)) Object.freeze(result);
        return result;
      })
      .catch((err) => { _readCache.delete(key); throw err; }); // erreur → pas de cache empoisonné
    _readCache.set(key, { ts: Date.now(), promise });
    return promise;
  }

  // Invalide une entrée précise (name+etabId) ou toutes les entrées d'un name.
  function _invalidateRead(name, etabId) {
    if (etabId === undefined) {
      for (const k of _readCache.keys()) if (k.startsWith(name + ':')) _readCache.delete(k);
    } else {
      _readCache.delete(_cacheKey(name, etabId));
    }
  }

  // Map table Supabase → cache(s) à invalider quand un event realtime arrive.
  // produits embarque le nom du fournisseur + les prix (produit_fournisseurs),
  // donc un changement sur l'une de ces 3 tables doit rafraîchir le cache produits.
  const _CACHE_FOR_TABLE = {
    produits: 'produits',
    produit_fournisseurs: 'produits',
    fournisseurs: 'produits',
  };
  function _invalidateForTables(tables) {
    for (const t of tables) {
      const name = _CACHE_FOR_TABLE[t];
      if (name) _invalidateRead(name); // cache produits #4 (toutes entrées du name)
      // Cache boot (cross-couche) : un event realtime sur etablissements/profiles
      // doit le rafraîchir, sinon le reload débouncé servirait une version périmée.
      if (t === 'etablissements') invalidateBootRead('etablissements:all');
      if (t === 'profiles') { invalidateBootRead('profiles:all'); invalidateBootRead('profile:'); }
    }
  }

  // ─────────────────────────────────────────
  // AUTH helpers
  // ─────────────────────────────────────────
  const auth = {
    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data;
    },

    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    },

    async resetPassword(email) {
      // Même URL de retour que authService.resetPassword : c'est elle qui
      // déclenche l'écran « nouveau mot de passe » (src/hooks/usePasswordRecovery.js).
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: buildPasswordResetRedirectUrl()
      });
      if (error) throw error;
    },

    async getSession() {
      const { data: { session } } = await client.auth.getSession();
      return session;
    },

    onAuthChange(callback) {
      return client.auth.onAuthStateChange((event, session) => callback(event, session));
    },
  };

  // ─────────────────────────────────────────
  // DB helpers
  // ─────────────────────────────────────────
  const db = {
    async getProfile(userId) {
      const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (error) { console.error('[getProfile]', error); return null; }
      return data;
    },

    async listProfiles() {
      // Clé 'profiles:all' partagée avec profileService.listProfiles (cross-couche).
      try {
        return await bootDedupeRead('profiles:all', async () => {
          const { data, error } = await client.from('profiles').select('*').order('nom');
          if (error) throw error;
          return data || [];
        });
      } catch (e) { console.error('[listProfiles]', e); return []; }
    },

    async createProfile(profile) {
      // profil.id = auth.users.id déjà créé via signUp
      const { data, error } = await client.from('profiles').insert(profile).select().single();
      if (error) throw error;
      invalidateBootRead('profiles:all'); invalidateBootRead('profile:');
      return data;
    },

    async updateProfile(id, updates) {
      const { data, error } = await client.from('profiles').update(updates).eq('id', id).select().single();
      if (error) throw error;
      invalidateBootRead('profiles:all'); invalidateBootRead('profile:');
      return data;
    },

    async deleteProfile(id) {
      const { error } = await client.from('profiles').delete().eq('id', id);
      if (error) throw error;
      invalidateBootRead('profiles:all'); invalidateBootRead('profile:');
    },

    async listEtablissements() {
      // Clé 'etablissements:all' partagée avec etablissementService.listForUser
      // (cross-couche) : hydrate + AppLayout + useCurrentEtablissement = 1 requête.
      try {
        return await bootDedupeRead('etablissements:all', async () => {
          const { data, error } = await client.from('etablissements').select('*').order('nom');
          if (error) throw error;
          return data || [];
        });
      } catch (e) { console.error('[listEtablissements]', e); return []; }
    },

    async upsertEtablissement(etab) {
      const { data, error } = await client.from('etablissements').upsert(etab).select().single();
      if (error) throw error;
      invalidateBootRead('etablissements:all'); // saisie visible immédiatement
      return data;
    },

    async deleteEtablissement(id) {
      const { error } = await client.from('etablissements').delete().eq('id', id);
      if (error) throw error;
      invalidateBootRead('etablissements:all');
    },

    async listPermissions() {
      const { data, error } = await client.from('permissions').select('*');
      if (error) { console.error('[listPermissions]', error); return []; }
      // Retourner sous forme { consultant: {...}, patron: {...}, ... }
      const out = {};
      (data || []).forEach(r => { out[r.role_key] = r.perms; });
      return out;
    },

    async upsertPermissions(roleKey, perms) {
      const { error } = await client.from('permissions').upsert({ role_key: roleKey, perms });
      if (error) throw error;
    },

    // ── Droits réglés personne par personne (table permissions_utilisateurs)
    // Écarts d'une personne à son rôle, mêmes clés que `permissions`. Table
    // absente (migration pas encore appliquée) = aucun écart, pas une erreur.

    // Toutes les personnes (écran Rôles & accès, consultant) :
    // { [userId]: perms }. Lève en cas d'échec : l'écran ne doit pas
    // présenter « aucun écart » quand il n'a simplement pas pu lire.
    async listPermissionsUtilisateurs() {
      const { data, error } = await client.from('permissions_utilisateurs').select('user_id, perms');
      if (error) {
        if (_relationAbsente(error)) return {};
        throw error;
      }
      const out = {};
      (data || []).forEach((r) => { out[r.user_id] = r.perms || {}; });
      return out;
    },

    // Les écarts de la personne connectée. undefined si la lecture échoue :
    // l'appelant garde alors ce qu'il avait en cache.
    async getPermissionsUtilisateur(userId) {
      if (!userId) return {};
      const { data, error } = await client
        .from('permissions_utilisateurs')
        .select('perms')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) {
        if (_relationAbsente(error)) return {};
        console.error('[getPermissionsUtilisateur]', error);
        return undefined;
      }
      return data?.perms || {};
    },

    // Aucun écart = aucune ligne : revenir aux droits du rôle supprime la ligne.
    async setPermissionsUtilisateur(userId, perms) {
      const vide = !perms || Object.keys(perms).length === 0;
      const { error } = vide
        ? await client.from('permissions_utilisateurs').delete().eq('user_id', userId)
        : await client.from('permissions_utilisateurs').upsert({
          user_id: userId, perms, updated_at: new Date().toISOString(),
        });
      if (error) throw error;
    },

    async getSetting(key) {
      const { data, error } = await client.from('app_settings').select('value').eq('key', key).maybeSingle();
      if (error) { console.error('[getSetting]', error); return null; }
      return data?.value || null;
    },

    async setSetting(key, value) {
      const { error } = await client.from('app_settings').upsert({ key, value });
      if (error) throw error;
    },

    // ─── USER SETTINGS (préférences par utilisateur, synchronisées multi-device) ───
    // Stockage clé/valeur scopé sur auth.uid() via RLS.
    // Valeurs en JSONB : peuvent contenir bool, string, object…
    //
    // ARCHITECTURE CACHE :
    //   - _userSettingsCache : Map en mémoire, hydratée 1× au login via loadAllUserSettings()
    //   - getUserSettingSync(key) : lecture instantanée depuis cache (utiliser de préférence)
    //   - setUserSetting(key, val) : update optimiste cache + écriture DB en arrière-plan
    //   - subscribeUserSettings() : optionnel, pour synchroniser entre devices
    //
    // Les anciennes méthodes async (getUserSetting / getUserSettings) restent dispo
    // pour la rétro-compatibilité et les cas où le cache n'est pas encore hydraté.

    async loadAllUserSettings() {
      const { data: { session } } = await client.auth.getSession();
      const user = session?.user; // session locale (0 réseau) - l'id suffit, la RLS impose user_id côté serveur
      if (!user) {
        _userSettingsCache = new Map();
        return _userSettingsCache;
      }
      const { data, error } = await client
        .from('user_settings')
        .select('key, value')
        .eq('user_id', user.id);
      if (error) {
        console.error('[loadAllUserSettings]', error);
        _userSettingsCache = new Map();
        return _userSettingsCache;
      }
      _userSettingsCache = new Map((data || []).map(r => [r.key, r.value]));
      return _userSettingsCache;
    },

    // Lecture synchrone depuis le cache. Retourne undefined si pas hydraté ou clé absente.
    // À utiliser quand on est SÛR que loadAllUserSettings() a été appelé (après login).
    getUserSettingSync(key, defaultValue = null) {
      if (!_userSettingsCache) return defaultValue;
      const v = _userSettingsCache.get(key);
      return v === undefined ? defaultValue : v;
    },

    // True si le cache est hydraté (après login). Utile pour brancher les useEffect.
    isUserSettingsCacheReady() {
      return _userSettingsCache !== null;
    },

    // Vide le cache (à appeler au logout pour ne pas leak les settings d'un user à un autre).
    clearUserSettingsCache() {
      _userSettingsCache = null;
      _readCache.clear();      // cache produits #4
      invalidateBootRead();    // cache boot (etablissements/profiles) - purge au logout
    },

    // Lecture async classique. Utilise le cache si dispo, sinon fait l'appel DB.
    async getUserSetting(key) {
      if (_userSettingsCache) {
        return _userSettingsCache.get(key) ?? null;
      }
      const { data: { session } } = await client.auth.getSession();
      const user = session?.user; // session locale (0 réseau) - l'id suffit, la RLS impose user_id côté serveur
      if (!user) return null;
      const { data, error } = await client
        .from('user_settings')
        .select('value')
        .eq('user_id', user.id)
        .eq('key', key)
        .maybeSingle();
      if (error) { console.error('[getUserSetting]', key, error); return null; }
      return data?.value ?? null;
    },

    // Écriture : met à jour le cache IMMÉDIATEMENT (UX réactif) + envoie à la DB en arrière-plan.
    // Si la DB échoue, on log mais on garde la valeur en cache (next save retentera).
    async setUserSetting(key, value) {
      // Update optimiste du cache (lecture immédiate cohérente)
      if (_userSettingsCache) {
        _userSettingsCache.set(key, value);
      }
      const { data: { session } } = await client.auth.getSession();
      const user = session?.user; // session locale (0 réseau) - l'id suffit, la RLS impose user_id côté serveur
      if (!user) throw new Error('Connectez-vous pour continuer.');
      const { error } = await client
        .from('user_settings')
        .upsert({
          user_id: user.id,
          key,
          value, // jsonb : Supabase JS sérialise automatiquement
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,key' });
      if (error) throw error;
    },

    // Lecture multi-keys async classique (utilise le cache si dispo).
    // Retourne un objet { key1: value1, key2: value2 }
    async getUserSettings(keys) {
      if (_userSettingsCache) {
        const out = {};
        keys.forEach(k => {
          const v = _userSettingsCache.get(k);
          if (v !== undefined) out[k] = v;
        });
        return out;
      }
      const { data: { session } } = await client.auth.getSession();
      const user = session?.user; // session locale (0 réseau) - l'id suffit, la RLS impose user_id côté serveur
      if (!user) return {};
      const { data, error } = await client
        .from('user_settings')
        .select('key, value')
        .eq('user_id', user.id)
        .in('key', keys);
      if (error) { console.error('[getUserSettings]', error); return {}; }
      const out = {};
      (data || []).forEach(r => { out[r.key] = r.value; });
      return out;
    },

    // ─── LOGO ÉTABLISSEMENT ───
    // Le logo est stocké en data URL (base64) dans etablissements.logo_url.
    // Update partiel pour ne pas écraser les autres champs.
    async updateEtablissementLogo(etabId, logoDataUrl) {
      const { error } = await client
        .from('etablissements')
        .update({ logo_url: logoDataUrl })
        .eq('id', etabId);
      if (error) throw error;
      invalidateBootRead('etablissements:all');
    },

    // ─── SHIFTS (planning) ───
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    // depuis (inclus) et avant (exclu) : lecture bornée par date du planning
    // (lot E de l'audit du 09.12.2026), servie par idx_shifts_etab_date.
    async listShifts(etabId, { strict = false, depuis = null, avant = null } = {}) {
      // Par pages : le serveur ne rend jamais plus de 1000 lignes, et les plus
      // récentes tombaient au-delà (tri par date croissante).
      const { data, error } = await toutesLesPages((de, a) => {
        let q = client.from('shifts').select('*');
        if (etabId) q = q.eq('etablissement_id', etabId);
        if (depuis) q = q.gte('date', depuis);
        if (avant) q = q.lt('date', avant);
        return q.order('date').order('debut').order('id').range(de, a);
      });
      if (error) return _readFailed('[listShifts]', error, strict);
      return data || [];
    },

    async createShift(shift) {
      const payload = {
        id: shift.id || ('s' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: shift.etablissementId,
        user_id: shift.userId,
        date: shift.date,
        debut: shift.debut,
        fin: shift.fin,
        pause: shift.pause ?? 0,
        poste: shift.poste || null,
        type_shift: shift.typeShift || 'simple',
        statut: shift.statut || 'confirmé',
        pointage_debut: shift.pointageDebut || null,
        pointage_fin: shift.pointageFin || null,
        note: shift.note || null,
      };
      const { data, error } = await client.from('shifts').insert(payload).select().single();
      if (error) throw error;
      return data;
    },

    // Création en masse : une seule requête insert([...]) (saisie groupée).
    async createShifts(shifts) {
      const list = (shifts || []);
      if (list.length === 0) return [];
      const stamp = Date.now();
      const payload = list.map((shift, i) => ({
        id: shift.id || ('s' + stamp + '-' + i + '-' + Math.floor(Math.random() * 1000)),
        etablissement_id: shift.etablissementId,
        user_id: shift.userId,
        date: shift.date,
        debut: shift.debut,
        fin: shift.fin,
        pause: shift.pause ?? 0,
        poste: shift.poste || null,
        type_shift: shift.typeShift || 'simple',
        statut: shift.statut || 'confirmé',
        pointage_debut: shift.pointageDebut || null,
        pointage_fin: shift.pointageFin || null,
        note: shift.note || null,
      }));
      const { data, error } = await client.from('shifts').insert(payload).select();
      if (error) throw error;
      return data;
    },

    async updateShift(id, updates) {
      // Mapper les champs camelCase → snake_case
      const m = {};
      if ('userId' in updates) m.user_id = updates.userId;
      if ('etablissementId' in updates) m.etablissement_id = updates.etablissementId;
      if ('date' in updates) m.date = updates.date;
      if ('debut' in updates) m.debut = updates.debut;
      if ('fin' in updates) m.fin = updates.fin;
      if ('pause' in updates) m.pause = updates.pause;
      if ('poste' in updates) m.poste = updates.poste;
      if ('typeShift' in updates) m.type_shift = updates.typeShift;
      if ('statut' in updates) m.statut = updates.statut;
      if ('pointageDebut' in updates) m.pointage_debut = updates.pointageDebut;
      if ('pointageFin' in updates) m.pointage_fin = updates.pointageFin;
      // Envoyé seulement par une correction d'un départ clos d'office (la
      // colonne existe alors forcément) : remet le drapeau à false.
      if ('pointageFinAuto' in updates) m.pointage_fin_auto = updates.pointageFinAuto;
      if ('note' in updates) m.note = updates.note;
      const { data, error } = await client.from('shifts').update(m).eq('id', id).select().single();
      if (error) throw error;
      return data;
    },

    async deleteShift(id) {
      const { error } = await client.from('shifts').delete().eq('id', id);
      if (error) throw error;
    },

    // Suppression en masse : une seule requête delete().in('id', [...]).
    async deleteShifts(ids) {
      const list = (ids || []).filter(Boolean);
      if (list.length === 0) return;
      const { error } = await client.from('shifts').delete().in('id', list);
      if (error) throw error;
    },

    // Pointage sécurisé via RPC (l'heure est générée côté serveur, pas manipulable par le client)
    async pointerArrivee(shiftId) {
      const { data, error } = await client.rpc('pointer_arrivee', { shift_id: shiftId });
      if (error) throw error;
      return data;
    },

    async pointerDepart(shiftId) {
      const { data, error } = await client.rpc('pointer_depart', { shift_id: shiftId });
      if (error) throw error;
      return data;
    },

    // Arrivée sans horaire prévu : crée l'horaire du jour, déjà pointé
    // (migration 20260930_pointage_hors_planning). shiftId généré sur
    // l'appareil : un rejeu renvoie le même horaire.
    async pointerHorsPlanning(shiftId, etablissementId, eventAt = null) {
      const { data, error } = await client.rpc('pointer_hors_planning', {
        p_shift_id: shiftId,
        p_etablissement_id: etablissementId,
        ...(eventAt ? { p_event_at: eventAt } : {}),
      });
      if (error) throw error;
      return data;
    },

    // Garder un pointage à vérifier (lot D de l'audit du planning) : la base
    // note qui et quand, et refuse par message (modules/planning/gardePointage.js).
    async pointageGarder(shiftId) {
      const { data, error } = await client.rpc('pointage_garder', { p_shift_id: shiftId });
      if (error) throw error;
      return data;
    },

    // Mapper row DB → objet JS camelCase
    mapShiftFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        userId: row.user_id,
        date: row.date,
        debut: row.debut ? row.debut.slice(0, 5) : '',
        fin: row.fin ? row.fin.slice(0, 5) : '',
        pause: row.pause || 0,
        poste: row.poste || '',
        typeShift: row.type_shift || 'simple',
        statut: row.statut || 'confirmé',
        pointageDebut: row.pointage_debut ? row.pointage_debut.slice(0, 5) : null,
        pointageFin: row.pointage_fin ? row.pointage_fin.slice(0, 5) : null,
        // Départ clos d'office (clore_pointages_oublies) ; absent = false.
        pointageFinAuto: row.pointage_fin_auto === true,
        // Pointage gardé tel quel par la direction (lot D) ; absent = null.
        pointageGardePar: row.pointage_garde_par || null,
        pointageGardeLe: row.pointage_garde_le || null,
        note: row.note || '',
      };
    },

    // ─── EDGE FUNCTIONS (création/suppression user) ───
    async createUserViaEdge(payload) {
      try {
        const { data, error } = await client.functions.invoke('create-user', { body: payload });
        if (error) {
          // Tenter d'extraire le vrai message d'erreur depuis le body de la réponse
          let detail = error.message || String(error);
          if (error.context && typeof error.context.text === 'function') {
            try { const txt = await error.context.text(); if (txt) detail += ' | ' + txt; } catch(e){}
          }
          throw new Error(detail);
        }
        if (data?.error) throw new Error(data.error);
        return data;
      } catch (err) {
        console.error('[createUserViaEdge]', err);
        throw err;
      }
    },

    async deleteUserViaEdge(user_id) {
      // Tenter d'abord via Edge Function
      try {
        const { data, error } = await client.functions.invoke('delete-user', { body: { user_id } });
        if (!error && !data?.error) return data;
        // Si erreur, on continue vers le fallback ci-dessous
        console.warn('[deleteUserViaEdge] Edge function failed, falling back to DB delete', error);
      } catch (err) {
        console.warn('[deleteUserViaEdge] Edge function error, falling back', err);
      }

      // FALLBACK : supprimer directement le profil dans la table (sans toucher auth.users)
      // L'utilisateur ne pourra plus se connecter dans l'app car son profil n'existe plus.
      // Les lignes supprimées sont relues : un DELETE refusé par la RLS ne lève
      // pas d'erreur, il touche 0 ligne, et l'écran annonçait alors un succès.
      const { data: supprimes, error: delErr } = await client.from('profiles').delete().eq('id', user_id).select('id');
      if (delErr) throw new Error(`Nous n’avons pas pu terminer la suppression : ${delErr.message}.`);
      if (!supprimes?.length) throw new Error("Le compte n’a pas été supprimé.");

      return { success: true, method: 'db_fallback', message: "Profil supprimé. Pour effacer aussi le compte, ouvrez « Authentication » dans Supabase." };
    },

    // Modifier l'e-mail et/ou le mot de passe d'un compte auth existant.
    // Réservé au consultant (contrôlé côté Edge Function via le rôle du caller).
    // payload = { user_id, email?, password? } - champs vides = inchangés.
    async updateUserAuthViaEdge(payload) {
      try {
        const { data, error } = await client.functions.invoke('update-user', { body: payload });
        if (error) {
          let detail = error.message || String(error);
          if (error.context && typeof error.context.text === 'function') {
            try { const txt = await error.context.text(); if (txt) detail += ' | ' + txt; } catch (e) {}
          }
          throw new Error(detail);
        }
        if (data?.error) throw new Error(data.error);
        return data;
      } catch (err) {
        console.error('[updateUserAuthViaEdge]', err);
        throw err;
      }
    },

    // ─── RECETTES ───
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listRecettes(etabId, { strict = false } = {}) {
      // Par pages : le serveur ne rend jamais plus de 1000 lignes, et une
      // maison qui les dépasse perdait ses dernières recettes par ordre
      // alphabétique, sur tous les écrans et dans le calcul des allergènes.
      const { data, error } = await toutesLesPages((de, a) => {
        let q = client.from('recettes').select('*');
        if (etabId) q = q.eq('etablissement_id', etabId);
        return q.order('nom').order('id').range(de, a);
      });
      if (error) return _readFailed('[listRecettes]', error, strict);
      return (data || []).map(this.mapRecetteFromDB);
    },

    async upsertRecette(recette) {
      const payload = {
        id: recette.id || ('rec-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: recette.etablissementId,
        nom: recette.nom,
        categorie: recette.categorie || 'Plats',
        portions: recette.portions || 4,
        prix_vente: recette.prixVente || 0,
        temps_preparation: recette.tempsPreparation || 0,
        temps_cuisson: recette.tempsCuisson || 0,
        temps_total: recette.tempsTotal || ((recette.tempsPreparation || 0) + (recette.tempsCuisson || 0)),
        statut: recette.statut || 'brouillon',
        version: recette.version || 1,
        allergenes_ids: recette.allergenesIds || [],
        notes_consultant: recette.notesConsultant || null,
        dressage: recette.dressage || null,
        conservation: recette.conservation || null,
        ingredients: recette.ingredients || [],
        etapes: recette.etapes || [],
        modifie_par: recette.modifiePar || null,
        photo_url: recette.photoUrl || null,
        // Flag congelation : true=grosse prod, false=urgent, null="a qualifier".
        // On ne l'envoie que s'il est explicitement qualifie (true/false) : evite de
        // dependre de la colonne tant que la migration n'est pas appliquee, et laisse
        // la valeur existante intacte pour un upsert qui ne touche pas a ce champ.
        ...(recette.congelable === true || recette.congelable === false ? { congelable: recette.congelable } : {}),
        // Durees de vie (DLC, etiquetage HACCP) : envoyees uniquement si
        // l'appelant les porte. mapRecetteFromDB ne les expose que si les
        // colonnes existent cote DB, donc un front deploye avant la migration
        // 20260730_recettes_durees_vie n'essaie jamais de les ecrire.
        ...(recette.dureeVieJours != null
          ? { duree_vie_jours: joursValides(recette.dureeVieJours, 3) } : {}),
        ...(recette.dureeVieDecongeleJours != null
          ? { duree_vie_decongele_jours: joursValides(recette.dureeVieDecongeleJours, 2) } : {}),
        // NULL est une valeur metier ici (= preparation non congelable) : la cle
        // doit passer meme a null, d'ou le test de presence et non de valeur.
        ...(Object.prototype.hasOwnProperty.call(recette, 'dureeVieCongeleJours')
          ? { duree_vie_congele_jours: recette.dureeVieCongeleJours == null
              ? null
              : joursValides(recette.dureeVieCongeleJours, 1) }
          : {}),
      };
      const { data, error } = await client.from('recettes').upsert(payload).select().single();
      if (error) throw error;
      return this.mapRecetteFromDB(data);
    },

    // Cache / rend visible des recettes dans Cartes & Recettes. Update cible et
    // jamais via upsertRecette : la sauvegarde automatique de l'editeur renvoie
    // l'objet recette entier et ecraserait une bascule faite entre-temps.
    async setRecettesMasquees(ids, masquee) {
      const list = (ids || []).filter(Boolean);
      if (!list.length) return;
      const { data, error } = await client.from('recettes')
        .update({ masquee: masquee === true })
        .in('id', list)
        .select('id');
      if (error) throw error;
      // Un refus RLS ne leve pas d'erreur : il met a jour zero ligne.
      if (!data || data.length === 0) throw new Error('Aucune recette n’a été modifiée. Vérifiez que votre profil vous permet de le faire.');
      return data.length;
    },

    // Chiffrage (Outils consultant) : prix de vente et prix d'une ligne, par
    // des écritures ciblées. L'éditeur de Cartes & Recettes sauvegarde la
    // recette entière : un upsert complet depuis le Chiffrage écraserait une
    // saisie faite là-bas entre deux lectures.
    async setRecettePrixVente(id, prixVente) {
      const { data, error } = await client.from('recettes')
        .update({ prix_vente: Number(prixVente) || 0 })
        .eq('id', id)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Aucune recette n’a été modifiée. Vérifiez que votre profil vous permet de le faire.');
    },

    // Relit les lignes juste avant d'écrire : seule la ligne visée change.
    async setRecetteIngredientPrix(id, ingredientId, prixUnit) {
      const { data: row, error: e1 } = await client.from('recettes').select('ingredients').eq('id', id).single();
      if (e1) throw e1;
      const ingredients = (row?.ingredients || []).map(i => (i && i.id === ingredientId ? { ...i, prixUnit: Number(prixUnit) || 0 } : i));
      const { data, error } = await client.from('recettes').update({ ingredients }).eq('id', id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Aucune recette n’a été modifiée. Vérifiez que votre profil vous permet de le faire.');
      return ingredients;
    },

    // Lie des lignes au catalogue : relit la fiche juste avant d'écrire, et
    // n'écrit que ses lignes et ses allergènes. `calculer` reçoit
    // { id, ingredients, allergenesIds } tels qu'en base, et rend les deux
    // champs à écrire, ou rien quand la fiche n'a plus rien à lier.
    async majRecetteLignes(id, calculer) {
      const { data: row, error: e1 } = await client.from('recettes').select('ingredients, allergenes_ids').eq('id', id).single();
      if (e1) throw e1;
      const suite = calculer({ id, ingredients: row?.ingredients || [], allergenesIds: row?.allergenes_ids || [] });
      if (!suite) return null;
      const { data, error } = await client.from('recettes')
        .update({ ingredients: suite.ingredients, allergenes_ids: suite.allergenesIds || [] })
        .eq('id', id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Aucune recette n’a été modifiée. Vérifiez que votre profil vous permet de le faire.');
      return suite;
    },

    // RLS (20261118) : seul l'auteur de la fiche, ou le consultant, la supprime.
    // Un refus RLS ne lève pas d'erreur : il supprime zéro ligne.
    async deleteRecette(id) {
      const { data, error } = await client.from('recettes').delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Vous pouvez supprimer une fiche si vous l’avez créée.');
    },

    // ═══════════════════════════════════════════════════════════════
    // ÉTIQUETTES DLC PERSONNALISÉES (etiquettes_perso)
    // Étiquettes nommées propres à l'établissement, pour les préparations
    // courantes qui n'ont pas de fiche recette. Mêmes colonnes de durées que
    // `recettes` : l'onglet Étiquettes DLC les traite comme des fiches.
    // RLS : lecture + création jusqu'au cuisinier, modification et suppression
    // à partir du responsable cuisine.
    // ═══════════════════════════════════════════════════════════════
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listEtiquettesPerso(etabId, { strict = false } = {}) {
      let q = client.from('etiquettes_perso').select('*').order('nom');
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      // Table absente = liste vide MÊME en strict : un front déployé avant
      // l'application de la migration 20260802 doit continuer d'imprimer ses
      // étiquettes de recettes et ses cases Divers, sans état « indisponible »
      // ni réessai en boucle qui ne trouveront jamais la table. Les autres
      // erreurs (401, réseau, RLS) sont, elles, de vrais échecs de lecture.
      if (error) {
        if (_relationAbsente(error)) {
          console.warn('[listEtiquettesPerso] table absente, migration non appliquée');
          return [];
        }
        return _readFailed('[listEtiquettesPerso]', error, strict);
      }
      return (data || []).map(this.mapEtiquettePersoFromDB);
    },

    async upsertEtiquettePerso(e) {
      const row = {
        nom: String(e.nom || '').trim(),
        duree_vie_jours: joursValides(e.dureeVieJours, 3),
        duree_vie_decongele_jours: joursValides(e.dureeVieDecongeleJours, 2),
        // null est une valeur métier ici (= non congelable), pas une absence.
        duree_vie_congele_jours: e.dureeVieCongeleJours == null
          ? null
          : joursValides(e.dureeVieCongeleJours, 1),
      };
      let result;
      if (e.id) {
        row.updated_at = new Date().toISOString();
        const { data, error } = await client.from('etiquettes_perso').update(row).eq('id', e.id).select().single();
        if (error) throw error;
        result = data;
      } else {
        row.etablissement_id = e.etablissementId;
        row.created_by = e.createdBy || null;
        const { data, error } = await client.from('etiquettes_perso').insert(row).select().single();
        if (error) throw error;
        result = data;
      }
      return this.mapEtiquettePersoFromDB(result);
    },

    async deleteEtiquettePerso(id) {
      const { error } = await client.from('etiquettes_perso').delete().eq('id', id);
      if (error) throw error;
    },

    mapEtiquettePersoFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        nom: row.nom,
        dureeVieJours: row.duree_vie_jours,
        dureeVieCongeleJours: row.duree_vie_congele_jours ?? null,
        dureeVieDecongeleJours: row.duree_vie_decongele_jours,
        // `congelable` qualifié et non laissé indéterminé : c'est ce qui fait
        // afficher « Non congelable » au lieu de « durée de surgélation non
        // renseignée » (motifNonEligible). Sur une étiquette maison, l'absence
        // de durée de surgélation EST la qualification.
        congelable: row.duree_vie_congele_jours != null,
        // Marqueur de provenance : distingue ces lignes des fiches recettes
        // dans la liste de l'onglet (bloc dédié, boutons Modifier/Supprimer).
        perso: true,
        createdBy: row.created_by || null,
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || null,
      };
    },

    // ═══════════════════════════════════════════════════════════════
    // MISE EN PLACE (mep_listes + mep_items)
    // Listes de production : grosse prod (congelable) vs urgent (non congelable).
    // ═══════════════════════════════════════════════════════════════
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listMepListes(etabId, { strict = false } = {}) {
      let q = client
        .from('mep_listes')
        .select('*, mep_items(id, fait)')
        .order('date_service', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listMepListes]', error, strict);
      return (data || []).map(this.mapMepListeFromDB);
    },

    // creation : l'écran a tiré l'identifiant lui-même. Rejouée après une
    // coupure, la création retombe sur la même ligne au lieu d'en faire deux.
    async upsertMepListe(liste, { creation = false } = {}) {
      const row = {
        etablissement_id: liste.etablissementId,
        nom: liste.nom,
        date_service: liste.dateService || null,
      };
      const auteur = { created_by: liste.createdBy || null };
      const table = client.from('mep_listes');
      const ecriture = creation ? table.upsert({ id: liste.id, ...row, ...auteur })
        : liste.id ? table.update(row).eq('id', liste.id)
          : table.insert({ ...row, ...auteur });
      const { data, error } = await ecriture.select('*, mep_items(id, fait)').single();
      if (error) throw error;
      return this.mapMepListeFromDB(data);
    },

    async deleteMepListe(id) {
      const { error } = await client.from('mep_listes').delete().eq('id', id);
      if (error) throw error;
    },

    async listMepItems(listeId, { strict = false } = {}) {
      const { data, error } = await client
        .from('mep_items')
        .select('*')
        .eq('liste_id', listeId)
        .order('ordre', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) return _readFailed('[listMepItems]', error, strict);
      return (data || []).map(this.mapMepItemFromDB);
    },

    // creation : cf. upsertMepListe. « fait » n'est écrit que pour rendre une
    // ligne déjà cochée : une modification ne décoche jamais ce qu'une autre
    // tablette vient de cocher.
    async upsertMepItem(item, { creation = false } = {}) {
      const row = {
        liste_id: item.listeId,
        recette_id: item.recetteId || null,
        label: item.label || null,
        quantite: item.quantite != null && item.quantite !== '' ? Number(item.quantite) : null,
        unite: item.unite || null,
        congelable: item.congelable ?? null,
        ordre: item.ordre ?? 0,
      };
      const coche = item.fait ? { fait: true, fait_par: item.faitPar || null, fait_at: item.faitAt || null } : {};
      const table = client.from('mep_items');
      const ecriture = creation ? table.upsert({ id: item.id, ...row, ...coche })
        : item.id ? table.update(row).eq('id', item.id)
          : table.insert(row);
      const { data, error } = await ecriture.select().single();
      if (error) throw error;
      return this.mapMepItemFromDB(data);
    },

    async deleteMepItem(id) {
      const { error } = await client.from('mep_items').delete().eq('id', id);
      if (error) throw error;
    },

    // Coche / decoche un item. fait_at en UTC (now()), fait_par = auteur.
    async setMepItemFait(id, fait, userId) {
      const row = fait
        ? { fait: true, fait_par: userId || null, fait_at: new Date().toISOString() }
        : { fait: false, fait_par: null, fait_at: null };
      const { data, error } = await client.from('mep_items').update(row).eq('id', id).select().single();
      if (error) throw error;
      return this.mapMepItemFromDB(data);
    },

    mapMepListeFromDB(row) {
      if (!row) return null;
      const items = row.mep_items || [];
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        nom: row.nom,
        dateService: row.date_service || null,
        createdBy: row.created_by || null,
        createdAt: row.created_at || null,
        itemsCount: items.length,
        itemsFaits: items.filter(i => i.fait).length,
      };
    },

    mapMepItemFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        listeId: row.liste_id,
        recetteId: row.recette_id || null,
        label: row.label || null,
        quantite: row.quantite != null ? Number(row.quantite) : null,
        unite: row.unite || null,
        congelable: row.congelable ?? null,
        fait: row.fait === true,
        faitPar: row.fait_par || null,
        faitAt: row.fait_at || null,
        ordre: row.ordre || 0,
        createdAt: row.created_at || null,
      };
    },

    // ═══════════════════════════════════════════════════════════════
    // KDS (kds_orders + kds_order_items) - bons de la caisse native et
    // commandes live Lightspeed.
    // Lecture RLS : consultant, resp_cuisine, cuisinier. Ecriture via RPC.
    // ═══════════════════════════════════════════════════════════════
    // La maison a-t-elle une connexion Lightspeed (active ou tombee) ? Un
    // booleen rendu par la base, aucun jeton. Leve en cas d'echec : l'ecran
    // ne suppose rien et ne lance aucun poll dans le doute.
    async kdsLightspeedActif(etabId) {
      const { data, error } = await client.rpc('kds_lightspeed_actif', { p_etablissement_id: etabId });
      if (error) throw error;
      return data === true;
    },

    // Le passe ne lit que ce qu'il affiche : les bons encore au passe, et ceux
    // des dernieres 24 h (termines gardes pour revue). Sans cette borne, chaque
    // rafraichissement relisait tout l'historique de la maison.
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [] (un
    // passe vide et un passe illisible ne doivent pas se ressembler).
    async listKdsOrders(etabId, { strict = false } = {}) {
      const depuis = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      let q = client
        .from('kds_orders')
        .select('*, kds_order_items(*)')
        .or(`and(status.eq.open,completed_at.is.null),opened_at.gte.${depuis}`)
        .order('opened_at', { ascending: true, nullsFirst: false });
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listKdsOrders]', error, strict);
      return (data || []).map(this.mapKdsOrderFromDB);
    },

    async kdsBumpItem(itemId, bumped) {
      const { error } = await client.rpc('kds_bump_item', { p_item_id: itemId, p_bumped: !!bumped });
      if (error) throw error;
    },

    async kdsSetSuite(itemId, aSuivre) {
      const { error } = await client.rpc('kds_set_suite', { p_item_id: itemId, p_a_suivre: !!aSuivre });
      if (error) throw error;
    },

    async kdsCompleteOrder(orderId, done = true) {
      const { error } = await client.rpc('kds_complete_order', { p_order_id: orderId, p_done: !!done });
      if (error) throw error;
    },

    mapKdsOrderFromDB(row) {
      if (!row) return null;
      const items = (row.kds_order_items || []).map((i) => ({
        id: i.id,
        lineKey: i.ls_line_key,
        nom: i.nom || '',
        sku: i.sku || null,
        qty: i.qty != null ? Number(i.qty) : null,
        modifiers: Array.isArray(i.modifiers) ? i.modifiers : [],
        cours: i.cours || null,
        firedAt: i.fired_at || null,
        active: i.active !== false,
        aSuivre: i.a_suivre === true,
        bumpStatus: i.bump_status || 'pending',
        bumpedAt: i.bumped_at || null,
        bumpedBy: i.bumped_by || null,
      }));
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        lsCheckUuid: row.ls_check_uuid,
        tableNo: row.table_no || null,
        couverts: row.couverts != null ? Number(row.couverts) : null,
        openedAt: row.opened_at || null,
        status: row.status || 'open',
        completedAt: row.completed_at || null,
        items,
      };
    },

    // ═══════════════════════════════════════════════════════════════
    // PLATS (M2M avec recettes via plat_recettes)
    // ═══════════════════════════════════════════════════════════════
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listPlats(etabId, { strict = false } = {}) {
      const { data, error } = await client
        .from('plats')
        .select('*, plat_recettes(id, recette_id, role, ordre), carte_plats(carte_id)')
        .eq('etablissement_id', etabId)
        .order('ordre', { ascending: true })
        .order('nom', { ascending: true });
      if (error) return _readFailed('[listPlats]', error, strict);
      return (data || []).map(this.mapPlatFromDB);
    },

    async upsertPlat(plat) {
      const row = {
        etablissement_id: plat.etablissementId,
        nom: plat.nom,
        categorie: plat.categorie || 'Plats',
        prix_vente: plat.prixVente ?? null,
        description: plat.description || '',
        notes: plat.notes || '',
        ordre: plat.ordre ?? 0,
        actif: plat.actif !== false,
        photo_url: plat.photoUrl || null,
      };
      let result;
      if (plat.id) {
        const { data, error } = await client.from('plats').update(row).eq('id', plat.id).select().single();
        if (error) throw error;
        result = data;
      } else {
        const { data, error } = await client.from('plats').insert(row).select().single();
        if (error) throw error;
        result = data;
      }
      return this.mapPlatFromDB(result);
    },

    async deletePlat(id) {
      const { error } = await client.from('plats').delete().eq('id', id);
      if (error) throw error;
    },

    async linkRecetteToPlat(platId, recetteId, role = 'composant', ordre = 0) {
      const { data, error } = await client
        .from('plat_recettes')
        .upsert({ plat_id: platId, recette_id: recetteId, role, ordre }, { onConflict: 'plat_id,recette_id' })
        .select().single();
      if (error) throw error;
      return data;
    },

    async unlinkRecetteFromPlat(platId, recetteId) {
      const { error } = await client.from('plat_recettes')
        .delete()
        .match({ plat_id: platId, recette_id: recetteId });
      if (error) throw error;
    },

    async listRecetteIdsForPlat(platId) {
      const { data, error } = await client.from('plat_recettes')
        .select('recette_id, role, ordre')
        .eq('plat_id', platId)
        .order('ordre', { ascending: true });
      if (error) { console.error('[listRecetteIdsForPlat]', error); return []; }
      return data || [];
    },

    // ─── Upload de photo (recette ou plat) ───
    // Bucket public dédié 'recette-photos'. Path = <etabId>/<type>-<id>-<ts>.<ext>
    // (1er segment = etab pour que la RLS storage autorise l'écriture).
    // Retourne une URL publique permanente (pas de signed URL qui expire).
    async uploadRecettePhoto({ etabId, type, id, file }) {
      if (!file) throw new Error('Aucun fichier');
      // Upload cote serveur via l'Edge Function upload-recette-photo. Le client
      // storage de supabase-js n'attache pas toujours le token user a la requete
      // storage (-> auth.uid() null -> la RLS refuse "new row violates RLS policy"),
      // meme avec une session valide. Ici la fonction valide le JWT et ecrit dans
      // le bucket avec la cle service. Canal JWT fiable (meme principe que le POS).
      const { data: { session } } = await client.auth.getSession();
      if (!session) throw new Error('Votre session a expiré. Reconnectez-vous, puis réessayez.');
      const { url: supabaseUrl, anonKey } = getSupabaseConfig();
      const form = new FormData();
      form.append('file', file);
      form.append('etabId', etabId || '');
      form.append('type', type || 'plat');
      form.append('id', String(id ?? ''));
      const res = await resilientFetch(`${supabaseUrl}/functions/v1/upload-recette-photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, apikey: anonKey },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      return { path: data.path, url: data.url };
    },

    mapPlatFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        nom: row.nom,
        categorie: row.categorie || 'Plats',
        prixVente: row.prix_vente != null ? Number(row.prix_vente) : null,
        description: row.description || '',
        notes: row.notes || '',
        ordre: row.ordre || 0,
        actif: row.actif !== false,
        photoUrl: row.photo_url || null,
        recettes: (row.plat_recettes || []).map(pr => ({
          recetteId: pr.recette_id,
          role: pr.role || 'composant',
          ordre: pr.ordre || 0,
        })),
        carteIds: (row.carte_plats || []).map(cp => cp.carte_id),
      };
    },


    mapRecetteFromDB(row) {
      if (!row) return null;
      const coutMatiere = (row.ingredients || []).reduce((s, i) => s + (Number(i.quantite) || 0) * (Number(i.prixUnit || i.prix_unit) || 0), 0);
      const coutPortion = row.portions ? coutMatiere / row.portions : 0;
      const foodCost = row.prix_vente ? (coutPortion / row.prix_vente * 100) : null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        nom: row.nom,
        categorie: row.categorie,
        portions: row.portions,
        prixVente: Number(row.prix_vente) || 0,
        tempsPreparation: row.temps_preparation || 0,
        tempsCuisson: row.temps_cuisson || 0,
        tempsTotal: row.temps_total || 0,
        statut: row.statut,
        version: row.version,
        allergenesIds: row.allergenes_ids || [],
        notesConsultant: row.notes_consultant || '',
        dressage: row.dressage || '',
        conservation: row.conservation || '',
        ingredients: (row.ingredients || []).map(i => ({ ...i, prixUnit: i.prixUnit || i.prix_unit || 0 })),
        etapes: row.etapes || [],
        modifiePar: row.modifie_par,
        // Auteur de la fiche (migration 20261118), posé et figé par la base.
        // null = auteur inconnu (fiche plus ancienne) : seul le consultant la supprime.
        createdBy: row.created_by ?? null,
        modifie: row.updated_at ? row.updated_at.slice(0, 10) : null,
        photoUrl: row.photo_url || null,
        // null volontairement preserve (= « a qualifier », traite comme non congelable).
        congelable: row.congelable ?? null,
        // Recette cachee du module Cartes & Recettes (migration 20260928).
        // Colonne absente = false : tout reste visible avant la migration.
        masquee: row.masquee === true,
        // Durees de vie (DLC) : cles exposees UNIQUEMENT si la colonne existe,
        // pour qu'un upsert issu d'un objet recette ne tente pas de les ecrire
        // tant que la migration n'est pas appliquee. Cote congele, null est une
        // valeur metier (non congelable) et non une colonne absente.
        ...(row.duree_vie_jours !== undefined ? { dureeVieJours: row.duree_vie_jours } : {}),
        ...(row.duree_vie_congele_jours !== undefined ? { dureeVieCongeleJours: row.duree_vie_congele_jours } : {}),
        ...(row.duree_vie_decongele_jours !== undefined ? { dureeVieDecongeleJours: row.duree_vie_decongele_jours } : {}),
        coutMatiere, coutPortion, foodCost,
        margeGrossePct: row.prix_vente ? ((row.prix_vente - coutPortion) / row.prix_vente * 100) : null,
      };
    },

    // ═══════════════════════════════════════════════════════════════
    // SOPs (Standard Operating Procedures) + checklists
    // ═══════════════════════════════════════════════════════════════
    async listSops(etabId, { strict = false } = {}) {
      const { data, error } = await client
        .from('sops')
        .select('*')
        .eq('etablissement_id', etabId)
        .not('is_template', 'is', true) // exclut les SOP placées en bibliothèque de templates
        .order('ordre', { ascending: true })
        .order('titre', { ascending: true });
      if (error) return _readFailed('[listSops]', error, strict);
      return (data || []).map(this.mapSopFromDB);
    },

    // Bibliothèque de templates SOP : toutes les SOP marquées is_template,
    // tous établissements confondus (réutilisables pour export multi-établissements).
    async listSopTemplates() {
      const { data, error } = await client
        .from('sops')
        .select('*')
        .eq('is_template', true)
        .order('titre', { ascending: true });
      if (error) { console.error('[listSopTemplates]', error); return []; }
      return (data || []).map(this.mapSopFromDB);
    },

    async upsertSop(sop) {
      const row = {
        etablissement_id: sop.etablissementId,
        titre: sop.titre,
        description: sop.description || '',
        categorie: sop.categorie || 'Service',
        frequence: sop.frequence || 'ponctuelle',
        sections: sop.sections || [],
        tags: sop.tags || [],
        is_template: !!sop.isTemplate,
        source_template: sop.sourceTemplate || null,
        ordre: sop.ordre ?? 0,
        actif: sop.actif !== false,
      };
      let result;
      if (sop.id) {
        const { data, error } = await client.from('sops').update(row).eq('id', sop.id).select().single();
        if (error) throw error;
        result = data;
      } else {
        const { data, error } = await client.from('sops').insert(row).select().single();
        if (error) throw error;
        result = data;
      }
      return this.mapSopFromDB(result);
    },

    async deleteSop(id) {
      const { error } = await client.from('sops').delete().eq('id', id);
      if (error) throw error;
    },

    // ─── Exécutions ───
    async listSopExecutions(etabId, opts = {}) {
      const construire = () => {
        let q = client.from('sop_executions').select('*').eq('etablissement_id', etabId);
        if (opts.sopId) q = q.eq('sop_id', opts.sopId);
        if (opts.dateFrom) q = q.gte('date_execution', opts.dateFrom);
        if (opts.dateTo) q = q.lte('date_execution', opts.dateTo);
        if (opts.statut) q = q.eq('statut', opts.statut);
        return q.order('heure_debut', { ascending: false });
      };
      // Une limite demandée garde sa requête unique ; sans limite, toutes les pages.
      const { data, error } = opts.limit
        ? await construire().limit(opts.limit)
        : await toutesLesPages((de, a) => construire().order('id').range(de, a));
      if (error) return _readFailed('[listSopExecutions]', error, opts.strict);
      return (data || []).map(this.mapSopExecFromDB);
    },

    async startSopExecution({ sopId, etabId, userId, userName }) {
      const row = {
        sop_id: sopId,
        etablissement_id: etabId,
        operateur_id: userId || null,
        operateur_nom: userName || '',
        statut: 'en_cours',
      };
      const { data, error } = await client.from('sop_executions').insert(row).select().single();
      if (error) throw error;
      return this.mapSopExecFromDB(data);
    },

    async finishSopExecution(execId, { totalEtapes, etapesCochees, notes, statut = 'terminee' }) {
      const { data, error } = await client.from('sop_executions')
        .update({
          statut,
          heure_fin: new Date().toISOString(),
          total_etapes: totalEtapes || 0,
          etapes_cochees: etapesCochees || 0,
          notes: notes || '',
        })
        .eq('id', execId).select().single();
      if (error) throw error;
      return this.mapSopExecFromDB(data);
    },

    async deleteSopExecution(execId) {
      const { error } = await client.from('sop_executions').delete().eq('id', execId);
      if (error) throw error;
    },

    // ─── États des étapes ───
    async listSopStepStates(execId) {
      const { data, error } = await client.from('sop_step_states')
        .select('*').eq('execution_id', execId);
      if (error) { console.error('[listSopStepStates]', error); return []; }
      return (data || []).map(s => ({
        id: s.id,
        executionId: s.execution_id,
        stepPath: s.step_path,
        cochee: s.cochee,
        heureCheck: s.heure_check,
        note: s.note || '',
      }));
    },

    async toggleSopStep({ executionId, stepPath, cochee, note }) {
      const row = {
        execution_id: executionId,
        step_path: stepPath,
        cochee: cochee !== undefined ? cochee : true,
        heure_check: cochee ? new Date().toISOString() : null,
        note: note || '',
      };
      const { data, error } = await client.from('sop_step_states')
        .upsert(row, { onConflict: 'execution_id,step_path' })
        .select().single();
      if (error) throw error;
      return data;
    },

    mapSopFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        titre: row.titre,
        description: row.description || '',
        categorie: row.categorie || 'Service',
        frequence: row.frequence || 'ponctuelle',
        sections: row.sections || [],
        tags: row.tags || [],
        isTemplate: !!row.is_template,
        sourceTemplate: row.source_template,
        ordre: row.ordre || 0,
        actif: row.actif !== false,
        updatedAt: row.updated_at,
        // Réglages de la procédure (lot 2 du plan 15), écrits par la direction
        // dans Réglages > SOP ; upsertSop ne les envoie jamais.
        rolesDesignes: Array.isArray(row.roles_designes) ? row.roles_designes : [],
        rappelActif: !!row.rappel_actif,
        rappelMoment: row.rappel_moment || null,
        rappelHeure: row.rappel_heure ? String(row.rappel_heure).slice(0, 5) : null,
        rappelJours: Array.isArray(row.rappel_jours) && row.rappel_jours.length ? row.rappel_jours.map(Number) : null,
        // Checklist du contrôle après ménage (lot 5 Hôtel, H13), réglée dans
        // Réglages > SOP ; upsertSop ne l'envoie jamais non plus.
        menageChecklist: row.menage_checklist === true,
        menageCategories: Array.isArray(row.menage_categories) ? row.menage_categories : [],
        menageTypes: Array.isArray(row.menage_types) ? row.menage_types : [],
        controleDoubleValidation: row.controle_double_validation === true,
        controlePhotoRequise: row.controle_photo_requise === true,
      };
    },

    mapSopExecFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        sopId: row.sop_id,
        etablissementId: row.etablissement_id,
        operateurId: row.operateur_id,
        operateurNom: row.operateur_nom || '',
        dateExecution: row.date_execution,
        heureDebut: row.heure_debut,
        heureFin: row.heure_fin,
        statut: row.statut,
        totalEtapes: row.total_etapes || 0,
        etapesCochees: row.etapes_cochees || 0,
        notes: row.notes || '',
      };
    },

    // ═══════════════════════════════════════════════════════════════
    // KIT CUISINIER - fiches techniques + références polymorphiques
    // ═══════════════════════════════════════════════════════════════
    async listKitItems(etabId) {
      const { data, error } = await client
        .from('kit_items')
        .select('*')
        .eq('etablissement_id', etabId)
        .eq('actif', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) { console.error('[listKitItems]', error); return []; }
      return (data || []).map(this.mapKitItemFromDB);
    },

    async upsertKitItem(item) {
      const row = {
        etablissement_id: item.etablissementId,
        title: item.title,
        description: item.description || '',
        type: item.type || 'custom',
        linked_type: item.linkedType || null,
        linked_id: item.linkedId || null,
        tags: item.tags || [],
        is_essential: !!item.isEssential,
        sort_order: item.sortOrder ?? 0,
        actif: item.actif !== false,
      };
      let result;
      if (item.id) {
        const { data, error } = await client.from('kit_items').update(row).eq('id', item.id).select().single();
        if (error) throw error;
        result = data;
      } else {
        const { data, error } = await client.from('kit_items').insert(row).select().single();
        if (error) throw error;
        result = data;
      }
      return this.mapKitItemFromDB(result);
    },

    async deleteKitItem(id) {
      const { error } = await client.from('kit_items').delete().eq('id', id);
      if (error) throw error;
    },

    mapKitItemFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        title: row.title,
        description: row.description || '',
        type: row.type || 'custom',
        linkedType: row.linked_type,
        linkedId: row.linked_id,
        tags: row.tags || [],
        isEssential: !!row.is_essential,
        sortOrder: row.sort_order || 0,
        actif: row.actif !== false,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    // ─── CARTES ───
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listCartes(etabId, { strict = false } = {}) {
      let q = client.from('cartes').select('*').order('created_at', { ascending: true });
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listCartes]', error, strict);
      // Ordre des onglets : rang choisi par l'utilisateur (colonne `ordre`),
      // created_at en repli. Le tri se fait ici et NON dans la requête pour
      // qu'un front déployé avant la migration 20260805 ne demande pas une
      // colonne absente : `ordre` vaut alors undefined → 0 pour toutes les
      // cartes, et le tri stable de sort() préserve l'ordre created_at déjà
      // appliqué par la requête.
      return (data || []).map(this.mapCarteFromDB)
        .sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
    },

    // creation : vrai pour une carte neuve (addCarte). Seule une création
    // envoie le genre (voir plus bas).
    async upsertCarte(carte, { creation = false } = {}) {
      const payload = {
        id: carte.id || ('carte-' + Date.now()),
        etablissement_id: carte.etablissementId,
        // Nom nettoyé : un nom fait d'espaces s'affichait comme un onglet vide.
        nom: String(carte.nom ?? '').trim() || 'Carte principale',
        date_debut: carte.dateDebut || null,
        date_fin: carte.dateFin || null,
        plats: carte.plats || [],
        // Rang d'affichage : envoyé UNIQUEMENT si l'appelant le porte.
        // mapCarteFromDB ne l'expose que si la colonne existe, donc un front
        // déployé avant la migration 20260805 n'essaie jamais de l'écrire.
        // Sans clé, l'upsert préserve la valeur en base (même contrat que
        // `archive`) : renommer une carte ne la renvoie pas en tête.
        ...(Number.isFinite(carte.ordre) ? { ordre: carte.ordre } : {}),
        // Genre (Carte des boissons, migration 20261122) : envoyé seulement à
        // la création d'une carte de boissons. Sans clé, l'upsert garde la
        // valeur en base : renommer une carte ne change jamais son genre.
        // La garde du lot C (20261123_carte_boissons_droits) l'exige : un
        // upsert vérifie la policy d'insertion sur la ligne proposée, et créer
        // une carte de boissons demande le droit boissons. Un renommage qui
        // renverrait le genre serait refusé à qui gère les cartes par
        // « Modifier » recettes (Fiches salle).
        ...(creation && carte.genre === 'boissons' ? { genre: 'boissons' } : {}),
      };
      const { data, error } = await client.from('cartes').upsert(payload).select().single();
      if (error) throw error;
      return this.mapCarteFromDB(data);
    },

    async deleteCarte(id) {
      // Les liaisons carte_plats / carte_fiches_salle sont supprimées en cascade.
      // Les plats, recettes et fiches restent intacts.
      // Un refus de la base sur une suppression ne lève rien (zéro ligne) :
      // les lignes supprimées sont relues. Cas connu : une carte de boissons
      // qui porte encore des boissons, que « Modifier » recettes seul ne
      // supprime pas (migration 20261125_carte_boissons_suppression_carte).
      const { data, error } = await client.from('cartes').delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('Carte absente ou suppression non autorisée. Vérifiez avec la direction.');
      }
    },

    // Archive / restaure une carte. Update ciblé (pas d'upsert complet) :
    // upsertCarte n'envoie jamais la colonne archive, elle est donc préservée
    // par les renommages et syncs de plats.
    async setCarteArchive(id, archive) {
      const { error } = await client.from('cartes')
        .update({ archive: archive === true })
        .eq('id', id);
      if (error) throw error;
    },

    // Masque / réaffiche une carte. Une carte masquée n'est plus servie qu'au
    // rôle consultant (filtrage dans useCartes) : la brigade ne la voit ni dans
    // les onglets, ni dans les archives, ni dans le sélecteur de mise en place.
    // Update ciblé comme setCarteArchive - upsertCarte n'envoie jamais cette
    // colonne, elle survit donc aux renommages et aux syncs de plats.
    async setCarteMasquee(id, masquee) {
      const { error } = await client.from('cartes')
        .update({ masquee: masquee === true })
        .eq('id', id);
      if (error) throw error;
    },

    // Écrit le rang d'affichage des onglets : `orderedIds` est la liste des
    // cartes dans leur nouvel ordre, de gauche à droite. Update ciblé et non
    // upsert : `etablissement_id` est NOT NULL sans défaut, un upsert partiel
    // (id, ordre) serait rejeté. Les cartes archivées ne sont pas touchées -
    // elles gardent leur rang et retrouvent donc leur place à la restauration.
    async setCartesOrdre(orderedIds) {
      const ids = (orderedIds || []).filter(Boolean);
      for (let i = 0; i < ids.length; i += 1) {
        const { error } = await client.from('cartes').update({ ordre: i + 1 }).eq('id', ids[i]);
        if (error) throw error;
      }
    },

    // Remplace l'ensemble des cartes auxquelles un plat est rattaché.
    async setPlatCartes(platId, carteIds) {
      if (!platId) return;
      const wanted = [...new Set((carteIds || []).filter(Boolean))];
      const { data: existing, error: readErr } = await client
        .from('carte_plats').select('carte_id').eq('plat_id', platId);
      if (readErr) throw readErr;
      const current = (existing || []).map(r => r.carte_id);
      const toAdd = wanted.filter(id => !current.includes(id));
      const toRemove = current.filter(id => !wanted.includes(id));
      if (toAdd.length) {
        const { error } = await client.from('carte_plats')
          .upsert(toAdd.map(carte_id => ({ carte_id, plat_id: platId })), { onConflict: 'carte_id,plat_id' });
        if (error) throw error;
      }
      if (toRemove.length) {
        const { error } = await client.from('carte_plats')
          .delete().eq('plat_id', platId).in('carte_id', toRemove);
        if (error) throw error;
      }
    },

    // Retire un plat d'UNE carte précise (sans supprimer le plat ni ses recettes).
    // Le plat reste dans l'établissement et sur les autres cartes auxquelles il est lié.
    async removePlatFromCarte(carteId, platId) {
      const { error } = await client.from('carte_plats')
        .delete().match({ carte_id: carteId, plat_id: platId });
      if (error) throw error;
    },

    // Ajoute un plat à une carte (lien M2M, idempotent).
    async addPlatToCarte(carteId, platId) {
      const { error } = await client.from('carte_plats')
        .upsert({ carte_id: carteId, plat_id: platId }, { onConflict: 'carte_id,plat_id' });
      if (error) throw error;
    },

    // Remplace l'ensemble des cartes auxquelles une fiche salle est rattachée.
    async setFicheCartes(ficheId, carteIds) {
      if (!ficheId) return;
      const wanted = [...new Set((carteIds || []).filter(Boolean))];
      const { data: existing, error: readErr } = await client
        .from('carte_fiches_salle').select('carte_id').eq('fiche_salle_id', ficheId);
      if (readErr) throw readErr;
      const current = (existing || []).map(r => r.carte_id);
      const toAdd = wanted.filter(id => !current.includes(id));
      const toRemove = current.filter(id => !wanted.includes(id));
      if (toAdd.length) {
        const { error } = await client.from('carte_fiches_salle')
          .upsert(toAdd.map(carte_id => ({ carte_id, fiche_salle_id: ficheId })), { onConflict: 'carte_id,fiche_salle_id' });
        if (error) throw error;
      }
      if (toRemove.length) {
        const { error } = await client.from('carte_fiches_salle')
          .delete().eq('fiche_salle_id', ficheId).in('carte_id', toRemove);
        if (error) throw error;
      }
    },

    mapCarteFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        nom: row.nom,
        dateDebut: row.date_debut,
        dateFin: row.date_fin,
        plats: row.plats || [],
        archive: row.archive === true,
        // Carte cachée (migration 20260825). Colonne absente = undefined,
        // donc `false` : tant que la migration n'est pas appliquée toutes les
        // cartes restent visibles. Jamais renvoyée par upsertCarte.
        masquee: row.masquee === true,
        // Carte de mets (Cartes & Recettes) ou de boissons (Carte des boissons).
        // Colonne absente ou valeur inconnue : 'mets'.
        genre: row.genre === 'boissons' ? 'boissons' : 'mets',
        // Rang d'affichage : clé exposée UNIQUEMENT si la colonne existe, pour
        // qu'un upsert issu d'un objet carte (renommage, sync de plats) ne
        // tente pas de l'écrire tant que la migration 20260805 n'est pas
        // appliquée. Absente = tri replié sur created_at.
        ...(row.ordre !== undefined ? { ordre: row.ordre } : {}),
      };
    },

    // ─── INVENTAIRES ───
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listInventaires(etabId, { strict = false } = {}) {
      const { data, error } = await toutesLesPages((de, a) => {
        let q = client.from('inventaires').select('*');
        if (etabId) q = q.eq('etablissement_id', etabId);
        return q.order('date', { ascending: false }).order('id').range(de, a);
      });
      if (error) return _readFailed('[listInventaires]', error, strict);
      return (data || []).map(this.mapInventaireFromDB);
    },

    async upsertInventaire(inv) {
      const payload = {
        id: inv.id || ('inv-' + Date.now()),
        etablissement_id: inv.etablissementId,
        date: inv.date,
        // Périmètre (Cuisine, Boissons, Matériel...). Jamais vide ni null : la
        // colonne est NOT NULL DEFAULT 'Général' côté base.
        nom: (inv.nom || '').trim() || 'Général',
        statut: inv.statut || 'en cours',
        valide_par: inv.validePar || null,
        valeur_totale: inv.valeurTotale || 0,
        lignes: inv.lignes || [],
      };
      const { data, error } = await client.from('inventaires').upsert(payload).select().single();
      if (!error) return this.mapInventaireFromDB(data);

      // Colonne `nom` absente : la migration 20260810 n'est pas encore appliquée
      // sur cette base. On réécrit sans le périmètre plutôt que de faire échouer
      // une saisie d'inventaire en service - le périmètre est perdu, les stocks
      // comptés ne le sont pas.
      if (_colonneAbsente(error, 'nom')) {
        console.warn('[upsertInventaire] colonne "nom" absente (migration 20260810 non appliquée), écriture sans périmètre');
        const { nom, ...sansNom } = payload;
        const retry = await client.from('inventaires').upsert(sansNom).select().single();
        if (retry.error) throw retry.error;
        return this.mapInventaireFromDB(retry.data);
      }
      throw error;
    },

    async deleteInventaire(id) {
      const { error } = await client.from('inventaires').delete().eq('id', id);
      if (error) throw error;
    },

    // Date seule d'un inventaire en cours (inventaire, lot A) : aucune autre
    // colonne n'est écrite, une quantité comptée entre-temps sur un autre
    // appareil reste. Rend l'inventaire relu, ou null quand aucun inventaire
    // en cours ne porte cet id (validé ou supprimé entre-temps).
    async changerDateInventaire(id, date) {
      const { data, error } = await client.from('inventaires')
        .update({ date })
        .eq('id', id)
        .neq('statut', 'validé')
        .select();
      if (error) throw error;
      return data?.length ? this.mapInventaireFromDB(data[0]) : null;
    },

    mapInventaireFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        date: row.date,
        // Périmètre : absent tant que la migration 20260810 n'est pas appliquée.
        // Le front replie sur PERIMETRE_DEFAUT (cf. utils/inventairePerimetres).
        nom: row.nom || '',
        statut: row.statut,
        validePar: row.valide_par,
        valeurTotale: Number(row.valeur_totale) || 0,
        lignes: row.lignes || [],
        // Lu seulement (upsertInventaire ne le renvoie pas) : départage deux
        // inventaires validés à la même date, le dernier créé compte.
        createdAt: row.created_at || null,
      };
    },

    // ─── PERTES ───
    async listPertes(etabId, { strict = false } = {}) {
      const { data, error } = await toutesLesPages((de, a) => {
        let q = client.from('pertes').select('*');
        if (etabId) q = q.eq('etablissement_id', etabId);
        return q.order('date', { ascending: false }).order('id').range(de, a);
      });
      if (error) return _readFailed('[listPertes]', error, strict);
      return (data || []).map(this.mapPerteFromDB);
    },

    async upsertPerte(perte) {
      const payload = {
        id: perte.id || ('p-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: perte.etablissementId,
        date: perte.date,
        produit: perte.produit,
        categorie: perte.categorie || null,
        quantite: perte.quantite || 0,
        unite: perte.unite || 'pcs',
        valeur_unit: perte.valeurUnit || 0,
        motif: perte.motif || null,
        declare_par: perte.declarePar || null,
        valide: !!perte.valide,
        valide_par: perte.validePar || null,
        commentaire: perte.commentaire || null,
      };
      // Liens du lot 4 (produit du catalogue, fiche, ligne de mise en place,
      // source) : envoyés seulement quand l'écran les donne, pour qu'une
      // validation ou une correction ne les efface pas.
      if (perte.produitId !== undefined) payload.produit_id = perte.produitId || null;
      if (perte.recetteId !== undefined) payload.recette_id = perte.recetteId || null;
      if (perte.mepItemId !== undefined) payload.mep_item_id = perte.mepItemId || null;
      if (perte.source !== undefined) payload.source = perte.source || 'saisie';
      const { data, error } = await client.from('pertes').upsert(payload).select().single();
      if (error) throw error;
      return this.mapPerteFromDB(data);
    },

    async deletePerte(id) {
      const { error } = await client.from('pertes').delete().eq('id', id);
      if (error) throw error;
    },

    // ─── Compteur de factures (atomique multi-device) ───
    // Incrémente atomiquement le compteur (etablissement, date) via UPSERT Postgres
    // et retourne le nouveau numéro complet (FAC-YYYYMMDD-NN).
    // Fallback localStorage si la table n'existe pas encore (migration douce).
    async getNextFactureNumber(etabId, dateStr) {
      const d = dateStr ? new Date(dateStr + 'T12:00:00') : new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const dateForKey = `${y}-${m}-${dd}`;
      const datePart = `${y}${m}${dd}`;
      try {
        // Lire la valeur actuelle (ou 0 si pas de ligne)
        const { data: current, error: readErr } = await client
          .from('factures_compteurs')
          .select('last_seq')
          .eq('etablissement_id', etabId)
          .eq('date', dateForKey)
          .maybeSingle();
        if (readErr) throw readErr;
        const nextSeq = (current?.last_seq || 0) + 1;
        // Écrire la nouvelle valeur (UPSERT atomique au niveau ligne)
        const { error: writeErr } = await client
          .from('factures_compteurs')
          .upsert({
            etablissement_id: etabId,
            date: dateForKey,
            last_seq: nextSeq,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'etablissement_id,date' });
        if (writeErr) throw writeErr;
        return `FAC-${datePart}-${String(nextSeq).padStart(2, '0')}`;
      } catch (err) {
        // Fallback localStorage si la table n'existe pas (migration pas encore appliquée)
        console.warn('[getNextFactureNumber] DB échec, fallback localStorage', err);
        try {
          const key = `fac_counter_${datePart}`;
          const cnt = parseInt(readText(key, '0'), 10) + 1;
          writeText(key, String(cnt));
          return `FAC-${datePart}-${String(cnt).padStart(2, '0')}`;
        } catch {
          return `FAC-${datePart}-${Date.now().toString().slice(-3)}`;
        }
      }
    },

    mapPerteFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        date: row.date,
        produit: row.produit,
        categorie: row.categorie || '',
        quantite: Number(row.quantite) || 0,
        unite: row.unite,
        valeurUnit: Number(row.valeur_unit) || 0,
        motif: row.motif || '',
        declarePar: row.declare_par,
        valide: !!row.valide,
        validePar: row.valide_par,
        commentaire: row.commentaire || '',
        produitId: row.produit_id ?? null,
        recetteId: row.recette_id ?? null,
        mepItemId: row.mep_item_id ?? null,
        source: row.source || 'saisie',
      };
    },

    // ─── DOCUMENTS (dossiers + fichiers) ───
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [], pour
    // que le module distingue « aucun document » d'une lecture ratée.
    async listDocuments(etabId, { strict = false } = {}) {
      let q = client.from('documents').select('*').order('type', { ascending: true }).order('nom');
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listDocuments]', error, strict);
      return (data || []).map(this.mapDocumentFromDB);
    },

    // rolesVisibles (lot 5) : un dossier né réservé l'est dès l'insertion,
    // jamais visible un instant (consultant et patron, déclencheur).
    async createFolder({ etablissementId, parentId, nom, userId, rolesVisibles }) {
      const payload = {
        id: 'dir-' + Date.now() + Math.floor(Math.random() * 1000),
        etablissement_id: etablissementId,
        parent_id: parentId || null,
        type: 'folder',
        nom,
        uploaded_by: userId || null,
        ...(Array.isArray(rolesVisibles) ? { roles_visibles: rolesVisibles } : {}),
      };
      const { data, error } = await client.from('documents').insert(payload).select().single();
      if (error) throw error;
      return this.mapDocumentFromDB(data);
    },

    // Upload d'un fichier (PDF ou image) : upload dans storage puis insert dans
    // la table. `contentType` explicite : Safari laisse parfois `file.type`
    // vide (photos HEIC), et le bucket refuse un type absent de sa liste.
    async uploadFile({ etablissementId, parentId, file, userId, contentType }) {
      // Chemin : <etablissement_id>/<timestamp>-<nom-fichier>
      const timestamp = Date.now();
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${etablissementId}/${timestamp}-${cleanName}`;
      const mime = contentType || file.type || 'application/pdf';

      // 1. Upload dans storage
      const { error: upErr } = await client.storage.from('documents').upload(storagePath, file, {
        contentType: mime,
        upsert: false,
      });
      if (upErr) throw upErr;

      // 2. Insert dans la table
      const payload = {
        id: 'doc-' + timestamp + Math.floor(Math.random() * 1000),
        etablissement_id: etablissementId,
        parent_id: parentId || null,
        type: 'file',
        nom: file.name,
        storage_path: storagePath,
        mime_type: mime,
        taille: file.size,
        uploaded_by: userId || null,
      };
      const { data, error } = await client.from('documents').insert(payload).select().single();
      if (error) {
        // Rollback : supprimer le fichier uploadé
        await client.storage.from('documents').remove([storagePath]).catch(() => {});
        throw error;
      }
      return this.mapDocumentFromDB(data);
    },

    // Générer URL signée (valide 1h) pour lire/télécharger un document.
    // `download` (nom de fichier) : le serveur répond en pièce jointe, seul
    // moyen fiable d'enregistrer le fichier sur iPad (l'attribut download d'un
    // lien est ignoré pour une URL d'un autre domaine).
    async getFileURL(storagePath, { download = null } = {}) {
      const opts = download ? { download } : undefined;
      const { data, error } = await client.storage.from('documents').createSignedUrl(storagePath, 3600, opts);
      if (error) throw error;
      return data.signedUrl;
    },

    // Plan 15, lot 5 : la ligne part d'abord, les fichiers ensuite. Une
    // suppression refusée par la base (dossier réservé dans la descendance,
    // déclencheur documents_garde_suppression ; ou document caché) ne laisse
    // plus des lignes sans leurs fichiers.
    async deleteDocument(doc) {
      // Fichiers à retirer du stockage : celui du document, ou tous ceux de
      // la descendance d'un dossier (ON DELETE CASCADE sur parent_id gère les
      // lignes en base, pas les fichiers).
      let chemins = [];
      if (doc.type === 'file' && doc.storagePath) chemins = [doc.storagePath];
      if (doc.type === 'folder') {
        const collectPaths = async (parentId) => {
          const { data: kids } = await client.from('documents').select('*').eq('parent_id', parentId);
          const paths = [];
          for (const kid of (kids || [])) {
            if (kid.type === 'file' && kid.storage_path) paths.push(kid.storage_path);
            if (kid.type === 'folder') paths.push(...await collectPaths(kid.id));
          }
          return paths;
        };
        chemins = await collectPaths(doc.id);
      }
      const { data: supprimes, error } = await client.from('documents').delete().eq('id', doc.id).select('id');
      if (error) throw error;
      if (!supprimes || !supprimes.length) throw new Error('Vous ne pouvez pas supprimer ce document. Son accès est réservé ou il n’existe plus.');
      if (chemins.length > 0) {
        await client.storage.from('documents').remove(chemins).catch(err => console.error('[storage remove]', err));
      }
    },

    async renameDocument(id, newName) {
      const { data, error } = await client.from('documents').update({ nom: newName }).eq('id', id).select().single();
      if (error) throw error;
      return this.mapDocumentFromDB(data);
    },

    // Plan 15, lot 5 : rôles qui voient un dossier (null = toute l'équipe,
    // [] = la direction seule).
    // Consultant et patron seulement (déclencheur documents_garde_visibilite).
    async setDocumentRolesVisibles(id, roles) {
      const valeur = Array.isArray(roles) ? roles : null;
      const { data, error } = await client.from('documents').update({ roles_visibles: valeur }).eq('id', id).select().single();
      if (error) throw error;
      return this.mapDocumentFromDB(data);
    },

    async moveDocument(id, newParentId) {
      const { data, error } = await client.from('documents')
        .update({ parent_id: newParentId || null })
        .eq('id', id).select().single();
      if (error) throw error;
      return this.mapDocumentFromDB(data);
    },

    mapDocumentFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        parentId: row.parent_id,
        type: row.type,
        nom: row.nom,
        storagePath: row.storage_path,
        mimeType: row.mime_type,
        taille: row.taille,
        uploadedBy: row.uploaded_by,
        description: row.description || '',
        createdAt: row.created_at,
        // Plan 15, lot 5 : rôles qui voient ce dossier (null = toute l'équipe).
        // [] = la direction seule (consultant et patron).
        rolesVisibles: Array.isArray(row.roles_visibles) ? row.roles_visibles : null,
      };
    },

    // ─── CONSULTANT MESSAGES (1 message par établissement) ───
    async getConsultantMessage(etabId, { strict = false } = {}) {
      const { data, error } = await client.from('consultant_messages').select('*').eq('etablissement_id', etabId).maybeSingle();
      if (error) { console.error('[getConsultantMessage]', error); if (strict) throw error; return null; }
      if (!data) return null;
      return {
        etablissementId: data.etablissement_id,
        message: data.message || '',
        updatedBy: data.updated_by,
        updatedAt: data.updated_at,
      };
    },

    async setConsultantMessage(etabId, message, userId) {
      const { data, error } = await client.from('consultant_messages').upsert({
        etablissement_id: etabId,
        message,
        updated_by: userId,
        // Le default now() ne joue qu'à l'insert - sans ça, la date reste figée à la création.
        updated_at: new Date().toISOString(),
      }).select().single();
      if (error) throw error;
      return data;
    },

    // ─── MESSAGES PRIVÉS (messagerie à deux sens, RLS : participants seulement) ───
    mapPrivateMessageFromDB(row) {
      return {
        id: row.id,
        recipientId: row.recipient_id,
        senderId: row.sender_id,
        message: row.message,
        createdAt: row.created_at,
        readAt: row.read_at,
        // Vocal (lot C3) : chemin dans le compartiment messages-vocaux et
        // durée en secondes, les deux ou aucun (contrainte de la base).
        audioPath: row.audio_path || null,
        audioDureeS: row.audio_duree_s ?? null,
      };
    },

    async listPrivateMessages(recipientId) {
      const { data, error } = await client.from('private_messages')
        .select('*')
        .eq('recipient_id', recipientId)
        .order('created_at', { ascending: false });
      if (error) { console.error('[listPrivateMessages]', error); return []; }
      return (data || []).map(r => this.mapPrivateMessageFromDB(r));
    },

    // Toutes MES conversations, envoyés et reçus (RLS : seuls les deux
    // participants d'un message le voient, consultant compris).
    async listAllPrivateMessages() {
      const { data, error } = await client.from('private_messages')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) { console.error('[listAllPrivateMessages]', error); return []; }
      return (data || []).map(r => this.mapPrivateMessageFromDB(r));
    },

    async countUnreadPrivateMessages(recipientId) {
      const { count, error } = await client.from('private_messages')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_id', recipientId)
        .is('read_at', null);
      if (error) { console.error('[countUnreadPrivateMessages]', error); return 0; }
      return count || 0;
    },

    async sendPrivateMessage(recipientId, message, senderId) {
      const { data, error } = await client.from('private_messages').insert({
        recipient_id: recipientId,
        sender_id: senderId,
        message,
      }).select().single();
      if (error) throw error;
      return this.mapPrivateMessageFromDB(data);
    },

    // senderId (optionnel) : ne marque lue qu'UNE conversation, celle ouverte.
    async markPrivateMessagesRead(recipientId, senderId = null) {
      let q = client.from('private_messages')
        .update({ read_at: new Date().toISOString() })
        .eq('recipient_id', recipientId)
        .is('read_at', null);
      if (senderId) q = q.eq('sender_id', senderId);
      const { error } = await q;
      if (error) console.error('[markPrivateMessagesRead]', error);
    },

    // Message vocal (migration 20261113_messages_vocaux) : le fichier se dépose
    // d'abord dans le compartiment privé messages-vocaux, au chemin
    // <expéditeur>/<uuid>.<ext> calculé par l'appelant (upsert impossible : pas
    // de droit UPDATE), puis le message le cite. Si l'insertion échoue, le
    // fichier est retiré aussitôt pour ne pas laisser d'orphelin.
    async sendPrivateVoiceMessage({ recipientId, senderId, path, blob, contentType, dureeS, message }) {
      const store = client.storage.from('messages-vocaux');
      // Un Blob part en multipart avec son propre type (storage-js ignore alors
      // l'option contentType) : il est ré-enveloppé au type sans paramètre,
      // le seul que le compartiment accepte (« audio/webm », pas
      // « audio/webm;codecs=opus »).
      const corps = blob.type === contentType ? blob : new Blob([blob], { type: contentType });
      const { error: upErr } = await store.upload(path, corps, { contentType, upsert: false });
      if (upErr) throw upErr;
      const { data, error } = await client.from('private_messages').insert({
        recipient_id: recipientId,
        sender_id: senderId,
        message,
        audio_path: path,
        audio_duree_s: dureeS,
      }).select().single();
      if (error) {
        const { error: rmErr } = await store.remove([path]).catch((e) => ({ error: e }));
        if (rmErr) console.error('[sendPrivateVoiceMessage] fichier non retiré', rmErr);
        throw error;
      }
      return this.mapPrivateMessageFromDB(data);
    },

    // URL signées d'une heure, en une requête : { chemin: url }. Un chemin que
    // la politique refuse est absent du résultat.
    async getPrivateVoiceUrls(paths) {
      if (!paths?.length) return {};
      const { data, error } = await client.storage.from('messages-vocaux').createSignedUrls(paths, 3600);
      if (error) throw error;
      const urls = {};
      (data || []).forEach((d) => { if (d?.path && d.signedUrl && !d.error) urls[d.path] = d.signedUrl; });
      return urls;
    },

    // audioPath : le fichier d'un vocal est retiré après son message (une
    // ligne supprimée ne cite plus le fichier, qui n'est plus lisible que par
    // son auteur). Un retrait en échec laisse un orphelin pour la purge.
    async deletePrivateMessage(id, audioPath = null) {
      const { error } = await client.from('private_messages').delete().eq('id', id);
      if (error) throw error;
      if (audioPath) {
        const { error: rmErr } = await client.storage.from('messages-vocaux').remove([audioPath]).catch((e) => ({ error: e }));
        if (rmErr) console.error('[deletePrivateMessage] fichier non retiré', rmErr);
      }
    },

    // ─── HACCP - Zones ───
    async listHaccpZones(etabId, { strict = false } = {}) {
      let q = client.from('haccp_zones').select('*').order('nom');
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listHaccpZones]', error, strict);
      return (data || []).map(this.mapHaccpZoneFromDB);
    },
    async upsertHaccpZone(zone) {
      const payload = {
        id: zone.id || ('hz-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: zone.etablissementId,
        nom: zone.nom,
        type: zone.type || 'froid',
        cible: zone.cible ?? null,
        min_val: zone.min ?? null,
        max_val: zone.max ?? null,
        unite: zone.unite || '°C',
        icone: zone.icone || '❄',
        actif: zone.actif !== false,
      };
      const { data, error } = await client.from('haccp_zones').upsert(payload).select().single();
      if (error) throw error;
      return this.mapHaccpZoneFromDB(data);
    },
    async deleteHaccpZone(id) {
      const { error } = await client.from('haccp_zones').delete().eq('id', id);
      if (error) throw error;
    },
    mapHaccpZoneFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        nom: row.nom,
        type: row.type,
        cible: row.cible != null ? Number(row.cible) : null,
        min: row.min_val != null ? Number(row.min_val) : null,
        max: row.max_val != null ? Number(row.max_val) : null,
        unite: row.unite,
        icone: row.icone,
        actif: !!row.actif,
      };
    },

    // ─── HACCP - Créneaux de relevé ───
    // Grille horaire des tournées de température, propre à chaque établissement
    // (un seul shift au Rucher, double service à Woodland). Liste vide = aucun
    // créneau configuré : le module retombe sur la saisie libre. C'est aussi ce
    // qui est renvoyé si la table n'existe pas encore (migration non appliquée),
    // et c'est voulu : le front reste utilisable exactement comme avant.
    // En strict, seule une vraie erreur de lecture remonte ; la relation
    // absente reste une liste vide.
    async listHaccpCreneaux(etabId, { strict = false } = {}) {
      let q = client.from('haccp_creneaux').select('*').order('heure');
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) {
        if (_relationAbsente(error)) { console.error('[listHaccpCreneaux]', error); return []; }
        return _readFailed('[listHaccpCreneaux]', error, strict);
      }
      return (data || []).map(this.mapHaccpCreneauFromDB);
    },
    async upsertHaccpCreneau(creneau) {
      const payload = {
        id: creneau.id || ('hcr-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: creneau.etablissementId,
        label: creneau.label,
        heure: creneau.heure,
        actif: creneau.actif !== false,
        // Jours de la semaine (1 = lundi) ; null = tous les jours.
        jours: Array.isArray(creneau.jours) && creneau.jours.length ? creneau.jours : null,
      };
      const { data, error } = await client.from('haccp_creneaux').upsert(payload).select().single();
      if (error) throw error;
      return this.mapHaccpCreneauFromDB(data);
    },
    async deleteHaccpCreneau(id) {
      const { error } = await client.from('haccp_creneaux').delete().eq('id', id);
      if (error) throw error;
    },
    mapHaccpCreneauFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        label: row.label,
        // Postgres renvoie 'HH:MM:SS' pour un `time` : on garde HH:MM, seul
        // format manipulé par les <input type="time"> et par les relevés.
        heure: row.heure ? String(row.heure).slice(0, 5) : '',
        actif: !!row.actif,
        jours: Array.isArray(row.jours) && row.jours.length ? row.jours.map(Number) : null,
      };
    },

    // ─── HACCP - Control templates ───
    async listHaccpTpls(etabId, { strict = false } = {}) {
      let q = client.from('haccp_ctrl_templates').select('*').order('label');
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listHaccpTpls]', error, strict);
      return (data || []).map(this.mapHaccpTplFromDB);
    },
    async upsertHaccpTpl(tpl) {
      const payload = {
        id: tpl.id || ('ht-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: tpl.etablissementId,
        label: tpl.label,
        type: tpl.type || 'hygiene',
        frequence: tpl.frequence || 'Quotidien',
        actif: tpl.actif !== false,
        description: tpl.description || null,
      };
      const { data, error } = await client.from('haccp_ctrl_templates').upsert(payload).select().single();
      if (error) throw error;
      return this.mapHaccpTplFromDB(data);
    },
    async deleteHaccpTpl(id) {
      const { error } = await client.from('haccp_ctrl_templates').delete().eq('id', id);
      if (error) throw error;
    },
    mapHaccpTplFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        label: row.label,
        type: row.type,
        frequence: row.frequence,
        actif: !!row.actif,
        description: row.description || '',
      };
    },

    // ─── HACCP - Relevés ───
    async listHaccpReleves(etabId, { strict = false } = {}) {
      const { data, error } = await toutesLesPages((de, a) => {
        let q = client.from('haccp_releves').select('*');
        if (etabId) q = q.eq('etablissement_id', etabId);
        return q.order('date', { ascending: false }).order('heure', { ascending: false }).order('id').range(de, a);
      });
      if (error) return _readFailed('[listHaccpReleves]', error, strict);
      return (data || []).map(this.mapHaccpReleveFromDB);
    },
    async upsertHaccpReleve(releve) {
      const payload = {
        id: releve.id || ('hr-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: releve.etablissementId,
        zone_id: releve.zoneId,
        date: releve.date,
        heure: releve.heure,
        valeur: releve.valeur,
        operateur: releve.operateur || null,
        conforme: releve.conforme,
        commentaire: releve.commentaire || null,
      };
      const { data, error } = await client.from('haccp_releves').upsert(payload).select().single();
      if (error) throw error;
      return this.mapHaccpReleveFromDB(data);
    },
    // Rejeu d'un relevé pris sans réseau (lot 08) : insertion si absent, clé
    // `id`. Ne demande que le droit d'insérer, ne réécrit jamais une ligne
    // déjà en base. Charge utile champ par champ : rien de la file (zoneNom,
    // userId, createdAt, attempts) ne part vers la base. Rend { error }.
    async insertHaccpReleveSiAbsent(releve) {
      try {
        const payload = {
          id: releve.id,
          etablissement_id: releve.etablissementId,
          zone_id: releve.zoneId,
          date: releve.date,
          heure: releve.heure,
          valeur: releve.valeur,
          operateur: releve.operateur || null,
          conforme: releve.conforme,
          commentaire: releve.commentaire || null,
        };
        const { error } = await client.from('haccp_releves').upsert(payload, { onConflict: 'id', ignoreDuplicates: true });
        return { error: error || null };
      } catch (err) {
        return { error: err };
      }
    },
    async deleteHaccpReleve(id) {
      const { error } = await client.from('haccp_releves').delete().eq('id', id);
      if (error) throw error;
    },
    mapHaccpReleveFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        zoneId: row.zone_id,
        date: row.date,
        heure: row.heure ? row.heure.slice(0, 5) : '',
        valeur: Number(row.valeur) || 0,
        operateur: row.operateur,
        conforme: !!row.conforme,
        commentaire: row.commentaire || '',
      };
    },

    // ─── HACCP - Contrôles ───
    async listHaccpControls(etabId, { strict = false } = {}) {
      let q = client.from('haccp_controls').select('*').order('date', { ascending: false }).order('heure', { ascending: false });
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listHaccpControls]', error, strict);
      return (data || []).map(this.mapHaccpControlFromDB);
    },
    async upsertHaccpControl(ctrl) {
      const payload = {
        id: ctrl.id || ('hc-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: ctrl.etablissementId,
        template_id: ctrl.templateId || null,
        date: ctrl.date,
        heure: ctrl.heure || null,
        statut: ctrl.statut || 'conforme',
        operateur: ctrl.operateur || null,
        notes: ctrl.notes || null,
      };
      const { data, error } = await client.from('haccp_controls').upsert(payload).select().single();
      if (error) throw error;
      return this.mapHaccpControlFromDB(data);
    },
    async deleteHaccpControl(id) {
      const { error } = await client.from('haccp_controls').delete().eq('id', id);
      if (error) throw error;
    },
    mapHaccpControlFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        templateId: row.template_id,
        date: row.date,
        heure: row.heure ? row.heure.slice(0, 5) : '',
        statut: row.statut,
        operateur: row.operateur,
        notes: row.notes || '',
      };
    },

    // ─── HACCP - Traçabilité (photos d'étiquettes, classées Année/Mois/Jour) ───
    async listHaccpTracabilite(etabId) {
      let q = client.from('haccp_tracabilite').select('*').order('date', { ascending: false }).order('created_at', { ascending: false });
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) { console.error('[listHaccpTracabilite]', error); return []; }
      return (data || []).map(this.mapHaccpTracabiliteFromDB);
    },
    async createHaccpTracabilite(entry) {
      const payload = {
        id: entry.id || ('tr-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: entry.etablissementId,
        date: entry.date,
        produit: entry.produit || null,
        photo_url: entry.photoUrl,
        storage_path: entry.storagePath,
        operateur: entry.operateur || null,
        notes: entry.notes || null,
      };
      const { data, error } = await client.from('haccp_tracabilite').insert(payload).select().single();
      if (error) throw error;
      return this.mapHaccpTracabiliteFromDB(data);
    },
    // Suppression via l'Edge Function (ligne DB + fichier storage ensemble -
    // le bucket est en écriture service-only, le client ne peut pas y toucher).
    // Repli sur la suppression DB directe si la fonction déployée est une
    // ancienne version qui ne connaît pas encore l'action delete.
    async deleteHaccpTracabilite(id) {
      const { data: { session } } = await client.auth.getSession();
      if (session) {
        const { url: supabaseUrl, anonKey } = getSupabaseConfig();
        let res = null;
        try {
          res = await resilientFetch(`${supabaseUrl}/functions/v1/upload-haccp-photo`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session.access_token}`,
              apikey: anonKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ action: 'delete', id }),
          });
        } catch (err) {
          console.warn('[deleteHaccpTracabilite] Edge Function injoignable, repli DB direct', err);
        }
        if (res) {
          if (res.ok) return;
          const data = await res.json().catch(() => ({}));
          // 403 = vrai refus d'accès : ne pas le contourner par le repli
          if (res.status === 403) throw new Error(data.error || 'Vous n’avez pas accès à cet établissement.');
          console.warn('[deleteHaccpTracabilite] Edge Function indisponible, repli DB direct', data.error || res.status);
        }
      }
      const { error } = await client.from('haccp_tracabilite').delete().eq('id', id);
      if (error) throw error;
    },
    mapHaccpTracabiliteFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        date: row.date,
        produit: row.produit || '',
        photoUrl: row.photo_url,
        storagePath: row.storage_path,
        operateur: row.operateur,
        notes: row.notes || '',
        createdAt: row.created_at,
      };
    },
    // Upload cote serveur via l'Edge Function upload-haccp-photo. Meme principe
    // que uploadRecettePhoto : le client storage n'attache pas toujours le token
    // user a la requete storage, donc la fonction valide le JWT et ecrit avec la
    // cle service. Le path (Annee/Mois/Jour) est construit cote serveur.
    async uploadHaccpPhoto({ etabId, file }) {
      if (!file) throw new Error('Aucun fichier');
      const { data: { session } } = await client.auth.getSession();
      if (!session) throw new Error('Votre session a expiré. Reconnectez-vous, puis réessayez.');
      const { url: supabaseUrl, anonKey } = getSupabaseConfig();
      const form = new FormData();
      form.append('file', file);
      form.append('etabId', etabId || '');
      const res = await resilientFetch(`${supabaseUrl}/functions/v1/upload-haccp-photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, apikey: anonKey },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      return { path: data.path, url: data.url, date: data.date };
    },

    // ─── FICHES SALLE ───
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listFichesSalle(etabId, { strict = false, complet = false } = {}) {
      const requete = () => {
        let q = client.from('fiches_salle').select('*, carte_fiches_salle(carte_id)').order('nom');
        if (etabId) q = q.eq('etablissement_id', etabId);
        return q;
      };
      const { data, error } = complet
        ? await toutesLesPages((de, a) => requete().order('id').range(de, a))
        : await requete();
      if (error) return _readFailed('[listFichesSalle]', error, strict);
      return (data || []).map(this.mapFicheSalleFromDB);
    },
    async upsertFicheSalle(fiche) {
      const payload = {
        id: fiche.id || ('fs-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: fiche.etablissementId,
        nom: fiche.nom,
        categorie: fiche.categorie || 'Plats',
        statut: fiche.statut || 'active',
        description_service: fiche.descriptionService || null,
        temperature_service: fiche.temperatureService || null,
        dressage_notes: fiche.dressageNotes || null,
        allergenes: fiche.allergenes || [],
        accords: fiche.accords || [],
        accords_generaux: fiche.accordsGeneraux || [],
        infos_service: fiche.infosService || null,
        temps_preparation: fiche.tempsPreparation || null,
        modifie_par: fiche.modifiePar || null,
      };
      const { data, error } = await client.from('fiches_salle').upsert(payload).select().single();
      if (error) throw error;
      return this.mapFicheSalleFromDB(data);
    },
    async deleteFicheSalle(id) {
      const { error } = await client.from('fiches_salle').delete().eq('id', id);
      if (error) throw error;
    },
    mapFicheSalleFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        nom: row.nom,
        categorie: row.categorie,
        statut: row.statut,
        descriptionService: row.description_service || '',
        temperatureService: row.temperature_service || '',
        dressageNotes: row.dressage_notes || '',
        allergenes: row.allergenes || [],
        accords: row.accords || [],
        accordsGeneraux: row.accords_generaux || [],
        infosService: row.infos_service || '',
        tempsPreparation: row.temps_preparation || '',
        modifiePar: row.modifie_par,
        modifie: row.updated_at ? row.updated_at.slice(0, 10) : null,
        carteIds: (row.carte_fiches_salle || []).map(cf => cf.carte_id),
      };
    },

    // ─── COMMANDE (liste de produits a commander, partagee par etablissement) ───
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer [].
    async listCommandeItems(etabId, { strict = false } = {}) {
      let q = client.from('commande_items').select('*')
        .order('categorie', { ascending: true })
        .order('nom', { ascending: true });
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) return _readFailed('[listCommandeItems]', error, strict);
      return (data || []).map(this.mapCommandeItemFromDB);
    },

    async upsertCommandeItem(item) {
      const payload = {
        id: item.id || ('cmd-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: item.etablissementId,
        cle: item.cle,
        produit_id: item.produitId || null,
        nom: item.nom,
        categorie: item.categorie || 'Autres',
        unite: item.unite || '',
        besoin: item.besoin != null ? Number(item.besoin) : 0,
        quantite: item.quantite === '' || item.quantite == null ? null : Number(item.quantite),
        coche: !!item.coche,
        source: item.source || 'manual',
        ordre: item.ordre || 0,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await client.from('commande_items').upsert(payload).select().single();
      if (error) throw error;
      return this.mapCommandeItemFromDB(data);
    },

    async deleteCommandeItem(id) {
      const { error } = await client.from('commande_items').delete().eq('id', id);
      if (error) throw error;
    },

    // Genere / regenere les lignes « auto » a partir d'une liste calculee, sans
    // ecraser les cases cochees ni les quantites saisies (colonnes absentes du
    // payload upsert => preservees sur les lignes existantes). Les lignes « auto »
    // qui ne sont plus necessaires sont supprimees ; les lignes « manual » sont
    // toujours conservees.
    async generateCommande(etabId, computedItems) {
      const items = Array.isArray(computedItems) ? computedItems : [];
      const { data: existing, error: readErr } = await client
        .from('commande_items').select('id, cle, source, nom').eq('etablissement_id', etabId);
      if (readErr) throw readErr;
      const existingByCle = new Map((existing || []).map(r => [r.cle, r]));

      if (items.length) {
        const payload = items.map(it => {
          const ex = existingByCle.get(it.cle);
          return {
            etablissement_id: etabId,
            cle: it.cle,
            produit_id: it.produitId || null,
            // Préserve le nom existant (y compris renommé à la main) ; nomme les nouvelles lignes.
            nom: ex ? ex.nom : it.nom,
            categorie: it.categorie || 'Autres',
            unite: it.unite || '',
            besoin: Number(it.besoin) || 0,
            source: 'auto',
            ordre: it.ordre || 0,
            updated_at: new Date().toISOString(),
          };
        });
        const { error: upErr } = await client
          .from('commande_items').upsert(payload, { onConflict: 'etablissement_id,cle' });
        if (upErr) throw upErr;
      }

      const wanted = new Set(items.map(it => it.cle));
      const stale = (existing || []).filter(r => r.source === 'auto' && !wanted.has(r.cle)).map(r => r.id);
      if (stale.length) {
        const { error: delErr } = await client.from('commande_items').delete().in('id', stale);
        if (delErr) throw delErr;
      }
      return items.length;
    },

    mapCommandeItemFromDB(row) {
      if (!row) return null;
      return {
        id: row.id,
        etablissementId: row.etablissement_id,
        cle: row.cle,
        produitId: row.produit_id || null,
        nom: row.nom,
        categorie: row.categorie || 'Autres',
        unite: row.unite || '',
        besoin: row.besoin != null ? Number(row.besoin) : 0,
        quantite: row.quantite != null ? Number(row.quantite) : null,
        coche: !!row.coche,
        source: row.source || 'manual',
        ordre: row.ordre || 0,
      };
    },

    // ─── FOURNISSEURS ───
    async listFournisseurs(etabId) {
      let q = client.from('fournisseurs').select('*').order('nom');
      if (etabId) q = q.eq('etablissement_id', etabId);
      const { data, error } = await q;
      if (error) { console.error('[listFournisseurs]', error); return []; }
      return (data || []).map(r => ({
        id: r.id, etablissementId: r.etablissement_id, nom: r.nom,
        contact: r.contact || '', tel: r.tel || '', email: r.email || '',
        adresse: r.adresse || '', notes: r.notes || '', actif: !!r.actif,
      }));
    },
    async upsertFournisseur(f) {
      const payload = {
        id: f.id || ('fourn-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: f.etablissementId,
        nom: f.nom, contact: f.contact || null, tel: f.tel || null,
        email: f.email || null, adresse: f.adresse || null,
        notes: f.notes || null, actif: f.actif !== false,
      };
      const { data, error } = await client.from('fournisseurs').upsert(payload).select().single();
      if (error) throw error;
      _invalidateRead('produits'); // le nom du fournisseur est joint dans la liste produits
      return data;
    },
    async deleteFournisseur(id) {
      const { error } = await client.from('fournisseurs').delete().eq('id', id);
      if (error) throw error;
      _invalidateRead('produits');
    },

    // ─── PRODUITS ───
    // Lecture lourde (jointures imbriquées) → cache court + dédup in-flight.
    // Invalidée immédiatement par les écritures produits/fournisseurs ci-dessous
    // et par les events realtime (via subscribeReload → _invalidateForTables).
    // strict : cf. _readFailed - remonte l'erreur au lieu de renvoyer []. Une
    // erreur n'est jamais gardée en cache (_cachedRead l'efface) : la lecture
    // suivante repart vers la base.
    async listProduits(etabId, { strict = false } = {}) {
      try {
        return await _cachedRead('produits', etabId, async () => {
          // Par pages : le serveur ne rend jamais plus de 1000 lignes, et la
          // maison la plus fournie en compte déjà plus de 800.
          const { data, error } = await toutesLesPages((de, a) => {
            let q = client.from('produits')
              .select(`*, fournisseurs(nom), produit_fournisseurs(id,fournisseur_id,prix_achat,conditionnement,quantite_cond,unite_cond,prix_unitaire,est_principal,reference,fournisseurs(nom))`)
              .order('categorie').order('nom').order('id');
            if (etabId) q = q.eq('etablissement_id', etabId);
            return q.range(de, a);
          });
          if (error) throw error;
          return (data || []).map(r => this.mapProduitFromDB(r));
        });
      } catch (error) {
        return _readFailed('[listProduits]', error, strict);
      }
    },
    async searchProduits(etabId, query) {
      // Recherche full-text rapide
      let q = client.from('produits')
        .select(`*, produit_fournisseurs(prix_unitaire,est_principal,fournisseurs(nom))`)
        .eq('etablissement_id', etabId)
        .eq('actif', true)
        .ilike('nom', `%${query}%`)
        .order('nom')
        .limit(20);
      const { data, error } = await q;
      if (error) { console.error('[searchProduits]', error); return []; }
      return (data || []).map(r => this.mapProduitFromDB(r));
    },
    async upsertProduit(p) {
      const payload = {
        id: p.id || ('prod-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: p.etablissementId,
        nom: p.nom, categorie: p.categorie || 'Autres',
        unite_ref: p.uniteRef || 'g',
        // Garde anti-ecrasement du prix saisi.
        //
        // mapProduitFromDB expose dans `prixUnitaire` un prix DEJA RESOLU (celui du
        // fournisseur principal quand il existe) et garde la colonne brute dans
        // `prixUnitaireManuel`. Reecrire tel quel un produit relu de la base
        // remplacerait donc le prix saisi a la main par un prix fournisseur, en
        // silence : c'est ce qui se passait en attribuant un fournisseur depuis la
        // liste du catalogue. On privilegie la colonne brute des qu'elle est portee.
        //
        // Les objets neufs (imports, formulaire, creation depuis la liaison en masse)
        // ne portent pas la cle et retombent sur `prixUnitaire`, comme avant.
        prix_unitaire: Object.prototype.hasOwnProperty.call(p, 'prixUnitaireManuel')
          ? (p.prixUnitaireManuel != null ? parseFloat(p.prixUnitaireManuel) : null)
          : (p.prixUnitaire != null ? parseFloat(p.prixUnitaire) : null),
        actif: p.actif !== false,
        // Une colonne que l'appelant ne porte pas n'est pas envoyée : un fichier de
        // fournisseur ne connaît ni les allergènes ni les notes, et les remettait à
        // vide. Sur un produit neuf, la base pose ses valeurs par défaut.
        ...(Object.prototype.hasOwnProperty.call(p, 'sousCategorie') ? { sous_categorie: p.sousCategorie || null } : {}),
        ...(Object.prototype.hasOwnProperty.call(p, 'fournisseurId') ? { fournisseur_id: p.fournisseurId || null } : {}),
        ...(Object.prototype.hasOwnProperty.call(p, 'referenceFourn') ? { reference_fourn: p.referenceFourn || null } : {}),
        ...(Object.prototype.hasOwnProperty.call(p, 'conditionnement') ? { conditionnement: p.conditionnement || null } : {}),
        ...(Object.prototype.hasOwnProperty.call(p, 'notes') ? { notes: p.notes || null } : {}),
        ...(Object.prototype.hasOwnProperty.call(p, 'allergenes') ? { allergenes: p.allergenes || [] } : {}),
        // N'envoyées que si l'appelant les porte : un front déployé avant la
        // migration 20260811 ne doit pas casser l'upsert en écrivant des colonnes absentes.
        ...(Object.prototype.hasOwnProperty.call(p, 'strategiePrix')
          ? { strategie_prix: p.strategiePrix || 'max' } : {}),
        ...(Object.prototype.hasOwnProperty.call(p, 'prixVerrouille')
          ? { prix_verrouille: !!p.prixVerrouille } : {}),
        ...(Object.prototype.hasOwnProperty.call(p, 'prixMajLe')
          ? { prix_maj_le: p.prixMajLe || null } : {}),
      };
      const { data, error } = await client.from('produits').upsert(payload).select().single();
      if (error) throw error;
      _invalidateRead('produits'); // garde-fou : la saisie utilisateur est visible tout de suite
      return data;
    },
    async deleteProduit(id) {
      const { error } = await client.from('produits').delete().eq('id', id);
      if (error) throw error;
      _invalidateRead('produits');
    },
    mapProduitFromDB(row) {
      if (!row) return null;
      // Trouver fournisseur principal dans produit_fournisseurs
      const pfs = row.produit_fournisseurs || [];
      const principal = pfs.find(pf => pf.est_principal) || pfs[0] || null;
      return {
        id: row.id, etablissementId: row.etablissement_id,
        nom: row.nom, categorie: row.categorie, sousCategorie: row.sous_categorie || '',
        uniteRef: row.unite_ref,
        prixUnitaire: principal?.prix_unitaire ?? row.prix_unitaire ?? 0,
        prixUnitaireManuel: row.prix_unitaire,
        fournisseurId: row.fournisseur_id,
        fournisseurNom: row.fournisseurs?.nom || principal?.fournisseurs?.nom || '',
        referenceFourn: row.reference_fourn || '',
        conditionnement: row.conditionnement || '',
        actif: !!row.actif, notes: row.notes || '',
        allergenes: row.allergenes || [],
        // Stratégie de prix (migration 20260811). Exposées seulement si les colonnes
        // existent côté DB : un front déployé avant la migration ne doit rien voir.
        ...(row.strategie_prix !== undefined ? { strategiePrix: row.strategie_prix } : {}),
        ...(row.prix_verrouille !== undefined ? { prixVerrouille: !!row.prix_verrouille } : {}),
        ...(row.prix_maj_le !== undefined ? { prixMajLe: row.prix_maj_le } : {}),
        fournisseurs: pfs.map(pf => ({
          id: pf.id, fournisseurId: pf.fournisseur_id,
          fournisseurNom: pf.fournisseurs?.nom || '',
          prixAchat: pf.prix_achat, conditionnement: pf.conditionnement || '',
          quantiteCond: pf.quantite_cond, uniteCond: pf.unite_cond,
          prixUnitaire: pf.prix_unitaire, estPrincipal: pf.est_principal,
          reference: pf.reference || '',
        })),
      };
    },

    // ─── PRIX PAR FOURNISSEUR ───
    async upsertProduitFournisseur(pf) {
      const payload = {
        id: pf.id || ('pf-' + Date.now() + Math.floor(Math.random() * 1000)),
        produit_id: pf.produitId,
        fournisseur_id: pf.fournisseurId,
        prix_achat: parseFloat(pf.prixAchat) || 0,
        conditionnement: pf.conditionnement || null,
        quantite_cond: pf.quantiteCond ? parseFloat(pf.quantiteCond) : null,
        unite_cond: pf.uniteCond || null,
        est_principal: !!pf.estPrincipal,
        reference: pf.reference || null,
        delai_livraison: pf.delaiLivraison || null,
        notes: pf.notes || null,
      };
      const { data, error } = await client.from('produit_fournisseurs').upsert(payload).select().single();
      if (error) throw error;
      _invalidateRead('produits'); // le prix principal est agrégé dans la liste produits
      return data;
    },
    async deleteProduitFournisseur(id) {
      const { error } = await client.from('produit_fournisseurs').delete().eq('id', id);
      if (error) throw error;
      _invalidateRead('produits');
    },

    // Upsert d'une reference fournisseur par COUPLE (produit, fournisseur).
    //
    // produit_fournisseurs porte un index unique idx_pf_unique (produit_id,
    // fournisseur_id) : un produit n'a qu'une reference par fournisseur.
    // upsertProduitFournisseur genere un id neuf a chaque appel et violerait
    // donc cet index des la deuxieme facture du meme fournisseur. Ici on
    // reutilise la ligne existante quand elle existe.
    //
    // prix_unitaire n'est jamais envoye : c'est une colonne GENEREE, calculee
    // par Postgres depuis prix_achat, quantite_cond et unite_cond.
    async upsertProduitFournisseurParCouple(pf) {
      if (!pf?.produitId || !pf?.fournisseurId) throw new Error('Vérifiez que vous avez bien indiqué le produit et son fournisseur.');
      const { data: existant, error: errLect } = await client
        .from('produit_fournisseurs')
        .select('id, est_principal')
        .eq('produit_id', pf.produitId)
        .eq('fournisseur_id', pf.fournisseurId)
        .maybeSingle();
      if (errLect) throw errLect;

      const payload = {
        id: existant?.id || ('pf-' + Date.now() + Math.floor(Math.random() * 1000)),
        produit_id: pf.produitId,
        fournisseur_id: pf.fournisseurId,
        prix_achat: parseFloat(pf.prixAchat) || 0,
        conditionnement: pf.conditionnement || null,
        quantite_cond: pf.quantiteCond != null ? parseFloat(pf.quantiteCond) : null,
        unite_cond: pf.uniteCond || null,
        reference: pf.reference || null,
        // On ne touche pas au drapeau principal d'une ligne existante : c'est un
        // choix d'achat, pas une information de facture.
        est_principal: existant ? existant.est_principal : !!pf.estPrincipal,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await client.from('produit_fournisseurs').upsert(payload).select().single();
      if (error) throw error;
      _invalidateRead('produits');
      return data;
    },

    // ─── SESSIONS DE SCAN DE FACTURE (migration 20260811) ───
    async listScansFacture(etabId, limit = 20) {
      const { data, error } = await client
        .from('scans_facture')
        .select('*, fournisseurs(nom)')
        .eq('etablissement_id', etabId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) { console.error('[listScansFacture]', error); return []; }
      return (data || []).map(r => this.mapScanFactureFromDB(r));
    },
    async upsertScanFacture(s) {
      const payload = {
        id: s.id || ('scan-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: s.etablissementId,
        fournisseur_id: s.fournisseurId || null,
        statut: s.statut || 'brouillon',
        document_urls: s.documentUrls || [],
        date_facture: s.dateFacture || null,
        numero_facture: s.numeroFacture || null,
        total_facture: s.totalFacture != null ? parseFloat(s.totalFacture) : null,
        lignes: s.lignes || [],
        nb_lignes: s.nbLignes ?? (Array.isArray(s.lignes) ? s.lignes.length : 0),
        nb_appliquees: s.nbAppliquees ?? 0,
        created_by: s.createdBy || null,
        ...(s.statut === 'valide' ? { valide_le: new Date().toISOString() } : {}),
      };
      const { data, error } = await client.from('scans_facture').upsert(payload).select().single();
      if (error) throw error;
      return this.mapScanFactureFromDB(data);
    },
    mapScanFactureFromDB(row) {
      if (!row) return null;
      return {
        id: row.id, etablissementId: row.etablissement_id,
        fournisseurId: row.fournisseur_id, fournisseurNom: row.fournisseurs?.nom || '',
        statut: row.statut, documentUrls: row.document_urls || [],
        dateFacture: row.date_facture, numeroFacture: row.numero_facture || '',
        totalFacture: row.total_facture, lignes: row.lignes || [],
        nbLignes: row.nb_lignes, nbAppliquees: row.nb_appliquees,
        createdAt: row.created_at, createdBy: row.created_by, valideLe: row.valide_le,
      };
    },

    // ─── DOCUMENTS D'ACHAT DE L'INVENTAIRE (migration 20260928) ───
    // Factures et bons lus par l'IA depuis l'onglet « Achats » de l'inventaire.
    // Renvoie null quand la table n'existe pas encore (migration non appliquée) :
    // l'écran l'annonce au lieu d'afficher « aucun document ». Toute autre erreur
    // remonte, une lecture vide ne doit pas passer pour une période sans achat.
    // Lu par pages de 1000 : PostgREST plafonne une réponse sans le dire, et
    // une liste tronquée passerait pour la liste entière (analyses des
    // dépenses, comptabilité). L'ordre finit par l'id : sans départage, deux
    // pages pourraient rendre deux fois la même pièce.
    async listAchatsDocuments(etabId) {
      const PAGE = 1000;
      const lignes = [];
      for (let de = 0; ; de += PAGE) {
        const { data, error } = await client
          .from('achats_documents')
          .select('*')
          .eq('etablissement_id', etabId)
          .order('date_document', { ascending: false, nullsFirst: true })
          .order('id')
          .range(de, de + PAGE - 1);
        if (error) {
          if (_relationAbsente(error)) return null;
          console.error('[listAchatsDocuments]', error);
          throw error;
        }
        lignes.push(...(data || []));
        if (!data || data.length < PAGE) break;
      }
      return lignes.map(r => this.mapAchatsDocumentFromDB(r));
    },
    // Les colonnes de l'onglet Factures (migration 20261007) ne passent pas par
    // cet upsert, qui réécrit le document entier depuis l'état d'un écran :
    //   - le règlement (regle_*) n'y passe jamais : il a ses propres écritures
    //     ciblées (reglerFacturesAchat), sinon un rattachement de ligne fait
    //     depuis un état un peu ancien effacerait un règlement tout juste posé ;
    //   - le TTC et l'échéance seulement à la création (`creation: true`, la
    //     lecture IA) ; ensuite ils se corrigent par majFactureAchat ;
    //   - le taux et le montant de TVA (migration 20261029) aussi, seulement à
    //     la création : ensuite majFactureAchat les corrige, et la base réserve
    //     le taux au droit de régler (déclencheur achats_documents_garde_tva).
    //     Renvoyés à chaque rattachement depuis un état ancien, ils réécriraient
    //     un taux tout juste corrigé sur un autre appareil, ou seraient refusés.
    async upsertAchatsDocument(d, { creation = false } = {}) {
      const payload = {
        id: d.id || ('achat-' + Date.now() + Math.floor(Math.random() * 1000)),
        etablissement_id: d.etablissementId,
        perimetre: (d.perimetre || '').trim() || 'Général',
        type_document: d.typeDocument || 'facture',
        fournisseur_nom: d.fournisseurNom || null,
        fournisseur_id: d.fournisseurId || null,
        numero: d.numero || null,
        date_document: d.dateDocument || null,
        total_ht: d.totalHT != null && d.totalHT !== '' ? Number(d.totalHT) : null,
        lignes: d.lignes || [],
        exclu: !!d.exclu,
        source: d.source || null,
        nom_fichier: d.nomFichier || null,
        created_by: d.createdBy || null,
      };
      if (creation) {
        payload.total_ttc = d.totalTTC != null && d.totalTTC !== '' ? Number(d.totalTTC) : null;
        payload.date_echeance = d.dateEcheance || null;
        payload.tva_taux = d.tvaTaux != null && d.tvaTaux !== '' ? Number(d.tvaTaux) : null;
        payload.montant_tva = d.montantTva != null && d.montantTva !== '' ? Number(d.montantTva) : null;
      }
      const { data, error } = await client.from('achats_documents').upsert(payload).select().single();
      if (error) throw error;
      return this.mapAchatsDocumentFromDB(data);
    },
    async deleteAchatsDocument(id) {
      const { error } = await client.from('achats_documents').delete().eq('id', id);
      if (error) throw error;
    },
    // Montant à payer, échéance, date, taux ou montant de TVA d'une facture,
    // corrigés à la main depuis l'onglet Factures : seuls les champs passés
    // sont écrits.
    async majFactureAchat(id, { totalTTC, dateEcheance, dateDocument, tvaTaux, montantTva, tvaValideeLe }) {
      const patch = {};
      if (totalTTC !== undefined) patch.total_ttc = totalTTC != null && totalTTC !== '' ? Number(totalTTC) : null;
      if (dateEcheance !== undefined) patch.date_echeance = dateEcheance || null;
      if (dateDocument !== undefined) patch.date_document = dateDocument || null;
      if (tvaTaux !== undefined) patch.tva_taux = tvaTaux != null && tvaTaux !== '' ? Number(tvaTaux) : null;
      if (montantTva !== undefined) patch.montant_tva = montantTva != null && montantTva !== '' ? Number(montantTva) : null;
      // Validation « telle quelle » d'une TVA qui ne s'accorde pas (migration
      // 20261126) : elle tombe dès que le TTC ou le taux change, sauf si
      // l'appelant la pose lui-même (« Vérifier la lecture »).
      if (tvaValideeLe !== undefined) patch.tva_validee_le = tvaValideeLe || null;
      else if (totalTTC !== undefined || tvaTaux !== undefined) patch.tva_validee_le = null;
      const { data, error } = await client.from('achats_documents').update(patch).eq('id', id).select().single();
      if (error) throw error;
      return this.mapAchatsDocumentFromDB(data);
    },
    // Règlement d'une ou plusieurs factures. `reglement` null = annuler le
    // règlement. Refusé en base (42501) sans le droit manage:factures_achat ;
    // une ligne que la RLS cache ne revient pas : on compte ce qui est revenu.
    // `nouveau` : ne touche que les factures encore à régler, pour qu'un
    // second appareil n'écrase pas en silence le règlement posé par un autre
    // (l'appelant voit la différence entre demandées et revenues).
    async reglerFacturesAchat(ids, reglement, { nouveau = false } = {}) {
      const liste = (ids || []).filter(Boolean);
      if (!liste.length) return [];
      const patch = reglement
        ? { regle_le: reglement.regleLe, regle_mode: reglement.regleMode || null, regle_note: (reglement.regleNote || '').trim() || null }
        : { regle_le: null, regle_mode: null, regle_note: null };
      let q = client.from('achats_documents').update(patch).in('id', liste);
      if (nouveau) q = q.is('regle_le', null);
      const { data, error } = await q.select();
      if (error) throw error;
      return (data || []).map(r => this.mapAchatsDocumentFromDB(r));
    },
    // Renommage d'un périmètre d'inventaire : ses factures et bons suivent.
    // « Général » couvre aussi les documents enregistrés sans périmètre.
    async renommerPerimetreAchats(etabId, ancien, nouveau) {
      let q = client.from('achats_documents').update({ perimetre: nouveau }).eq('etablissement_id', etabId);
      q = ancien === 'Général' ? q.in('perimetre', ['Général', '']) : q.eq('perimetre', ancien);
      const { data, error } = await q.select('id');
      if (error) {
        if (_relationAbsente(error)) return 0;
        throw error;
      }
      return (data || []).length;
    },

    // Pièces des documents d'achat (photos, PDF tels que déposés), rangées dans
    // le bucket `documents` sous <etablissement>/achats/<id du document>/.
    // La politique du bucket (dossier racine = établissement) les ouvre à toute
    // l'équipe de l'établissement, sans colonne ni migration. Aucune ligne dans
    // la table `documents` : elles n'apparaissent pas dans le module Documents.
    async uploadAchatsPieces(etabId, docId, pieces) {
      const chemins = [];
      try {
        for (let i = 0; i < pieces.length; i += 1) {
          const { file, contentType } = pieces[i];
          const nom = String(file.name || 'piece').replace(/[^a-zA-Z0-9._-]/g, '_');
          const chemin = `${etabId}/achats/${docId}/${i + 1}-${nom}`;
          const { error } = await client.storage.from('documents').upload(chemin, file, { contentType, upsert: false });
          if (error) throw error;
          chemins.push(chemin);
        }
      } catch (err) {
        // Tout ou rien : un document à moitié photographié tromperait la relecture.
        if (chemins.length) await client.storage.from('documents').remove(chemins).catch(() => {});
        throw err;
      }
      return chemins;
    },
    // Ids des documents d'achat qui ont au moins une pièce enregistrée.
    async listAchatsDocsAvecPieces(etabId) {
      const { data, error } = await client.storage.from('documents').list(`${etabId}/achats`, { limit: 1000 });
      if (error) throw error;
      return new Set((data || []).map(e => e.name));
    },
    // Pièces d'un document, dans l'ordre des pages, avec une URL signée (1 h).
    async listAchatsPieces(etabId, docId) {
      const dossier = `${etabId}/achats/${docId}`;
      const { data, error } = await client.storage.from('documents').list(dossier, { limit: 100 });
      if (error) throw error;
      const fichiers = (data || [])
        .filter(f => f.id) // un sous-dossier n'a pas d'id
        .sort((a, b) => (parseInt(a.name, 10) || 0) - (parseInt(b.name, 10) || 0));
      if (!fichiers.length) return [];
      const chemins = fichiers.map(f => `${dossier}/${f.name}`);
      const { data: urls, error: errUrls } = await client.storage.from('documents').createSignedUrls(chemins, 3600);
      if (errUrls) throw errUrls;
      return fichiers.map((f, i) => ({
        chemin: chemins[i],
        nom: f.name.replace(/^\d+-/, ''),
        type: f.metadata?.mimetype || '',
        taille: f.metadata?.size || 0,
        url: urls?.[i]?.signedUrl || null,
      }));
    },
    async removeAchatsPieces(etabId, docId) {
      const dossier = `${etabId}/achats/${docId}`;
      const { data, error } = await client.storage.from('documents').list(dossier, { limit: 100 });
      if (error) throw error;
      const chemins = (data || []).filter(f => f.id).map(f => `${dossier}/${f.name}`);
      if (!chemins.length) return;
      const { error: errRm } = await client.storage.from('documents').remove(chemins);
      if (errRm) throw errRm;
    },
    mapAchatsDocumentFromDB(row) {
      if (!row) return null;
      return {
        id: row.id, etablissementId: row.etablissement_id,
        perimetre: row.perimetre || '',
        typeDocument: row.type_document || 'facture',
        fournisseurNom: row.fournisseur_nom || '', fournisseurId: row.fournisseur_id,
        numero: row.numero || '', dateDocument: row.date_document,
        totalHT: row.total_ht != null ? Number(row.total_ht) : null,
        totalTTC: row.total_ttc != null ? Number(row.total_ttc) : null,
        tvaTaux: row.tva_taux != null ? Number(row.tva_taux) : null,
        montantTva: row.montant_tva != null ? Number(row.montant_tva) : null,
        tvaValideeLe: row.tva_validee_le || null,
        dateEcheance: row.date_echeance || null,
        regleLe: row.regle_le || null, regleMode: row.regle_mode || '', regleNote: row.regle_note || '',
        lignes: row.lignes || [], exclu: !!row.exclu,
        source: row.source || '', nomFichier: row.nom_fichier || '',
        createdAt: row.created_at, createdBy: row.created_by,
      };
    },

    // ─── HISTORIQUE DES PRIX (migration 20260811) ───
    // Chaque changement de prix laisse une trace datée de la facture, pas de l'import.
    async listPrixHistorique(produitId, limit = 50) {
      if (!produitId) return [];
      const { data, error } = await client
        .from('produit_prix_historique')
        .select('*, fournisseurs(nom)')
        .eq('produit_id', produitId)
        .order('releve_le', { ascending: false })
        .limit(limit);
      if (error) { console.error('[listPrixHistorique]', error); return []; }
      return (data || []).map(r => ({
        id: r.id, produitId: r.produit_id,
        fournisseurId: r.fournisseur_id, fournisseurNom: r.fournisseurs?.nom || '',
        prixUnitaire: r.prix_unitaire, prixAchat: r.prix_achat,
        quantiteCond: r.quantite_cond, uniteCond: r.unite_cond,
        source: r.source, scanId: r.scan_id, documentUrl: r.document_url,
        releveLe: r.releve_le, createdAt: r.created_at, createdBy: r.created_by,
      }));
    },
    async ajouterPrixHistorique(h) {
      const payload = {
        id: h.id || ('pph-' + Date.now() + Math.floor(Math.random() * 1000)),
        produit_id: h.produitId,
        fournisseur_id: h.fournisseurId || null,
        prix_unitaire: parseFloat(h.prixUnitaire),
        prix_achat: h.prixAchat != null ? parseFloat(h.prixAchat) : null,
        quantite_cond: h.quantiteCond != null ? parseFloat(h.quantiteCond) : null,
        unite_cond: h.uniteCond || null,
        source: h.source || 'manuel',
        scan_id: h.scanId || null,
        document_url: h.documentUrl || null,
        releve_le: h.releveLe || new Date().toISOString().slice(0, 10),
        created_by: h.createdBy || null,
      };
      const { data, error } = await client.from('produit_prix_historique').insert(payload).select().single();
      if (error) throw error;
      return data;
    },

    // ─── ALIAS FOURNISSEURS (migration 20260811) ───
    // « Ce libellé de facture désigne ce produit » : appris une fois, réutilisé sans IA.
    async listProduitAlias(produitId) {
      if (!produitId) return [];
      const { data, error } = await client
        .from('produit_alias')
        .select('*, fournisseurs(nom)')
        .eq('produit_id', produitId)
        .order('created_at', { ascending: false });
      if (error) { console.error('[listProduitAlias]', error); return []; }
      return (data || []).map(r => ({
        id: r.id, produitId: r.produit_id,
        fournisseurId: r.fournisseur_id, fournisseurNom: r.fournisseurs?.nom || '',
        libelle: r.libelle, libelleNorm: r.libelle_norm,
        referenceFourn: r.reference_fourn || '', source: r.source, createdAt: r.created_at,
      }));
    },
    // Tous les alias d'un etablissement, pour le rapprochement d'une facture.
    // La jointure !inner sur produits porte le filtre d'etablissement ; la RLS
    // de produit_alias passe deja par ce meme parent.
    async listProduitAliasEtab(etabId) {
      if (!etabId) return [];
      const { data, error } = await client
        .from('produit_alias')
        .select('*, produits!inner(etablissement_id)')
        .eq('produits.etablissement_id', etabId);
      if (error) { console.error('[listProduitAliasEtab]', error); return []; }
      return (data || []).map(r => ({
        id: r.id, produitId: r.produit_id, fournisseurId: r.fournisseur_id,
        libelle: r.libelle, libelleNorm: r.libelle_norm,
        referenceFourn: r.reference_fourn || '', source: r.source,
      }));
    },
    async upsertProduitAlias(a) {
      const payload = {
        id: a.id || ('alias-' + Date.now() + Math.floor(Math.random() * 1000)),
        produit_id: a.produitId,
        fournisseur_id: a.fournisseurId || null,
        libelle: a.libelle,
        libelle_norm: a.libelleNorm,
        reference_fourn: a.referenceFourn || null,
        source: a.source || 'manuel',
        created_by: a.createdBy || null,
      };
      const { data, error } = await client.from('produit_alias').upsert(payload).select().single();
      if (error) throw error;
      return data;
    },
    async deleteProduitAlias(id) {
      const { error } = await client.from('produit_alias').delete().eq('id', id);
      if (error) throw error;
    },
  };

  // ─────────────────────────────────────────
  // REALTIME helpers
  // Usage : sb.subscribe('profiles', (payload) => { ... })
  // payload.eventType = INSERT | UPDATE | DELETE
  // payload.new = row après, payload.old = row avant (DELETE)
  // ─────────────────────────────────────────
  // Compteur global pour garantir l'unicité même si plusieurs subscribe()
  // sont appelés dans la même milliseconde (cas React StrictMode + remontages rapides)
  let _channelCounter = 0;

  const realtime = {
    subscribe(table, callback) {
      // Unicité ultra-robuste : compteur incrémental + timestamp + random
      _channelCounter += 1;
      const uniqueSuffix = `${Date.now()}-${_channelCounter}-${Math.random().toString(36).slice(2, 8)}`;
      const channelName = `rt:${table}:${uniqueSuffix}`;
      const channel = client.channel(channelName)
        .on('postgres_changes', { event: '*', schema: 'public', table }, callback)
        .subscribe();
      // Retourne une fonction de cleanup qui retire proprement le channel
      return () => {
        try { client.removeChannel(channel); }
        catch (e) { console.warn('[realtime cleanup]', e); }
      };
    },

    // Souscription « refetch » coalescée : écoute une ou plusieurs tables et
    // déclenche UN SEUL reloadFn débouncé, quelle que soit la rafale d'events.
    // Comportement identique à N subscribe(table, reloadFn) (reloadFn fait un
    // refetch complet, idempotent) mais :
    //   - regroupe une rafale multi-tables/multi-lignes en 1 seul reload
    //   - réduit drastiquement les refetch sous charge concurrente (multi-user)
    // À utiliser pour les callbacks qui rechargent toute une liste. NE PAS
    // utiliser quand le callback a besoin de chaque payload.new/old individuel
    // (ex. Planning) : utiliser subscribe() dans ce cas.
    //
    // debounceMs = 500 : fenêtre de coalescence. Sous édition concurrente
    // (plusieurs utilisateurs), une rafale d'events est regroupée en UN seul
    // refetch → réduit les « tempêtes de rechargement ». 500 ms reste
    // imperceptible à l'usage tout en divisant la charge sous forte activité.
    //
    // Le même reloadFn est aussi rejoué au réveil de l'appareil (cf.
    // subscribeResume en haut de fichier) : pendant la veille le canal realtime
    // est mort, aucun event n'arrive, et sans ça le module resterait figé sur
    // les données d'avant la veille - ou vide si sa dernière lecture a échoué.
    subscribeReload(tables, reloadFn, { debounceMs = 500 } = {}) {
      const list = Array.isArray(tables) ? tables : [tables];
      let timer = null;
      let cancelled = false;
      const schedule = () => {
        if (cancelled) return;
        // Garde-fou #1 : on invalide le cache de lecture sur le MÊME event qui
        // déclenche le reload. Un seul chemin de rafraîchissement → le reload
        // débouncé refetch toujours des données fraîches (pas de divergence).
        _invalidateForTables(list);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; if (!cancelled) reloadFn(); }, debounceMs);
      };
      const unsubs = list.map(t => this.subscribe(t, schedule));
      const offResume = subscribeResume(schedule);
      return () => {
        cancelled = true;
        offResume();
        if (timer) { clearTimeout(timer); timer = null; }
        unsubs.forEach(u => u && u());
      };
    }
  };

  // ─────────────────────────────────────────
  // Expose
  // ─────────────────────────────────────────
  const legacySupabase = { client, auth, db, realtime };
  setLegacySB(legacySupabase);
  return legacySupabase;
}
