-- Inverse de 20261204_hotel_h11c_automatisations.sql. Les interventions déjà
-- créées restent (elles sont retirées par l'inverse de H11b).

select cron.unschedule('hotel-interventions-5h')
where exists (select 1 from cron.job where jobname = 'hotel-interventions-5h');

drop function if exists public.hotel_generer_toutes(boolean);
drop function if exists public.hotel_generer_interventions(text, date);
drop trigger if exists trg_sejours_vers_interventions on public.sejours;
drop function if exists public.sejours_vers_interventions();
drop function if exists public.hotel_controle_tirage(uuid, date);
drop function if exists public.hotel_duree_prevue(text, text, text);
