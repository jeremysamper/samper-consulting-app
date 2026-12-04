-- Retrait de la variante locale E3-C2 par instruction (prototype jamais livré).
begin;
set local lock_timeout = '3s';
drop trigger if exists trg_shifts_garde_chevauchement_ins on public.shifts;
drop trigger if exists trg_shifts_garde_chevauchement_maj on public.shifts;
drop function if exists public.shifts_garde_chevauchement_instruction();
commit;
