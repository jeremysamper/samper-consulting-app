-- Prérequis de l'essai 20261216_carte_digitale.sql : user_peut_ouvrir.
-- Présente en production, absente de l'export du schéma du 02.12.2026, du
-- dépôt et de l'historique des migrations (relu le 16.12.2026). Corps recopié
-- tel que pg_get_functiondef le rend en production (md5
-- 36c2a1c68645006eb0040540e2c3a208), droits recopiés de proacl. Pour la base
-- jetable seulement : ce fichier ne s'applique jamais en production.
CREATE OR REPLACE FUNCTION public.user_peut_ouvrir(p_module text, p_roles_defaut text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
alter function public.user_peut_ouvrir(text, text[]) owner to postgres;
revoke all on function public.user_peut_ouvrir(text, text[]) from public, anon;
grant execute on function public.user_peut_ouvrir(text, text[]) to authenticated, service_role;
