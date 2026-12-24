-- ============================================================================
-- Essai SQL de 20261224_etablissement_acces.sql et de son retour arrière, sur
-- la base locale du banc (maisons Alpha et Bêta), jamais sur la production :
--   bash supabase/essais/etablissement-acces/jouer-base.sh
-- Une seule transaction, annulée à la fin. Les appels passent sous les rôles
-- de l'app : authenticated avec request.jwt.claims, service_role pour la
-- fonction connexion-pin, anon pour les refus.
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
  if to_regclass('public.postes_partages') is not null or to_regclass('public.etablissement_acces') is not null then
    raise exception 'REFUS : le mode PIN ou les identifiants sont déjà posés sur cette base';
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

create temp table sessions_banc (email text, methode text, id uuid, primary key (email, methode));
create function pg_temp.rpc(p_email text, p_aal text, p_sql text, p_methode text default 'password') returns jsonb
language plpgsql as $f$
declare
  v_id   uuid := (select s.id from pg_temp.sessions_banc s where s.email = p_email and s.methode = p_methode);
  v_user uuid := (select u.id from auth.users u where u.email = p_email);
begin
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (v_id, v_user, now(), now(), 'aal1');
    insert into auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)
    values (gen_random_uuid(), v_id, now(), now(), p_methode);
    insert into pg_temp.sessions_banc values (p_email, p_methode, v_id);
  end if;
  return pg_temp.sous('authenticated', jsonb_build_object('sub', v_user::text, 'role', 'authenticated', 'aal', p_aal,
                                                          'email', p_email, 'session_id', v_id::text), p_sql);
end $f$;

create function pg_temp.definir(p_email text, p_aal text, p_etab text, p_id text, p_mdp text, p_methode text default 'password')
returns jsonb language sql as $f$
  select pg_temp.rpc(p_email, p_aal, format('select public.etablissement_acces_definir(%L, %L, %L)', p_etab, p_id, p_mdp), p_methode)
$f$;
create function pg_temp.lire(p_email text, p_etab text, p_methode text default 'password') returns jsonb
language sql as $f$
  select pg_temp.rpc(p_email, 'aal1', format('select public.etablissement_acces_lire(%L)', p_etab), p_methode)
$f$;
create sequence pg_temp.jetons;
create function pg_temp.ouvrir(p_id text, p_mdp text, p_ip text default null, p_nom text default null) returns jsonb
language sql as $f$
  select pg_temp.sous('service_role', null, format('select public.etablissement_acces_ouvrir(%L, %L, %L, %L, %L)',
    p_id, p_mdp, case when p_ip is not null then pg_temp.h(p_ip) end, pg_temp.h('jeton ' || nextval('pg_temp.jetons')), p_nom))
$f$;
create function pg_temp.erreur(p jsonb) returns text language sql immutable as $f$ select coalesce(p ->> 'erreur', p ->> 'message') $f$;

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
  select 'table ' || c.oid::regclass::text, md5(concat_ws('|', c.relacl::text, c.relrowsecurity, c.relnatts))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'auth') and c.relkind in ('r', 'p', 'v', 'm')
$f$;

-- ── 2. Migration, deux fois, rien d'existant touché ─────────────────────────
\i :pin
create temp table existant as select * from pg_temp.releve();
\i :migration
\i :migration
select pg_temp.ok(count(*) = 0, 'aucun objet existant modifié')
  from pg_temp.existant e
 where not exists (select 1 from pg_temp.releve() a where a.objet = e.objet and a.empreinte = e.empreinte);
select pg_temp.ok(array_agg(a.objet order by a.objet collate "C") = array[
    'fonction etablissement_acces_definir(text,text,text)', 'fonction etablissement_acces_lire(text)',
    'fonction etablissement_acces_normaliser(text)', 'fonction etablissement_acces_ouvrir(text,text,text,text,text)',
    'fonction etablissement_acces_retirer(text)', 'table etablissement_acces', 'table etablissement_acces_echecs'],
  'objets neufs : cinq fonctions, deux tables, aucune politique')
  from pg_temp.releve() a where not exists (select 1 from pg_temp.existant e where e.objet = a.objet);

