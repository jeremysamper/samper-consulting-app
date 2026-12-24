-- ============================================================================
-- Inverse de 20261222_caisse_transfert_passe.sql : le déclencheur part, les
-- numéros déjà reportés sur les bons restent.
-- ============================================================================

set local lock_timeout = '3s';

drop trigger if exists trg_caisse_ticket_transfert_kds on public.caisse_tickets;
drop function if exists public.caisse_ticket_transfert_kds();
