-- Inverse de 20261204_hotel_h12_vigilances.sql, seulement si aucun front
-- déployé ne lit les vigilances ni sejours.allergies_etat.

do $$
begin
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vigilances') then
    alter publication supabase_realtime drop table public.vigilances;
  end if;
end $$;

alter table public.sejours drop constraint if exists sejours_allergies_etat_check;
alter table public.sejours drop column if exists allergies_etat;
drop table if exists public.vigilance_lectures;
drop trigger if exists trg_vigilances_garde on public.vigilances;
drop function if exists public.vigilances_garde();
drop table if exists public.vigilances;
drop function if exists public.pole_du_role();
