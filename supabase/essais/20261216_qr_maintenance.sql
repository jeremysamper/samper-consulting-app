-- ============================================================================
-- Essai de 20261216_qr_maintenance.sql, sur une base jetable sans réseau :
--   cat <schema.sql> supabase/migrations/20261216_qr_permanents.sql > <schema-qr.sql>
--   bash supabase/essais/jouer.sh <schema-qr.sql> supabase/essais/20261216_qr_maintenance.sql \
--     supabase/migrations/20261216_qr_maintenance.sql \
--     supabase/migrations/20261216_qr_maintenance.rollback.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (hors dépôt), suivi
-- de la migration des QR permanents, en prod depuis le 16.12.2026.
-- Jamais sur la prod. Migration jouée sous postgres ; appels sous des
-- personnes ou sous anon ; contrôles sous le superutilisateur, jamais dans la
-- même requête que l'écriture.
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

\set consultant 'b0000000-0000-4000-a000-000000000001'
\set patron_a   'b0000000-0000-4000-a000-000000000002'
\set serveur_a  'b0000000-0000-4000-a000-000000000003'
\set patron_b   'b0000000-0000-4000-a000-000000000004'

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

create function essai.ecrire(p_uid text, p_sql text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('with w as (%s returning 1) select jsonb_build_object(''n'', count(*)) from w', p_sql));
$f$;

create function essai.n(p_r jsonb) returns int language sql immutable as $f$
  select (p_r ->> 'n')::int;
$f$;

create function essai.resoudre(p_uid text, p_espace text, p_code text, p_compter boolean default true, p_source text default 'qr')
returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.qr_resoudre(%L, %L, %L::boolean, %L)', p_espace, p_code, p_compter, p_source));
$f$;

create function essai.passages(p_etab text, p_code text) returns int language sql stable as $f$
  select coalesce(sum(p.nombre), 0)::int
    from public.qr_passages p join public.qr_liens l on l.id = p.lien_id
   where l.etablissement_id = p_etab and l.code = p_code;
$f$;

create function essai.maintenance(p_etab text, p_code text) returns boolean language sql stable as $f$
  select maintenance from public.qr_liens where etablissement_id = p_etab and code = p_code;
$f$;

create function essai.colonne() returns boolean language sql stable as $f$
  select exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'qr_liens' and column_name = 'maintenance');
$f$;

create function essai.md5f(p_sig text) returns text language sql stable as $f$
  select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure(p_sig);
$f$;

-- Corps du lot 1a, relus en prod le 16.12.2026 à 08 h 26.
create function essai.corps_1a() returns boolean language sql stable as $f$
  select essai.md5f('public.qr_resoudre(text, text, boolean, text)') = 'b69ebf00fa37e9c22c1f5db856313177'
     and essai.md5f('public.qr_liens_journal()') = '26a94259202fdab30fd1449a0726dc91';
$f$;

-- Droits d'exécution de qr_resoudre et qr_liens_journal, comme au lot 1a.
create function essai.droits_ok() returns boolean language sql stable as $f$
  select has_function_privilege('anon', 'public.qr_resoudre(text, text, boolean, text)', 'execute')
     and has_function_privilege('authenticated', 'public.qr_resoudre(text, text, boolean, text)', 'execute')
     and not has_function_privilege('anon', 'public.qr_liens_journal()', 'execute')
     and not has_function_privilege('authenticated', 'public.qr_liens_journal()', 'execute')
     and not exists (select 1 from pg_proc p, aclexplode(p.proacl) x
                      where p.oid in ('public.qr_resoudre(text, text, boolean, text)'::regprocedure, 'public.qr_liens_journal()'::regprocedure)
                        and x.grantee = 0)
     and (select bool_and(p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres') from pg_proc p
           where p.oid in ('public.qr_resoudre(text, text, boolean, text)'::regprocedure, 'public.qr_liens_journal()'::regprocedure))
     and (select count(*) = 1 from pg_proc where proname = 'qr_resoudre' and pronamespace = 'public'::regnamespace);
$f$;

-- Maisons, personnes, espaces et liens (sous postgres, hors API).
insert into public.etablissements (id, nom) values ('essai-a', 'Maison A'), ('essai-b', 'Maison B');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'consultant', 'consultant@essai.invalid', 'Consultant', 'consultant', array['essai-a', 'essai-b'], true),
  (:'patron_a',   'patron-a@essai.invalid',   'Patron A',   'patron',     array['essai-a'],            true),
  (:'serveur_a',  'serveur-a@essai.invalid',  'Serveur A',  'serveur',    array['essai-a'],            true),
  (:'patron_b',   'patron-b@essai.invalid',   'Patron B',   'patron',     array['essai-b'],            true);
