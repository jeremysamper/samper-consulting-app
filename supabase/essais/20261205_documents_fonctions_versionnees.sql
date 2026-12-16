-- ============================================================================
-- Essai de 20261205_documents_fonctions_versionnees.sql, sur une base jetable
-- sans réseau, jamais sur la prod :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261205_documents_fonctions_versionnees.sql \
--     supabase/migrations/20261205_documents_fonctions_versionnees.sql \
--     supabase/migrations/20261205_documents_fonctions_versionnees.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (hors dépôt), qui
-- n'a aucune des trois fonctions. La migration n'a pas de retour arrière :
-- jouer.sh attend un quatrième fichier, on lui repasse la migration, que
-- l'essai ne lit jamais par :inverse.
-- Vérifié : création sur une base sans les fonctions, avec les définitions,
-- les droits et le propriétaire relus en prod le 16.12.2026 ; rejeu sans effet
-- (mêmes OID, mêmes définitions) ; appel réel refusé à anon, sans session
-- réponse false pour authenticated ; documents_garde_etablissement posée en
-- déclencheur comme en prod refuse un changement de maison sous session et le
-- laisse passer sans session ; refus nommé quand l'une des trois existe sous un
-- autre corps, sans rien changer aux deux autres.
-- Les empreintes retirent les CR (copie de travail en CRLF).
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
  if to_regprocedure('public.document_fichier_lisible(text, text, timestamptz)') is not null
     or to_regprocedure('public.documents_stockage_ecriture(text, text, text)') is not null
     or to_regprocedure('public.documents_garde_etablissement()') is not null then
    raise exception 'ESSAI 0 : la base de départ a déjà l''une des trois fonctions';
  end if;
end;
$f$;
\echo essai 0 : base de départ sans les trois fonctions

