-- Retour arrière de 20261204_hotel_h17_cuisine_recap.sql. Jamais appliqué par
-- outil : à coller dans l'éditeur SQL si le lot 4 doit être retiré.
-- Le front du lot 4 lit le récapitulatif par les tables du lot 2a quand la
-- fonction manque (relation absente) : il reste utilisable après ce retour.
-- Les vigilances déjà expirées restent expirées (aucune donnée effacée).

do $$
begin
  if exists (select 1 from cron.job where jobname = 'hotel-vigilances-expiration') then
    perform cron.unschedule('hotel-vigilances-expiration');
  end if;
end $$;

drop function if exists public.vigilances_expirer();
drop function if exists public.cuisine_recap(text, date);

do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vigilance_lectures'
  ) then
    alter publication supabase_realtime drop table public.vigilance_lectures;
  end if;
end $$;

alter table public.vigilances drop constraint if exists vigilances_sans_detail;
