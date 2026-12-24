-- Groupes, déroulé libre (24.12.2026).
--
-- Un groupe n'avait qu'une heure, un nombre, un des cinq types et un menu de ce
-- type. Quatre colonnes le rendent libre, sans toucher à ce qui existe :
--
-- 1. deroule (jsonb, une liste) : l'apéritif, le repas, la soirée. Chaque moment
--    a son heure, son lieu, son nombre et ses plats, écrits par l'équipe et
--    reliés aux fiches techniques. Aucun montant.
--    occasion (texte) : le nom de l'événement quand le type ne suffit pas
--    (« Baptême », « Sortie de classe »).
--    menu_type et menu_type_numero : le menu, quand il vient d'un autre type que
--    celui du groupe (un anniversaire au menu n°3 des groupes). menu_numero reste
--    alors vide, et l'emporte dès qu'il est rempli : un appareil encore sur
--    l'ancienne version lit « menu à définir », jamais un autre menu, et celui
--    qu'il choisit est le bon.
--    Les quatre sont nulles sans défaut : les groupes existants ne changent pas.
-- 2. groupe_evenements_avant_maj : les quatre colonnes entrent dans ses deux
--    listes, contenu_change (16 colonnes deviennent 20) et a_relire (13
--    deviennent 17). Les changer exige le droit Modifier des groupes et repasse
--    le groupe à « à lire ».
-- 3. groupe_vers_reservation et groupe_evenements_apres_ecriture : la note de la
--    réservation dit le nom de l'événement et le type du menu, et suit leur
--    changement.
-- 4. groupe_demandes_avant_ecriture : une demande rouverte sur un appareil encore
--    sur l'ancienne version, qui renvoie `contenu` sans le déroulé ni le menu d'un
--    autre type, les garde. Le front à jour envoie toujours ces clés, même vides.
--
-- Comme 20261202_groupes_menu_personnalise, les fonctions ne sont pas recopiées :
-- on lit leur définition vivante, on contrôle qu'un seul endroit correspond à
-- chaque motif, puis on les recrée. Ce que d'autres migrations y ont posé est
-- gardé.
--
-- Additive : le front déployé ne lit ni n'écrit ces colonnes. La table n'a pas de
-- droits par colonne et sa publication temps réel les a toutes (relevé du
-- 24.12.2026). Idempotente : relancée, elle ne change rien.
-- Retour arrière : 20261224_groupes_deroule.rollback.sql.

begin;

-- Si une requête longue tient la table, on abandonne plutôt que de faire attendre
-- la cuisine.
set local lock_timeout = '3s';

-- ── 1. Colonnes ─────────────────────────────────────────────────────────────
alter table public.groupe_evenements
  add column if not exists occasion text,
  add column if not exists menu_type text,
  add column if not exists menu_type_numero integer,
  add column if not exists deroule jsonb;

