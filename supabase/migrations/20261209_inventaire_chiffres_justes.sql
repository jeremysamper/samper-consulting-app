-- ============================================================================
-- Inventaire, lot A « Des chiffres justes » : les trois fonctions de comptage
-- (09.12.2026)
-- ============================================================================
-- Source : docs/AUDIT-INVENTAIRE-2026-12-09.md (sections 3, 4 et 7) et
-- docs/BRIEF-INVENTAIRE-LOT-A-2026-12-09.md, partie 1.
--
-- Trois fonctions remplacées en place : mêmes noms, mêmes arguments, mêmes
-- droits (authenticated), security invoker. Aucune table, aucune colonne,
-- aucune donnée touchée. Textes de départ : ceux de la production, relus le
-- 09.12.2026 (md5 de prosrc dans la garde ci-dessous).
--
--   A6. inventaire_saisir_stock et inventaire_saisir_stock_zone refusent un
--       inventaire validé : {status: not_applied, raison: inventaire_valide}.
--       La saisie refusée reste au journal, non appliquée, comme une saisie
--       périmée. Rien n'est écrit dans inventaires.
--   A1. La première quantité appliquée d'un inventaire sans aucune ligne
--       comptée pose la date au jour du comptage (Europe/Zurich), si
--       l'inventaire a été créé un jour d'avant. La réponse rend alors
--       datePosee. Une horloge d'appareil fausse (comptage daté du jour de la
--       création ou d'avant, ou de plus d'un jour dans le futur) ne pose rien.
--   A2. inventaire_modifier_ligne, opération maj : une unité qui change dans
--       la même famille (kg et g ; L, l et ml) convertit les quantités, et le
--       prix s'il n'est pas donné ; dans une autre famille, le prix non donné
--       passe à 0 et les quantités restent. pcs et pce, L et l, sont deux
--       écritures de la même unité : rien d'autre que le nom ne change.
--
-- Toutes les réponses portent regles = 2 : le front sait que la base qui
-- répond applique ces règles. Les statuts d'avant gardent leur nom et leur
-- sens ; le front en ligne ignore les clés en plus (regles, datePosee, ligne).
--
-- Rejouable : la garde accepte l'état de départ et l'état d'arrivée, et
-- refuse tout autre corps (un correctif posé entre-temps n'est pas écrasé en
-- silence). À appliquer en une transaction (apply_migration ou éditeur SQL :
-- un seul envoi).
-- Essai : supabase/essais/20261209_inventaire_chiffres_justes.sql.
-- Retour arrière : 20261209_inventaire_chiffres_justes.rollback.sql.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Garde d'état : chaque fonction porte le corps relevé en production le
--    09.12.2026 (avant) ou celui de cette migration (apres). Empreinte : md5
--    de prosrc sans retour chariot.
-- ----------------------------------------------------------------------------
do $garde$
declare
  r     record;
  v_md5 text;
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('inventaire_saisir_stock', 'inventaire_saisir_stock_zone', 'inventaire_modifier_ligne')) <> 3 then
    raise exception 'REFUS : il faut exactement une signature par fonction inventaire_* (trois en tout)';
  end if;
  for r in
    select * from (values
      ('public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid)',
       '9573a63565bd6153fb418bc91651b4b6', '17aaf145d887bd06ff42e02c96383bb0'),
      ('public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid)',
       '88ffa0c9074abe154fea4a5ab40cd5c0', '5626c288120f721a8b5d2360fd2ff025'),
      ('public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid)',
       '99507e992efb6a8d7e660263ffd19a66', '25419d128152c33f50f612dc4ec6e78c')
    ) as t(signature, avant, apres)
  loop
    if to_regprocedure(r.signature) is null then
      raise exception 'REFUS : % est absente', r.signature;
    end if;
    select md5(replace(p.prosrc, E'\r', '')) into v_md5
      from pg_proc p where p.oid = to_regprocedure(r.signature);
    if v_md5 is null or v_md5 not in (r.avant, r.apres) then
      raise exception 'REFUS : % porte un corps inconnu (md5 %). Relire la fonction en base avant d''appliquer.',
        r.signature, coalesce(v_md5, 'nul');
    end if;
  end loop;
