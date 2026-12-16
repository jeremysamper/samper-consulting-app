-- ============================================================================
-- Essai de 20261216_qr_permanents.sql et des données de Woodland, sur une base
-- jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261216_qr_permanents.sql \
--     supabase/migrations/20261216_qr_permanents.sql \
--     supabase/migrations/20261216_qr_permanents.rollback.sql \
--     supabase/migrations/data-20261216-qr-woodland/01-apply.sql \
--     supabase/migrations/data-20261216-qr-woodland/99-rollback.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (hors dépôt).
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. La migration est jouée sous postgres, comme en prod. Les appels
-- passent sous des personnes (request.jwt.claims, rôle authenticated) ou sous
-- anon, comme l'app et la route ; les contrôles se lisent sous le
-- superutilisateur. Un appel et sa relecture ne partagent jamais la même
-- requête.
--
-- Deux maisons : A (consultant, patron, serveur) et B (consultant, patron).
-- Le consultant a les deux maisons.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;
-- Les fonctions de l'essai lisent des tables que la migration crée plus loin.
set check_function_bodies = off;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
end $f$;

\set consultant 'a0000000-0000-4000-a000-000000000001'
\set patron_a   'a0000000-0000-4000-a000-000000000002'
\set serveur_a  'a0000000-0000-4000-a000-000000000003'
\set patron_b   'a0000000-0000-4000-a000-000000000004'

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

-- Lecture d'un compte sous une personne.
create function essai.compter_sous(p_uid text, p_sql text) returns int language sql as $f$
  select (essai.sous(p_uid, format('select to_jsonb(count(*)) from (%s) x', p_sql)) #>> '{}')::int;
$f$;

create function essai.resoudre(p_uid text, p_espace text, p_code text, p_compter boolean default true, p_source text default 'qr')
returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.qr_resoudre(%L, %L, %L::boolean, %L)', p_espace, p_code, p_compter, p_source));
$f$;

-- Lectures (superutilisateur).
create function essai.passages(p_etab text, p_code text, p_source text default 'qr') returns int language sql stable as $f$
  select coalesce(sum(p.nombre), 0)::int
    from public.qr_passages p join public.qr_liens l on l.id = p.lien_id
   where l.etablissement_id = p_etab and l.code = p_code and p.source = p_source;
$f$;

create function essai.histo(p_etab text, p_code text) returns int language sql stable as $f$
  select count(*)::int
    from public.qr_liens_historique h join public.qr_liens l on l.id = h.lien_id
   where l.etablissement_id = p_etab and l.code = p_code;
$f$;

create function essai.cible(p_etab text, p_code text) returns text language sql stable as $f$
  select cible_url from public.qr_liens where etablissement_id = p_etab and code = p_code;
$f$;

-- Les objets de la migration.
create function essai.tables_neuves() returns text[] language sql immutable as $f$
  select array['espaces_publics', 'qr_liens', 'qr_liens_historique', 'qr_passages'];
$f$;

create function essai.fonctions_neuves() returns setof oid language sql stable as $f$
  select p.oid from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('qr_mot_valide', 'qr_url_valide', 'qr_jour_zurich', 'espaces_publics_garde',
                       'qr_liens_garde', 'qr_liens_journal', 'qr_resoudre');
$f$;

create function essai.objets_presents() returns int language sql stable as $f$
  select (select count(*)::int from essai.fonctions_neuves())
       + (select count(*)::int from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relname = any (essai.tables_neuves()));
$f$;

-- Maisons et personnes.
insert into public.etablissements (id, nom) values
  ('essai-a', 'Maison A'),
  ('essai-b', 'Maison B');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'consultant', 'consultant@essai.invalid', 'Consultant', 'consultant', array['essai-a', 'essai-b'], true),
  (:'patron_a',   'patron-a@essai.invalid',   'Patron A',   'patron',     array['essai-a'],            true),
  (:'serveur_a',  'serveur-a@essai.invalid',  'Serveur A',  'serveur',    array['essai-a'],            true),
  (:'patron_b',   'patron-b@essai.invalid',   'Patron B',   'patron',     array['essai-b'],            true);
