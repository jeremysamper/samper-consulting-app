-- Retour arrière de 20261224_groupes_deroule.sql : les quatre fonctions reprennent
-- leur texte d'avant, puis les contraintes et les colonnes partent.
--
-- Ordre : revenir d'abord au front d'avant, qui ne lit ni n'écrit ces colonnes.
-- Perte de données : les déroulés, les noms d'événement et les menus pris dans un
-- autre type disparaissent. Avant de la passer, les sauvegarder hors public :
--   select id, etablissement_id, occasion, menu_type, menu_type_numero, deroule
--     from public.groupe_evenements
--    where occasion is not null or menu_type is not null or deroule is not null;
-- Un groupe au menu d'un autre type repasse « menu à définir » : son menu_numero
-- est déjà vide.

begin;

set local lock_timeout = '3s';

do $migration$
declare
  v_nom text;
  v_def text;
  v_ancien text;
begin
  foreach v_nom in array array[
    'public.groupe_evenements_avant_maj()',
    'public.groupe_evenements_apres_ecriture()',
    'public.groupe_vers_reservation(public.groupe_evenements, public.groupe_evenements)',
    'public.groupe_demandes_avant_ecriture()'
  ] loop
    v_def := pg_get_functiondef(v_nom::regprocedure);
    v_ancien := replace(replace(v_def, ', new.occasion, new.menu_type, new.menu_type_numero, new.deroule)', ')'), ', old.occasion, old.menu_type, old.menu_type_numero, old.deroule)', ')');
    v_ancien := replace(replace(v_ancien, ', new.occasion, new.menu_type, new.menu_type_numero)', ')'), ', old.occasion, old.menu_type, old.menu_type_numero)', ')');
    v_ancien := replace(v_ancien,
      'coalesce(nullif(btrim(g.occasion), ''''), v_type) || coalesce('', menu n°'' || g.menu_numero, '', menu '' || case g.menu_type when ''mariage'' then ''Mariage'' when ''anniversaire'' then ''Anniversaire'' when ''seminaire'' then ''Séminaire'' when ''groupe'' then ''Groupe'' when ''apero_dinatoire'' then ''Apéro dînatoire'' end || '' n°'' || g.menu_type_numero, ''''),',
      'v_type || coalesce('', menu n°'' || g.menu_numero, ''''),');
    v_ancien := replace(v_ancien,
      E'\n    -- Un appareil encore sur l''ancienne version renvoie la demande sans ces clés.\n    new.contenu := coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(old.contenu) e where e.key in (''deroule'', ''menuType'', ''menuTypeNumero'', ''ancienne'', ''vu'')), ''{}''::jsonb) || new.contenu;',
      '');
    if v_ancien ~ '\.(occasion|menu_type|menu_type_numero|deroule)\M|''menuTypeNumero''' then
      raise exception 'groupes_deroule (retour): une colonne reste mentionnée dans %', v_nom;
    end if;
    if v_ancien <> v_def then
      execute v_ancien;
    end if;
  end loop;
end
$migration$;

alter table public.groupe_evenements
  drop constraint if exists groupe_evenements_deroule_liste,
  drop constraint if exists groupe_evenements_menu_type_check,
  drop constraint if exists groupe_evenements_menu_type_numero_check;

alter table public.groupe_evenements
  drop column if exists deroule,
  drop column if exists menu_type,
  drop column if exists menu_type_numero,
  drop column if exists occasion;

commit;
