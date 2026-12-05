-- =============================================================================
-- P0-B-E3, E3-05 étape 2, option a2 (tranchée par le Lead sur délégation de
-- Jérémy, 04.12.2026) : la suppression directe d'horaires est fermée à
-- authenticated.
--
-- Retire le droit DELETE de authenticated sur public.shifts. Rien d'autre ne
-- change : la policy shifts_delete reste en place, inerte sans le droit, et
-- aucune donnée n'est touchée. Le retour arrière rend le droit.
--
-- Ordre de production : APRÈS 20261204_planning_supprimer et APRÈS le
-- déploiement du front qui supprime par elle (suppressionHoraires.js), jamais
-- avant : un front plus ancien encore servi ne pourrait plus supprimer. La
-- migration refuse de s'appliquer si planning_supprimer manque.
--
-- Effets mesurés sur la base locale (planning-fermeture-suppression.test.mjs,
-- anciens-clients-planning.pwa.mjs) :
--   - front actuel : la suppression passe par planning_supprimer, Remplacer
--     et les écritures groupées par planning_appliquer (SECURITY DEFINER) ;
--   - un ancien bundle encore ouvert (avant le moteur) : Remplacer et la
--     suppression d'un horaire sont refusés (42501), le refus s'affiche, rien
--     n'est effacé ni ajouté, jusqu'à sa mise à jour ;
--   - l'application historique (/index.html avec components/) n'existe
--     qu'en développement : en production, /index.html sert le même bundle
--     que /vite-index.html (productionIndexPlugin de vite.config.js) ;
--   - la suppression d'une maison efface toujours ses horaires en cascade
--     (action référentielle, droits du propriétaire de la table) ;
--   - la clé de service, les Edge Functions et les tâches pg_cron gardent
--     leur droit.
-- anon garde ses droits de table, sans policy qui lui ouvre shifts : hors du
-- périmètre arbitré.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
begin
  if to_regprocedure('public.planning_supprimer(text, jsonb)') is null then
    raise exception using
      errcode = 'P0001',
      message = 'Fermeture de la suppression directe refusée : public.planning_supprimer est absente.',
      detail = 'PLANNING_FERMETURE_SANS_SUPPRIMER',
      hint = 'Appliquer 20261204_planning_supprimer et déployer le front qui l''appelle, puis rejouer.';
  end if;
end;
$garde$;

revoke delete on table public.shifts from authenticated;

commit;
