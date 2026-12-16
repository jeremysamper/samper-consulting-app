-- ============================================================================
-- Rattrapage : la fonction de droits user_peut_ouvrir entre dans main
--
-- Écrit le 16.12.2026, daté du 05.12.2026, jour où la fonction est entrée en
-- prod. Cette date range le fichier avant 20261216_carte_digitale.sql, dont
-- deux policies et une fonction l'appellent : une base reconstruite depuis
-- l'export du 02.12.2026 et les fichiers de main, joués dans l'ordre des noms,
-- la crée à temps.
--
-- Origine : 20261203_documents_ecriture_droits.sql de la couche RH (P0-B-23),
-- posée en prod par execute_sql le 05.12.2026 à 3 h 20 (Zurich), troisième
-- migration de B1-PROD-G1G2. Sa ligne d'historique (20261205022003) n'a pas
-- d'instructions, et son fichier n'existe que sur les branches hi-integration
-- et hi-b1qa, jamais fusionnées. main ne pouvait donc pas recréer la fonction :
-- l'essai du lot 2a de la carte digitale a dû la recopier
-- (supabase/essais/20261216_carte_digitale.prerequis.sql).
--
-- Ce fichier fige son état de prod, relu en lecture seule le 16.12.2026 à
-- 16 h 58 (Zurich) : pg_get_functiondef, proacl, obj_description (aucun
-- commentaire). Le corps est celui de 20261203_documents_ecriture_droits.sql :
-- md5 du texte entre les délimiteurs dollar, en LF,
-- 298aac3a24f1200ef1c66e2299dc3c82, égal à md5(prosrc) en prod.
--
-- Effet en prod : aucun. Même signature, même corps, mêmes attributs, mêmes
-- droits. CREATE OR REPLACE garde l'OID : les policies et les fonctions qui en
-- dépendent ne bougent pas. Rejouable.
-- Sur une base neuve : crée la fonction avec les droits de prod (EXECUTE pour
-- authenticated et service_role, rien pour anon ni PUBLIC).
-- Prérequis : les tables permissions (role_key, perms) et
-- permissions_utilisateurs (user_id, perms), la fonction current_user_role()
-- (20260928_rls_helpers_versionnes.sql).
--
-- Garde : si la fonction existe sous un autre corps, ce fichier refuse au lieu
-- de la remplacer. Une migration plus récente qui la change ne peut donc pas
-- être défaite par un rejeu de celui-ci. Toute évolution passe par une
-- nouvelle migration qui la recrée.
--
-- ROLLBACK : aucun, rien ne change. Ne JAMAIS la supprimer : les policies
-- d'écriture de carte_digitale_etats, carte_digitale_poser_etat et
-- documents_stockage_ecriture en dépendent.
-- Essai : supabase/essais/20261205_user_peut_ouvrir_versionnee.sql (base
-- jetable, jamais la prod).
-- ============================================================================

-- Garde : la fonction est absente, ou déjà sous ce corps.
do $garde$
declare
  v_md5 text;
begin
  select md5(replace(p.prosrc, chr(13), '')) into v_md5
    from pg_proc p
   where p.oid = to_regprocedure('public.user_peut_ouvrir(text, text[])');
  if v_md5 is not null and v_md5 <> '298aac3a24f1200ef1c66e2299dc3c82' then
    raise exception 'user_peut_ouvrir_versionnee : la fonction existe sous un autre corps (md5 %), ce fichier ne la remplace pas', v_md5;
  end if;
end;
$garde$;

-- user_peut_ouvrir(module, rôles par défaut) : droit d'ouvrir un module,
-- jumeau de user_peut_gerer pour la page. Même lecture que l'écran
-- (getPermissionsForRole) : la case de la personne (permissions_utilisateurs),
-- puis celle du rôle (permissions), puis les rôles par défaut donnés par
-- l'appelant (defaultPermissions de moduleConfig.js). Le consultant ouvre
-- tout ; sans rôle (current_user_role() vide), rien.
create or replace function public.user_peut_ouvrir(p_module text, p_roles_defaut text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  with moi as (
    select (select auth.uid())::text as uid, public.current_user_role() as role
  ),
  perso as (
    select pu.perms -> p_module as v
      from public.permissions_utilisateurs pu, moi
     where pu.user_id = moi.uid
  ),
  du_role as (
    select pr.perms -> p_module as v
      from public.permissions pr, moi
     where pr.role_key = moi.role
  )
  select case
    when coalesce((select role from moi), '') = '' then false
    when (select role from moi) = 'consultant' then true
    when jsonb_typeof((select v from perso)) = 'boolean' then (select v from perso)::boolean
    when jsonb_typeof((select v from du_role)) = 'boolean' then (select v from du_role)::boolean
    else (select role from moi) = any (p_roles_defaut)
  end;
$function$;

-- Droits : ceux de la prod. Grant avant revoke, comme dans
-- 20260928_rls_helpers_versionnes.sql : authenticated garde EXECUTE à tout
-- instant (les policies s'évaluent sous son rôle).
grant execute on function public.user_peut_ouvrir(text, text[]) to authenticated, service_role;
revoke execute on function public.user_peut_ouvrir(text, text[]) from anon, public;

-- Contrôle : corps, attributs et droits posés sont ceux de la prod.
do $controle$
declare
  v_oid regprocedure := to_regprocedure('public.user_peut_ouvrir(text, text[])');
begin
  if v_oid is null then
    raise exception 'user_peut_ouvrir_versionnee : la fonction n''a pas été créée';
  end if;
  if not exists (
    select 1 from pg_proc p
     where p.oid = v_oid
       and md5(replace(p.prosrc, chr(13), '')) = '298aac3a24f1200ef1c66e2299dc3c82'
       and p.prosecdef
       and p.provolatile = 's'
       and p.proconfig = array['search_path=""']
  ) then
    raise exception 'user_peut_ouvrir_versionnee : corps ou attributs différents de la prod';
  end if;
  if has_function_privilege('anon', v_oid, 'execute')
     or not has_function_privilege('authenticated', v_oid, 'execute')
     or not has_function_privilege('service_role', v_oid, 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = v_oid and a.grantee = 0) then
    raise exception 'user_peut_ouvrir_versionnee : droits différents de la prod';
  end if;
end;
$controle$;

-- Vérification (1 ligne ; prosecdef = true, provolatile = s,
-- proconfig = {"search_path=\"\""},
-- proacl = {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres},
-- corps 298aac3a24f1200ef1c66e2299dc3c82, définition 36c2a1c68645006eb0040540e2c3a208) :
--   select p.oid::regprocedure, p.prosecdef, p.provolatile, p.proconfig, p.proacl,
--          md5(replace(p.prosrc, chr(13), '')) as corps,
--          md5(replace(pg_get_functiondef(p.oid), chr(13), '')) as definition
--     from pg_proc p
--    where p.oid = to_regprocedure('public.user_peut_ouvrir(text, text[])');
