-- ============================================================================
-- Essai SQL de 20261224_code_pin_unique.sql et de son retour arrière, sur la
-- base locale du banc (maisons Alpha et Bêta), jamais sur la production :
--   bash supabase/essais/code-pin-unique/jouer-base.sh
-- Une seule transaction, annulée à la fin. Les appels passent sous les rôles
-- de l'app : authenticated avec request.jwt.claims, service_role pour la
-- fonction connexion-pin, anon pour les refus. now() est figé dans une
-- transaction : le temps passe en reculant les lignes.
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

-- ── 1. Aides ────────────────────────────────────────────────────────────────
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

create temp table sessions_banc (email text, methode text, id uuid, primary key (email, methode));
create function pg_temp.session(p_email text, p_methode text) returns uuid
language plpgsql as $f$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at, aal)
  select v_id, u.id, now(), now(), 'aal1' from auth.users u where u.email = p_email;
  insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
  values (gen_random_uuid(), v_id, now(), now(), p_methode);
  return v_id;
end $f$;
create function pg_temp.rpc(p_email text, p_aal text, p_sql text, p_methode text default 'password') returns jsonb
language plpgsql as $f$
declare
  v_id uuid := (select s.id from pg_temp.sessions_banc s where s.email = p_email and s.methode = p_methode);
begin
  if v_id is null then
    v_id := pg_temp.session(p_email, p_methode);
    insert into pg_temp.sessions_banc values (p_email, p_methode, v_id);
  end if;
  return pg_temp.sous('authenticated', jsonb_build_object('sub', pg_temp.uid(p_email), 'role', 'authenticated', 'aal', p_aal,
                                                          'email', p_email, 'session_id', v_id::text), p_sql);
end $f$;
create function pg_temp.svc(p_sql text) returns jsonb
language sql as $f$ select pg_temp.sous('service_role', null, p_sql) $f$;
create function pg_temp.erreur(p jsonb) returns text language sql immutable as $f$
  select coalesce(p ->> 'erreur', p ->> 'raison', p ->> 'message') $f$;

create function pg_temp.liste(p_jeton text) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_personnes(%L)', pg_temp.h(p_jeton))) $f$;
create function pg_temp.vu(p jsonb, p_email text) returns jsonb
language sql stable as $f$ select x from jsonb_array_elements(p -> 'personnes') x where x ->> 'id' = pg_temp.uid(p_email) $f$;
create function pg_temp.tentative(p_jeton text, p_email text) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_tentative(%L, %L)', pg_temp.h(p_jeton), pg_temp.uid(p_email))) $f$;
create function pg_temp.emettre(p_tentative jsonb) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_emettre(%L::uuid)', p_tentative ->> 'tentative_id')) $f$;
create function pg_temp.inviter(p_qui text, p_aal text, p_cible text, p_etab text, p_methode text default 'password') returns jsonb
language sql as $f$ select pg_temp.rpc(p_qui, p_aal, format('select public.pin_inviter(%L, %L)', pg_temp.uid(p_cible), p_etab), p_methode) $f$;
create function pg_temp.effacer(p_qui text, p_aal text, p_cible text, p_etab text, p_methode text default 'password') returns jsonb
language sql as $f$ select pg_temp.rpc(p_qui, p_aal, format('select to_jsonb(public.pin_effacer(%L, %L)::text)', pg_temp.uid(p_cible), p_etab), p_methode) $f$;
create function pg_temp.masquer(p_qui text, p_etab text, p_ids text[], p_methode text default 'password') returns jsonb
language sql as $f$ select pg_temp.rpc(p_qui, 'aal1', format('select to_jsonb(public.connexion_masques_definir(%L, %L))', p_etab, p_ids), p_methode) $f$;
create function pg_temp.changer(p_email text, p_session uuid, p_pin text) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_changer(%L, %L, %L)', pg_temp.uid(p_email), p_session, pg_temp.h(p_pin))) $f$;
create function pg_temp.essai(p_jeton text, p_email text, p_uuid uuid default gen_random_uuid(), p_at timestamptz default null) returns jsonb
language sql as $f$
  select pg_temp.svc(format('select public.mode_pin_borne_tentative(%L, %L, %L, %L)', pg_temp.h(p_jeton), pg_temp.uid(p_email), p_uuid, p_at)) $f$;
