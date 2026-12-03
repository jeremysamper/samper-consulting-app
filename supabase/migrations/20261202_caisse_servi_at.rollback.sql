-- ============================================================================
-- Inverse de 20261202_caisse_servi_at.sql.
-- Les deux déclencheurs partent tout de suite. La colonne servi_at reste
-- (expand/contract) : un front qui la lit encore échouerait sans elle. La
-- retirer seulement quand aucun front déployé ne la lit plus.
-- ============================================================================

set local lock_timeout = '3s';

drop trigger if exists trg_caisse_ticket_cloture_avis on public.caisse_tickets;
drop function if exists public.caisse_ticket_cloture_avis();

drop trigger if exists trg_caisse_ligne_servi_at on public.caisse_lignes;
drop function if exists public.caisse_ligne_servi_at();

-- Contract, plus tard :
--   alter table public.caisse_lignes drop column if exists servi_at;
