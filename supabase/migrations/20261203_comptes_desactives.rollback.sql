-- =============================================================================
-- Retour arrière de 20261203_comptes_desactives.sql (P0-B-20).
--
-- Rend aux policies et aux fonctions corrigées leur définition d'avant,
-- relevée dans pg_policy et pg_get_functiondef de la base synchronisée : un
-- compte désactivé retrouve ses messages, ses réglages, son téléphone, sa
-- fiche, ses journaux hors ligne, ses messages vocaux, ses appels et le
-- pointage de ses propres horaires, y compris dans une maison quittée.
-- Aucune donnée n'est modifiée, ni par l'aller ni par le retour. Idempotent.
-- =============================================================================

begin;
set local lock_timeout = '3s';

-- 1. Policies d'avant ---------------------------------------------------------

drop policy if exists appels_select on public.appels;
create policy appels_select on public.appels
  as permissive for select to authenticated
  using (((appelant_id = (( SELECT auth.uid() AS uid))::text) OR (appele_id = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists contrats_travail_select on public.contrats_travail;
create policy contrats_travail_select on public.contrats_travail
  as permissive for select to authenticated
  using (((profile_id = (( SELECT auth.uid() AS uid))::text) OR (user_can_access_etab(etablissement_id) AND ( SELECT user_peut_gerer('planning'::text, ARRAY['consultant'::text, 'patron'::text, 'resp_cuisine'::text, 'gouvernante'::text]) AS user_peut_gerer))));

drop policy if exists inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline
  as permissive for insert to public
  with check ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists inventaire_modifs_offline_select_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_select_own on public.inventaire_modifs_offline
  as permissive for select to public
  using ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists inventaire_modifs_offline_update_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_update_own on public.inventaire_modifs_offline
  as permissive for update to public
  using ((user_id = (( SELECT auth.uid() AS uid))::text))
  with check ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists inventaire_saisies_offline_insert_own on public.inventaire_saisies_offline;
create policy inventaire_saisies_offline_insert_own on public.inventaire_saisies_offline
  as permissive for insert to public
  with check ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists inventaire_saisies_offline_select_own on public.inventaire_saisies_offline;
create policy inventaire_saisies_offline_select_own on public.inventaire_saisies_offline
  as permissive for select to public
  using ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists inventaire_saisies_offline_update_own on public.inventaire_saisies_offline;
create policy inventaire_saisies_offline_update_own on public.inventaire_saisies_offline
  as permissive for update to public
  using ((user_id = (( SELECT auth.uid() AS uid))::text))
  with check ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists pointages_offline_select_own on public.pointages_offline;
create policy pointages_offline_select_own on public.pointages_offline
  as permissive for select to public
  using ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists pm_delete on public.private_messages;
create policy pm_delete on public.private_messages
  as permissive for delete to authenticated
  using ((sender_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists pm_select on public.private_messages;
create policy pm_select on public.private_messages
  as permissive for select to authenticated
  using (((sender_id = (( SELECT auth.uid() AS uid))::text) OR (recipient_id = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists pm_update_read on public.private_messages;
create policy pm_update_read on public.private_messages
  as permissive for update to public
  using ((recipient_id = (( SELECT auth.uid() AS uid))::text))
  with check ((recipient_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists profile_contacts_delete_own on public.profile_contacts;
create policy profile_contacts_delete_own on public.profile_contacts
  as permissive for delete to authenticated
  using ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists profile_contacts_insert_own on public.profile_contacts;
create policy profile_contacts_insert_own on public.profile_contacts
  as permissive for insert to authenticated
  with check ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists profile_contacts_read on public.profile_contacts;
create policy profile_contacts_read on public.profile_contacts
  as permissive for select to authenticated
  using (((user_id = (( SELECT auth.uid() AS uid))::text) OR (( SELECT current_user_role() AS current_user_role) = 'consultant'::text) OR ((( SELECT current_user_role() AS current_user_role) = 'patron'::text) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = profile_contacts.user_id) AND (p.etablissement_ids && ( SELECT current_user_etab_ids() AS current_user_etab_ids))))))));

drop policy if exists profile_contacts_update_own on public.profile_contacts;
create policy profile_contacts_update_own on public.profile_contacts
  as permissive for update to authenticated
  using ((user_id = (( SELECT auth.uid() AS uid))::text))
  with check ((user_id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles
  as permissive for update to authenticated
  using ((id = (( SELECT auth.uid() AS uid))::text));

drop policy if exists users_can_write_own_settings on public.user_settings;
create policy users_can_write_own_settings on public.user_settings
  as permissive for all to public
  using ((( SELECT auth.uid() AS uid) = user_id))
  with check ((( SELECT auth.uid() AS uid) = user_id));

drop policy if exists messages_vocaux_delete on storage.objects;
create policy messages_vocaux_delete on storage.objects
  as permissive for delete to authenticated
  using (((bucket_id = 'messages-vocaux'::text) AND (split_part(name, '/'::text, 1) = (( SELECT auth.uid() AS uid))::text)));

drop policy if exists messages_vocaux_select on storage.objects;
create policy messages_vocaux_select on storage.objects
  as permissive for select to authenticated
  using (((bucket_id = 'messages-vocaux'::text) AND ((split_part(name, '/'::text, 1) = (( SELECT auth.uid() AS uid))::text) OR (EXISTS ( SELECT 1
   FROM private_messages pm
  WHERE ((pm.audio_path = objects.name) AND ((pm.recipient_id = (( SELECT auth.uid() AS uid))::text) OR (pm.sender_id = (( SELECT auth.uid() AS uid))::text))))))));

-- 2. Fonctions d'avant --------------------------------------------------------

CREATE OR REPLACE FUNCTION public.peut_pointer_pour(p_user_id text, p_etab text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when auth.uid() is null or p_user_id is null then false
    when p_user_id = auth.uid()::text then true
    when p_etab is null or not user_can_access_etab(p_etab) then false
    when user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante']) then true
    else exists (
      select 1
        from pointage_postes pp
       where pp.user_id = auth.uid()::text
         and pp.etablissement_id = p_etab
         and pp.groupe_id = planning_groupe_de(p_user_id, p_etab)
    )
  end;
$function$;

CREATE OR REPLACE FUNCTION public.pointer_arrivee(shift_id text)
 RETURNS shifts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  current_user_id text := auth.uid()::text;
  updated_row shifts;
  v_etab text;
begin
  -- Pointage à la borne seulement : refusé depuis un compte. L'établissement
  -- est lu dans une variable avant la garde, jamais dans une sous-requête.
  select s.etablissement_id into v_etab from shifts s where s.id = pointer_arrivee.shift_id;
  if pointage_borne_seulement(v_etab) then
    raise exception 'Le pointage se fait à la borne de l''établissement.' using hint = 'borne_seulement';
  end if;

  update shifts s
     set pointage_debut = to_char(now() at time zone 'Europe/Zurich', 'HH24:MI')::time
   where s.id = pointer_arrivee.shift_id
     and s.pointage_debut is null
     and (s.user_id = current_user_id or peut_pointer_pour(s.user_id, s.etablissement_id))
  returning * into updated_row;

  if not found then
    raise exception 'Shift introuvable, non autorisé, ou déjà pointé';
  end if;

  return updated_row;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pointer_depart(shift_id text)
 RETURNS shifts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  current_user_id text := auth.uid()::text;
  updated_row shifts;
  v_etab text;
begin
  -- Pointage à la borne seulement : refusé depuis un compte. L'établissement
  -- est lu dans une variable avant la garde, jamais dans une sous-requête.
  select s.etablissement_id into v_etab from shifts s where s.id = pointer_depart.shift_id;
  if pointage_borne_seulement(v_etab) then
    raise exception 'Le pointage se fait à la borne de l''établissement.' using hint = 'borne_seulement';
  end if;

  update shifts s
     set pointage_fin = to_char(now() at time zone 'Europe/Zurich', 'HH24:MI')::time,
         pointage_fin_auto = false
   where s.id = pointer_depart.shift_id
     and s.pointage_debut is not null
     -- Pas encore parti, ou parti seulement par la clôture d'office.
     and (s.pointage_fin is null or s.pointage_fin_auto)
     and (s.user_id = current_user_id or peut_pointer_pour(s.user_id, s.etablissement_id))
  returning * into updated_row;

  if not found then
    raise exception 'Shift introuvable, non autorisé, ou pas arrivé / déjà parti';
  end if;

  return updated_row;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pointer_offline(p_shift_id text, p_type text, p_event_at timestamp with time zone, p_client_uuid uuid, p_etablissement_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user_id        text := auth.uid()::text;
  v_shift          shifts;
  v_applied        shifts;
  v_zurich         time;
  v_owned          boolean;
  v_etab_client    text;
  v_shift_json     jsonb;
  v_dans_fenetre   boolean;
begin
  if v_user_id is null then
    raise exception 'Non authentifié';
  end if;

  if p_client_uuid is null or p_event_at is null then
    raise exception 'client_uuid et event_at sont requis';
  end if;

  if p_type not in ('arrivee', 'depart') then
    raise exception 'Type de pointage invalide : %', p_type;
  end if;

  select * into v_shift from shifts where id = p_shift_id;

  -- Pointage à la borne seulement : refusé depuis un compte, rejeu compris.
  -- L'établissement du shift, sinon celui annoncé par l'appareil.
  if pointage_borne_seulement(coalesce(v_shift.etablissement_id, p_etablissement_id)) then
    raise exception 'Le pointage se fait à la borne de l''établissement.' using hint = 'borne_seulement';
  end if;

  -- Rien de ce shift ne sort de la fonction si l'appelant ne peut pas le
  -- pointer (propriétaire, manager du planning, compte de pointage partagé).
  v_owned := coalesce(
    v_shift.user_id = v_user_id or peut_pointer_pour(v_shift.user_id, v_shift.etablissement_id),
    false);
  v_shift_json := case when v_owned then to_jsonb(v_shift) else null end;

  -- L'établissement annoncé par l'appareil n'est retenu que s'il est dans le
  -- périmètre de l'appelant.
  v_etab_client := case
    when p_etablissement_id is not null and user_can_access_etab(p_etablissement_id)
      then p_etablissement_id
    else null
  end;

  -- 1. Journal d'abord : la PK client_uuid porte l'idempotence. Un rejeu déjà
  --    passé ressort en 'duplicate' (succès idempotent, pas une erreur).
  --    user_id = l'appelant (le compte qui a pointé).
  insert into pointages_offline
    (client_uuid, shift_id, user_id, etablissement_id, type_pointage, event_at)
  values
    (p_client_uuid, p_shift_id, v_user_id,
     case when v_owned then coalesce(v_shift.etablissement_id, v_etab_client)
          else v_etab_client end,
     p_type, p_event_at)
  on conflict (client_uuid) do nothing;

  if not found then
    return jsonb_build_object('status', 'duplicate', 'shift', v_shift_json);
  end if;

  -- 2. Application au shift : heure du geste convertie en heure Zurich, mêmes
  --    gardes que les RPC online. Best-effort : aucune exception à ce stade.
  --    Le geste doit tomber entre la veille et le lendemain du jour du shift,
  --    et pas dans le futur (15 minutes de tolérance d'horloge).
  v_zurich := to_char(p_event_at at time zone 'Europe/Zurich', 'HH24:MI')::time;
  v_dans_fenetre := v_owned
    and p_event_at <= now() + interval '15 minutes'
    and (p_event_at at time zone 'Europe/Zurich')::date
        between v_shift.date::date - 1 and v_shift.date::date + 1;

  if v_dans_fenetre then
    if p_type = 'arrivee' then
      update shifts
         set pointage_debut = v_zurich
       where id = p_shift_id
         and pointage_debut is null
      returning * into v_applied;
    else
      -- Un départ réel rejoué après la clôture d'office la remplace.
      update shifts
         set pointage_fin = v_zurich,
             pointage_fin_auto = false
       where id = p_shift_id
         and pointage_debut is not null
         and (pointage_fin is null or pointage_fin_auto)
      returning * into v_applied;
    end if;

    if found then
      update pointages_offline set applied = true where client_uuid = p_client_uuid;
      return jsonb_build_object('status', 'applied', 'shift', to_jsonb(v_applied));
    end if;
  end if;

  return jsonb_build_object('status', 'not_applied', 'shift', v_shift_json);
end;
$function$;

CREATE OR REPLACE FUNCTION public.echange_retirer(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid text := (select auth.uid())::text;
  v_e record;
begin
  select * into v_e from public.echanges_horaires where id = p_id for update;
  if v_e.id is null then raise exception 'Échange introuvable.' using errcode = 'P0002'; end if;
  if v_e.statut not in ('propose', 'repris') then raise exception 'Cet échange est déjà tranché.' using errcode = '22023'; end if;
  if v_e.demandeur = v_uid then
    update public.echanges_horaires set statut = 'annule', updated_at = now() where id = p_id;
  elsif v_e.repreneur = v_uid then
    update public.echanges_horaires set statut = 'propose', repreneur = null, updated_at = now() where id = p_id;
  else
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.appel_battement(p_id uuid)
 RETURNS appels
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  moi text := (select auth.uid())::text;
  v_appel public.appels;
begin
  if moi is null then
    raise exception 'appel_session' using errcode = '42501';
  end if;

  select * into v_appel from public.appels
   where id = p_id and (appelant_id = moi or appele_id = moi)
   for update;
  if not found then
    raise exception 'appel_introuvable' using errcode = 'P0002';
  end if;

  if v_appel.etat = 'en_cours' then
    if v_appel.repondu_a <= now() - interval '15 minutes' then
      -- D6 : appel coupé à 15 minutes ; la ligne rendue le dit au client.
      update public.appels
         set etat = 'termine', fini_a = repondu_a + interval '15 minutes', duree_s = 900,
             offre = null, reponse = null
       where id = p_id
      returning * into v_appel;
    else
      update public.appels set battement_a = now() where id = p_id
      returning * into v_appel;
    end if;
  end if;
  return v_appel;
end;
$function$;

commit;