create function pg_temp.pointer(p_tentative jsonb, p_uuid uuid default gen_random_uuid()) returns jsonb
language sql as $f$ select pg_temp.svc(format('select public.mode_pin_borne_pointer(%L, %L)', p_tentative ->> 'tentative_id', p_uuid)) $f$;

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

-- ── 2. Migration, deux fois : ce qui change, et rien d'autre ─────────────────
\i :pin
\i :acces
create temp table existant as select * from pg_temp.releve();
\i :migration
\i :migration
select pg_temp.ok(array_agg(e.objet order by e.objet collate "C") = array[
    'fonction mode_pin_changer(text,uuid,text)', 'fonction mode_pin_confirmer(text,uuid,text)',
    'fonction mode_pin_inscription(text,text)', 'fonction mode_pin_inscrire(text,uuid,text,text)',
    'fonction mode_pin_personnes(text)', 'fonction mode_pin_tentative(text,text)',
    'fonction pin_inviter(text,text)', 'table pointage_codes'],
  'modifiés : sept fonctions du mode PIN et une note de table')
  from pg_temp.existant e
 where not exists (select 1 from pg_temp.releve() a where a.objet = e.objet and a.empreinte = e.empreinte);
select pg_temp.ok(array_agg(a.objet order by a.objet collate "C") = array[
    'fonction connexion_masques_definir(text,text[])', 'fonction connexion_masques_lire(text)',
    'fonction mode_pin_borne_personnes(text)', 'fonction mode_pin_borne_pointer(uuid,uuid)',
    'fonction mode_pin_borne_tentative(text,text,uuid,timestamp with time zone)', 'fonction mode_pin_liste(text)',
    'fonction mode_pin_personne_visible(text,text)', 'fonction pin_effacer(text,text)', 'fonction pin_mon_etat()',
    'table connexion_masques'],
  'neufs : neuf fonctions, une table, aucune politique')
  from pg_temp.releve() a where not exists (select 1 from pg_temp.existant e where e.objet = a.objet);

-- ── 3. Droits ───────────────────────────────────────────────────────────────
select pg_temp.ok(c.relrowsecurity, 'RLS active sur connexion_masques') from pg_class c where c.oid = 'public.connexion_masques'::regclass;
select pg_temp.ok(not bool_or(has_table_privilege(r, 'public.connexion_masques', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
                  'aucun droit de table pour anon, authenticated, service_role')
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.ok(bool_and(has_function_privilege(r, f.sig, 'EXECUTE') = coalesce(r = f.pour, false)),
                  'exécution : service à service_role seul, RPC à authenticated seul, aides à personne')
  from (values ('public.mode_pin_personne_visible(text,text)', null),
               ('public.mode_pin_liste(text)', null),
               ('public.mode_pin_personnes(text)', 'service_role'),
               ('public.mode_pin_tentative(text,text)', 'service_role'),
               ('public.mode_pin_inscription(text,text)', 'service_role'),
               ('public.mode_pin_inscrire(text,uuid,text,text)', 'service_role'),
               ('public.mode_pin_confirmer(text,uuid,text)', 'service_role'),
               ('public.mode_pin_changer(text,uuid,text)', 'service_role'),
               ('public.mode_pin_borne_personnes(text)', 'service_role'),
               ('public.mode_pin_borne_tentative(text,text,uuid,timestamptz)', 'service_role'),
               ('public.mode_pin_borne_pointer(uuid,uuid)', 'service_role'),
               ('public.pin_inviter(text,text)', 'authenticated'),
               ('public.pin_effacer(text,text)', 'authenticated'),
               ('public.pin_mon_etat()', 'authenticated'),
               ('public.connexion_masques_lire(text)', 'authenticated'),
               ('public.connexion_masques_definir(text,text[])', 'authenticated')) f(sig, pour),
       unnest(array['anon', 'authenticated', 'service_role']) r;

-- ── 4. Tous les comptes à la connexion ──────────────────────────────────────
insert into public.postes_partages (etablissement_id, nom, jeton_empreinte, cree_par, expire_le)
values ('etab-alpha', 'Tablette', pg_temp.h('tab-a'), 'essai', now() + interval '30 days'),
       ('etab-beta', 'Tablette', pg_temp.h('tab-b'), 'essai', now() + interval '30 days');
create temp table l as select pg_temp.liste('tab-a') r;
select pg_temp.ok(count(*) = 0, 'aucun code n''est posé au départ') from public.pins;
select pg_temp.ok(jsonb_array_length(r -> 'personnes') = (select count(*) from public.profiles p where 'etab-alpha' = any(p.etablissement_ids) and p.actif is not false and p.role <> 'consultant'),
                  'sans aucun code, tous les comptes actifs de la maison s''affichent') from l;
select pg_temp.ok(pg_temp.vu(r, 'patron@alpha.test') ->> 'a_un_pin' = 'false' and pg_temp.vu(r, 'patron.multi@samper.test') is not null, 'les patrons s''affichent') from l;
select pg_temp.ok(pg_temp.vu(r, 'desactive@alpha.test') is null and pg_temp.vu(r, 'consultant@samper.test') is null and pg_temp.vu(r, 'cuisinier@beta.test') is null,
                  'ni compte désactivé, ni consultant, ni compte d''une autre maison') from l;
select pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(pg_temp.vu(r, 'patron@alpha.test')) k) = array['a_un_pin', 'id', 'initiale', 'prenom'],
                  'la tablette ne reçoit que le prénom, l''initiale et l''état du code') from l;

