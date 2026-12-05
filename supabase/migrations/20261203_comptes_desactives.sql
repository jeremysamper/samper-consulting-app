-- =============================================================================
-- P0-B-20 « Secure Account Offboarding » : comptes désactivés (03.12.2026).
--
-- Un compte désactivé (profiles.actif = false) ne garde plus aucune fonction
-- opérationnelle, même avec un jeton délivré avant sa désactivation (revue de
-- P0-B-20, partie 2, section 8). Les helpers current_user_role(),
-- user_can_access_etab() et current_user_etab_ids() refusaient déjà tout ce
-- qui passe par la maison ou le rôle ; restaient ouverts les accès gardés par
-- le seul auth.uid(). Cette migration les ferme.
--
-- Elle remplace la décision de 20261027_securite_compte_inactif.sql (L0), qui
-- laissait à dessein à un compte inactif ses messages, ses réglages, sa fiche
-- et le pointage de ses propres horaires, « à fermer avec le bannissement
-- automatique à la désactivation (L7a) ». La garde passe en base sans
-- attendre un bannissement.
--
-- « Compte actif » s'écrit partout (select public.current_user_role()) <> '',
-- l'idiome de pm_insert et de messages_vocaux_insert. Un profil sans rôle
-- compte donc comme désactivé, comme aujourd'hui pour l'envoi d'un message.
--
-- 1. Policies, plus strictes, avec les mêmes noms, rôles et commandes :
--    contrats_travail_select (branche personnelle) ; private_messages
--    (pm_select, pm_update_read, pm_delete) ; appels_select ;
--    users_can_write_own_settings ; profile_contacts (lecture personnelle,
--    ajout, modification, suppression) ; profiles_self_update ;
--    pointages_offline_select_own ; les six policies des journaux d'inventaire
--    hors ligne ; messages_vocaux_select et messages_vocaux_delete
--    (storage.objects).
--    Reste ouvert : lire sa propre fiche, où l'écran lit actif pour afficher
--    « compte désactivé ». La direction garde sa lecture des contrats, des
--    messages et des fiches : les historiques restent consultables.
-- 2. Fonctions (CREATE OR REPLACE, mêmes signatures, mêmes droits) :
--    - peut_pointer_pour, pointer_arrivee, pointer_depart : ses propres
--      horaires demandent un compte actif et rattaché à la maison de
--      l'horaire ; une personne retirée d'une maison n'y pointe plus ;
--    - pointer_offline : même règle ; le geste refusé reste au journal
--      pointages_offline, non appliqué, avec la maison de l'horaire, pour une
--      régularisation par la direction ;
--    - echange_retirer : refus 42501 pour un compte désactivé ;
--    - appel_battement : refus 42501 appel_compte_inactif, comme
--      appel_repondre ; l'appel en cours expire. appel_terminer et
--      appel_refuser restent ouverts : ils mettent fin à un appel.
--
-- Données : aucune ligne n'est modifiée ni supprimée. Horaires, pointages,
-- contrats, absences et messages restent entiers.
--
-- Compatibilité : plus strict pour les seuls comptes désactivés ou retirés
-- d'une maison ; aucun effet sur un compte actif dans sa maison. Le front en
-- ligne et les anciens bundles ne changent pas : un refus y arrive comme une
-- lecture vide ou une erreur déjà gérée, et l'écran du compte désactivé se
-- fonde sur la lecture de la fiche, gardée.
--
-- Ce que cette migration ne fait pas : elle ne touche ni auth.sessions ni
-- auth.refresh_tokens, ne bannit personne et ne change pas la durée des
-- jetons ; elle ne retire ni les liens signés déjà délivrés (valables jusqu'à
-- leur expiration) ni le code de borne ; elle ne masque pas la clé des
-- suppressions publiées en temps réel. Détail :
-- docs/human-intelligence/P0-B-20-LIVRAISON-2026-12-03.md.
--
-- Prérequis de production : lecture seule préalable, sur accord écrit de
-- Jérémy, du nombre de profils actifs sans rôle ; application par Jérémy ou
-- sur son feu vert écrit, hors service. Aucun front n'en dépend.
-- Retour arrière : 20261203_comptes_desactives.rollback.sql (définitions
-- relevées dans la base synchronisée avant le correctif).
--
-- Rejeu sous P0-B-24 (décision D-24C-3 du Lead, 04.12.2026) :
-- 20261205d_inventaire_droits_gestes (P0-B-24, étape 3) réécrit les policies
-- des journaux hors ligne de l'Inventaire (insertion limitée à
-- applique = false et raison nulle, modification retirée : journaux en
-- insertion seule). Rejouer ce fichier après elle recréerait la modification
-- et une insertion sans condition sur applique, sans refus. La garde refuse
-- donc le rejeu (55000, COMPTES_DESACTIVES_REJEU_REFUSE), rien n'est fait,
-- dès qu'une policy de inventaire_saisies_offline ou de
-- inventaire_modifs_offline mentionne la colonne applique ou raison : c'est la
-- forme de l'étape 3, jamais celle d'ici. Le repère se lit sur l'expression
-- des policies telle que la base la restitue (pg_policies), pas sur le texte
-- du fichier : il ne dépend ni des fins de ligne ni de la mise en page. La
-- seule colonne raison ne suffit pas : le retour arrière de l'étape 3 la
-- garde, et le rejeu de ce fichier doit repasser après lui. Première
-- application et rejeu sur la forme d'ici restent permis. Procédure
-- exceptionnelle si le rejeu est décidé : retour arrière de l'étape 3, puis
-- ce fichier, puis l'étape 3 ; le retour arrière de l'étape 3 rouvre
-- l'écriture des journaux pendant la fenêtre.
-- =============================================================================