-- Ce que la prod porte, relu le 16.12.2026 à 17 h 12 (Zurich).
create table pg_temp.attendu (sig text primary key, definition text, acl text, oid oid);
insert into pg_temp.attendu (sig, definition, acl) values
  ('public.document_fichier_lisible(text, text, timestamptz)', 'f4d3b7d6cac96c824844f6c02e2ea635',
   '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('public.documents_stockage_ecriture(text, text, text)', '656f16ed73e8ac89ac52ca834bbf1ee3',
   '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
  ('public.documents_garde_etablissement()', '21a8a90bddbb6d07957d00c10b780a01',
   '{postgres=X/postgres}');

-- 1. Première application, sous postgres comme en prod.
begin;
set local role postgres;
\i :migration
commit;

update pg_temp.attendu set oid = to_regprocedure(sig)::oid;

create function pg_temp.conforme(p_etape text) returns void language plpgsql as $c$
declare
  r record;
  v regprocedure;
  v_acl text;
begin
  for r in select * from pg_temp.attendu loop
    v := to_regprocedure(r.sig);
    if v is null or v::oid is distinct from r.oid then
      raise exception 'ESSAI % : % absente ou OID changé', p_etape, r.sig;
    end if;
    if md5(replace(pg_get_functiondef(v), chr(13), '')) <> r.definition then
      raise exception 'ESSAI % : % : définition différente de la prod', p_etape, r.sig;
    end if;
    select p.proacl::text into v_acl from pg_proc p where p.oid = v;
    if v_acl is distinct from r.acl then
      raise exception 'ESSAI % : % : droits différents de la prod (%)', p_etape, r.sig, v_acl;
    end if;
    if (select pg_get_userbyid(p.proowner) from pg_proc p where p.oid = v) <> 'postgres' then
      raise exception 'ESSAI % : % : propriétaire différent de la prod', p_etape, r.sig;
    end if;
    if obj_description(v, 'pg_proc') is not null then
      raise exception 'ESSAI % : % : commentaire posé, la prod n''en a pas', p_etape, r.sig;
    end if;
  end loop;
end;
$c$;

select pg_temp.conforme('1') \g /dev/null
\echo essai 1 : création conforme à la prod (définitions, droits, propriétaire, sans commentaire)

-- 2. Rejeu : accepté, sans effet.
begin;
set local role postgres;
\i :migration
commit;
select pg_temp.conforme('2') \g /dev/null
\echo essai 2 : rejeu accepté, mêmes OID, mêmes définitions

-- 3. Appel réel sous les rôles de l'API.
do $t$
declare
  v_etat text;
  v_rep boolean;
begin
  begin
    execute 'set local role anon';
    perform public.document_fichier_lisible('A/x.pdf', null, now());
    v_etat := 'accepté';
  exception when others then
    v_etat := sqlstate;
  end;
  execute 'reset role';
  if v_etat <> '42501' then
    raise exception 'ESSAI 3 : anon devait être refusé sur document_fichier_lisible (42501), reçu %', v_etat;
  end if;
  begin
    execute 'set local role anon';
    perform public.documents_stockage_ecriture('A/x.pdf', 'insert');
    v_etat := 'accepté';
  exception when others then
    v_etat := sqlstate;
  end;
  execute 'reset role';
  if v_etat <> '42501' then
    raise exception 'ESSAI 3 : anon devait être refusé sur documents_stockage_ecriture (42501), reçu %', v_etat;
  end if;
  execute 'set local role authenticated';
  v_rep := public.document_fichier_lisible('A/x.pdf', null, now());
  if v_rep is distinct from false then
    raise exception 'ESSAI 3 : sans session, document_fichier_lisible devait répondre false, reçu %', v_rep;
  end if;
  v_rep := public.documents_stockage_ecriture('A/x.pdf', 'insert');
  execute 'reset role';
  if v_rep is distinct from false then
    raise exception 'ESSAI 3 : sans session, documents_stockage_ecriture devait répondre false, reçu %', v_rep;
  end if;
  if has_function_privilege('authenticated', 'public.documents_garde_etablissement()', 'execute')
     or has_function_privilege('anon', 'public.documents_garde_etablissement()', 'execute')
     or has_function_privilege('service_role', 'public.documents_garde_etablissement()', 'execute') then
    raise exception 'ESSAI 3 : documents_garde_etablissement ne doit être exécutable que par postgres';
  end if;
end;
$t$;
\echo essai 3 : anon refusé (42501), authenticated sans session répond false, garde réservée à postgres

-- 4. La garde posée en déclencheur, comme en prod, dans une transaction
-- annulée : sous session, un document ne change pas de maison ; sans
-- session (maintenance), il le peut.
begin;
set local role postgres;
insert into public.etablissements (id, nom) values ('essai-a', 'Essai A'), ('essai-b', 'Essai B');
insert into public.documents (id, etablissement_id, type, nom, storage_path)
values ('essai-doc', 'essai-a', 'file', 'essai.pdf', 'essai-a/essai.pdf');
create trigger trg_documents_garde_etablissement
  after update of etablissement_id on public.documents
  for each row execute function public.documents_garde_etablissement();
do $t$
declare
  v_etat text;
  v_detail text;
begin
  -- auth.uid() de l'image locale ne lit que request.jwt.claim.sub : les deux
  -- formes de la session sont posées.
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  begin
    update public.documents set etablissement_id = 'essai-b' where id = 'essai-doc';
    v_etat := 'accepté';
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
  end;
  if v_etat <> '23514' or v_detail is distinct from 'DOCUMENTS_ETABLISSEMENT_FIXE' then
    raise exception 'ESSAI 4 : changement de maison sous session : refus 23514 attendu, reçu % (%)', v_etat, v_detail;
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  update public.documents set etablissement_id = 'essai-b' where id = 'essai-doc';
  if (select etablissement_id from public.documents where id = 'essai-doc') <> 'essai-b' then
    raise exception 'ESSAI 4 : sans session, le changement devait passer';
  end if;
end;
$t$;
rollback;
\echo essai 4 : garde en déclencheur, refus 23514 DOCUMENTS_ETABLISSEMENT_FIXE sous session, passage sans session

-- 5. Refus nommé quand l'une des trois existe sous un autre corps : rien ne
-- change, ni elle ni les deux autres. Le texte de la migration est celui que
-- jouer.sh a copié dans le conteneur. Joué sous supabase_admin : les tables
-- temporaires de l'essai ne sont lisibles que par lui.
\set m `cat /tmp/essai-migration.sql`
select set_config('essai.migration', :'m', false) \g /dev/null

create function pg_temp.refus(p_sig text, p_etranger text) returns void language plpgsql as $c$
declare
  v_msg text;
  r record;
begin
  execute p_etranger;
  begin
    execute current_setting('essai.migration');
    v_msg := 'aucun refus';
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg not like 'documents_fonctions_versionnees : ' || p_sig || ' existe sous un autre corps%' then
    raise exception 'ESSAI 5 (%) : refus attendu, reçu : %', p_sig, v_msg;
  end if;
  for r in select * from pg_temp.attendu loop
    if r.sig = p_sig then
      if (select replace(p.prosrc, chr(13), '') from pg_proc p where p.oid = r.oid) not like '%essai_etranger%' then
        raise exception 'ESSAI 5 (%) : le corps étranger a été remplacé', p_sig;
      end if;
    elsif md5(replace(pg_get_functiondef(r.oid), chr(13), '')) <> r.definition then
      raise exception 'ESSAI 5 (%) : % a changé alors que la migration a refusé', p_sig, r.sig;
    end if;
  end loop;
end;
$c$;

begin;
select pg_temp.refus('public.document_fichier_lisible(text, text, timestamptz)', $e$
create or replace function public.document_fichier_lisible(p_chemin text, p_proprietaire text, p_cree timestamptz)
returns boolean language plpgsql stable security definer set search_path = ''
as $function$ begin return true; /* essai_etranger */ end; $function$ $e$) \g /dev/null
rollback;
begin;
select pg_temp.refus('public.documents_stockage_ecriture(text, text, text)', $e$
create or replace function public.documents_stockage_ecriture(p_chemin text, p_operation text, p_proprietaire text default null)
returns boolean language plpgsql stable security definer set search_path = ''
as $function$ begin return true; /* essai_etranger */ end; $function$ $e$) \g /dev/null
rollback;
begin;
select pg_temp.refus('public.documents_garde_etablissement()', $e$
create or replace function public.documents_garde_etablissement()
returns trigger language plpgsql set search_path = ''
as $function$ begin return null; /* essai_etranger */ end; $function$ $e$) \g /dev/null
rollback;
select pg_temp.conforme('5') \g /dev/null
\echo essai 5 : refus nommé pour chacune des trois, les deux autres intactes
\echo essai : 6 sur 6
