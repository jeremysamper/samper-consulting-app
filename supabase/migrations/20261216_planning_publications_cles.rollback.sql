-- Retour arrière de 20261216_planning_publications_cles.sql : retire les deux
-- clés étrangères et l'index de publie_par. La table et ses lignes restent.
-- Rien dans le front ne dépend de ces clés.
set local lock_timeout = '3s';

alter table public.planning_publications
  drop constraint if exists planning_publications_publie_par_fkey;
alter table public.planning_publications
  drop constraint if exists planning_publications_etablissement_id_fkey;
drop index if exists public.idx_planning_publications_publie_par;

comment on column public.planning_publications.publie_par is null;
