-- ============================================================================
-- Catégories de l'équipe sur mesure, partie 2 sur 3 : reprise des rôles
-- d'office (données)
--
-- À poser juste après 20261211_categories_equipe_schema.sql, avant
-- 20261211_categories_equipe_bascule.sql.
--
-- Chaque Salle et chaque Cuisine existantes reçoivent les rôles que l'écran y
-- range aujourd'hui (familleDuRole de src/hooks/usePlanningGroupes.js) :
--   Salle   : serveur, hote, receptionniste ;
--   Cuisine : cuisinier, resp_cuisine.
-- La base rangeait la réceptionniste nulle part (planning_groupe_de) : décision
-- de Jérémy du 10.12.2026, elle entre en Salle, comme à l'écran. Aucune
-- réceptionniste en base ce jour-là.
--
-- Inerte au rejeu : un établissement qui a déjà des rôles d'office (posés par
-- cette reprise, par la création d'une maison ou réglés par la maison) n'est
-- pas touché. Une catégorie Salle ou Cuisine déjà supprimée ne reçoit rien.
--
-- Retour arrière : aucun à part. Le retour arrière de la partie 1 retire la
-- table et ses lignes, après celui de la partie 3.
-- ============================================================================

insert into public.planning_groupe_roles (etablissement_id, role, groupe_id)
select g.etablissement_id, r.role, g.id
  from public.planning_groupes g
  join (values ('salle', 'serveur'), ('salle', 'hote'), ('salle', 'receptionniste'),
               ('cuisine', 'cuisinier'), ('cuisine', 'resp_cuisine')) as r(famille, role)
    on r.famille = g.famille
 where not exists (
   select 1 from public.planning_groupe_roles x where x.etablissement_id = g.etablissement_id
 )
on conflict do nothing;
