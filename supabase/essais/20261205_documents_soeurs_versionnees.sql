-- ============================================================================
-- Essai de 20261205_documents_soeurs_versionnees.sql, sur une base jetable
-- sans réseau, jamais sur la prod :
--   cat supabase/essais/stockage_minimal.sql <schema.sql> > <schema-essai.sql>
--   bash supabase/essais/jouer.sh <schema-essai.sql> supabase/essais/20261205_documents_soeurs_versionnees.sql \
--     supabase/migrations/20261205_documents_soeurs_versionnees.sql \
--     supabase/migrations/20261205_documents_soeurs_versionnees.sql \
--     supabase/migrations/20261205_documents_fonctions_versionnees.sql \
--     supabase/migrations/20261205_user_peut_ouvrir_versionnee.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (hors dépôt), sans
-- les objets de ce fichier. Le schéma storage vient de stockage_minimal.sql ;
-- l'essai y pose les policies du stockage de 20261122_lot5_bureau.sql, état
-- d'une base reconstruite depuis main. La migration n'a pas de retour
-- arrière : jouer.sh attend un quatrième fichier, on lui repasse la migration.
-- Vérifié : pose sur une base au niveau de main, conforme à la prod (corps,
-- définitions, droits, table, index, déclencheurs, policies) ; rejeu sans
-- effet (mêmes OID partout) ; déclencheurs de documents en action (retrait
-- noté, rattachement refusé, changement de maison refusé) ; refus nommé d'une
-- policy, d'un déclencheur ou d'une table sous une forme inconnue, sans rien
-- changer.
-- Les empreintes retirent les CR (copie de travail en CRLF).
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;
set search_path = public;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
  if to_regclass('public.documents_fichiers_retires') is not null
     or to_regprocedure('public.documents_garde_fichier()') is not null
     or to_regprocedure('public.documents_noter_retrait()') is not null
     or to_regprocedure('public.hotel_verif_affectation()') is not null then
    raise exception 'ESSAI 0 : la base de départ a déjà un objet de la migration';
  end if;
end;
$f$;

-- Base au niveau de main : les deux versionnements précédents, et les
-- policies du stockage de 20261122_lot5_bureau.sql.
begin;
set local role postgres;
\i :extra1
\i :extra2
create policy documents_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and user_can_access_etab(split_part(name, '/', 1)) and public.document_objet_visible(name));
create policy documents_storage_update on storage.objects for update to authenticated
  using (bucket_id = 'documents' and user_can_access_etab(split_part(name, '/', 1)) and public.document_objet_visible(name));
create policy documents_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and user_can_access_etab(split_part(name, '/', 1)) and public.document_objet_visible(name));
commit;
\echo essai 0 : base au niveau de main, sans les objets de la migration

-- 1. Première application, sous postgres comme en prod.
begin;
set local role postgres;
\i :migration
commit;

create table pg_temp.oids as
  select 'fn:' || p.oid::regprocedure::text as nom, p.oid from pg_proc p
   where p.oid in (to_regprocedure('public.documents_garde_fichier()'), to_regprocedure('public.documents_noter_retrait()'),
                   to_regprocedure('public.hotel_verif_affectation()'))
  union all
  select 'trg:' || tg.tgname, tg.oid from pg_trigger tg
   where tg.tgname in ('trg_documents_garde_etablissement', 'trg_documents_garde_fichier', 'trg_documents_noter_retrait',
                       'trg_chambres_verif_affectation', 'trg_demandes_verif_affectation',
                       'trg_ordres_travail_verif_affectation', 'trg_activites_verif_affectation')
  union all
  select 'pol:' || po.polname, po.oid from pg_policy po
   where po.polname in ('documents_insert', 'documents_update', 'documents_delete', 'documents_select',
                        'documents_storage_select', 'documents_storage_insert', 'documents_storage_update', 'documents_storage_delete')
  union all
  select 'tbl:documents_fichiers_retires', 'public.documents_fichiers_retires'::regclass::oid;

create function pg_temp.conforme(p_etape text) returns void language plpgsql as $c$
declare
  r record;
