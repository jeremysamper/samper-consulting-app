-- =============================================================================
-- Retour arrière de 20261204_planning_operations_atomiques.sql (P0-B-22).
--
-- Retire les deux fonctions appelées par l'écran et leurs trois fonctions
-- internes. Garde le journal public.planning_operations et ses lignes
-- (décision D2 du 04.12.2026, lot P0-B-E3) : il contient les horaires
-- remplacés, leurs identifiants, les échanges, les notes et ce qu'il faut pour
-- annuler. Sans les fonctions, il n'est lu ni écrit par personne : RLS active,
-- aucune policy, droits retirés à anon et authenticated. Rejouer la migration
-- remet les fonctions sur le journal intact.
--
-- Aucun horaire n'est touché : les opérations déjà faites restent en place.
-- Tant que les fonctions sont absentes, elles ne peuvent pas être annulées ;
-- elles le redeviennent quand la migration est rejouée.
--
-- Ordre : le front de P0-B-22 appelle planning_appliquer et planning_annuler.
-- Sans elles, la duplication, « Dupliquer vers… » et la saisie groupée disent
-- qu'elles sont indisponibles et n'écrivent rien (aucun repli vers l'ancien
-- chemin) : revenir d'abord au front d'avant P0-B-22, puis jouer ce fichier.
--
-- Retirer aussi le journal est une procédure distincte, exceptionnelle :
-- 20261204_planning_operations_atomiques.rollback-demantelement.sql, après ce
-- fichier.
-- Idempotent.
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop function if exists public.planning_annuler(uuid);
drop function if exists public.planning_appliquer(uuid, text, text, jsonb, jsonb);
drop function if exists public.planning_verifier_acteur(text);
drop function if exists public.planning_resultat(public.planning_operations, boolean);
drop function if exists public.planning_refus(text, text, text, text);

commit;
