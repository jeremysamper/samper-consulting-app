-- Retrait de la variante locale E3-C2 (prototype jamais livré).
begin;
set local lock_timeout = '3s';
drop trigger if exists trg_shifts_garde_chevauchement on public.shifts;
drop function if exists public.shifts_garde_chevauchement();
commit;
