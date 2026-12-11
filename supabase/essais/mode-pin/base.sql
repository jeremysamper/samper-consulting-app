-- ============================================================================
-- Essai SQL de 20261210b_mode_pin.sql et de son retour arrière, sur la base
-- locale du banc (devenv des branches hi-*, maisons Alpha et Bêta), jamais
-- sur la production :
--   bash supabase/essais/mode-pin/jouer-base.sh
-- Tout tourne dans une seule transaction, annulée à la fin : la base locale
-- finit comme elle a commencé. Les appels passent par les vraies fonctions,
-- sous les rôles de l'app (anon ; authenticated avec request.jwt.claims ;
-- service_role, celui de la fonction connexion-pin) ; les contrôles se lisent
-- sous postgres, le rôle qui applique les migrations en production. Les
-- sessions d'auth.sessions sont simulées ici ; le banc HTTP (banc.mjs) les
-- obtient du vrai GoTrue. Un appel qui écrit et sa relecture ne partagent
-- jamais la même requête : une sous-requête lit l'instantané du début de la
-- requête et ne verrait pas l'écriture.
--
-- Ordre : gardes, relevé de l'existant, migration deux fois, rien d'existant
-- touché, droits, bornes de la journée, RPC de la direction, fonctions de
-- service et compteurs, poste échu, confirmer et changer_pin, remise à zéro,
-- révocation, purge, balayage, gestes sensibles depuis une session PIN,
-- retour arrière deux fois, l'existant intact.
-- ============================================================================
\set ON_ERROR_STOP 1
\if :{?migration}
\else
  do $u$ begin raise exception 'usage : psql -v migration=<migration.sql> -v inverse=<retour.sql> -f base.sql'; end $u$;
\endif
\if :{?inverse}
\else
  do $u$ begin raise exception 'usage : psql -v migration=<migration.sql> -v inverse=<retour.sql> -f base.sql'; end $u$;
\endif
\pset pager off
set client_min_messages = warning;

