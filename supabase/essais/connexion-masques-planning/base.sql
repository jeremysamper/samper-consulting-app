-- ============================================================================
-- Essai SQL de 20261225_connexion_masques_planning.sql et de son retour arrière,
-- sur la base locale du banc (établissements Alpha et Bêta), jamais sur la
-- production :
--   bash supabase/essais/connexion-masques-planning/jouer-base.sh
-- Une seule transaction, annulée à la fin.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

do $g$
begin
  if to_regclass('devenv.identite') is null
     or not exists (select 1 from devenv.identite where cle = 'projet' and valeur = 'samper-hi-local') then
    raise exception 'REFUS : ce n''est pas la base locale du banc (devenv.identite)';
  end if;
  if to_regclass('public.postes_partages') is not null or to_regclass('public.connexion_masques') is not null then
    raise exception 'REFUS : le mode PIN ou les comptes masqués sont déjà posés sur cette base';
  end if;
end $g$;

begin;
\o /dev/null

create temp table passes (n serial primary key, libelle text not null);
create function pg_temp.ok(p_cond boolean, p_libelle text) returns void
language plpgsql as $f$
begin
  if p_cond is distinct from true then raise exception 'ÉCHEC : %', p_libelle; end if;
  insert into pg_temp.passes (libelle) values (p_libelle);
end $f$;
create function pg_temp.h(p text) returns text
language sql immutable as $f$ select encode(extensions.digest(p, 'sha256'), 'hex') $f$;
create function pg_temp.uid(p_email text) returns text
language sql stable as $f$ select id::text from auth.users where email = p_email $f$;
create function pg_temp.sous(p_role text, p_jwt jsonb, p_sql text) returns jsonb
language plpgsql as $f$
declare
  r jsonb;
begin
  perform set_config('request.jwt.claims', coalesce(p_jwt::text, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_jwt ->> 'sub', ''), true);
  execute format('set local role %I', p_role);
  execute p_sql into r;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return coalesce(r, 'null'::jsonb);
exception when others then
  return jsonb_build_object('sqlstate', sqlstate, 'message', sqlerrm);
end $f$;
create function pg_temp.moi(p_email text, p_sql text) returns jsonb
language sql as $f$
  select pg_temp.sous('authenticated', jsonb_build_object('sub', pg_temp.uid(p_email), 'role', 'authenticated', 'aal', 'aal1'), p_sql) $f$;
create function pg_temp.svc(p_sql text) returns jsonb
language sql as $f$ select pg_temp.sous('service_role', null, p_sql) $f$;
create function pg_temp.connexion(p_jeton text) returns text[]
language sql as $f$
  select array_agg(x ->> 'id') from jsonb_array_elements(pg_temp.svc(format('select public.mode_pin_personnes(%L)', pg_temp.h(p_jeton))) -> 'personnes') x $f$;
create function pg_temp.borne(p_jeton text) returns text[]
language sql as $f$
  select array_agg(x ->> 'id') from jsonb_array_elements(pg_temp.svc(format('select public.mode_pin_borne_personnes(%L)', pg_temp.h(p_jeton))) -> 'personnes') x $f$;
create function pg_temp.entrer(p_jeton text, p_email text) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_tentative(%L, %L)', pg_temp.h(p_jeton), pg_temp.uid(p_email))) $f$;
create function pg_temp.pointer(p_jeton text, p_email text) returns jsonb
language sql as $f$
  select pg_temp.svc(format('select public.mode_pin_borne_tentative(%L, %L, %L, null)', pg_temp.h(p_jeton), pg_temp.uid(p_email), gen_random_uuid())) $f$;
-- Les gestes du Planning, sous la RLS, comme le fait l'écran.
create function pg_temp.masquer(p_qui text, p_etab text, p_cible text) returns jsonb
language sql as $f$
  select pg_temp.moi(p_qui, format('with x as (insert into public.planning_masques (etablissement_id, user_id) values (%L, %L) returning 1) select to_jsonb(count(*)) from x', p_etab, pg_temp.uid(p_cible))) $f$;
