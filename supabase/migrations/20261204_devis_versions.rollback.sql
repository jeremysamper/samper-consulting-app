-- =============================================================================
-- Retour arrière de 20261204_devis_versions.sql (lot 5a des devis).
--
-- Efface toutes les versions figées et la colonne version_courante. Sans
-- danger tant qu'aucun front déployé ne les lit (avant le lot 5b) ; après, le
-- front qui lit version_courante ou groupe_devis_versions doit être retiré
-- d'abord (Instant Rollback de Vercel), sinon ses lectures échouent.
-- groupe_devis_garde n'a pas été modifiée par la migration : rien à rendre.
-- Idempotent.
-- =============================================================================

drop trigger if exists trg_groupe_devis_90_version_apres on public.groupe_devis;
drop trigger if exists trg_groupe_devis_30_version on public.groupe_devis;
drop function if exists public.groupe_devis_versionner();
drop table if exists public.groupe_devis_versions;
alter table public.groupe_devis drop column if exists version_courante;
