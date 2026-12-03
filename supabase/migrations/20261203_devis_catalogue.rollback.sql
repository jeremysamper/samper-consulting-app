-- Retour arrière de 20261203_devis_catalogue.sql.
--
-- Perd les catégories, le catalogue et les modèles de devis saisis depuis.
-- Les devis n'en dépendent pas : ils copient leurs lignes, rien ne les relit.
-- Exporter d'abord si des données réelles existent :
--   select * from public.devis_categories;
--   select * from public.devis_catalogue;
--   select * from public.devis_modeles;
--
-- Ordre imposé : retirer d'abord le front qui lit ces tables (lot 4b, Instant
-- Rollback de Vercel), sinon ses lectures échouent. Rejouable.

drop table if exists public.devis_catalogue;
drop table if exists public.devis_modeles;
drop table if exists public.devis_categories;

drop function if exists public.devis_catalogue_coherence();
drop function if exists public.devis_categories_coherence();