create function pg_temp.afficher(p_qui text, p_etab text, p_cible text) returns jsonb
language sql as $f$
  select pg_temp.moi(p_qui, format('with x as (delete from public.planning_masques where etablissement_id = %L and user_id = %L returning 1) select to_jsonb(count(*)) from x', p_etab, pg_temp.uid(p_cible))) $f$;
create function pg_temp.releve() returns table (objet text, empreinte text)
language sql stable as $f$
  select 'fonction ' || p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid) || '|' || coalesce(p.proacl::text, ''))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'auth') and p.prokind in ('f', 'p')
  union all
  select 'politique ' || pol.schemaname || '.' || pol.tablename || '.' || pol.policyname,
         md5(concat_ws('|', pol.permissive, array_to_string(pol.roles, ','), pol.cmd, pol.qual, pol.with_check))
    from pg_policies pol
  union all
  select 'table ' || c.oid::regclass::text, md5(concat_ws('|', c.relacl::text, c.relrowsecurity, c.relnatts, obj_description(c.oid)))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'auth') and c.relkind in ('r', 'p', 'v', 'm')
$f$;

-- ── 1. Avant : l'état de la production au 24.12.2026 au soir ────────────────
\i :pin
\i :acces
\i :code
insert into public.postes_partages (etablissement_id, nom, jeton_empreinte, cree_par, expire_le)
values ('etab-alpha', 'Tablette', pg_temp.h('tab-a'), 'essai', now() + interval '30 days'),
       ('etab-beta', 'Tablette', pg_temp.h('tab-b'), 'essai', now() + interval '30 days');
insert into public.bornes_pointage (etablissement_id, nom, jeton_empreinte)
values ('etab-alpha', 'Borne', pg_temp.h('borne-a'));
insert into public.pins (user_id, empreinte) values (pg_temp.uid('serveur@alpha.test'), pg_temp.h('5071'));
update public.profiles set etablissement_ids = array['etab-alpha', 'etab-beta'] where id = pg_temp.uid('serveur@alpha.test');
select pg_temp.ok(pg_temp.masquer('patron@alpha.test', 'etab-alpha', 'serveur@alpha.test') = '1', 'le patron masque une personne dans le Planning');
create temp table avant as select pg_temp.connexion('tab-a') c, pg_temp.borne('borne-a') b;
select pg_temp.ok(pg_temp.uid('serveur@alpha.test') = any(c) and pg_temp.uid('serveur@alpha.test') = any(b),
                  'le défaut est reproduit : elle s''affiche encore à la connexion et à la borne') from avant;

-- ── 2. Migration, deux fois : une fonction et une note, rien d'autre ─────────
create temp table existant as select * from pg_temp.releve();
create temp table lignes as select (select count(*) from public.planning_masques) p, (select count(*) from public.connexion_masques) c, (select count(*) from public.pins) n;
\i :migration
\i :migration
select pg_temp.ok(array_agg(e.objet order by e.objet collate "C") = array['fonction mode_pin_personne_visible(text,text)', 'table planning_masques'],
  'modifiés : la fonction de visibilité et la note de la table')
  from pg_temp.existant e
 where not exists (select 1 from pg_temp.releve() a where a.objet = e.objet and a.empreinte = e.empreinte);
select pg_temp.ok(count(*) = 0, 'aucun objet neuf')
  from pg_temp.releve() a where not exists (select 1 from pg_temp.existant e where e.objet = a.objet);
select pg_temp.ok(l.p = (select count(*) from public.planning_masques) and l.c = (select count(*) from public.connexion_masques) and l.n = (select count(*) from public.pins),
                  'aucune ligne écrite ni effacée') from lignes l;