-- Sans code : refus sans échec compté.
select pg_temp.ok(r ->> 'erreur' = 'PERSONNE_REFUSEE' and r ->> 'sans_code' = 'true', 'entrer sans avoir de code : refus, sans_code')
  from (select pg_temp.tentative('tab-a', 'cuisinier@alpha.test') r) x;
select pg_temp.ok(count(*) = 0, 'ce refus ne compte pas contre l''appareil') from public.pin_echecs;
select pg_temp.ok(pg_temp.tentative('tab-a', 'cuisinier@beta.test') ->> 'erreur' = 'PERSONNE_REFUSEE', 'une personne d''une autre maison : refus');
select pg_temp.ok(count(*) = 1, 'celui-là compte') from public.pin_echecs where motif = 'personne';

-- ── 5. Inviter ne change plus le code ───────────────────────────────────────
create temp table inv as select pg_temp.inviter('patron@alpha.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha') r;
select pg_temp.ok(length(r ->> 'code') = 8, 'le patron invite') from inv;
create temp table ins as select pg_temp.svc(format('select public.mode_pin_inscription(%L, %L)', pg_temp.h('tab-a'), pg_temp.h(r ->> 'code'))) r from inv;
select pg_temp.ok(pg_temp.svc(format('select public.mode_pin_inscrire(%L, %L, %L, %L)', pg_temp.h('tab-a'), r ->> 'invitation_id', r ->> 'user_id', pg_temp.h('4826'))) ->> 'ok' = 'true', 'la personne choisit son code') from ins;
select pg_temp.ok(pg_temp.vu(pg_temp.liste('tab-a'), 'cuisinier@alpha.test') ->> 'a_un_pin' = 'true', 'la liste dit qu''elle a un code');
-- Une session ouverte avec ce code.
create temp table s1 as select pg_temp.session('cuisinier@alpha.test', 'otp') id;
select pg_temp.ok(pg_temp.svc(format('select public.mode_pin_confirmer(%L, %L, %L)', pg_temp.h('tab-a'), id, pg_temp.uid('cuisinier@alpha.test'))) ->> 'ok' = 'true', 'sa session est confirmée jusqu''à 4 h') from s1;
-- La nuit : la purge ferme la session, jamais le code.
select public.mode_pin_purger(now() + interval '30 hours');
select pg_temp.ok(not exists (select 1 from auth.sessions s join s1 on s1.id = s.id), 'la purge de la nuit ferme la session');
select pg_temp.ok(empreinte = pg_temp.h('4826'), 'elle laisse le code') from public.pins where user_id = pg_temp.uid('cuisinier@alpha.test');
select pg_temp.ok(pg_temp.vu(pg_temp.liste('tab-a'), 'cuisinier@alpha.test') is not null, 'et le compte reste affiché');

