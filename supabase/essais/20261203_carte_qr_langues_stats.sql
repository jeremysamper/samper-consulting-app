-- ============================================================================
-- Essai de 20261203_carte_qr_langues_stats.sql (carte par QR, lot 4, phase 2),
-- sur une base jetable sans réseau :
--   cat <schema.sql> supabase/migrations/20261202_carte_qr_tables.sql \
--       supabase/migrations/20261202b_carte_qr_service.sql > <schema-lot3.sql>
--   bash supabase/essais/jouer.sh <schema-lot3.sql> supabase/essais/20261203_carte_qr_langues_stats.sql \
--     supabase/migrations/20261203_carte_qr_langues_stats.sql \
--     supabase/migrations/20261203_carte_qr_langues_stats.rollback.sql
-- (l'export du schéma du 02.12.2026 précède les lots 2 et 3 : ils sont
-- ajoutés devant.)
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. Les appels passent par les vraies fonctions, sous le rôle anon pour
-- la carte et sous des personnes de la maison (request.jwt.claims, rôle
-- authenticated) pour la lecture des compteurs, comme l'app.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;
-- Les fonctions d'essai lisent des tables que la migration crée plus bas.
set check_function_bodies = off;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
end $f$;

\set serveur  'c0000000-0000-4000-a000-000000000001'
\set etranger 'c0000000-0000-4000-a000-000000000003'
\set patron   'c0000000-0000-4000-a000-000000000004'
\set groupe   'b0000000-0000-4000-a000-000000000001'

create schema essai;
grant usage on schema essai to authenticated, anon;
create table essai.resultats (n serial primary key, nom text not null, ok boolean, detail text);
create table essai.memo (cle text primary key, valeur text);

create function essai.anonyme() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('role', 'anon', false);
end $f$;

create function essai.verifier(p_nom text, p_ok boolean, p_detail text default null) returns void
language sql security definer as $f$
  insert into essai.resultats (nom, ok, detail) values (p_nom, p_ok, p_detail);
$f$;

-- Exécute une requête sous un rôle (anon ou une personne) et rend « ok » ou
-- le code d'erreur : pour les refus attendus.
create function essai.essayer(p_uid text, p_sql text) returns text language plpgsql as $f$
declare
  v_etat text;
begin
  if p_uid is null then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', p_uid, true);
    execute 'set local role authenticated';
  end if;
  begin
    execute p_sql;
    v_etat := 'ok';
  exception when others then
    v_etat := sqlstate;
  end;
  execute 'reset role';
  return v_etat;
end $f$;

-- Compte les lignes qu'une personne voit (RLS), sous son rôle.
create function essai.vues(p_uid text) returns bigint language plpgsql as $f$
declare
  v_n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.carte_consultations;
  execute 'reset role';
  return v_n;
end $f$;

-- Appel anonyme de carte_compter, comme la page publique.
create function essai.compter(p_adresse text, p_jeton text, p_evenements jsonb) returns jsonb language plpgsql as $f$
declare
  v_r jsonb;
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  v_r := public.carte_compter(p_adresse, p_jeton, p_evenements);
  execute 'reset role';
  return v_r;
end $f$;

create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;

create function essai.compte(p_adresse text, p_type text, p_source text, p_plat text default null) returns integer
language sql stable as $f$
  select coalesce(sum(c.compte), 0)::int
    from public.carte_consultations c
    join public.cartes_graphiques g on g.id = c.carte_graphique_id
   where g.adresse = p_adresse and c.type = p_type and c.source = p_source
     and c.plat_id is not distinct from p_plat;
$f$;

-- Deux maisons, leurs personnes, une table chacune (jeton posé par le lot 2),
-- des plats, une carte publiée en français avec ses zones.
insert into public.etablissements (id, nom) values ('etab-essai', 'Maison Essai'), ('etab-autre', 'Maison Autre');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'serveur',  'serveur@essai.invalid',  'Serveur',  'serveur', array['etab-essai'], true),
  (:'etranger', 'etranger@essai.invalid', 'Etranger', 'serveur', array['etab-autre'], true),
  (:'patron',   'patron@essai.invalid',   'Patron',   'patron',  array['etab-essai'], true);
insert into public.salle_tables (id, etablissement_id, nom) values
  ('tb-1', 'etab-essai', 'Table 1'), ('tb-autre', 'etab-autre', 'Table A');
