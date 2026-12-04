-- =============================================================================
-- Retour arrière de 20261204_planning_operations_atomiques.sql (P0-B-22).
--
-- Retire les deux fonctions appelées par l'écran, leurs trois fonctions
-- internes, puis le journal public.planning_operations. Aucun horaire n'est
-- touché : les opérations déjà faites restent en place, seule leur trace part
-- (elles ne pourront plus être annulées).
--
-- Ordre : le front de P0-B-22 appelle planning_appliquer et planning_annuler.
-- Sans elles, la duplication, « Dupliquer vers… » et la saisie groupée disent
-- qu'elles sont indisponibles et n'écrivent rien (aucun repli vers l'ancien
-- chemin) : revenir d'abord au front d'avant P0-B-22, puis jouer ce fichier.
-- Idempotent.
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop function if exists public.planning_annuler(uuid);
drop function if exists public.planning_appliquer(uuid, text, text, jsonb, jsonb);
drop function if exists public.planning_verifier_acteur(text);
drop function if exists public.planning_resultat(public.planning_operations, boolean);
drop function if exists public.planning_refus(text, text, text, text);
drop table if exists public.planning_operations;

commit;
