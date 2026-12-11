-- ============================================================================
-- Catégories de l'équipe sur mesure, partie 1 sur 3 : structure
--
-- Plan validé par Jérémy le 10.12.2026 (docs/PLAN-CATEGORIES-EQUIPE-2026-12-10.md,
-- hors git). Les catégories de l'équipe sont les groupes du planning
-- (planning_groupes, migration 20261005_planning_groupes_postes). Jusqu'ici,
-- Salle et Cuisine (famille posée) ne se supprimaient pas, et le rangement
-- d'office par rôle était écrit en dur : serveur et hôte en Salle, cuisinier
-- et responsable de cuisine en Cuisine.
--
-- 1. planning_groupe_roles : les rôles d'office de chaque catégorie. Une
--    personne sans affectation entre dans la catégorie de son rôle. Un rôle
--    entre d'office dans une seule catégorie par établissement (clé primaire).
-- 2. Droit d'action « categories_equipe » (consultant et patron par défaut,
--    réglable dans Rôles & accès, demande aussi « Modifier » du planning),
--    porté par peut_gerer_categories_equipe() : créer, renommer, ordonner et
--    supprimer une catégorie, régler ses rôles d'office. Changer une personne
--    de catégorie reste à qui gère le planning (planning_groupe_membres).
--    Miroir à l'écran : droitsAction de src/modules/moduleConfig.js, mêmes
--    rôles par défaut. Les tenir en phase.
-- 3. Salle et Cuisine se suppriment comme les autres catégories. Une
--    catégorie créée par l'API n'a jamais de famille.
-- 4. planning_groupe_supprimer(catégorie, accueil) : supprime en une seule
--    transaction et fait passer dans la catégorie d'accueil les personnes
--    affectées, les rôles d'office et les comptes de pointage partagés (ces
--    derniers seulement pour le consultant et le patron, comme leurs
--    politiques). SECURITY INVOKER : les politiques de chaque table
--    s'appliquent. Sans accueil, ce qui était rattaché part avec la
--    catégorie (cascade) et les personnes reviennent à leur rôle.
-- 5. Journal d'activité sur planning_groupes : création, renommage, ordre,
--    suppression (ligne entière).
-- 6. Maison neuve : Salle et Cuisine, avec leurs rôles d'office.
--
-- Partie 2 (20261211_categories_equipe_reprise.sql) : rôles d'office des
-- Salle et Cuisine existantes. Partie 3 (20261211_categories_equipe_bascule.sql) :
-- planning_groupe_de lit les rôles d'office. Les trois se posent à la suite,
-- dans cet ordre, hors service.
--
-- Élargissement (expand). Le front en ligne ignore la table neuve, cache
-- toujours « Supprimer » sur Salle et Cuisine, et range d'office par la
-- famille, ce qui rend le même résultat que la base après les parties 2 et 3.
-- Seule restriction : créer, renommer et supprimer une catégorie demande
-- désormais le droit categories_equipe. Le responsable de cuisine et la
-- gouvernante le perdent par défaut ; aucune maison réelle n'a créé de
-- catégorie (relevé du 10.12.2026), et l'écran en ligne affiche alors son
-- message de refus.
--
-- Idempotente. Retour arrière : 20261211_categories_equipe_schema.rollback.sql,
-- après celui de la partie 3.
-- ============================================================================

-- ─── Rôles d'office ─────────────────────────────────────────────────────────

create table if not exists public.planning_groupe_roles (
  etablissement_id text        not null,
  role             text        not null check (role ~ '^[a-z][a-z_]{1,39}$'),
  groupe_id        uuid        not null,
  updated_at       timestamptz not null default now(),
  primary key (etablissement_id, role),
  -- La catégorie appartient au même établissement que la ligne.
  foreign key (groupe_id, etablissement_id)
    references public.planning_groupes (id, etablissement_id) on delete cascade
);
create index if not exists planning_groupe_roles_groupe_idx
  on public.planning_groupe_roles (groupe_id);

