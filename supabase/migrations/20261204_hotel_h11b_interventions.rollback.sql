-- Inverse de 20261204_hotel_h11b_interventions.sql. À jouer après l'inverse de
-- H11c, et seulement si aucun front déployé ne lit les interventions.
-- chambres.statut_menage reste tel qu'il est : il n'a jamais cessé d'être
-- écrit.

do $$
begin
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'interventions') then
    alter publication supabase_realtime drop table public.interventions;
  end if;
end $$;

drop trigger if exists trg_chambres_statut_vers_interventions on public.chambres;
drop function if exists public.chambres_statut_vers_interventions();
drop trigger if exists trg_interventions_deriver_chambre on public.interventions;
drop function if exists public.interventions_deriver_chambre();
drop function if exists public.intervention_geste(uuid, uuid, text, text, text, timestamptz);
drop table if exists public.interventions_gestes;
drop trigger if exists trg_interventions_journal on public.interventions;
drop function if exists public.interventions_journaliser();
drop table if exists public.interventions_journal;
drop trigger if exists trg_interventions_garde on public.interventions;
drop function if exists public.interventions_garde();
drop table if exists public.interventions;
-- Lue par la synchronisation de H11a par to_regprocedure : son absence la
-- ramène à « à faire » au retour en service.
drop function if exists public.hotel_menage_derive(uuid, date);
