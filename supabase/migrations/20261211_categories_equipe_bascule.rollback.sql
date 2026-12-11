-- Retour arrière de 20261211_categories_equipe_bascule.sql : planning_groupe_de
-- range de nouveau d'office par la famille du rôle (corps de
-- 20261005_planning_groupes_postes.sql). Aucune donnée touchée. À jouer avant
-- le retour arrière de la partie 1.

create or replace function public.planning_groupe_de(p_user_id text, p_etab text)
returns uuid
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(
    (select m.groupe_id
       from planning_groupe_membres m
      where m.etablissement_id = p_etab and m.user_id = p_user_id),
    (select g.id
       from planning_groupes g
       join profiles p on p.id = p_user_id
      where g.etablissement_id = p_etab
        and g.famille = case
              when p.role in ('serveur', 'hote') then 'salle'
              when p.role in ('cuisinier', 'resp_cuisine') then 'cuisine'
            end)
  );
$function$;

revoke all on function public.planning_groupe_de(text, text) from public, anon, authenticated;