begin;
set local lock_timeout = '3s';

-- Garde : les objets corrigés existent, et les helpers ignorent déjà un compte
-- désactivé (L0), sans quoi « compte actif » ne voudrait rien dire.
do $garde$
declare
  v_manque text;
begin
  -- Rejeu sous P0-B-24 étape 3 (D-24C-3) : voir l'en-tête.
  if exists (
    select 1 from pg_policies p
     where p.schemaname = 'public'
       and p.tablename in ('inventaire_saisies_offline', 'inventaire_modifs_offline')
       and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~ '\m(applique|raison)\M')
  then
    raise exception 'P0-B-20 : les policies des journaux hors ligne de l''Inventaire portent déjà la forme de 20261205d_inventaire_droits_gestes (P0-B-24 étape 3) ; rejouer P0-B-20 la déferait, rien n''est fait.'
      using errcode = '55000', detail = 'COMPTES_DESACTIVES_REJEU_REFUSE',
            hint = 'Procédure exceptionnelle : retirer l''étape 3 de P0-B-24 rouvre l''écriture des journaux hors ligne. Ne jamais effectuer cette opération en production sans autorisation écrite de Jérémy, créneau hors service et protection de la fenêtre. Préférer un correctif en avant. Si elle est décidée, l''ordre est : 20261205d_inventaire_droits_gestes.rollback.sql, puis P0-B-20, puis 20261205d_inventaire_droits_gestes.sql.';
  end if;

  select string_agg(t, ', ') into v_manque
  from unnest(array['public.contrats_travail', 'public.private_messages', 'public.appels',
                    'public.user_settings', 'public.profile_contacts', 'public.profiles',
                    'public.pointages_offline', 'public.inventaire_saisies_offline',
                    'public.inventaire_modifs_offline', 'public.echanges_horaires',
                    'public.shifts', 'storage.objects']) as t
  where to_regclass(t) is null;
  if v_manque is not null then
    raise exception 'P0-B-20 : tables absentes : %', v_manque;
  end if;
  select string_agg(f, ', ') into v_manque
  from unnest(array['public.current_user_role()', 'public.user_can_access_etab(text)',
                    'public.current_user_etab_ids()', 'public.user_peut_gerer(text,text[])',
                    'public.planning_groupe_de(text,text)', 'public.pointage_borne_seulement(text)',
                    'public.peut_pointer_pour(text,text)', 'public.pointer_arrivee(text)',
                    'public.pointer_depart(text)',
                    'public.pointer_offline(text,text,timestamp with time zone,uuid,text)',
                    'public.echange_retirer(uuid)', 'public.appel_battement(uuid)']) as f
  where to_regprocedure(f) is null;
  if v_manque is not null then
    raise exception 'P0-B-20 : fonctions absentes : %', v_manque;
  end if;
  if pg_get_functiondef('public.current_user_role()'::regprocedure) !~* 'actif\s+is\s+not\s+false'
     or pg_get_functiondef('public.user_can_access_etab(text)'::regprocedure) !~* 'actif\s+is\s+not\s+false' then
    raise exception 'P0-B-20 : current_user_role() ou user_can_access_etab() ne lit pas profiles.actif';
  end if;
