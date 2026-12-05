-- =============================================================================
-- P0-B-24-CORRECTIF, étape 3 (décisions D-24-1, D-24-5 et D-24-7 du Lead,
-- 04.12.2026) : les écritures de l'Inventaire suivent l'écran et chaque geste
-- refusé laisse sa trace en base.
--
-- Avant (instantané du 02.12.2026) :
--   - inventaire_saisir_stock et inventaire_saisir_stock_zone en SECURITY
--     INVOKER, sous la policy de inventaires (maison seule) : tout compte de la
--     maison comptait, même un inventaire validé (P0-B-24-05, P0-B-24-06) ;
--     inventaire_modifier_ligne refusait l'inventaire validé, pas le compte
--     sans droit ; un inventaire introuvable (ou d'une autre maison) sortait
--     avant le journal (P0-B-24-07) ;
--   - policies de inventaires maison seule : tout compte de la maison
--     rouvrait, réécrivait ou supprimait un inventaire validé (P0-B-24-06) ;
--   - journaux hors ligne inventaire_saisies_offline et
--     inventaire_modifs_offline : leur auteur réécrivait ses lignes
--     (quantité, heure du geste, applique : P0-B-24-17).
--
-- Après :
--   - colonne raison (text, vide permis) sur les deux journaux (expand) ;
--   - les trois RPC passent en SECURITY DEFINER, search_path vide, noms
--     qualifiés. Contrôles explicites, dans l'ordre du plan :
--       0. geste déjà reçu (même client_uuid) : 'duplicate', sans rien
--          réécrire (rejeu idempotent) ;
--       1. inventaire introuvable : 'not_applied', raison inventaire_absent ;
--       2. inventaire d'une maison hors du compte : journalisé hors_maison ;
--          la réponse reste inventaire_absent, comme sous la RLS d'avant,
--          pour ne pas révéler qu'un identifiant existe ailleurs ;
--       3. page Inventaire absente : droit_absent ;
--       4. inventaire validé : inventaire_valide ;
--     chaque refus est journalisé (applique = false, raison) avant la
--     réponse ; la maison n'est notée qu'aux refus 3 et 4. Les refus déjà
--     journalisés (ligne_absente, stale) reçoivent aussi leur raison. Le
--     calcul d'un comptage accepté ne change pas ;
--   - policies de inventaires : lecture inchangée ; création et
--     modification par la maison et la page Inventaire ; suppression par
--     « Modifier » de l'Inventaire ;
--   - déclencheur inventaires_garde (BEFORE INSERT OR UPDATE) : un inventaire
--     ne change pas de maison (23514, INVENTAIRE_ETABLISSEMENT_FIXE) ; validé,
--     il garde ses lignes, sa valeur et sa date ; il se rouvre seulement
--     par « Modifier » ; la validation (« Terminer le comptage ») reste
--     ouverte à qui ouvre l'Inventaire ; valide_par est posé par la base
--     (auteur de la validation, inchangé ensuite). Le périmètre (nom) se
--     renomme toujours ;
--   - journaux hors ligne : plus aucune policy de modification (insertion
--     et lecture de ses propres lignes seulement) ; une insertion directe
--     ne peut plus se dire appliquée ni porter une raison. Les RPC, en
--     SECURITY DEFINER, écrivent seules applique et raison.
-- Aucune donnée existante n'est touchée.
--
-- Fonctions SECURITY DEFINER exécutables par authenticated : +3 (les trois
-- RPC). Raison : elles écrivent le journal hors ligne, désormais fermé à la
-- modification par les comptes, et journalisent un refus sur un inventaire
-- que la RLS cacherait ; leurs contrôles de maison, de droit et de statut
-- sont explicites, et leur search_path est vide.
--
-- Gardes :
--   - de forme, avant tout changement : tables sous RLS, colonnes raison
--     absentes ou en text, fonctions de droits présentes, corps des trois RPC
--     à l'empreinte de l'instantané ou à celle d'après (empreinte prise sans
--     retour chariot), policies de inventaires et des deux journaux dans
--     l'état d'avant ou dans l'état d'après. Tout autre état est refusé
--     (INVENTAIRE_DROITS_FORME), rien n'est fait ;
--   - de droits, après le changement : policies, déclencheur et RPC dans
--     l'état d'après ; RPC en SECURITY DEFINER, search_path vide,
--     exécutables par authenticated et jamais par anon ni PUBLIC ; fonction
--     du déclencheur non exécutable par authenticated ni anon ;
--     authenticated garde SELECT, INSERT, UPDATE et DELETE sur inventaires
--     (l'écran en a besoin) ; anon n'a aucun droit sur les trois tables
--     (INVENTAIRE_DROITS_EFFECTIFS). Sinon la transaction entière est annulée.
--
-- Compatibilité, mesurée sur la base locale (achats-inventaire-audit.test.mjs,
-- achats-inventaire-garde.test.mjs, matrice, e2e/pwa/achats-inventaire-correctif.pwa.mjs) :
--   - comptage d'un inventaire en cours, en ligne et hors ligne (file I-5,
--     rejeu par client_uuid), par qui ouvre l'Inventaire : inchangé ;
--   - anciens bundles : mêmes RPC, mêmes statuts ; un comptage tardif sur un
--     inventaire validé est refusé (not_applied) et reste dans le journal
--     avec son motif ; la file le retire de l'appareil sans avis tant que
--     l'étape 4 (front) n'est pas livrée ;
--   - écran : « Terminer le comptage », réouverture et suppression par
--     « Modifier », renommage d'un périmètre : inchangés.
-- Dépendances techniques, aucune en production : user_peut_ouvrir(text,
-- text[]), créée par P0-B-11 (20261203_documents_ecriture_droits) ; la forme
-- des policies des deux journaux posée par P0-B-20
-- (20261203_comptes_desactives, compte actif exigé), que la garde de forme
-- attend. Sans elles, la garde refuse et rien n'est fait. Un rejeu de P0-B-20
-- après cette étape recréerait les policies de modification des journaux :
-- P0-B-20 passe avant, jamais après.
-- Ordre : étape 3 de P0-B-24 (D-24-7), avant le front de l'étape 4 ; sa place
-- dans l'ordre de production se fixe à l'intégration (étape 0), hors service,
-- sur feu vert écrit de Jérémy (DJ-24-5 : consigne à la brigade sur les
-- comptages hors ligne en cours).
--
-- Retour arrière (20261205d_inventaire_droits_gestes.rollback.sql) : rendre
-- les trois RPC de l'instantané (SECURITY INVOKER), les policies maison seule
-- de inventaires, les policies de modification des journaux, retirer le
-- déclencheur et sa fonction. La colonne raison et le journal restent
-- (additifs, aucun effacement d'historique).
-- =============================================================================

begin;

set local lock_timeout = '3s';
set local search_path = public, pg_catalog;

do $garde$
declare
  v_inv_avant constant text :=
       'inventaires_delete/DELETE/authenticated/user_can_access_etab(etablissement_id)/-;'
    || 'inventaires_insert/INSERT/authenticated/-/user_can_access_etab(etablissement_id);'
    || 'inventaires_select/SELECT/authenticated/user_can_access_etab(etablissement_id)/-;'
    || 'inventaires_update/UPDATE/authenticated/user_can_access_etab(etablissement_id)/user_can_access_etab(etablissement_id)';
  v_inv_apres constant text := 'inventaires_delete/DELETE/authenticated/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_gerer(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_gerer))/-;inventaires_insert/INSERT/authenticated/-/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir));inventaires_select/SELECT/authenticated/user_can_access_etab(etablissement_id)/-;inventaires_update/UPDATE/authenticated/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir))/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir))';
  v_moi constant text := '((user_id = (( SELECT auth.uid() AS uid))::text) AND (( SELECT current_user_role() AS current_user_role) <> ''''::text))';
  v_journal_apres constant text := 'T_insert_own/INSERT/public/-/((user_id = (( SELECT auth.uid() AS uid))::text) AND (( SELECT current_user_role() AS current_user_role) <> ''''::text) AND (applique = false) AND (raison IS NULL));T_select_own/SELECT/public/((user_id = (( SELECT auth.uid() AS uid))::text) AND (( SELECT current_user_role() AS current_user_role) <> ''''::text))/-';
  v_t text;
  v_etat text;
  v_md5 text;
begin
  if to_regclass('public.inventaires') is null
     or to_regclass('public.inventaire_saisies_offline') is null
     or to_regclass('public.inventaire_modifs_offline') is null
     or (select count(*) from pg_class c
          where c.oid in ('public.inventaires'::regclass, 'public.inventaire_saisies_offline'::regclass, 'public.inventaire_modifs_offline'::regclass)
            and c.relrowsecurity) <> 3 then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_FORME : tables de l''Inventaire absentes ou sans RLS, rien n''est fait.', detail = 'INVENTAIRE_DROITS_FORME';
  end if;
  if to_regprocedure('public.user_peut_ouvrir(text,text[])') is null
     or to_regprocedure('public.user_peut_gerer(text,text[])') is null
     or to_regprocedure('public.user_can_access_etab(text)') is null
     or to_regprocedure('public.current_user_role()') is null then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_FORME : une fonction de droits manque (P0-B-11 appliquée ?), rien n''est fait.', detail = 'INVENTAIRE_DROITS_FORME';
  end if;
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name in ('inventaire_saisies_offline', 'inventaire_modifs_offline')
                and c.column_name = 'raison' and c.data_type <> 'text') then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_FORME : une colonne raison existe sous un autre type, rien n''est fait.', detail = 'INVENTAIRE_DROITS_FORME';
  end if;

  -- Corps des trois RPC : instantané ou état d'après.
  select string_agg(md5(replace(p.prosrc, chr(13), '')), ',' order by p.proname) into v_md5
    from pg_proc p
   where p.oid in ('public.inventaire_modifier_ligne(text,text,text,jsonb,timestamp with time zone,uuid)'::regprocedure,
                   'public.inventaire_saisir_stock(text,text,numeric,timestamp with time zone,uuid)'::regprocedure,
                   'public.inventaire_saisir_stock_zone(text,text,text,numeric,timestamp with time zone,uuid)'::regprocedure);
  if v_md5 is distinct from '99507e992efb6a8d7e660263ffd19a66,9573a63565bd6153fb418bc91651b4b6,88ffa0c9074abe154fea4a5ab40cd5c0'
     and v_md5 is distinct from 'f917fa6bc1c3a9b8d83ad08d17e6c6b2,96487f602e10c514a184db0ea208ae0d,2998e4e1320c337a06e130746ebdd2dd' then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_FORME : les RPC de l''Inventaire ne sont ni sous la forme de l''instantané ni sous celle d''après, rien n''est fait.', detail = 'INVENTAIRE_DROITS_FORME';
  end if;

  select coalesce(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname), '')
    into v_etat
    from pg_policies p where p.schemaname = 'public' and p.tablename = 'inventaires';
  if v_etat is distinct from v_inv_avant and v_etat is distinct from v_inv_apres then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_FORME : les policies de public.inventaires ne sont dans aucun état connu, rien n''est fait.', detail = 'INVENTAIRE_DROITS_FORME';
  end if;

  foreach v_t in array array['inventaire_saisies_offline', 'inventaire_modifs_offline'] loop
    select coalesce(string_agg(replace(p.policyname, v_t, 'T') || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname), '')
      into v_etat
      from pg_policies p where p.schemaname = 'public' and p.tablename = v_t;
    if v_etat is distinct from ('T_insert_own/INSERT/public/-/' || v_moi || ';T_select_own/SELECT/public/' || v_moi || '/-;T_update_own/UPDATE/public/' || v_moi || '/' || v_moi)
       and v_etat is distinct from v_journal_apres then
      raise exception using errcode = 'P0001', message = format('INVENTAIRE_DROITS_FORME : les policies de public.%s ne sont dans aucun état connu (P0-B-20 appliquée ?), rien n''est fait.', v_t), detail = 'INVENTAIRE_DROITS_FORME';
    end if;
  end loop;
end
$garde$;

-- ── Journaux hors ligne : motif d'un geste refusé (expand) ──────────────────
alter table public.inventaire_saisies_offline add column if not exists raison text;
alter table public.inventaire_modifs_offline add column if not exists raison text;
comment on column public.inventaire_saisies_offline.raison is
  'P0-B-24 : motif d''un comptage non appliqué (inventaire_absent, hors_maison, droit_absent, inventaire_valide, ligne_absente, stale), écrit par la RPC avant sa réponse ; vide pour un comptage appliqué.';
comment on column public.inventaire_modifs_offline.raison is
  'P0-B-24 : motif d''une modification de ligne non appliquée (inventaire_absent, hors_maison, droit_absent, inventaire_valide, ligne_absente, stale), écrit par la RPC avant sa réponse ; vide pour une modification appliquée.';

-- Journaux : insertion et lecture de ses propres lignes, plus de modification.
drop policy if exists inventaire_saisies_offline_update_own on public.inventaire_saisies_offline;
drop policy if exists inventaire_saisies_offline_insert_own on public.inventaire_saisies_offline;
create policy inventaire_saisies_offline_insert_own on public.inventaire_saisies_offline for insert
  with check (user_id = (select auth.uid())::text
              and (select public.current_user_role()) <> ''
              and applique = false
              and raison is null);
drop policy if exists inventaire_modifs_offline_update_own on public.inventaire_modifs_offline;
drop policy if exists inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline;
create policy inventaire_modifs_offline_insert_own on public.inventaire_modifs_offline for insert
  with check (user_id = (select auth.uid())::text
              and (select public.current_user_role()) <> ''
              and applique = false
              and raison is null);

-- ── Policies de inventaires ─────────────────────────────────────────────────
drop policy if exists inventaires_insert on public.inventaires;
create policy inventaires_insert on public.inventaires for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and (select public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine'])));
drop policy if exists inventaires_update on public.inventaires;
create policy inventaires_update on public.inventaires for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine'])))
  with check (user_can_access_etab(etablissement_id)
              and (select public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine'])));
drop policy if exists inventaires_delete on public.inventaires;
create policy inventaires_delete on public.inventaires for delete to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine'])));

-- ── Inventaire validé : figé, rouvert par « Modifier » ──────────────────────
create or replace function public.inventaires_garde()
returns trigger
language plpgsql
set search_path = ''
as $fonction$
declare
  v_uid text := (select auth.uid())::text;
begin
  -- Clé de service, maintenance, tâches : aucune session, rien à garder.
  if v_uid is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.statut = 'validé' then
      new.valide_par := v_uid;
    end if;
    return new;
  end if;

  -- Un inventaire reste dans sa maison, validé ou non : son stock et ses
  -- journaux sont rangés sous elle (comme ACHATS_ETABLISSEMENT_FIXE).
  if new.etablissement_id is distinct from old.etablissement_id then
    raise exception using errcode = '23514',
      message = 'Un inventaire ne change pas d''établissement.',
      detail = 'INVENTAIRE_ETABLISSEMENT_FIXE';
  end if;

  if old.statut = 'validé' then
    if new.statut is distinct from 'validé' then
      -- Réouverture : « Modifier » de l'Inventaire, comme l'écran.
      if not coalesce(public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine']), false) then
        raise exception using errcode = '42501',
          message = 'Seule une personne autorisée à modifier l''Inventaire peut rouvrir un inventaire validé.';
      end if;
      return new;
    end if;
    -- Toujours validé : lignes, valeur et date ne bougent plus.
    if coalesce(new.lignes, '[]'::jsonb) is distinct from coalesce(old.lignes, '[]'::jsonb)
       or coalesce(new.valeur_totale, 0) is distinct from coalesce(old.valeur_totale, 0)
       or new.date is distinct from old.date then
      raise exception using errcode = '42501',
        message = 'Cet inventaire est validé. Il faut le rouvrir pour le modifier.';
    end if;
    new.valide_par := old.valide_par;
    return new;
  end if;

  -- Validation (« Terminer le comptage ») : le validateur est posé par la base.
  if new.statut = 'validé' then
    new.valide_par := v_uid;
  end if;
  return new;
end
$fonction$;

revoke all on function public.inventaires_garde() from public, anon, authenticated, service_role;

drop trigger if exists inventaires_garde on public.inventaires;
create trigger inventaires_garde
  before insert or update on public.inventaires
  for each row execute function public.inventaires_garde();

-- ── Comptage d'une ligne ────────────────────────────────────────────────────
create or replace function public.inventaire_saisir_stock(p_inventaire_id text, p_ligne_id text, p_stock_reel numeric, p_compte_le timestamptz, p_client_uuid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id     text := (select auth.uid())::text;
  v_inv         public.inventaires;
  v_etab        text;
  v_raison      text;
  v_ligne       jsonb;
  v_compte_base timestamptz;
  v_lignes      jsonb;
  v_prix        numeric;
  v_theo        numeric;
  v_ecart       numeric;
  v_total       numeric;
begin
  if v_user_id is null then
    raise exception 'Non authentifié';
  end if;

  if p_client_uuid is null or p_compte_le is null then
    raise exception 'client_uuid et compte_le sont requis';
  end if;

  if p_stock_reel is null or p_stock_reel < 0 then
    raise exception 'Quantité invalide : %', p_stock_reel;
  end if;

  -- 0. Geste déjà reçu : rejeu idempotent par client_uuid.
  if exists (select 1 from public.inventaire_saisies_offline s where s.client_uuid = p_client_uuid) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  -- 1 à 3. Inventaire, maison, droit (P0-B-24, étape 3).
  select i.etablissement_id into v_etab from public.inventaires i where i.id = p_inventaire_id;
  if not found then
    v_raison := 'inventaire_absent';
  elsif not coalesce(public.user_can_access_etab(v_etab), false) then
    v_raison := 'hors_maison';
    v_etab := null;
  elsif not coalesce(public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']), false) then
    v_raison := 'droit_absent';
  else
    -- FOR UPDATE : deux comptages simultanés du même inventaire ne s'écrasent pas.
    select * into v_inv from public.inventaires i where i.id = p_inventaire_id for update;
    if v_inv.id is null then
      v_raison := 'inventaire_absent';
      v_etab := null;
    elsif v_inv.statut = 'validé' then
      -- 4. Inventaire validé : figé jusqu'à sa réouverture.
      v_raison := 'inventaire_valide';
    end if;
  end if;

  if v_raison is not null then
    -- Refus journalisé avant la réponse.
    insert into public.inventaire_saisies_offline
      (client_uuid, inventaire_id, ligne_id, stock_reel, compte_le, user_id, etablissement_id, applique, raison)
    values
      (p_client_uuid, p_inventaire_id, p_ligne_id, p_stock_reel, p_compte_le, v_user_id, v_etab, false, v_raison)
    on conflict (client_uuid) do nothing;
    return jsonb_build_object('status', 'not_applied',
      'raison', case when v_raison = 'hors_maison' then 'inventaire_absent' else v_raison end);
  end if;

  insert into public.inventaire_saisies_offline
    (client_uuid, inventaire_id, ligne_id, stock_reel, compte_le, user_id, etablissement_id)
  values
    (p_client_uuid, p_inventaire_id, p_ligne_id, p_stock_reel, p_compte_le,
     v_user_id, v_inv.etablissement_id)
  on conflict (client_uuid) do nothing;

  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;

  select elem into v_ligne
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
   where elem->>'id' = p_ligne_id
   limit 1;

  if v_ligne is null then
    update public.inventaire_saisies_offline set raison = 'ligne_absente' where client_uuid = p_client_uuid;
    return jsonb_build_object('status', 'not_applied', 'raison', 'ligne_absente');
  end if;

  v_compte_base := nullif(v_ligne->>'compteLe', '')::timestamptz;
  if v_compte_base is not null and v_compte_base > p_compte_le then
    update public.inventaire_saisies_offline set raison = 'stale' where client_uuid = p_client_uuid;
    return jsonb_build_object(
      'status', 'stale',
      'compteLeEnBase', v_compte_base,
      'compteLeSoumis', p_compte_le
    );
  end if;

  v_prix  := case when jsonb_typeof(v_ligne->'prixUnit') = 'number' then (v_ligne->>'prixUnit')::numeric else 0 end;
  v_theo  := case when jsonb_typeof(v_ligne->'stockTheo') = 'number' then (v_ligne->>'stockTheo')::numeric else 0 end;
  v_ecart := p_stock_reel - v_theo;

  select jsonb_agg(
           case when elem->>'id' = p_ligne_id
                then elem || jsonb_build_object(
                       'stockReel',   p_stock_reel,
                       'ecart',       round(v_ecart, 2),
                       'valeur',      round(p_stock_reel * v_prix, 2),
                       'ecartValeur', round(v_ecart * v_prix, 2),
                       'compteLe',    to_char(p_compte_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                     )
                else elem
           end
           order by ord
         )
    into v_lignes
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) with ordinality as t(elem, ord);

  select coalesce(round(sum(case when jsonb_typeof(elem->'valeur') = 'number' then (elem->>'valeur')::numeric else 0 end), 2), 0)
    into v_total
    from jsonb_array_elements(v_lignes) as elem;

  update public.inventaires
     set lignes = v_lignes,
         valeur_totale = v_total
   where id = p_inventaire_id
  returning * into v_inv;

  update public.inventaire_saisies_offline
     set applique = true
   where client_uuid = p_client_uuid;

  return jsonb_build_object('status', 'applied', 'inventaire', to_jsonb(v_inv));
end;
$$;

-- ── Comptage d'une ligne, zone par zone ─────────────────────────────────────
create or replace function public.inventaire_saisir_stock_zone(p_inventaire_id text, p_ligne_id text, p_zone text, p_stock_reel numeric, p_compte_le timestamptz, p_client_uuid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id  text := (select auth.uid())::text;
  v_inv      public.inventaires;
  v_etab     text;
  v_raison   text;
  v_ligne    jsonb;
  v_par_zone jsonb;
  v_le_base  timestamptz;
  v_reel     numeric;
  v_lignes   jsonb;
  v_prix     numeric;
  v_theo     numeric;
  v_ecart    numeric;
  v_total    numeric;
begin
  if v_user_id is null then
    raise exception 'Non authentifié';
  end if;

  if p_client_uuid is null or p_compte_le is null then
    raise exception 'client_uuid et compte_le sont requis';
  end if;

  if coalesce(btrim(p_zone), '') = '' then
    raise exception 'Zone requise';
  end if;

  if p_stock_reel is null or p_stock_reel < 0 then
    raise exception 'Quantité invalide : %', p_stock_reel;
  end if;

  -- 0. Geste déjà reçu : rejeu idempotent par client_uuid.
  if exists (select 1 from public.inventaire_saisies_offline s where s.client_uuid = p_client_uuid) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  -- 1 à 4. Inventaire, maison, droit, statut (P0-B-24, étape 3).
  select i.etablissement_id into v_etab from public.inventaires i where i.id = p_inventaire_id;
  if not found then
    v_raison := 'inventaire_absent';
  elsif not coalesce(public.user_can_access_etab(v_etab), false) then
    v_raison := 'hors_maison';
    v_etab := null;
  elsif not coalesce(public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']), false) then
    v_raison := 'droit_absent';
  else
    select * into v_inv from public.inventaires i where i.id = p_inventaire_id for update;
    if v_inv.id is null then
      v_raison := 'inventaire_absent';
      v_etab := null;
    elsif v_inv.statut = 'validé' then
      v_raison := 'inventaire_valide';
    end if;
  end if;

  if v_raison is not null then
    insert into public.inventaire_saisies_offline
      (client_uuid, inventaire_id, ligne_id, stock_reel, compte_le, user_id, etablissement_id, zone, applique, raison)
    values
      (p_client_uuid, p_inventaire_id, p_ligne_id, p_stock_reel, p_compte_le, v_user_id, v_etab, p_zone, false, v_raison)
    on conflict (client_uuid) do nothing;
    return jsonb_build_object('status', 'not_applied',
      'raison', case when v_raison = 'hors_maison' then 'inventaire_absent' else v_raison end);
  end if;

  insert into public.inventaire_saisies_offline
    (client_uuid, inventaire_id, ligne_id, stock_reel, compte_le, user_id, etablissement_id, zone)
  values
    (p_client_uuid, p_inventaire_id, p_ligne_id, p_stock_reel, p_compte_le,
     v_user_id, v_inv.etablissement_id, p_zone)
  on conflict (client_uuid) do nothing;

  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;

  select elem into v_ligne
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
   where elem->>'id' = p_ligne_id
   limit 1;

  if v_ligne is null then
    update public.inventaire_saisies_offline set raison = 'ligne_absente' where client_uuid = p_client_uuid;
    return jsonb_build_object('status', 'not_applied', 'raison', 'ligne_absente');
  end if;

  v_par_zone := case when jsonb_typeof(v_ligne->'parZone') = 'object' then v_ligne->'parZone' else '{}'::jsonb end;

  v_le_base := nullif(v_par_zone->p_zone->>'le', '')::timestamptz;
  if v_le_base is not null and v_le_base > p_compte_le then
    update public.inventaire_saisies_offline set raison = 'stale' where client_uuid = p_client_uuid;
    return jsonb_build_object(
      'status', 'stale',
      'compteLeEnBase', v_le_base,
      'compteLeSoumis', p_compte_le
    );
  end if;

  v_par_zone := v_par_zone || jsonb_build_object(p_zone, jsonb_build_object(
    'q',  p_stock_reel,
    'le', to_char(p_compte_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  ));

  select coalesce(sum(case when jsonb_typeof(v->'q') = 'number' then (v->>'q')::numeric else 0 end), 0)
    into v_reel
    from jsonb_each(v_par_zone) as e(k, v);

  v_prix  := case when jsonb_typeof(v_ligne->'prixUnit') = 'number' then (v_ligne->>'prixUnit')::numeric else 0 end;
  v_theo  := case when jsonb_typeof(v_ligne->'stockTheo') = 'number' then (v_ligne->>'stockTheo')::numeric else 0 end;
  v_ecart := v_reel - v_theo;

  select jsonb_agg(
           case when elem->>'id' = p_ligne_id
                then elem || jsonb_build_object(
                       'parZone',     v_par_zone,
                       'stockReel',   v_reel,
                       'ecart',       round(v_ecart, 2),
                       'valeur',      round(v_reel * v_prix, 2),
                       'ecartValeur', round(v_ecart * v_prix, 2),
                       'compteLe',    to_char(greatest(p_compte_le, coalesce(nullif(elem->>'compteLe', '')::timestamptz, p_compte_le)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                     )
                else elem
           end
           order by ord
         )
    into v_lignes
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) with ordinality as t(elem, ord);

  select coalesce(round(sum(case when jsonb_typeof(elem->'valeur') = 'number' then (elem->>'valeur')::numeric else 0 end), 2), 0)
    into v_total
    from jsonb_array_elements(v_lignes) as elem;

  update public.inventaires
     set lignes = v_lignes,
         valeur_totale = v_total
   where id = p_inventaire_id
  returning * into v_inv;

  update public.inventaire_saisies_offline
     set applique = true
   where client_uuid = p_client_uuid;

  return jsonb_build_object('status', 'applied', 'inventaire', to_jsonb(v_inv));
end;
$$;

-- ── Ajout, modification, suppression d'une ligne ────────────────────────────
create or replace function public.inventaire_modifier_ligne(p_inventaire_id text, p_ligne_id text, p_operation text, p_valeurs jsonb, p_fait_le timestamptz, p_client_uuid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id  text := (select auth.uid())::text;
  v_val      jsonb := coalesce(p_valeurs, '{}'::jsonb);
  v_inv      public.inventaires;
  v_etab     text;
  v_raison   text;
  v_ligne    jsonb;
  v_cle      text;
  v_avant    text;
  v_zones    jsonb;
  v_n        int;
  v_par      jsonb;
  v_garde    jsonb;
  v_zone     text;
  v_le       timestamptz;
  v_prix     numeric;
  v_theo     numeric;
  v_reel     numeric;
  v_lignes   jsonb;
  v_total    numeric;
  v_fait_txt text;
begin
  if v_user_id is null then
    raise exception 'Non authentifié';
  end if;
  if p_client_uuid is null or p_fait_le is null or coalesce(p_ligne_id, '') = '' then
    raise exception 'client_uuid, fait_le et ligne_id sont requis';
  end if;
  if p_operation is null or p_operation not in ('ajout', 'maj', 'annuler_saisie', 'suppression') then
    raise exception 'Opération inconnue : %', p_operation;
  end if;

  v_fait_txt := to_char(p_fait_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

  -- 0. Geste déjà reçu : rejeu idempotent par client_uuid.
  if exists (select 1 from public.inventaire_modifs_offline m where m.client_uuid = p_client_uuid) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  -- 1 à 4. Inventaire, maison, droit, statut (P0-B-24, étape 3).
  select i.etablissement_id into v_etab from public.inventaires i where i.id = p_inventaire_id;
  if not found then
    v_raison := 'inventaire_absent';
  elsif not coalesce(public.user_can_access_etab(v_etab), false) then
    v_raison := 'hors_maison';
    v_etab := null;
  elsif not coalesce(public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']), false) then
    v_raison := 'droit_absent';
  else
    select * into v_inv from public.inventaires i where i.id = p_inventaire_id for update;
    if v_inv.id is null then
      v_raison := 'inventaire_absent';
      v_etab := null;
    elsif v_inv.statut = 'validé' then
      v_raison := 'inventaire_valide';
    end if;
  end if;

  if v_raison is not null then
    insert into public.inventaire_modifs_offline
      (client_uuid, inventaire_id, ligne_id, operation, valeurs, fait_le, user_id, etablissement_id, applique, raison)
    values
      (p_client_uuid, p_inventaire_id, p_ligne_id, p_operation, v_val, p_fait_le, v_user_id, v_etab, false, v_raison)
    on conflict (client_uuid) do nothing;
    return jsonb_build_object('status', 'not_applied',
      'raison', case when v_raison = 'hors_maison' then 'inventaire_absent' else v_raison end);
  end if;

  insert into public.inventaire_modifs_offline
    (client_uuid, inventaire_id, ligne_id, operation, valeurs, fait_le, user_id, etablissement_id)
  values
    (p_client_uuid, p_inventaire_id, p_ligne_id, p_operation, v_val, p_fait_le, v_user_id, v_inv.etablissement_id)
  on conflict (client_uuid) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate');
  end if;

  select elem into v_ligne
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
   where elem->>'id' = p_ligne_id
   limit 1;

  if p_operation = 'ajout' then
    if v_ligne is not null then
      update public.inventaire_modifs_offline set applique = true where client_uuid = p_client_uuid;
      return jsonb_build_object('status', 'applied', 'raison', 'deja_presente');
    end if;
    v_ligne := v_val || jsonb_build_object('id', p_ligne_id);
  elsif v_ligne is null then
    update public.inventaire_modifs_offline set raison = 'ligne_absente' where client_uuid = p_client_uuid;
    return jsonb_build_object('status', 'not_applied', 'raison', 'ligne_absente');
  elsif p_operation = 'maj' then
    v_avant := case
      when jsonb_typeof(v_ligne->'zones') = 'array' and jsonb_array_length(v_ligne->'zones') > 0 then v_ligne->'zones'->>0
      else nullif(btrim(coalesce(v_ligne->>'zone', '')), '') end;
    for v_cle in select k from jsonb_object_keys(v_val) as t(k) loop
      if v_cle not in ('produit', 'categorie', 'unite', 'prixUnit', 'zone', 'zones') then
        continue;
      end if;
      if jsonb_typeof(v_val->v_cle) = 'null' then
        v_ligne := v_ligne - v_cle;
      else
        v_ligne := v_ligne || jsonb_build_object(v_cle, v_val->v_cle);
      end if;
    end loop;

    -- Zones : règle de zones.js (avecZones). La quantité comptée suit le produit.
    if v_val ? 'zones' or v_val ? 'zone' then
      v_zones := case
        when jsonb_typeof(v_ligne->'zones') = 'array' and jsonb_array_length(v_ligne->'zones') > 0 then v_ligne->'zones'
        when nullif(btrim(coalesce(v_ligne->>'zone', '')), '') is not null then jsonb_build_array(v_ligne->>'zone')
        else '[]'::jsonb end;
      v_n := jsonb_array_length(v_zones);
      v_par := case when jsonb_typeof(v_ligne->'parZone') = 'object' then v_ligne->'parZone' end;
      if v_n <= 1 then
        v_ligne := v_ligne - 'zones';
        if v_n = 1 then
          v_ligne := v_ligne || jsonb_build_object('zone', v_zones->>0);
        else
          v_ligne := v_ligne - 'zone';
        end if;
        if v_par is not null then
          if v_n = 1 and v_par ? (v_zones->>0) then
            v_ligne := v_ligne || jsonb_build_object('stockReel', v_par->(v_zones->>0)->'q');
          end if;
          v_ligne := v_ligne - 'parZone';
        end if;
      else
        v_ligne := v_ligne || jsonb_build_object('zone', v_zones->>0, 'zones', v_zones);
        if v_par is not null then
          select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into v_garde
            from jsonb_each(v_par) as e(k, v) where v_zones ? k;
          if v_garde = '{}'::jsonb then
            v_ligne := (v_ligne - 'parZone') || jsonb_build_object('stockReel', null);
          else
            v_ligne := v_ligne || jsonb_build_object('parZone', v_garde, 'stockReel',
              (select round(sum(case when jsonb_typeof(v->'q') = 'number' then (v->>'q')::numeric else 0 end), 4) from jsonb_each(v_garde) as e(k, v)));
          end if;
        elsif jsonb_typeof(v_ligne->'stockReel') = 'number' then
          v_ligne := v_ligne || jsonb_build_object('parZone', jsonb_build_object(
            case when v_avant is not null and v_zones ? v_avant then v_avant else v_zones->>0 end,
            jsonb_build_object('q', v_ligne->'stockReel', 'le', coalesce(nullif(v_ligne->>'compteLe', ''), v_fait_txt))));
        end if;
      end if;
    end if;
  elsif p_operation = 'annuler_saisie' then
    v_zone := nullif(btrim(coalesce(v_val->>'zone', '')), '');
    if v_zone is not null and jsonb_typeof(v_ligne->'parZone') = 'object' and (v_ligne->'parZone') ? v_zone then
      v_le := nullif(v_ligne->'parZone'->v_zone->>'le', '')::timestamptz;
      if v_le is not null and v_le > p_fait_le then
        update public.inventaire_modifs_offline set raison = 'stale' where client_uuid = p_client_uuid;
        return jsonb_build_object('status', 'stale');
      end if;
      v_par := (v_ligne->'parZone') - v_zone;
      v_ligne := v_ligne || jsonb_build_object(
        'parZone', v_par,
        'stockReel', (select round(sum(case when jsonb_typeof(v->'q') = 'number' then (v->>'q')::numeric end), 4) from jsonb_each(v_par) as e(k, v)),
        'compteLe', v_fait_txt);
    else
      v_le := nullif(v_ligne->>'compteLe', '')::timestamptz;
      if v_le is not null and v_le > p_fait_le then
        update public.inventaire_modifs_offline set raison = 'stale' where client_uuid = p_client_uuid;
        return jsonb_build_object('status', 'stale');
      end if;
      v_ligne := (v_ligne - 'parZone') || jsonb_build_object('stockReel', null, 'compteLe', v_fait_txt);
    end if;
  end if;

  if p_operation = 'suppression' then
    select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb) into v_lignes
      from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) with ordinality as t(elem, ord)
     where elem->>'id' <> p_ligne_id;
  else
    -- Écart et valeur de la ligne, comme recalcInventaire (inventaireLignes.js).
    v_prix := case when jsonb_typeof(v_ligne->'prixUnit') = 'number' then (v_ligne->>'prixUnit')::numeric else 0 end;
    v_theo := case when jsonb_typeof(v_ligne->'stockTheo') = 'number' then (v_ligne->>'stockTheo')::numeric else 0 end;
    if jsonb_typeof(v_ligne->'stockReel') = 'number' then
      v_reel := (v_ligne->>'stockReel')::numeric;
      v_ligne := v_ligne || jsonb_build_object(
        'ecart', round(v_reel - v_theo, 2),
        'valeur', round(v_reel * v_prix, 2),
        'ecartValeur', round((v_reel - v_theo) * v_prix, 2));
    else
      v_ligne := v_ligne || jsonb_build_object('stockReel', null, 'ecart', null, 'valeur', 0, 'ecartValeur', 0);
    end if;

    if p_operation = 'ajout' then
      v_lignes := coalesce(v_inv.lignes, '[]'::jsonb) || jsonb_build_array(v_ligne);
    else
      select jsonb_agg(case when elem->>'id' = p_ligne_id then v_ligne else elem end order by ord) into v_lignes
        from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) with ordinality as t(elem, ord);
    end if;
  end if;

  select coalesce(round(sum(case when jsonb_typeof(elem->'valeur') = 'number' then (elem->>'valeur')::numeric else 0 end), 2), 0)
    into v_total
    from jsonb_array_elements(v_lignes) as elem;

  update public.inventaires
     set lignes = v_lignes,
         valeur_totale = v_total
   where id = p_inventaire_id;

  update public.inventaire_modifs_offline set applique = true where client_uuid = p_client_uuid;

  return jsonb_build_object('status', 'applied');
end;
$$;

revoke all on function public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) from public, anon;
revoke all on function public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid) from public, anon;
revoke all on function public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid) from public, anon;
grant execute on function public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid) to authenticated, service_role;

do $droits$
declare
  v_inv_apres constant text := 'inventaires_delete/DELETE/authenticated/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_gerer(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_gerer))/-;inventaires_insert/INSERT/authenticated/-/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir));inventaires_select/SELECT/authenticated/user_can_access_etab(etablissement_id)/-;inventaires_update/UPDATE/authenticated/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir))/(user_can_access_etab(etablissement_id) AND ( SELECT user_peut_ouvrir(''inventaire''::text, ARRAY[''consultant''::text, ''patron''::text, ''resp_cuisine''::text]) AS user_peut_ouvrir))';
  v_journal_apres constant text := 'T_insert_own/INSERT/public/-/((user_id = (( SELECT auth.uid() AS uid))::text) AND (( SELECT current_user_role() AS current_user_role) <> ''''::text) AND (applique = false) AND (raison IS NULL));T_select_own/SELECT/public/((user_id = (( SELECT auth.uid() AS uid))::text) AND (( SELECT current_user_role() AS current_user_role) <> ''''::text))/-';
  v_t text;
  v_etat text;
  v_f regprocedure;
begin
  select coalesce(string_agg(p.policyname || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname), '')
    into v_etat
    from pg_policies p where p.schemaname = 'public' and p.tablename = 'inventaires';
  if v_etat is distinct from v_inv_apres then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_EFFECTIFS : policies de public.inventaires différentes de l''attendu, transaction annulée.', detail = 'INVENTAIRE_DROITS_EFFECTIFS';
  end if;
  foreach v_t in array array['inventaire_saisies_offline', 'inventaire_modifs_offline'] loop
    select coalesce(string_agg(replace(p.policyname, v_t, 'T') || '/' || p.cmd || '/' || array_to_string(p.roles, ',') || '/' || coalesce(p.qual, '-') || '/' || coalesce(p.with_check, '-'), ';' order by p.policyname), '')
      into v_etat
      from pg_policies p where p.schemaname = 'public' and p.tablename = v_t;
    if v_etat is distinct from v_journal_apres
       or has_table_privilege('anon', 'public.' || v_t, 'SELECT')
       or has_table_privilege('anon', 'public.' || v_t, 'INSERT')
       or has_table_privilege('anon', 'public.' || v_t, 'UPDATE')
       or has_table_privilege('anon', 'public.' || v_t, 'DELETE') then
      raise exception using errcode = 'P0001', message = format('INVENTAIRE_DROITS_EFFECTIFS : policies ou droits de public.%s différents de l''attendu, transaction annulée.', v_t), detail = 'INVENTAIRE_DROITS_EFFECTIFS';
    end if;
  end loop;
  if (select string_agg(md5(replace(p.prosrc, chr(13), '')), ',' order by p.proname) from pg_proc p
       where p.oid in ('public.inventaire_modifier_ligne(text,text,text,jsonb,timestamp with time zone,uuid)'::regprocedure,
                       'public.inventaire_saisir_stock(text,text,numeric,timestamp with time zone,uuid)'::regprocedure,
                       'public.inventaire_saisir_stock_zone(text,text,text,numeric,timestamp with time zone,uuid)'::regprocedure)) is distinct from 'f917fa6bc1c3a9b8d83ad08d17e6c6b2,96487f602e10c514a184db0ea208ae0d,2998e4e1320c337a06e130746ebdd2dd' then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_EFFECTIFS : corps des RPC différent de l''attendu, transaction annulée.', detail = 'INVENTAIRE_DROITS_EFFECTIFS';
  end if;
  foreach v_f in array array['public.inventaire_modifier_ligne(text,text,text,jsonb,timestamp with time zone,uuid)'::regprocedure,
                             'public.inventaire_saisir_stock(text,text,numeric,timestamp with time zone,uuid)'::regprocedure,
                             'public.inventaire_saisir_stock_zone(text,text,text,numeric,timestamp with time zone,uuid)'::regprocedure] loop
    if not (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = v_f)
       or not has_function_privilege('authenticated', v_f, 'EXECUTE')
       or has_function_privilege('anon', v_f, 'EXECUTE')
       or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where p.oid = v_f and a.grantee = 0) then
      raise exception using errcode = 'P0001', message = format('INVENTAIRE_DROITS_EFFECTIFS : %s n''est pas en SECURITY DEFINER au search_path vide, ou ses droits d''exécution diffèrent, transaction annulée.', v_f), detail = 'INVENTAIRE_DROITS_EFFECTIFS';
    end if;
  end loop;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.inventaires'::regclass and t.tgname = 'inventaires_garde' and t.tgenabled = 'O')
     or (select p.prosecdef from pg_proc p where p.oid = 'public.inventaires_garde()'::regprocedure)
     or has_function_privilege('authenticated', 'public.inventaires_garde()', 'EXECUTE')
     or has_function_privilege('anon', 'public.inventaires_garde()', 'EXECUTE')
     or not has_table_privilege('authenticated', 'public.inventaires', 'SELECT')
     or not has_table_privilege('authenticated', 'public.inventaires', 'INSERT')
     or not has_table_privilege('authenticated', 'public.inventaires', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.inventaires', 'DELETE')
     or has_table_privilege('anon', 'public.inventaires', 'SELECT')
     or has_table_privilege('anon', 'public.inventaires', 'INSERT')
     or has_table_privilege('anon', 'public.inventaires', 'UPDATE')
     or has_table_privilege('anon', 'public.inventaires', 'DELETE') then
    raise exception using errcode = 'P0001', message = 'INVENTAIRE_DROITS_EFFECTIFS : déclencheur ou droits de public.inventaires différents de l''attendu, transaction annulée.', detail = 'INVENTAIRE_DROITS_EFFECTIFS';
  end if;
end
$droits$;

commit;
