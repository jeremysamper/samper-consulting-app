-- ============================================================================
-- Retour arrière de 20261226_etablissement_desactive.sql
--
-- Remet les neuf fonctions et la politique etabs_read telles qu'elles étaient
-- en production le 26.12.2026. Aucune donnée n'est touchée. Un établissement
-- désactivé redevient lisible par les comptes de son équipe.
-- create or replace garde les droits : aucun grant à reposer. Rejouable.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.user_can_access_etab(etab_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(
    (SELECT etab_id = ANY(etablissement_ids)
     FROM profiles
     WHERE id = auth.uid()::text AND actif IS NOT FALSE
     LIMIT 1),
    false
  );
$function$
;

CREATE OR REPLACE FUNCTION public.current_user_etab_ids()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
    (select etablissement_ids from profiles
      where id = auth.uid()::text and actif is not false
      limit 1),
    array[]::text[]
  );
$function$
;

CREATE OR REPLACE FUNCTION public.bons_cadeaux_peut_utiliser(p_etablissement_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid     text := auth.uid()::text;
  v_role    text;
  v_actif   boolean;
  v_etabs   text[];
  v_modules text[];
  v_perso   jsonb;
  v_du_role jsonb;
begin
  if v_uid is null or p_etablissement_id is null then
    return false;
  end if;

  select p.role, p.actif, p.etablissement_ids
    into v_role, v_actif, v_etabs
    from public.profiles p
   where p.id = v_uid;
  if not found or v_actif is false or coalesce(v_role, '') = '' then
    return false;
  end if;
  if not coalesce(p_etablissement_id = any(v_etabs), false) then
    return false;
  end if;

  select e.modules_actifs into v_modules
    from public.etablissements e
   where e.id = p_etablissement_id;
  if not coalesce('bons_cadeaux' = any(v_modules), false) then
    return false;
  end if;

  if v_role = 'consultant' then
    return true;
  end if;

  select pu.perms -> 'bons_cadeaux' into v_perso
    from public.permissions_utilisateurs pu
   where pu.user_id = v_uid;
  if jsonb_typeof(v_perso) = 'boolean' then
    return v_perso::boolean;
  end if;

  select pr.perms -> 'bons_cadeaux' into v_du_role
    from public.permissions pr
   where pr.role_key = v_role;
  if jsonb_typeof(v_du_role) = 'boolean' then
    return v_du_role::boolean;
  end if;

  return v_role = any(array['patron', 'resp_cuisine', 'serveur']);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.caisse_peut_utiliser(p_etablissement_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid     text := auth.uid()::text;
  v_role    text;
  v_actif   boolean;
  v_etabs   text[];
  v_perso   jsonb;
  v_du_role jsonb;
begin
  if v_uid is null or p_etablissement_id is null then
    return false;
  end if;

  select p.role, p.actif, p.etablissement_ids
    into v_role, v_actif, v_etabs
    from public.profiles p
   where p.id = v_uid;
  if not found or v_actif is false or coalesce(v_role, '') = '' then
    return false;
  end if;
  if not coalesce(p_etablissement_id = any(v_etabs), false) then
    return false;
  end if;
  if v_role = 'consultant' then
    return true;
  end if;

  select pu.perms -> 'caisse' into v_perso
    from public.permissions_utilisateurs pu
   where pu.user_id = v_uid;
  if jsonb_typeof(v_perso) = 'boolean' then
    return v_perso::boolean;
  end if;

  select pr.perms -> 'caisse' into v_du_role
    from public.permissions pr
   where pr.role_key = v_role;
  if jsonb_typeof(v_du_role) = 'boolean' then
    return v_du_role::boolean;
  end if;

  return v_role = any(array['patron', 'resp_cuisine', 'serveur']);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.caisse_role_actif(p_etablissement_id text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid   text := auth.uid()::text;
  v_role  text;
  v_actif boolean;
  v_etabs text[];
begin
  if v_uid is null or p_etablissement_id is null then
    return null;
  end if;
  select p.role, p.actif, p.etablissement_ids
    into v_role, v_actif, v_etabs
    from public.profiles p
   where p.id = v_uid;
  if not found or v_actif is false or coalesce(v_role, '') = '' then
    return null;
  end if;
  if not coalesce(p_etablissement_id = any(v_etabs), false) then
    return null;
  end if;
  return v_role;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.caisse_tpe_acces(p_uid text, p_etablissement_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_role    text;
  v_actif   boolean;
  v_etabs   text[];
  v_nom     text;
  v_perso   jsonb;
  v_du_role jsonb;
  v_peut    boolean;
  v_rien    jsonb := jsonb_build_object('role', null, 'peut', false, 'nom', null);
begin
  if p_uid is null or p_etablissement_id is null then
    return v_rien;
  end if;
  select p.role, p.actif, p.etablissement_ids, nullif(btrim(concat_ws(' ', p.prenom, p.nom)), '')
    into v_role, v_actif, v_etabs, v_nom
    from public.profiles p
   where p.id = p_uid;
  if not found or v_actif is false or coalesce(v_role, '') = ''
     or not coalesce(p_etablissement_id = any(v_etabs), false) then
    return v_rien;
  end if;

  if v_role = 'consultant' then
    v_peut := true;
  else
    select pu.perms -> 'caisse' into v_perso
      from public.permissions_utilisateurs pu
     where pu.user_id = p_uid;
    if jsonb_typeof(v_perso) = 'boolean' then
      v_peut := v_perso::boolean;
    else
      select pr.perms -> 'caisse' into v_du_role
        from public.permissions pr
       where pr.role_key = v_role;
      if jsonb_typeof(v_du_role) = 'boolean' then
        v_peut := v_du_role::boolean;
      else
        v_peut := v_role = any(array['patron', 'resp_cuisine', 'serveur']);
      end if;
    end if;
  end if;

  return jsonb_build_object('role', v_role, 'peut', coalesce(v_peut, false), 'nom', v_nom);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.connexions_acces(p_uid text, p_etablissement_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_role  text;
  v_actif boolean;
  v_etabs text[];
  v_nom   text;
  v_rien  jsonb := jsonb_build_object('role', null, 'peut', false, 'nom', null);
begin
  if p_uid is null or p_etablissement_id is null then
    return v_rien;
  end if;
  select p.role, p.actif, p.etablissement_ids, nullif(btrim(concat_ws(' ', p.prenom, p.nom)), '')
    into v_role, v_actif, v_etabs, v_nom
    from public.profiles p
   where p.id = p_uid;
  if not found or v_actif is false or coalesce(v_role, '') = ''
     or not coalesce(p_etablissement_id = any(v_etabs), false) then
    return v_rien;
  end if;
  return jsonb_build_object(
    'role', v_role,
    'peut', v_role = any(array['consultant', 'patron']),
    'nom',  v_nom
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.mode_pin_direction(p_etablissement_id text, p_sensible boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role    text;
  v_etabs   text[];
  v_session text := (select auth.jwt()) ->> 'session_id';
begin
  select p.role, p.etablissement_ids
    into v_role, v_etabs
    from public.profiles p
   where p.id = (select auth.uid())::text
     and p.actif is not false;
  if coalesce(v_role, '') not in ('consultant', 'patron')
     or not coalesce(p_etablissement_id = any(v_etabs), false) then
    raise exception 'DROIT_REFUSE' using errcode = '42501';
  end if;
  if not coalesce(p_sensible, true) then
    return;
  end if;
  if v_role = 'consultant' then
    if coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
      raise exception 'AAL2_REQUIS' using errcode = '42501';
    end if;
  elsif v_session is null
     or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not public.mode_pin_session_mot_de_passe(v_session::uuid) then
    raise exception 'SESSION_PIN' using errcode = '42501';
  end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.remplacement_repondre(p_proposition_id uuid, p_accepter boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid text := (select auth.uid())::text;
  v_demande_id uuid;
  v_d public.remplacement_demandes;
  v_p public.remplacement_propositions;
  v_s public.shifts;
  v_e record;
  v_autre record;
  v_creneau text;
begin
  if v_uid is null then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
  select p.demande_id into v_demande_id from public.remplacement_propositions p where p.id = p_proposition_id;
  if v_demande_id is null then
    raise exception 'Nous n’avons pas retrouvé cette proposition.' using errcode = 'P0002';
  end if;

  -- Ordre des verrous : la demande, puis la proposition.
  select * into v_d from public.remplacement_demandes where id = v_demande_id for update;
  select * into v_p from public.remplacement_propositions where id = p_proposition_id for update;

  if v_p.candidat_id is distinct from v_uid then
    raise exception 'Cette proposition est destinée à une autre personne.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles me
                  where me.id = v_uid and me.actif is not false
                    and v_d.etablissement_id = any (me.etablissement_ids)) then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
  if v_d.statut = 'annulee' then
    raise exception 'La demande a été annulée.' using errcode = '22023';
  end if;
  if v_d.statut in ('acceptee', 'validee') then
    raise exception 'Merci, un collègue a déjà accepté ce remplacement.' using errcode = '22023';
  end if;
  if v_p.statut <> 'envoyee' then
    raise exception 'Vous avez déjà donné votre réponse.' using errcode = '22023';
  end if;

  v_creneau := public.remplacement_creneau(v_d.jour, v_d.debut, v_d.fin);

  if not coalesce(p_accepter, false) then
    update public.remplacement_propositions
       set statut = 'refusee', repondu_le = now(), updated_at = now()
     where id = v_p.id;
    perform public.remplacement_message(v_uid, v_d.cree_par,
      'Je ne peux pas remplacer ' || public.remplacement_nom(v_d.absent_id) || ' ' || v_creneau || '.');
    return 'refusee';
  end if;

  select * into v_s from public.shifts where id = v_d.shift_id;
  if v_s.id is null or v_s.user_id is distinct from v_d.absent_id
     or v_s.date <> v_d.jour or v_s.debut <> v_d.debut or v_s.fin <> v_d.fin then
    raise exception 'L’horaire a changé. Votre demande n’est donc plus valable.' using errcode = '22023';
  end if;
  select * into v_e from public.remplacement_evaluer(v_s.id, v_uid);
  if v_e.candidat_id is null or not v_e.eligible then
    raise exception 'Vous n’êtes plus disponible à cette heure.' using errcode = '22023';
  end if;

  update public.remplacement_propositions
     set statut = 'acceptee', repondu_le = now(), updated_at = now()
   where id = v_p.id;
  update public.remplacement_demandes
     set statut = 'acceptee', remplacant_id = v_uid, accepte_le = now(), updated_at = now()
   where id = v_d.id;

  for v_autre in
    update public.remplacement_propositions
       set statut = 'fermee', updated_at = now()
     where demande_id = v_d.id and statut = 'envoyee'
    returning candidat_id
  loop
    perform public.remplacement_message(v_d.cree_par, v_autre.candidat_id,
      'Le remplacement ' || v_creneau || ' est pourvu. Merci.');
  end loop;

  perform public.remplacement_message(v_uid, v_d.cree_par,
    'J''accepte de remplacer ' || public.remplacement_nom(v_d.absent_id) || ' ' || v_creneau
    || '. À valider dans le Planning.');
  return 'acceptee';
end;
$function$
;

alter policy etabs_read on public.etablissements
  using (current_user_role() = 'consultant'::text or user_can_access_etab(id));

comment on function public.user_can_access_etab(text) is
  'Helper RLS utilisé par la quasi-totalité des policies. SECURITY DEFINER pour lire profiles sans récursion RLS. Ne répond que sur le périmètre de l''appelant (false pour un établissement étranger, un identifiant inexistant ou un compte désactivé). Advisor 0029 attendu.';
comment on function public.current_user_etab_ids() is
  'Helper RLS (profiles_read). SECURITY DEFINER pour lire profiles sans récursion RLS. Ne renvoie que les établissements de l''appelant ; tableau vide pour un compte désactivé. Advisor 0029 attendu.';