select essai.noter('consultant', :'consultant'), essai.noter('patron_a', :'patron_a'),
       essai.noter('serveur_a', :'serveur_a'), essai.noter('patron_b', :'patron_b') \g /dev/null

-- ----------------------------------------------------------------------------
-- 1. Migration, deux fois (idempotence), sous postgres comme en prod.
-- ----------------------------------------------------------------------------
select essai.verifier('départ : aucun objet de la migration', essai.objets_presents() = 0, essai.objets_presents()::text) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration appliquée : 7 fonctions et 4 tables', essai.objets_presents() = 11, essai.objets_presents()::text) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration rejouée : acceptée, mêmes objets', essai.objets_presents() = 11, essai.objets_presents()::text) \g /dev/null

-- ----------------------------------------------------------------------------
-- 2. Relecture statique : RLS, droits, search_path, index des clés étrangères.
-- ----------------------------------------------------------------------------
select essai.verifier('RLS active sur les 4 tables neuves',
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace
     and c.relname = any (essai.tables_neuves()) and c.relrowsecurity) = 4) \g /dev/null

select essai.verifier('anon : aucun droit sur les 4 tables (select, insert, update, delete, truncate, references, trigger)',
  not exists (select 1 from unnest(essai.tables_neuves()) t,
                unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) d
               where has_table_privilege('anon', 'public.' || t, d))) \g /dev/null

select essai.verifier('authenticated : ni delete, ni truncate, ni references, ni trigger sur les 4 tables',
  not exists (select 1 from unnest(essai.tables_neuves()) t,
                unnest(array['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) d
               where has_table_privilege('authenticated', 'public.' || t, d))) \g /dev/null

select essai.verifier('authenticated : historique et passages en lecture seule',
  has_table_privilege('authenticated', 'public.qr_liens_historique', 'SELECT')
  and has_table_privilege('authenticated', 'public.qr_passages', 'SELECT')
  and not has_table_privilege('authenticated', 'public.qr_liens_historique', 'INSERT')
  and not has_table_privilege('authenticated', 'public.qr_liens_historique', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.qr_passages', 'INSERT')
  and not has_table_privilege('authenticated', 'public.qr_passages', 'UPDATE')) \g /dev/null

select essai.verifier('aucune politique de suppression ni politique pour anon sur les tables neuves',
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename = any (essai.tables_neuves())
                and (cmd in ('DELETE', 'ALL') or 'anon' = any (roles) or 'public' = any (roles))),
  (select string_agg(tablename || '.' || policyname || ':' || cmd, ', ') from pg_policies
    where schemaname = 'public' and tablename = any (essai.tables_neuves()))) \g /dev/null

select essai.verifier('anon exécute qr_resoudre et aucune autre fonction neuve',
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.oid in (select essai.fonctions_neuves()) and has_function_privilege('anon', p.oid, 'execute'))
  = array['qr_resoudre'],
  (select string_agg(p.proname, ', ') from pg_proc p
    where p.oid in (select essai.fonctions_neuves()) and has_function_privilege('anon', p.oid, 'execute'))) \g /dev/null

select essai.verifier('aucune fonction neuve exécutable par public ; search_path posé sur toutes',
  (select count(*) from essai.fonctions_neuves()) = 7
  and not exists (select 1 from pg_proc p where p.oid in (select essai.fonctions_neuves())
                    and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) x where x.grantee = 0)))
  and not exists (select 1 from pg_proc p where p.oid in (select essai.fonctions_neuves())
                    and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))) \g /dev/null

select essai.verifier('security definer : qr_resoudre et qr_liens_journal seulement, propriétaire postgres',
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.oid in (select essai.fonctions_neuves()) and p.prosecdef) = array['qr_liens_journal', 'qr_resoudre']
  and (select bool_and(pg_get_userbyid(p.proowner) = 'postgres') from pg_proc p where p.oid in (select essai.fonctions_neuves()))) \g /dev/null

