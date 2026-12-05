-- =============================================================================
-- Démantèlement du journal du moteur de planning (P0-B-22, décision D2 du
-- 04.12.2026, lot P0-B-E3). Procédure distincte du retour arrière ordinaire.
--
-- Retire la table public.planning_operations et toutes ses lignes : horaires
-- remplacés, identifiants, échanges, notes, trace des opérations et de leurs
-- annulations. Les opérations déjà faites restent dans le planning, mais plus
-- aucune ne pourra être annulée, et un identifiant d'opération ancien pourra
-- de nouveau servir. Ce n'est jamais un retour arrière ordinaire : celui-ci est
-- 20261204_planning_operations_atomiques.rollback.sql, qui garde le journal.
--
-- Procédure exceptionnelle. En production : décision écrite de Jérémy,
-- créneau hors service, export du journal en JSON hors du dépôt avant de
-- jouer ce fichier (modèle des corrections de données : compter, exporter,
-- jouer, recompter), et durée de conservation arrêtée par la politique RH.
--
-- Deux gardes, rien n'est fait si l'une manque (55000,
-- PLANNING_DEMANTELEMENT_REFUSE) :
--   1. les cinq fonctions du moteur sont déjà retirées (retour arrière
--      ordinaire joué avant) ;
--   2. la session a confirmé le démantèlement, avant ce fichier et dans la
--      même session :
--        set samper.planning_demantelement = 'confirme';
-- Idempotent : sans la table, il ne fait rien.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
begin
  if exists (select 1 from pg_proc
              where pronamespace = 'public'::regnamespace
                and proname in ('planning_appliquer', 'planning_annuler', 'planning_verifier_acteur', 'planning_resultat', 'planning_refus')) then
    raise exception 'démantèlement du journal du planning refusé : les fonctions du moteur sont encore installées, rien n''est fait.'
      using errcode = '55000', detail = 'PLANNING_DEMANTELEMENT_REFUSE',
            hint = 'Jouer d''abord 20261204_planning_operations_atomiques.rollback.sql, qui retire les fonctions et garde le journal.';
  end if;
  if to_regclass('public.planning_operations') is not null
     and coalesce(current_setting('samper.planning_demantelement', true), '') <> 'confirme' then
    raise exception 'démantèlement du journal du planning refusé : confirmation absente, rien n''est fait.'
      using errcode = '55000', detail = 'PLANNING_DEMANTELEMENT_REFUSE',
            hint = 'Procédure exceptionnelle : décision écrite de Jérémy, hors service, journal exporté avant. Confirmer dans la même session, avant ce fichier : set samper.planning_demantelement = ''confirme''.';
  end if;
end;
$garde$;

drop table if exists public.planning_operations;

commit;