create temp table t1 as select pg_temp.tentative('tab-a', 'cuisinier@alpha.test') r;
select pg_temp.ok(r ->> 'empreinte' = pg_temp.h('4826') and pg_temp.emettre(r) ->> 'ok' = 'true', 'le même code entre le lendemain') from t1;
create temp table s2 as select pg_temp.session('cuisinier@alpha.test', 'otp') id;
select pg_temp.svc(format('select public.mode_pin_confirmer(%L, %L, %L)', pg_temp.h('tab-a'), id, pg_temp.uid('cuisinier@alpha.test'))) from s2;
create temp table inv2 as select pg_temp.inviter('patron@alpha.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha') r;
select pg_temp.ok((select empreinte from public.pins where user_id = pg_temp.uid('cuisinier@alpha.test')) = pg_temp.h('4826'), 'une nouvelle invitation laisse le code en place');
select pg_temp.ok(exists (select 1 from auth.sessions s join s2 on s2.id = s.id), 'et la session ouverte');
select pg_temp.ok(count(*) = 1, 'une seule invitation ouverte') from public.pin_invitations where user_id = pg_temp.uid('cuisinier@alpha.test') and utilise_le is null;
create temp table ins2 as select pg_temp.svc(format('select public.mode_pin_inscription(%L, %L)', pg_temp.h('tab-a'), pg_temp.h(r ->> 'code'))) r from inv2;
select pg_temp.svc(format('select public.mode_pin_inscrire(%L, %L, %L, %L)', pg_temp.h('tab-a'), r ->> 'invitation_id', r ->> 'user_id', pg_temp.h('9173'))) from ins2;
select pg_temp.ok((select empreinte from public.pins where user_id = pg_temp.uid('cuisinier@alpha.test')) = pg_temp.h('9173'), 'le code change quand la personne en choisit un autre');
select pg_temp.ok(not exists (select 1 from auth.sessions s join s2 on s2.id = s.id), 'la session de l''ancien code se ferme alors');
create temp table s3 as select pg_temp.session('cuisinier@alpha.test', 'otp') id;
select pg_temp.ok(pg_temp.svc(format('select public.mode_pin_confirmer(%L, %L, %L)', pg_temp.h('tab-a'), id, pg_temp.uid('cuisinier@alpha.test'))) ->> 'ok' = 'true', 'celle du nouveau code s''ouvre') from s3;

-- ── 6. Poser et changer son code depuis son compte ──────────────────────────
create temp table mdp as select pg_temp.session('serveur@alpha.test', 'password') id;
create temp table otp as select pg_temp.session('serveur@alpha.test', 'otp') id;
select pg_temp.ok(pg_temp.rpc('serveur@alpha.test', 'aal1', 'select public.pin_mon_etat()') ->> 'defini' = 'false', 'mon état : pas de code');
select pg_temp.ok(pg_temp.changer('serveur@alpha.test', id, '5071') ->> 'erreur' = 'SESSION_PIN', 'une session ouverte par code ne pose pas de code') from otp;
select pg_temp.ok(count(*) = 0, 'rien d''écrit') from public.pins where user_id = pg_temp.uid('serveur@alpha.test');
select pg_temp.ok(pg_temp.changer('serveur@alpha.test', id, '5071') ->> 'ok' = 'true', 'un premier code se pose depuis une session par mot de passe') from mdp;
select pg_temp.ok(r ->> 'defini' = 'true' and r ->> 'maj_le' is not null and r ? 'empreinte' is false, 'mon état : un code, jamais son empreinte')
  from (select pg_temp.rpc('serveur@alpha.test', 'aal1', 'select public.pin_mon_etat()') r) x;