-- Chaque clé étrangère des tables neuves est couverte par un index dont les
-- premières colonnes sont celles de la clé.
select essai.verifier('index sur chaque clé étrangère des tables neuves',
  not exists (
    select 1 from pg_constraint k
     where k.contype = 'f' and k.connamespace = 'public'::regnamespace
       and k.conrelid::regclass::text = any (array['espaces_publics', 'qr_liens', 'qr_liens_historique', 'qr_passages'])
       and not exists (select 1 from pg_index i
                        where i.indrelid = k.conrelid
                          and (i.indkey::int2[])[0:cardinality(k.conkey) - 1] = k.conkey)),
  (select string_agg(k.conname, ', ') from pg_constraint k
    where k.contype = 'f' and k.conrelid::regclass::text = any (array['espaces_publics', 'qr_liens', 'qr_liens_historique', 'qr_passages'])
      and not exists (select 1 from pg_index i where i.indrelid = k.conrelid
                       and (i.indkey::int2[])[0:cardinality(k.conkey) - 1] = k.conkey))) \g /dev/null

-- ----------------------------------------------------------------------------
-- 3. Création : espace et liens par le consultant seulement.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.ecrire(essai.m('patron_b'),
  $$insert into public.espaces_publics (etablissement_id, espace, site_officiel) values ('essai-b', 'maison-b', 'https://b.example.ch/')$$)::text) \g /dev/null
select essai.verifier('patron : créer l''espace de sa maison refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$insert into public.espaces_publics (etablissement_id, espace, site_officiel) values ('essai-a', 'maison-a', 'https://a.example.ch/')$$)::text) \g /dev/null
select essai.verifier('consultant : créer l''espace de A accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$insert into public.espaces_publics (etablissement_id, espace) values ('essai-b', 'maison-b')$$)::text) \g /dev/null
select essai.verifier('consultant : créer l''espace de B sans site accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$insert into public.espaces_publics (etablissement_id, espace) values ('essai-a', 'autre-a')$$)::text) \g /dev/null
select essai.verifier('un seul espace par maison (23505)', essai.etat(essai.m('r')::jsonb) = '23505', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$insert into public.qr_liens (etablissement_id, code, nom, cible_url) values ('essai-a', 'menu', 'Menu', 'https://a.example.ch/menu')$$)::text) \g /dev/null
select essai.verifier('patron : créer un lien refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  format($$insert into public.qr_liens (etablissement_id, code, nom, cible_url, created_by, updated_by, created_at)
           values ('essai-a', 'carte', 'Carte', 'https://a.example.ch/carte', %L, %L, '2001-01-01'),
                  ('essai-a', 'reservation', 'Réservation', 'https://a.example.ch/resa', null, null, null),
                  ('essai-b', 'carte', 'Carte', 'https://b.example.ch/carte', null, null, null)$$,
         essai.m('patron_b'), essai.m('patron_b')))::text) \g /dev/null
select essai.verifier('consultant : créer trois liens accepté', essai.n(essai.m('r')::jsonb) = 3, essai.m('r')) \g /dev/null

select essai.verifier('auteur et date posés par la base, pas par le client',
  (select created_by = essai.m('consultant') and updated_by = essai.m('consultant') and created_at > now() - interval '1 hour'
     from public.qr_liens where etablissement_id = 'essai-a' and code = 'carte')) \g /dev/null

