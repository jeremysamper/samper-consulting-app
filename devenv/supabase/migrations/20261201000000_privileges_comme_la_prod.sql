-- Appliqué avant le schéma de référence (lot P0-A).
-- La pile locale accorde par défaut tout objet créé dans public à anon,
-- authenticated et service_role. pg_dump ne rejoue que l'écart avec les droits
-- intégrés de PostgreSQL : sans cette étape, chaque table, fonction et séquence
-- du schéma de référence serait plus ouverte en local qu'en production (vu le
-- 02.12.2026 : clore_pointages_oublies exécutable par anon et authenticated en
-- local, réservée à service_role en production). Les droits par défaut de la
-- production sont reposés à la fin du schéma de référence (ALTER DEFAULT
-- PRIVILEGES), sans anon.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
