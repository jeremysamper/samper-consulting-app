-- Refonte Hôtel, lot 1, H11a : dimensions de la chambre (dossier du 04.12.2026,
-- sections 8.3 et 18).
--
-- Expand seul, idempotent. Le front déployé ne lit rien de neuf et garde son
-- écriture de chambres.statut_menage.
--
-- 1. Colonnes descriptives : batiment, secteur, surface_m2, lits, accessible.
--    Elles font partie de la fiche : seul le droit Hébergement les change
--    (garde chambres_garde_colonnes reprise ici avec elles).
-- 2. Disponibilité technique, séparée du ménage : hors_service (booléen),
--    hors_service_jusqu_au, hors_service_ordre_id (ordre de travail lié).
--    Pendant la transition, hors_service et statut_menage = 'hors_service'
--    restent synchronisés dans les deux sens : l'ancien front écrit le statut,
--    le nouveau écrit le booléen.
-- 3. Ne pas déranger : ne_pas_deranger_depuis, ne_pas_deranger_jusqu_a. Il ne
--    touche pas au ménage : les interventions ouvertes sont seulement
--    affichées suspendues.

-- ── 1 et 2. Colonnes ───────────────────────────────────────────────────────
alter table public.chambres add column if not exists batiment text;
alter table public.chambres add column if not exists secteur text;
alter table public.chambres add column if not exists surface_m2 numeric(6, 1);
alter table public.chambres add column if not exists lits integer;
alter table public.chambres add column if not exists accessible boolean not null default false;
alter table public.chambres add column if not exists hors_service boolean not null default false;
alter table public.chambres add column if not exists hors_service_jusqu_au date;
alter table public.chambres add column if not exists hors_service_ordre_id uuid;
alter table public.chambres add column if not exists ne_pas_deranger_depuis timestamptz;
alter table public.chambres add column if not exists ne_pas_deranger_jusqu_a timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chambres_hors_service_ordre_fk') then
    alter table public.chambres
      add constraint chambres_hors_service_ordre_fk
      foreign key (hors_service_ordre_id) references public.ordres_travail(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chambres_batiment_court') then
    alter table public.chambres add constraint chambres_batiment_court
      check (batiment is null or (btrim(batiment) <> '' and char_length(batiment) <= 60));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chambres_secteur_court') then
    alter table public.chambres add constraint chambres_secteur_court
      check (secteur is null or (btrim(secteur) <> '' and char_length(secteur) <= 60));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chambres_surface_positive') then
    alter table public.chambres add constraint chambres_surface_positive
      check (surface_m2 is null or (surface_m2 > 0 and surface_m2 <= 2000));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chambres_lits_bornes') then
    alter table public.chambres add constraint chambres_lits_bornes
      check (lits is null or (lits >= 0 and lits <= 20));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chambres_ne_pas_deranger_ordre') then
    alter table public.chambres add constraint chambres_ne_pas_deranger_ordre
      check (ne_pas_deranger_jusqu_a is null or ne_pas_deranger_depuis is null
             or ne_pas_deranger_jusqu_a > ne_pas_deranger_depuis);
  end if;
end $$;

create index if not exists idx_chambres_hors_service_ordre on public.chambres (hors_service_ordre_id)
  where hors_service_ordre_id is not null;

-- Reprise des chambres déjà hors service. Le déclencheur de synchronisation
-- n'existe pas encore : cette écriture ne touche que le booléen.
update public.chambres set hors_service = true
 where statut_menage = 'hors_service' and hors_service = false;

-- ── Synchronisation hors service, dans les deux sens ───────────────────────
-- Le booléen change : le nouveau front a parlé, le statut suit. Le statut
-- change : l'ancien front a parlé, le booléen suit. Au retour en service, le
-- statut reprend l'état de ménage dérivé des interventions du jour s'il y en
-- a (fonction posée par H11b), « à faire » sinon.
create or replace function public.chambres_hors_service_sync()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_derive text;
begin
  if tg_op = 'INSERT' then
    if new.statut_menage = 'hors_service' then
      new.hors_service := true;
    elsif new.hors_service then
      new.statut_menage := 'hors_service';
    end if;
  elsif new.hors_service is distinct from old.hors_service then
    if new.hors_service then
      new.statut_menage := 'hors_service';
    elsif new.statut_menage = 'hors_service' then
      v_derive := null;
      if to_regprocedure('public.hotel_menage_derive(uuid, date)') is not null then
        execute 'select public.hotel_menage_derive($1, $2)' into v_derive
          using new.id, (now() at time zone 'Europe/Zurich')::date;
      end if;
      new.statut_menage := coalesce(v_derive, 'a_faire');
    end if;
  elsif new.statut_menage is distinct from old.statut_menage then
    new.hors_service := (new.statut_menage = 'hors_service');
  end if;

  if not new.hors_service then
    new.hors_service_jusqu_au := null;
    new.hors_service_ordre_id := null;
    if tg_op = 'UPDATE' and old.hors_service then
      new.hors_service_motif := null;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.chambres_hors_service_sync() from public, anon, authenticated;

drop trigger if exists trg_chambres_hors_service_sync on public.chambres;
create trigger trg_chambres_hors_service_sync
  before insert or update on public.chambres
  for each row execute function public.chambres_hors_service_sync();

-- ── Garde des colonnes de la fiche, avec les colonnes neuves ───────────────
-- Corps d'avant inchangé (H1 et lot 6b), plus les cinq colonnes descriptives.
-- Hors service et ne pas déranger restent ouverts aux étages (policy
-- chambres_update). Une seule exception à la garde d'inspection : le statut
-- dérivé des interventions (drapeau app.hotel_derive, posé par le
-- déclencheur de H11b seul), dont la validation a déjà été contrôlée par la
-- RPC intervention_geste.
create or replace function public.chambres_garde_colonnes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.etablissement_id <> old.etablissement_id then
    raise exception 'CHAMBRE_ETABLISSEMENT_FIXE: une chambre ne change pas d''établissement'
      using errcode = '23514';
  end if;
  if (select auth.uid()) is null then
    return new;
  end if;
  if new.statut_menage = 'inspectee' and old.statut_menage is distinct from 'inspectee'
     and coalesce(current_setting('app.hotel_derive', true), '') <> '1'
     and not public.user_peut_gerer('inspection', array['consultant', 'patron', 'gouvernante']) then
    raise exception 'INSPECTION_RESERVEE: passer une chambre « inspectée » demande le droit Inspecter les chambres'
      using errcode = '42501';
  end if;
  if public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']) then
    return new;
  end if;
  if new.numero <> old.numero
     or new.etage is distinct from old.etage
     or new.categorie is distinct from old.categorie
     or new.capacite <> old.capacite
     or new.ordre <> old.ordre
     or new.actif <> old.actif
     or new.batiment is distinct from old.batiment
     or new.secteur is distinct from old.secteur
     or new.surface_m2 is distinct from old.surface_m2
     or new.lits is distinct from old.lits
     or new.accessible is distinct from old.accessible then
    raise exception 'CHAMBRE_FICHE_RESERVEE: la fiche de la chambre (numéro, étage, catégorie, capacité, ordre, actif, bâtiment, secteur, surface, lits, accès) se modifie avec le droit Hébergement'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
