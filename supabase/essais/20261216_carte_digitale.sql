-- ============================================================================
-- Essai de 20261216_carte_digitale.sql, sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261216_carte_digitale.sql \
--     supabase/migrations/20261216_carte_digitale.sql \
--     supabase/migrations/20261216_carte_digitale.rollback.sql \
--     supabase/essais/20261216_carte_digitale.prerequis.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (hors dépôt).
-- Prérequis (:extra1) : user_peut_ouvrir, présente en prod mais absente de
-- l'export et du dépôt, recopiée de la prod (pg_get_functiondef, 16.12.2026) ;
-- l'essai compare l'empreinte des quatre fonctions d'aide à celle de la prod.
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. La migration est jouée sous postgres, comme en prod. Les appels
-- passent sous des personnes (request.jwt.claims, rôle authenticated) ou sous
-- anon ; les contrôles se lisent sous le superutilisateur. Un appel et sa
-- relecture ne partagent jamais la même requête. Chaque instruction de premier
-- niveau est sa propre transaction : now() avance de l'une à l'autre, ce qui
-- permet de publier « maintenant » deux fois de suite.
--
-- Deux maisons : A (consultant, patron, resp_cuisine, cuisinier, serveur) et
-- B (consultant, patron). Le consultant a les deux maisons.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;
set check_function_bodies = off;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
end $f$;

\set consultant 'a0000000-0000-4000-a000-000000000001'
\set patron_a   'a0000000-0000-4000-a000-000000000002'
\set resp_a     'a0000000-0000-4000-a000-000000000003'
\set cuisinier_a 'a0000000-0000-4000-a000-000000000004'
\set serveur_a  'a0000000-0000-4000-a000-000000000005'
\set patron_b   'a0000000-0000-4000-a000-000000000006'

-- Prérequis de la prod absent de l'export.
\i :extra1

create schema essai;
grant usage on schema essai to authenticated, anon;
create table essai.resultats (n serial primary key, nom text not null, ok boolean, detail text);
create table essai.memo (cle text primary key, valeur text);

create function essai.verifier(p_nom text, p_ok boolean, p_detail text default null) returns void
language sql security definer as $f$
  insert into essai.resultats (nom, ok, detail) values (p_nom, p_ok, p_detail);
$f$;

create function essai.noter(p_cle text, p_valeur text) returns void language sql as $f$
  insert into essai.memo (cle, valeur) values (p_cle, p_valeur)
  on conflict (cle) do update set valeur = excluded.valeur;
$f$;

create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;

-- Une requête sous une personne (ou anon si p_uid est nul) : le jsonb rendu,
-- ou {"erreur": sqlstate, "message": ...}.
create function essai.sous(p_uid text, p_sql text) returns jsonb language plpgsql as $f$
declare
  v jsonb;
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
    execute p_sql into v;
  exception when others then
    v := jsonb_build_object('erreur', sqlstate, 'message', sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v;
end $f$;

create function essai.etat(p_r jsonb) returns text language sql immutable as $f$
  select coalesce(p_r ->> 'erreur', 'ok');
$f$;

-- Nombre de lignes touchées par une écriture sous une personne : {"n": ...}.
create function essai.ecrire(p_uid text, p_sql text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('with w as (%s returning 1) select jsonb_build_object(''n'', count(*)) from w', p_sql));
$f$;

create function essai.n(p_r jsonb) returns int language sql immutable as $f$
  select (p_r ->> 'n')::int;
$f$;

create function essai.compter_sous(p_uid text, p_sql text) returns int language sql as $f$
  select (essai.sous(p_uid, format('select to_jsonb(count(*)) from (%s) x', p_sql)) #>> '{}')::int;
$f$;

-- Appel d'une fonction sous une personne, rendu en jsonb.
create function essai.appel(p_uid text, p_expr text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select to_jsonb(%s)', p_expr));
$f$;

-- Lectures (superutilisateur).
create function essai.statut(p_id text) returns text language sql stable as $f$
  select statut from public.cartes_digitales_versions where id::text = p_id;
$f$;
create function essai.ligne(p_id text) returns text language sql stable as $f$
  select md5(row(c.*)::text) from public.cartes_digitales c where id::text = p_id;
$f$;

-- Contenu valide : un volet, une rubrique, un article.
create function essai.article(p_plus jsonb default '{}'::jsonb) returns jsonb language sql volatile as $f$
  select jsonb_build_object(
    'id', gen_random_uuid(), 'plat_id', null, 'nom', 'Tartare de bœuf',
    'description', 'Couteau, câpres, frites maison', 'prix', jsonb_build_array(
      jsonb_build_object('libelle', '', 'chf', 34.5),
      jsonb_build_object('libelle', 'Grande', 'chf', 42)),
    'photo', 'https://example.ch/photo.jpg', 'regimes', '[]'::jsonb, 'en_avant', false) || p_plus;
$f$;
create function essai.rubrique(p_articles jsonb, p_plus jsonb default '{}'::jsonb) returns jsonb language sql volatile as $f$
  select jsonb_build_object('id', gen_random_uuid(), 'titre', 'Plats', 'articles', p_articles) || p_plus;
$f$;
create function essai.volet(p_rubriques jsonb, p_plus jsonb default '{}'::jsonb) returns jsonb language sql volatile as $f$
  select jsonb_build_object('id', gen_random_uuid(), 'titre', 'La carte', 'du', null, 'au', null,
                            'rubriques', p_rubriques) || p_plus;
$f$;
create function essai.contenu(p_volets jsonb) returns jsonb language sql immutable as $f$
  select jsonb_build_object('volets', p_volets);
$f$;
create function essai.avec_article(p_article jsonb) returns jsonb language sql volatile as $f$
  select essai.contenu(jsonb_build_array(essai.volet(jsonb_build_array(essai.rubrique(jsonb_build_array(p_article))))));
$f$;
create function essai.valide(p_c jsonb) returns boolean language sql stable as $f$
  select public.carte_digitale_contenu_valide(p_c);
$f$;

-- Les objets de la migration.
create function essai.tables_neuves() returns text[] language sql immutable as $f$
  select array['cartes_digitales', 'carte_digitale_etats', 'carte_digitale_suggestions'];
$f$;
create function essai.fonctions_neuves() returns setof oid language sql stable as $f$
  select p.oid from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('carte_digitale_jour_zurich', 'carte_digitale_contenu_valide', 'cartes_digitales_garde',
                       'carte_digitale_etats_garde', 'carte_digitale_suggestions_garde', 'carte_digitale_version_geree',
                       'carte_digitale_publier', 'carte_digitale_deprogrammer', 'carte_digitale_dupliquer',
                       'carte_digitale_restaurer', 'carte_digitale_poser_etat');
$f$;
create function essai.objets_presents() returns int language sql stable as $f$
  select (select count(*)::int from essai.fonctions_neuves())
       + (select count(*)::int from pg_class c
           where c.relnamespace = 'public'::regnamespace
             and c.relname = any (essai.tables_neuves() || array['cartes_digitales_versions']));
$f$;

-- Maisons, personnes, plats.
insert into public.etablissements (id, nom) values ('essai-a', 'Maison A'), ('essai-b', 'Maison B');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'consultant',  'consultant@essai.invalid',  'Consultant',  'consultant',   array['essai-a', 'essai-b'], true),
  (:'patron_a',    'patron-a@essai.invalid',    'Patron A',    'patron',       array['essai-a'],            true),
  (:'resp_a',      'resp-a@essai.invalid',      'Resp A',      'resp_cuisine', array['essai-a'],            true),
  (:'cuisinier_a', 'cuisinier-a@essai.invalid', 'Cuisinier A', 'cuisinier',    array['essai-a'],            true),
  (:'serveur_a',   'serveur-a@essai.invalid',   'Serveur A',   'serveur',      array['essai-a'],            true),
  (:'patron_b',    'patron-b@essai.invalid',    'Patron B',    'patron',       array['essai-b'],            true);
insert into public.plats (id, etablissement_id, nom, categorie, actif) values
  ('plat-a1', 'essai-a', 'Tartare', 'Plats', true),
  ('plat-b1', 'essai-b', 'Rösti', 'Plats', true);
select essai.noter('consultant', :'consultant'), essai.noter('patron_a', :'patron_a'), essai.noter('resp_a', :'resp_a'),
       essai.noter('cuisinier_a', :'cuisinier_a'), essai.noter('serveur_a', :'serveur_a'),
       essai.noter('patron_b', :'patron_b') \g /dev/null

-- ----------------------------------------------------------------------------
-- 0. Fonctions d'aide : mêmes corps qu'en prod (md5 de pg_get_functiondef,
--    relevés le 16.12.2026 en lecture seule).
-- ----------------------------------------------------------------------------
select essai.verifier('aide identique à la prod : ' || x.fn,
  md5(pg_get_functiondef(x.fn::regprocedure)) = x.md5, md5(pg_get_functiondef(x.fn::regprocedure)))
  from (values
    ('public.current_user_role()',                   '179dbbe42b89e2a5404395dfc3059381'),
    ('public.user_can_access_etab(text)',            'c4dfa112d17e88a26d72b24f006434d2'),
    ('public.user_peut_gerer(text, text[])',         'a480502176299937c63444fc20b49dae'),
    ('public.user_peut_ouvrir(text, text[])',        '36c2a1c68645006eb0040540e2c3a208')
  ) as x(fn, md5) \g /dev/null

-- ----------------------------------------------------------------------------
-- 1. Migration, deux fois (idempotence), sous postgres comme en prod.
-- ----------------------------------------------------------------------------
select essai.verifier('départ : aucun objet de la migration', essai.objets_presents() = 0, essai.objets_presents()::text) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration appliquée : 11 fonctions, 3 tables, 1 vue', essai.objets_presents() = 15, essai.objets_presents()::text) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration rejouée : acceptée, mêmes objets', essai.objets_presents() = 15, essai.objets_presents()::text) \g /dev/null

-- ----------------------------------------------------------------------------
-- 2. Relecture statique.
-- ----------------------------------------------------------------------------
select essai.verifier('RLS active sur les 3 tables neuves',
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace
     and c.relname = any (essai.tables_neuves()) and c.relrowsecurity) = 3) \g /dev/null