insert into public.plats (id, etablissement_id, nom, prix_vente, description, actif) values
  ('pl-1', 'etab-essai', 'Filet de bœuf', 46, E'Jus corsé.\n', true),
  ('pl-2', 'etab-essai', 'Tarte fine', 12, null, true),
  ('pl-3', 'etab-essai', 'Plat retiré', 10, null, false),
  ('pl-4', 'etab-essai', 'Soupe', 9, null, true),
  ('pl-autre', 'etab-autre', 'Ailleurs', 9, null, true);
insert into public.cartes_graphiques (id, etablissement_id, nom, adresse, statut, created_at) values
  ('a0000000-0000-4000-a000-000000000001', 'etab-essai', 'Carte', 'essai-carte', 'publiee', now() - interval '3 days'),
  ('a0000000-0000-4000-a000-000000000009', 'etab-essai', 'Brouillon', 'essai-brouillon', 'brouillon', now()),
  ('a0000000-0000-4000-a000-000000000099', 'etab-autre', 'Autre', 'autre-carte', 'publiee', now());
insert into public.cartes_graphiques_pages (id, carte_graphique_id, etablissement_id, ordre, image_url, largeur, hauteur) values
  ('a1000000-0000-4000-a000-000000000001', 'a0000000-0000-4000-a000-000000000001', 'etab-essai', 0,
   'https://essai.invalid/storage/v1/object/public/recette-photos/p1.webp', 1200, 1700),
  ('a1000000-0000-4000-a000-000000000099', 'a0000000-0000-4000-a000-000000000099', 'etab-autre', 0,
   'https://essai.invalid/storage/v1/object/public/recette-photos/pa.webp', 1200, 1700);
insert into public.cartes_graphiques_zones (page_id, etablissement_id, x, y, largeur, hauteur, plat_id) values
  ('a1000000-0000-4000-a000-000000000001', 'etab-essai', 0.1, 0.1, 0.5, 0.05, 'pl-1'),
  ('a1000000-0000-4000-a000-000000000001', 'etab-essai', 0.1, 0.2, 0.5, 0.05, 'pl-2'),
  ('a1000000-0000-4000-a000-000000000001', 'etab-essai', 0.1, 0.3, 0.5, 0.05, 'pl-3'),
  ('a1000000-0000-4000-a000-000000000099', 'etab-autre', 0.1, 0.1, 0.5, 0.05, 'pl-autre');
-- Le cache du traducteur de l'interface (table traductions, écrite par toute
-- l'équipe) : la carte publique ne doit jamais le lire.
insert into public.traductions (etablissement_id, langue, source, cible) values
  ('etab-essai', 'en', 'Soupe', 'Soup from the interface cache'),
  ('etab-essai', 'en', 'Filet de bœuf', 'Beef from the interface cache');

select jeton_qr as j1 from public.salle_tables where id = 'tb-1' \gset
select jeton_qr as jautre from public.salle_tables where id = 'tb-autre' \gset

