-- ═════════════════════════════════════════════════════════════════════════════
-- Réservation d'une table en ligne : ouvertures exceptionnelles (24.12.2026)
-- ─────────────────────────────────────────────────────────────────────────────
-- Demande de Jérémy : ouvrir en ligne une date que la semaine ferme (jour
-- entier, midi ou soir), avec ses heures et ses couverts. Les fermetures datées
-- existent déjà (jours_fermes, services_fermes) et ne changent pas.
--
--   • ouvertures_exceptionnelles : par date, puis par service,
--     { "2026-12-28": { "soir": { "de": "18:00", "a": "22:00", "couverts": 80 } } }.
--     couverts null ou absent : le nombre habituel de ce jour.
--   • resa_ouverture_en_ligne() : lit une ouverture, ou null si elle manque ou
--     n'est pas valide. Interne, aucun accès anon ni authenticated.
--   • resa_reserver_en_ligne() et table_en_ligne_plan() : pour sa date et son
--     service, l'ouverture l'emporte sur les heures de la semaine et sur les
--     fermetures. Même signature, mêmes droits ; rien d'autre ne change.
--
-- Additive et rejouable. Colonne vide : comportement d'avant, à l'identique. Le
-- front et la fonction spa-mailer déjà servis ignorent la colonne.
-- Ordre : cette migration, puis spa-mailer, puis le front.
-- Inverse : 20261224_resa_ouvertures_exceptionnelles.rollback.sql.
-- ═════════════════════════════════════════════════════════════════════════════
begin;

set local lock_timeout = '3s';

alter table public.reservation_en_ligne_parametres
  add column if not exists ouvertures_exceptionnelles jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'resa_en_ligne_ouvertures'
                    and conrelid = 'public.reservation_en_ligne_parametres'::regclass) then
    alter table public.reservation_en_ligne_parametres
      add constraint resa_en_ligne_ouvertures check (jsonb_typeof(ouvertures_exceptionnelles) = 'object');
  end if;
end $$;

comment on column public.reservation_en_ligne_parametres.ouvertures_exceptionnelles is
  'Services ouverts en ligne par exception, par date : { "2026-12-28": { "soir": { "de": "18:00", "a": "22:00", "couverts": 80 } } }. L''emporte sur horaires, jours_fermes et services_fermes.';

-- Même règle que ouvertureLe (supabase/functions/spa-mailer/joursEnLigne.js).
create or replace function public.resa_ouverture_en_ligne(
  p_ouvertures jsonb,
  p_date       date,
  p_service    text
)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
           'de', x.o ->> 'de',
           'a', x.o ->> 'a',
           'couverts', case when jsonb_typeof(x.o -> 'couverts') = 'number'
                             and (x.o ->> 'couverts') ~ '^[1-9][0-9]{0,5}$'
                            then (x.o ->> 'couverts')::int end)
    from (select p_ouvertures -> to_char(p_date, 'YYYY-MM-DD') -> p_service as o) x
   where jsonb_typeof(x.o) = 'object'
     and x.o ->> 'de' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     and x.o ->> 'a' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     and x.o ->> 'de' <= x.o ->> 'a'
$$;

revoke all on function public.resa_ouverture_en_ligne(jsonb, date, text) from public, anon, authenticated;
grant execute on function public.resa_ouverture_en_ligne(jsonb, date, text) to service_role;

comment on function public.resa_ouverture_en_ligne(jsonb, date, text) is
  'Ouverture exceptionnelle d''un service à une date { de, a, couverts }, ou null. Interne à la réservation en ligne.';

