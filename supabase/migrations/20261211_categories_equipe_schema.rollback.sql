-- Retour arrière de 20261211_categories_equipe_schema.sql (et de la reprise,
-- partie 2, dont les lignes partent avec la table). À jouer après
-- 20261211_categories_equipe_bascule.rollback.sql et après le retour du front
-- à une version qui ne lit pas planning_groupe_roles.
--
-- Rend les politiques de planning_groupes à leur état d'avant (qui gère le
-- planning écrit ; Salle et Cuisine ne se suppriment pas), le déclencheur des
-- maisons neuves à son corps de 20261005, et retire le journal sur
-- planning_groupes. Une catégorie supprimée entre-temps ne revient pas : si
-- Salle ou Cuisine a été supprimée, la recréer à la main avec sa famille
-- (insert hors API, en service_role).

drop policy if exists planning_groupes_insert on public.planning_groupes;
create policy planning_groupes_insert on public.planning_groupes
  for insert to authenticated
  with check (
    user_can_access_etab(etablissement_id)
    and user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante'])
    and famille is null
  );

drop policy if exists planning_groupes_update on public.planning_groupes;
create policy planning_groupes_update on public.planning_groupes
  for update to authenticated
  using (
    user_can_access_etab(etablissement_id)
    and user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante'])
  )
  with check (
    user_can_access_etab(etablissement_id)
    and user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante'])
  );

drop policy if exists planning_groupes_delete on public.planning_groupes;
create policy planning_groupes_delete on public.planning_groupes
  for delete to authenticated
  using (
    user_can_access_etab(etablissement_id)
    and user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante'])
    and famille is null
  );

drop trigger if exists trg_journal_activite on public.planning_groupes;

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
  return new;
end;
$function$;
revoke all on function public.planning_groupes_par_defaut() from public, anon, authenticated;

drop function if exists public.planning_groupe_supprimer(uuid, uuid);
drop table if exists public.planning_groupe_roles;
drop function if exists public.peut_gerer_categories_equipe();
