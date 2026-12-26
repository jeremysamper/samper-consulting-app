-- ============================================================================
-- Établissement désactivé : fermé à son équipe dans la base aussi (26.12.2026)
--
-- Constat : etablissements.actif = false fermait les pages publiques et la
-- connexion d'un nouvel appareil. Les règles d'accès ne le lisaient pas : un
-- compte encore actif de l'équipe continuait de lire et d'écrire les données
-- par l'API, même quand l'écran le refusait.
--
-- Règle : un établissement désactivé n'est plus accessible à personne, sauf au
-- consultant qui y est rattaché. Le patron est traité comme l'équipe.
--
-- Changements :
--   1. user_can_access_etab(text) et current_user_etab_ids() écartent un
--      établissement désactivé. Toutes les politiques et les fonctions qui
--      passent par elles suivent, sans être réécrites.
--   2. Sept fonctions lisaient profiles.etablissement_ids en direct :
--      caisse_peut_utiliser, caisse_role_actif, caisse_tpe_acces,
--      bons_cadeaux_peut_utiliser, connexions_acces, mode_pin_direction,
--      remplacement_repondre. Elles suivent la même règle. Le reste de leur
--      corps est repris à l'identique.
--   3. etabs_read : une personne rattachée lit encore la ligne de son
--      établissement désactivé. L'écran en a besoin pour dire « Votre
--      établissement est désactivé » et pour le voir revenir.
--
-- Reste ouvert, et c'est voulu :
--   - la réservation en ligne et la borne de pointage (réglages à part) ;
--   - ce qui appartient à la personne et non à l'établissement : son profil,
--     ses réglages, ses messages privés ;
--   - un pointage fait sans réseau avant la fermeture et envoyé après :
--     pointer_offline le garde au journal sans l'appliquer à l'horaire, comme
--     pour un compte désactivé.
--
-- Pas couvert ici : six fonctions Edge contrôlent l'établissement elles-mêmes
-- avec la clé de service (spa-mailer, upload-haccp-photo, upload-recette-photo,
-- pos-oauth, pos-orders-poll, pos-backfill).
--
-- Effet sur un établissement actif : aucun. Un actif vide (null) compte comme
-- actif. Compatible avec le front en ligne : aucune signature, aucun droit,
-- aucune ligne ne change. Idempotente et rejouable.
-- Appliquée en production le 26.12.2026, avant le front.
-- Retour : 20261226_etablissement_desactive.rollback.sql.
-- Essais : jamais en production ; supabase/essais/etablissement-desactive/.
-- ============================================================================

-- ── 0. Garde : corps connus seulement ───────────────────────────────────────
-- Une autre version de ces fonctions, posée entre-temps, serait écrasée sans
-- bruit. Empreintes relevées en production le 26.12.2026, retours chariot
-- ignorés. Un corps déjà posé par cette migration porte sa marque.
do $garde$
declare
  v_inconnues text;
begin
  select string_agg(attendu.signature, ', ' order by attendu.signature) into v_inconnues
    from (values
      ('public.user_can_access_etab(text)',                '0cc0820397fa6d4fd102323ef0ea245a'),
      ('public.current_user_etab_ids()',                   'b0431f8cc4c2e5841d8e78701f359f06'),
      ('public.bons_cadeaux_peut_utiliser(text)',          '9e63def2a6795796dad2123986a75a03'),
      ('public.caisse_peut_utiliser(text)',                'f57d40082f23168e5bd0d23fe64069e7'),
      ('public.caisse_role_actif(text)',                   '783adfbfd15d34c02db4f6f60cf062df'),
      ('public.caisse_tpe_acces(text, text)',              '4ac751f44bb30a58286ff673eb6703e2'),
      ('public.connexions_acces(text, text)',              'e51d40be8c6d7820e4dfec8adb578b6b'),
      ('public.mode_pin_direction(text, boolean)',         '433fb04ab5b20fcc9de7706c77d484c8'),
      ('public.remplacement_repondre(uuid, boolean)',      '0da1036c96f452e66cdb29623c2648fc')
    ) as attendu(signature, empreinte)
    left join pg_proc p on p.oid = to_regprocedure(attendu.signature)
   where p.oid is null
      or (md5(replace(p.prosrc, E'\r', '')) <> attendu.empreinte
          and position('20261226_etablissement_desactive' in p.prosrc) = 0);
  if v_inconnues is not null then
    raise exception 'établissement désactivé : version inconnue de %. Relire ces fonctions avant de poser la migration.', v_inconnues;
  end if;
end
$garde$;