select essai.verifier('anon : aucun droit sur les 3 tables ni sur la vue',
  not exists (select 1 from unnest(essai.tables_neuves() || array['cartes_digitales_versions']) t,
                unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) d
               where has_table_privilege('anon', 'public.' || t, d))) \g /dev/null

select essai.verifier('authenticated : ni truncate, ni references, ni trigger ; aucune suppression d''un état',
  not exists (select 1 from unnest(essai.tables_neuves()) t,
                unnest(array['TRUNCATE', 'REFERENCES', 'TRIGGER']) d
               where has_table_privilege('authenticated', 'public.' || t, d))
  and not has_table_privilege('authenticated', 'public.carte_digitale_etats', 'DELETE')
  and has_table_privilege('authenticated', 'public.carte_digitale_etats', 'INSERT')
  and has_table_privilege('authenticated', 'public.cartes_digitales', 'DELETE')
  and has_table_privilege('authenticated', 'public.cartes_digitales_versions', 'SELECT')
  and not has_table_privilege('authenticated', 'public.cartes_digitales_versions', 'INSERT')) \g /dev/null

select essai.verifier('politiques : toutes pour authenticated, aucune de suppression sur les états',
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename = any (essai.tables_neuves())
                and (roles <> array['authenticated']::name[] or cmd = 'ALL'
                     or (tablename = 'carte_digitale_etats' and cmd = 'DELETE')))
  and (select count(*) from pg_policies where schemaname = 'public' and tablename = any (essai.tables_neuves())) = 11,
  (select string_agg(tablename || '.' || policyname || ':' || cmd, ', ') from pg_policies
    where schemaname = 'public' and tablename = any (essai.tables_neuves()))) \g /dev/null

select essai.verifier('politiques : auth.uid passe par les aides (aucune comparaison directe sans cast)',
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename = any (essai.tables_neuves())
                and (coalesce(qual, '') || coalesce(with_check, '')) like '%auth.uid()%'
                and (coalesce(qual, '') || coalesce(with_check, '')) not like '%auth.uid())::text%')) \g /dev/null

select essai.verifier('anon et public n''exécutent aucune fonction neuve ; search_path posé ; aucune en security definer ; propriétaire postgres',
  (select count(*) from essai.fonctions_neuves()) = 11
  and not exists (select 1 from pg_proc p where p.oid in (select essai.fonctions_neuves())
                    and has_function_privilege('anon', p.oid, 'execute'))
  and not exists (select 1 from pg_proc p where p.oid in (select essai.fonctions_neuves())
                    and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) x where x.grantee = 0)))
  and not exists (select 1 from pg_proc p where p.oid in (select essai.fonctions_neuves())
                    and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))
  and not exists (select 1 from pg_proc p where p.oid in (select essai.fonctions_neuves()) and p.prosecdef)
  and (select bool_and(pg_get_userbyid(p.proowner) = 'postgres') from pg_proc p where p.oid in (select essai.fonctions_neuves())),
  (select string_agg(p.proname, ', ') from pg_proc p where p.oid in (select essai.fonctions_neuves())
     and has_function_privilege('anon', p.oid, 'execute'))) \g /dev/null

