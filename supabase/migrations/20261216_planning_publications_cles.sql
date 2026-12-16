-- ============================================================================
-- Planning, lot C : clés étrangères de planning_publications
--
-- 20261216_planning_publications.sql a posé la table sans clé étrangère. Le
-- contrôle B1 du lot interdisait le mot « delete », ce qui frappait aussi
-- l'action d'une clé (« on delete »). Une action de clé n'efface rien par
-- elle-même : elle dit ce que devient la ligne quand sa maison ou son auteur
-- disparaît. Le commentaire « Sans clé étrangère, par choix » de cette
-- première migration ne vaut plus.
--
-- Les deux clés suivent la convention des tables par maison :
-- - etablissement_id vers etablissements(id), on delete cascade : une maison
--   supprimée emporte ses publications, comme ses horaires (shifts) ;
-- - publie_par vers profiles(id), on delete set null, comme les colonnes
--   d'auteur récentes (creee_par, traitee_par, relie_par) : la suppression
--   d'un compte n'est jamais bloquée, la publication reste sans auteur.
--
-- Index : l'unique (etablissement_id, semaine, numero) commence par
-- etablissement_id et sert la cascade. publie_par reçoit son index partiel,
-- comme les colonnes d'auteur de la caisse.
--
-- Verrous : SHARE ROW EXCLUSIVE sur planning_publications, etablissements et
-- profiles le temps de valider. Les lectures passent, les écritures attendent.
-- Table vide au relevé du 16.12.2026 à 17 h : la validation est immédiate.
-- lock_timeout borne l'attente si une écriture longue tient l'une des tables.
--
-- Ajouts seuls, idempotent, rejouable. Retour arrière :
-- 20261216_planning_publications_cles.rollback.sql.
-- ============================================================================

set local lock_timeout = '3s';

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'planning_publications_etablissement_id_fkey'
                    and conrelid = 'public.planning_publications'::regclass) then
    alter table public.planning_publications
      add constraint planning_publications_etablissement_id_fkey
      foreign key (etablissement_id) references public.etablissements(id) on delete cascade;
  end if;

  if not exists (select 1 from pg_constraint
                  where conname = 'planning_publications_publie_par_fkey'
                    and conrelid = 'public.planning_publications'::regclass) then
    alter table public.planning_publications
      add constraint planning_publications_publie_par_fkey
      foreign key (publie_par) references public.profiles(id) on delete set null;
  end if;
end $$;

-- Index de la clé publie_par (suppression d'un compte : on delete set null).
create index if not exists idx_planning_publications_publie_par
  on public.planning_publications(publie_par) where publie_par is not null;

comment on column public.planning_publications.publie_par is
  'Compte qui a publié, relevé par la base. Vide si ce compte a été supprimé depuis.';