do $g$
begin
  if exists (select 1 from public.etablissements
              where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur la base locale du banc';
  end if;
  if to_regclass('devenv.identite') is null
     or not exists (select 1 from devenv.identite where cle = 'projet' and valeur = 'samper-hi-local') then
    raise exception 'REFUS : ce n''est pas la base locale du banc (devenv.identite)';
  end if;
  if to_regclass('public.postes_partages') is not null then
    raise exception 'REFUS : le mode PIN est déjà posé sur cette base, jouer d''abord son retour arrière';
  end if;
end $g$;

begin;
\o /dev/null

-- ── 1. Aides (pg_temp : elles partent avec la session) ──────────────────────
create temp table passes (n serial primary key, libelle text not null);
create temp table memo (cle text primary key, val jsonb);

create function pg_temp.ok(p_cond boolean, p_libelle text) returns void
language plpgsql as $f$
begin
  if p_cond is distinct from true then
    raise exception 'ÉCHEC : %', p_libelle;
  end if;
  insert into pg_temp.passes (libelle) values (p_libelle);
end $f$;

create function pg_temp.garder(p_cle text, p_val jsonb) returns jsonb
language sql as $f$
  insert into pg_temp.memo (cle, val) values (p_cle, p_val)
  on conflict (cle) do update set val = excluded.val
  returning val;
$f$;
create function pg_temp.m(p_cle text) returns jsonb
language sql stable as $f$ select val from pg_temp.memo where cle = p_cle $f$;
create function pg_temp.t(p_cle text) returns text
language sql stable as $f$ select val #>> '{}' from pg_temp.memo where cle = p_cle $f$;
create function pg_temp.s(p_cle text) returns uuid
language sql stable as $f$ select (val #>> '{}')::uuid from pg_temp.memo where cle = p_cle $f$;
create function pg_temp.h(p text) returns text
language sql immutable as $f$ select encode(extensions.digest(p, 'sha256'), 'hex') $f$;
create function pg_temp.uid(p_email text) returns text
language sql stable as $f$ select id::text from auth.users where email = p_email $f$;

-- Appel sous un rôle de l'app : rend le résultat jsonb, ou l'erreur
-- { sqlstate, message }. Le rôle et les claims ne survivent pas à l'appel.
create function pg_temp.sous(p_role text, p_jwt jsonb, p_sql text) returns jsonb
language plpgsql as $f$
declare
  r jsonb;
begin
  perform set_config('request.jwt.claims', coalesce(p_jwt::text, ''), true);
  execute format('set local role %I', p_role);
  execute p_sql into r;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return coalesce(r, 'null'::jsonb);
exception when others then
  return jsonb_build_object('sqlstate', sqlstate, 'message', sqlerrm);
end $f$;

-- Jeton comme GoTrue le signe : sub, aal et session_id. pg_temp.jwt prend la
-- session ouverte par mot de passe de l'adresse, créée au premier appel ;
-- pg_temp.jeton prend une session donnée, en texte libre pour essayer un
-- session_id absent ou mal formé.
create function pg_temp.jeton(p_email text, p_aal text, p_session text) returns jsonb
language sql stable as $f$
  select jsonb_strip_nulls(jsonb_build_object('sub', u.id::text, 'role', 'authenticated', 'aal', p_aal,
                                              'email', u.email, 'session_id', p_session))
    from auth.users u where u.email = p_email;
$f$;
create function pg_temp.jwt(p_email text, p_aal text) returns jsonb
language plpgsql as $f$
declare
  v_cle     text := 'mot de passe ' || p_email;
  v_session text := (select m.val #>> '{}' from pg_temp.memo m where m.cle = v_cle);
begin
  if v_session is null and exists (select 1 from auth.users u where u.email = p_email) then
    v_session := pg_temp.session(p_email, 'password')::text;
    perform pg_temp.garder(v_cle, to_jsonb(v_session));
  end if;
  return pg_temp.jeton(p_email, p_aal, v_session);
end $f$;
create function pg_temp.rpc(p_email text, p_aal text, p_sql text) returns jsonb
language sql as $f$ select pg_temp.sous('authenticated', pg_temp.jwt(p_email, p_aal), p_sql) $f$;
create function pg_temp.rpc_s(p_email text, p_aal text, p_session text, p_sql text) returns jsonb
language sql as $f$ select pg_temp.sous('authenticated', pg_temp.jeton(p_email, p_aal, p_session), p_sql) $f$;
create function pg_temp.svc(p_sql text) returns jsonb
language sql as $f$ select pg_temp.sous('service_role', null, p_sql) $f$;

create function pg_temp.personnes(p_jh text) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_personnes(%L)', p_jh)) $f$;
create function pg_temp.tentative(p_jh text, p_user text) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_tentative(%L, %L)', p_jh, p_user)) $f$;
create function pg_temp.emettre(p_tentative text) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_emettre(%L::uuid)', p_tentative)) $f$;
create function pg_temp.entrer(p_jh text, p_user text) returns jsonb
language sql as $f$ select pg_temp.emettre(pg_temp.tentative(p_jh, p_user) ->> 'tentative_id') $f$;
create function pg_temp.inscription(p_jh text, p_code text) returns jsonb
language sql as $f$
  select pg_temp.svc(format('select public.mode_pin_inscription(%L, %L)', p_jh, pg_temp.h(p_code)))
$f$;
create function pg_temp.inscrire(p_jh text, p_invitation text, p_user text, p_empreinte text) returns jsonb
language sql as $f$
  select pg_temp.svc(format('select public.mode_pin_inscrire(%L, %L::uuid, %L, %L)',
                            p_jh, p_invitation, p_user, p_empreinte))
$f$;
create function pg_temp.confirmer(p_jh text, p_session uuid, p_user text) returns jsonb
language sql as $f$
  select pg_temp.svc(format('select public.mode_pin_confirmer(%L, %L::uuid, %L)', p_jh, p_session, p_user))
$f$;
create function pg_temp.changer(p_user text, p_session uuid, p_empreinte text) returns jsonb
language sql as $f$
  select pg_temp.svc(format('select public.mode_pin_changer(%L, %L::uuid, %L)', p_user, p_session, p_empreinte))
$f$;
create function pg_temp.essais(p_jh text, p_user text, p_n integer) returns jsonb
language plpgsql as $f$
declare
  r jsonb := '[]'::jsonb;
begin
  for i in 1..p_n loop
    r := r || jsonb_build_array(pg_temp.tentative(p_jh, p_user));
  end loop;
  return r;
end $f$;
-- Réponses d'une série d'essais : essais restants, ou le code d'erreur.
create function pg_temp.suite(p_essais jsonb) returns text[]
language sql immutable as $f$
  select array_agg(coalesce(x #>> '{si_echec,essais_restants}', x #>> '{si_echec,erreur}', x ->> 'erreur')
                   order by o)
    from jsonb_array_elements(p_essais) with ordinality as e(x, o)
$f$;

-- Session simulée comme GoTrue l'écrit : une ligne d'auth.sessions et sa
-- méthode dans auth.mfa_amr_claims.
create function pg_temp.session(p_email text, p_methode text, p_cree timestamptz default now()) returns uuid
language plpgsql as $f$
declare
  v uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at, aal)
  values (v, (select id from auth.users where email = p_email), p_cree, p_cree, 'aal1');
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
  values (gen_random_uuid(), v, p_cree, p_cree, p_methode);
  return v;
end $f$;
create function pg_temp.vivante(p_session uuid) returns boolean
language sql stable as $f$ select exists (select 1 from auth.sessions where id = p_session) $f$;

-- Relevé de l'existant : fonctions et droits, politiques, tables et droits,
-- tâches planifiées.
create function pg_temp.releve() returns table (objet text, empreinte text)
language sql stable as $f$
  select 'fonction ' || p.oid::regprocedure::text,
         md5(pg_get_functiondef(p.oid) || '|' || coalesce(p.proacl::text, '') || '|' || pg_get_userbyid(p.proowner))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'auth') and p.prokind in ('f', 'p')
  union all
  select 'politique ' || pol.schemaname || '.' || pol.tablename || '.' || pol.policyname,
         md5(concat_ws('|', pol.permissive, array_to_string(pol.roles, ','), pol.cmd, pol.qual, pol.with_check))
    from pg_policies pol
  union all
  select 'table ' || c.oid::regclass::text,
         md5(concat_ws('|', c.relacl::text, c.relrowsecurity, c.relforcerowsecurity, c.relnatts))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'auth') and c.relkind in ('r', 'p', 'v', 'm')
  union all
  select 'tâche ' || coalesce(j.jobname, j.jobid::text),
         md5(concat_ws('|', j.schedule, j.command, j.username, j.active))
    from cron.job j
$f$;

select pg_temp.garder(k, to_jsonb(pg_temp.uid(e))) from (values
  ('patron_a', 'patron@alpha.test'), ('patron_b', 'patron@beta.test'),
  ('multi', 'patron.multi@samper.test'), ('consultant', 'consultant@samper.test'),
  ('cuis_a', 'cuisinier@alpha.test'), ('cuis2_a', 'cuisiniere.b@alpha.test'),
  ('serveur_a', 'serveur@alpha.test'), ('hote_a', 'hote@alpha.test'),
  ('resp_a', 'resp.cuisine@alpha.test'), ('desactive_a', 'desactive@alpha.test'),
  ('cuis_b', 'cuisinier@beta.test'), ('gouv_b', 'gouvernante@beta.test'),
  ('sans_etab', 'sans.etablissement@samper.test'), ('sans_profil', 'sans.profil@samper.test')
) v(k, e);
select pg_temp.ok(count(*) = 14 and bool_and(val is not null), 'les quatorze personnes du banc sont là')
  from pg_temp.memo;

create temp table existant as select * from pg_temp.releve();

-- ── 2. Migration, deux fois ─────────────────────────────────────────────────
\i :migration
\i :migration

-- ── 3. Rien d'existant touché, seuls les objets du mode PIN apparaissent ────
select pg_temp.ok(count(*) = 0, 'aucune fonction, politique, table ni tâche existante modifiée ou retirée')
  from pg_temp.existant e
 where not exists (select 1 from pg_temp.releve() a where a.objet = e.objet and a.empreinte = e.empreinte);
select pg_temp.ok(
  array_agg(a.objet order by a.objet collate "C") = array[
    'fonction mode_pin_balayer(timestamp with time zone)',
    'fonction mode_pin_changer(text,uuid,text)',
    'fonction mode_pin_confirmer(text,uuid,text)',
    'fonction mode_pin_couper(uuid[],timestamp with time zone)',
    'fonction mode_pin_debut_de_journee(timestamp with time zone)',
    'fonction mode_pin_direction(text,boolean)',
    'fonction mode_pin_emettre(uuid)',
    'fonction mode_pin_fin_de_journee(timestamp with time zone)',
    'fonction mode_pin_inscription(text,text)',
    'fonction mode_pin_inscrire(text,uuid,text,text)',
    'fonction mode_pin_personne_admise(text,text,text[])',
    'fonction mode_pin_personnes(text)',
    'fonction mode_pin_peut_inviter(text,text)',
    'fonction mode_pin_poste_bloque_jusqu_a(uuid,text,timestamp with time zone)',
    'fonction mode_pin_purger(timestamp with time zone)',
    'fonction mode_pin_session_mot_de_passe(uuid)',
    'fonction mode_pin_sessions_a_couper(uuid,text,timestamp with time zone,timestamp with time zone)',
    'fonction mode_pin_tentative(text,text)',
    'fonction pin_inviter(text,text)',
    'fonction pin_personnes_maison(text)',
    'fonction poste_comptes_definir(uuid,text[])',
    'fonction poste_renommer(uuid,text)',
    'fonction poste_renouveler(uuid)',
    'fonction poste_revoquer(uuid)',
    'fonction poste_verrouiller(text,text)',
    'fonction postes_lister(text)',
    'table pin_echecs', 'table pin_invitations', 'table pin_sessions', 'table pins',
    'table postes_partages',
    'tâche mode-pin-balayage-5min', 'tâche mode-pin-purge-4h05'],
  'objets neufs : 26 fonctions, 5 tables, 2 tâches, aucune politique')
  from pg_temp.releve() a
 where not exists (select 1 from pg_temp.existant e where e.objet = a.objet);

-- ── 4. Droits ───────────────────────────────────────────────────────────────
create temp table tables_pin (t regclass);
insert into tables_pin values ('public.postes_partages'), ('public.pins'), ('public.pin_invitations'),
                              ('public.pin_sessions'), ('public.pin_echecs');
select pg_temp.ok(bool_and(c.relrowsecurity), 'RLS active sur les cinq tables')
  from pg_temp.tables_pin x join pg_class c on c.oid = x.t;
select pg_temp.ok(count(*) = 0, 'aucune politique sur les cinq tables : rien ne passe hors des fonctions')
  from pg_policy pol join pg_temp.tables_pin x on x.t = pol.polrelid;
select pg_temp.ok(not bool_or(has_table_privilege(r, x.t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
                  'aucun droit de table pour anon, authenticated, service_role')
  from pg_temp.tables_pin x, unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.ok(count(*) = 0, 'aucun droit de table pour PUBLIC')
  from pg_temp.tables_pin x join pg_class c on c.oid = x.t, aclexplode(c.relacl) a
 where a.grantee = 0;

create temp table fonctions_pin (sig regprocedure, famille text);
insert into fonctions_pin values
  ('public.mode_pin_fin_de_journee(timestamptz)', 'aide'),
  ('public.mode_pin_debut_de_journee(timestamptz)', 'aide'),
  ('public.mode_pin_direction(text, boolean)', 'aide'),
  ('public.mode_pin_session_mot_de_passe(uuid)', 'aide'),
  ('public.mode_pin_personne_admise(text, text, text[])', 'aide'),
  ('public.mode_pin_peut_inviter(text, text)', 'aide'),
  ('public.mode_pin_poste_bloque_jusqu_a(uuid, text, timestamptz)', 'aide'),
  ('public.mode_pin_sessions_a_couper(uuid, text, timestamptz, timestamptz)', 'aide'),
  ('public.mode_pin_couper(uuid[], timestamptz)', 'aide'),
  ('public.mode_pin_purger(timestamptz)', 'aide'),
  ('public.mode_pin_balayer(timestamptz)', 'aide'),
  ('public.mode_pin_personnes(text)', 'service'),
  ('public.mode_pin_tentative(text, text)', 'service'),
  ('public.mode_pin_emettre(uuid)', 'service'),
  ('public.mode_pin_inscription(text, text)', 'service'),
  ('public.mode_pin_inscrire(text, uuid, text, text)', 'service'),
  ('public.mode_pin_confirmer(text, uuid, text)', 'service'),
  ('public.mode_pin_changer(text, uuid, text)', 'service'),
  ('public.poste_verrouiller(text, text)', 'rpc'),
  ('public.poste_renouveler(uuid)', 'rpc'),
  ('public.poste_revoquer(uuid)', 'rpc'),
  ('public.postes_lister(text)', 'rpc'),
  ('public.poste_comptes_definir(uuid, text[])', 'rpc'),
  ('public.poste_renommer(uuid, text)', 'rpc'),
  ('public.pin_inviter(text, text)', 'rpc'),
  ('public.pin_personnes_maison(text)', 'rpc');
select pg_temp.ok(bool_and(p.proconfig @> array['search_path=""']), 'search_path vide fixé sur les 26 fonctions')
  from pg_temp.fonctions_pin f join pg_proc p on p.oid = f.sig;
select pg_temp.ok(bool_and(p.prosecdef = (p.proname not in ('mode_pin_fin_de_journee', 'mode_pin_debut_de_journee'))),
                  'security definer partout, sauf les deux bornes de la journée qui ne lisent aucune table')
  from pg_temp.fonctions_pin f join pg_proc p on p.oid = f.sig;
select pg_temp.ok(bool_and(pg_get_userbyid(p.proowner) = current_user), 'fonctions au rôle qui applique la migration')
  from pg_temp.fonctions_pin f join pg_proc p on p.oid = f.sig;
select pg_temp.ok(count(*) = 0, 'aucun droit d''exécution pour PUBLIC')
  from pg_temp.fonctions_pin f join pg_proc p on p.oid = f.sig, aclexplode(p.proacl) a
 where a.grantee = 0;
select pg_temp.ok(bool_and(has_function_privilege(r, f.sig, 'EXECUTE')
                           = case f.famille when 'service' then r = 'service_role'
                                            when 'rpc' then r = 'authenticated'
                                            else false end),
                  'exécution : aides à personne, service à service_role seul, RPC à authenticated seul')
  from pg_temp.fonctions_pin f, unnest(array['anon', 'authenticated', 'service_role']) r;

select pg_temp.ok(count(*) = 1, 'tâche planifiée une seule fois malgré deux passages')
  from cron.job where jobname = 'mode-pin-purge-4h05';
select pg_temp.ok(exists (select 1 from cron.job
                           where jobname = 'mode-pin-purge-4h05' and schedule = '5 2,3 * * *'
                             and command = 'select public.mode_pin_purger()'
                             and username = current_user and active),
                  'tâche : 2 h 05 et 3 h 05 UTC, sous le propriétaire des fonctions');
select pg_temp.ok((select count(*) from cron.job where jobname = 'mode-pin-balayage-5min') = 1
                  and exists (select 1 from cron.job
                               where jobname = 'mode-pin-balayage-5min' and schedule = '*/5 * * * *'
                                 and command = 'select public.mode_pin_balayer()'
                                 and username = current_user and active),
                  'balayage : planifié une seule fois, toutes les 5 minutes, sous le propriétaire des fonctions');

-- ── 5. Bornes de la journée, heure de Zurich ────────────────────────────────
select pg_temp.ok(public.mode_pin_fin_de_journee('2026-12-10 22:00+00') = '2026-12-11 03:00+00', 'fin : 23 h, 4 h le lendemain (hiver)');
select pg_temp.ok(public.mode_pin_fin_de_journee('2026-12-11 02:59+00') = '2026-12-11 03:00+00', 'fin : 3 h 59, 4 h le jour même');
select pg_temp.ok(public.mode_pin_fin_de_journee('2026-12-11 03:00+00') = '2026-12-12 03:00+00', 'fin : 4 h pile, 4 h le lendemain');
select pg_temp.ok(public.mode_pin_fin_de_journee('2026-07-01 12:00+00') = '2026-07-02 02:00+00', 'fin : 14 h, 4 h le lendemain (été)');
select pg_temp.ok(public.mode_pin_fin_de_journee('2027-03-27 21:00+00') = '2027-03-28 02:00+00', 'fin : nuit du passage à l''heure d''été');
select pg_temp.ok(public.mode_pin_fin_de_journee('2026-10-24 22:00+00') = '2026-10-25 03:00+00', 'fin : nuit du passage à l''heure d''hiver');
select pg_temp.ok(public.mode_pin_debut_de_journee('2026-12-11 03:05+00') = '2026-12-11 03:00+00', 'début : 3 h 05 UTC en hiver, 4 h du jour');
select pg_temp.ok(public.mode_pin_debut_de_journee('2026-12-11 02:05+00') = '2026-12-10 03:00+00', 'début : 2 h 05 UTC en hiver, 4 h de la veille (passage sans effet)');
select pg_temp.ok(public.mode_pin_debut_de_journee('2026-07-02 02:05+00') = '2026-07-02 02:00+00', 'début : 2 h 05 UTC en été, 4 h du jour');
select pg_temp.ok(public.mode_pin_debut_de_journee('2026-07-02 03:05+00') = '2026-07-02 02:00+00', 'début : 3 h 05 UTC en été, 4 h du jour (passage répété)');

-- ── 6. RPC de la direction : gardes ─────────────────────────────────────────
select pg_temp.ok(pg_temp.sous('anon', null, $q$select public.poste_verrouiller('etab-alpha', 'x')$q$) ->> 'message'
                  like 'permission denied%', 'anon : RPC interdite');
select pg_temp.ok(pg_temp.svc($q$select public.poste_verrouiller('etab-alpha', 'x')$q$) ->> 'message'
                  like 'permission denied%', 'service_role : RPC interdite');
select pg_temp.ok(pg_temp.sous('authenticated', null, $q$select public.poste_verrouiller('etab-alpha', 'x')$q$) ->> 'message'
                  = 'DROIT_REFUSE', 'authenticated sans personne : DROIT_REFUSE');
select pg_temp.ok(pg_temp.rpc('cuisinier@alpha.test', 'aal2', $q$select public.poste_verrouiller('etab-alpha', 'x')$q$)
                  = jsonb_build_object('sqlstate', '42501', 'message', 'DROIT_REFUSE'), 'cuisinier aal2 : DROIT_REFUSE (42501)');
select pg_temp.ok(pg_temp.rpc('consultant@samper.test', 'aal1', $q$select public.poste_verrouiller('etab-alpha', 'x')$q$)
                  = jsonb_build_object('sqlstate', '42501', 'message', 'AAL2_REQUIS'), 'consultant aal1 : AAL2_REQUIS (42501)');
select pg_temp.ok(pg_temp.rpc('patron@alpha.test', 'aal2', $q$select public.poste_verrouiller('etab-beta', 'x')$q$) ->> 'message'
                  = 'DROIT_REFUSE', 'patron d''Alpha sur Bêta : DROIT_REFUSE');
select pg_temp.ok(pg_temp.rpc('sans.profil@samper.test', 'aal2', $q$select public.poste_verrouiller('etab-alpha', 'x')$q$) ->> 'message'
                  = 'DROIT_REFUSE', 'compte sans profil : DROIT_REFUSE');
update public.profiles set actif = false where id = pg_temp.t('patron_b');
select pg_temp.ok(pg_temp.rpc('patron@beta.test', 'aal2', $q$select public.poste_verrouiller('etab-beta', 'x')$q$) ->> 'message'
                  = 'DROIT_REFUSE', 'patron inactif : DROIT_REFUSE');
update public.profiles set actif = true, etablissement_ids = array[null, 'etab-beta'] where id = pg_temp.t('patron_b');
select pg_temp.ok(pg_temp.rpc('patron@beta.test', 'aal2', $q$select public.poste_verrouiller('etab-alpha', 'x')$q$) ->> 'message'
                  = 'DROIT_REFUSE', 'établissements avec un NULL : refus, sans erreur');
update public.profiles set etablissement_ids = array['etab-beta'] where id = pg_temp.t('patron_b');

select pg_temp.garder('poste_a', pg_temp.rpc('patron@alpha.test', 'aal1',
  $q$select public.poste_verrouiller('etab-alpha', '  Tablette du passe  ')$q$));
select pg_temp.garder('jh_a', to_jsonb(pg_temp.h(pg_temp.m('poste_a') ->> 'jeton')));
select pg_temp.garder('id_a', pg_temp.m('poste_a') -> 'poste_id');
select pg_temp.ok(pg_temp.m('poste_a') ->> 'jeton' ~ '^[0-9a-f]{64}$', 'verrouiller (patron aal1, session par mot de passe) : jeton de 64 caractères hexadécimaux');
select pg_temp.ok((pg_temp.m('poste_a') ->> 'expire_le')::timestamptz = now() + interval '30 days', 'verrouiller : 30 jours');
select pg_temp.ok(exists (select 1 from public.postes_partages pp
                           where pp.id = pg_temp.s('id_a') and pp.nom = 'Tablette du passe'
                             and pp.jeton_empreinte = pg_temp.t('jh_a') and pp.cree_par = pg_temp.t('patron_a')
                             and pp.comptes_affiches is null and pp.etablissement_id = 'etab-alpha'),
                  'verrouiller : nom nettoyé, empreinte sha256 seule, auteur, tout le monde affiché');
select pg_temp.ok(not exists (select 1 from public.postes_partages pp where pp.jeton_empreinte = pg_temp.m('poste_a') ->> 'jeton'),
                  'le jeton en clair n''est gardé nulle part');
select pg_temp.garder('poste_a2', pg_temp.rpc('patron@alpha.test', 'aal2', $q$select public.poste_verrouiller('etab-alpha', '   ')$q$));
select pg_temp.garder('poste_a3', pg_temp.rpc('patron@alpha.test', 'aal2', $q$select public.poste_verrouiller('etab-alpha', null)$q$));
select pg_temp.garder('poste_a4', pg_temp.rpc('patron@alpha.test', 'aal2',
  format('select public.poste_verrouiller(%L, %L)', 'etab-alpha', repeat('Tablette longue ', 6))));
select pg_temp.garder('jh_a2', to_jsonb(pg_temp.h(pg_temp.m('poste_a2') ->> 'jeton')));
select pg_temp.garder('jh_a3', to_jsonb(pg_temp.h(pg_temp.m('poste_a3') ->> 'jeton')));
select pg_temp.garder('jh_a4', to_jsonb(pg_temp.h(pg_temp.m('poste_a4') ->> 'jeton')));
select pg_temp.ok((select array_agg(pp.nom order by pp.cree_le, pp.nom) from public.postes_partages pp
                    where pp.id in ((pg_temp.m('poste_a2') ->> 'poste_id')::uuid, (pg_temp.m('poste_a3') ->> 'poste_id')::uuid))
                  = array['Tablette', 'Tablette']
                  and (select char_length(pp.nom) from public.postes_partages pp
                        where pp.id = (pg_temp.m('poste_a4') ->> 'poste_id')::uuid) = 60,
                  'verrouiller : nom vide ou absent donne « Tablette », nom long coupé à 60');
select pg_temp.garder('poste_b', pg_temp.rpc('patron.multi@samper.test', 'aal2', $q$select public.poste_verrouiller('etab-beta', 'Réception')$q$));
select pg_temp.garder('jh_b', to_jsonb(pg_temp.h(pg_temp.m('poste_b') ->> 'jeton')));
select pg_temp.garder('id_b', pg_temp.m('poste_b') -> 'poste_id');
select pg_temp.ok(pg_temp.t('jh_b') ~ '^[0-9a-f]{64}$', 'patron de deux maisons, aal2 : verrouille Bêta');
select pg_temp.ok(pg_temp.rpc('consultant@samper.test', 'aal2', $q$select public.poste_verrouiller('etab-beta', 'Bureau')$q$) ? 'jeton',
                  'consultant aal2 : verrouille');

select pg_temp.garder('liste_postes', pg_temp.rpc('patron@alpha.test', 'aal1',
  $q$select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.postes_lister('etab-alpha') x$q$));
select pg_temp.ok(jsonb_array_length(pg_temp.m('liste_postes')) = 4
                  and pg_temp.m('liste_postes') @> jsonb_build_array(jsonb_build_object('id', pg_temp.t('id_a'), 'nom', 'Tablette du passe'))
                  and (select bool_and(x ?& array['id', 'nom', 'cree_le', 'expire_le', 'revoque_le', 'vu_le', 'comptes_affiches']
                                       and not x ? 'jeton_empreinte')
                         from jsonb_array_elements(pg_temp.m('liste_postes')) x),
                  'postes_lister aal1 : les quatre postes d''Alpha, sans empreinte');
select pg_temp.ok(pg_temp.rpc('patron@beta.test', 'aal1', $q$select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.postes_lister('etab-alpha') x$q$) ->> 'message'
                  = 'DROIT_REFUSE', 'postes_lister d''une autre maison : DROIT_REFUSE');

-- Renommer : mêmes règles de nom qu'au verrouillage, aal1 suffit.
select pg_temp.rpc('patron@alpha.test', 'aal1',
  format('select to_jsonb(public.poste_renommer(%L, %L)::text)', pg_temp.t('id_a'), '  Tablette du bar  '));
select pg_temp.ok((select pp.nom from public.postes_partages pp where pp.id = pg_temp.s('id_a')) = 'Tablette du bar',
                  'renommer aal1 : nom changé, espaces retirés');
select pg_temp.rpc('patron@alpha.test', 'aal1',
  format('select to_jsonb(public.poste_renommer(%L, %L)::text)', pg_temp.t('id_a'), '   '));
select pg_temp.ok((select pp.nom from public.postes_partages pp where pp.id = pg_temp.s('id_a')) = 'Tablette',
                  'renommer avec un nom vide : « Tablette »');
select pg_temp.ok(pg_temp.rpc('cuisinier@alpha.test', 'aal2', format('select to_jsonb(public.poste_renommer(%L, %L)::text)', pg_temp.t('id_a'), 'x')) ->> 'message' = 'DROIT_REFUSE'
                  and pg_temp.rpc('patron@beta.test', 'aal2', format('select to_jsonb(public.poste_renommer(%L, %L)::text)', pg_temp.t('id_a'), 'x')) ->> 'message' = 'DROIT_REFUSE'
                  and pg_temp.rpc('patron@alpha.test', 'aal1', format('select to_jsonb(public.poste_renommer(%L, %L)::text)', gen_random_uuid(), 'x'))
                      = jsonb_build_object('sqlstate', 'P0002', 'message', 'POSTE_INCONNU'),
                  'renommer : un cuisinier et une autre maison refusés (DROIT_REFUSE), poste inconnu (POSTE_INCONNU)');
select pg_temp.rpc('patron@alpha.test', 'aal1',
  format('select to_jsonb(public.poste_renommer(%L, %L)::text)', pg_temp.t('id_a'), 'Tablette du passe'));
select pg_temp.ok((select pp.nom from public.postes_partages pp where pp.id = pg_temp.s('id_a')) = 'Tablette du passe',
                  'renommer de nouveau : nom rendu');

select pg_temp.ok(pg_temp.rpc('consultant@samper.test', 'aal1', format('select public.poste_renouveler(%L)', pg_temp.t('id_a'))) ->> 'message'
                  = 'AAL2_REQUIS', 'renouveler, consultant aal1 : AAL2_REQUIS');
select pg_temp.ok(pg_temp.rpc('patron@beta.test', 'aal2', format('select public.poste_renouveler(%L)', pg_temp.t('id_a'))) ->> 'message'
                  = 'DROIT_REFUSE', 'renouveler le poste d''une autre maison : DROIT_REFUSE');
select pg_temp.ok(pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.poste_renouveler(%L)', gen_random_uuid()))
                  = jsonb_build_object('sqlstate', 'P0002', 'message', 'POSTE_INCONNU'), 'renouveler un poste inconnu : POSTE_INCONNU (P0002)');
select pg_temp.garder('renouv_a', pg_temp.rpc('patron@alpha.test', 'aal1', format('select public.poste_renouveler(%L)', pg_temp.t('id_a'))));
select pg_temp.ok(pg_temp.m('renouv_a') = jsonb_build_object('expire_le', now() + interval '30 days')
                  and exists (select 1 from public.postes_partages pp where pp.id = pg_temp.s('id_a')
                                 and pp.renouvele_par = pg_temp.t('patron_a') and pp.renouvele_le = now()),
                  'renouveler (patron aal1) : 30 jours de plus, auteur noté');

select pg_temp.ok(pg_temp.rpc('cuisinier@alpha.test', 'aal2', format('select to_jsonb(public.poste_comptes_definir(%L, null)::text)', pg_temp.t('id_a'))) ->> 'message'
                  = 'DROIT_REFUSE', 'comptes affichés par un cuisinier : DROIT_REFUSE');
select pg_temp.rpc('patron@alpha.test', 'aal1',
  format('select to_jsonb(public.poste_comptes_definir(%L, %L::text[])::text)', pg_temp.t('id_a'),
         array[pg_temp.t('cuis_a'), pg_temp.t('cuis_b'), pg_temp.t('cuis_a'), null, pg_temp.t('serveur_a')]));
select pg_temp.ok((select pp.comptes_affiches from public.postes_partages pp where pp.id = pg_temp.s('id_a'))
                  = array[pg_temp.t('cuis_a'), pg_temp.t('serveur_a')],
                  'comptes affichés aal1 : personnes de la maison seules, sans doublon ni NULL, dans l''ordre donné');
select pg_temp.rpc('patron@alpha.test', 'aal1', format('select to_jsonb(public.poste_comptes_definir(%L, %L::text[])::text)', pg_temp.t('id_a'), '{}'));
select pg_temp.ok((select pp.comptes_affiches from public.postes_partages pp where pp.id = pg_temp.s('id_a')) = '{}'::text[],
                  'comptes affichés : liste vide gardée (personne)');
select pg_temp.rpc('patron@alpha.test', 'aal1', format('select to_jsonb(public.poste_comptes_definir(%L, null)::text)', pg_temp.t('id_a')));
select pg_temp.ok((select pp.comptes_affiches from public.postes_partages pp where pp.id = pg_temp.s('id_a')) is null,
                  'comptes affichés : null remet tout le monde');

select pg_temp.ok(pg_temp.rpc('consultant@samper.test', 'aal1', format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis_a'), 'etab-alpha')) ->> 'message'
                  = 'AAL2_REQUIS', 'inviter, consultant aal1 : AAL2_REQUIS');
select pg_temp.ok(pg_temp.rpc('patron@beta.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis_a'), 'etab-alpha')) ->> 'message'
                  = 'DROIT_REFUSE', 'inviter dans une autre maison : DROIT_REFUSE');
select pg_temp.ok(bool_and(pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t(k), 'etab-alpha'))
                           = jsonb_build_object('sqlstate', '22023', 'message', 'PERSONNE_REFUSEE')),
                  'inviter un consultant, un compte inactif, une personne d''une autre maison, sans maison ou sans profil : PERSONNE_REFUSEE (22023)')
  from unnest(array['consultant', 'desactive_a', 'cuis_b', 'sans_etab', 'sans_profil']) k;