select essai.noter('consultant', :'consultant'), essai.noter('patron_a', :'patron_a'),
       essai.noter('serveur_a', :'serveur_a'), essai.noter('patron_b', :'patron_b') \g /dev/null
insert into public.espaces_publics (etablissement_id, espace, site_officiel) values
  ('essai-a', 'maison-a', 'https://a.example.ch/'), ('essai-b', 'maison-b', null);
insert into public.qr_liens (etablissement_id, code, nom, cible_url) values
  ('essai-a', 'carte', 'Carte', 'https://a.example.ch/carte'),
  ('essai-a', 'reservation', 'Réservation', 'https://a.example.ch/resa'),
  ('essai-b', 'carte', 'Carte', 'https://b.example.ch/carte');

-- ----------------------------------------------------------------------------
-- 1. Migration, deux fois, sous postgres.
-- ----------------------------------------------------------------------------
select essai.verifier('départ : pas de colonne maintenance, corps du lot 1a, droits du lot 1a',
  not essai.colonne() and essai.corps_1a() and essai.droits_ok()) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.noter('md5_resoudre', essai.md5f('public.qr_resoudre(text, text, boolean, text)')),
       essai.noter('md5_journal', essai.md5f('public.qr_liens_journal()')) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration jouée deux fois : colonne présente, mêmes corps au second passage',
  essai.colonne()
  and essai.md5f('public.qr_resoudre(text, text, boolean, text)') = essai.m('md5_resoudre')
  and essai.md5f('public.qr_liens_journal()') = essai.m('md5_journal')
  and not essai.corps_1a()) \g /dev/null
select essai.verifier('colonne : boolean, non nulle, faux par défaut, faux sur les liens existants',
  (select data_type = 'boolean' and is_nullable = 'NO' and column_default = 'false'
     from information_schema.columns where table_schema = 'public' and table_name = 'qr_liens' and column_name = 'maintenance')
  and (select bool_and(not maintenance) and count(*) = 3 from public.qr_liens)) \g /dev/null