select essai.verifier('authenticated exécute les cinq fonctions du contrat et les deux aides des contraintes',
  (select bool_and(has_function_privilege('authenticated', x::regprocedure, 'execute')) from unnest(array[
    'public.carte_digitale_publier(uuid, timestamptz)', 'public.carte_digitale_deprogrammer(uuid)',
    'public.carte_digitale_dupliquer(uuid, text)', 'public.carte_digitale_restaurer(uuid, timestamptz)',
    'public.carte_digitale_poser_etat(text, uuid, text, boolean, boolean)',
    'public.carte_digitale_contenu_valide(jsonb)', 'public.carte_digitale_jour_zurich(timestamptz)']) x)) \g /dev/null

select essai.verifier('vue cartes_digitales_versions en security_invoker, propriétaire postgres',
  (select 'security_invoker=true' = any (c.reloptions) and pg_get_userbyid(c.relowner) = 'postgres'
     from pg_class c where c.oid = 'public.cartes_digitales_versions'::regclass)) \g /dev/null

select essai.verifier('index sur chaque clé étrangère des tables neuves',
  not exists (
    select 1 from pg_constraint k
     where k.contype = 'f' and k.conrelid::regclass::text = any (essai.tables_neuves())
       and not exists (select 1 from pg_index i
                        where i.indrelid = k.conrelid
                          and (i.indkey::int2[])[0:cardinality(k.conkey) - 1] = k.conkey)),
  (select string_agg(k.conname, ', ') from pg_constraint k
    where k.contype = 'f' and k.conrelid::regclass::text = any (essai.tables_neuves())
      and not exists (select 1 from pg_index i where i.indrelid = k.conrelid
                       and (i.indkey::int2[])[0:cardinality(k.conkey) - 1] = k.conkey))) \g /dev/null

-- ----------------------------------------------------------------------------
-- 3. Anonyme : ne lit rien, n'exécute rien.
-- ----------------------------------------------------------------------------
select essai.verifier('anon : lire ' || t || ' refusé (42501)',
  essai.etat(essai.sous(null, format('select to_jsonb(count(*)) from public.%I', t))) = '42501')
  from unnest(essai.tables_neuves() || array['cartes_digitales_versions']) t \g /dev/null

select essai.verifier('anon : exécuter ' || x || ' refusé (42501)', essai.etat(essai.appel(null, x)) = '42501')
  from unnest(array[
    'public.carte_digitale_publier(gen_random_uuid(), null)',
    'public.carte_digitale_deprogrammer(gen_random_uuid())',
    'public.carte_digitale_dupliquer(gen_random_uuid(), null)',
    'public.carte_digitale_restaurer(gen_random_uuid(), null)',
    'public.carte_digitale_poser_etat(''essai-a'', gen_random_uuid(), null, true, null)',
    'public.carte_digitale_contenu_valide(''{}''::jsonb)',
    'public.carte_digitale_jour_zurich(now())',
    'public.carte_digitale_version_geree(gen_random_uuid())']) x \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. Versions : créer et modifier.
-- ----------------------------------------------------------------------------
select essai.noter('contenu', essai.avec_article(essai.article(jsonb_build_object('plat_id', 'plat-a1')))::text) \g /dev/null

select essai.noter('r', essai.sous(essai.m('resp_a'), format(
  $$insert into public.cartes_digitales (etablissement_id, titre, contenu, cree_par, cree_le)
    values ('essai-a', 'Carte d''hiver', %L::jsonb, 'quelqu-un', '2001-01-01') returning to_jsonb(id)$$,
  essai.m('contenu')))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : créer une version accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.noter('v1', essai.m('r')::jsonb #>> '{}') \g /dev/null

select essai.verifier('auteur et date posés par la base, pas par le client ; statut brouillon',
  (select cree_par = essai.m('resp_a') and modifie_par = essai.m('resp_a') and cree_le > now() - interval '1 hour'
     from public.cartes_digitales where id::text = essai.m('v1'))
  and essai.statut(essai.m('v1')) = 'brouillon') \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set titre = 'Carte d''hiver 2026' where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : modifier un brouillon accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('cuisinier_a'),
  $$insert into public.cartes_digitales (etablissement_id, titre) values ('essai-a', 'Cuisinier')$$)::text) \g /dev/null
select essai.verifier('cuisinier de A : créer une version refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('serveur_a'),
  $$insert into public.cartes_digitales (etablissement_id, titre) values ('essai-a', 'Serveur')$$)::text) \g /dev/null
select essai.verifier('serveur de A : créer une version refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('cuisinier_a'), format(
  $$update public.cartes_digitales set titre = 'Pirate' where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('cuisinier de A : modifier une version refusé (aucune ligne)', essai.n(essai.m('r')::jsonb) = 0, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('serveur_a'), format(
  $$delete from public.cartes_digitales where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('serveur de A : supprimer une version refusé (aucune ligne)', essai.n(essai.m('r')::jsonb) = 0, essai.m('r')) \g /dev/null

select essai.verifier('cuisinier et serveur de A lisent les versions de A',
  essai.compter_sous(essai.m('cuisinier_a'), $$select 1 from public.cartes_digitales_versions$$) = 1
  and essai.compter_sous(essai.m('serveur_a'), $$select 1 from public.cartes_digitales$$) = 1) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_b'),
  $$insert into public.cartes_digitales (etablissement_id, titre) values ('essai-a', 'Intrus')$$)::text) \g /dev/null
select essai.verifier('patron de B : créer une version pour A refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.sous(essai.m('patron_b'),
  $$insert into public.cartes_digitales (etablissement_id, titre) values ('essai-b', 'Carte de B') returning to_jsonb(id)$$)::text) \g /dev/null
