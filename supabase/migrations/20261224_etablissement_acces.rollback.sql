-- ============================================================================
-- Retour arrière de 20261224_etablissement_acces.sql
--
-- Ordre (Deployment safety) : d'abord le front, puis la fonction connexion-pin
-- (version sans l'action ouvrir), enfin ce fichier. Hors service.
--
-- Effet : les identifiants des établissements sont effacés. Les appareils
-- déjà ouverts le restent jusqu'à leur échéance (postes_partages n'est pas
-- touchée) et se ferment par poste_revoquer.
-- Aucun DROP ... CASCADE. Idempotent.
-- ============================================================================
drop function if exists public.etablissement_acces_retirer(text);
drop function if exists public.etablissement_acces_definir(text, text, text);
drop function if exists public.etablissement_acces_lire(text);
drop function if exists public.etablissement_acces_ouvrir(text, text, text, text, text);
drop function if exists public.etablissement_acces_normaliser(text);
drop table if exists public.etablissement_acces_echecs;
drop table if exists public.etablissement_acces;