select essai.verifier('droits d''exécution inchangés, une seule signature de qr_resoudre', essai.droits_ok()) \g /dev/null
select essai.verifier('droit UPDATE d''authenticated sur la colonne (table entière), aucun pour anon',
  has_column_privilege('authenticated', 'public.qr_liens', 'maintenance', 'UPDATE')
  and not has_column_privilege('anon', 'public.qr_liens', 'maintenance', 'UPDATE')
  and not has_column_privilege('anon', 'public.qr_liens', 'maintenance', 'SELECT')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte')::text) \g /dev/null
select essai.verifier('hors maintenance : ok, comme avant, passage compté',
  essai.m('r')::jsonb = '{"statut":"ok","cible":"https://a.example.ch/carte"}'::jsonb
  and essai.passages('essai-a', 'carte') = 1, essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 2. Qui change la colonne.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.ecrire(essai.m('serveur_a'),
  $$update public.qr_liens set maintenance = true where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('serveur de A : mettre en maintenance refusé (aucune ligne)',
  essai.n(essai.m('r')::jsonb) = 0 and not essai.maintenance('essai-a', 'carte'), essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_b'),
  $$update public.qr_liens set maintenance = true where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('patron de B : mettre en maintenance un lien de A refusé (aucune ligne)',
  essai.n(essai.m('r')::jsonb) = 0 and not essai.maintenance('essai-a', 'carte'), essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(null,
  $$update public.qr_liens set maintenance = true where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('anon : mettre en maintenance refusé (42501)',
  essai.etat(essai.m('r')::jsonb) = '42501' and not essai.maintenance('essai-a', 'carte'), essai.m('r')) \g /dev/null

select essai.noter('h0', (select count(*) from public.qr_liens_historique)::text) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set maintenance = true where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('patron de A : mettre en maintenance accepté',
  essai.n(essai.m('r')::jsonb) = 1 and essai.maintenance('essai-a', 'carte'), essai.m('r')) \g /dev/null
select essai.verifier('historique : une ligne « modification » (maintenance faux puis vrai, par le patron)',
  (select count(*) from public.qr_liens_historique) = essai.m('h0')::int + 1
  and exists (select 1 from public.qr_liens_historique h join public.qr_liens l on l.id = h.lien_id
               where l.etablissement_id = 'essai-a' and l.code = 'carte' and h.action = 'modification'
                 and h.avant ->> 'maintenance' = 'false' and h.apres ->> 'maintenance' = 'true'
                 and h.avant - 'maintenance' = h.apres - 'maintenance'
                 and h.par = essai.m('patron_a'))) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$update public.qr_liens set maintenance = true where etablissement_id = 'essai-b' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('consultant : mettre en maintenance un lien de B accepté',
  essai.n(essai.m('r')::jsonb) = 1 and essai.maintenance('essai-b', 'carte'), essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 3. Résolution.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte')::text) \g /dev/null
select essai.verifier('anon : maintenance avec le site, aucun passage compté',
  essai.m('r')::jsonb = '{"statut":"maintenance","site":"https://a.example.ch/"}'::jsonb
  and essai.passages('essai-a', 'carte') = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte', true, 'carte')::text) \g /dev/null
select essai.verifier('anon : maintenance aussi pour la source carte, rien compté',
  essai.m('r')::jsonb ->> 'statut' = 'maintenance' and essai.passages('essai-a', 'carte') = 1, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-b', 'carte')::text) \g /dev/null
select essai.verifier('anon : maintenance sans site quand il n''est pas connu',
  essai.m('r')::jsonb = '{"statut":"maintenance"}'::jsonb and essai.passages('essai-b', 'carte') = 0, essai.m('r')) \g /dev/null

select essai.noter('r', essai.resoudre(null, 'maison-a', 'reservation', false)::text) \g /dev/null
select essai.verifier('anon : l''autre lien de la maison reste ok',
  essai.m('r')::jsonb ->> 'statut' = 'ok', essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set actif = false where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte')::text) \g /dev/null
select essai.verifier('désactivé l''emporte sur maintenance : inactif, rien compté',
  essai.m('r')::jsonb = '{"statut":"inactif","site":"https://a.example.ch/"}'::jsonb
  and essai.passages('essai-a', 'carte') = 1, essai.m('r')) \g /dev/null

update public.etablissements set actif = false where id = 'essai-b';
select essai.noter('r', essai.resoudre(null, 'maison-b', 'carte')::text) \g /dev/null
select essai.verifier('maison inactive l''emporte sur maintenance : inactif',
  essai.m('r')::jsonb = '{"statut":"inactif"}'::jsonb, essai.m('r')) \g /dev/null
update public.etablissements set actif = true where id = 'essai-b';

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$update public.qr_liens set actif = true, maintenance = false where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.noter('r', essai.resoudre(null, 'maison-a', 'carte')::text) \g /dev/null
select essai.verifier('sortie de maintenance : ok et passage compté de nouveau',
  essai.m('r')::jsonb ->> 'statut' = 'ok' and essai.passages('essai-a', 'carte') = 2, essai.m('r')) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$insert into public.qr_liens (etablissement_id, code, nom, cible_url, maintenance) values ('essai-a', 'menu', 'Menu', 'https://a.example.ch/menu', true)$$)::text) \g /dev/null
select essai.verifier('création d''un lien en maintenance : historique « creation » avec maintenance vrai',
  essai.n(essai.m('r')::jsonb) = 1
  and exists (select 1 from public.qr_liens_historique h join public.qr_liens l on l.id = h.lien_id
               where l.code = 'menu' and h.action = 'creation' and h.apres ->> 'maintenance' = 'true')
  and essai.resoudre(null, 'maison-a', 'menu') ->> 'statut' = 'maintenance', essai.m('r')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. Retour arrière, deux fois, puis un aller et retour de plus.
-- ----------------------------------------------------------------------------
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('retour arrière : colonne retirée, corps et droits du lot 1a',
  not essai.colonne() and essai.corps_1a() and essai.droits_ok(),
  essai.md5f('public.qr_resoudre(text, text, boolean, text)') || ' ' || essai.md5f('public.qr_liens_journal()')) \g /dev/null
select essai.verifier('après le retour arrière : le lien qui était en maintenance redevient ok',
  essai.resoudre(null, 'maison-a', 'menu', false) ->> 'statut' = 'ok') \g /dev/null
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('retour arrière rejoué : accepté', not essai.colonne() and essai.corps_1a()) \g /dev/null
begin;
set local role postgres;
\i :migration
commit;
select essai.verifier('migration reposée : mêmes corps qu''au premier passage, droits gardés',
  essai.colonne() and essai.droits_ok()
  and essai.md5f('public.qr_resoudre(text, text, boolean, text)') = essai.m('md5_resoudre')
  and essai.md5f('public.qr_liens_journal()') = essai.m('md5_journal')) \g /dev/null
begin;
set local role postgres;
\i :inverse
commit;
select essai.verifier('fin : état du lot 1a', not essai.colonne() and essai.corps_1a() and essai.droits_ok()) \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom from essai.resultats order by n;
select n, nom, detail from essai.resultats where ok is not true order by n;
select essai.m('md5_resoudre') as md5_resoudre, essai.m('md5_journal') as md5_journal \gset
\echo 'empreintes des corps de la migration (qr_resoudre, qr_liens_journal) :' :md5_resoudre :md5_journal
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
