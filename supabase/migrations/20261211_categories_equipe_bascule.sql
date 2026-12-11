-- ============================================================================
-- Catégories de l'équipe sur mesure, partie 3 sur 3 : bascule
--
-- À poser après 20261211_categories_equipe_reprise.sql.
--
-- planning_groupe_de (pointage des comptes partagés par peut_pointer_pour,
-- candidats d'un remplacement par remplacement_evaluer) lit les rôles
-- d'office au lieu de la famille du rôle. Même règle qu'à l'écran
-- (src/modules/planning/categoriesEquipe.js) et dans la démo
-- (src/demo/rpc.js) : l'affectation de la personne, sinon la catégorie de
-- son rôle, sinon aucune.
--
-- Après la reprise, chaque personne garde sa catégorie (seule la
-- réceptionniste entre en Salle, aucune en base le 10.12.2026). Contrôle
-- après la pose, en lecture seule : voir le bloc en fin de fichier.
--
-- Signature, retour et droits inchangés. Retour arrière :
-- 20261211_categories_equipe_bascule.rollback.sql.
-- ============================================================================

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
    (select r.groupe_id
       from planning_groupe_roles r
       join profiles p on p.id = p_user_id
      where r.etablissement_id = p_etab and r.role = p.role)
  );
$function$;

-- create or replace garde les droits ; on les repose quand même.
revoke all on function public.planning_groupe_de(text, text) from public, anon, authenticated;

-- Contrôle après la pose (lecture seule, à jouer à part) : aucune ligne
-- attendue hors réceptionniste. Compare la nouvelle règle à l'ancienne pour
-- chaque personne de chaque établissement.
--
--   select p.id, p.role, e as etab,
--          public.planning_groupe_de(p.id, e) as nouvelle,
--          coalesce(
--            (select m.groupe_id from public.planning_groupe_membres m
--              where m.etablissement_id = e and m.user_id = p.id),
--            (select g.id from public.planning_groupes g
--              where g.etablissement_id = e
--                and g.famille = case
--                      when p.role in ('serveur', 'hote') then 'salle'
--                      when p.role in ('cuisinier', 'resp_cuisine') then 'cuisine'
--                    end)) as ancienne
--     from public.profiles p, unnest(p.etablissement_ids) as e
--    where public.planning_groupe_de(p.id, e) is distinct from coalesce(
--            (select m.groupe_id from public.planning_groupe_membres m
--              where m.etablissement_id = e and m.user_id = p.id),
--            (select g.id from public.planning_groupes g
--              where g.etablissement_id = e
--                and g.famille = case
--                      when p.role in ('serveur', 'hote') then 'salle'
--                      when p.role in ('cuisinier', 'resp_cuisine') then 'cuisine'
--                    end));
