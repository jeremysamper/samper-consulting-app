-- Retour arrière de 20261202_groupes_menu_personnalise.sql : le déclencheur
-- groupe_evenements_avant_maj perd menu_personnalise dans ses deux listes,
-- puis la contrainte et la colonne partent.
--
-- Ordre (expand/contract à l'envers) : revenir d'abord au front d'avant le
-- lot 3b, qui ne lit ni n'écrit la colonne ; le front du lot 3b l'écrit à
-- l'acceptation d'un devis et échouerait sans elle.
-- Perte de données : chaque menu ajusté posé sur un groupe disparaît, et la
-- cuisine relit le menu modèle (plats retirés au devis compris). Avant de la
-- passer, compter les groupes concernés et les sauvegarder hors public :
--   select id, etablissement_id, menu_personnalise
--     from public.groupe_evenements where menu_personnalise is not null;
-- Comme la migration, la fonction n'est pas recopiée : on retire les quatre
-- ajouts de la définition vivante, et tout le reste est gardé.

begin;

set local lock_timeout = '3s';

do $migration$
declare
  v_def text;
  v_ancien text;
begin
  v_def := pg_get_functiondef('public.groupe_evenements_avant_maj()'::regprocedure);
  v_ancien := replace(replace(v_def, ', new.menu_personnalise)', ')'), ', old.menu_personnalise)', ')');
  if v_ancien ~ 'menu_personnalise' then
    raise exception 'groupes_menu_personnalise (retour): menu_personnalise reste mentionné dans groupe_evenements_avant_maj après retrait des quatre ajouts';
  end if;
  if v_ancien <> v_def then
    execute v_ancien;
  end if;
end
$migration$;

alter table public.groupe_evenements
  drop constraint if exists groupe_evenements_menu_personnalise_objet;

alter table public.groupe_evenements
  drop column if exists menu_personnalise;

commit;
