-- ============================================================================
-- Inverse de 20261216_pointage_garde.sql.
--
-- Ordre : retirer d'abord le front qui appelle pointage_garder et lit les
-- deux colonnes, sinon « Garder le pointage » tombe en erreur et les
-- pointages gardés redeviennent « à vérifier » à l'écran.
--
-- Les gardes posées sont perdues. Les relever avant si besoin :
--   select id, etablissement_id, date, pointage_garde_par, pointage_garde_le
--     from public.shifts where pointage_garde_le is not null;
--
-- Ne retire que ce que la migration a posé : aucune fonction plus ancienne
-- n'est recopiée.
-- ============================================================================

set local lock_timeout = '3s';

drop function if exists public.pointage_garder(text);
drop trigger if exists trg_shifts_pointage_garde on public.shifts;
drop function if exists public.shifts_pointage_garde();
drop index if exists public.idx_shifts_pointage_garde_par;
alter table public.shifts drop constraint if exists shifts_pointage_garde_par_fkey;
alter table public.shifts drop column if exists pointage_garde_le;
alter table public.shifts drop column if exists pointage_garde_par;