-- Portée du code (revue de sécurité) : qui voit le code ouvre la session de
-- la personne, avec ses droits dans toutes ses maisons. Le temps du bloc, le
-- serveur d'Alpha travaille aussi à Bêta et la responsable de cuisine est
-- patronne ; le bloc remet les deux profils en l'état et ne laisse aucun code.
select pg_temp.garder('serveur_a_etabs', to_jsonb(p.etablissement_ids)) from public.profiles p where p.id = pg_temp.t('serveur_a');
select pg_temp.garder('resp_a_role', to_jsonb(p.role)) from public.profiles p where p.id = pg_temp.t('resp_a');
update public.profiles set etablissement_ids = array['etab-alpha', 'etab-beta'] where id = pg_temp.t('serveur_a');
update public.profiles set role = 'patron' where id = pg_temp.t('resp_a');
select pg_temp.ok(bool_and(pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t(k), 'etab-alpha'))
                           = jsonb_build_object('sqlstate', '22023', 'message', 'PERSONNE_REFUSEE')),
                  'portée : un patron d''Alpha n''invite ni une personne qui travaille aussi à Bêta, ni un autre patron (PERSONNE_REFUSEE)')
  from unnest(array['serveur_a', 'resp_a', 'multi']) k;
select pg_temp.garder(v.cle, pg_temp.rpc(v.email, 'aal1',
         $q$select jsonb_object_agg(x.user_id, x.peut_inviter) from public.pin_personnes_maison('etab-alpha') x$q$))
  from (values ('portee_a', 'patron@alpha.test'), ('portee_m', 'patron.multi@samper.test'),
               ('portee_c', 'consultant@samper.test')) v(cle, email);