select essai.verifier('patron de B : créer une version pour B accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.noter('b1', essai.m('r')::jsonb #>> '{}') \g /dev/null

select essai.verifier('patron de B : ne voit rien de A ; le patron de A rien de B',
  essai.compter_sous(essai.m('patron_b'), $$select 1 from public.cartes_digitales_versions where etablissement_id = 'essai-a'$$) = 0
  and essai.compter_sous(essai.m('patron_b'), $$select 1 from public.cartes_digitales$$) = 1
  and essai.compter_sous(essai.m('patron_a'), $$select 1 from public.cartes_digitales where etablissement_id = 'essai-b'$$) = 0) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_b'), format(
  $$update public.cartes_digitales set titre = 'Pirate' where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('patron de B : modifier une version de A refusé (aucune ligne)', essai.n(essai.m('r')::jsonb) = 0, essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('patron_b'), format('public.carte_digitale_publier(%L, null)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('patron de B : publier une version de A refusé (P0002, introuvable)',
  essai.etat(essai.m('r')::jsonb) = 'P0002' and essai.statut(essai.m('v1')) = 'brouillon', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'), format(
  $$update public.cartes_digitales set etablissement_id = 'essai-b' where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('changer la maison d''un brouillon refusé, même au consultant (42501)',
  essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set restauree_de = %L where id = %L$$, essai.m('b1'), essai.m('v1')))::text) \g /dev/null
select essai.verifier('poser la provenance après coup refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

-- Patron de A (défaut) et cuisinier avec la case « gérer » posée sur lui.
select essai.noter('r', essai.sous(essai.m('patron_a'),
  $$insert into public.cartes_digitales (etablissement_id, titre) values ('essai-a', 'Brouillon du patron') returning to_jsonb(id)$$)::text) \g /dev/null
select essai.verifier('patron de A : créer une version accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.noter('vp', essai.m('r')::jsonb #>> '{}') \g /dev/null

insert into public.permissions_utilisateurs (user_id, perms) values (:'cuisinier_a', '{"manage:recettes": true}');
select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format('public.carte_digitale_dupliquer(%L, ''Copie du cuisinier'')', essai.m('vp')))::text) \g /dev/null
select essai.verifier('cuisinier avec la case « gérer » posée sur lui : dupliquer accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.noter('vc', essai.m('r')::jsonb #>> '{}') \g /dev/null
delete from public.permissions_utilisateurs where user_id = :'cuisinier_a';

select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format('public.carte_digitale_dupliquer(%L, null)', essai.m('vp')))::text) \g /dev/null
select essai.verifier('cuisinier sans case : dupliquer refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 5. Publier, programmer, déprogrammer ; statuts.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format('public.carte_digitale_publier(%L, null)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('cuisinier de A : publier refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_publier(%L, now() - interval ''1 minute'')', essai.m('v1')))::text) \g /dev/null
select essai.verifier('publier à une date passée refusé (22023)',
  essai.etat(essai.m('r')::jsonb) = '22023' and essai.statut(essai.m('v1')) = 'brouillon', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_publier(%L, null)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : publier maintenant, réponse {id, mise_en_ligne_le, statut publiee}',
  essai.etat(essai.m('r')::jsonb) = 'ok'
  and (essai.m('r')::jsonb ->> 'statut') = 'publiee' and (essai.m('r')::jsonb ->> 'id') = essai.m('v1')
  and (essai.m('r')::jsonb ->> 'mise_en_ligne_le') is not null
  and (select array_agg(k order by k) from jsonb_object_keys(essai.m('r')::jsonb) k) = array['id', 'mise_en_ligne_le', 'statut'],
  essai.m('r')) \g /dev/null
select essai.verifier('v1 publiée', essai.statut(essai.m('v1')) = 'publiee', essai.statut(essai.m('v1'))) \g /dev/null