select pg_temp.ok(pg_temp.changer('hote@alpha.test', id, '5071') ->> 'erreur' = 'SESSION_INCONNUE', 'jamais avec la session d''un autre') from mdp;
select pg_temp.ok(pg_temp.changer('consultant@samper.test', pg_temp.session('consultant@samper.test', 'password'), '5071') ->> 'erreur' = 'PIN_REFUSE', 'le consultant n''a pas de code');
select pg_temp.ok(pg_temp.changer('desactive@alpha.test', pg_temp.session('desactive@alpha.test', 'password'), '5071') ->> 'erreur' = 'PIN_REFUSE', 'un compte désactivé non plus');
select pg_temp.ok(pg_temp.changer('patron@alpha.test', pg_temp.session('patron@alpha.test', 'password'), '3694') ->> 'ok' = 'true', 'le patron pose le sien');

-- ── 7. Effacer un code ──────────────────────────────────────────────────────
select pg_temp.ok(pg_temp.erreur(pg_temp.effacer('serveur@alpha.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha')) = 'DROIT_REFUSE', 'effacer : la direction seule');
select pg_temp.ok(pg_temp.erreur(pg_temp.effacer('patron@beta.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha')) = 'DROIT_REFUSE', 'pas le patron d''une autre maison');
select pg_temp.ok(pg_temp.erreur(pg_temp.effacer('patron@alpha.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha', 'otp')) = 'SESSION_PIN', 'pas depuis une session ouverte par code');
select pg_temp.ok(pg_temp.erreur(pg_temp.effacer('consultant@samper.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha')) = 'AAL2_REQUIS', 'le consultant avec sa double authentification');
select pg_temp.ok(pg_temp.erreur(pg_temp.effacer('patron@alpha.test', 'aal1', 'patron.multi@samper.test', 'etab-alpha')) = 'PERSONNE_REFUSEE', 'jamais celui d''un autre patron');
select pg_temp.ok(count(*) = 1, 'ces refus n''ont rien effacé') from public.pins where user_id = pg_temp.uid('cuisinier@alpha.test');
select pg_temp.inviter('patron@alpha.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha');
select pg_temp.effacer('patron@alpha.test', 'aal1', 'cuisinier@alpha.test', 'etab-alpha');
select pg_temp.ok(count(*) = 0, 'le code est effacé') from public.pins where user_id = pg_temp.uid('cuisinier@alpha.test');
select pg_temp.ok(count(*) = 0, 'l''invitation aussi') from public.pin_invitations where user_id = pg_temp.uid('cuisinier@alpha.test') and utilise_le is null;
select pg_temp.ok(not exists (select 1 from auth.sessions s join s3 on s3.id = s.id), 'sa session se ferme');
select pg_temp.ok(pg_temp.vu(pg_temp.liste('tab-a'), 'cuisinier@alpha.test') ->> 'a_un_pin' = 'false', 'son compte reste affiché, sans code');

-- ── 8. Comptes masqués ──────────────────────────────────────────────────────
select pg_temp.ok(pg_temp.erreur(pg_temp.masquer('serveur@alpha.test', 'etab-alpha', array[pg_temp.uid('hote@alpha.test')])) = 'DROIT_REFUSE', 'masquer : la direction seule');
select pg_temp.ok(pg_temp.erreur(pg_temp.masquer('patron@beta.test', 'etab-alpha', array[pg_temp.uid('hote@alpha.test')])) = 'DROIT_REFUSE', 'pas le patron d''une autre maison');
select pg_temp.ok(pg_temp.masquer('patron@alpha.test', 'etab-alpha', array[pg_temp.uid('serveur@alpha.test'), pg_temp.uid('cuisinier@beta.test'), 'inconnu'])
                  = jsonb_build_array(pg_temp.uid('serveur@alpha.test')), 'seules les personnes de la maison sont retenues');
create temp table l2 as select pg_temp.liste('tab-a') r;
select pg_temp.ok(pg_temp.vu(r, 'serveur@alpha.test') is null and pg_temp.vu(r, 'hote@alpha.test') is not null, 'le compte masqué quitte la liste, les autres restent') from l2;
select pg_temp.ok(pg_temp.tentative('tab-a', 'serveur@alpha.test') ->> 'erreur' = 'PERSONNE_REFUSEE', 'il n''entre plus par code');
select pg_temp.ok(count(*) = 1, 'son code reste') from public.pins where user_id = pg_temp.uid('serveur@alpha.test');
select pg_temp.masquer('patron@alpha.test', 'etab-alpha', array[pg_temp.uid('patron.multi@samper.test')]);
select pg_temp.ok(pg_temp.vu(pg_temp.liste('tab-b'), 'patron.multi@samper.test') is not null and pg_temp.vu(pg_temp.liste('tab-a'), 'patron.multi@samper.test') is null,
                  'masqué à Alpha, toujours affiché à Bêta');