end
$garde$;

-- 1. Policies -----------------------------------------------------------------

-- Contrat : la personne lit le sien tant que son compte est actif ; la direction garde sa lecture.
drop policy if exists contrats_travail_select on public.contrats_travail;
create policy contrats_travail_select on public.contrats_travail
  as permissive for select to authenticated
  using (((profile_id = (select auth.uid())::text) and (select public.current_user_role()) <> '')
         or (public.user_can_access_etab(etablissement_id)
             and (select public.user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante']))));

-- Messagerie : lire, marquer lu et supprimer demandent un compte actif ; les messages restent lisibles par l'autre personne.
drop policy if exists pm_select on public.private_messages;
create policy pm_select on public.private_messages
  as permissive for select to authenticated
  using (((sender_id = (select auth.uid())::text) or (recipient_id = (select auth.uid())::text)) and (select public.current_user_role()) <> '');

drop policy if exists pm_update_read on public.private_messages;
create policy pm_update_read on public.private_messages
  as permissive for update to public
  using ((recipient_id = (select auth.uid())::text) and (select public.current_user_role()) <> '')
  with check ((recipient_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists pm_delete on public.private_messages;
create policy pm_delete on public.private_messages
  as permissive for delete to authenticated
  using ((sender_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists appels_select on public.appels;
create policy appels_select on public.appels
  as permissive for select to authenticated
  using (((appelant_id = (select auth.uid())::text) or (appele_id = (select auth.uid())::text)) and (select public.current_user_role()) <> '');

-- Préférences, téléphone et fiche : plus de lecture ni d'écriture pour un compte désactivé, hors lecture de sa fiche (l'écran y lit actif).
drop policy if exists users_can_write_own_settings on public.user_settings;
create policy users_can_write_own_settings on public.user_settings
  as permissive for all to public
  using (((select auth.uid()) = user_id) and (select public.current_user_role()) <> '')
  with check (((select auth.uid()) = user_id) and (select public.current_user_role()) <> '');

drop policy if exists profile_contacts_read on public.profile_contacts;
create policy profile_contacts_read on public.profile_contacts
  as permissive for select to authenticated
  using (((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '')
         or ((select public.current_user_role()) = 'consultant')
         or (((select public.current_user_role()) = 'patron')
             and exists (select 1 from public.profiles p
                          where p.id = profile_contacts.user_id
                            and p.etablissement_ids && (select public.current_user_etab_ids()))));

drop policy if exists profile_contacts_insert_own on public.profile_contacts;
create policy profile_contacts_insert_own on public.profile_contacts
  as permissive for insert to authenticated
  with check ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists profile_contacts_update_own on public.profile_contacts;
create policy profile_contacts_update_own on public.profile_contacts
  as permissive for update to authenticated
  using ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '')
  with check ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists profile_contacts_delete_own on public.profile_contacts;
create policy profile_contacts_delete_own on public.profile_contacts
  as permissive for delete to authenticated
  using ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles
  as permissive for update to authenticated
  using ((id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

-- Journaux hors ligne : un compte désactivé n'y lit ni n'y écrit plus (pointer_offline garde son geste au journal, sans l'appliquer).
drop policy if exists pointages_offline_select_own on public.pointages_offline;
create policy pointages_offline_select_own on public.pointages_offline
  as permissive for select to public
  using ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists inventaire_saisies_offline_insert_own on public.inventaire_saisies_offline;
create policy inventaire_saisies_offline_insert_own on public.inventaire_saisies_offline
  as permissive for insert to public
  with check ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists inventaire_saisies_offline_select_own on public.inventaire_saisies_offline;
create policy inventaire_saisies_offline_select_own on public.inventaire_saisies_offline
  as permissive for select to public
  using ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists inventaire_saisies_offline_update_own on public.inventaire_saisies_offline;
create policy inventaire_saisies_offline_update_own on public.inventaire_saisies_offline
  as permissive for update to public
  using ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '')
  with check ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline
  as permissive for insert to public
  with check ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists inventaire_modifs_offline_select_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_select_own on public.inventaire_modifs_offline
  as permissive for select to public
  using ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

drop policy if exists inventaire_modifs_offline_update_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_update_own on public.inventaire_modifs_offline
  as permissive for update to public
  using ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '')
  with check ((user_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');

-- Messages vocaux : lecture et suppression demandent un compte actif (le dépôt le demandait déjà).
drop policy if exists messages_vocaux_select on storage.objects;
create policy messages_vocaux_select on storage.objects
  as permissive for select to authenticated
  using ((bucket_id = 'messages-vocaux')
         and (select public.current_user_role()) <> ''
         and ((split_part(name, '/', 1) = (select auth.uid())::text)
              or exists (select 1 from public.private_messages pm
                          where pm.audio_path = objects.name
                            and (pm.recipient_id = (select auth.uid())::text or pm.sender_id = (select auth.uid())::text))));

drop policy if exists messages_vocaux_delete on storage.objects;
create policy messages_vocaux_delete on storage.objects
  as permissive for delete to authenticated
  using ((bucket_id = 'messages-vocaux') and (select public.current_user_role()) <> '' and (split_part(name, '/', 1) = (select auth.uid())::text));

-- 2. Fonctions de pointage, d'échange et d'appel ------------------------------
-- CREATE OR REPLACE garde l'OID et les droits d'exécution.

CREATE OR REPLACE FUNCTION public.peut_pointer_pour(p_user_id text, p_etab text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when auth.uid() is null or p_user_id is null then false
    -- Ses propres horaires : compte actif et rattaché à la maison (P0-B-20).
    when p_user_id = auth.uid()::text then coalesce(user_can_access_etab(p_etab), false)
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
     and ((s.user_id = current_user_id and user_can_access_etab(s.etablissement_id))
          or peut_pointer_pour(s.user_id, s.etablissement_id))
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
     and ((s.user_id = current_user_id and user_can_access_etab(s.etablissement_id))
          or peut_pointer_pour(s.user_id, s.etablissement_id))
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
  -- pointer (propriétaire actif et rattaché à la maison, manager du planning,
  -- compte de pointage partagé). Un compte désactivé ou sorti de la maison
  -- garde son geste au journal, sans l'appliquer (P0-B-20).
  v_owned := coalesce(
    (v_shift.user_id = v_user_id and user_can_access_etab(v_shift.etablissement_id))
      or peut_pointer_pour(v_shift.user_id, v_shift.etablissement_id),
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
     case when v_owned or v_shift.user_id = v_user_id then coalesce(v_shift.etablissement_id, v_etab_client)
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
  -- Compte désactivé : plus aucun geste sur le planning (P0-B-20).
  if coalesce(public.current_user_role(), '') = '' then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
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
  -- Compte désactivé : un appel en cours n'est plus entretenu, il expire
  -- (même contrôle que appel_repondre, P0-B-20).
  if not exists (select 1 from public.profiles where id = moi and actif is not false) then
    raise exception 'appel_compte_inactif' using errcode = '42501';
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