-- ── 3. Droits ───────────────────────────────────────────────────────────────
select pg_temp.ok(bool_and(c.relrowsecurity), 'RLS active sur les deux tables')
  from pg_class c where c.oid in ('public.etablissement_acces'::regclass, 'public.etablissement_acces_echecs'::regclass);
select pg_temp.ok(not bool_or(has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
                  'aucun droit de table pour anon, authenticated, service_role')
  from unnest(array['public.etablissement_acces', 'public.etablissement_acces_echecs']) t,
       unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.ok(bool_and(has_function_privilege(r, f.sig, 'EXECUTE') = coalesce(r = f.pour, false)),
                  'exécution : ouvrir à service_role seul, RPC à authenticated seul, aide à personne')
  from (values ('public.etablissement_acces_normaliser(text)', null),
               ('public.etablissement_acces_ouvrir(text,text,text,text,text)', 'service_role'),
               ('public.etablissement_acces_lire(text)', 'authenticated'),
               ('public.etablissement_acces_definir(text,text,text)', 'authenticated'),
               ('public.etablissement_acces_retirer(text)', 'authenticated')) f(sig, pour),
       unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.ok(bool_and(p.proconfig @> array['search_path=""']), 'search_path vide sur les cinq fonctions')
  from pg_proc p where p.proname like 'etablissement\_acces\_%' and p.pronamespace = 'public'::regnamespace;

-- ── 4. Définir : qui, et quoi ───────────────────────────────────────────────
select pg_temp.ok(pg_temp.lire('patron@alpha.test', 'etab-alpha') = 'null'::jsonb, 'sans identifiant : null');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('cuisinier@alpha.test', 'aal1', 'etab-alpha', 'alpha', 'une-phrase-longue')) = 'DROIT_REFUSE', 'un cuisinier ne définit rien');
select pg_temp.ok(pg_temp.erreur(pg_temp.lire('cuisinier@alpha.test', 'etab-alpha')) = 'DROIT_REFUSE', 'un cuisinier ne lit rien');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-beta', 'beta', 'une-phrase-longue')) = 'DROIT_REFUSE', 'un patron ne touche pas une autre maison');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', 'alpha', 'une-phrase-longue', 'otp')) = 'SESSION_PIN', 'une session par code ne définit rien');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('consultant@samper.test', 'aal1', 'etab-alpha', 'alpha', 'une-phrase-longue')) = 'AAL2_REQUIS', 'le consultant passe par la double authentification');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', 'alpha', null)) = 'MOT_DE_PASSE_REQUIS', 'le premier mot de passe est demandé');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', 'alpha', 'court')) = 'MOT_DE_PASSE_COURT', 'moins de 10 caractères : refus');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', 'alpha', repeat('é', 37))) = 'MOT_DE_PASSE_LONG', 'plus de 72 octets : refus');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', 'alpha-village', 'Alpha-Village')) = 'MOT_DE_PASSE_SIMPLE', 'le mot de passe ne redit pas l''identifiant');
select pg_temp.ok(bool_and(pg_temp.erreur(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', x, 'une-phrase-longue')) = 'IDENTIFIANT_INVALIDE'), 'identifiants mal formés : refus')
  from unnest(array['', 'ab', '-alpha', 'alpha-', 'al pha', 'alphé', 'a@b.ch', repeat('a', 41)]) x;
select pg_temp.ok(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', '  Alpha-Village ', 'une-phrase-longue') ->> 'identifiant' = 'alpha-village', 'un patron définit les siens, en minuscules');
select pg_temp.ok(pg_temp.erreur(pg_temp.definir('consultant@samper.test', 'aal2', 'etab-beta', 'ALPHA-village', 'une-phrase-longue')) = 'IDENTIFIANT_PRIS', 'un identifiant ne sert qu''une fois');
select pg_temp.ok(pg_temp.definir('consultant@samper.test', 'aal2', 'etab-beta', 'beta', 'autre-phrase-longue') ->> 'identifiant' = 'beta', 'le consultant définit ceux d''une maison');
select pg_temp.ok(empreinte like '$2a$10$%' and empreinte not like '%phrase%', 'la base ne garde que l''empreinte') from public.etablissement_acces where etablissement_id = 'etab-alpha';
select pg_temp.ok(not (pg_temp.lire('patron@alpha.test', 'etab-alpha') ?| array['empreinte', 'maj_par']), 'la lecture ne rend pas l''empreinte');
select pg_temp.ok(pg_temp.lire('patron@alpha.test', 'etab-alpha', 'otp') ->> 'identifiant' = 'alpha-village', 'la direction lit l''identifiant, même entrée par code');

-- ── 5. Ouvrir ───────────────────────────────────────────────────────────────
create temp table r as select pg_temp.ouvrir(' ALPHA-Village', 'une-phrase-longue', 'ip-1', 'Cuisine') as v;
select pg_temp.ok(v ->> 'ok' = 'true' and v #>> '{poste,etablissement_id}' = 'etab-alpha' and v #>> '{poste,nom}' = 'Cuisine'
                  and (v #>> '{poste,expire_le}')::timestamptz = now() + interval '30 days', 'bons identifiants : un poste de 30 jours') from r;
select pg_temp.ok(p.cree_par = 'etablissement:etab-alpha' and p.revoque_le is null, 'la ligne du poste dit qui l''a ouvert')
  from public.postes_partages p, r where p.id = (r.v #>> '{poste,id}')::uuid;
select pg_temp.ok(pg_temp.sous('service_role', null, format('select public.mode_pin_personnes(%L)', p.jeton_empreinte)) ->> 'ok' = 'true',
                  'le poste ouvert rend la liste des prénoms') from public.postes_partages p limit 1;
select pg_temp.ok(jsonb_array_length(pg_temp.rpc('patron@alpha.test', 'aal1', $q$select jsonb_agg(to_jsonb(x)) from public.postes_lister('etab-alpha') x$q$)) = 1,
                  'la direction voit l''appareil dans sa liste');
select pg_temp.ok(derniere_ouverture_le is not null, 'la dernière ouverture est notée') from public.etablissement_acces where etablissement_id = 'etab-alpha';

select pg_temp.ok(pg_temp.ouvrir('alpha-village', 'mauvais-mot-de-passe') = pg_temp.ouvrir('inconnu', 'mauvais-mot-de-passe'),
                  'mot de passe faux et identifiant inconnu : même réponse');
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('beta', 'une-phrase-longue')) = 'IDENTIFIANTS_FAUX', 'le mot de passe d''une autre maison ne sert pas');
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('alpha-village', null)) = 'IDENTIFIANTS_FAUX', 'mot de passe vide : refus');
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('inconnu', '')) = 'IDENTIFIANTS_FAUX', 'inconnu et vide : refus');

-- Un établissement désactivé n'ouvre plus rien.
update public.etablissements set actif = false where id = 'etab-beta';
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('beta', 'autre-phrase-longue')) = 'IDENTIFIANTS_FAUX', 'établissement désactivé : refus');
update public.etablissements set actif = true where id = 'etab-beta';