select pg_temp.ok(pg_temp.vu(pg_temp.liste('tab-a'), 'serveur@alpha.test') is not null, 'la liste remplace la précédente : le premier revient');
select pg_temp.ok(jsonb_array_length(pg_temp.rpc('patron@alpha.test', 'aal1', $q$select to_jsonb(public.connexion_masques_lire('etab-alpha'))$q$)) = 1, 'la direction relit la liste');
select pg_temp.ok(pg_temp.erreur(pg_temp.rpc('serveur@alpha.test', 'aal1', $q$select to_jsonb(public.connexion_masques_lire('etab-alpha'))$q$)) = 'DROIT_REFUSE', 'l''équipe non');
select pg_temp.ok(pg_temp.masquer('patron@alpha.test', 'etab-alpha', null) = '[]'::jsonb, 'personne de masqué');

-- ── 9. Le même code à la borne ──────────────────────────────────────────────
insert into public.bornes_pointage (etablissement_id, nom, jeton_empreinte) values
  ('etab-alpha', 'Entrée', pg_temp.h('borne-a')), ('etab-alpha', 'Réserve', pg_temp.h('borne-c')), ('etab-beta', 'Entrée', pg_temp.h('borne-b'));
delete from public.shifts where user_id in (pg_temp.uid('serveur@alpha.test'), pg_temp.uid('patron@alpha.test'), pg_temp.uid('hote@alpha.test'));
create temp table lb as select pg_temp.svc(format('select public.mode_pin_borne_personnes(%L)', pg_temp.h('borne-a'))) r;
select pg_temp.ok(r -> 'personnes' = pg_temp.liste('tab-a') -> 'personnes' and r ->> 'nom' = 'Entrée' and r ->> 'etablissement_nom' = 'Maison Alpha', 'la borne propose la même liste') from lb;
select pg_temp.ok(pg_temp.svc(format('select public.mode_pin_borne_personnes(%L)', pg_temp.h('autre'))) ->> 'raison' = 'borne_inconnue', 'une borne inconnue ne lit rien');

create temp table b1 as select pg_temp.essai('borne-a', 'serveur@alpha.test', '00000000-0000-4000-8000-000000000001') r;
select pg_temp.ok(r ->> 'empreinte' = (select empreinte from public.pins where user_id = pg_temp.uid('serveur@alpha.test')), 'la borne compare au code PIN du compte') from b1;
select pg_temp.ok(echecs = 1, 'l''essai est réservé comme un échec') from public.pins where user_id = pg_temp.uid('serveur@alpha.test');
create temp table p1 as select pg_temp.pointer(r, '00000000-0000-4000-8000-000000000001') r from b1;
select pg_temp.ok(r ->> 'raison' = 'arrivee' and r ->> 'hors_planning' = 'true' and r ->> 'heure' = to_char(now() at time zone 'Europe/Zurich', 'HH24:MI') and r ->> 'prenom' <> '', 'code juste : arrivée à l''heure du serveur') from p1;
select pg_temp.ok(echecs = 0, 'les échecs repartent à zéro') from public.pins where user_id = pg_temp.uid('serveur@alpha.test');
select pg_temp.ok(count(*) = 1 and bool_and(pointage_debut is not null and pointage_fin is null), 'un horaire ouvert') from public.shifts where user_id = pg_temp.uid('serveur@alpha.test');
select pg_temp.ok(count(*) = 0, 'aucun code faux au journal') from public.bornes_pointage_essais where resultat = 'code_faux';
select pg_temp.ok(pg_temp.pointer(r, gen_random_uuid()) ->> 'raison' = 'erreur', 'un essai ne sert qu''une fois') from b1;
select pg_temp.ok(r ->> 'ok' = 'true' and r ->> 'doublon' = 'true' and r ->> 'raison' = 'arrivee', 'le même appel rejoué : même réponse, sans écrire')
  from (select pg_temp.essai('borne-a', 'serveur@alpha.test', '00000000-0000-4000-8000-000000000001') r) x;