select pg_temp.ok(pg_temp.m('portee_a') @> jsonb_build_object(
                    pg_temp.t('cuis_a'), true, pg_temp.t('patron_a'), true, pg_temp.t('serveur_a'), false,
                    pg_temp.t('resp_a'), false, pg_temp.t('multi'), false, pg_temp.t('consultant'), false)
                  and pg_temp.m('portee_m') @> jsonb_build_object(
                    pg_temp.t('serveur_a'), true, pg_temp.t('multi'), true, pg_temp.t('resp_a'), false,
                    pg_temp.t('patron_a'), false)
                  and pg_temp.m('portee_c') @> jsonb_build_object(
                    pg_temp.t('serveur_a'), true, pg_temp.t('resp_a'), true, pg_temp.t('patron_a'), true,
                    pg_temp.t('multi'), true, pg_temp.t('consultant'), false),
                  'portée : peut_inviter de pin_personnes_maison suit la garde de pin_inviter, pour chaque appelant');
select pg_temp.garder(v.cle, pg_temp.rpc(v.email, 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t(v.cible), 'etab-alpha')))
  from (values ('portee_inv_m', 'patron.multi@samper.test', 'serveur_a'),
               ('portee_inv_c', 'consultant@samper.test', 'resp_a'),
               ('portee_inv_soi', 'resp.cuisine@alpha.test', 'resp_a')) v(cle, email, cible);
