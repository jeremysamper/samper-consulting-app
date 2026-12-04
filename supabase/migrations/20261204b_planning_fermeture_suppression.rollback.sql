-- =============================================================================
-- Retour arrière de 20261204b_planning_fermeture_suppression.sql (P0-B-E3,
-- E3-05 étape 2, option a2).
--
-- Rend le droit DELETE de authenticated sur public.shifts. La policy
-- shifts_delete, restée en place, s'applique de nouveau telle quelle ; les
-- droits de la table reviennent à l'identique (relacl comparé octet pour
-- octet sur la base locale). Aucune donnée n'est touchée.
--
-- Retirer d'abord la garde de chevauchement si elle est posée
-- (20261204c_planning_garde_chevauchement.rollback.sql) : elle dépend de
-- cette fermeture dans l'ordre de production.
-- =============================================================================

begin;

set local lock_timeout = '3s';

grant delete on table public.shifts to authenticated;

commit;