select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_publier(%L, null)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('publier une version déjà en ligne refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null

-- Gel d'une version en ligne.
select essai.noter('ligne_v1', essai.ligne(essai.m('v1'))) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set titre = 'Retouche' where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('version en ligne : changer le titre refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('consultant'), format(
  $$update public.cartes_digitales set contenu = '{"volets": []}' where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('version en ligne : changer le contenu refusé, même au consultant (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set mise_en_ligne_le = null where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('version en ligne : retirer la date refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_deprogrammer(%L)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('version en ligne : déprogrammer refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$delete from public.cartes_digitales where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('version en ligne : supprimer refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.verifier('version en ligne intacte après les refus', essai.ligne(essai.m('v1')) = essai.m('ligne_v1')) \g /dev/null

-- Dupliquer garde les id.
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_dupliquer(%L, null)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : dupliquer la version en ligne accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.noter('v2', essai.m('r')::jsonb #>> '{}') \g /dev/null
select essai.verifier('dupliquer : brouillon, même contenu (mêmes id d''articles), même titre, sans provenance',
  (select d.contenu = s.contenu and d.titre = s.titre and d.mise_en_ligne_le is null and d.restauree_de is null
          and d.cree_par = essai.m('resp_a')
     from public.cartes_digitales d, public.cartes_digitales s
    where d.id::text = essai.m('v2') and s.id::text = essai.m('v1'))
  and essai.statut(essai.m('v2')) = 'brouillon') \g /dev/null

-- Programmer, puis même heure refusée, puis déprogrammer.
select essai.noter('heure', (date_trunc('minute', now()) + interval '2 days')::text) \g /dev/null
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_publier(%L, %L::timestamptz)', essai.m('v2'), essai.m('heure')))::text) \g /dev/null
select essai.verifier('programmer dans deux jours : statut programmee',
  essai.etat(essai.m('r')::jsonb) = 'ok' and (essai.m('r')::jsonb ->> 'statut') = 'programmee'
  and essai.statut(essai.m('v2')) = 'programmee', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_publier(%L, %L::timestamptz)', essai.m('vp'), essai.m('heure')))::text) \g /dev/null
select essai.verifier('deux versions de A à la même heure refusé (23505)', essai.etat(essai.m('r')::jsonb) = '23505', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('patron_b'), format('public.carte_digitale_publier(%L, %L::timestamptz)', essai.m('b1'), essai.m('heure')))::text) \g /dev/null
select essai.verifier('même heure dans une autre maison accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set titre = 'Carte d''hiver, programmée' where id = %L$$, essai.m('v2')))::text) \g /dev/null
select essai.verifier('version programmée : modifier le titre accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$delete from public.cartes_digitales where id = %L$$, essai.m('v2')))::text) \g /dev/null
select essai.verifier('version programmée : supprimer refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set mise_en_ligne_le = now() - interval '1 day' where id = %L$$, essai.m('v2')))::text) \g /dev/null
select essai.verifier('version programmée : dater dans le passé par écriture directe refusé (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format('public.carte_digitale_deprogrammer(%L)', essai.m('v2')))::text) \g /dev/null
select essai.verifier('cuisinier de A : déprogrammer refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

-- Quatre statuts : v0 archivée (publiée avant v1), v1 publiée, v2 programmée,
-- vp brouillon. Pour cela, v3 publiée maintenant rend v1 archivée.
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_dupliquer(%L, ''Carte du jour'')', essai.m('v1')))::text) \g /dev/null
select essai.noter('v3', essai.m('r')::jsonb #>> '{}') \g /dev/null
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_publier(%L, null)', essai.m('v3')))::text) \g /dev/null
select essai.verifier('publier une seconde version maintenant accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.verifier('statuts justes sur quatre versions : archivee, publiee, programmee, brouillon',
  essai.statut(essai.m('v1')) = 'archivee' and essai.statut(essai.m('v3')) = 'publiee'
  and essai.statut(essai.m('v2')) = 'programmee' and essai.statut(essai.m('vp')) = 'brouillon',
  concat_ws(' ', essai.statut(essai.m('v1')), essai.statut(essai.m('v3')), essai.statut(essai.m('v2')), essai.statut(essai.m('vp')))) \g /dev/null
select essai.verifier('statut lu par l''équipe : le cuisinier voit les mêmes statuts',
  (essai.sous(essai.m('cuisinier_a'), format(
     $$select to_jsonb(array_agg(statut order by statut)) from public.cartes_digitales_versions where id in (%L, %L, %L, %L)$$,
     essai.m('v1'), essai.m('v3'), essai.m('v2'), essai.m('vp'))))
  = '["archivee", "brouillon", "programmee", "publiee"]'::jsonb) \g /dev/null
select essai.verifier('statut de B indépendant de A : B programmée',
  essai.statut(essai.m('b1')) = 'programmee') \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set titre = 'Retouche' where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('version archivée : modifier refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$delete from public.cartes_digitales where id = %L$$, essai.m('v1')))::text) \g /dev/null
select essai.verifier('version archivée : supprimer refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_deprogrammer(%L)', essai.m('v2')))::text) \g /dev/null
select essai.verifier('déprogrammer : réponse {id, mise_en_ligne_le null, statut brouillon}',
  essai.m('r')::jsonb = jsonb_build_object('id', essai.m('v2'), 'mise_en_ligne_le', null, 'statut', 'brouillon')
  and essai.statut(essai.m('v2')) = 'brouillon', essai.m('r')) \g /dev/null
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_deprogrammer(%L)', essai.m('v2')))::text) \g /dev/null
select essai.verifier('déprogrammer un brouillon refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 6. Restaurer.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_restaurer(%L, null)', essai.m('v3')))::text) \g /dev/null
select essai.verifier('restaurer la version publiée refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_restaurer(%L, null)', essai.m('vp')))::text) \g /dev/null
select essai.verifier('restaurer un brouillon refusé (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null
select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format('public.carte_digitale_restaurer(%L, null)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('cuisinier de A : restaurer refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_restaurer(%L, now() - interval ''1 hour'')', essai.m('v1')))::text) \g /dev/null
select essai.verifier('restaurer à une date passée refusé (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null

select essai.noter('ligne_v1', essai.ligne(essai.m('v1'))) \g /dev/null
select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_restaurer(%L, null)', essai.m('v1')))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : restaurer l''archive maintenant accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.noter('v4', essai.m('r')::jsonb #>> '{}') \g /dev/null
select essai.verifier('restaurer : nouvelle ligne publiée, restauree_de posé, même contenu ; archive intacte ; l''ancienne publiée archivée',
  (select r.restauree_de = s.id and r.contenu = s.contenu and r.titre = s.titre and r.mise_en_ligne_le <= now()
     from public.cartes_digitales r, public.cartes_digitales s
    where r.id::text = essai.m('v4') and s.id::text = essai.m('v1'))
  and essai.statut(essai.m('v4')) = 'publiee' and essai.statut(essai.m('v1')) = 'archivee'
  and essai.statut(essai.m('v3')) = 'archivee'
  and essai.ligne(essai.m('v1')) = essai.m('ligne_v1')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('resp_a'), format('public.carte_digitale_restaurer(%L, %L::timestamptz)',
  essai.m('v3'), (date_trunc('minute', now()) + interval '3 days')::text))::text) \g /dev/null
select essai.verifier('restaurer une archive pour dans trois jours : version programmée avec provenance',
  essai.etat(essai.m('r')::jsonb) = 'ok'
  and essai.statut(essai.m('r')::jsonb #>> '{}') = 'programmee'
  and (select restauree_de::text = essai.m('v3') from public.cartes_digitales where id::text = (essai.m('r')::jsonb #>> '{}')),
  essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$insert into public.cartes_digitales (etablissement_id, titre, restauree_de) values ('essai-a', 'Fausse provenance', %L)$$,
  essai.m('vp')))::text) \g /dev/null
select essai.verifier('écriture directe : provenance vers un brouillon refusée (55000)', essai.etat(essai.m('r')::jsonb) = '55000', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'), format(
  $$insert into public.cartes_digitales (etablissement_id, titre, restauree_de) values ('essai-b', 'Autre maison', %L)$$,
  essai.m('v1')))::text) \g /dev/null
select essai.verifier('écriture directe : provenance d''une autre maison refusée',
  essai.etat(essai.m('r')::jsonb) in ('55000', '23503'), essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'),
  $$insert into public.cartes_digitales (etablissement_id, titre, mise_en_ligne_le) values ('essai-a', 'Antidatée', now() - interval '1 day')$$)::text) \g /dev/null
select essai.verifier('écriture directe : créer une version antidatée refusé (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 7. Suppression d'un brouillon ; une programmée après déprogrammation.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$delete from public.cartes_digitales where id = %L$$, essai.m('vc')))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : supprimer un brouillon accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('patron_b'), format('public.carte_digitale_deprogrammer(%L)', essai.m('b1')))::text) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('patron_b'), format(
  $$delete from public.cartes_digitales where id = %L$$, essai.m('b1')))::text) \g /dev/null
select essai.verifier('patron de B : programmée déprogrammée puis supprimée', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 8. Contenu (C-5).
-- ----------------------------------------------------------------------------
select essai.verifier('contenu valide : un volet, une rubrique, un article', essai.valide(essai.m('contenu')::jsonb)) \g /dev/null
select essai.verifier('contenu valide : aucun volet', essai.valide('{"volets": []}')) \g /dev/null
select essai.verifier('contenu valide : volet daté, article sans prix ni photo ni description, régimes, en avant',
  essai.valide(essai.contenu(jsonb_build_array(essai.volet(jsonb_build_array(essai.rubrique(jsonb_build_array(
    essai.article('{"prix": [], "photo": null, "description": null, "regimes": ["vegetarien", "sans_gluten"], "en_avant": true}')))),
    '{"du": "2027-02-14", "au": "2027-02-14"}'))))) \g /dev/null
select essai.verifier('contenu valide : six prix, chf 0 et 10000, libellé de 40',
  essai.valide(essai.avec_article(essai.article(jsonb_build_object('prix', jsonb_build_array(
    jsonb_build_object('libelle', repeat('x', 40), 'chf', 0), jsonb_build_object('libelle', 'b', 'chf', 10000),
    jsonb_build_object('libelle', 'c', 'chf', 1.5), jsonb_build_object('libelle', 'd', 'chf', 2.25),
    jsonb_build_object('libelle', 'e', 'chf', 3), jsonb_build_object('libelle', 'f', 'chf', 4)))))) ) \g /dev/null
select essai.verifier('contenu valide : plafonds atteints sans les dépasser (12 volets, 40 rubriques, 150 articles)',
  essai.valide(essai.contenu((select jsonb_agg(essai.volet('[]')) from generate_series(1, 12))))
  and essai.valide(essai.contenu(jsonb_build_array(essai.volet((select jsonb_agg(essai.rubrique('[]')) from generate_series(1, 40))))))
  and essai.valide(essai.contenu(jsonb_build_array(essai.volet(jsonb_build_array(essai.rubrique(
        (select jsonb_agg(essai.article()) from generate_series(1, 150))))))))) \g /dev/null

select essai.verifier('contenu refusé : ' || x.nom, not coalesce(essai.valide(x.c), false), left(x.c::text, 200))
  from (values
    ('nul',                               null::jsonb),
    ('tableau au premier niveau',         '[]'::jsonb),
    ('clé inconnue au premier niveau',    '{"volets": [], "cout": 1}'::jsonb),
    ('volets absent',                     '{}'::jsonb),
    ('volets n''est pas un tableau',      '{"volets": {}}'::jsonb),
    ('clé inconnue dans un volet',        essai.contenu(jsonb_build_array(essai.volet('[]', '{"notes": "x"}')))),
    ('clé absente dans un volet',         essai.contenu(jsonb_build_array(essai.volet('[]') - 'au'))),
    ('clé inconnue dans une rubrique',    essai.contenu(jsonb_build_array(essai.volet(jsonb_build_array(essai.rubrique('[]', '{"cout": 3}')))))),
    ('clé inconnue dans un article (cout)', essai.avec_article(essai.article('{"cout": 12.5}'))),
    ('clé inconnue dans un article (notes)', essai.avec_article(essai.article('{"notes": "fournisseur"}'))),
    ('clé absente dans un article',       essai.avec_article(essai.article() - 'en_avant')),
    ('clé inconnue dans un prix',         essai.avec_article(essai.article('{"prix": [{"libelle": "", "chf": 5, "marge": 3}]}'))),
    ('prix sans libellé',                 essai.avec_article(essai.article('{"prix": [{"chf": 5}]}'))),
    ('prix négatif',                      essai.avec_article(essai.article('{"prix": [{"libelle": "", "chf": -1}]}'))),
    ('prix au-dessus de 10 000',          essai.avec_article(essai.article('{"prix": [{"libelle": "", "chf": 10000.01}]}'))),
    ('prix à trois décimales',            essai.avec_article(essai.article('{"prix": [{"libelle": "", "chf": 1.234}]}'))),
    ('prix en texte',                     essai.avec_article(essai.article('{"prix": [{"libelle": "", "chf": "12"}]}'))),
    ('libellé de 41 caractères',          essai.avec_article(essai.article(jsonb_build_object('prix', jsonb_build_array(jsonb_build_object('libelle', repeat('x', 41), 'chf', 1)))))),
    ('sept prix',                         essai.avec_article(essai.article(jsonb_build_object('prix', (select jsonb_agg(jsonb_build_object('libelle', '', 'chf', 1)) from generate_series(1, 7)))))),
    ('photo en http://',                  essai.avec_article(essai.article('{"photo": "http://example.ch/p.jpg"}'))),
    ('photo de 501 caractères',           essai.avec_article(essai.article(jsonb_build_object('photo', 'https://example.ch/' || repeat('a', 482))))),
    ('photo avec une espace',             essai.avec_article(essai.article('{"photo": "https://example.ch/a b.jpg"}'))),
    ('régime inconnu',                    essai.avec_article(essai.article('{"regimes": ["halal"]}'))),
    ('régime en double',                  essai.avec_article(essai.article('{"regimes": ["vegetarien", "vegetarien"]}'))),
    ('en_avant en texte',                 essai.avec_article(essai.article('{"en_avant": "oui"}'))),
    ('id d''article qui n''est pas un uuid', essai.avec_article(essai.article('{"id": "article-1"}'))),
    ('nom vide',                          essai.avec_article(essai.article('{"nom": "   "}'))),
    ('nom de 121 caractères',             essai.avec_article(essai.article(jsonb_build_object('nom', repeat('n', 121))))),
    ('description de 601 caractères',     essai.avec_article(essai.article(jsonb_build_object('description', repeat('d', 601))))),
    ('plat_id vide',                      essai.avec_article(essai.article('{"plat_id": ""}'))),
    ('titre de volet de 81 caractères',   essai.contenu(jsonb_build_array(essai.volet('[]', jsonb_build_object('titre', repeat('t', 81)))))),
    ('titre de rubrique vide',            essai.contenu(jsonb_build_array(essai.volet(jsonb_build_array(essai.rubrique('[]', '{"titre": ""}')))))),
    ('du sans au',                        essai.contenu(jsonb_build_array(essai.volet('[]', '{"du": "2027-02-14"}')))),
    ('au avant du',                       essai.contenu(jsonb_build_array(essai.volet('[]', '{"du": "2027-02-14", "au": "2027-02-13"}')))),
    ('date impossible (30 février)',      essai.contenu(jsonb_build_array(essai.volet('[]', '{"du": "2027-02-30", "au": "2027-03-01"}')))),
    ('date au mauvais format',            essai.contenu(jsonb_build_array(essai.volet('[]', '{"du": "14.02.2027", "au": "15.02.2027"}')))),
    ('13 volets',                         essai.contenu((select jsonb_agg(essai.volet('[]')) from generate_series(1, 13)))),
    ('41 rubriques',                      essai.contenu(jsonb_build_array(essai.volet((select jsonb_agg(essai.rubrique('[]')) from generate_series(1, 41)))))),
    ('151 articles',                      essai.contenu(jsonb_build_array(essai.volet(jsonb_build_array(essai.rubrique(
                                            (select jsonb_agg(essai.article()) from generate_series(1, 151)))))))),
    ('plus de 400 Ko',                    essai.contenu(jsonb_build_array(essai.volet((select jsonb_agg(essai.rubrique(
                                            (select jsonb_agg(essai.article(jsonb_build_object('description', repeat('é', 600)))) from generate_series(1, 20))))
                                            from generate_series(1, 40))))))
  ) as x(nom, c) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$update public.cartes_digitales set contenu = %L::jsonb where id = %L$$,
  essai.avec_article(essai.article('{"cout": 12.5}')), essai.m('vp')))::text) \g /dev/null