select pg_temp.ok(bool_and(pg_temp.m(k) ->> 'code' ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
                  'portée : code rendu au patron des deux maisons, au consultant pour un patron, au patron pour lui-même')
  from unnest(array['portee_inv_m', 'portee_inv_c', 'portee_inv_soi']) k;
delete from public.pin_invitations i where i.user_id in (pg_temp.t('serveur_a'), pg_temp.t('resp_a'));
update public.profiles p set etablissement_ids = array(select jsonb_array_elements_text(pg_temp.m('serveur_a_etabs')))
 where p.id = pg_temp.t('serveur_a');
update public.profiles p set role = pg_temp.m('resp_a_role') #>> '{}' where p.id = pg_temp.t('resp_a');
select pg_temp.ok((select p.etablissement_ids = array['etab-alpha'] from public.profiles p where p.id = pg_temp.t('serveur_a'))
                  and (select p.role = 'resp_cuisine' from public.profiles p where p.id = pg_temp.t('resp_a'))
                  and not exists (select 1 from public.pin_invitations i where i.user_id in (pg_temp.t('serveur_a'), pg_temp.t('resp_a'))),
                  'portée : profils du banc remis en l''état, aucun code laissé');

-- Patron sans facteur vérifié (décision de Jérémy du 11.12.2026) : admis au
-- mode PIN comme les autres rôles. Son code vient du consultant ou de
-- lui-même, jamais d'un autre patron.
select pg_temp.garder('inv_patron_b', pg_temp.rpc('consultant@samper.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('patron_b'), 'etab-beta')));
select pg_temp.garder('inv_patron_b_soi', pg_temp.rpc('patron@beta.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('patron_b'), 'etab-beta')));
select pg_temp.ok(not exists (select 1 from auth.mfa_factors f where f.user_id = pg_temp.t('patron_b')::uuid)
                  and public.mode_pin_personne_admise(pg_temp.t('patron_b'), 'etab-beta', null)
                  and pg_temp.m('inv_patron_b') ->> 'code' ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'
                  and pg_temp.m('inv_patron_b_soi') ->> 'code' ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$',
                  'patron sans facteur : admis au mode PIN, son code vient du consultant ou de lui-même');
select pg_temp.ok(pg_temp.rpc('patron.multi@samper.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('patron_b'), 'etab-beta'))
                  = jsonb_build_object('sqlstate', '22023', 'message', 'PERSONNE_REFUSEE'),
                  'patron sans facteur : un autre patron ne crée pas son code (PERSONNE_REFUSEE)');
delete from public.pin_invitations i where i.user_id = pg_temp.t('patron_b');
select pg_temp.garder('code_a_premier', pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis_a'), 'etab-alpha')));
select pg_temp.garder('code_a', pg_temp.rpc('patron@alpha.test', 'aal1', format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis_a'), 'etab-alpha')));
select pg_temp.ok(pg_temp.m('code_a') ->> 'code' ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'
                  and (pg_temp.m('code_a') ->> 'expire_le')::timestamptz = now() + interval '24 hours',
                  'inviter (patron aal1) : code de 8 caractères sans lettres ambiguës, 24 h');
select pg_temp.ok((select count(*) from public.pin_invitations i where i.user_id = pg_temp.t('cuis_a') and i.utilise_le is null) = 1
                  and exists (select 1 from public.pin_invitations i
                               where i.code_empreinte = pg_temp.h(pg_temp.m('code_a') ->> 'code')
                                 and i.cree_par = pg_temp.t('patron_a') and i.etablissement_id = 'etab-alpha'),
                  'inviter : un seul code ouvert par personne, gardé en empreinte');
select pg_temp.ok((select count(distinct x) = 200 from (
                     select pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('hote_a'), 'etab-alpha')) ->> 'code' x
                       from generate_series(1, 200)) c
                    where x ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
                  'inviter : 200 codes tirés, tous distincts et dans l''alphabet');
select pg_temp.garder('code_b', pg_temp.rpc('patron.multi@samper.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis_b'), 'etab-beta')));

select pg_temp.garder('equipe_a', pg_temp.rpc('patron@alpha.test', 'aal1',
  $q$select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.pin_personnes_maison('etab-alpha') x$q$));
select pg_temp.ok(pg_temp.m('equipe_a') @> jsonb_build_array(jsonb_build_object(
                    'user_id', pg_temp.t('cuis_a'), 'a_un_pin', false, 'invitation_expire_le', now() + interval '24 hours'))
                  and not pg_temp.m('equipe_a') @> jsonb_build_array(jsonb_build_object('user_id', pg_temp.t('cuis_b')))
                  and not pg_temp.m('equipe_a') @> jsonb_build_array(jsonb_build_object('user_id', pg_temp.t('desactive_a'))),
                  'pin_personnes_maison aal1 : personnes actives de la maison, PIN et invitation en cours');
select pg_temp.ok(pg_temp.rpc('cuisinier@alpha.test', 'aal2', $q$select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.pin_personnes_maison('etab-alpha') x$q$) ->> 'message'
                  = 'DROIT_REFUSE', 'pin_personnes_maison par un cuisinier : DROIT_REFUSE');

-- ── 7. Fonctions de service ─────────────────────────────────────────────────
select pg_temp.ok(bool_and(pg_temp.sous(r, case when r = 'authenticated' then pg_temp.jwt('patron@alpha.test', 'aal2') end,
                                        $q$select public.mode_pin_personnes('x')$q$) ->> 'message' like 'permission denied%'),
                  'fonctions de service interdites à anon et authenticated')
  from unnest(array['anon', 'authenticated']) r;
select pg_temp.ok(pg_temp.svc('select public.mode_pin_purger()') ->> 'message' like 'permission denied%'
                  and pg_temp.svc('select public.mode_pin_balayer()') ->> 'message' like 'permission denied%'
                  and pg_temp.svc('select to_jsonb(public.mode_pin_fin_de_journee(now()))') ->> 'message' like 'permission denied%',
                  'purge, balayage et aides interdites à service_role');

select pg_temp.ok(pg_temp.personnes(pg_temp.h('inconnu')) = '{"ok": false, "erreur": "POSTE_INCONNU"}', 'personnes : POSTE_INCONNU');
select pg_temp.garder('liste_a0', pg_temp.personnes(pg_temp.t('jh_a')));
select pg_temp.ok(pg_temp.m('liste_a0') = jsonb_build_object('ok', true, 'personnes', '[]'::jsonb,
                    'poste', jsonb_build_object('id', pg_temp.t('id_a'), 'nom', 'Tablette du passe',
                                                'etablissement_id', 'etab-alpha', 'expire_le', now() + interval '30 days')),
                  'personnes : poste rendu, personne n''a encore de PIN');
select pg_temp.ok((select pp.vu_le from public.postes_partages pp where pp.id = pg_temp.s('id_a')) = now(), 'personnes : vu_le noté');

select pg_temp.garder('insc_inconnu', pg_temp.inscription(pg_temp.t('jh_a'), 'ZZZZZZZZ'));
select pg_temp.ok(pg_temp.m('insc_inconnu') = '{"ok": false, "erreur": "CODE_INVALIDE"}'
                  and (select count(*) from public.pin_echecs e where e.motif = 'code' and e.poste_id = pg_temp.s('id_a')) = 1,
                  'inscription : code inconnu refusé, compté comme un échec du poste');
select pg_temp.ok(pg_temp.inscription(pg_temp.t('jh_b'), pg_temp.m('code_a') ->> 'code') ->> 'erreur' = 'CODE_INVALIDE',
                  'inscription : code d''une autre maison refusé');
select pg_temp.ok(pg_temp.inscription(pg_temp.t('jh_a'), pg_temp.m('code_a_premier') ->> 'code') ->> 'erreur' = 'CODE_INVALIDE',
                  'inscription : code remplacé par un nouveau refusé');
select pg_temp.garder('insc_a', pg_temp.inscription(pg_temp.t('jh_a'), pg_temp.m('code_a') ->> 'code'));
select pg_temp.ok((pg_temp.m('insc_a') ->> 'ok')::boolean and pg_temp.m('insc_a') ->> 'user_id' = pg_temp.t('cuis_a')
                  and (select i.utilise_le from public.pin_invitations i where i.id = (pg_temp.m('insc_a') ->> 'invitation_id')::uuid) is null,
                  'inscription : code valable, rien de consommé');
select pg_temp.ok(pg_temp.inscrire(pg_temp.t('jh_a'), pg_temp.m('insc_a') ->> 'invitation_id', pg_temp.t('cuis_a'), 'pas-hex') ->> 'erreur'
                  = 'REQUETE_INVALIDE', 'inscrire : empreinte mal formée');
select pg_temp.ok(pg_temp.inscrire(pg_temp.t('jh_a'), pg_temp.m('insc_a') ->> 'invitation_id', pg_temp.t('cuis2_a'), pg_temp.h('pin-a')) ->> 'erreur'
                  = 'CODE_INVALIDE', 'inscrire : code d''une autre personne');
select pg_temp.garder('inscr_a', pg_temp.inscrire(pg_temp.t('jh_a'), pg_temp.m('insc_a') ->> 'invitation_id', pg_temp.t('cuis_a'), pg_temp.h('pin-a')));
select pg_temp.ok((pg_temp.m('inscr_a') ->> 'ok')::boolean and pg_temp.m('inscr_a') ->> 'email' = 'cuisinier@alpha.test',
                  'inscrire : PIN posé, adresse rendue à la fonction seule');
select pg_temp.ok(exists (select 1 from public.pins pi where pi.user_id = pg_temp.t('cuis_a') and pi.empreinte = pg_temp.h('pin-a')
                             and pi.echecs = 0 and pi.bloque_jusqu_a is null)
                  and (select i.utilise_le from public.pin_invitations i where i.id = (pg_temp.m('insc_a') ->> 'invitation_id')::uuid) = now(),
                  'inscrire : empreinte du PIN gardée, code consommé');
select pg_temp.ok((select count(*) from public.pin_sessions ps
                    where ps.user_id = pg_temp.t('cuis_a') and ps.poste_id = pg_temp.s('id_a') and ps.session_id is null
                      and ps.fin_le is null and ps.expire_le = public.mode_pin_fin_de_journee(now())) = 1,
                  'inscrire : émission en attente, échéance à 4 h');
select pg_temp.ok(pg_temp.inscription(pg_temp.t('jh_a'), pg_temp.m('code_a') ->> 'code') ->> 'erreur' = 'CODE_INVALIDE'
                  and pg_temp.inscrire(pg_temp.t('jh_a'), pg_temp.m('insc_a') ->> 'invitation_id', pg_temp.t('cuis_a'), pg_temp.h('pin-z')) ->> 'erreur' = 'CODE_INVALIDE',
                  'code déjà utilisé : inscription et inscrire refusent');
select pg_temp.garder('code_s', pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('serveur_a'), 'etab-alpha')));
update public.pin_invitations i set expire_le = now() - interval '1 second'
 where i.user_id = pg_temp.t('serveur_a') and i.utilise_le is null;
select pg_temp.ok(pg_temp.inscription(pg_temp.t('jh_a'), pg_temp.m('code_s') ->> 'code') = '{"ok": false, "erreur": "CODE_ECHU"}',
                  'inscription : code échu refusé (CODE_ECHU)');
select pg_temp.garder('code_c2', pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis2_a'), 'etab-alpha')));
update public.profiles set actif = false where id = pg_temp.t('cuis2_a');
select pg_temp.ok(pg_temp.inscription(pg_temp.t('jh_a'), pg_temp.m('code_c2') ->> 'code') ->> 'erreur' = 'PERSONNE_REFUSEE'
                  and (select count(*) from public.pin_invitations i where i.user_id = pg_temp.t('cuis2_a') and i.utilise_le is null) = 1,
                  'inscription d''une personne devenue inactive : PERSONNE_REFUSEE, code intact');
update public.profiles set actif = true where id = pg_temp.t('cuis2_a');

select pg_temp.garder('liste_a1', pg_temp.personnes(pg_temp.t('jh_a')));
select pg_temp.ok(pg_temp.m('liste_a1') -> 'personnes' = (
                    select jsonb_build_array(jsonb_build_object('id', p.id, 'prenom', btrim(p.prenom), 'initiale', upper(left(btrim(p.nom), 1))))
                      from public.profiles p where p.id = pg_temp.t('cuis_a'))
                  and position('@' in pg_temp.m('liste_a1')::text) = 0,
                  'personnes : id, prénom et initiale de la personne qui a un PIN, jamais l''adresse');
insert into public.pins (user_id, empreinte) values (pg_temp.t('resp_a'), pg_temp.h('pin-r')), (pg_temp.t('consultant'), pg_temp.h('pin-c'));
select pg_temp.ok((select array_agg(x ->> 'prenom' order by o)
                     from jsonb_array_elements(pg_temp.personnes(pg_temp.t('jh_a')) -> 'personnes') with ordinality e(x, o))
                  = (select array_agg(btrim(p.prenom) order by lower(btrim(p.prenom)))
                       from public.profiles p where p.id in (pg_temp.t('cuis_a'), pg_temp.t('resp_a'))),
                  'personnes : ordre alphabétique des prénoms, sans le consultant même avec un PIN');
select pg_temp.ok(pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('consultant')) = '{"ok": false, "erreur": "PERSONNE_REFUSEE"}',
                  'entrer : un consultant est refusé');
select pg_temp.rpc('patron@alpha.test', 'aal1',
  format('select to_jsonb(public.poste_comptes_definir(%L, %L::text[])::text)', pg_temp.t('id_a'), array[pg_temp.t('resp_a')]));
select pg_temp.ok((select array_agg(x ->> 'id') from jsonb_array_elements(pg_temp.personnes(pg_temp.t('jh_a')) -> 'personnes') x)
                  = array[pg_temp.t('resp_a')], 'comptes affichés : personnes ne rend que les comptes choisis');
select pg_temp.ok(pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')) ->> 'erreur' = 'PERSONNE_REFUSEE',
                  'comptes affichés : la liste ferme aussi l''entrée');
select pg_temp.ok(jsonb_array_length(pg_temp.personnes(pg_temp.t('jh_a2')) -> 'personnes') = 2,
                  'comptes affichés : la liste vaut pour ce poste seul');
select pg_temp.rpc('patron@alpha.test', 'aal1', format('select to_jsonb(public.poste_comptes_definir(%L, null)::text)', pg_temp.t('id_a')));
select pg_temp.ok(jsonb_array_length(pg_temp.personnes(pg_temp.t('jh_a')) -> 'personnes') = 2,
                  'comptes affichés : « Tout le monde » les rend tous');
update auth.users set banned_until = now() + interval '1 day' where id = pg_temp.s('cuis_a');
select pg_temp.ok(not (pg_temp.personnes(pg_temp.t('jh_a')) -> 'personnes') @> jsonb_build_array(jsonb_build_object('id', pg_temp.t('cuis_a')))
                  and pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')) ->> 'erreur' = 'PERSONNE_REFUSEE',
                  'compte banni : absent de la liste, entrée refusée');
update auth.users set banned_until = null where id = pg_temp.s('cuis_a');

-- Compteurs de la personne : 5 échecs, 15 minutes ; 10 échecs, nouveau code.
delete from public.pin_echecs;
select pg_temp.garder('t1', pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')));
select pg_temp.ok((pg_temp.m('t1') ->> 'ok')::boolean and pg_temp.m('t1') ->> 'empreinte' = pg_temp.h('pin-a')
                  and pg_temp.m('t1') -> 'si_echec' = '{"ok": false, "erreur": "PIN_FAUX", "essais_restants": 4}',
                  'essai 1 : réservé, empreinte rendue à la fonction, 4 essais restants si faux');
select pg_temp.garder('t2_5', pg_temp.essais(pg_temp.t('jh_a'), pg_temp.t('cuis_a'), 4));
select pg_temp.ok(pg_temp.suite(pg_temp.m('t2_5')) = array['3', '2', '1', 'PIN_BLOQUE']
                  and ((pg_temp.m('t2_5') -> 3) #>> '{si_echec,jusqu_a}')::timestamptz = now() + interval '15 minutes',
                  'essais 2 à 5 : 3, 2, 1 restants, puis 15 minutes d''attente');
select pg_temp.garder('t_attente', pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')));
select pg_temp.ok(pg_temp.m('t_attente')
                  = jsonb_build_object('ok', false, 'erreur', 'PIN_BLOQUE', 'jusqu_a', now() + interval '15 minutes')
                  and (select pi.echecs from public.pins pi where pi.user_id = pg_temp.t('cuis_a')) = 5
                  and (select count(*) from public.pin_echecs e where e.user_id = pg_temp.t('cuis_a') and e.motif = 'pin') = 5,
                  'pendant l''attente : PIN_BLOQUE, aucun échec de plus');
update public.pins set bloque_jusqu_a = now() - interval '1 second' where user_id = pg_temp.t('cuis_a');
select pg_temp.garder('t6_10', pg_temp.essais(pg_temp.t('jh_a'), pg_temp.t('cuis_a'), 5));
select pg_temp.ok(pg_temp.suite(pg_temp.m('t6_10')) = array['4', '3', '2', '1', 'PIN_BLOQUE']
                  and (pg_temp.m('t6_10') -> 4) -> 'si_echec' = '{"ok": false, "erreur": "PIN_BLOQUE", "jusqu_a": null}',
                  'essais 6 à 10 après l''attente : 4, 3, 2, 1 restants, puis bloqué jusqu''à un nouveau code');
select pg_temp.garder('t_infini', pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')));
select pg_temp.ok(pg_temp.m('t_infini') = '{"ok": false, "erreur": "PIN_BLOQUE", "jusqu_a": null}'
                  and (select pi.bloque_jusqu_a = 'infinity' and pi.echecs = 10 from public.pins pi where pi.user_id = pg_temp.t('cuis_a')),
                  'après le 10e échec : PIN_BLOQUE sans échéance');

update public.pins set echecs = 0, bloque_jusqu_a = null where user_id = pg_temp.t('cuis_a');
delete from public.pin_echecs;
select pg_temp.garder('t_ok', pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')));
select pg_temp.garder('e_ok', pg_temp.emettre(pg_temp.m('t_ok') ->> 'tentative_id'));
select pg_temp.ok(pg_temp.m('e_ok') = '{"ok": true, "email": "cuisinier@alpha.test"}'
                  and (select count(*) from public.pin_echecs) = 0
                  and (select pi.echecs from public.pins pi where pi.user_id = pg_temp.t('cuis_a')) = 0,
                  'PIN juste : émission, l''échec réservé s''efface');
select pg_temp.ok(pg_temp.emettre(pg_temp.m('t_ok') ->> 'tentative_id') = '{"ok": false, "erreur": "ERREUR_SERVEUR"}',
                  'un essai ne s''émet qu''une fois');
select pg_temp.essais(pg_temp.t('jh_a'), pg_temp.t('cuis_a'), 4);
select pg_temp.garder('t5_ok', pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')));
select pg_temp.ok((select pi.bloque_jusqu_a from public.pins pi where pi.user_id = pg_temp.t('cuis_a')) = now() + interval '15 minutes',
                  'essai 5 réservé : l''attente est posée d''avance');
select pg_temp.garder('e5_ok', pg_temp.emettre(pg_temp.m('t5_ok') ->> 'tentative_id'));
select pg_temp.ok(pg_temp.m('e5_ok') ->> 'ok' = 'true'
                  and (select pi.echecs = 0 and pi.bloque_jusqu_a is null from public.pins pi where pi.user_id = pg_temp.t('cuis_a'))
                  and (select count(*) from public.pin_echecs e where e.user_id = pg_temp.t('cuis_a')) = 4,
                  '5e essai juste : compteurs de la personne à zéro, les quatre échecs restent au poste');
select pg_temp.garder('t_vieux', pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')));
update public.pin_echecs set le = now() - interval '3 minutes' where id = (pg_temp.m('t_vieux') ->> 'tentative_id')::uuid;
select pg_temp.ok(pg_temp.emettre(pg_temp.m('t_vieux') ->> 'tentative_id') ->> 'erreur' = 'ERREUR_SERVEUR',
                  'essai réservé depuis plus de 2 minutes : plus d''émission');

-- Compteurs du poste (20 par heure) et de la maison (50 par heure).
delete from public.pin_echecs;
update public.pins set echecs = 0, bloque_jusqu_a = null;
select pg_temp.ok(pg_temp.suite(pg_temp.essais(pg_temp.t('jh_a2'), 'inconnu-1', 20)) = array_fill('PERSONNE_REFUSEE'::text, array[20]),
                  'poste : 20 personnes inconnues refusées, chacune compte');
select pg_temp.ok(pg_temp.tentative(pg_temp.t('jh_a2'), pg_temp.t('cuis_a'))
                  = jsonb_build_object('ok', false, 'erreur', 'POSTE_BLOQUE', 'jusqu_a', now() + interval '1 hour')
                  and pg_temp.inscription(pg_temp.t('jh_a2'), 'ZZZZZZZZ') ->> 'erreur' = 'POSTE_BLOQUE',
                  'poste : 20 échecs dans l''heure, entrer et inscrire bloqués une heure');
select pg_temp.ok(pg_temp.tentative(pg_temp.t('jh_a3'), pg_temp.t('cuis_a')) ->> 'ok' = 'true',
                  'poste bloqué : les autres postes de la maison restent ouverts');
delete from public.pin_echecs;
insert into public.pin_echecs (poste_id, etablissement_id, motif)
select (pg_temp.m(v.k) ->> 'poste_id')::uuid, 'etab-alpha', 'personne'
  from (values ('poste_a2', 19), ('poste_a3', 19), ('poste_a4', 12)) v(k, n), generate_series(1, v.n);
select pg_temp.ok(pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')) ->> 'erreur' = 'POSTE_BLOQUE'
                  and pg_temp.tentative(pg_temp.t('jh_b'), pg_temp.t('cuis_b')) ->> 'erreur' = 'PERSONNE_REFUSEE',
                  'maison : 50 échecs dans l''heure, un poste sans échec est bloqué ; l''autre maison reste ouverte');
update public.pin_echecs set le = now() - interval '61 minutes';
select pg_temp.ok(pg_temp.tentative(pg_temp.t('jh_a'), pg_temp.t('cuis_a')) ->> 'ok' = 'true',
                  'échecs de plus d''une heure : ils ne comptent plus');
delete from public.pin_echecs;
update public.pins set echecs = 0, bloque_jusqu_a = null;

-- Verrouillage échu (31e jour).
update public.postes_partages set expire_le = now() - interval '1 second' where id = (pg_temp.m('poste_a2') ->> 'poste_id')::uuid;
select pg_temp.ok(pg_temp.personnes(pg_temp.t('jh_a2')) = '{"ok": false, "erreur": "POSTE_ECHU"}'
                  and pg_temp.tentative(pg_temp.t('jh_a2'), pg_temp.t('cuis_a')) = '{"ok": false, "erreur": "POSTE_ECHU"}'
                  and pg_temp.inscription(pg_temp.t('jh_a2'), pg_temp.m('code_c2') ->> 'code') = '{"ok": false, "erreur": "POSTE_ECHU"}'
                  and pg_temp.inscrire(pg_temp.t('jh_a2'), gen_random_uuid()::text, pg_temp.t('cuis2_a'), pg_temp.h('x')) = '{"ok": false, "erreur": "POSTE_ECHU"}',
                  'verrouillage échu : personnes, entrer et inscrire refusent (POSTE_ECHU)');
select pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.poste_renouveler(%L)', pg_temp.m('poste_a2') ->> 'poste_id'));
select pg_temp.ok(pg_temp.personnes(pg_temp.t('jh_a2')) ->> 'ok' = 'true', 'poste échu puis renouvelé : il rouvre');

-- ── 8. confirmer et changer_pin (sessions simulées) ─────────────────────────
select pg_temp.garder('s_pin', to_jsonb(pg_temp.session('cuisinier@alpha.test', 'otp')));
select pg_temp.garder('s_mdp', to_jsonb(pg_temp.session('cuisinier@alpha.test', 'password')));
select pg_temp.garder('s_hote', to_jsonb(pg_temp.session('hote@alpha.test', 'otp')));
select pg_temp.ok(pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('s_pin'), pg_temp.t('serveur_a')) = '{"ok": false, "erreur": "SESSION_INCONNUE"}',
                  'confirmer : session d''une autre personne');
select pg_temp.ok(pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('s_mdp'), pg_temp.t('cuis_a')) ->> 'erreur' = 'SESSION_INCONNUE',
                  'confirmer : session ouverte par mot de passe');
select pg_temp.ok(pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('s_hote'), pg_temp.t('hote_a')) ->> 'erreur' = 'SESSION_INCONNUE',
                  'confirmer : session de lien (otp) sans émission');
select pg_temp.ok(pg_temp.confirmer(pg_temp.h('inconnu'), pg_temp.s('s_pin'), pg_temp.t('cuis_a')) ->> 'erreur' = 'POSTE_INCONNU',
                  'confirmer : poste inconnu');
select pg_temp.ok(pg_temp.confirmer(pg_temp.t('jh_b'), pg_temp.s('s_pin'), pg_temp.t('cuis_a')) ->> 'erreur' = 'SESSION_INCONNUE',
                  'confirmer : émission faite sur un autre poste');
select pg_temp.ok(pg_temp.vivante(pg_temp.s('s_pin')) and pg_temp.vivante(pg_temp.s('s_hote')),
                  'confirmer refusé : les sessions ne sont pas touchées');
select pg_temp.garder('c_ok', pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('s_pin'), pg_temp.t('cuis_a')));
select pg_temp.ok(pg_temp.m('c_ok') = jsonb_build_object('ok', true, 'expire_le', public.mode_pin_fin_de_journee(now()))
                  and (select s.not_after from auth.sessions s where s.id = pg_temp.s('s_pin')) = public.mode_pin_fin_de_journee(now())
                  and (select count(*) from public.pin_sessions ps where ps.session_id = pg_temp.s('s_pin') and ps.fin_le is null) = 1,
                  'confirmer : not_after à 4 h sur la session, une ligne de pin_sessions');
select pg_temp.ok(pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('s_pin'), pg_temp.t('cuis_a')) = pg_temp.m('c_ok'),
                  'confirmer deux fois : même réponse');
select pg_temp.garder('c_a3', pg_temp.confirmer(pg_temp.t('jh_a3'), pg_temp.s('s_pin'), pg_temp.t('cuis_a')));
select pg_temp.ok(pg_temp.m('c_a3') ->> 'erreur' = 'SESSION_INCONNUE'
                  and pg_temp.vivante(pg_temp.s('s_pin')),
                  'confirmer la même session depuis un autre poste : refus, session intacte');

select pg_temp.ok(pg_temp.changer(pg_temp.t('cuis_a'), pg_temp.s('s_pin'), pg_temp.h('pin-b')) = '{"ok": false, "erreur": "SESSION_PIN"}',
                  'changer_pin depuis une session PIN : SESSION_PIN');
select pg_temp.ok(pg_temp.changer(pg_temp.t('hote_a'), pg_temp.s('s_hote'), pg_temp.h('pin-h')) ->> 'erreur' = 'SESSION_PIN',
                  'changer_pin depuis une session de lien (réinitialisation) : SESSION_PIN');
select pg_temp.ok(pg_temp.changer(pg_temp.t('cuis_a'), pg_temp.s('s_mdp'), 'pas-hex') ->> 'erreur' = 'REQUETE_INVALIDE',
                  'changer_pin : empreinte mal formée');
select pg_temp.ok(pg_temp.changer(pg_temp.t('serveur_a'), pg_temp.s('s_mdp'), pg_temp.h('pin-s')) ->> 'erreur' = 'SESSION_INCONNUE',
                  'changer_pin avec la session d''une autre personne : SESSION_INCONNUE');
select pg_temp.garder('ch_ok', pg_temp.changer(pg_temp.t('cuis_a'), pg_temp.s('s_mdp'), pg_temp.h('pin-b')));
select pg_temp.ok(pg_temp.m('ch_ok') = '{"ok": true}'
                  and exists (select 1 from public.pins pi where pi.user_id = pg_temp.t('cuis_a') and pi.empreinte = pg_temp.h('pin-b')),
                  'changer_pin depuis le compte personnel ouvert par mot de passe : accepté');
select pg_temp.garder('s_mdp_serveur', to_jsonb(pg_temp.session('serveur@alpha.test', 'password')));
select pg_temp.garder('s_mdp_consultant', to_jsonb(pg_temp.session('consultant@samper.test', 'password')));
select pg_temp.ok(pg_temp.changer(pg_temp.t('serveur_a'), pg_temp.s('s_mdp_serveur'), pg_temp.h('pin-s')) ->> 'erreur' = 'PIN_REFUSE'
                  and pg_temp.changer(pg_temp.t('consultant'), pg_temp.s('s_mdp_consultant'), pg_temp.h('pin-c')) ->> 'erreur' = 'PIN_REFUSE',
                  'changer_pin sans PIN posé, ou pour un consultant : PIN_REFUSE');

-- ── 9. Remise à zéro (nouveau code) ─────────────────────────────────────────
select pg_temp.entrer(pg_temp.t('jh_a'), pg_temp.t('cuis_a'));
select pg_temp.garder('s_avant', to_jsonb(pg_temp.session('cuisinier@alpha.test', 'otp', now() - interval '2 hours')));
select pg_temp.garder('code_a2', pg_temp.rpc('patron@alpha.test', 'aal2', format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis_a'), 'etab-alpha')));
select pg_temp.ok(not pg_temp.vivante(pg_temp.s('s_pin'))
                  and (select ps.fin_le from public.pin_sessions ps where ps.session_id = pg_temp.s('s_pin')) = now(),
                  'remise à zéro : la session PIN en cours est coupée');
select pg_temp.ok(pg_temp.vivante(pg_temp.s('s_mdp')) and pg_temp.vivante(pg_temp.s('s_avant')),
                  'remise à zéro : la session du compte personnel et une session de lien antérieure restent');
select pg_temp.ok(not exists (select 1 from public.pins pi where pi.user_id = pg_temp.t('cuis_a'))
                  and not exists (select 1 from public.pin_sessions ps where ps.user_id = pg_temp.t('cuis_a') and ps.fin_le is null),
                  'remise à zéro : PIN effacé, plus aucune émission ouverte');
select pg_temp.garder('s_tard', to_jsonb(pg_temp.session('cuisinier@alpha.test', 'otp')));
select pg_temp.garder('c_tard', pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('s_tard'), pg_temp.t('cuis_a')));
select pg_temp.ok(pg_temp.m('c_tard') ->> 'erreur' = 'SESSION_INCONNUE'
                  and not pg_temp.vivante(pg_temp.s('s_tard')),
                  'lien remis avant la remise à zéro et ouvert après : coupé à la confirmation');

-- ── 10. Révocation d'un poste (Bêta) ────────────────────────────────────────
select pg_temp.garder('insc_b', pg_temp.inscription(pg_temp.t('jh_b'), pg_temp.m('code_b') ->> 'code'));
select pg_temp.ok(pg_temp.inscrire(pg_temp.t('jh_b'), pg_temp.m('insc_b') ->> 'invitation_id', pg_temp.t('cuis_b'), pg_temp.h('pin-cb')) ->> 'ok' = 'true',
                  'Bêta : inscription par un code créé par un patron de deux maisons');
select pg_temp.garder('s1', to_jsonb(pg_temp.session('cuisinier@beta.test', 'otp')));
select pg_temp.ok(pg_temp.confirmer(pg_temp.t('jh_b'), pg_temp.s('s1'), pg_temp.t('cuis_b')) ->> 'ok' = 'true', 'Bêta : session PIN confirmée');
select pg_temp.entrer(pg_temp.t('jh_b'), pg_temp.t('cuis_b'));
select pg_temp.garder('s2', to_jsonb(pg_temp.session('cuisinier@beta.test', 'otp')));
select pg_temp.garder('s3', to_jsonb(pg_temp.session('cuisinier@beta.test', 'password')));
select pg_temp.garder('s4', to_jsonb(pg_temp.session('gouvernante@beta.test', 'otp')));
select pg_temp.garder('t_avant', pg_temp.tentative(pg_temp.t('jh_b'), pg_temp.t('cuis_b')));
select pg_temp.ok(pg_temp.rpc('consultant@samper.test', 'aal1', format('select to_jsonb(public.poste_revoquer(%L)::text)', pg_temp.t('id_b'))) ->> 'message' = 'AAL2_REQUIS'
                  and pg_temp.rpc('patron@alpha.test', 'aal2', format('select to_jsonb(public.poste_revoquer(%L)::text)', pg_temp.t('id_b'))) ->> 'message' = 'DROIT_REFUSE'
                  and pg_temp.rpc('patron@alpha.test', 'aal2', format('select to_jsonb(public.poste_revoquer(%L)::text)', gen_random_uuid())) ->> 'message' = 'POSTE_INCONNU',
                  'révoquer : consultant aal1, autre maison et poste inconnu refusés');
select pg_temp.rpc('patron@beta.test', 'aal1', format('select to_jsonb(public.poste_revoquer(%L)::text)', pg_temp.t('id_b')));
select pg_temp.ok(not pg_temp.vivante(pg_temp.s('s1')) and not pg_temp.vivante(pg_temp.s('s2')),
                  'révocation : la session PIN confirmée et la session jamais confirmée sont coupées');
select pg_temp.ok(pg_temp.vivante(pg_temp.s('s3')) and pg_temp.vivante(pg_temp.s('s4')),
                  'révocation : la session par mot de passe et la session de lien d''une autre personne restent');
select pg_temp.ok(not exists (select 1 from public.pin_sessions ps where ps.poste_id = pg_temp.s('id_b') and ps.fin_le is null)
                  and exists (select 1 from public.postes_partages pp where pp.id = pg_temp.s('id_b')
                                 and pp.revoque_le = now() and pp.revoque_par = pg_temp.t('patron_b')),
                  'révocation : lignes closes, date et auteur notés');
select pg_temp.rpc('patron.multi@samper.test', 'aal2', format('select to_jsonb(public.poste_revoquer(%L)::text)', pg_temp.t('id_b')));
select pg_temp.ok(exists (select 1 from public.postes_partages pp where pp.id = pg_temp.s('id_b') and pp.revoque_par = pg_temp.t('patron_b')),
                  'révoquer deux fois : la première révocation reste');
select pg_temp.ok(pg_temp.personnes(pg_temp.t('jh_b')) = '{"ok": false, "erreur": "POSTE_REVOQUE"}'
                  and pg_temp.tentative(pg_temp.t('jh_b'), pg_temp.t('cuis_b')) ->> 'erreur' = 'POSTE_REVOQUE'
                  and pg_temp.inscription(pg_temp.t('jh_b'), 'ZZZZZZZZ') ->> 'erreur' = 'POSTE_REVOQUE'
                  and pg_temp.emettre(pg_temp.m('t_avant') ->> 'tentative_id') ->> 'erreur' = 'POSTE_REVOQUE',
                  'poste révoqué : personnes, entrer, inscrire et une émission en cours refusent');
select pg_temp.ok(pg_temp.rpc('patron@beta.test', 'aal2', format('select public.poste_renouveler(%L)', pg_temp.t('id_b')))
                  = jsonb_build_object('sqlstate', '22023', 'message', 'POSTE_REVOQUE'),
                  'renouveler un poste révoqué : POSTE_REVOQUE (22023)');
select pg_temp.ok(pg_temp.rpc('patron@beta.test', 'aal1', format('select to_jsonb(public.poste_renommer(%L, %L)::text)', pg_temp.t('id_b'), 'x'))
                  = jsonb_build_object('sqlstate', '22023', 'message', 'POSTE_REVOQUE'),
                  'renommer un poste révoqué : POSTE_REVOQUE (22023)');
select pg_temp.garder('s5', to_jsonb(pg_temp.session('cuisinier@beta.test', 'otp')));
select pg_temp.garder('c_s5', pg_temp.confirmer(pg_temp.t('jh_b'), pg_temp.s('s5'), pg_temp.t('cuis_b')));
select pg_temp.ok(pg_temp.m('c_s5') ->> 'erreur' = 'POSTE_REVOQUE'
                  and not pg_temp.vivante(pg_temp.s('s5')),
                  'lien remis avant la révocation et ouvert après : coupé à la confirmation');

-- ── 11. Purge de 4 h 05 ─────────────────────────────────────────────────────
select pg_temp.entrer(pg_temp.t('jh_a'), pg_temp.t('resp_a'));
select pg_temp.garder('p1', to_jsonb(pg_temp.session('resp.cuisine@alpha.test', 'otp')));
select pg_temp.ok(pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('p1'), pg_temp.t('resp_a')) ->> 'ok' = 'true', 'purge : une session PIN confirmée');
select pg_temp.entrer(pg_temp.t('jh_a'), pg_temp.t('resp_a'));
select pg_temp.garder('p2', to_jsonb(pg_temp.session('resp.cuisine@alpha.test', 'otp')));
select pg_temp.garder('p4', to_jsonb(pg_temp.session('resp.cuisine@alpha.test', 'password')));
select pg_temp.garder('purge_avant', public.mode_pin_purger(public.mode_pin_fin_de_journee(now()) - interval '1 hour'));
select pg_temp.ok((pg_temp.m('purge_avant') ->> 'sessions_coupees')::int = 0
                  and pg_temp.vivante(pg_temp.s('p1')) and pg_temp.vivante(pg_temp.s('p2')),
                  'purge avant 4 h : aucune session coupée');
select pg_temp.garder('purge', public.mode_pin_purger(public.mode_pin_fin_de_journee(now()) + interval '5 minutes'));
select pg_temp.ok((pg_temp.m('purge') ->> 'sessions_coupees')::int = 2
                  and not pg_temp.vivante(pg_temp.s('p1')) and not pg_temp.vivante(pg_temp.s('p2'))
                  and (pg_temp.m('purge') ->> 'debut_de_journee')::timestamptz = public.mode_pin_fin_de_journee(now()),
                  'purge de 4 h 05 : la session PIN confirmée et la session jamais confirmée sont coupées');
select pg_temp.ok(pg_temp.vivante(pg_temp.s('p4')) and pg_temp.vivante(pg_temp.s('s_mdp')) and pg_temp.vivante(pg_temp.s('s3'))
                  and pg_temp.vivante(pg_temp.s('s_hote')) and pg_temp.vivante(pg_temp.s('s4')) and pg_temp.vivante(pg_temp.s('s_avant')),
                  'purge : sessions par mot de passe, sessions de lien sans émission ou antérieures intactes');
select pg_temp.ok(not exists (select 1 from public.pin_sessions ps where ps.fin_le is null), 'purge : toutes les lignes échues sont closes');
select pg_temp.ok((public.mode_pin_purger(public.mode_pin_fin_de_journee(now()) + interval '5 minutes') ->> 'sessions_coupees')::int = 0,
                  'purge rejouée : rien de plus');
insert into public.pin_echecs (poste_id, etablissement_id, motif, le)
values (pg_temp.s('id_a'), 'etab-alpha', 'code', now() - interval '61 days');
insert into public.pin_sessions (user_id, poste_id, etablissement_id, cree_le, expire_le, fin_le)
values (pg_temp.t('resp_a'), pg_temp.s('id_a'), 'etab-alpha', now() - interval '61 days', now() - interval '60 days', now() - interval '60 days');
insert into public.pin_invitations (user_id, etablissement_id, code_empreinte, cree_par, cree_le, expire_le, utilise_le)
values (pg_temp.t('resp_a'), 'etab-alpha', pg_temp.h('vieux'), pg_temp.t('patron_a'),
        now() - interval '62 days', now() - interval '61 days', now() - interval '61 days');
select pg_temp.ok((public.mode_pin_purger(now()) ->> 'lignes_effacees')::int = 3, 'purge : ce qui a plus de 60 jours s''efface');

-- ── 11 bis. Balayage de 5 minutes ───────────────────────────────────────────
-- resp_a : une session PIN confirmée et une jamais confirmée ; cuis_a : une
-- confirmée ; patron_a, sans facteur, avec un PIN : une confirmée.
update public.pins set echecs = 0, bloque_jusqu_a = null;
-- cuis_a n'a plus de PIN depuis la remise à zéro : il en reçoit un ici.
insert into public.pins (user_id, empreinte) values (pg_temp.t('cuis_a'), pg_temp.h('pin-c2')) on conflict (user_id) do nothing;
select pg_temp.garder('e_b1', pg_temp.entrer(pg_temp.t('jh_a'), pg_temp.t('resp_a')));
select pg_temp.garder('b1', to_jsonb(pg_temp.session('resp.cuisine@alpha.test', 'otp')));
select pg_temp.garder('c_b1', pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('b1'), pg_temp.t('resp_a')));
select pg_temp.garder('e_b2', pg_temp.entrer(pg_temp.t('jh_a'), pg_temp.t('resp_a')));
select pg_temp.garder('b2', to_jsonb(pg_temp.session('resp.cuisine@alpha.test', 'otp')));
select pg_temp.garder('e_b3', pg_temp.entrer(pg_temp.t('jh_a'), pg_temp.t('cuis_a')));
select pg_temp.garder('b3', to_jsonb(pg_temp.session('cuisinier@alpha.test', 'otp')));
select pg_temp.garder('c_b3', pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('b3'), pg_temp.t('cuis_a')));
insert into public.pins (user_id, empreinte) values (pg_temp.t('patron_a'), pg_temp.h('pin-p'));
select pg_temp.garder('e_b4', pg_temp.entrer(pg_temp.t('jh_a'), pg_temp.t('patron_a')));
select pg_temp.garder('b4', to_jsonb(pg_temp.session('patron@alpha.test', 'otp')));
select pg_temp.garder('c_b4', pg_temp.confirmer(pg_temp.t('jh_a'), pg_temp.s('b4'), pg_temp.t('patron_a')));
select pg_temp.garder('balai_0', to_jsonb(public.mode_pin_balayer()));
select pg_temp.ok(pg_temp.m('e_b1') ->> 'ok' = 'true' and pg_temp.m('e_b2') ->> 'ok' = 'true'
                  and pg_temp.m('e_b3') ->> 'ok' = 'true' and pg_temp.m('e_b4') ->> 'ok' = 'true'
                  and pg_temp.m('c_b1') ->> 'ok' = 'true' and pg_temp.m('c_b3') ->> 'ok' = 'true' and pg_temp.m('c_b4') ->> 'ok' = 'true'
                  and (pg_temp.m('balai_0') #>> '{}')::int = 0
                  and pg_temp.vivante(pg_temp.s('b1')) and pg_temp.vivante(pg_temp.s('b2'))
                  and pg_temp.vivante(pg_temp.s('b3')) and pg_temp.vivante(pg_temp.s('b4')),
                  'balayage : personne n''est coupé tant que chacun reste admis, patron sans facteur compris');
select pg_temp.garder('resp_a_actif', (select to_jsonb(p.actif) from public.profiles p where p.id = pg_temp.t('resp_a')));
update public.profiles set actif = false where id = pg_temp.t('resp_a');
select pg_temp.garder('balai', to_jsonb(public.mode_pin_balayer()));
select pg_temp.ok((pg_temp.m('balai') #>> '{}')::int = 2
                  and not pg_temp.vivante(pg_temp.s('b1')) and not pg_temp.vivante(pg_temp.s('b2')),
                  'balayage : compte désactivé, session PIN confirmée et session jamais confirmée coupées');
select pg_temp.ok(pg_temp.vivante(pg_temp.s('b3')) and pg_temp.vivante(pg_temp.s('b4')) and pg_temp.vivante(pg_temp.s('p4'))
                  and exists (select 1 from public.pin_sessions ps where ps.session_id = pg_temp.s('b3') and ps.fin_le is null)
                  and exists (select 1 from public.pin_sessions ps where ps.session_id = pg_temp.s('b4') and ps.fin_le is null)
                  and not exists (select 1 from public.pin_sessions ps
                                   where ps.user_id = pg_temp.t('resp_a') and ps.fin_le is null),
                  'balayage : les sessions PIN des personnes admises, patron sans facteur compris, et la session par mot de passe restent ; lignes coupées et émission en attente closes');
select pg_temp.ok(public.mode_pin_balayer() = 0, 'balayage rejoué : rien de plus');
update public.profiles p set actif = (pg_temp.m('resp_a_actif') #>> '{}')::boolean where p.id = pg_temp.t('resp_a');
delete from public.pins where user_id in (pg_temp.t('patron_a'), pg_temp.t('cuis_a'));

-- ── 11 ter. Gestes sensibles du patron, jamais depuis une session PIN ───────
-- b4 : session PIN confirmée de patron_a (11 bis). Une session de lien sans
-- ligne (PIN jamais confirmé, ou lien de récupération), b4 passée en aal2,
-- un jeton sans session_id, mal formé ou d'une session coupée refusent les
-- quatre gestes (SESSION_PIN) ; lister reste ouvert, sa garde ne lit pas la
-- session.
select pg_temp.garder('lien_p', to_jsonb(pg_temp.session('patron@alpha.test', 'otp')));
select pg_temp.garder('gestes', jsonb_build_array(
  $q$select public.poste_verrouiller('etab-alpha', 'x')$q$,
  format('select public.poste_renouveler(%L)', pg_temp.t('id_a')),
  format('select to_jsonb(public.poste_revoquer(%L)::text)', pg_temp.t('id_a')),
  format('select public.pin_inviter(%L, %L)', pg_temp.t('cuis_a'), 'etab-alpha')));
select pg_temp.ok(bool_and(pg_temp.rpc_s('patron@alpha.test', 'aal1', pg_temp.t('b4'), g.geste)
                           = jsonb_build_object('sqlstate', '42501', 'message', 'SESSION_PIN')),
                  'session PIN confirmée du patron : verrouiller, renouveler, révoquer et inviter refusés (SESSION_PIN, 42501)')
  from jsonb_array_elements_text(pg_temp.m('gestes')) as g(geste);
select pg_temp.ok(bool_and(pg_temp.rpc_s('patron@alpha.test', 'aal1', pg_temp.t('lien_p'), g.geste) ->> 'message' = 'SESSION_PIN'),
                  'session de lien sans ligne (PIN jamais confirmé, ou lien de récupération) : les quatre gestes refusés (SESSION_PIN)')
  from jsonb_array_elements_text(pg_temp.m('gestes')) as g(geste);
insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
values (gen_random_uuid(), pg_temp.s('b4'), now(), now(), 'totp');
select pg_temp.ok(bool_and(pg_temp.rpc_s('patron@alpha.test', 'aal2', pg_temp.t('b4'), g.geste) ->> 'message' = 'SESSION_PIN'),
                  'session PIN passée en aal2 (otp et totp) : les quatre gestes refusés (SESSION_PIN)')
  from jsonb_array_elements_text(pg_temp.m('gestes')) as g(geste);
select pg_temp.ok(bool_and(pg_temp.rpc_s('patron@alpha.test', 'aal1', v.s, g.geste) ->> 'message' = 'SESSION_PIN'),
                  'jeton sans session_id, mal formé ou d''une session coupée : les quatre gestes refusés (SESSION_PIN, sans erreur de format)')
  from jsonb_array_elements_text(pg_temp.m('gestes')) as g(geste),
       (values (null::text), ('pas-une-session'), (gen_random_uuid()::text)) as v(s);
select pg_temp.ok(jsonb_typeof(pg_temp.rpc_s('patron@alpha.test', 'aal1', pg_temp.t('b4'),
                    $q$select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.postes_lister('etab-alpha') x$q$)) = 'array',
                  'session PIN du patron : lister les tablettes reste ouvert (garde sans session)');

-- ── 12. Retour arrière, deux fois ───────────────────────────────────────────
\i :inverse
\i :inverse
select pg_temp.ok(count(*) = 0, 'retour arrière deux fois : aucun objet du mode PIN ne reste')
  from pg_temp.releve() a where not exists (select 1 from pg_temp.existant e where e.objet = a.objet);
select pg_temp.ok(count(*) = 0, 'retour arrière : tout l''existant est revenu à l''identique')
  from pg_temp.existant e
 where not exists (select 1 from pg_temp.releve() a where a.objet = e.objet and a.empreinte = e.empreinte);

\o
select count(*) as controles from pg_temp.passes \gset
\echo
\echo 'Mode PIN, essai SQL :' :controles 'contrôles passés'
select n, libelle from pg_temp.passes order by n;
rollback;