select pg_temp.ok(not bool_or(has_function_privilege(r, 'public.mode_pin_personne_visible(text,text)', 'EXECUTE')), 'aucun rôle de l''app n''exécute l''aide')
  from unnest(array['anon', 'authenticated', 'service_role']) r;

-- ── 3. La personne masquée dans le Planning ─────────────────────────────────
create temp table apres as select pg_temp.connexion('tab-a') c, pg_temp.borne('borne-a') b;
select pg_temp.ok(not (pg_temp.uid('serveur@alpha.test') = any(a.c)) and cardinality(a.c) = cardinality(v.c) - 1, 'elle quitte la connexion, elle seule') from apres a, avant v;
select pg_temp.ok(not (pg_temp.uid('serveur@alpha.test') = any(a.b)) and cardinality(a.b) = cardinality(v.b) - 1, 'elle quitte la borne, elle seule') from apres a, avant v;
select pg_temp.ok(pg_temp.entrer('tab-a', 'serveur@alpha.test') ->> 'erreur' = 'PERSONNE_REFUSEE', 'elle n''entre plus par code');
select pg_temp.ok(coalesce(r ->> 'ok', 'false') = 'false' and r ->> 'tentative_id' is null and r ->> 'sqlstate' is null, 'elle ne pointe plus à la borne')
  from (select pg_temp.pointer('borne-a', 'serveur@alpha.test') r) x;
select pg_temp.ok(count(*) = 1, 'son code reste') from public.pins where user_id = pg_temp.uid('serveur@alpha.test');
select pg_temp.ok(pg_temp.uid('serveur@alpha.test') = any(pg_temp.connexion('tab-b')), 'elle s''affiche toujours dans son autre établissement');
select pg_temp.ok(pg_temp.entrer('tab-b', 'serveur@alpha.test') ->> 'tentative_id' is not null, 'et y entre par code');

-- ── 4. Droits du Planning, et retour de la personne ─────────────────────────
select pg_temp.ok(pg_temp.masquer('serveur@alpha.test', 'etab-alpha', 'hote@alpha.test') ->> 'sqlstate' = '42501', 'l''équipe ne masque personne');
select pg_temp.ok(pg_temp.masquer('patron@beta.test', 'etab-alpha', 'hote@alpha.test') ->> 'sqlstate' = '42501', 'ni le patron d''un autre établissement');
select pg_temp.ok(pg_temp.uid('hote@alpha.test') = any(pg_temp.connexion('tab-a')), 'ces refus ne cachent personne');
select pg_temp.moi('patron@alpha.test', format('select to_jsonb(public.connexion_masques_definir(%L, %L))', 'etab-alpha', array[pg_temp.uid('hote@alpha.test')]));
select pg_temp.ok(not (pg_temp.uid('hote@alpha.test') = any(pg_temp.connexion('tab-a'))), 'masquer dans Réglages, Comptes, marche comme avant');
select pg_temp.ok(pg_temp.afficher('patron@alpha.test', 'etab-alpha', 'serveur@alpha.test') = '1', 'le patron la réaffiche dans le Planning');
select pg_temp.ok(pg_temp.uid('serveur@alpha.test') = any(pg_temp.connexion('tab-a')) and pg_temp.uid('serveur@alpha.test') = any(pg_temp.borne('borne-a')), 'elle revient à la connexion et à la borne');
select pg_temp.ok(pg_temp.entrer('tab-a', 'serveur@alpha.test') ->> 'tentative_id' is not null, 'et entre avec le même code');

-- ── 5. Retour arrière, deux fois ────────────────────────────────────────────
\i :inverse
\i :inverse
select pg_temp.ok(count(*) = 0, 'retour arrière : l''existant intact')
  from pg_temp.existant e full join pg_temp.releve() a on a.objet = e.objet and a.empreinte = e.empreinte
 where a.objet is null or e.objet is null;

\o
select n, libelle from pg_temp.passes order by n;
rollback;
