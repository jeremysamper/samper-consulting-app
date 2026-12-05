-- Retour arrière de 20261204_compatibilite_clients (P0-B-E3, E3-03).
-- Le front tolère l'absence de la fonction : il revient à l'état d'avant.
-- Les lignes du registre sont perdues : les relever avant si besoin.
begin;
set local lock_timeout = '3s';
drop function if exists public.compatibilite_lire();
drop table if exists public.compatibilite_capacites;
commit;
