import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReglageModifie } from '../services/reglagesSignal.js';
import { supabase } from '../services/supabase.js';
import { dbService } from '../services/dbService.js';
import {
  categorieDe, changementsRoles, ecrituresOrdre, rolesOfficeDepuisFamilles, rolesOfficeDepuisLignes,
} from '../modules/planning/categoriesEquipe.js';

// ─────────────────────────────────────────────────────────────────────────────
// usePlanningGroupes - catégories de l'équipe d'un établissement (les groupes
// du planning : Salle, Cuisine, puis celles de la maison), affectation des
// personnes, rôles d'office et comptes de pointage partagés (migrations
// 20261005_planning_groupes_postes et 20261211_categories_equipe_*).
//
// Même contrat que usePlanningMasques :
//   status 'loading' | 'ready' | 'error' | 'absent' (migration pas encore
//   appliquée : aucune catégorie, le planning s'affiche comme avant).
// Une lecture en échec ne vide jamais ce qui est affiché ; elle est retentée.
//
// Catégorie d'une personne : categorieDe (categoriesEquipe.js), même règle que
// planning_groupe_de() en base. Rôles d'office : la table planning_groupe_roles ;
// tant qu'elle n'existe pas (rolesModifiables false), ils se déduisent de la
// famille de Salle et de Cuisine, comme avant, et Salle et Cuisine ne se
// suppriment pas (les politiques d'avant le refusent).
// ─────────────────────────────────────────────────────────────────────────────

const TABLES = ['planning_groupes', 'planning_groupe_membres', 'pointage_postes', 'planning_groupe_roles'];
const RELATION_ABSENTE = new Set(['42P01', 'PGRST205', 'PGRST202']);
const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;
export const REFUS_CATEGORIES = "Pour modifier les catégories, demandez le droit « Gérer les catégories de l’équipe ».";
const REFUS_AFFECTATION = 'Seuls les responsables du planning peuvent déplacer une personne dans une autre catégorie.';
const REFUS_POSTES = 'Seuls le patron et votre consultant peuvent configurer les comptes de pointage partagés.';

function messageErreur(error, refus) {
  console.error('[usePlanningGroupes] erreur Supabase', error);
  if (RELATION_ABSENTE.has(error.code)) return 'Les catégories ne sont pas encore activées sur la base de données.';
  if (String(error.code) === '42501') return refus;
  if (String(error.code) === '23505') return 'Une catégorie porte déjà ce nom.';
  if (String(error.code) === '23514') return 'Choisissez un nom de catégorie de 1 à 40 caractères.';
  if (String(error.code) === 'P0002') return "Cette catégorie n’existe plus. La liste est à jour.";
  if (String(error.code) === '22023') return "Choisissez une autre catégorie d’accueil. Celle-ci n’est plus disponible.";
  return 'Nous avons rencontré un problème technique. Vous pouvez réessayer ou contacter le support.';
}

// Règle des pourboires de la caisse, telle qu'écrite dans caisse_reglages
// (valeur brute, à lire par lireReglePourboires). null quand il n'y en a pas
// ou qu'elle n'a pas pu être lue : la fenêtre de suppression n'en parle pas.
export async function lireReglePourboiresBrute(etablissementId) {
  if (!etablissementId) return null;
  const { data, error } = await supabase
    .from('caisse_reglages')
    .select('config')
    .eq('etablissement_id', etablissementId)
    .maybeSingle();
  if (error) return null;
  return data?.config?.pourboires ?? null;
}