select essai.verifier('historique : une ligne « creation » par lien, par le consultant, avant nul',
  (select count(*) = 3 and bool_and(h.action = 'creation' and h.par = essai.m('consultant') and h.avant is null
                                    and h.apres ->> 'cible_url' = l.cible_url and (h.apres ->> 'actif')::boolean)
     from public.qr_liens_historique h join public.qr_liens l on l.id = h.lien_id)) \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. Changer la destination : patron de A oui, serveur de A et patron de B non.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set cible_url = 'https://a.example.ch/nouvelle', updated_by = 'quelqu-un' where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('patron de A : changer la destination d''un lien de A accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null
select essai.verifier('patron de A : destination changée, auteur posé par la base',
  essai.cible('essai-a', 'carte') = 'https://a.example.ch/nouvelle'
  and (select updated_by = essai.m('patron_a') and created_by = essai.m('consultant')
         from public.qr_liens where etablissement_id = 'essai-a' and code = 'carte')) \g /dev/null
select essai.verifier('patron de A : une ligne d''historique de plus (avant, après, par)',
  essai.histo('essai-a', 'carte') = 2
  and exists (select 1 from public.qr_liens_historique h join public.qr_liens l on l.id = h.lien_id
               where l.etablissement_id = 'essai-a' and l.code = 'carte' and h.action = 'modification'
                 and h.avant ->> 'cible_url' = 'https://a.example.ch/carte'
                 and h.apres ->> 'cible_url' = 'https://a.example.ch/nouvelle'
                 and h.par = essai.m('patron_a'))) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set nom = nom where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('un enregistrement sans changement n''écrit pas d''historique',
  essai.n(essai.m('r')::jsonb) = 1 and essai.histo('essai-a', 'carte') = 2, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('serveur_a'),
  $$update public.qr_liens set cible_url = 'https://pirate.example.ch/' where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('serveur de A : changer la destination refusé (aucune ligne)',
  essai.n(essai.m('r')::jsonb) = 0 and essai.cible('essai-a', 'carte') = 'https://a.example.ch/nouvelle'
  and essai.histo('essai-a', 'carte') = 2, essai.m('r')) \g /dev/null

select essai.verifier('serveur de A : lit les liens, l''historique, les passages et l''espace de A',
  essai.compter_sous(essai.m('serveur_a'), $$select 1 from public.qr_liens$$) = 2
  and essai.compter_sous(essai.m('serveur_a'), $$select 1 from public.qr_liens_historique$$) = 3
  and essai.compter_sous(essai.m('serveur_a'), $$select 1 from public.espaces_publics$$) = 1
  and essai.etat(essai.sous(essai.m('serveur_a'), $$select to_jsonb(count(*)) from public.qr_passages$$)) = 'ok') \g /dev/null

select essai.verifier('patron de B : ne voit rien de A (liens, historique, espace)',
  essai.compter_sous(essai.m('patron_b'), $$select 1 from public.qr_liens where etablissement_id = 'essai-a'$$) = 0
  and essai.compter_sous(essai.m('patron_b'), $$select 1 from public.qr_liens_historique where etablissement_id = 'essai-a'$$) = 0
  and essai.compter_sous(essai.m('patron_b'), $$select 1 from public.espaces_publics where etablissement_id = 'essai-a'$$) = 0
  and essai.compter_sous(essai.m('patron_b'), $$select 1 from public.qr_liens$$) = 1) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_b'),
  $$update public.qr_liens set cible_url = 'https://pirate.example.ch/' where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('patron de B : ne change rien de A (aucune ligne)',
  essai.n(essai.m('r')::jsonb) = 0 and essai.cible('essai-a', 'carte') = 'https://a.example.ch/nouvelle', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.espaces_publics set site_officiel = 'https://www.a.example.ch/' where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('patron de A : changer le site officiel accepté', essai.n(essai.m('r')::jsonb) = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('serveur_a'),
  $$update public.espaces_publics set site_officiel = 'https://pirate.example.ch/' where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('serveur de A : changer le site officiel refusé (aucune ligne)', essai.n(essai.m('r')::jsonb) = 0, essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 5. Immuabilité et suppression.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set code = 'carte-2' where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('changer le code d''un lien refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$update public.qr_liens set etablissement_id = 'essai-b' where etablissement_id = 'essai-a' and code = 'reservation'$$)::text) \g /dev/null
select essai.verifier('changer la maison d''un lien refusé, même pour le consultant des deux maisons (42501)',
  essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$update public.qr_liens set id = gen_random_uuid() where etablissement_id = 'essai-a' and code = 'reservation'$$)::text) \g /dev/null
select essai.verifier('changer l''identifiant d''un lien refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$update public.espaces_publics set espace = 'maison-a2' where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('changer l''espace d''une maison refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$delete from public.qr_liens where etablissement_id = 'essai-a' and code = 'reservation'$$)::text) \g /dev/null
select essai.verifier('supprimer un lien refusé, même au consultant (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$delete from public.espaces_publics where etablissement_id = 'essai-b'$$)::text) \g /dev/null
select essai.verifier('supprimer un espace refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$delete from public.qr_liens_historique$$)::text) \g /dev/null
select essai.verifier('supprimer l''historique refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.sous(essai.m('consultant'), $$truncate public.qr_passages$$)::text) \g /dev/null
select essai.verifier('vider les passages refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$insert into public.qr_liens_historique (lien_id, etablissement_id, action, apres)
    select id, etablissement_id, 'creation', '{}'::jsonb from public.qr_liens where etablissement_id = 'essai-a' limit 1$$)::text) \g /dev/null
select essai.verifier('écrire l''historique par l''API refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$insert into public.qr_passages (lien_id, etablissement_id, jour, source, nombre)
    select id, etablissement_id, current_date, 'qr', 1000 from public.qr_liens where etablissement_id = 'essai-a' limit 1$$)::text) \g /dev/null
select essai.verifier('écrire des passages par l''API refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 6. Formes refusées (destination, espace, code, nom, type).
-- ----------------------------------------------------------------------------
create function essai.destination(p_url text) returns text language sql as $f$
  select essai.etat(essai.ecrire(essai.m('consultant'),
    format('update public.qr_liens set cible_url = %L where etablissement_id = ''essai-a'' and code = ''reservation''', p_url)));
$f$;

select essai.verifier('destination refusée : ' || x.nom, essai.destination(x.url) = '23514', x.url)
  from (values
    ('http://',                         'http://woodlandvillage.ch/'),
    ('espace dans l''adresse',          'https://woodland village.ch/'),
    ('espace en fin',                   'https://woodlandvillage.ch/ '),
    ('tabulation',                      'https://woodlandvillage.ch/' || chr(9)),
    ('espace insécable',                'https://woodlandvillage.ch/' || chr(160)),
    ('plus de 500 caractères',          'https://woodlandvillage.ch/' || repeat('a', 474)),
    ('identifiant avant l''hôte',       'https://jeremy@woodlandvillage.ch/'),
    ('identifiant et mot de passe',     'https://a:b@woodlandvillage.ch/'),
    ('hôte vide',                       'https://'),
    ('hôte vide avec chemin',           'https:///chemin'),
    ('barre inverse avant @',           'https://woodlandvillage.ch' || chr(92) || '@pirate.ch/'),
    ('barre inverse dans le chemin',    'https://woodlandvillage.ch/a' || chr(92) || 'b'),
    ('accent',                          'https://woodlandvillage.ch/carte-été'),
    ('javascript:',                     'javascript:alert(1)'),
    ('HTTPS en capitales',              'HTTPS://woodlandvillage.ch/'),
    ('sans schéma',                     'woodlandvillage.ch'),
    ('nulle',                           null)
  ) as x(nom, url) \g /dev/null

select essai.verifier('destination acceptée : ' || x.nom, essai.destination(x.url) = 'ok', x.url)
  from (values
    ('page du restaurant',              'https://woodlandvillage.ch/woodlandvillage-restaurant/'),
    ('port, requête et ancre',          'https://www.example.ch:8443/a/b?c=d&e=f#g'),
    ('@ dans le chemin',                'https://example.ch/@woodland'),
    ('punycode',                        'https://xn--caf-dma.ch/'),
    ('500 caractères exactement',       'https://woodlandvillage.ch/' || repeat('a', 473))
  ) as x(nom, url) \g /dev/null

select essai.verifier('espace refusé : ' || x.e,
  essai.etat(essai.ecrire(essai.m('consultant'),
    format('insert into public.espaces_publics (etablissement_id, espace) values (''essai-a'', %L)', x.e))) = '23514', x.e)
  from (values ('ab'), ('-abc'), ('abc-'), ('Abc'), ('a_bc'), ('a b'), (repeat('a', 41))) as x(e) \g /dev/null

select essai.verifier('code refusé : ' || x.c,
  essai.etat(essai.ecrire(essai.m('consultant'),
    format('insert into public.qr_liens (etablissement_id, code, nom, cible_url) values (''essai-a'', %L, ''X'', ''https://a.example.ch/'')', x.c))) = '23514', x.c)
  from (values ('ab'), ('-abc'), ('abc-'), ('Carte'), ('a_bc'), ('a/b'), (repeat('a', 41))) as x(c) \g /dev/null

select essai.verifier('nom refusé : ' || x.lib,
  essai.etat(essai.ecrire(essai.m('consultant'),
    format('insert into public.qr_liens (etablissement_id, code, nom, cible_url) values (''essai-a'', ''menu'', %L, ''https://a.example.ch/'')', x.nom))) = x.attendu, x.lib)
  from (values ('vide', '', '23514'), ('blanc', '   ', '23514'), ('81 caractères', repeat('a', 81), '23514'), ('nul', null, '23502')) as x(lib, nom, attendu) \g /dev/null

select essai.verifier('type de cible autre que url refusé au lot 1 (23514)',
  essai.etat(essai.ecrire(essai.m('consultant'),
    $$insert into public.qr_liens (etablissement_id, code, nom, type_cible, cible_url) values ('essai-a', 'menu', 'Menu', 'carte_digitale', null)$$)) = '23514') \g /dev/null

select essai.verifier('site officiel refusé : http://',
  essai.etat(essai.ecrire(essai.m('consultant'),
    $$update public.espaces_publics set site_officiel = 'http://a.example.ch/' where etablissement_id = 'essai-a'$$)) = '23514') \g /dev/null

-- La destination de la réservation de A est remise.
select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set cible_url = 'https://a.example.ch/resa' where etablissement_id = 'essai-a' and code = 'reservation'$$)::text) \g /dev/null

-- ----------------------------------------------------------------------------
-- 7. Résolution sous anon.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte')::text) \g /dev/null
select essai.verifier('anon : ok et cible', essai.m('r')::jsonb = '{"statut":"ok","cible":"https://a.example.ch/nouvelle"}'::jsonb, essai.m('r')) \g /dev/null
select essai.verifier('anon : +1 avec p_compter vrai, sur le jour de Zurich, source qr',
  essai.passages('essai-a', 'carte') = 1
  and (select jour = public.qr_jour_zurich(now()) from public.qr_passages p join public.qr_liens l on l.id = p.lien_id
        where l.etablissement_id = 'essai-a' and l.code = 'carte' and p.source = 'qr')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'MAISON-A', 'Carte')::text) \g /dev/null
select essai.verifier('anon : majuscules ramenées, +1 de plus sur la même ligne',
  essai.m('r')::jsonb ->> 'statut' = 'ok' and essai.passages('essai-a', 'carte') = 2
  and (select count(*) from public.qr_passages) = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte', false)::text) \g /dev/null
select essai.verifier('anon : rien avec p_compter faux',
  essai.m('r')::jsonb ->> 'statut' = 'ok' and essai.passages('essai-a', 'carte') = 2, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte', true, 'carte')::text) \g /dev/null
select essai.verifier('anon : source carte comptée à part',
  essai.m('r')::jsonb ->> 'statut' = 'ok' and essai.passages('essai-a', 'carte', 'carte') = 1
  and essai.passages('essai-a', 'carte') = 2, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte', true, 'autre')::text) \g /dev/null
select essai.verifier('anon : source inconnue refusée (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null
select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte', true, null)::text) \g /dev/null
select essai.verifier('anon : source nulle refusée (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null
select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte', true, 'QR')::text) \g /dev/null
select essai.verifier('anon : source en capitales refusée (22023)', essai.etat(essai.m('r')::jsonb) = '22023', essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'menu')::text) \g /dev/null
select essai.verifier('anon : code inconnu d''un espace connu, introuvable avec le site',
  essai.m('r')::jsonb = '{"statut":"introuvable","site":"https://www.a.example.ch/"}'::jsonb, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-z', 'carte')::text) \g /dev/null
select essai.verifier('anon : espace inconnu, introuvable sans site', essai.m('r')::jsonb = '{"statut":"introuvable"}'::jsonb, essai.m('r')) \g /dev/null

select essai.verifier('anon : formes invalides, introuvable : ' || left(coalesce(x.e, 'nul'), 20) || ' / ' || left(coalesce(x.c, 'nul'), 20),
  essai.resoudre(null, x.e, x.c) = '{"statut":"introuvable"}'::jsonb)
  from (values ('../maison-a', 'carte'), ('maison-a', 'carte/'), ('', 'carte'), (null, 'carte'), ('maison-a', null),
               ('maison-a', 'carte'' or ''1''=''1'), ('maison-a', 'carte;'), (repeat('a', 5000), 'carte')) as x(e, c) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-b', 'reservation')::text) \g /dev/null
select essai.verifier('anon : espace sans site, introuvable sans clé site', essai.m('r')::jsonb = '{"statut":"introuvable"}'::jsonb, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set actif = false where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('patron de A : désactiver accepté, historique écrit',
  essai.n(essai.m('r')::jsonb) = 1 and essai.histo('essai-a', 'carte') = 3, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte')::text) \g /dev/null
select essai.verifier('anon : lien inactif, inactif avec le site, rien compté',
  essai.m('r')::jsonb = '{"statut":"inactif","site":"https://www.a.example.ch/"}'::jsonb
  and essai.passages('essai-a', 'carte') = 2, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set actif = true where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('patron de A : réactiver accepté', essai.n(essai.m('r')::jsonb) = 1
  and essai.resoudre(null, 'maison-a', 'carte', false) ->> 'statut' = 'ok', essai.m('r')) \g /dev/null

update public.etablissements set actif = false where id = 'essai-b';
select essai.noter('r', essai.resoudre(null, 'maison-b', 'carte')::text) \g /dev/null
select essai.verifier('anon : maison inactive, inactif sans site, rien compté',
  essai.m('r')::jsonb = '{"statut":"inactif"}'::jsonb and essai.passages('essai-b', 'carte') = 0, essai.m('r')) \g /dev/null
update public.etablissements set actif = true where id = 'essai-b';

select essai.noter('r', essai.resoudre(essai.m('patron_b'), 'maison-a', 'reservation', false)::text) \g /dev/null
select essai.verifier('authenticated (autre maison) : qr_resoudre rend la cible publique', essai.m('r')::jsonb ->> 'statut' = 'ok', essai.m('r')) \g /dev/null

select essai.verifier('anon : ne lit aucune table neuve (42501)',
  (select bool_and(essai.etat(essai.sous(null, format('select to_jsonb(count(*)) from public.%I', t))) = '42501')
     from unnest(essai.tables_neuves()) t)) \g /dev/null
select essai.noter('r', essai.ecrire(null,
  $$insert into public.qr_passages (lien_id, etablissement_id, jour, source, nombre)
    values (gen_random_uuid(), 'essai-a', current_date, 'qr', 1000)$$)::text) \g /dev/null
select essai.verifier('anon : écrire des passages refusé (42501)', essai.etat(essai.m('r')::jsonb) = '42501', essai.m('r')) \g /dev/null
select essai.verifier('anon : n''exécute pas les fonctions d''aide (42501)',
  essai.etat(essai.sous(null, $$select to_jsonb(public.qr_url_valide('https://a.ch/'))$$)) = '42501'
  and essai.etat(essai.sous(null, $$select to_jsonb(public.qr_mot_valide('abc'))$$)) = '42501'
  and essai.etat(essai.sous(null, $$select to_jsonb(public.qr_jour_zurich(now()))$$)) = '42501') \g /dev/null

-- Jour de Zurich autour de minuit UTC, en hiver (UTC+1) et en été (UTC+2).
select essai.verifier('jour de Zurich : ' || x.instant || ' -> ' || x.jour, public.qr_jour_zurich(x.instant::timestamptz) = x.jour::date,
  public.qr_jour_zurich(x.instant::timestamptz)::text)
  from (values
    ('2026-12-16 22:59:59+00', '2026-12-16'),
    ('2026-12-16 23:00:00+00', '2026-12-17'),
    ('2026-12-16 23:30:00+00', '2026-12-17'),
    ('2026-12-17 00:30:00+00', '2026-12-17'),
    ('2026-07-01 21:59:59+00', '2026-07-01'),
    ('2026-07-01 22:00:00+00', '2026-07-02'),
    ('2026-12-31 23:00:00+00', '2027-01-01')
  ) as x(instant, jour) \g /dev/null

-- ----------------------------------------------------------------------------
-- 8. Données de Woodland (dossier data-20261216-qr-woodland), deux fois.
-- ----------------------------------------------------------------------------
\set ON_ERROR_STOP 0
\i :extra1
\set ON_ERROR_STOP 1
select essai.verifier('données : refus quand etab-2 n''est pas Woodland Village',
  not exists (select 1 from public.espaces_publics where espace = 'woodland')) \g /dev/null

insert into public.etablissements (id, nom) values ('etab-2', 'Woodland Village');
\i :extra1
\i :extra1
select essai.verifier('données : un espace, deux liens, deux lignes d''historique de création (par nul), après deux passages',
  (select count(*) from public.espaces_publics where etablissement_id = 'etab-2'
     and espace = 'woodland' and site_officiel = 'https://woodlandvillage.ch/') = 1
  and (select count(*) from public.qr_liens where etablissement_id = 'etab-2' and actif) = 2
  and (select count(*) from public.qr_liens_historique where etablissement_id = 'etab-2' and action = 'creation' and par is null) = 2
  and (select count(*) from public.qr_liens_historique where etablissement_id = 'etab-2') = 2) \g /dev/null
select essai.verifier('données : woodland/carte rend la page du restaurant (Q-3)',
  essai.resoudre(null, 'woodland', 'carte', false) = '{"statut":"ok","cible":"https://woodlandvillage.ch/woodlandvillage-restaurant/"}'::jsonb) \g /dev/null
select essai.verifier('données : woodland/reservation rend la page du restaurant (Q-2)',
  essai.resoudre(null, 'woodland', 'reservation', false) = '{"statut":"ok","cible":"https://woodlandvillage.ch/woodlandvillage-restaurant/"}'::jsonb
  and (select count(*) from public.qr_passages where etablissement_id = 'etab-2') = 0) \g /dev/null

update public.qr_liens set cible_url = 'https://woodlandvillage.ch/carte/' where etablissement_id = 'etab-2' and code = 'carte';
\i :extra1
select essai.verifier('données rejouées : une destination changée n''est pas écrasée',
  essai.cible('etab-2', 'carte') = 'https://woodlandvillage.ch/carte/') \g /dev/null

\i :extra2
select essai.verifier('retour arrière des données : liens, espace et historique de Woodland retirés',
  not exists (select 1 from public.qr_liens where etablissement_id = 'etab-2')
  and not exists (select 1 from public.espaces_publics where etablissement_id = 'etab-2')
  and not exists (select 1 from public.qr_liens_historique where etablissement_id = 'etab-2')) \g /dev/null
\i :extra1
select essai.verifier('données reposées après leur retour arrière',
  (select count(*) from public.qr_liens where etablissement_id = 'etab-2') = 2) \g /dev/null
delete from public.etablissements where id = 'etab-2';
select essai.verifier('maison supprimée : espace, liens, historique et passages suivent',
  not exists (select 1 from public.qr_liens where etablissement_id = 'etab-2')
  and not exists (select 1 from public.qr_liens_historique where etablissement_id = 'etab-2')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 9. Retour arrière, deux fois, puis un aller et retour de plus.
-- ----------------------------------------------------------------------------
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('retour arrière : plus aucun objet de la migration', essai.objets_presents() = 0, essai.objets_presents()::text) \g /dev/null
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('retour arrière rejoué : accepté', essai.objets_presents() = 0) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration reposée après le retour arrière',
  essai.objets_presents() = 11 and essai.resoudre(null, 'maison-a', 'carte', false) = '{"statut":"introuvable"}'::jsonb) \g /dev/null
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