select pg_temp.ok(pg_temp.pointer(pg_temp.essai('borne-a', 'serveur@alpha.test')) ->> 'raison' = 'deja', 'double appui : pas de départ');
-- Six heures plus tard.
update public.shifts set debut = (now() at time zone 'Europe/Zurich' - interval '6 hours')::time, fin = (now() at time zone 'Europe/Zurich' - interval '6 hours')::time,
       pointage_debut = (now() at time zone 'Europe/Zurich' - interval '6 hours')::time, date = (now() at time zone 'Europe/Zurich' - interval '6 hours')::date
 where user_id = pg_temp.uid('serveur@alpha.test');
update public.bornes_pointage_essais set event_at = event_at - interval '6 hours', created_at = created_at - interval '6 hours';
select pg_temp.ok(pg_temp.pointer(pg_temp.essai('borne-a', 'serveur@alpha.test')) ->> 'raison' = 'depart', 'le même code pointe le départ');
select pg_temp.ok(count(*) = 1 and bool_and(pointage_fin is not null), 'sur le même horaire') from public.shifts where user_id = pg_temp.uid('serveur@alpha.test');

-- Horaire prévu : l'arrivée s'y pose.
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin)
values ('essai-prevu', 'etab-alpha', pg_temp.uid('patron@alpha.test'), (now() at time zone 'Europe/Zurich')::date, '00:01', '23:58');
select pg_temp.ok(r ->> 'raison' = 'arrivee' and r ->> 'hors_planning' = 'false', 'un patron pointe sur son horaire prévu')
  from (select pg_temp.pointer(pg_temp.essai('borne-a', 'patron@alpha.test')) r) x;
select pg_temp.ok(pointage_debut is not null, 'son horaire porte l''arrivée') from public.shifts where id = 'essai-prevu';

select pg_temp.ok(pg_temp.essai('borne-a', 'hote@alpha.test') ->> 'raison' = 'sans_code', 'sans code : refus');
select pg_temp.ok(count(*) = 0, 'il ne compte pas comme un code faux') from public.bornes_pointage_essais where resultat = 'code_faux';
select pg_temp.ok(pg_temp.essai('borne-b', 'serveur@alpha.test') ->> 'raison' = 'personne_refusee', 'à la borne d''une autre maison : refus');
select pg_temp.masquer('patron@alpha.test', 'etab-alpha', array[pg_temp.uid('serveur@alpha.test')]);
select pg_temp.ok(pg_temp.essai('borne-a', 'serveur@alpha.test') ->> 'raison' = 'personne_refusee', 'un compte masqué ne pointe pas à la borne');
select pg_temp.masquer('patron@alpha.test', 'etab-alpha', null);
delete from public.bornes_pointage_essais;

-- Codes faux : la borne attend, et la personne se bloque, borne et connexion ensemble.
create temp table f as select n, pg_temp.essai('borne-a', 'serveur@alpha.test') r from generate_series(1, 5) n;
select pg_temp.ok((select r -> 'si_echec' ->> 'restants' from f where n = 1) = '4' and (select r -> 'si_echec' ->> 'raison' from f where n = 5) = 'bloque', 'cinq codes faux : la personne attend 15 minutes');
select pg_temp.ok(r ->> 'raison' = 'attente' and (r ->> 'secondes')::int between 290 and 300, 'et la borne 5 minutes') from (select pg_temp.essai('borne-a', 'patron@alpha.test') r) x;
select pg_temp.ok(pg_temp.essai('borne-c', 'serveur@alpha.test') ->> 'raison' = 'bloque', 'une autre borne ne contourne pas le blocage');
select pg_temp.ok(pg_temp.tentative('tab-a', 'serveur@alpha.test') ->> 'erreur' = 'PIN_BLOQUE', 'la connexion non plus');
update public.pins set bloque_jusqu_a = now() - interval '1 second' where user_id = pg_temp.uid('serveur@alpha.test');
create temp table f2 as select n, pg_temp.essai('borne-c', 'serveur@alpha.test') r from generate_series(1, 5) n;
select pg_temp.ok((select r -> 'si_echec' -> 'secondes' from f2 where n = 5) = 'null'::jsonb, 'dix codes faux : bloquée jusqu''à un nouveau code');
select pg_temp.ok(pg_temp.vu(pg_temp.liste('tab-a'), 'serveur@alpha.test') is not null, 'son compte reste affiché');
select pg_temp.ok(pg_temp.changer('serveur@alpha.test', id, '6482') ->> 'ok' = 'true', 'choisir un nouveau code la débloque') from mdp;
select pg_temp.ok(pg_temp.tentative('tab-a', 'serveur@alpha.test') ->> 'ok' = 'true', 'elle entre');
delete from public.bornes_pointage_essais;
update public.pins set echecs = 0;