comment on table public.planning_groupe_roles is
  'Rôles d''office des catégories de l''équipe : une personne sans affectation entre dans la catégorie de son rôle. Un rôle, une catégorie par établissement.';

-- ─── Droit de gérer les catégories ──────────────────────────────────────────

-- « Modifier » du planning ET droit d'action categories_equipe (même règle que
-- canManageModule(role, 'categories_equipe') à l'écran, requiertGerer).
create or replace function public.peut_gerer_categories_equipe()
returns boolean
language sql
stable
security invoker
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(public.user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante']), false)
     and coalesce(public.user_peut_gerer('categories_equipe', array['consultant', 'patron']), false);
$function$;
revoke all on function public.peut_gerer_categories_equipe() from public, anon;
grant execute on function public.peut_gerer_categories_equipe() to authenticated;

-- ─── RLS ────────────────────────────────────────────────────────────────────

alter table public.planning_groupe_roles enable row level security;
-- Les droits par défaut du projet donnent aussi TRUNCATE, que la RLS ne couvre
-- pas : on retire tout, puis on rend les quatre commandes que les politiques
-- encadrent.
revoke all on public.planning_groupe_roles from anon, authenticated;
grant select, insert, update, delete on public.planning_groupe_roles to authenticated;

drop policy if exists planning_groupe_roles_select on public.planning_groupe_roles;
create policy planning_groupe_roles_select on public.planning_groupe_roles
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

drop policy if exists planning_groupe_roles_insert on public.planning_groupe_roles;
create policy planning_groupe_roles_insert on public.planning_groupe_roles
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id) and (select public.peut_gerer_categories_equipe()));

drop policy if exists planning_groupe_roles_update on public.planning_groupe_roles;
create policy planning_groupe_roles_update on public.planning_groupe_roles
  for update to authenticated
  using (user_can_access_etab(etablissement_id) and (select public.peut_gerer_categories_equipe()))
  with check (user_can_access_etab(etablissement_id) and (select public.peut_gerer_categories_equipe()));

drop policy if exists planning_groupe_roles_delete on public.planning_groupe_roles;
create policy planning_groupe_roles_delete on public.planning_groupe_roles
  for delete to authenticated
  using (user_can_access_etab(etablissement_id) and (select public.peut_gerer_categories_equipe()));

-- Catégories : la lecture ne change pas. L'écriture passe au droit de gérer
-- les catégories. Salle et Cuisine se suppriment désormais (plus de clause
-- « famille is null » à la suppression) ; une catégorie créée n'a pas de
-- famille.
drop policy if exists planning_groupes_insert on public.planning_groupes;
create policy planning_groupes_insert on public.planning_groupes
  for insert to authenticated
  with check (
    user_can_access_etab(etablissement_id)
    and (select public.peut_gerer_categories_equipe())
    and famille is null
  );

drop policy if exists planning_groupes_update on public.planning_groupes;
create policy planning_groupes_update on public.planning_groupes
  for update to authenticated
  using (user_can_access_etab(etablissement_id) and (select public.peut_gerer_categories_equipe()))
  with check (user_can_access_etab(etablissement_id) and (select public.peut_gerer_categories_equipe()));

drop policy if exists planning_groupes_delete on public.planning_groupes;
create policy planning_groupes_delete on public.planning_groupes
  for delete to authenticated
  using (user_can_access_etab(etablissement_id) and (select public.peut_gerer_categories_equipe()));

-- ─── Suppression avec catégorie d'accueil ───────────────────────────────────