-- ── 6. Compteurs ────────────────────────────────────────────────────────────
select pg_temp.ok((pg_temp.ouvrir('alpha-village', 'une-phrase-longue')) ->> 'ok' = 'true', 'une réussite passe');
select pg_temp.ok(count(*) = 0, 'et remet le compteur à zéro') from public.etablissement_acces_echecs where identifiant = 'alpha-village';
do $f$ begin for i in 1..10 loop perform pg_temp.ouvrir('alpha-village', 'faux-faux-faux'); end loop; end $f$;
create temp table b as select pg_temp.ouvrir('alpha-village', 'une-phrase-longue') as v;
select pg_temp.ok(v ->> 'erreur' = 'ACCES_BLOQUE' and (v ->> 'jusqu_a')::timestamptz = now() + interval '15 minutes', 'dix refus : bloqué 15 minutes, même avec le bon mot de passe') from b;
select pg_temp.ok(pg_temp.ouvrir('beta', 'autre-phrase-longue') ->> 'ok' = 'true', 'les autres maisons ne sont pas touchées');
savepoint ailleurs;
select pg_temp.ok(pg_temp.ouvrir('alpha-village', 'une-phrase-longue', 'ip-7') ->> 'ok' = 'true', 'la même maison ouvre depuis une autre adresse');
do $f$ begin for i in 1..100 loop perform pg_temp.ouvrir('beta', 'faux-faux-faux', 'ip-foule-' || i); end loop; end $f$;
select pg_temp.ok((v ->> 'erreur') = 'ACCES_BLOQUE' and (v ->> 'jusqu_a')::timestamptz = now() + interval '1 hour', 'cent refus venus de partout : bloqué une heure') from (select pg_temp.ouvrir('beta', 'autre-phrase-longue', 'ip-6') as v) x;
rollback to savepoint ailleurs;
do $f$ begin for i in 1..10 loop perform pg_temp.ouvrir('fantome', 'faux-faux-faux'); end loop; end $f$;
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('fantome', 'x')) = 'ACCES_BLOQUE', 'un identifiant inconnu se bloque de même');
select pg_temp.ok(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', 'alpha-village', null) ->> 'identifiant' = 'alpha-village', 'garder le mot de passe');
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('alpha-village', 'une-phrase-longue')) = 'ACCES_BLOQUE', 'ne lève pas le blocage');
select pg_temp.ok(pg_temp.definir('patron@alpha.test', 'aal1', 'etab-alpha', 'alpha', 'phrase-toute-neuve') ->> 'identifiant' = 'alpha', 'nouvel identifiant et nouveau mot de passe');
select pg_temp.ok(pg_temp.ouvrir('alpha', 'phrase-toute-neuve') ->> 'ok' = 'true', 'ils ouvrent tout de suite');
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('alpha-village', 'une-phrase-longue')) = 'IDENTIFIANTS_FAUX', 'les anciens ne servent plus');
do $f$ begin for i in 1..40 loop perform pg_temp.ouvrir('essai-' || i, 'faux-faux-faux', 'ip-9'); end loop; end $f$;
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('alpha', 'phrase-toute-neuve', 'ip-9')) = 'ACCES_BLOQUE', 'quarante refus d''une adresse : elle est bloquée');
select pg_temp.ok(pg_temp.ouvrir('alpha', 'phrase-toute-neuve', 'ip-8') ->> 'ok' = 'true', 'une autre adresse passe');
update public.etablissement_acces_echecs set le = le - interval '25 hours';
select pg_temp.ok(pg_temp.ouvrir('alpha', 'phrase-toute-neuve', 'ip-9') ->> 'ok' = 'true', 'le blocage tombe avec le temps');
select pg_temp.ok(count(*) = 0, 'les refus de plus de 24 heures sont effacés') from public.etablissement_acces_echecs;