-- ── 1. Helpers ──────────────────────────────────────────────────────────────
create or replace function public.user_can_access_etab(etab_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  -- 20261226_etablissement_desactive
  SELECT COALESCE(
    (SELECT etab_id = ANY(p.etablissement_ids)
            AND (p.role = 'consultant'
                 OR NOT EXISTS (SELECT 1 FROM etablissements e
                                 WHERE e.id = etab_id AND e.actif IS FALSE))
     FROM profiles p
     WHERE p.id = auth.uid()::text AND p.actif IS NOT FALSE
     LIMIT 1),
    false
  );
$function$;

create or replace function public.current_user_etab_ids()
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  -- 20261226_etablissement_desactive
  select coalesce(
    (select case
              when p.role = 'consultant' then p.etablissement_ids
              else array(select x.id
                           from unnest(p.etablissement_ids) with ordinality as x(id, rang)
                          where not exists (select 1 from etablissements e
                                             where e.id = x.id and e.actif is false)
                          order by x.rang)
            end
       from profiles p
      where p.id = auth.uid()::text and p.actif is not false
      limit 1),
    array[]::text[]
  );
$function$;

-- ── 2. Gardes qui lisaient profiles en direct ───────────────────────────────
create or replace function public.bons_cadeaux_peut_utiliser(p_etablissement_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid     text := auth.uid()::text;
  v_role    text;
  v_actif   boolean;
  v_modules text[];
  v_perso   jsonb;
  v_du_role jsonb;
begin
  if v_uid is null or p_etablissement_id is null then
    return false;
  end if;

  select p.role, p.actif
    into v_role, v_actif
    from public.profiles p
   where p.id = v_uid;
  if not found or v_actif is false or coalesce(v_role, '') = '' then
    return false;
  end if;
  -- Rattaché, et établissement ouvert (20261226_etablissement_desactive).
  if not coalesce(public.user_can_access_etab(p_etablissement_id), false) then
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
$function$;

create or replace function public.caisse_peut_utiliser(p_etablissement_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid     text := auth.uid()::text;
  v_role    text;
  v_actif   boolean;
  v_perso   jsonb;
  v_du_role jsonb;
begin
  if v_uid is null or p_etablissement_id is null then
    return false;
  end if;

  select p.role, p.actif
    into v_role, v_actif
    from public.profiles p
   where p.id = v_uid;
  if not found or v_actif is false or coalesce(v_role, '') = '' then
    return false;
  end if;
  -- Rattaché, et établissement ouvert (20261226_etablissement_desactive).
  if not coalesce(public.user_can_access_etab(p_etablissement_id), false) then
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
$function$;

create or replace function public.caisse_role_actif(p_etablissement_id text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid   text := auth.uid()::text;
  v_role  text;
  v_actif boolean;
begin
  if v_uid is null or p_etablissement_id is null then
    return null;
  end if;
  select p.role, p.actif
    into v_role, v_actif
    from public.profiles p
   where p.id = v_uid;
  if not found or v_actif is false or coalesce(v_role, '') = '' then
    return null;
  end if;
  -- Rattaché, et établissement ouvert (20261226_etablissement_desactive).
  if not coalesce(public.user_can_access_etab(p_etablissement_id), false) then
    return null;
  end if;
  return v_role;
end;
$function$;

-- Les deux suivantes reçoivent la personne en paramètre (fonctions Edge, clé de
-- service) : auth.uid() y est vide, la règle s'écrit donc sur v_role.
create or replace function public.caisse_tpe_acces(p_uid text, p_etablissement_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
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
  -- Établissement désactivé : consultant seulement (20261226_etablissement_desactive).
  if v_role <> 'consultant'
     and exists (select 1 from public.etablissements e
                  where e.id = p_etablissement_id and e.actif is false) then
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
$function$;

create or replace function public.connexions_acces(p_uid text, p_etablissement_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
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
  -- Établissement désactivé : consultant seulement (20261226_etablissement_desactive).
  if v_role <> 'consultant'
     and exists (select 1 from public.etablissements e
                  where e.id = p_etablissement_id and e.actif is false) then
    return v_rien;
  end if;
  return jsonb_build_object(
    'role', v_role,
    'peut', v_role = any(array['consultant', 'patron']),
    'nom',  v_nom
  );
end;
$function$;

create or replace function public.mode_pin_direction(p_etablissement_id text, p_sensible boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role    text;
  v_session text := (select auth.jwt()) ->> 'session_id';
begin
  select p.role
    into v_role
    from public.profiles p
   where p.id = (select auth.uid())::text
     and p.actif is not false;
  -- Rattaché, et établissement ouvert (20261226_etablissement_desactive).
  if coalesce(v_role, '') not in ('consultant', 'patron')
     or not coalesce(public.user_can_access_etab(p_etablissement_id), false) then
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
$function$;

create or replace function public.remplacement_repondre(p_proposition_id uuid, p_accepter boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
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
  -- Compte actif, rattaché, et établissement ouvert (20261226_etablissement_desactive).
  if not coalesce(public.user_can_access_etab(v_d.etablissement_id), false) then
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
$function$;

-- ── 3. La ligne de l'établissement reste lisible par ses rattachés ──────────
-- Avant : current_user_role() = 'consultant' or user_can_access_etab(id).
-- alter policy garde le nom, le verbe et les rôles.
alter policy etabs_read on public.etablissements
  using (
    (select public.current_user_role()) = 'consultant'
    or id = any (coalesce(
      (select p.etablissement_ids
         from public.profiles p
        where p.id = (select auth.uid())::text
          and p.actif is not false),
      '{}'::text[]))
  );

-- ── 4. Commentaires ─────────────────────────────────────────────────────────
comment on function public.user_can_access_etab(text) is
  'Helper RLS utilisé par la quasi-totalité des policies. SECURITY DEFINER pour lire profiles et etablissements sans récursion RLS. Ne répond que sur le périmètre de l''appelant : false pour un établissement étranger, un compte désactivé, ou un établissement désactivé (sauf consultant rattaché). Advisor 0029 attendu.';
comment on function public.current_user_etab_ids() is
  'Helper RLS (profiles_read). SECURITY DEFINER pour lire profiles et etablissements sans récursion RLS. Ne renvoie que les établissements de l''appelant, sans ceux qui sont désactivés (sauf consultant) ; tableau vide pour un compte désactivé. Advisor 0029 attendu.';