do $migration$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.groupe_evenements'::regclass and conname = 'groupe_evenements_deroule_liste') then
    alter table public.groupe_evenements
      add constraint groupe_evenements_deroule_liste check (deroule is null or jsonb_typeof(deroule) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.groupe_evenements'::regclass and conname = 'groupe_evenements_menu_type_check') then
    alter table public.groupe_evenements
      add constraint groupe_evenements_menu_type_check
      check (menu_type is null or menu_type in ('mariage', 'anniversaire', 'seminaire', 'groupe', 'apero_dinatoire'));
  end if;
  -- Le type et le numéro vont ensemble, et le numéro suit la règle de menu_numero.
  if not exists (select 1 from pg_constraint where conrelid = 'public.groupe_evenements'::regclass and conname = 'groupe_evenements_menu_type_numero_check') then
    alter table public.groupe_evenements
      add constraint groupe_evenements_menu_type_numero_check
      check ((menu_type is null) = (menu_type_numero is null) and coalesce(menu_type_numero, 1) between 1 and 12);
  end if;
end
$migration$;

comment on column public.groupe_evenements.deroule is
  'Moments de l''événement, rangés par heure : [ { id, heure, fin, titre, lieu, nb, plats, liens } ]. plats : un par ligne. liens : { nom du plat : { platId, recetteIds } }. Nul : pas de déroulé.';
comment on column public.groupe_evenements.occasion is
  'Nom de l''événement écrit par l''équipe (« Baptême »). Nul : le libellé de type_groupe.';
comment on column public.groupe_evenements.menu_type is
  'Type du menu quand il n''est pas celui du groupe, avec menu_type_numero. Lu seulement quand menu_numero est vide.';
comment on column public.groupe_evenements.menu_type_numero is
  'Numéro du menu pris dans menu_type. menu_numero l''emporte quand il est rempli.';

-- ── 2, 3 et 4. Déclencheurs ─────────────────────────────────────────────────
do $migration$
declare
  v_fonction record;
  v_def text;
  v_nouveau text;
  v_deja int;
  v_occ int;
  i int;
begin
  for v_fonction in
    select * from (values
      ('public.groupe_evenements_avant_maj()', 4,
        array[
          '(new\.annule,\s+new\.choix,\s+new\.nb_vegetariens,\s+new\.nb_enfants,\s+new\.menu_personnalise)\)',
          '(old\.annule,\s+old\.choix,\s+old\.nb_vegetariens,\s+old\.nb_enfants,\s+old\.menu_personnalise)\)',
          '(new\.commentaires,\s+new\.choix,\s+new\.nb_vegetariens,\s+new\.nb_enfants,\s+new\.menu_personnalise)\)',
          '(old\.commentaires,\s+old\.choix,\s+old\.nb_vegetariens,\s+old\.nb_enfants,\s+old\.menu_personnalise)\)'],
        array[
          '\1, new.occasion, new.menu_type, new.menu_type_numero, new.deroule)',
          '\1, old.occasion, old.menu_type, old.menu_type_numero, old.deroule)',
          '\1, new.occasion, new.menu_type, new.menu_type_numero, new.deroule)',
          '\1, old.occasion, old.menu_type, old.menu_type_numero, old.deroule)']),
      ('public.groupe_evenements_apres_ecriture()', 2,
        array[
          '(new\.nb_vegetariens,\s+new\.nb_enfants,\s+new\.annule)\)',
          '(old\.nb_vegetariens,\s+old\.nb_enfants,\s+old\.annule)\)'],
        array[
          '\1, new.occasion, new.menu_type, new.menu_type_numero)',
          '\1, old.occasion, old.menu_type, old.menu_type_numero)']),
      ('public.groupe_vers_reservation(public.groupe_evenements, public.groupe_evenements)', 1,
        array['v_type \|\| coalesce\('', menu n°'' \|\| g\.menu_numero, ''''\),'],
        array['coalesce(nullif(btrim(g.occasion), ''''), v_type) || coalesce('', menu n°'' || g.menu_numero, '', menu '' || case g.menu_type when ''mariage'' then ''Mariage'' when ''anniversaire'' then ''Anniversaire'' when ''seminaire'' then ''Séminaire'' when ''groupe'' then ''Groupe'' when ''apero_dinatoire'' then ''Apéro dînatoire'' end || '' n°'' || g.menu_type_numero, ''''),']),
      ('public.groupe_demandes_avant_ecriture()', 1,
        array['(new\.saisie_finie_le := coalesce\(old\.saisie_finie_le, case when new\.statut = ''en_cours'' then null else now\(\) end\);)'],
        array[E'\\1\n    -- Un appareil encore sur l''ancienne version renvoie la demande sans ces clés.\n    new.contenu := coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(old.contenu) e where e.key in (''deroule'', ''menuType'', ''menuTypeNumero'', ''ancienne'', ''vu'')), ''{}''::jsonb) || new.contenu;'])
    ) as t(nom, mentions, motifs, remplacements)
  loop
    v_def := pg_get_functiondef(v_fonction.nom::regprocedure);
    select count(*) into v_deja from regexp_matches(v_def, '\.occasion\M|''menuTypeNumero''', 'g');
    if v_deja = v_fonction.mentions then
      continue; -- déjà étendue
    elsif v_deja <> 0 then
      raise exception 'groupes_deroule: % mention(s) déjà posée(s) dans %, 0 ou % attendues', v_deja, v_fonction.nom, v_fonction.mentions;
    end if;

    v_nouveau := v_def;
    for i in 1 .. array_length(v_fonction.motifs, 1) loop
      select count(*) into v_occ from regexp_matches(v_nouveau, v_fonction.motifs[i], 'g');
      if v_occ <> 1 then
        raise exception 'groupes_deroule: % endroit(s) pour le motif % de %, 1 attendu', v_occ, i, v_fonction.nom;
      end if;
      v_nouveau := regexp_replace(v_nouveau, v_fonction.motifs[i], v_fonction.remplacements[i]);
    end loop;

    execute v_nouveau;
    if pg_get_functiondef(v_fonction.nom::regprocedure) <> v_nouveau then
      raise exception 'groupes_deroule: la définition de % relue après recréation ne correspond pas', v_fonction.nom;
    end if;
  end loop;
end
$migration$;

commit;
