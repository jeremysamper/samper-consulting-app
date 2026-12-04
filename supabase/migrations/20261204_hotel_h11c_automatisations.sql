-- Refonte Hôtel, lot 1, H11c : automatisations des interventions (dossier du
-- 04.12.2026, section 16.3 ; décisions D5 et D6).
--
-- Expand seul, idempotent. Aucune automatisation ne crée deux fois la même
-- ligne : clé « chambre:jour:type » et `on conflict (cle) do nothing`. Un
-- événement reçu deux fois (double clic, hors ligne, cron rejoué) ne produit
-- rien de plus.
--
-- 1. Séjour passé à « parti » : intervention « départ » sur sa chambre, le
--    jour même (Zurich), et la recouche du jour encore à faire est annulée.
--    Le check-out de l'ancien front écrit aussi statut_menage = 'a_faire' :
--    ce statut écrit à la main ne crée rien (H11b), il n'y a pas de doublon.
-- 2. hotel_generer_interventions(etab, jour) : recouche de chaque chambre
--    occupée la nuit précédente et encore occupée ce soir (D6 : chaque jour),
--    préparation d'arrivée d'une chambre libre non prête qui reçoit une
--    arrivée (une chambre qui voit partir un client le même jour aura son
--    départ, créé au check-out).
-- 3. Contrôle requis (D5) : départ suivi d'une arrivée le même jour, client
--    VIP, et une chambre sur cinq (tirage fixe par chambre et par jour, donc
--    rejouable). Le contrôle strict viendra avec H13.
-- 4. Durée prévue : réglages d'Étages déjà en place (temps_defaut et types
--    par catégorie, module « etages » de reglages_modules).
-- 5. pg_cron : chaque jour à 5 h, heure de Zurich (deux passages UTC, un seul
--    tombe à 5 h selon l'heure d'été ou d'hiver ; les autres ne font rien).

-- ── Aides ──────────────────────────────────────────────────────────────────
create or replace function public.hotel_duree_prevue(p_etab text, p_categorie text, p_type text)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with cfg as (
    select r.config from public.reglages_modules r
     where r.etablissement_id = p_etab and r.module = 'etages'
  ),
  cle as (
    select case
      when p_type in ('depart', 'preparation_arrivee', 'a_blanc') then 'depart'
      when p_type = 'recouche' then 'recouche'
    end as k
  )
  select case when (select k from cle) is null then null else coalesce(
    (select (t ->> (select k from cle))::integer
       from cfg, jsonb_array_elements(case when jsonb_typeof(cfg.config -> 'types') = 'array'
                                           then cfg.config -> 'types' else '[]'::jsonb end) t
      where p_categorie is not null and lower(t ->> 'categorie') = lower(p_categorie)
        and jsonb_typeof(t -> (select k from cle)) = 'number'
      limit 1),
    (select (cfg.config -> 'temps_defaut' ->> (select k from cle))::integer
       from cfg where jsonb_typeof(cfg.config -> 'temps_defaut' -> (select k from cle)) = 'number')
  ) end;
$$;

revoke all on function public.hotel_duree_prevue(text, text, text) from public, anon, authenticated;

-- Une chambre sur cinq, fixe pour une chambre et un jour.
create or replace function public.hotel_controle_tirage(p_chambre_id uuid, p_jour date)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select abs(hashtext(p_chambre_id::text || ':' || p_jour::text)::bigint) % 5 = 0;
$$;

revoke all on function public.hotel_controle_tirage(uuid, date) from public, anon, authenticated;

-- ── 1. Départ ──────────────────────────────────────────────────────────────
create or replace function public.sejours_vers_interventions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_arrivee boolean;
  v_vip boolean;
  v_categorie text;
begin
  if new.statut <> 'parti' or old.statut = 'parti' or new.chambre_id is null then
    return null;
  end if;
  select c.categorie into v_categorie from public.chambres c where c.id = new.chambre_id;

  select count(*) > 0, coalesce(bool_or(h.vip), false) into v_arrivee, v_vip
    from public.sejours s
    left join public.hotes h on h.id = s.hote_id
   where s.chambre_id = new.chambre_id and s.id <> new.id
     and s.arrivee = v_jour and s.statut in ('prevu', 'en_maison');

  insert into public.interventions
    (etablissement_id, chambre_id, sejour_id, jour, type, priorite, controle_requis,
     duree_prevue_min, origine, origine_id, cle)
  values
    (new.etablissement_id, new.chambre_id, new.id, v_jour, 'depart',
     case when v_arrivee then 'haute' else 'normale' end,
     v_arrivee or coalesce(v_vip, false) or public.hotel_controle_tirage(new.chambre_id, v_jour),
     public.hotel_duree_prevue(new.etablissement_id, v_categorie, 'depart'),
     'depart', new.id, new.chambre_id::text || ':' || v_jour::text || ':depart')
  on conflict (cle) do nothing;

  -- La recouche du jour n'a plus lieu d'être.
  perform set_config('app.intervention_geste', '1', true);
  perform set_config('app.intervention_action', 'automatique', true);
  update public.interventions i
     set statut = 'annulee', motif = 'Départ du client', statut_at = now(),
         statut_par = (select auth.uid())::text
   where i.chambre_id = new.chambre_id and i.jour = v_jour
     and i.type = 'recouche' and i.statut = 'a_faire';
  perform set_config('app.intervention_geste', '', true);
  perform set_config('app.intervention_action', '', true);
  return null;
end;
$$;

revoke all on function public.sejours_vers_interventions() from public, anon, authenticated;

drop trigger if exists trg_sejours_vers_interventions on public.sejours;
create trigger trg_sejours_vers_interventions
  after update of statut on public.sejours
  for each row execute function public.sejours_vers_interventions();

-- ── 2. Génération du jour ──────────────────────────────────────────────────
-- Rend le nombre d'interventions créées (0 quand tout existait déjà).
create or replace function public.hotel_generer_interventions(p_etab text, p_jour date)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer := 0;
  v_ajout integer;
begin
  if p_etab is null or p_jour is null then
    raise exception 'GENERATION_INCOMPLETE: établissement et jour requis' using errcode = '22023';
  end if;

  -- Recouche : nuit passée et nuit à venir dans la même chambre.
  insert into public.interventions
    (etablissement_id, chambre_id, sejour_id, jour, type, controle_requis, duree_prevue_min,
     origine, origine_id, cle)
  select s.etablissement_id, s.chambre_id, s.id, p_jour, 'recouche',
         coalesce(h.vip, false) or public.hotel_controle_tirage(s.chambre_id, p_jour),
         public.hotel_duree_prevue(s.etablissement_id, c.categorie, 'recouche'),
         'recouche', s.id, s.chambre_id::text || ':' || p_jour::text || ':recouche'
    from public.sejours s
    join public.chambres c on c.id = s.chambre_id and c.actif
    left join public.hotes h on h.id = s.hote_id
   where s.etablissement_id = p_etab
     and s.statut = 'en_maison'
     and s.arrivee < p_jour and s.depart > p_jour
  on conflict (cle) do nothing;
  get diagnostics v_ajout = row_count;
  v_n := v_n + v_ajout;

  -- Préparation d'arrivée : chambre libre la nuit passée, pas encore prête.
  insert into public.interventions
    (etablissement_id, chambre_id, sejour_id, jour, type, controle_requis, duree_prevue_min,
     origine, origine_id, cle)
  select s.etablissement_id, s.chambre_id, s.id, p_jour, 'preparation_arrivee',
         coalesce(h.vip, false) or public.hotel_controle_tirage(s.chambre_id, p_jour),
         public.hotel_duree_prevue(s.etablissement_id, c.categorie, 'preparation_arrivee'),
         'arrivee', s.id, s.chambre_id::text || ':' || p_jour::text || ':preparation_arrivee'
    from public.sejours s
    join public.chambres c on c.id = s.chambre_id and c.actif
    left join public.hotes h on h.id = s.hote_id
   where s.etablissement_id = p_etab
     and s.statut = 'prevu'
     and s.arrivee = p_jour
     and c.statut_menage not in ('propre', 'inspectee')
     and not exists (
       select 1 from public.sejours d
        where d.chambre_id = s.chambre_id and d.id <> s.id
          and d.depart = p_jour and d.statut in ('en_maison', 'parti')
     )
  on conflict (cle) do nothing;
  get diagnostics v_ajout = row_count;
  return v_n + v_ajout;
end;
$$;

revoke all on function public.hotel_generer_interventions(text, date) from public, anon, authenticated;
grant execute on function public.hotel_generer_interventions(text, date) to service_role;

-- Tous les établissements qui ont au moins une chambre active et Étages ou
-- Hébergement ouverts (modules_actifs NULL : tout est ouvert). Ne fait rien
-- hors de 5 h, heure de Zurich, sauf p_forcer.
create or replace function public.hotel_generer_toutes(p_forcer boolean default false)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_etab text;
  v_n integer := 0;
begin
  if not p_forcer and extract(hour from (now() at time zone 'Europe/Zurich')) <> 5 then
    return 0;
  end if;
  for v_etab in
    select e.id from public.etablissements e
     where (e.modules_actifs is null or e.modules_actifs && array['etages', 'hebergement'])
       and exists (select 1 from public.chambres c where c.etablissement_id = e.id and c.actif)
  loop
    v_n := v_n + public.hotel_generer_interventions(v_etab, v_jour);
  end loop;
  return v_n;
end;
$$;

revoke all on function public.hotel_generer_toutes(boolean) from public, anon, authenticated;
grant execute on function public.hotel_generer_toutes(boolean) to service_role;

-- ── 5. pg_cron ─────────────────────────────────────────────────────────────
select cron.schedule('hotel-interventions-5h', '2 3,4 * * *', 'select public.hotel_generer_toutes()')
where not exists (select 1 from cron.job where jobname = 'hotel-interventions-5h');