begin
  if (select count(*) from pg_temp.oids) <> 19 then
    raise exception 'ESSAI % : % objets relevés au lieu de 19', p_etape, (select count(*) from pg_temp.oids);
  end if;
  for r in select * from (values
      ('public.documents_garde_fichier()', '7a38c92bf0a5466fcaae74dee3ba8f19'),
      ('public.documents_noter_retrait()', '57a3b93da3eeeab42f5395da80014eb3'),
      ('public.hotel_verif_affectation()', '2542af9d810306d5f214b592abb27825')
    ) as t(sig, def)
  loop
    if md5(replace(pg_get_functiondef(to_regprocedure(r.sig)), chr(13), '')) <> r.def then
      raise exception 'ESSAI % : % : définition différente de la prod', p_etape, r.sig;
    end if;
    if (select pg_get_userbyid(p.proowner) from pg_proc p where p.oid = to_regprocedure(r.sig)) <> 'postgres' then
      raise exception 'ESSAI % : % : propriétaire différent de la prod', p_etape, r.sig;
    end if;
  end loop;
  -- Policies et droits relus ici, sans s'en remettre au contrôle de la migration.
  for r in select * from (values
      ('documents_insert', '2566d37fec6d0c13a1d2845ecbbc069d'), ('documents_update', '719d85774bebf4f3fbaf097d8749afdf'),
      ('documents_delete', '0d3252ee2d7266d62fa3274a9dd3cf3c'), ('documents_select', 'bb628efd5f822e216f2a08f55c3ec224'),
      ('documents_storage_select', '39baf9cc8a13dc2b73a7c1cdb2999760'), ('documents_storage_insert', 'e93477296f330a35136a910ecf47ce65'),
      ('documents_storage_update', 'e713d85793a107f99039a0f6ca7accaa'), ('documents_storage_delete', '44ef3b8ab656441ff27d81685ebdcad6')
    ) as t(nom, prod)
  loop
    if (select md5(coalesce(p.qual, '') || '|' || coalesce(p.with_check, '')) from pg_policies p
         where p.policyname = r.nom and p.tablename in ('documents', 'objects')) is distinct from r.prod then
      raise exception 'ESSAI % : policy % différente de la prod', p_etape, r.nom;
    end if;
  end loop;
  if (select string_agg(p.proacl::text, ' ' order by p.proname) from pg_proc p
       where p.oid in (to_regprocedure('public.documents_garde_fichier()'), to_regprocedure('public.documents_noter_retrait()'),
                       to_regprocedure('public.hotel_verif_affectation()')))
     <> '{postgres=X/postgres} {postgres=X/postgres} {postgres=X/postgres}'
     or (select c.relacl::text from pg_class c where c.oid = 'public.documents_fichiers_retires'::regclass)
        is distinct from '{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}'
     or (select c.relacl::text from pg_class c where c.oid = 'public.documents_fichiers_retires_id_seq'::regclass)
        is distinct from '{postgres=rwU/postgres,service_role=rwU/postgres}' then
    raise exception 'ESSAI % : droits différents de la prod', p_etape;
  end if;
  if (select count(*) from pg_trigger tg where tg.tgname in ('trg_documents_garde_etablissement', 'trg_documents_garde_fichier',
        'trg_documents_noter_retrait', 'trg_chambres_verif_affectation', 'trg_demandes_verif_affectation',
        'trg_ordres_travail_verif_affectation', 'trg_activites_verif_affectation')) <> 7 then
    raise exception 'ESSAI % : déclencheurs manquants', p_etape;
  end if;
  if (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'public.documents_fichiers_retires'::regclass) <> 'postgres' then
    raise exception 'ESSAI % : propriétaire de la table différent de la prod', p_etape;
  end if;
  if (select seqtypid::regtype::text || ' ' || seqstart || ' ' || seqincrement || ' ' || seqcycle
        from pg_sequence where seqrelid = 'public.documents_fichiers_retires_id_seq'::regclass) <> 'bigint 1 1 false' then
    raise exception 'ESSAI % : séquence différente de la prod', p_etape;
  end if;
  if exists (select 1 from pg_temp.oids o
              where (o.nom like 'fn:%' and not exists (select 1 from pg_proc p where p.oid = o.oid))
                 or (o.nom like 'trg:%' and not exists (select 1 from pg_trigger t where t.oid = o.oid))
                 or (o.nom like 'pol:%' and not exists (select 1 from pg_policy p where p.oid = o.oid))) then
    raise exception 'ESSAI % : un objet a changé d''OID (recréé)', p_etape;
  end if;
end;
$c$;

select pg_temp.conforme('1') \g /dev/null
\echo essai 1 : pose conforme à la prod (contrôle de la migration, définitions, propriétaires, séquence)

-- 2. Rejeu : accepté, sans effet (mêmes OID pour les 19 objets).
begin;
set local role postgres;
\i :migration
commit;
select pg_temp.conforme('2') \g /dev/null
\echo essai 2 : rejeu accepté, aucun objet recréé