end $garde$;

-- ----------------------------------------------------------------------------
-- 1. inventaire_saisir_stock : quantité d'un produit
-- ----------------------------------------------------------------------------
create or replace function public.inventaire_saisir_stock(
  p_inventaire_id text,
  p_ligne_id      text,
  p_stock_reel    numeric,
  p_compte_le     timestamptz,
  p_client_uuid   uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id     text := auth.uid()::text;
  v_inv         inventaires;
  v_ligne       jsonb;
  v_compte_base timestamptz;
  v_lignes      jsonb;
  v_prix        numeric;
  v_theo        numeric;
  v_ecart       numeric;
  v_total       numeric;
  v_jour        date;
  v_date_posee  date;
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

  -- FOR UPDATE : deux comptages simultanés du même inventaire ne s'écrasent pas.
  select * into v_inv from inventaires where id = p_inventaire_id for update;

  if v_inv.id is null then
    return jsonb_build_object('status', 'not_applied', 'raison', 'inventaire_absent', 'regles', 2);
  end if;

  insert into inventaire_saisies_offline
    (client_uuid, inventaire_id, ligne_id, stock_reel, compte_le, user_id, etablissement_id)
  values
    (p_client_uuid, p_inventaire_id, p_ligne_id, p_stock_reel, p_compte_le,
     v_user_id, v_inv.etablissement_id)
  on conflict (client_uuid) do nothing;

  if not found then
    return jsonb_build_object('status', 'duplicate', 'regles', 2);
  end if;

  -- A6 : un inventaire validé ne reçoit plus de quantité. La saisie reste au
  -- journal, non appliquée, comme une saisie périmée ou une ligne absente.
  if v_inv.statut = 'validé' then
    return jsonb_build_object('status', 'not_applied', 'raison', 'inventaire_valide', 'regles', 2);
  end if;

  select elem into v_ligne
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
   where elem->>'id' = p_ligne_id
   limit 1;

  if v_ligne is null then
    return jsonb_build_object('status', 'not_applied', 'raison', 'ligne_absente', 'regles', 2);
  end if;

  v_compte_base := nullif(v_ligne->>'compteLe', '')::timestamptz;
  if v_compte_base is not null and v_compte_base > p_compte_le then
    return jsonb_build_object(
      'status', 'stale',
      'compteLeEnBase', v_compte_base,
      'compteLeSoumis', p_compte_le,
      'regles', 2
    );
  end if;

  -- A1 : première quantité d'un inventaire sans aucune ligne comptée, créé un
  -- jour d'avant : la date devient le jour du comptage (Europe/Zurich). Un
  -- comptage daté du jour de la création ou d'avant, ou de plus d'un jour
  -- dans le futur, ne pose rien (horloge de l'appareil).
  v_jour := (p_compte_le at time zone 'Europe/Zurich')::date;
  if v_inv.created_at is not null
     and v_jour > (v_inv.created_at at time zone 'Europe/Zurich')::date
     and p_compte_le <= now() + interval '1 day'
     and v_inv.date is distinct from v_jour
     and not exists (
           select 1
             from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
            where coalesce(elem->>'stockReel', '') <> '') then
    v_date_posee := v_jour;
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

  update inventaires
     set lignes = v_lignes,
         valeur_totale = v_total,
         "date" = coalesce(v_date_posee, inventaires."date")
   where id = p_inventaire_id
  returning * into v_inv;

  update inventaire_saisies_offline
     set applique = true
   where client_uuid = p_client_uuid;

  return jsonb_build_object('status', 'applied', 'inventaire', to_jsonb(v_inv), 'regles', 2)
         || case when v_date_posee is null then '{}'::jsonb
                 else jsonb_build_object('datePosee', to_char(v_date_posee, 'YYYY-MM-DD')) end;
end;
$$;

revoke all on function public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) from public;
revoke execute on function public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) from anon;
grant execute on function public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. inventaire_saisir_stock_zone : quantité d'une zone d'un produit
-- ----------------------------------------------------------------------------
create or replace function public.inventaire_saisir_stock_zone(
  p_inventaire_id text,
  p_ligne_id      text,
  p_zone          text,
  p_stock_reel    numeric,
  p_compte_le     timestamptz,
  p_client_uuid   uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id    text := auth.uid()::text;
  v_inv        inventaires;
  v_ligne      jsonb;
  v_par_zone   jsonb;
  v_le_base    timestamptz;
  v_reel       numeric;
  v_lignes     jsonb;
  v_prix       numeric;
  v_theo       numeric;
  v_ecart      numeric;
  v_total      numeric;
  v_jour       date;
  v_date_posee date;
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

  select * into v_inv from inventaires where id = p_inventaire_id for update;

  if v_inv.id is null then
    return jsonb_build_object('status', 'not_applied', 'raison', 'inventaire_absent', 'regles', 2);
  end if;

  insert into inventaire_saisies_offline
    (client_uuid, inventaire_id, ligne_id, stock_reel, compte_le, user_id, etablissement_id, zone)
  values
    (p_client_uuid, p_inventaire_id, p_ligne_id, p_stock_reel, p_compte_le,
     v_user_id, v_inv.etablissement_id, p_zone)
  on conflict (client_uuid) do nothing;

  if not found then
    return jsonb_build_object('status', 'duplicate', 'regles', 2);
  end if;

  -- A6 : un inventaire validé ne reçoit plus de quantité (voir inventaire_saisir_stock).
  if v_inv.statut = 'validé' then
    return jsonb_build_object('status', 'not_applied', 'raison', 'inventaire_valide', 'regles', 2);
  end if;

  select elem into v_ligne
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
   where elem->>'id' = p_ligne_id
   limit 1;

  if v_ligne is null then
    return jsonb_build_object('status', 'not_applied', 'raison', 'ligne_absente', 'regles', 2);
  end if;

  v_par_zone := case when jsonb_typeof(v_ligne->'parZone') = 'object' then v_ligne->'parZone' else '{}'::jsonb end;

  v_le_base := nullif(v_par_zone->p_zone->>'le', '')::timestamptz;
  if v_le_base is not null and v_le_base > p_compte_le then
    return jsonb_build_object(
      'status', 'stale',
      'compteLeEnBase', v_le_base,
      'compteLeSoumis', p_compte_le,
      'regles', 2
    );
  end if;

  -- A1 : même règle de date que inventaire_saisir_stock.
  v_jour := (p_compte_le at time zone 'Europe/Zurich')::date;
  if v_inv.created_at is not null
     and v_jour > (v_inv.created_at at time zone 'Europe/Zurich')::date
     and p_compte_le <= now() + interval '1 day'
     and v_inv.date is distinct from v_jour
     and not exists (
           select 1
             from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
            where coalesce(elem->>'stockReel', '') <> '') then
    v_date_posee := v_jour;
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

  update inventaires
     set lignes = v_lignes,
         valeur_totale = v_total,
         "date" = coalesce(v_date_posee, inventaires."date")
   where id = p_inventaire_id
  returning * into v_inv;

  update inventaire_saisies_offline
     set applique = true
   where client_uuid = p_client_uuid;

  return jsonb_build_object('status', 'applied', 'inventaire', to_jsonb(v_inv), 'regles', 2)
         || case when v_date_posee is null then '{}'::jsonb
                 else jsonb_build_object('datePosee', to_char(v_date_posee, 'YYYY-MM-DD')) end;
end;
$$;

revoke all on function public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid) from public;
revoke execute on function public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid) from anon;
grant execute on function public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. inventaire_modifier_ligne : ajout, maj, annulation d'une saisie, suppression
-- ----------------------------------------------------------------------------
create or replace function public.inventaire_modifier_ligne(
  p_inventaire_id text,
  p_ligne_id      text,
  p_operation     text,
  p_valeurs       jsonb,
  p_fait_le       timestamptz,
  p_client_uuid   uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id     text := auth.uid()::text;
  v_val         jsonb := coalesce(p_valeurs, '{}'::jsonb);
  v_inv         inventaires;
  v_ligne       jsonb;
  v_cle         text;
  v_avant       text;
  v_zones       jsonb;
  v_n           int;
  v_par         jsonb;
  v_garde       jsonb;
  v_zone        text;
  v_le          timestamptz;
  v_prix        numeric;
  v_theo        numeric;
  v_reel        numeric;
  v_lignes      jsonb;
  v_total       numeric;
  v_fait_txt    text;
  v_unite_avant text;
  v_unite_apres text;
  v_fq          numeric;
  v_fp          numeric;
  v_conv        jsonb;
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

  select * into v_inv from inventaires where id = p_inventaire_id for update;
  if v_inv.id is null then
    return jsonb_build_object('status', 'not_applied', 'raison', 'inventaire_absent', 'regles', 2);
  end if;
  if v_inv.statut = 'validé' then
    return jsonb_build_object('status', 'not_applied', 'raison', 'inventaire_valide', 'regles', 2);
  end if;

  insert into inventaire_modifs_offline
    (client_uuid, inventaire_id, ligne_id, operation, valeurs, fait_le, user_id, etablissement_id)
  values
    (p_client_uuid, p_inventaire_id, p_ligne_id, p_operation, v_val, p_fait_le, v_user_id, v_inv.etablissement_id)
  on conflict (client_uuid) do nothing;
  if not found then
    return jsonb_build_object('status', 'duplicate', 'regles', 2);
  end if;

  select elem into v_ligne
    from jsonb_array_elements(coalesce(v_inv.lignes, '[]'::jsonb)) as elem
   where elem->>'id' = p_ligne_id
   limit 1;

  if p_operation = 'ajout' then
    if v_ligne is not null then
      update inventaire_modifs_offline set applique = true where client_uuid = p_client_uuid;
      return jsonb_build_object('status', 'applied', 'raison', 'deja_presente', 'regles', 2);
    end if;
    v_ligne := v_val || jsonb_build_object('id', p_ligne_id);
  elsif v_ligne is null then
    return jsonb_build_object('status', 'not_applied', 'raison', 'ligne_absente', 'regles', 2);
  elsif p_operation = 'maj' then
    v_avant := case
      when jsonb_typeof(v_ligne->'zones') = 'array' and jsonb_array_length(v_ligne->'zones') > 0 then v_ligne->'zones'->>0
      else nullif(btrim(coalesce(v_ligne->>'zone', '')), '') end;
    v_unite_avant := nullif(v_ligne->>'unite', '');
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

    -- A2 : l'unité change. Familles : masse (kg, g), volume (L, l, ml), pièce
    -- (pcs, pce) ; toute autre unité est seule dans la sienne. base : taille
    -- de l'unité dans la plus petite de sa famille.
    v_unite_apres := nullif(v_ligne->>'unite', '');
    if v_unite_avant is not null and v_unite_apres is not null and v_unite_apres <> v_unite_avant then
      with familles(unite, famille, base) as (values
        ('kg',  'masse',  1000::numeric),
        ('g',   'masse',  1),
        ('L',   'volume', 1000),
        ('l',   'volume', 1000),
        ('ml',  'volume', 1),
        ('pcs', 'piece',  1),
        ('pce', 'piece',  1))
      select a.base / b.base, b.base / a.base
        into v_fq, v_fp
        from familles a
        join familles b on b.famille = a.famille
       where a.unite = v_unite_avant
         and b.unite = v_unite_apres;

      if v_fq is null then
        -- Autre famille : aucune conversion n'existe. Sans prix donné, le prix
        -- passe à 0 (jamais de valeur fausse) ; les quantités restent.
        if not (v_val ? 'prixUnit') then
          v_ligne := v_ligne || jsonb_build_object('prixUnit', 0);
        end if;
      elsif v_fq <> 1 then
        -- Même famille : les quantités sont converties (fois v_fq), et le prix
        -- s'il n'est pas donné (fois v_fp). 12 décimales : la valeur de la
        -- ligne ne bouge pas d'un centime. v_fq = 1 (L et l, pcs et pce) :
        -- seul le nom de l'unité change.
        foreach v_cle in array array['stockReel', 'stockTheo', 'precedent'] loop
          if jsonb_typeof(v_ligne->v_cle) = 'number' then
            v_ligne := v_ligne || jsonb_build_object(v_cle, trim_scale(round((v_ligne->>v_cle)::numeric * v_fq, 12)));
          end if;
        end loop;
        if jsonb_typeof(v_ligne->'parZone') = 'object' then
          select coalesce(jsonb_object_agg(k, case when jsonb_typeof(v->'q') = 'number'
                   then v || jsonb_build_object('q', trim_scale(round((v->>'q')::numeric * v_fq, 12)))
                   else v end), '{}'::jsonb)
            into v_conv
            from jsonb_each(v_ligne->'parZone') as e(k, v);
          v_ligne := v_ligne || jsonb_build_object('parZone', v_conv);
        end if;
        if jsonb_typeof(v_ligne->'precedentParZone') = 'object' then
          select coalesce(jsonb_object_agg(k, case when jsonb_typeof(v) = 'number'
                   then to_jsonb(trim_scale(round((v #>> '{}')::numeric * v_fq, 12)))
                   else v end), '{}'::jsonb)
            into v_conv
            from jsonb_each(v_ligne->'precedentParZone') as e(k, v);
          v_ligne := v_ligne || jsonb_build_object('precedentParZone', v_conv);
        end if;
        if not (v_val ? 'prixUnit') and jsonb_typeof(v_ligne->'prixUnit') = 'number' then
          v_ligne := v_ligne || jsonb_build_object('prixUnit', trim_scale(round((v_ligne->>'prixUnit')::numeric * v_fp, 12)));
        end if;
      end if;
    end if;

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
        return jsonb_build_object('status', 'stale', 'regles', 2);
      end if;
      v_par := (v_ligne->'parZone') - v_zone;
      v_ligne := v_ligne || jsonb_build_object(
        'parZone', v_par,
        'stockReel', (select round(sum(case when jsonb_typeof(v->'q') = 'number' then (v->>'q')::numeric end), 4) from jsonb_each(v_par) as e(k, v)),
        'compteLe', v_fait_txt);
    else
      v_le := nullif(v_ligne->>'compteLe', '')::timestamptz;
      if v_le is not null and v_le > p_fait_le then
        return jsonb_build_object('status', 'stale', 'regles', 2);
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

  update inventaires
     set lignes = v_lignes,
         valeur_totale = v_total
   where id = p_inventaire_id;

  update inventaire_modifs_offline set applique = true where client_uuid = p_client_uuid;

  -- ligne : la ligne telle qu'elle vient d'être écrite (absente d'une suppression).
  return jsonb_build_object('status', 'applied', 'regles', 2)
         || case when p_operation = 'suppression' then '{}'::jsonb
                 else jsonb_build_object('ligne', v_ligne) end;
end;
$$;

revoke all on function public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid) from public;
revoke execute on function public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid) from anon;
grant execute on function public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid) to authenticated;