select essai.verifier('contenu refusé par la table : clé cout dans un article (23514)', essai.etat(essai.m('r')::jsonb) = '23514', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$insert into public.cartes_digitales (etablissement_id, titre, contenu) values ('essai-a', 'x', %L::jsonb)$$,
  essai.avec_article(essai.article('{"photo": "http://example.ch/p.jpg"}'))))::text) \g /dev/null
select essai.verifier('contenu refusé par la table : photo en http:// (23514)', essai.etat(essai.m('r')::jsonb) = '23514', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('resp_a'),
  $$insert into public.cartes_digitales (etablissement_id, titre) values ('essai-a', '   ')$$)::text) \g /dev/null
select essai.verifier('titre de version vide refusé (23514)', essai.etat(essai.m('r')::jsonb) = '23514', essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 9. État du jour (C-9).
-- ----------------------------------------------------------------------------
select essai.verifier('jour de Zurich : ' || x.nom, public.carte_digitale_jour_zurich(x.t::timestamptz) = x.j::date,
                      public.carte_digitale_jour_zurich(x.t::timestamptz)::text)
  from (values
    ('16.12 à 22 h 59 UTC : encore le 16',  '2026-12-16 22:59:59+00', '2026-12-16'),
    ('16.12 à 23 h 00 UTC : déjà le 17',    '2026-12-16 23:00:00+00', '2026-12-17'),
    ('17.12 à 00 h 30 UTC : le 17',         '2026-12-17 00:30:00+00', '2026-12-17'),
    ('été, 21 h 59 UTC : encore le 1er',    '2026-07-01 21:59:59+00', '2026-07-01'),
    ('été, 22 h 00 UTC : déjà le 2',        '2026-07-01 22:00:00+00', '2026-07-02')
  ) as x(nom, t, j) \g /dev/null

select essai.noter('art', gen_random_uuid()::text) \g /dev/null
select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format(
  'public.carte_digitale_poser_etat(''essai-a'', %L::uuid, ''plat-a1'', true, null)', essai.m('art')))::text) \g /dev/null