-- ── 7. Retirer ──────────────────────────────────────────────────────────────
create temp table avant as select count(*) n from public.postes_partages where etablissement_id = 'etab-alpha' and revoque_le is null;
select pg_temp.ok(pg_temp.erreur(pg_temp.rpc('patron@alpha.test', 'aal1', $q$select to_jsonb(public.etablissement_acces_retirer('etab-beta')::text)$q$)) = 'DROIT_REFUSE', 'retirer ceux d''une autre maison : refus');
select pg_temp.rpc('patron@alpha.test', 'aal1', $q$select to_jsonb(public.etablissement_acces_retirer('etab-alpha')::text)$q$);
select pg_temp.ok(pg_temp.lire('patron@alpha.test', 'etab-alpha') = 'null'::jsonb, 'retirés');
select pg_temp.ok(pg_temp.erreur(pg_temp.ouvrir('alpha', 'phrase-toute-neuve')) = 'IDENTIFIANTS_FAUX', 'ils n''ouvrent plus rien');
select pg_temp.ok(n > 0 and n = (select count(*) from public.postes_partages where etablissement_id = 'etab-alpha' and revoque_le is null), 'les appareils ouverts le restent') from avant;

-- ── 8. Retour arrière, deux fois ────────────────────────────────────────────
\i :inverse
\i :inverse
select pg_temp.ok(count(*) = 0, 'retour arrière : l''existant intact')
  from pg_temp.existant e full join pg_temp.releve() a on a.objet = e.objet and a.empreinte = e.empreinte
 where a.objet is null or e.objet is null;

\o
select n, libelle from pg_temp.passes order by n;
rollback;
