-- Inverse de 20261204_hotel_h11a_chambres_dimensions.sql. À jouer seulement
-- après l'inverse de H11b (qui lit hotel_menage_derive) et si aucun front
-- déployé ne lit les colonnes neuves. Le statut 'hors_service' de
-- statut_menage reste juste : il n'a jamais cessé d'être écrit.

drop trigger if exists trg_chambres_hors_service_sync on public.chambres;
drop function if exists public.chambres_hors_service_sync();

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
     or new.actif <> old.actif then
    raise exception 'CHAMBRE_FICHE_RESERVEE: la fiche de la chambre (numéro, étage, catégorie, capacité, ordre, actif) se modifie avec le droit Hébergement'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop index if exists public.idx_chambres_hors_service_ordre;
alter table public.chambres drop constraint if exists chambres_hors_service_ordre_fk;
alter table public.chambres drop constraint if exists chambres_batiment_court;
alter table public.chambres drop constraint if exists chambres_secteur_court;
alter table public.chambres drop constraint if exists chambres_surface_positive;
alter table public.chambres drop constraint if exists chambres_lits_bornes;
alter table public.chambres drop constraint if exists chambres_ne_pas_deranger_ordre;
alter table public.chambres drop column if exists ne_pas_deranger_jusqu_a;
alter table public.chambres drop column if exists ne_pas_deranger_depuis;
alter table public.chambres drop column if exists hors_service_ordre_id;
alter table public.chambres drop column if exists hors_service_jusqu_au;
alter table public.chambres drop column if exists hors_service;
alter table public.chambres drop column if exists accessible;
alter table public.chambres drop column if exists lits;
alter table public.chambres drop column if exists surface_m2;
alter table public.chambres drop column if exists secteur;
alter table public.chambres drop column if exists batiment;