export function usePlanningGroupes(etablissementId) {
  const [groupes, setGroupes] = useState([]);
  const [membres, setMembres] = useState([]); // [{ user_id, groupe_id }]
  const [postes, setPostes] = useState([]);   // [{ user_id, groupe_id }]
  const [lignesRoles, setLignesRoles] = useState([]); // [{ role, groupe_id }]
  // La table des rôles d'office existe (migration 20261211 posée).
  const [rolesModifiables, setRolesModifiables] = useState(false);
  const [status, setStatus] = useState(etablissementId ? 'loading' : 'ready');
  const reloadRef = useRef(null);
  // Réglé dans la page des réglages : un Planning resté monté relit au signal
  // de changement, même sans temps réel.
  useReglageModifie('planning_groupes', () => reloadRef.current?.());

  useEffect(() => {
    if (!etablissementId) {
      setGroupes([]); setMembres([]); setPostes([]); setLignesRoles([]);
      setRolesModifiables(false);
      setStatus('ready');
      return undefined;
    }
    let mounted = true;
    let retryTimer = null;
    let retryDelay = RETRY_MIN_MS;
    let loadedOnce = false;

    const reload = async () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      const [g, m, p, r] = await Promise.all([
        supabase.from('planning_groupes').select('id, nom, famille, ordre').eq('etablissement_id', etablissementId),
        supabase.from('planning_groupe_membres').select('user_id, groupe_id').eq('etablissement_id', etablissementId),
        supabase.from('pointage_postes').select('user_id, groupe_id').eq('etablissement_id', etablissementId),
        supabase.from('planning_groupe_roles').select('role, groupe_id').eq('etablissement_id', etablissementId),
      ]);
      if (!mounted) return;

      const error = g.error || m.error || p.error;
      if (error) {
        if (RELATION_ABSENTE.has(error.code)) {
          setGroupes([]); setMembres([]); setPostes([]); setLignesRoles([]);
          setRolesModifiables(false);
          setStatus('absent');
          return;
        }
        console.error('[usePlanningGroupes] lecture', error);
        if (!loadedOnce) setStatus('error');
        retryTimer = setTimeout(reload, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
        return;
      }
      // Rôles d'office : table absente = avant la migration, rangement par la
      // famille. Une autre erreur est un échec de lecture comme les autres.
      const rolesAbsents = r.error && RELATION_ABSENTE.has(r.error.code);
      if (r.error && !rolesAbsents) {
        console.error('[usePlanningGroupes] lecture des rôles d\'office', r.error);
        if (!loadedOnce) setStatus('error');
        retryTimer = setTimeout(reload, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
        return;
      }

      loadedOnce = true;
      retryDelay = RETRY_MIN_MS;
      setGroupes(g.data || []);
      setMembres(m.data || []);
      setPostes(p.data || []);
      setLignesRoles(rolesAbsents ? [] : (r.data || []));
      setRolesModifiables(!rolesAbsents);
      setStatus('ready');
    };

    reloadRef.current = reload;
    setGroupes([]); setMembres([]); setPostes([]); setLignesRoles([]);
    setStatus('loading');
    reload();

    // subscribeReload rejoue aussi la lecture au réveil de l'appareil.
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload
      ? realtime.subscribeReload(TABLES, () => { if (mounted) reload(); })
      : null;

    return () => {
      mounted = false;
      reloadRef.current = null;
      if (retryTimer) clearTimeout(retryTimer);
      if (unsub) unsub();
    };
  }, [etablissementId]);

  // Catégories triées : ordre puis nom.
  const groupesTries = useMemo(
    () => [...groupes].sort((a, b) => (a.ordre - b.ordre) || a.nom.localeCompare(b.nom, 'fr')),
    [groupes]
  );

  const affectations = useMemo(() => {
    const map = new Map();
    membres.forEach((r) => map.set(r.user_id, r.groupe_id));
    return map;
  }, [membres]);

  // Rôles d'office : Map(role → id de catégorie).
  const rolesOffice = useMemo(
    () => (rolesModifiables ? rolesOfficeDepuisLignes(lignesRoles, groupes) : rolesOfficeDepuisFamilles(groupes)),
    [rolesModifiables, lignesRoles, groupes]
  );

  // groupeDe(personne) → id de la catégorie, ou null (« Sans catégorie »).
  const groupeDe = useCallback(
    (personne) => categorieDe(personne, { affectations, rolesOffice, groupes }),
    [affectations, rolesOffice, groupes]
  );

  // Comptes de pointage partagés : user_id → Set(groupe_id).
  const postesParCompte = useMemo(() => {
    const map = new Map();
    postes.forEach((r) => {
      if (!map.has(r.user_id)) map.set(r.user_id, new Set());
      map.get(r.user_id).add(r.groupe_id);
    });
    return map;
  }, [postes]);

  // Une catégorie se supprime toujours après la migration ; avant, seules
  // celles sans famille (les politiques d'avant gardent Salle et Cuisine).
  const peutSupprimer = useCallback((g) => Boolean(g) && (rolesModifiables || !g.famille), [rolesModifiables]);

  const creerGroupe = useCallback(async (nom) => {
    const propre = (nom || '').trim();
    if (!propre) return { error: 'Donnez un nom à la catégorie.' };
    const ordre = groupes.reduce((max, g) => Math.max(max, g.ordre || 0), 0) + 1;
    const { data, error } = await supabase
      .from('planning_groupes')
      .insert({ etablissement_id: etablissementId, nom: propre, ordre })
      .select('id, nom, famille, ordre')
      .single();
    if (error) return { error: messageErreur(error, REFUS_CATEGORIES) };
    setGroupes((liste) => [...liste, data]);
    return { error: null, id: data.id };
  }, [etablissementId, groupes]);

  const renommerGroupe = useCallback(async (id, nom) => {
    const propre = (nom || '').trim();
    if (!propre) return { error: 'Donnez un nom à la catégorie.' };
    // La RLS ne lève pas d'erreur sur une modification refusée : on relit.
    const { data, error } = await supabase
      .from('planning_groupes')
      .update({ nom: propre })
      .eq('id', id)
      .select('id, nom, famille, ordre');
    if (error) return { error: messageErreur(error, REFUS_CATEGORIES) };
    if (!data || !data.length) { reloadRef.current?.(); return { error: REFUS_CATEGORIES }; }
    setGroupes((liste) => liste.map((g) => (g.id === id ? data[0] : g)));
    return { error: null };
  }, []);

  // Pose un ordre (liste d'ids) : seules les catégories dont le rang change
  // sont écrites. Une écriture refusée relit la liste.
  const ordonnerGroupes = useCallback(async (ids) => {
    const ecritures = ecrituresOrdre(groupes, ids);
    for (const e of ecritures) {
      const { data, error } = await supabase
        .from('planning_groupes')
        .update({ ordre: e.ordre })
        .eq('id', e.id)
        .select('id, nom, famille, ordre');
      if (error || !data || !data.length) {
        reloadRef.current?.();
        return { error: error ? messageErreur(error, REFUS_CATEGORIES) : REFUS_CATEGORIES };
      }
      setGroupes((liste) => liste.map((g) => (g.id === e.id ? data[0] : g)));
    }
    return { error: null };
  }, [groupes]);

  // Rôles d'office d'une catégorie : les rôles cochés y entrent (en quittant
  // leur catégorie d'avant), les autres en sortent.
  const reglerRolesOffice = useCallback(async (groupeId, coches) => {
    if (!rolesModifiables) return { error: 'Les rôles par défaut ne sont pas encore activés dans la base de données.' };
    const { poser, retirer } = changementsRoles(rolesOffice, groupeId, coches);
    if (poser.length) {
      const maintenant = new Date().toISOString();
      const { data, error } = await supabase
        .from('planning_groupe_roles')
        .upsert(
          poser.map((role) => ({ etablissement_id: etablissementId, role, groupe_id: groupeId, updated_at: maintenant })),
          { onConflict: 'etablissement_id,role' }
        )
        .select('role, groupe_id');
      if (error) return { error: messageErreur(error, REFUS_CATEGORIES) };
      if (!data || data.length !== poser.length) { reloadRef.current?.(); return { error: REFUS_CATEGORIES }; }
    }
    if (retirer.length) {
      const { data, error } = await supabase
        .from('planning_groupe_roles')
        .delete()
        .eq('etablissement_id', etablissementId)
        .eq('groupe_id', groupeId)
        .in('role', retirer)
        .select('role');
      if (error) { reloadRef.current?.(); return { error: messageErreur(error, REFUS_CATEGORIES) }; }
      if (!data || data.length !== retirer.length) { reloadRef.current?.(); return { error: REFUS_CATEGORIES }; }
    }
    setLignesRoles((liste) => [
      ...liste.filter((r) => !poser.includes(r.role) && !(r.groupe_id === groupeId && retirer.includes(r.role))),
      ...poser.map((role) => ({ role, groupe_id: groupeId })),
    ]);
    return { error: null };
  }, [etablissementId, rolesModifiables, rolesOffice]);

  // Supprime une catégorie. Après la migration, par planning_groupe_supprimer :
  // avec une catégorie d'accueil, ses personnes, ses rôles d'office et ses
  // comptes partagés y passent, dans la même transaction. Rend le compte de ce
  // qui a bougé (bilan), puis relit tout.
  const supprimerGroupe = useCallback(async (id, accueilId = null) => {
    if (rolesModifiables) {
      const { data, error } = await supabase.rpc('planning_groupe_supprimer', { p_groupe: id, p_accueil: accueilId || null });
      if (!error) {
        setGroupes((liste) => liste.filter((g) => g.id !== id));
        reloadRef.current?.();
        return { error: null, bilan: data || null };
      }
      if (String(error.code) === 'P0002') reloadRef.current?.();
      if (!RELATION_ABSENTE.has(error.code)) return { error: messageErreur(error, REFUS_CATEGORIES) };
      // Fonction absente : suppression directe, comme avant.
    }
    const { data, error } = await supabase
      .from('planning_groupes')
      .delete()
      .eq('id', id)
      .select('id');
    if (error) return { error: messageErreur(error, REFUS_CATEGORIES) };
    if (!data || !data.length) { reloadRef.current?.(); return { error: REFUS_CATEGORIES }; }
    setGroupes((liste) => liste.filter((g) => g.id !== id));
    setMembres((liste) => liste.filter((r) => r.groupe_id !== id));
    setPostes((liste) => liste.filter((r) => r.groupe_id !== id));
    setLignesRoles((liste) => liste.filter((r) => r.groupe_id !== id));
    return { error: null, bilan: null };
  }, [rolesModifiables]);

  // Change une personne de catégorie. groupeId null = retour à la catégorie de son rôle.
  const affecter = useCallback(async (userId, groupeId) => {
    if (!groupeId) {
      const { error } = await supabase
        .from('planning_groupe_membres')
        .delete()
        .eq('etablissement_id', etablissementId)
        .eq('user_id', userId);
      if (error) return { error: messageErreur(error, REFUS_AFFECTATION) };
      setMembres((liste) => liste.filter((r) => r.user_id !== userId));
      return { error: null };
    }
    const { data, error } = await supabase
      .from('planning_groupe_membres')
      .upsert(
        { etablissement_id: etablissementId, user_id: userId, groupe_id: groupeId, updated_at: new Date().toISOString() },
        { onConflict: 'etablissement_id,user_id' }
      )
      .select('user_id, groupe_id');
    if (error) return { error: messageErreur(error, REFUS_AFFECTATION) };
    if (!data || !data.length) { reloadRef.current?.(); return { error: REFUS_AFFECTATION }; }
    setMembres((liste) => [...liste.filter((r) => r.user_id !== userId), data[0]]);
    return { error: null };
  }, [etablissementId]);

  // Rattache (actif = true) ou détache un compte de pointage partagé d'une catégorie.
  const reglerPoste = useCallback(async (userId, groupeId, actif) => {
    if (actif) {
      const { error } = await supabase
        .from('pointage_postes')
        .upsert(
          { etablissement_id: etablissementId, user_id: userId, groupe_id: groupeId },
          { onConflict: 'user_id,groupe_id', ignoreDuplicates: true }
        );
      if (error) return { error: messageErreur(error, REFUS_POSTES) };
      setPostes((liste) => (liste.some((r) => r.user_id === userId && r.groupe_id === groupeId)
        ? liste : [...liste, { user_id: userId, groupe_id: groupeId }]));
      return { error: null };
    }
    const { data, error } = await supabase
      .from('pointage_postes')
      .delete()
      .eq('user_id', userId)
      .eq('groupe_id', groupeId)
      .select('user_id');
    if (error) return { error: messageErreur(error, REFUS_POSTES) };
    if (!data || !data.length) { reloadRef.current?.(); return { error: REFUS_POSTES }; }
    setPostes((liste) => liste.filter((r) => !(r.user_id === userId && r.groupe_id === groupeId)));
    return { error: null };
  }, [etablissementId]);

  return {
    status,
    groupes: groupesTries,
    affectations,
    rolesOffice,
    rolesModifiables,
    groupeDe,
    postesParCompte,
    peutSupprimer,
    creerGroupe,
    renommerGroupe,
    ordonnerGroupes,
    reglerRolesOffice,
    supprimerGroupe,
    affecter,
    reglerPoste,
  };
}