select essai.verifier('cuisinier de A : épuisé posé pour le jour de Zurich pris par la base',
  essai.etat(essai.m('r')::jsonb) = 'ok'
  and (essai.m('r')::jsonb ->> 'epuise')::boolean
  and (essai.m('r')::jsonb ->> 'epuise_le') = public.carte_digitale_jour_zurich(now())::text
  and (essai.m('r')::jsonb ->> 'jour') = public.carte_digitale_jour_zurich(now())::text
  and not (essai.m('r')::jsonb ->> 'masque')::boolean
  and (essai.m('r')::jsonb ->> 'plat_id') = 'plat-a1'
  and (select array_agg(k order by k) from jsonb_object_keys(essai.m('r')::jsonb) k)
      = array['article_id', 'epuise', 'epuise_le', 'etablissement_id', 'jour', 'masque', 'plat_id'],
  essai.m('r')) \g /dev/null
select essai.verifier('auteur de l''état posé par la base',
  (select modifie_par = essai.m('cuisinier_a') from public.carte_digitale_etats where article_id = essai.m('art')::uuid)) \g /dev/null

select essai.noter('r', essai.appel(essai.m('resp_a'), format(
  'public.carte_digitale_poser_etat(''essai-a'', %L::uuid, ''plat-a1'', null, true)', essai.m('art')))::text) \g /dev/null
select essai.verifier('masquer sans toucher à l''épuisé (p_epuise nul)',
  (essai.m('r')::jsonb ->> 'masque')::boolean and (essai.m('r')::jsonb ->> 'epuise')::boolean, essai.m('r')) \g /dev/null

-- Le lendemain : l'épuisé d'hier tombe seul, le masqué tient.
select essai.noter('jour_hier', (public.carte_digitale_jour_zurich(now()) - 1)::text) \g /dev/null
set session_replication_role = replica;
update public.carte_digitale_etats set epuise_le = essai.m('jour_hier')::date where article_id = essai.m('art')::uuid;
set session_replication_role = origin;
select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format(
  'public.carte_digitale_poser_etat(''essai-a'', %L::uuid, ''plat-a1'', null, null)', essai.m('art')))::text) \g /dev/null
select essai.verifier('lendemain : l''épuisé d''hier ne compte plus, le masqué tient',
  essai.etat(essai.m('r')::jsonb) = 'ok'
  and not (essai.m('r')::jsonb ->> 'epuise')::boolean
  and (essai.m('r')::jsonb ->> 'epuise_le') = essai.m('jour_hier')
  and (essai.m('r')::jsonb ->> 'masque')::boolean, essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('cuisinier_a'), format(
  'public.carte_digitale_poser_etat(''essai-a'', %L::uuid, ''plat-a1'', false, false)', essai.m('art')))::text) \g /dev/null
select essai.verifier('remettre en vente et démasquer',
  not (essai.m('r')::jsonb ->> 'epuise')::boolean and (essai.m('r')::jsonb ->> 'epuise_le') is null
  and not (essai.m('r')::jsonb ->> 'masque')::boolean, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('cuisinier_a'), format(
  $$update public.carte_digitale_etats set epuise_le = %L::date where article_id = %L$$, essai.m('jour_hier'), essai.m('art')))::text) \g /dev/null
select essai.verifier('écriture directe : épuisé pour un autre jour refusé (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('cuisinier_a'), format(
  $$delete from public.carte_digitale_etats where article_id = %L$$, essai.m('art')))::text) \g /dev/null
select essai.verifier('supprimer un état refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('cuisinier_a'),
  'public.carte_digitale_poser_etat(''essai-a'', gen_random_uuid(), ''plat-b1'', true, null)')::text) \g /dev/null
select essai.verifier('plat d''une autre maison refusé (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null

select essai.noter('r', essai.appel(essai.m('serveur_a'),
  'public.carte_digitale_poser_etat(''essai-a'', gen_random_uuid(), null, true, null)')::text) \g /dev/null
select essai.verifier('serveur de A, rôles par défaut (sans Cartes & Recettes) : épuisé refusé (42501)',
  essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('serveur_a'), format(
  $$insert into public.carte_digitale_etats (etablissement_id, article_id, masque) values ('essai-a', %L, true)$$,
  gen_random_uuid()))::text) \g /dev/null
