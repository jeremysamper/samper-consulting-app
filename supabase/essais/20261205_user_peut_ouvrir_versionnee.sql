-- ============================================================================
-- Essai de 20261205_user_peut_ouvrir_versionnee.sql, sur une base jetable sans
-- réseau, jamais sur la prod :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261205_user_peut_ouvrir_versionnee.sql \
--     supabase/migrations/20261205_user_peut_ouvrir_versionnee.sql \
--     supabase/migrations/20261205_user_peut_ouvrir_versionnee.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (hors dépôt), qui
-- n'a pas la fonction. La migration n'a pas de retour arrière : jouer.sh
-- attend un quatrième fichier, on lui repasse la migration, que l'essai ne
-- lit jamais par :inverse.
-- Vérifié : création sur une base sans la fonction, avec la définition et les
-- droits relus en prod le 16.12.2026 ; rejeu sans effet (même OID, même
-- définition) ; appel réel refusé à anon, permis à authenticated ; refus
-- nommé quand la fonction existe sous un autre corps, qui reste en place.
-- Les empreintes retirent les CR (copie de travail en CRLF).
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
  if to_regprocedure('public.user_peut_ouvrir(text, text[])') is not null then
    raise exception 'ESSAI 0 : la base de départ a déjà user_peut_ouvrir';
  end if;
end;
$f$;
\echo essai 0 : base de départ sans la fonction

-- 1. Première application, sous postgres comme en prod.
begin;
set local role postgres;
\i :migration
commit;

select set_config('essai.oid', to_regprocedure('public.user_peut_ouvrir(text, text[])')::oid::text, false) \g /dev/null

create function pg_temp.conforme(p_etape text) returns void language plpgsql as $c$
declare
  v regprocedure := to_regprocedure('public.user_peut_ouvrir(text, text[])');
  v_acl text;
begin
  if v is null or v::oid <> current_setting('essai.oid')::oid then
    raise exception 'ESSAI % : fonction absente ou OID changé', p_etape;
  end if;
  if md5(replace(pg_get_functiondef(v), chr(13), '')) <> '36c2a1c68645006eb0040540e2c3a208' then
    raise exception 'ESSAI % : définition différente de la prod', p_etape;
  end if;
  select p.proacl::text into v_acl from pg_proc p where p.oid = v;
  if v_acl <> '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' then
    raise exception 'ESSAI % : droits différents de la prod (%)', p_etape, v_acl;
  end if;
  if (select pg_get_userbyid(p.proowner) from pg_proc p where p.oid = v) <> 'postgres' then
    raise exception 'ESSAI % : propriétaire différent de la prod', p_etape;
  end if;
  if obj_description(v, 'pg_proc') is not null then
    raise exception 'ESSAI % : commentaire posé, la prod n''en a pas', p_etape;
  end if;
end;
$c$;

select pg_temp.conforme('1') \g /dev/null
\echo essai 1 : création conforme à la prod (définition, droits, propriétaire, sans commentaire)

-- 2. Rejeu : accepté, sans effet.
begin;
set local role postgres;
\i :migration
commit;
select pg_temp.conforme('2') \g /dev/null
\echo essai 2 : rejeu accepté, même OID, même définition

-- 3. Appel réel sous les rôles de l'API.
do $t$
declare
  v_etat text;
  v_rep boolean;
begin
  begin
    execute 'set local role anon';
    perform public.user_peut_ouvrir('recettes', array['patron']);
    v_etat := 'accepté';
  exception when others then
    v_etat := sqlstate;
  end;
  execute 'reset role';
  if v_etat <> '42501' then
    raise exception 'ESSAI 3 : anon devait être refusé (42501), reçu %', v_etat;
  end if;
  execute 'set local role authenticated';
  v_rep := public.user_peut_ouvrir('recettes', array['patron']);
  execute 'reset role';
  if v_rep is distinct from false then
    raise exception 'ESSAI 3 : sans session, la réponse devait être false, reçu %', v_rep;
  end if;
end;
$t$;
\echo essai 3 : anon refusé (42501), authenticated sans session répond false

-- 4. Refus nommé quand la fonction existe sous un autre corps. Le texte de
-- la migration est celui que jouer.sh a copié dans le conteneur.
create or replace function public.user_peut_ouvrir(p_module text, p_roles_defaut text[])
returns boolean language sql stable security definer set search_path = ''
as $function$ select false $function$;

\set m `cat /tmp/essai-migration.sql`
select set_config('essai.migration', :'m', false) \g /dev/null

do $t$
declare
  v_msg text;
begin
  begin
    execute current_setting('essai.migration');
    v_msg := 'aucun refus';
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg not like 'user_peut_ouvrir_versionnee : la fonction existe sous un autre corps%' then
    raise exception 'ESSAI 4 : refus attendu, reçu : %', v_msg;
  end if;
  if (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.user_peut_ouvrir(text, text[])')) <> ' select false ' then
    raise exception 'ESSAI 4 : le corps étranger a été remplacé';
  end if;
end;
$t$;
\echo essai 4 : refus nommé, le corps étranger reste en place
\echo essai : 5 sur 5