-- 3. Les déclencheurs de documents en action, dans une transaction annulée.
begin;
set local role postgres;
insert into public.etablissements (id, nom) values ('essai-a', 'Essai A'), ('essai-b', 'Essai B');
insert into public.documents (id, etablissement_id, type, nom, storage_path)
values ('essai-doc', 'essai-a', 'file', 'essai.pdf', 'essai-a/essai.pdf');
do $t$
declare
  v_etat text;
  v_detail text;
begin
  -- Sans session : rattachement libre, retrait noté au journal.
  delete from public.documents where id = 'essai-doc';
  if not exists (select 1 from public.documents_fichiers_retires
                  where document_id = 'essai-doc' and storage_path = 'essai-a/essai.pdf'
                    and etablissement_id = 'essai-a' and retire_par is null) then
    raise exception 'ESSAI 3 : le retrait n''a pas été noté';
  end if;
  -- Sous session : rattacher un fichier non déposé est refusé.
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  if auth.uid() is null then
    raise exception 'ESSAI 3 : la session simulée n''a pas pris';
  end if;
  begin
    insert into public.documents (id, etablissement_id, type, nom, storage_path)
    values ('essai-doc-2', 'essai-a', 'file', 'autre.pdf', 'essai-a/autre.pdf');
    v_etat := 'accepté';
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
  end;
  if v_etat <> '42501' or v_detail is distinct from 'DOCUMENTS_FICHIER_NON_RATTACHABLE' then
    raise exception 'ESSAI 3 : rattachement d''un fichier non déposé : refus 42501 attendu, reçu % (%)', v_etat, v_detail;
  end if;
  -- Sous session : un document ne change pas de maison.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.documents (id, etablissement_id, type, nom) values ('essai-dossier', 'essai-a', 'folder', 'Dossier');
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  begin
    update public.documents set etablissement_id = 'essai-b' where id = 'essai-dossier';
    v_etat := 'accepté';
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
  end;
  if v_etat <> '23514' or v_detail is distinct from 'DOCUMENTS_ETABLISSEMENT_FIXE' then
    raise exception 'ESSAI 3 : changement de maison : refus 23514 attendu, reçu % (%)', v_etat, v_detail;
  end if;
end;
$t$;
rollback;
\echo essai 3 : retrait noté, rattachement refusé (42501), changement de maison refusé (23514)

-- 4. Refus nommé d'un objet sous une forme inconnue, sans rien changer. Le
-- texte de la migration est celui que jouer.sh a copié dans le conteneur.
\set m `cat /tmp/essai-migration.sql`
select set_config('essai.migration', :'m', false) \g /dev/null

create function pg_temp.refus(p_attendu text, p_etranger text) returns void language plpgsql as $c$
declare
  v_msg text;
begin
  execute p_etranger;
  begin
    execute current_setting('essai.migration');
    v_msg := 'aucun refus';
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg not like p_attendu then
    raise exception 'ESSAI 4 : refus « % » attendu, reçu : %', p_attendu, v_msg;
  end if;
end;
$c$;

begin;
select pg_temp.refus('documents_soeurs_versionnees : policy documents_insert sous une forme inconnue%',
  $e$drop policy documents_insert on public.documents;
     create policy documents_insert on public.documents for insert to authenticated with check (true)$e$) \g /dev/null
do $t$ begin
  if (select with_check from pg_policies where policyname = 'documents_insert') <> 'true' then
    raise exception 'ESSAI 4 : la policy étrangère a été remplacée';
  end if;
end; $t$;
rollback;
begin;
select pg_temp.refus('documents_soeurs_versionnees : déclencheur trg_documents_noter_retrait sous une autre définition%',
  $e$drop trigger trg_documents_noter_retrait on public.documents;
     create trigger trg_documents_noter_retrait after delete on public.documents
       for each row execute function public.documents_noter_retrait()$e$) \g /dev/null
rollback;
begin;
select pg_temp.refus('documents_soeurs_versionnees : documents_fichiers_retires existe sous une autre forme%',
  'alter table public.documents_fichiers_retires add column essai text') \g /dev/null
rollback;
begin;
select pg_temp.refus('documents_soeurs_versionnees : public.hotel_verif_affectation() existe sous un autre corps%',
  $e$create or replace function public.hotel_verif_affectation() returns trigger language plpgsql
     security definer set search_path = '' as $function$ begin return new; end; $function$$e$) \g /dev/null
rollback;
select pg_temp.conforme('4') \g /dev/null
\echo essai 4 : refus nommé (policy, déclencheur, table, fonction), rien de changé
\echo essai : 5 sur 5
