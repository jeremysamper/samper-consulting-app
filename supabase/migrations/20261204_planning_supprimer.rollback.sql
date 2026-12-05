-- =============================================================================
-- Retour arrière de 20261204_planning_supprimer.sql (P0-B-E3, E3-05 étape 1).
--
-- Retire la fonction planning_supprimer. Aucune donnée n'est touchée. Un front
-- qui l'appelle ne peut plus supprimer d'horaire (il le dit, rien n'est
-- effacé) : retirer ce front avant, ou rouvrir sa suppression directe.
-- Interdit tant que la suppression directe sur shifts est fermée (étape 2) :
-- le planning n'aurait plus aucun chemin pour supprimer.
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop function if exists public.planning_supprimer(text, jsonb);

commit;
