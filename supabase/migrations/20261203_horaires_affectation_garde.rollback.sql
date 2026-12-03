-- =============================================================================
-- Retour arrière de 20261203_horaires_affectation_garde.sql (P0-B-02, B-02A).
--
-- Retire le déclencheur trg_shifts_verif_affectation et sa fonction : les
-- horaires redeviennent attribuables à toute personne, comme avant (policies
-- shifts_insert et shifts_update inchangées par l'aller). Aucune donnée n'est
-- modifiée, ni par l'aller ni par le retour. Idempotent.
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop trigger if exists trg_shifts_verif_affectation on public.shifts;
drop function if exists public.shifts_verif_affectation();

commit;