select essai.verifier('serveur de A, rôles par défaut : écriture directe refusée (42501)',
  essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

-- Réglage de la prod (16.12.2026) : la ligne permissions du serveur ouvre recettes.
insert into public.permissions (role_key, perms) values ('serveur', '{"recettes": true}')
  on conflict (role_key) do update set perms = public.permissions.perms || excluded.perms;
select essai.noter('r', essai.appel(essai.m('serveur_a'),
  'public.carte_digitale_poser_etat(''essai-a'', gen_random_uuid(), null, true, null)')::text) \g /dev/null
select essai.verifier('serveur de A, réglage de la prod (recettes ouvert) : épuisé accepté',
  essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
insert into public.permissions_utilisateurs (user_id, perms) values (:'serveur_a', '{"recettes": false}');
select essai.noter('r', essai.appel(essai.m('serveur_a'),
  'public.carte_digitale_poser_etat(''essai-a'', gen_random_uuid(), null, true, null)')::text) \g /dev/null
select essai.verifier('serveur de A, case personnelle fermée : épuisé refusé (42501)',
  essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null
delete from public.permissions_utilisateurs where user_id = :'serveur_a';
delete from public.permissions where role_key = 'serveur';

select essai.noter('r', essai.appel(essai.m('patron_b'),
  'public.carte_digitale_poser_etat(''essai-a'', gen_random_uuid(), null, true, null)')::text) \g /dev/null
select essai.verifier('patron de B : épuisé dans A refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null
select essai.verifier('patron de B : ne lit aucun état de A ; le serveur de A les lit',
  essai.compter_sous(essai.m('patron_b'), $$select 1 from public.carte_digitale_etats$$) = 0
  and essai.compter_sous(essai.m('serveur_a'), $$select 1 from public.carte_digitale_etats$$) = 2) \g /dev/null

-- ----------------------------------------------------------------------------
-- 10. Suggestions (C-10).
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.sous(essai.m('resp_a'), format(
  $$insert into public.carte_digitale_suggestions (etablissement_id, titre, description, prix_chf, plat_id, du, au, cree_par)
    values ('essai-a', 'Truffe blanche', 'Sur les pâtes fraîches', 28.5, 'plat-a1', %L::date, %L::date + 30, 'quelqu-un')
    returning to_jsonb(id)$$, current_date, current_date))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : créer une suggestion de 31 jours accepté', essai.etat(essai.m('r')::jsonb) = 'ok', essai.m('r')) \g /dev/null
select essai.noter('s1', essai.m('r')::jsonb #>> '{}') \g /dev/null
select essai.verifier('suggestion : auteur posé par la base',
  (select cree_par = essai.m('resp_a') from public.carte_digitale_suggestions where id::text = essai.m('s1'))) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('cuisinier_a'),
  $$insert into public.carte_digitale_suggestions (etablissement_id, titre, du, au) values ('essai-a', 'x', current_date, current_date)$$)::text) \g /dev/null
select essai.verifier('cuisinier de A : créer une suggestion refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('serveur_a'),
  $$insert into public.carte_digitale_suggestions (etablissement_id, titre, du, au) values ('essai-a', 'x', current_date, current_date)$$)::text) \g /dev/null
select essai.verifier('serveur de A : créer une suggestion refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('cuisinier_a'), format(
  $$update public.carte_digitale_suggestions set titre = 'Pirate' where id = %L$$, essai.m('s1')))::text) \g /dev/null
select essai.verifier('cuisinier de A : modifier une suggestion refusé (aucune ligne)', essai.n(essai.m('r')::jsonb) = 0, essai.m('r')) \g /dev/null
select essai.verifier('cuisinier de A lit la suggestion ; patron de B non',
  essai.compter_sous(essai.m('cuisinier_a'), $$select 1 from public.carte_digitale_suggestions$$) = 1
  and essai.compter_sous(essai.m('patron_b'), $$select 1 from public.carte_digitale_suggestions$$) = 0) \g /dev/null

select essai.verifier('suggestion refusée : ' || x.nom,
  essai.etat(essai.ecrire(essai.m('resp_a'), format(
    $$insert into public.carte_digitale_suggestions (etablissement_id, titre, description, prix_chf, plat_id, du, au)
      values ('essai-a', %L, %L, %s, %L, %L::date, %L::date)$$, x.titre, x.descr, x.prix, x.plat, x.du, x.au))) = x.code,
  essai.ecrire(essai.m('resp_a'), format(
    $$insert into public.carte_digitale_suggestions (etablissement_id, titre, description, prix_chf, plat_id, du, au)
      values ('essai-a', %L, %L, %s, %L, %L::date, %L::date)$$, x.titre, x.descr, x.prix, x.plat, x.du, x.au))::text)
  from (values
    ('32 jours',               'x', null, 'null', null, '2027-01-01', '2027-02-01', '23514'),
    ('au avant du',            'x', null, 'null', null, '2027-01-02', '2027-01-01', '23514'),
    ('prix à 0',               'x', null, '0',    null, '2027-01-01', '2027-01-01', '23514'),
    ('prix négatif',           'x', null, '-5',   null, '2027-01-01', '2027-01-01', '23514'),
    ('titre de 121',           repeat('t', 121), null, 'null', null, '2027-01-01', '2027-01-01', '23514'),
    ('titre vide',             ' ', null, 'null', null, '2027-01-01', '2027-01-01', '23514'),
    ('description de 401',     'x', repeat('d', 401), 'null', null, '2027-01-01', '2027-01-01', '23514'),
    ('plat d''une autre maison', 'x', null, 'null', 'plat-b1', '2027-01-01', '2027-01-01', '22023')
  ) as x(nom, titre, descr, prix, plat, du, au, code) \g /dev/null

select essai.verifier('aucune suggestion refusée n''a été écrite',
  (select count(*) from public.carte_digitale_suggestions) = 1) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'), format(
  $$update public.carte_digitale_suggestions set ordre = 2, prix_chf = null where id = %L$$, essai.m('s1')))::text) \g /dev/null
select essai.verifier('patron de A : modifier une suggestion accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('patron_b'), format(
  $$delete from public.carte_digitale_suggestions where id = %L$$, essai.m('s1')))::text) \g /dev/null
select essai.verifier('patron de B : supprimer une suggestion de A refusé (aucune ligne)', essai.n(essai.m('r')::jsonb) = 0, essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('resp_a'), format(
  $$delete from public.carte_digitale_suggestions where id = %L$$, essai.m('s1')))::text) \g /dev/null
select essai.verifier('resp_cuisine de A : supprimer une suggestion accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 11. Retour arrière, deux fois, puis un aller et retour de plus.
-- ----------------------------------------------------------------------------
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('retour arrière : plus aucun objet de la migration', essai.objets_presents() = 0, essai.objets_presents()::text) \g /dev/null
select essai.verifier('retour arrière : fonctions d''aide intactes',
  md5(pg_get_functiondef('public.user_peut_gerer(text, text[])'::regprocedure)) = 'a480502176299937c63444fc20b49dae'
  and md5(pg_get_functiondef('public.user_peut_ouvrir(text, text[])'::regprocedure)) = '36c2a1c68645006eb0040540e2c3a208') \g /dev/null
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('retour arrière rejoué : accepté', essai.objets_presents() = 0) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration reposée après le retour arrière, tables vides',
  essai.objets_presents() = 15 and (select count(*) from public.cartes_digitales) = 0) \g /dev/null
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('fin : état de départ', essai.objets_presents() = 0) \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom from essai.resultats order by n;
select n, nom, detail from essai.resultats where ok is not true order by n;
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