-- Corps de 20261122_reservation_choix_table.sql, avec l'ouverture exceptionnelle.
create or replace function public.resa_reserver_en_ligne(
  p_etab       text,
  p_date       date,
  p_service    text,
  p_heure      time,
  p_couverts   integer,
  p_nom        text,
  p_telephone  text,
  p_email      text,
  p_message    text,
  p_table      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_params    public.reservation_en_ligne_parametres%rowtype;
  v_plage     jsonb;
  v_ouverture jsonb;
  v_min       integer;
  v_de        integer;
  v_a         integer;
  v_service   integer;
  v_creneau   integer;
  v_bloc      integer;
  v_cle       text;
  v_limite    integer;
  v_demi      integer;
  v_jour      text;
  v_capacite  integer;
  v_statut    text;
  v_res       text;
  v_table     text := nullif(btrim(coalesce(p_table, '')), '');
  v_table_nom text;
begin
  perform pg_advisory_xact_lock(hashtext('resa-en-ligne:' || p_etab || ':' || p_date::text));

  select * into v_params from public.reservation_en_ligne_parametres
   where etablissement_id = p_etab and en_ligne_actif;
  if not found then return jsonb_build_object('erreur', 'ferme'); end if;

  -- Une ouverture exceptionnelle de ce service l'emporte sur les fermetures et
  -- sur les heures de la semaine.
  v_ouverture := public.resa_ouverture_en_ligne(v_params.ouvertures_exceptionnelles, p_date, p_service);
  if v_ouverture is null then
    if p_date = any(v_params.jours_fermes) then return jsonb_build_object('erreur', 'jour_ferme'); end if;
    -- Fermeture d'un seul service ce jour-là (soir privatisé, midi fermé...).
    if coalesce(v_params.services_fermes -> p_date::text, '[]'::jsonb) ? p_service then
      return jsonb_build_object('erreur', 'service_ferme');
    end if;
  end if;
  if p_couverts is null or p_couverts < 1 or p_couverts > v_params.max_couverts then
    return jsonb_build_object('erreur', 'couverts');
  end if;

  v_plage := coalesce(v_ouverture, v_params.horaires -> extract(isodow from p_date)::int::text -> p_service);
  if v_plage is null or coalesce(v_plage->>'de', '') = '' or coalesce(v_plage->>'a', '') = '' then
    return jsonb_build_object('erreur', 'horaire');
  end if;
  v_min := extract(hour from p_heure)::int * 60 + extract(minute from p_heure)::int;
  v_de  := split_part(v_plage->>'de', ':', 1)::int * 60 + split_part(v_plage->>'de', ':', 2)::int;
  v_a   := split_part(v_plage->>'a', ':', 1)::int * 60 + split_part(v_plage->>'a', ':', 2)::int;
  if v_min < v_de or v_min > v_a then return jsonb_build_object('erreur', 'horaire'); end if;

  -- Plafond du service : celui de l'ouverture exceptionnelle, sinon le réglage
  -- propre à ce jour de la semaine, sinon le défaut.
  v_jour := extract(isodow from p_date)::int::text;
  v_capacite := coalesce(
    (v_ouverture ->> 'couverts')::int,
    case when jsonb_typeof(v_params.capacite_jours -> v_jour -> p_service) = 'number'
         then (v_params.capacite_jours -> v_jour ->> p_service)::int end,
    v_params.capacite_service);

  select coalesce(sum(nb_couverts), 0) into v_service from public.reservations
   where etablissement_id = p_etab and date_service = p_date and service = p_service
     and statut not in ('annule', 'no_show');
  if v_service + p_couverts > v_capacite then
    return jsonb_build_object('erreur', 'complet');
  end if;

  if v_params.capacite_creneau is not null then
    select coalesce(sum(nb_couverts), 0) into v_creneau from public.reservations
     where etablissement_id = p_etab and date_service = p_date and service = p_service
       and heure_arrivee = p_heure and statut not in ('annule', 'no_show');
    if v_creneau + p_couverts > v_params.capacite_creneau then
      return jsonb_build_object('erreur', 'creneau_pris');
    end if;
  end if;

  -- Rythme : plafond de la demi-heure d'arrivée (réglage propre, sinon défaut).
  v_bloc := (v_min / 30) * 30;
  v_cle := lpad((v_bloc / 60)::text, 2, '0') || ':' || lpad((v_bloc % 60)::text, 2, '0');
  v_limite := coalesce(
    case when jsonb_typeof(v_params.rythme -> p_service -> v_cle) = 'number'
         then (v_params.rythme -> p_service ->> v_cle)::int end,
    v_params.capacite_demi_heure);
  if v_limite is not null then
    select coalesce(sum(nb_couverts), 0) into v_demi from public.reservations
     where etablissement_id = p_etab and date_service = p_date and service = p_service
       and statut not in ('annule', 'no_show')
       and (extract(hour from heure_arrivee)::int * 60 + extract(minute from heure_arrivee)::int) / 30 * 30 = v_bloc;
    if v_demi + p_couverts > v_limite then
      return jsonb_build_object('erreur', 'demi_heure');
    end if;
  end if;

  -- Table souhaitée : revérifiée ici, sous le verrou, avec la même règle que
  -- le plan montré au visiteur. Prise entre-temps, trop petite, salle fermée
  -- au choix ou choix désactivé : le visiteur choisit une autre table.
  if v_table is not null then
    if not v_params.choix_table
       or not exists (
         select 1 from public.resa_tables_libres_en_ligne(
           p_etab, p_date, p_service, p_heure, p_couverts, v_params.salles_choix_table) x
          where x = v_table) then
      return jsonb_build_object('erreur', 'table_prise');
    end if;
    select nom into v_table_nom from public.salle_tables where id = v_table;
  end if;

  v_statut := case when v_params.mode = 'auto' then 'confirme' else 'demande' end;

  insert into public.reservations
    (etablissement_id, date_service, service, heure_arrivee, nb_couverts, nom, telephone, email,
     notes_libres, statut, origine, table_demandee_id)
  values
    (p_etab, p_date, p_service, p_heure, p_couverts, btrim(p_nom), nullif(btrim(coalesce(p_telephone, '')), ''),
     nullif(lower(btrim(coalesce(p_email, ''))), ''), nullif(btrim(coalesce(p_message, '')), ''), v_statut, 'en_ligne',
     v_table)
  returning id into v_res;

  if v_table is not null then
    insert into public.reservation_tables (reservation_id, table_id) values (v_res, v_table);
    return jsonb_build_object('reservation_id', v_res, 'statut', v_statut, 'table_nom', v_table_nom);
  end if;
  return jsonb_build_object('reservation_id', v_res, 'statut', v_statut);
end $$;

-- Corps de 20261122_table_en_ligne_reperes.sql, avec l'ouverture exceptionnelle.
create or replace function public.table_en_ligne_plan(
  p_adresse   text,
  p_jour      date,
  p_heure     time,
  p_personnes integer,
  p_service   text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_p        public.reservation_en_ligne_parametres%rowtype;
  v_auj      date := (now() at time zone 'Europe/Zurich')::date;
  v_mnt      integer := extract(hour from (now() at time zone 'Europe/Zurich'))::int * 60
                        + extract(minute from (now() at time zone 'Europe/Zurich'))::int;
  v_iso      text;
  v_min      integer;
  v_plage    jsonb;
  v_ouverture jsonb;
  v_ferme    boolean;
  v_service  text;
  v_s        text;
  v_libres   text[];
  v_demandees text[];
  v_salles   jsonb;
begin
  if p_adresse is null or p_jour is null or p_heure is null or p_personnes is null then
    return jsonb_build_object('ouvert', false, 'raison', 'parametres');
  end if;

  select * into v_p from public.reservation_en_ligne_parametres
   where slug = lower(btrim(p_adresse)) and en_ligne_actif;
  if not found or not v_p.choix_table or coalesce(cardinality(v_p.salles_choix_table), 0) = 0 then
    return jsonb_build_object('ouvert', false, 'raison', 'ferme');
  end if;

  if p_personnes < 1 or p_personnes > v_p.max_couverts then
    return jsonb_build_object('ouvert', false, 'raison', 'couverts');
  end if;
  if p_jour < v_auj or p_jour > v_auj + v_p.horizon_jours then
    return jsonb_build_object('ouvert', false, 'raison', 'jour');
  end if;
  v_ferme := p_jour = any(v_p.jours_fermes);

  -- Service : celui demandé s'il ouvre à cette heure, sinon le premier dont
  -- la fenêtre d'arrivée du jour contient l'heure.
  v_iso := extract(isodow from p_jour)::int::text;
  v_min := extract(hour from p_heure)::int * 60 + extract(minute from p_heure)::int;
  foreach v_s in array (case when p_service in ('midi', 'soir', 'brunch')
                             then array[p_service] else array['midi', 'soir', 'brunch'] end) loop
    -- Une ouverture exceptionnelle remplace les heures de la semaine ; un jour
    -- fermé ne s'ouvre que par elle.
    v_ouverture := public.resa_ouverture_en_ligne(v_p.ouvertures_exceptionnelles, p_jour, v_s);
    v_plage := case when v_ouverture is not null then v_ouverture
                    when v_ferme then null
                    else v_p.horaires -> v_iso -> v_s end;
    if v_plage is not null
       and coalesce(v_plage->>'de', '') ~ '^\d{2}:\d{2}$'
       and coalesce(v_plage->>'a', '') ~ '^\d{2}:\d{2}$'
       and v_min >= split_part(v_plage->>'de', ':', 1)::int * 60 + split_part(v_plage->>'de', ':', 2)::int
       and v_min <= split_part(v_plage->>'a', ':', 1)::int * 60 + split_part(v_plage->>'a', ':', 2)::int then
      -- Heure sur la grille des heures proposées (pas_minutes depuis le début
      -- du service) : la fonction ne répond que pour une heure offerte.
      if (v_min - (split_part(v_plage->>'de', ':', 1)::int * 60 + split_part(v_plage->>'de', ':', 2)::int))
         % greatest(coalesce(v_p.pas_minutes, 15), 1) = 0 then
        v_service := v_s;
        exit;
      end if;
    end if;
  end loop;
  if v_service is null then
    return jsonb_build_object('ouvert', false, 'raison', case when v_ferme then 'jour' else 'horaire' end);
  end if;
  if v_ouverture is null and coalesce(v_p.services_fermes -> p_jour::text, '[]'::jsonb) ? v_service then
    return jsonb_build_object('ouvert', false, 'raison', 'jour');
  end if;
  -- Délai minimal, comme les heures proposées (creneauxTable de spa-mailer).
  if p_jour = v_auj and v_min < v_mnt + coalesce(v_p.delai_min_heures, 0) * 60 then
    return jsonb_build_object('ouvert', false, 'raison', 'horaire');
  end if;

  v_libres := array(
    select public.resa_tables_libres_en_ligne(
      v_p.etablissement_id, p_jour, v_service, p_heure, p_personnes, v_p.salles_choix_table));

  -- Tables les plus demandées : réservations passées des 90 derniers jours
  -- (annulées et no-shows exclus), rangées parmi les tables des salles
  -- ouvertes au choix.
  v_demandees := array(
    with comptes as (
      select t.id, count(r.id) as n
        from public.salle_tables t
        left join public.reservation_tables l on l.table_id = t.id
        left join public.reservations r
          on r.id = l.reservation_id
         and r.etablissement_id = v_p.etablissement_id
         and r.date_service >= v_auj - 90 and r.date_service < v_auj
         and r.statut not in ('annule', 'no_show')
       where t.etablissement_id = v_p.etablissement_id and t.actif
         and t.salle_id = any(v_p.salles_choix_table)
       group by t.id
    ), rangs as (
      select id, n, rank() over (order by n desc) as rg, count(*) over () as total
        from comptes
    )
    select id from rangs where n >= 3 and rg <= ceil(total * 0.15));

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'nom', s.nom,
           'tables', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id',       case when t.id = any(v_libres) then t.id end,
                      'nom',      case when t.id = any(v_libres) then t.nom end,
                      'forme',    t.forme,
                      'places',   t.nb_places,
                      'x',        coalesce(case when a.pos_x is not null and a.pos_y is not null then a.pos_x end, t.pos_x),
                      'y',        coalesce(case when a.pos_x is not null and a.pos_y is not null then a.pos_y end, t.pos_y),
                      'largeur',  case when coalesce(a.pivotee, false) then t.hauteur else t.largeur end,
                      'hauteur',  case when coalesce(a.pivotee, false) then t.largeur else t.hauteur end,
                      'pivotee',  coalesce(a.pivotee, false),
                      'libre',    t.id = any(v_libres),
                      'demandee', t.id = any(v_demandees)
                    ) order by t.pos_y, t.pos_x)
               from public.salle_tables t
               left join public.salle_tables_service a
                 on a.table_id = t.id and a.etablissement_id = v_p.etablissement_id
                and a.date_service = p_jour and a.service = v_service
              where t.salle_id = s.id and t.etablissement_id = v_p.etablissement_id and t.actif), '[]'::jsonb),
           'decor', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'type', e.type, 'x', e.pos_x, 'y', e.pos_y,
                      'largeur', e.largeur, 'hauteur', e.hauteur, 'rotation', e.rotation,
                      'libelle', case when e.type = 'zone' then nullif(left(btrim(coalesce(e.libelle, '')), 40), '') end))
               from public.salle_elements e
              where e.salle_id = s.id and e.etablissement_id = v_p.etablissement_id), '[]'::jsonb)
         ) order by s.ordre, s.nom), '[]'::jsonb)
    into v_salles
    from public.salles s
   where s.etablissement_id = v_p.etablissement_id
     and coalesce(s.actif, true)
     and s.id = any(v_p.salles_choix_table);

  return jsonb_build_object('ouvert', true, 'service', v_service, 'salles', v_salles);
end $$;

commit;