create or replace function public.planning_groupe_supprimer(p_groupe uuid, p_accueil uuid default null)
returns jsonb
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_etab          text;
  v_nom           text;
  v_membres       integer := 0;
  v_roles         integer := 0;
  v_postes        integer := 0;
  v_postes_avant  integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié' using errcode = '42501';
  end if;

  select g.etablissement_id, g.nom into v_etab, v_nom
    from planning_groupes g
   where g.id = p_groupe;
  if v_etab is null then
    raise exception 'Catégorie introuvable' using errcode = 'P0002';
  end if;

  if not public.user_can_access_etab(v_etab) or not public.peut_gerer_categories_equipe() then
    raise exception 'Gestion des catégories refusée' using errcode = '42501';
  end if;

  select count(*) into v_postes_avant from pointage_postes pp where pp.groupe_id = p_groupe;

  if p_accueil is not null then
    if p_accueil = p_groupe or not exists (
      select 1 from planning_groupes g where g.id = p_accueil and g.etablissement_id = v_etab
    ) then
      raise exception 'Catégorie d''accueil invalide' using errcode = '22023';
    end if;

    -- Personnes encore rattachées à l'établissement (la politique de mise à
    -- jour l'exige) ; les autres lignes partent avec la catégorie.
    update planning_groupe_membres m
       set groupe_id = p_accueil, updated_at = now()
     where m.groupe_id = p_groupe
       and m.etablissement_id = v_etab
       and exists (select 1 from profiles p where p.id = m.user_id and v_etab = any (p.etablissement_ids));
    get diagnostics v_membres = row_count;

    update planning_groupe_roles r
       set groupe_id = p_accueil, updated_at = now()
     where r.groupe_id = p_groupe
       and r.etablissement_id = v_etab;
    get diagnostics v_roles = row_count;

    -- Comptes de pointage partagés : réservés au consultant et au patron,
    -- comme les politiques de pointage_postes.
    if (select public.current_user_role()) = any (array['consultant', 'patron']) then
      insert into pointage_postes (etablissement_id, user_id, groupe_id)
      select pp.etablissement_id, pp.user_id, p_accueil
        from pointage_postes pp
       where pp.groupe_id = p_groupe
      on conflict (user_id, groupe_id) do nothing;
      get diagnostics v_postes = row_count;
    end if;
  end if;

  delete from planning_groupes g where g.id = p_groupe;
  if not found then
    -- La RLS ne lève pas d'erreur sur une suppression refusée.
    raise exception 'Suppression refusée' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'nom', v_nom,
    'accueil', p_accueil,
    'membres', v_membres,
    'roles', v_roles,
    'postes', v_postes,
    'postes_detaches', greatest(v_postes_avant - v_postes, 0)
  );
end;
$function$;
revoke all on function public.planning_groupe_supprimer(uuid, uuid) from public, anon;
grant execute on function public.planning_groupe_supprimer(uuid, uuid) to authenticated;

comment on function public.planning_groupe_supprimer(uuid, uuid) is
  'Supprime une catégorie de l''équipe ; avec une catégorie d''accueil, y fait passer les personnes affectées, les rôles d''office et (consultant, patron) les comptes de pointage partagés. Rend le compte de ce qui a bougé.';

-- ─── Journal d'activité ─────────────────────────────────────────────────────

drop trigger if exists trg_journal_activite on public.planning_groupes;
create trigger trg_journal_activite
  after insert or update or delete on public.planning_groupes
  for each row execute function public.journal_activite_log();

-- ─── Maison neuve : Salle et Cuisine, avec leurs rôles d'office ─────────────

create or replace function public.planning_groupes_par_defaut()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  insert into planning_groupes (etablissement_id, nom, famille, ordre)
  values (new.id, 'Salle', 'salle', 1), (new.id, 'Cuisine', 'cuisine', 2)
  on conflict do nothing;

  insert into planning_groupe_roles (etablissement_id, role, groupe_id)
  select new.id, r.role, g.id
    from planning_groupes g
    join (values ('salle', 'serveur'), ('salle', 'hote'), ('salle', 'receptionniste'),
                 ('cuisine', 'cuisinier'), ('cuisine', 'resp_cuisine')) as r(famille, role)
      on r.famille = g.famille
   where g.etablissement_id = new.id
  on conflict do nothing;

  return new;
end;
$function$;
revoke all on function public.planning_groupes_par_defaut() from public, anon, authenticated;

-- ─── Temps réel ─────────────────────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'planning_groupe_roles'
  ) then
    alter publication supabase_realtime add table public.planning_groupe_roles;
  end if;
end $$;