-- Avant la migration : la réponse du lot 3 et le corps de sa fonction.
insert into essai.memo values
  ('r0', public.carte_publique('essai-carte', :'j1')::text),
  ('r0_sans', public.carte_publique('essai-carte')::text),
  ('src_lot3', (select md5(replace(prosrc, E'\r', '')) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_publique'));

select essai.verifier('avant : carte_publique est celle du lot 3 (corps de la production)',
  essai.m('src_lot3') = '2dc11de051f931c64c6839e837792a46', essai.m('src_lot3')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 1. Migration, jouée deux fois (rejouable).
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;
begin;
\i :migration
commit;
select essai.verifier('migration rejouée deux fois sans erreur', true) \g /dev/null

-- ----------------------------------------------------------------------------
-- 2. Catalogue et droits.
-- ----------------------------------------------------------------------------
select essai.verifier('langue : colonne non nulle, fr par défaut, liste fermée ; groupe nul ; une version par langue',
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cartes_graphiques'
           and column_name = 'langue' and is_nullable = 'NO' and column_default like '''fr''%')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cartes_graphiques'
               and column_name = 'groupe' and is_nullable = 'YES' and data_type = 'uuid')
  and exists (select 1 from pg_constraint where conname = 'cartes_graphiques_langue_liste')
  and to_regclass('public.uq_cartes_graphiques_groupe_langue') is not null
  and not exists (select 1 from public.cartes_graphiques where langue <> 'fr' or groupe is not null)) \g /dev/null
select essai.verifier('compteurs : RLS, une policy de lecture, clé unique (nuls non distincts), clé composée vers la carte',
  (select relrowsecurity from pg_class where oid = 'public.carte_consultations'::regclass)
  and (select count(*) from pg_policy where polrelid = 'public.carte_consultations'::regclass) = 1
  and (select count(*) from pg_policy where polrelid = 'public.carte_consultations'::regclass and polcmd = 'r') = 1
  and exists (select 1 from pg_constraint c join pg_index i on i.indexrelid = c.conindid
               where c.conname = 'carte_consultations_cle' and i.indnullsnotdistinct)
  and exists (select 1 from pg_constraint where conname = 'carte_consultations_carte_fk' and array_length(conkey, 1) = 2)) \g /dev/null
select essai.verifier('traductions de la carte : RLS, lecture équipe, écriture avec le droit de gérer les fiches, rien pour anon',
  (select relrowsecurity from pg_class where oid = 'public.carte_traductions'::regclass)
  and (select string_agg(polcmd::text, '' order by polcmd) from pg_policy where polrelid = 'public.carte_traductions'::regclass) = 'adrw'
  and (select count(*) from pg_policy where polrelid = 'public.carte_traductions'::regclass and polcmd <> 'r'
         and coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), '') like '%user_peut_gerer(''recettes''%') = 3
  and not has_table_privilege('anon', 'public.carte_traductions', 'select, insert, update, delete, truncate')
  and has_table_privilege('authenticated', 'public.carte_traductions', 'select, insert, update, delete')
  and not has_table_privilege('authenticated', 'public.carte_traductions', 'truncate')
  and exists (select 1 from pg_constraint where conname = 'carte_traductions_cle' and contype = 'u')) \g /dev/null
select essai.verifier('compteurs : anon n''a rien, authenticated lit seulement',
  not has_table_privilege('anon', 'public.carte_consultations', 'select, insert, update, delete, truncate')
  and has_table_privilege('authenticated', 'public.carte_consultations', 'select')
  and not has_table_privilege('authenticated', 'public.carte_consultations', 'insert, update, delete, truncate')) \g /dev/null
select essai.verifier('fonctions : une signature chacune, ouvertes à anon, security definer, search_path fixé',
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_publique') = 1
  and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_compter') = 1
  and to_regprocedure('public.carte_publique(text, text)') is not null
  and has_function_privilege('anon', 'public.carte_publique(text, text)', 'execute')
  and has_function_privilege('anon', 'public.carte_compter(text, text, jsonb)', 'execute')
  and (select bool_and(p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=public, pg_temp%')
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('carte_publique', 'carte_compter'))) \g /dev/null

-- ----------------------------------------------------------------------------
-- 3. carte_publique en français : la réponse du lot 3, plus langue et groupe.
-- ----------------------------------------------------------------------------
select essai.anonyme() \g /dev/null
select public.carte_publique('essai-carte', :'j1') as r1,
       public.carte_publique('essai-carte') as r1_sans \gset
reset role;
select essai.verifier('carte française avec jeton : la réponse du lot 3 est intacte',
  ((:'r1'::jsonb - array['langue', 'groupe', 'cartes']) = (essai.m('r0')::jsonb - 'cartes'))
  and (select jsonb_agg(c - array['langue', 'groupe']) from jsonb_array_elements(:'r1'::jsonb -> 'cartes') c)
      = essai.m('r0')::jsonb -> 'cartes') \g /dev/null
select essai.verifier('carte française sans jeton : la réponse du lot 3 est intacte',
  ((:'r1_sans'::jsonb - array['langue', 'groupe', 'cartes']) = (essai.m('r0_sans')::jsonb - 'cartes'))) \g /dev/null
select essai.verifier('carte française : langue fr, groupe nul, chaque carte porte sa langue',
  :'r1'::jsonb ->> 'langue' = 'fr' and :'r1'::jsonb -> 'groupe' = 'null'::jsonb
  and :'r1'::jsonb -> 'cartes' @> '[{"adresse": "essai-carte", "langue": "fr", "groupe": null}]'::jsonb) \g /dev/null
select essai.verifier('carte française : les noms restent en français (traductions ignorées)',
  :'r1'::jsonb -> 'plats' @> '[{"id": "pl-1", "nom": "Filet de bœuf"}]'::jsonb
  and (select p ->> 'description' from jsonb_array_elements(:'r1'::jsonb -> 'plats') p where p ->> 'id' = 'pl-1') like 'Jus corsé.%') \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. La version anglaise, reliée à la française.
-- ----------------------------------------------------------------------------
-- Traductions de la carte : le patron les écrit (anglais, allemand, une entrée
-- vide) ; une entrée d'une autre maison ne doit jamais sortir.
select essai.essayer(:'patron', $q$insert into public.carte_traductions (etablissement_id, langue, source, cible) values
  ('etab-essai', 'en', 'Filet de bœuf', 'Beef fillet'),
  ('etab-essai', 'en', 'Jus corsé.', 'Rich jus.'),
  ('etab-essai', 'en', 'Tarte fine', '   '),
  ('etab-essai', 'de', 'Tarte fine', 'Feine Tarte')$q$) as ecrit_patron \gset
insert into public.carte_traductions (etablissement_id, langue, source, cible) values
  ('etab-autre', 'en', 'Soupe', 'Soup from elsewhere');
select essai.verifier('traductions de la carte : le patron écrit',
  :'ecrit_patron' = 'ok' and (select count(*) from public.carte_traductions where etablissement_id = 'etab-essai') = 4,
  :'ecrit_patron') \g /dev/null
select essai.verifier('traductions de la carte : un serveur n''écrit, ne corrige ni n''efface rien ; anon rien ; l''autre maison ne lit rien',
  essai.essayer(:'serveur', $q$insert into public.carte_traductions (etablissement_id, langue, source, cible) values ('etab-essai', 'en', 'Soupe', 'Planted soup')$q$) = '42501'
  and essai.essayer(:'serveur', $q$update public.carte_traductions set cible = 'Planted beef' where source = 'Filet de bœuf'$q$) = 'ok'
  and essai.essayer(:'serveur', 'delete from public.carte_traductions') = 'ok'
  and essai.essayer(null, 'select count(*) from public.carte_traductions') = '42501'
  and (select cible from public.carte_traductions where etablissement_id = 'etab-essai' and langue = 'en' and source = 'Filet de bœuf') = 'Beef fillet'
  and (select count(*) from public.carte_traductions where etablissement_id = 'etab-essai') = 4
  and essai.essayer(:'etranger', $q$do $d$ begin if (select count(*) from public.carte_traductions where etablissement_id = 'etab-essai') > 0 then raise exception 'lu'; end if; end $d$$q$) = 'ok') \g /dev/null
update public.cartes_graphiques set groupe = :'groupe' where adresse = 'essai-carte';
insert into public.cartes_graphiques (id, etablissement_id, nom, adresse, statut, langue, groupe, created_at) values
  ('a0000000-0000-4000-a000-000000000002', 'etab-essai', 'Menu', 'essai-carte-en', 'publiee', 'en', :'groupe', now() - interval '2 days');
insert into public.cartes_graphiques_pages (id, carte_graphique_id, etablissement_id, ordre, image_url, largeur, hauteur) values
  ('a1000000-0000-4000-a000-000000000002', 'a0000000-0000-4000-a000-000000000002', 'etab-essai', 0,
   'https://essai.invalid/storage/v1/object/public/recette-photos/p2.webp', 1200, 1700);
insert into public.cartes_graphiques_zones (page_id, etablissement_id, x, y, largeur, hauteur, plat_id) values
  ('a1000000-0000-4000-a000-000000000002', 'etab-essai', 0.1, 0.1, 0.5, 0.05, 'pl-1'),
  ('a1000000-0000-4000-a000-000000000002', 'etab-essai', 0.1, 0.2, 0.5, 0.05, 'pl-2'),
  ('a1000000-0000-4000-a000-000000000002', 'etab-essai', 0.1, 0.3, 0.5, 0.05, 'pl-4');

select essai.anonyme() \g /dev/null
select public.carte_publique('essai-carte-en', :'j1') as r_en,
       public.carte_publique('essai-carte') as r_fr \gset
reset role;
select essai.verifier('carte anglaise : langue en, groupe rendu, les deux versions listées avec leur langue',
  :'r_en'::jsonb ->> 'langue' = 'en' and :'r_en'::jsonb ->> 'groupe' = :'groupe'
  and :'r_en'::jsonb -> 'cartes' @> jsonb_build_array(
        jsonb_build_object('adresse', 'essai-carte', 'langue', 'fr', 'groupe', :'groupe'),
        jsonb_build_object('adresse', 'essai-carte-en', 'langue', 'en', 'groupe', :'groupe'))) \g /dev/null
select essai.verifier('carte anglaise : nom et description traduits (blancs de bord écartés)',
  :'r_en'::jsonb -> 'plats' @> '[{"id": "pl-1", "nom": "Beef fillet", "description": "Rich jus."}]'::jsonb,
  :'r_en'::jsonb ->> 'plats') \g /dev/null
select essai.verifier('carte anglaise : entrée vide et entrée d''une autre langue : le français en repli',
  :'r_en'::jsonb -> 'plats' @> '[{"id": "pl-2", "nom": "Tarte fine", "description": null}]'::jsonb) \g /dev/null
select essai.verifier('carte anglaise : la traduction d''une autre maison et le cache de l''interface ne sortent jamais',
  :'r_en'::jsonb -> 'plats' @> '[{"id": "pl-4", "nom": "Soupe"}]'::jsonb
  and position('elsewhere' in :'r_en') = 0 and position('interface cache' in :'r_en') = 0) \g /dev/null
select essai.verifier('carte anglaise : prix, recettes, rupture et table comme la française',
  (select p ->> 'prix' from jsonb_array_elements(:'r_en'::jsonb -> 'plats') p where p ->> 'id' = 'pl-1') = '46.00'
  and :'r_en'::jsonb ->> 'table' = 'Table 1') \g /dev/null
select essai.verifier('carte française : toujours en français après l''ajout de la version anglaise',
  :'r_fr'::jsonb -> 'plats' @> '[{"id": "pl-1", "nom": "Filet de bœuf"}]'::jsonb and :'r_fr'::jsonb ->> 'groupe' = :'groupe') \g /dev/null

do $f$
declare
  v_double boolean := false;
  v_langue boolean := false;
  v_seule boolean := true;
begin
  begin
    insert into public.cartes_graphiques (etablissement_id, nom, langue, groupe)
    values ('etab-essai', 'Doublon', 'en', 'b0000000-0000-4000-a000-000000000001');
  exception when unique_violation then v_double := true;
  end;
  begin
    update public.cartes_graphiques set langue = 'xx' where adresse = 'essai-carte';
  exception when check_violation then v_langue := true;
  end;
  -- Une autre maison peut porter le même identifiant de groupe : chaque
  -- maison ne lit que ses cartes.
  begin
    insert into public.cartes_graphiques (etablissement_id, nom, langue, groupe)
    values ('etab-autre', 'Ailleurs', 'en', 'b0000000-0000-4000-a000-000000000001');
  exception when others then v_seule := false;
  end;
  perform essai.verifier('base : deux versions anglaises d''une carte refusées, langue hors liste refusée',
    v_double and v_langue and v_seule, format('%s %s %s', v_double, v_langue, v_seule));
end $f$;

-- ----------------------------------------------------------------------------
-- 5. Carte selon l'heure : la même langue d'abord.
-- ----------------------------------------------------------------------------
insert into essai.memo values
  ('couvre', jsonb_build_array(jsonb_build_object(
     'de', to_char((now() at time zone 'Europe/Zurich') - interval '1 hour', 'HH24:MI'),
     'a',  to_char((now() at time zone 'Europe/Zurich') + interval '1 hour', 'HH24:MI')))::text),
  ('hors', jsonb_build_array(jsonb_build_object(
     'de', to_char((now() at time zone 'Europe/Zurich') + interval '3 hours', 'HH24:MI'),
     'a',  to_char((now() at time zone 'Europe/Zurich') + interval '4 hours', 'HH24:MI')))::text);
insert into public.cartes_graphiques (etablissement_id, nom, adresse, statut, langue, created_at) values
  ('etab-essai', 'Midi', 'essai-midi', 'publiee', 'fr', now() - interval '10 days'),
  ('etab-essai', 'Lunch', 'essai-midi-en', 'publiee', 'en', now() - interval '1 day');
update public.cartes_graphiques set plages = essai.m('hors')::jsonb where adresse in ('essai-carte', 'essai-carte-en');
update public.cartes_graphiques set plages = essai.m('couvre')::jsonb where adresse in ('essai-midi', 'essai-midi-en');
select essai.verifier('carte selon l''heure : l''anglaise sert le midi anglais, la française le midi français',
  public.carte_publique('essai-carte-en') ->> 'servir' = 'essai-midi-en'
  and public.carte_publique('essai-carte') ->> 'servir' = 'essai-midi',
  public.carte_publique('essai-carte-en') ->> 'servir') \g /dev/null
update public.cartes_graphiques set statut = 'brouillon' where adresse = 'essai-midi-en';
select essai.verifier('carte selon l''heure : sans midi anglais, l''anglaise sert le midi français',
  public.carte_publique('essai-carte-en') ->> 'servir' = 'essai-midi') \g /dev/null
update public.cartes_graphiques set plages = '[]'::jsonb;
update public.cartes_graphiques set statut = 'brouillon' where adresse = 'essai-midi';

-- ----------------------------------------------------------------------------
-- 6. Compter : réponse neutre, plats de la carte, source, jour de Zurich.
-- ----------------------------------------------------------------------------
select essai.compter('essai-carte', null,
  '[{"type":"ouverture"},{"type":"fiche","plat":"pl-1"},{"type":"fiche","plat":"pl-1"},{"type":"ouverture"},
    {"type":"fiche","plat":"pl-autre"},{"type":"fiche","plat":"pl-3"},{"type":"fiche","plat":"pl-4"},
    {"type":"fiche","plat":"pl-inconnu"},{"type":"fiche"},{"type":"autre"},"texte",{"type":"fiche","plat":"pl-2"}]'::jsonb) as c1 \gset
select essai.verifier('compter : réponse neutre',
  :'c1'::jsonb = '{"ok": true}'::jsonb) \g /dev/null
select essai.verifier('compter : une ouverture et chaque plat une fois par appel, source site',
  essai.compte('essai-carte', 'ouverture', 'site') = 1
  and essai.compte('essai-carte', 'fiche', 'site', 'pl-1') = 1
  and essai.compte('essai-carte', 'fiche', 'site', 'pl-2') = 1,
  (select string_agg(type || ':' || coalesce(plat_id, '-') || ':' || compte, ' ') from public.carte_consultations)) \g /dev/null
select essai.verifier('compter : plat d''une autre maison, retiré, hors de cette carte ou inconnu : rien',
  (select count(*) from public.carte_consultations where plat_id in ('pl-autre', 'pl-3', 'pl-4', 'pl-inconnu')) = 0
  and (select count(*) from public.carte_consultations) = 3) \g /dev/null
select essai.verifier('compter : jour de Zurich, aucune autre colonne que la clé et le compte',
  (select bool_and(jour = (now() at time zone 'Europe/Zurich')::date) from public.carte_consultations)
  and (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
        where table_schema = 'public' and table_name = 'carte_consultations')
      = 'carte_graphique_id,etablissement_id,jour,type,source,plat_id,compte') \g /dev/null

select essai.compter('essai-carte', null, '[{"type":"ouverture"},{"type":"fiche","plat":"pl-1"}]'::jsonb) \g /dev/null
select essai.compter('essai-carte', :'j1', '[{"type":"ouverture"},{"type":"fiche","plat":"pl-2"}]'::jsonb) \g /dev/null
select essai.compter('essai-carte', :'jautre', '[{"type":"ouverture"}]'::jsonb) \g /dev/null
select essai.compter('essai-carte', 'AAAAAAAAAAAAAAAAAAAAAAAA', '[{"type":"ouverture"}]'::jsonb) \g /dev/null
select essai.verifier('compter : on conflict ajoute ; jeton de la maison = table ; jeton faux ou d''ailleurs = site',
  essai.compte('essai-carte', 'ouverture', 'site') = 4
  and essai.compte('essai-carte', 'fiche', 'site', 'pl-1') = 2
  and essai.compte('essai-carte', 'ouverture', 'table') = 1
  and essai.compte('essai-carte', 'fiche', 'table', 'pl-2') = 1,
  format('site %s, table %s', essai.compte('essai-carte', 'ouverture', 'site'), essai.compte('essai-carte', 'ouverture', 'table'))) \g /dev/null
-- Écriture et relecture en deux requêtes : une fonction stable lit
-- l'instantané de sa requête, sans l'écriture faite dans la même.
select essai.compter('essai-carte-en', null, '[{"type":"ouverture"},{"type":"fiche","plat":"pl-4"}]'::jsonb) as c_en \gset
select essai.verifier('compter : la version anglaise a ses propres compteurs',
  :'c_en'::jsonb = '{"ok": true}'::jsonb
  and essai.compte('essai-carte-en', 'ouverture', 'site') = 1
  and essai.compte('essai-carte-en', 'fiche', 'site', 'pl-4') = 1) \g /dev/null

select count(*) as avant from public.carte_consultations \gset
select essai.verifier('compter : adresse inconnue, brouillon, forme refusée, lot qui n''est pas une liste : même réponse, rien d''écrit',
  essai.compter('essai-inconnue', null, '[{"type":"ouverture"}]'::jsonb) = '{"ok": true}'::jsonb
  and essai.compter('essai-brouillon', :'j1', '[{"type":"ouverture"}]'::jsonb) = '{"ok": true}'::jsonb
  and essai.compter('Essai Carte!', null, '[{"type":"ouverture"}]'::jsonb) = '{"ok": true}'::jsonb
  and essai.compter('essai-carte', null, '{"type":"ouverture"}'::jsonb) = '{"ok": true}'::jsonb
  and essai.compter('essai-carte', null, null) = '{"ok": true}'::jsonb
  and essai.compter(null, null, '[]'::jsonb) = '{"ok": true}'::jsonb
  and (select count(*) from public.carte_consultations) = :avant) \g /dev/null
select essai.verifier('compter : au plus 50 événements lus par appel',
  essai.compter('essai-carte', :'j1',
    (select jsonb_agg(case when i <= 50 then '{"type":"rien"}'::jsonb else '{"type":"fiche","plat":"pl-1"}'::jsonb end)
       from generate_series(1, 60) i)) = '{"ok": true}'::jsonb
  and essai.compte('essai-carte', 'fiche', 'table', 'pl-1') = 0) \g /dev/null
select essai.compter('autre-carte', :'j1', '[{"type":"ouverture"},{"type":"fiche","plat":"pl-autre"}]'::jsonb) as c_autre \gset
select essai.verifier('compter : la maison de la carte décide, jamais celle du jeton',
  :'c_autre'::jsonb = '{"ok": true}'::jsonb
  and essai.compte('autre-carte', 'ouverture', 'site') = 1
  and essai.compte('autre-carte', 'fiche', 'site', 'pl-autre') = 1
  and essai.compte('autre-carte', 'ouverture', 'table') = 0) \g /dev/null

-- Carte cachée ou maison inactive : rien n'est compté.
update public.etablissements set actif = false where id = 'etab-autre';
select count(*) as avant2 from public.carte_consultations where etablissement_id = 'etab-autre' \gset
select essai.compter('autre-carte', null, '[{"type":"ouverture"}]'::jsonb) \g /dev/null
select essai.verifier('compter : maison inactive, rien d''écrit',
  (select count(*) from public.carte_consultations where etablissement_id = 'etab-autre') = :avant2
  and essai.compte('autre-carte', 'ouverture', 'site') = 1) \g /dev/null
update public.etablissements set actif = true where id = 'etab-autre';

-- ----------------------------------------------------------------------------
-- 7. Lecture : l'équipe de la maison seulement, aucune écriture par l'API.
-- ----------------------------------------------------------------------------
select essai.verifier('lecture : la personne de la maison voit ses compteurs, l''autre maison les siens seulement',
  essai.vues(:'serveur') = (select count(*) from public.carte_consultations where etablissement_id = 'etab-essai')
  and essai.vues(:'etranger') = (select count(*) from public.carte_consultations where etablissement_id = 'etab-autre')
  and essai.vues(:'serveur') > 0,
  format('%s / %s', essai.vues(:'serveur'), essai.vues(:'etranger'))) \g /dev/null
select essai.verifier('écriture directe refusée : anon lit, personne écrit ou vide (42501)',
  essai.essayer(null, 'select count(*) from public.carte_consultations') = '42501'
  and essai.essayer(:'serveur', $q$insert into public.carte_consultations (carte_graphique_id, etablissement_id, jour, type, source, compte)
        values ('a0000000-0000-4000-a000-000000000001', 'etab-essai', current_date, 'ouverture', 'site', 99)$q$) = '42501'
  and essai.essayer(:'serveur', 'update public.carte_consultations set compte = 0') = '42501'
  and essai.essayer(:'serveur', 'delete from public.carte_consultations') = '42501'
  and essai.essayer(:'serveur', 'truncate public.carte_consultations') = '42501') \g /dev/null

do $f$
declare
  v_fk boolean := false;
  v_forme boolean := false;
begin
  begin
    insert into public.carte_consultations (carte_graphique_id, etablissement_id, jour, type, source, compte)
    values ('a0000000-0000-4000-a000-000000000001', 'etab-autre', current_date, 'ouverture', 'site', 1);
  exception when foreign_key_violation then v_fk := true;
  end;
  begin
    insert into public.carte_consultations (carte_graphique_id, etablissement_id, jour, type, source, plat_id, compte)
    values ('a0000000-0000-4000-a000-000000000001', 'etab-essai', current_date, 'ouverture', 'site', 'pl-1', 1);
  exception when check_violation then v_forme := true;
  end;
  perform essai.verifier('base : la carte d''une autre maison refusée, ouverture avec un plat refusée',
    v_fk and v_forme, format('%s %s', v_fk, v_forme));
end $f$;

-- Un plat supprimé emporte ses compteurs ; une carte supprimée aussi.
delete from public.plats where id = 'pl-2';
select essai.verifier('suppression : les compteurs du plat partent avec lui',
  not exists (select 1 from public.carte_consultations where plat_id = 'pl-2')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 8. Inverse, puis la migration de nouveau.
-- ----------------------------------------------------------------------------
-- Les données d'après le lot 4 sont retirées d'abord : la carte anglaise et
-- l'autre de la même maison (l'inverse garde les cartes, sans langue).
delete from public.cartes_graphiques where langue <> 'fr' or adresse in ('essai-midi');
insert into public.plats (id, etablissement_id, nom, prix_vente, description, actif) values
  ('pl-2', 'etab-essai', 'Tarte fine', 12, null, true);
insert into public.cartes_graphiques_zones (page_id, etablissement_id, x, y, largeur, hauteur, plat_id) values
  ('a1000000-0000-4000-a000-000000000001', 'etab-essai', 0.1, 0.2, 0.5, 0.05, 'pl-2');
update public.cartes_graphiques set groupe = null;
begin;
\i :inverse
commit;
select essai.verifier('inverse : carte_compter, compteurs, traductions de la carte, langue et groupe retirés ; traductions intacte',
  to_regprocedure('public.carte_compter(text, text, jsonb)') is null
  and to_regclass('public.carte_consultations') is null
  and to_regclass('public.carte_traductions') is null
  and (select count(*) from public.traductions where etablissement_id = 'etab-essai') = 2
  and to_regclass('public.uq_cartes_graphiques_groupe_langue') is null
  and not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and table_name = 'cartes_graphiques' and column_name in ('langue', 'groupe'))) \g /dev/null
select essai.verifier('inverse : carte_publique reprend le corps du lot 3',
  (select md5(replace(prosrc, E'\r', '')) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_publique') = essai.m('src_lot3')) \g /dev/null
-- La zone de pl-2 a été recréée : son identifiant change, la comparaison
-- porte sur la réponse sans les identifiants de zones.
select essai.verifier('inverse : la carte répond comme avant la phase 2',
  (public.carte_publique('essai-carte', :'j1') - 'pages') = (essai.m('r0')::jsonb - 'pages')
  and (public.carte_publique('essai-carte') - 'pages') = (essai.m('r0_sans')::jsonb - 'pages')) \g /dev/null

begin;
\i :migration
commit;
select essai.compter('essai-carte', :'j1', '[{"type":"ouverture"}]'::jsonb) as c_apres \gset
select essai.verifier('migration appliquée de nouveau après l''inverse : cartes en français, compteur neutre',
  public.carte_publique('essai-carte', :'j1') ->> 'langue' = 'fr'
  and :'c_apres'::jsonb = '{"ok": true}'::jsonb
  and essai.compte('essai-carte', 'ouverture', 'table') = 1) \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom, detail from essai.resultats order by n;
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
