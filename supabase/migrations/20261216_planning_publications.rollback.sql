-- ============================================================================
-- Retour arrière de 20261216_planning_publications (planning, lot C).
--
-- Retirer d'abord le front du lot C (Vercel, Instant Rollback) : il lit et
-- écrit planning_publications. Ce retour efface l'historique des
-- publications : l'exporter avant s'il doit être gardé.
-- ============================================================================

drop trigger if exists trg_planning_publication_push on public.planning_publications;
drop trigger if exists trg_planning_publication_preparer on public.planning_publications;

do $$
begin
  if exists (select 1 from pg_publication_tables
              where pubname = 'supabase_realtime' and schemaname = 'public'
                and tablename = 'planning_publications') then
    alter publication supabase_realtime drop table public.planning_publications;
  end if;
end $$;

drop table if exists public.planning_publications;
drop function if exists public.planning_publication_push();
drop function if exists public.planning_publication_preparer();
