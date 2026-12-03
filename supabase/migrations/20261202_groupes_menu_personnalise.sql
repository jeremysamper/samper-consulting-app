-- Devis Groupes et Mariages, lot 3a (02.12.2026) : menu ajusté par devis.
--
-- Un devis peut ajuster le menu d'un groupe (retirer, remplacer ou ajouter un
-- plat, plusieurs menus) sans toucher le menu modèle. Le menu vendu est posé
-- sur le groupe à l'acceptation du devis, et la cuisine le lit à la place du
-- modèle (front du lot 3b).
--
-- 1. Colonne groupe_evenements.menu_personnalise : jsonb, nullable, sans
--    défaut. Nul = le menu modèle, comme aujourd'hui : les groupes existants
--    ne changent pas. Une valeur est toujours un objet (contrainte). Elle ne
--    porte aucun montant : la table se lit par tout l'établissement, les prix
--    restent dans groupe_devis.contenu, gardé par le droit factures_groupes.
-- 2. Déclencheur groupe_evenements_avant_maj : menu_personnalise entre dans
--    ses deux listes, contenu_change (15 colonnes deviennent 16) et a_relire
--    (12 deviennent 13), côté new et côté old. Changer le menu ajusté exige
--    le droit Modifier des groupes et repasse le groupe à « à lire ».
--    La fonction n'est pas recopiée : on lit sa définition vivante, on ajoute
--    la colonne en fin de chacun des quatre tuples, on contrôle qu'un seul
--    endroit correspond à chaque motif et que rien d'autre n'a changé, puis
--    on la recrée. Ce que d'autres migrations y ont posé est gardé, en
--    particulier l'appel user_peut_gerer('groupes', array[...]) que
--    20261127_roles_hotel_droits étend : appliquée avant ou après celle-ci,
--    elle le retrouve à l'identique.
-- Rien d'autre en base : groupe_vers_reservation et
-- groupe_evenements_apres_ecriture ne changent pas.
--
-- Additive : aucun front déployé ne lit ni n'écrit la colonne avant le lot 3b.
-- La table n'a pas de droits par colonne (droits de table pour authenticated)
-- et sa publication temps réel n'a pas de liste de colonnes (relevé du
-- 02.12.2026) : la colonne est lisible et écrivable sans autre grant.
-- Idempotente : relancée, elle trouve la colonne, la contrainte et les quatre
-- tuples déjà étendus, et ne change rien.
-- Retour arrière : 20261202_groupes_menu_personnalise.rollback.sql.

begin;

-- ALTER TABLE verrouille la table le temps de la transaction : si une requête
-- longue la tient déjà, on abandonne plutôt que de faire attendre la cuisine.
set local lock_timeout = '3s';

-- ── 1. Colonne ──────────────────────────────────────────────────────────────
alter table public.groupe_evenements
  add column if not exists menu_personnalise jsonb;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.groupe_evenements'::regclass
       and conname = 'groupe_evenements_menu_personnalise_objet'
  ) then
    alter table public.groupe_evenements
      add constraint groupe_evenements_menu_personnalise_objet
      check (menu_personnalise is null or jsonb_typeof(menu_personnalise) = 'object');
  end if;
end
$migration$;

comment on column public.groupe_evenements.menu_personnalise is
  'Menu ajusté au devis accepté (lot 3 des devis). Nul : le menu modèle (type_groupe et menu_numero). Forme v1 : { v, devisId, devisNumero, source { typeGroupe, numero }, menus [ { id, nom, role, quantiteLien, nombre, regles, lignes } ] }. Aucun montant : les prix restent dans groupe_devis.contenu.';

-- ── 2. Déclencheur groupe_evenements_avant_maj ──────────────────────────────
-- CREATE OR REPLACE (la définition relue en commence par là) garde le
-- propriétaire, les droits et le déclencheur qui appelle la fonction.
do $migration$
declare
  v_def text;
  v_nouveau text;
  v_tuple record;
  v_occ int;
  v_deja int;
begin
  v_def := pg_get_functiondef('public.groupe_evenements_avant_maj()'::regprocedure);

  select count(*) into v_deja from regexp_matches(v_def, '\.menu_personnalise\M', 'g');
  if v_deja = 4 then
    return; -- déjà étendue
  elsif v_deja <> 0 then
    raise exception 'groupes_menu_personnalise: % mention(s) de menu_personnalise dans groupe_evenements_avant_maj, 0 ou 4 attendues', v_deja;
  end if;

  -- Chaque motif reconnaît la fin d'un seul tuple par ses dernières colonnes :
  -- annule précède choix dans contenu_change, commentaires dans a_relire.
  -- Les blancs entre colonnes sont reconnus quels qu'ils soient.
  v_nouveau := v_def;
  for v_tuple in
    select * from (values
      ('contenu_change, new', '(new\.annule,\s+new\.choix,\s+new\.nb_vegetariens,\s+new\.nb_enfants)\)', '\1, new.menu_personnalise)'),
      ('contenu_change, old', '(old\.annule,\s+old\.choix,\s+old\.nb_vegetariens,\s+old\.nb_enfants)\)', '\1, old.menu_personnalise)'),
      ('a_relire, new', '(new\.commentaires,\s+new\.choix,\s+new\.nb_vegetariens,\s+new\.nb_enfants)\)', '\1, new.menu_personnalise)'),
      ('a_relire, old', '(old\.commentaires,\s+old\.choix,\s+old\.nb_vegetariens,\s+old\.nb_enfants)\)', '\1, old.menu_personnalise)')
    ) as t(nom, motif, remplacement)
  loop
    select count(*) into v_occ from regexp_matches(v_nouveau, v_tuple.motif, 'g');
    if v_occ <> 1 then
      raise exception 'groupes_menu_personnalise: % endroit(s) pour le tuple %, 1 attendu', v_occ, v_tuple.nom;
    end if;
    v_nouveau := regexp_replace(v_nouveau, v_tuple.motif, v_tuple.remplacement);
  end loop;

  -- Rien d'autre n'a changé : retirer les quatre ajouts rend la définition lue.
  if replace(replace(v_nouveau, ', new.menu_personnalise)', ')'), ', old.menu_personnalise)', ')') <> v_def then
    raise exception 'groupes_menu_personnalise: la définition recréée ne diffère pas seulement par les quatre ajouts';
  end if;

  execute v_nouveau;

  if pg_get_functiondef('public.groupe_evenements_avant_maj()'::regprocedure) <> v_nouveau then
    raise exception 'groupes_menu_personnalise: la définition relue après recréation ne correspond pas';
  end if;
end
$migration$;

commit;
