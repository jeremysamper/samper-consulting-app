-- ============================================================================
-- Retour arrière de 20261223_groupe_demandes.sql.
--
-- Efface les demandes en cours, avec les noms et les numéros des clients :
-- exporter la table avant (hors du dépôt). Le front neuf continue sans elle,
-- les demandes restent alors sur l'appareil qui les a prises.
-- ============================================================================

set local lock_timeout = '3s';

do $d$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'groupe-demandes-purge';
  end if;
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'groupe_demandes'
  ) then
    alter publication supabase_realtime drop table public.groupe_demandes;
  end if;
end;
$d$;

drop function if exists public.groupe_demandes_purger();
drop table if exists public.groupe_demandes;
drop function if exists public.groupe_demandes_avant_ecriture();