-- Rejeu hors ligne.
delete from public.shifts where user_id = pg_temp.uid('serveur@alpha.test');
create temp table r1 as select pg_temp.essai('borne-a', 'serveur@alpha.test', '00000000-0000-4000-8000-000000000002', now() - interval '40 minutes') r;
select pg_temp.ok(p ->> 'raison' = 'arrivee' and p ->> 'heure' = to_char((now() - interval '40 minutes') at time zone 'Europe/Zurich', 'HH24:MI'), 'un pointage gardé sans réseau garde l''heure du geste')
  from (select pg_temp.pointer(r, '00000000-0000-4000-8000-000000000002') p from r1) x;
select pg_temp.ok(pg_temp.pointer(pg_temp.essai('borne-a', 'serveur@alpha.test', '00000000-0000-4000-8000-000000000003', now() - interval '50 minutes'), '00000000-0000-4000-8000-000000000003') ->> 'raison' = 'hors_fenetre', 'jamais avant le dernier pointage de la personne');
select pg_temp.ok(pg_temp.essai('borne-a', 'serveur@alpha.test', gen_random_uuid(), now() - interval '25 hours') ->> 'raison' = 'hors_fenetre', 'plus de 24 heures : refus');
-- Un appel coupé entre les deux étapes se rejoue avec le même identifiant.
create temp table c1 as select pg_temp.essai('borne-a', 'patron@alpha.test', '00000000-0000-4000-8000-000000000004') r;
create temp table c2 as select pg_temp.essai('borne-a', 'patron@alpha.test', '00000000-0000-4000-8000-000000000004') r;
select pg_temp.ok(r ->> 'ok' = 'true' and r ->> 'tentative_id' is not null, 'appel coupé avant la seconde étape : le rejeu est examiné') from c2;
select pg_temp.ok(pg_temp.pointer(r, '00000000-0000-4000-8000-000000000004') ->> 'ok' = 'true', 'et enregistré') from c2;
select pg_temp.ok(pg_temp.pointer(r, '00000000-0000-4000-8000-000000000004') ->> 'doublon' = 'true', 'l''autre appel du même geste n''écrit rien') from c1;
select pg_temp.ok(count(*) = 0, 'et ne laisse pas de code faux') from public.bornes_pointage_essais where user_id = pg_temp.uid('patron@alpha.test') and resultat = 'code_faux';
update public.bornes_pointage set revoquee_le = now() where jeton_empreinte = pg_temp.h('borne-a');
select pg_temp.ok(pg_temp.essai('borne-a', 'patron@alpha.test') ->> 'raison' = 'revoquee', 'une borne révoquée ne pointe plus');
select pg_temp.ok(pg_temp.svc(format('select public.mode_pin_borne_personnes(%L)', pg_temp.h('borne-a'))) ->> 'raison' = 'revoquee', 'et ne lit plus la liste');

-- ── 10. Retour arrière, deux fois ───────────────────────────────────────────
\i :inverse
\i :inverse
select pg_temp.ok(count(*) = 0, 'retour arrière : l''existant intact')
  from pg_temp.existant e full join pg_temp.releve() a on a.objet = e.objet and a.empreinte = e.empreinte
 where a.objet is null or e.objet is null;

\o
select n, libelle from pg_temp.passes order by n;
rollback;
