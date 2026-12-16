-- ============================================================================
-- Rattrapage, suite de 20261205_documents_fonctions_versionnees.sql : le reste
-- des objets posés en prod le 05.12.2026 sans fichier dans main entre au dépôt.
--   - fonctions documents_garde_fichier(), documents_noter_retrait(),
--     hotel_verif_affectation() ;
--   - table documents_fichiers_retires (colonnes, défauts, clé, index, RLS,
--     droits, commentaire) ;
--   - déclencheurs trg_documents_garde_etablissement,
--     trg_documents_garde_fichier, trg_documents_noter_retrait (documents) et
--     trg_<table>_verif_affectation (chambres, demandes, ordres_travail,
--     activites) ;
--   - policies documents_insert, documents_update, documents_delete
--     (public.documents) et documents_storage_select, _insert, _update,
--     _delete (storage.objects), dans leurs versions de prod.
-- documents_select n'est pas touchée : la prod a celle de main.
--
-- Écrit le 16.12.2026, daté du 05.12.2026, et nommé pour passer après
-- 20261205_documents_fonctions_versionnees.sql, dont il appelle les trois
-- fonctions (policies du stockage, déclencheur de documents).
--
-- Origine : couche RH (Samper Human Intelligence), branches hi-integration et
-- hi-b1qa, jamais fusionnées. Posés en prod par execute_sql le 05.12.2026,
-- lignes d'historique sans instructions :
--   - 20261203_hotel_affectation_garde.sql (P0-B-02, B-02B), 20261205021729 ;
--   - 20261203_documents_ecriture_droits.sql (P0-B-11), 20261205022003 ;
--   - 20261204_documents_fichiers_orphelins.sql (P0-B-23), 20261205022347.
-- Les reprises de 20261205c et 20261205e n'ont jamais été posées.
--
-- État de prod relu en lecture seule le 16.12.2026 (17 h 27 et 20 h 45,
-- Zurich). Empreintes des corps, md5 de prosrc sans CR (égal au md5 du texte
-- entre délimiteurs dollar des fichiers d'origine, lus en LF) :
--   documents_garde_fichier   12a2138a95431d1fadc5e7f637f038c5
--   documents_noter_retrait   f58c2f505097394abc4e0e151bcbf004
--   hotel_verif_affectation   03e0f1cd8c700ae2608dfb9d9c970e21
-- Policies : md5(coalesce(qual, '') || '|' || coalesce(with_check, '')) de
-- pg_policies, lu sous un search_path où public est visible. Déclencheurs :
-- texte de pg_get_triggerdef, même search_path.
--
-- Effet en prod : aucun. Chaque objet déjà conforme est laissé en place : les
-- fonctions sont remplacées par elles-mêmes (mêmes OID), la table, l'index et
-- les droits ne bougent pas, aucun déclencheur ni aucune policy n'est recréé.
-- Rejouable.
-- Sur une base reconstruite depuis main : crée la table, les fonctions et les
-- déclencheurs, et remplace les policies de documents et du stockage de
-- 20261122_lot5_bureau.sql par celles de la prod (plus strictes : droit
-- « Modifier » de Documents pour écrire, fichier suivi par une ligne valide
-- pour lire). documents_storage_insert, qu'aucun fichier de main ne crée,
-- est créée.
-- Prérequis : 20261205_documents_fonctions_versionnees.sql (contrôlé par la
-- garde), les tables documents, chambres,
-- demandes, ordres_travail, activites, profiles (actif, etablissement_ids),
-- storage.objects (owner_id, created_at), les fonctions user_can_access_etab,
-- user_peut_gerer, document_visible, document_objet_visible.
-- À l'exécution seulement (corps plpgsql) : user_peut_ouvrir(text, text[])
-- (20261205_user_peut_ouvrir_versionnee.sql, rangé après ce fichier).
--
-- Garde : refus nommé, avant tout changement, si un objet existe sous une
-- autre forme que celle de la prod. Pour les policies, deux formes de plus
-- sont admises : l'absence, et la version de 20261122_lot5_bureau.sql (celle
-- d'une base reconstruite depuis main). Une migration plus récente qui en
-- change un ne peut donc pas être défaite par un rejeu de celui-ci.
--
-- ROLLBACK : aucun en prod, rien ne change. Ne JAMAIS supprimer ces objets :
-- la lecture et l'écriture du bucket documents et les affectations hôtelières
-- en dépendent.
-- Essai : supabase/essais/20261205_documents_soeurs_versionnees.sql (base
-- jetable, jamais la prod).
-- ============================================================================

-- ── Garde ───────────────────────────────────────────────────────────────────
do $garde$
declare
  r record;
  v text;
begin
  perform set_config('search_path', 'public', true);

  -- Prérequis.
  if to_regprocedure('public.document_fichier_lisible(text, text, timestamptz)') is null
     or to_regprocedure('public.documents_stockage_ecriture(text, text, text)') is null
     or to_regprocedure('public.documents_garde_etablissement()') is null
     or to_regprocedure('public.user_can_access_etab(text)') is null
     or to_regprocedure('public.user_peut_gerer(text, text[])') is null
     or to_regprocedure('public.document_visible(text)') is null
     or to_regprocedure('public.document_objet_visible(text)') is null then
    raise exception 'documents_soeurs_versionnees : fonction prérequise absente (20261205_documents_fonctions_versionnees.sql ou plus ancien)';
  end if;
  for r in select * from (values
      ('public', 'chambres', 'attribuee_a'), ('public', 'demandes', 'assignee_a'),
      ('public', 'ordres_travail', 'assigne_a'), ('public', 'activites', 'responsable'),
      ('public', 'documents', 'storage_path'), ('public', 'profiles', 'actif'),
      ('storage', 'objects', 'owner_id'), ('storage', 'objects', 'created_at')
    ) as t(sch, tbl, col)
  loop
    if not exists (select 1 from information_schema.columns c
                    where c.table_schema = r.sch and c.table_name = r.tbl and c.column_name = r.col) then
      raise exception 'documents_soeurs_versionnees : colonne prérequise absente : %.%.%', r.sch, r.tbl, r.col;
    end if;
  end loop;

  -- Fonctions : absentes, ou sous le corps de la prod.
  for r in select * from (values
      ('public.documents_garde_fichier()', '12a2138a95431d1fadc5e7f637f038c5'),
      ('public.documents_noter_retrait()', 'f58c2f505097394abc4e0e151bcbf004'),
      ('public.hotel_verif_affectation()', '03e0f1cd8c700ae2608dfb9d9c970e21')
    ) as t(sig, attendu)
  loop
    select md5(replace(p.prosrc, chr(13), '')) into v
      from pg_proc p where p.oid = to_regprocedure(r.sig);
    if v is not null and v <> r.attendu then
      raise exception 'documents_soeurs_versionnees : % existe sous un autre corps (md5 %), rien n''est fait', r.sig, v;
    end if;
  end loop;

  -- Table : absente, ou de la forme de la prod.
  if to_regclass('public.documents_fichiers_retires') is not null then
    select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text
                      || ':' || a.attidentity::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''),
                      ',' order by a.attnum)
      into v
      from pg_attribute a
      left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = 'public.documents_fichiers_retires'::regclass and a.attnum > 0 and not a.attisdropped;
    if v is distinct from 'id:bigint:true:a:,storage_path:text:true::,etablissement_id:text:true::,document_id:text:true::,retire_par:text:false::,retire_le:timestamp with time zone:true::now()' then
      raise exception 'documents_soeurs_versionnees : documents_fichiers_retires existe sous une autre forme (%), rien n''est fait', v;
    end if;
    if (select string_agg(pg_get_constraintdef(c.oid), ';' order by c.conname)
          from pg_constraint c where c.conrelid = 'public.documents_fichiers_retires'::regclass) is distinct from 'PRIMARY KEY (id)' then
      raise exception 'documents_soeurs_versionnees : contraintes de documents_fichiers_retires différentes de la prod, rien n''est fait';
    end if;
  end if;

  -- Déclencheurs : absents, ou sous la définition de la prod.
  for r in select * from (values
      ('public.documents', 'trg_documents_garde_etablissement', 'CREATE TRIGGER trg_documents_garde_etablissement AFTER UPDATE OF etablissement_id ON public.documents FOR EACH ROW EXECUTE FUNCTION documents_garde_etablissement()'),
      ('public.documents', 'trg_documents_garde_fichier', 'CREATE TRIGGER trg_documents_garde_fichier BEFORE INSERT OR UPDATE OF storage_path ON public.documents FOR EACH ROW EXECUTE FUNCTION documents_garde_fichier()'),
      ('public.documents', 'trg_documents_noter_retrait', 'CREATE TRIGGER trg_documents_noter_retrait AFTER DELETE ON public.documents FOR EACH ROW WHEN (((old.type = ''file''::text) AND (old.storage_path IS NOT NULL))) EXECUTE FUNCTION documents_noter_retrait()'),
      ('public.chambres', 'trg_chambres_verif_affectation', 'CREATE TRIGGER trg_chambres_verif_affectation AFTER INSERT OR UPDATE OF attribuee_a ON public.chambres FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.demandes', 'trg_demandes_verif_affectation', 'CREATE TRIGGER trg_demandes_verif_affectation AFTER INSERT OR UPDATE OF assignee_a ON public.demandes FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.ordres_travail', 'trg_ordres_travail_verif_affectation', 'CREATE TRIGGER trg_ordres_travail_verif_affectation AFTER INSERT OR UPDATE OF assigne_a ON public.ordres_travail FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.activites', 'trg_activites_verif_affectation', 'CREATE TRIGGER trg_activites_verif_affectation AFTER INSERT OR UPDATE OF responsable ON public.activites FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()')
    ) as t(tbl, nom, def)
  loop
    select pg_get_triggerdef(tg.oid) into v
      from pg_trigger tg where tg.tgrelid = r.tbl::regclass and tg.tgname = r.nom;
    if v is not null and v <> r.def then
      raise exception 'documents_soeurs_versionnees : déclencheur % sous une autre définition (%), rien n''est fait', r.nom, v;
    end if;
  end loop;

  -- Policies : absentes, version de 20261122_lot5_bureau.sql, ou version de
  -- la prod (avec la même commande, le même rôle, permissive).
  for r in select * from (values
      ('public', 'documents', 'documents_insert', 'INSERT', '2566d37fec6d0c13a1d2845ecbbc069d', '2b210a13f41d1dff587d93022984727e'),
      ('public', 'documents', 'documents_update', 'UPDATE', '719d85774bebf4f3fbaf097d8749afdf', '7ff29ff029b0fb2c3bfc5c6b589463d5'),
      ('public', 'documents', 'documents_delete', 'DELETE', '0d3252ee2d7266d62fa3274a9dd3cf3c', 'bb628efd5f822e216f2a08f55c3ec224'),
      ('storage', 'objects', 'documents_storage_select', 'SELECT', '39baf9cc8a13dc2b73a7c1cdb2999760', '3b5cc1ffb022443027b306fe6ad98fc0'),
      ('storage', 'objects', 'documents_storage_insert', 'INSERT', 'e93477296f330a35136a910ecf47ce65', null),
      ('storage', 'objects', 'documents_storage_update', 'UPDATE', 'e713d85793a107f99039a0f6ca7accaa', '3b5cc1ffb022443027b306fe6ad98fc0'),
      ('storage', 'objects', 'documents_storage_delete', 'DELETE', '44ef3b8ab656441ff27d81685ebdcad6', '3b5cc1ffb022443027b306fe6ad98fc0')
    ) as t(sch, tbl, nom, cmd, prod, ancien)
  loop
    select md5(coalesce(p.qual, '') || '|' || coalesce(p.with_check, '')) into v
      from pg_policies p where p.schemaname = r.sch and p.tablename = r.tbl and p.policyname = r.nom;
    if v is null then
      continue;
    end if;
    if v = r.prod then
      if not exists (select 1 from pg_policies p
                      where p.schemaname = r.sch and p.tablename = r.tbl and p.policyname = r.nom
                        and p.cmd = r.cmd and p.roles = array['authenticated']::name[] and p.permissive = 'PERMISSIVE') then
        raise exception 'documents_soeurs_versionnees : policy % : commande, rôle ou mode différents de la prod, rien n''est fait', r.nom;
      end if;
    elsif v is distinct from r.ancien then
      raise exception 'documents_soeurs_versionnees : policy % sous une forme inconnue (md5 %), rien n''est fait', r.nom, v;
    end if;
  end loop;
end;
$garde$;

-- ── Journal des fichiers dont la ligne a été supprimée (P0-B-23) ────────────
create table if not exists public.documents_fichiers_retires (
  id bigint generated always as identity primary key,
  storage_path text not null,
  etablissement_id text not null,
  document_id text not null,
  retire_par text,
  retire_le timestamptz not null default now()
);

do $commentaire$
begin
  if obj_description('public.documents_fichiers_retires'::regclass, 'pg_class') is distinct from
     'P0-B-23 : un enregistrement par ligne de fichier supprimée de public.documents (chemin, maison, document, auteur, date). Sert à la suppression en cours (la personne qui a supprimé la ligne retire le fichier pendant une heure) et à l''inventaire des fichiers orphelins. Aucun droit pour anon ni authenticated.' then
    comment on table public.documents_fichiers_retires is
      'P0-B-23 : un enregistrement par ligne de fichier supprimée de public.documents (chemin, maison, document, auteur, date). Sert à la suppression en cours (la personne qui a supprimé la ligne retire le fichier pendant une heure) et à l''inventaire des fichiers orphelins. Aucun droit pour anon ni authenticated.';
  end if;
end;
$commentaire$;

create index if not exists documents_fichiers_retires_chemin_idx
  on public.documents_fichiers_retires (storage_path, retire_le desc);

alter table public.documents_fichiers_retires enable row level security;
revoke all on table public.documents_fichiers_retires from public, anon, authenticated;
revoke all on sequence public.documents_fichiers_retires_id_seq from public, anon, authenticated;

-- ── Fonctions ───────────────────────────────────────────────────────────────
-- Déclencheur AFTER DELETE de documents : note le chemin d'un fichier dont la
-- ligne est supprimée (P0-B-23).
create or replace function public.documents_noter_retrait()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.documents_fichiers_retires (storage_path, etablissement_id, document_id, retire_par)
  values (old.storage_path, old.etablissement_id, old.id, (select auth.uid())::text);
  return null;
end;
$function$;

-- Rattachement d'une ligne à un fichier (P0-B-23), déclencheur BEFORE : refus
-- clair avant les policies. Sans session (rôle de service, maintenance), rien
-- n'est contrôlé, comme les autres gardes de documents.
create or replace function public.documents_garde_fichier()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_moi text := (select auth.uid())::text;
begin
  if v_moi is null or new.storage_path is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.storage_path is not distinct from old.storage_path then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('documents_garde_fichier:' || new.storage_path, 0));
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = 'documents'
                    and o.name = new.storage_path
                    and o.owner_id = v_moi
                    and o.created_at > now() - interval '1 hour')
     or exists (select 1 from public.documents d
                 where d.storage_path = new.storage_path
                   and d.id is distinct from new.id) then
    raise exception 'Ce fichier ne peut pas être rattaché à un document : seul un fichier que vous venez de déposer, sans autre document, peut l''être.'
      using errcode = '42501', detail = 'DOCUMENTS_FICHIER_NON_RATTACHABLE';
  end if;
  return new;
end;
$function$;

-- Affectations hôtelières (P0-B-02, B-02B) : une personne active de la maison.
create or replace function public.hotel_verif_affectation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_personne text;
  v_avant text;
  v_code text;
  v_actif boolean;
  v_etabs text[];
begin
  -- Une branche par table : la colonne d'affectation et son code.
  if tg_table_name = 'chambres' then
    v_personne := new.attribuee_a;
    v_code := 'CHAMBRE_ATTRIBUTION';
    if tg_op = 'UPDATE' then v_avant := old.attribuee_a; end if;
  elsif tg_table_name = 'demandes' then
    v_personne := new.assignee_a;
    v_code := 'DEMANDE_ASSIGNATION';
    if tg_op = 'UPDATE' then v_avant := old.assignee_a; end if;
  elsif tg_table_name = 'ordres_travail' then
    v_personne := new.assigne_a;
    v_code := 'ORDRE_ASSIGNATION';
    if tg_op = 'UPDATE' then v_avant := old.assigne_a; end if;
  elsif tg_table_name = 'activites' then
    v_personne := new.responsable;
    v_code := 'ACTIVITE_RESPONSABLE';
    if tg_op = 'UPDATE' then v_avant := old.responsable; end if;
  else
    raise exception 'hotel_verif_affectation : table % non prévue', tg_table_name using errcode = '39P01';
  end if;

  -- Vide, ou personne inchangée : rien à contrôler.
  if v_personne is null or (tg_op = 'UPDATE' and v_personne is not distinct from v_avant) then
    return new;
  end if;

  -- Par l'API, les policies ont déjà refusé un compte sans accès à la maison.
  -- Dans une fonction SECURITY DEFINER, elles ne s'appliquent pas : un compte
  -- connecté sans accès reçoit le même refus quelle que soit la personne
  -- visée (rien n'est dit d'une autre maison).
  if (select auth.uid()) is not null and not public.user_can_access_etab(new.etablissement_id) then
    raise exception '%_ETABLISSEMENT_NON_AUTORISE: vous n''avez pas accès à cet établissement', v_code
      using errcode = '42501';
  end if;

  select p.actif, p.etablissement_ids
    into v_actif, v_etabs
    from public.profiles p
   where p.id = v_personne;

  if not found or not (new.etablissement_id = any (coalesce(v_etabs, '{}'::text[]))) then
    raise exception '%_HORS_ETABLISSEMENT: la personne n''appartient pas à cet établissement', v_code
      using errcode = '23503';
  end if;

  if v_actif is false then
    raise exception '%_COMPTE_DESACTIVE: ce compte est désactivé, il ne reçoit plus de nouvelle affectation', v_code
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

do $commentaire$
begin
  if obj_description('public.hotel_verif_affectation()'::regprocedure, 'pg_proc') is distinct from
     'P0-B-02 (B-02B) : chambres.attribuee_a, demandes.assignee_a, ordres_travail.assigne_a et activites.responsable ne reçoivent qu''une personne active de la maison, à l''ajout et au changement ; vide permis, personne inchangée non contrôlée.' then
    comment on function public.hotel_verif_affectation() is
      'P0-B-02 (B-02B) : chambres.attribuee_a, demandes.assignee_a, ordres_travail.assigne_a et activites.responsable ne reçoivent qu''une personne active de la maison, à l''ajout et au changement ; vide permis, personne inchangée non contrôlée.';
  end if;
end;
$commentaire$;

-- Droits : ceux de la prod, EXECUTE pour postgres seul (fonctions de
-- déclencheur, jamais appelées par l'API).
revoke all on function public.documents_noter_retrait() from public, anon, authenticated, service_role;
revoke all on function public.documents_garde_fichier() from public, anon, authenticated, service_role;
revoke all on function public.hotel_verif_affectation() from public, anon, authenticated, service_role;

-- ── Déclencheurs : créés seulement s'ils manquent ───────────────────────────
do $declencheurs$
declare
  r record;
begin
  perform set_config('search_path', 'public', true);
  for r in select * from (values
      ('public.documents', 'trg_documents_garde_etablissement', 'CREATE TRIGGER trg_documents_garde_etablissement AFTER UPDATE OF etablissement_id ON public.documents FOR EACH ROW EXECUTE FUNCTION documents_garde_etablissement()'),
      ('public.documents', 'trg_documents_garde_fichier', 'CREATE TRIGGER trg_documents_garde_fichier BEFORE INSERT OR UPDATE OF storage_path ON public.documents FOR EACH ROW EXECUTE FUNCTION documents_garde_fichier()'),
      ('public.documents', 'trg_documents_noter_retrait', 'CREATE TRIGGER trg_documents_noter_retrait AFTER DELETE ON public.documents FOR EACH ROW WHEN (((old.type = ''file''::text) AND (old.storage_path IS NOT NULL))) EXECUTE FUNCTION documents_noter_retrait()'),
      ('public.chambres', 'trg_chambres_verif_affectation', 'CREATE TRIGGER trg_chambres_verif_affectation AFTER INSERT OR UPDATE OF attribuee_a ON public.chambres FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.demandes', 'trg_demandes_verif_affectation', 'CREATE TRIGGER trg_demandes_verif_affectation AFTER INSERT OR UPDATE OF assignee_a ON public.demandes FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.ordres_travail', 'trg_ordres_travail_verif_affectation', 'CREATE TRIGGER trg_ordres_travail_verif_affectation AFTER INSERT OR UPDATE OF assigne_a ON public.ordres_travail FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.activites', 'trg_activites_verif_affectation', 'CREATE TRIGGER trg_activites_verif_affectation AFTER INSERT OR UPDATE OF responsable ON public.activites FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()')
    ) as t(tbl, nom, def)
  loop
    if not exists (select 1 from pg_trigger tg where tg.tgrelid = r.tbl::regclass and tg.tgname = r.nom) then
      execute r.def;
    end if;
  end loop;
end;
$declencheurs$;

-- ── Policies : posées seulement si elles diffèrent de la prod ──────────────
-- Textes de 20261203_documents_ecriture_droits.sql (documents_insert, _update,
-- _delete, documents_storage_insert) et de
-- 20261204_documents_fichiers_orphelins.sql (documents_storage_select,
-- _update, _delete).
do $policies$
declare
  r record;
  v text;
begin
  perform set_config('search_path', 'public', true);
  for r in select * from (values
      ('public', 'documents', 'documents_insert', '2566d37fec6d0c13a1d2845ecbbc069d', $p$
create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and (parent_id is null or public.document_visible(parent_id))
    and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
    and (storage_path is null
         or (split_part(storage_path, '/', 1) = etablissement_id
             and split_part(storage_path, '/', 2) <> 'achats'))
  )$p$),
      ('public', 'documents', 'documents_update', '719d85774bebf4f3fbaf097d8749afdf', $p$
create policy documents_update on public.documents
  for update to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and public.document_visible(id)
    and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
  )
  with check (
    public.user_can_access_etab(etablissement_id)
    and (parent_id is null or public.document_visible(parent_id))
    and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
    and (storage_path is null
         or (split_part(storage_path, '/', 1) = etablissement_id
             and split_part(storage_path, '/', 2) <> 'achats'))
  )$p$),
      ('public', 'documents', 'documents_delete', '0d3252ee2d7266d62fa3274a9dd3cf3c', $p$
create policy documents_delete on public.documents
  for delete to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and public.document_visible(id)
    and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
  )$p$),
      ('storage', 'objects', 'documents_storage_select', '39baf9cc8a13dc2b73a7c1cdb2999760', $p$
create policy documents_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'documents'
    and public.document_fichier_lisible(name, owner_id, created_at))$p$),
      ('storage', 'objects', 'documents_storage_insert', 'e93477296f330a35136a910ecf47ce65', $p$
create policy documents_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'insert'))$p$),
      ('storage', 'objects', 'documents_storage_update', 'e713d85793a107f99039a0f6ca7accaa', $p$
create policy documents_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'update')
    and public.document_fichier_lisible(name, owner_id, created_at))
  with check (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'destination'))$p$),
      ('storage', 'objects', 'documents_storage_delete', '44ef3b8ab656441ff27d81685ebdcad6', $p$
create policy documents_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'delete', owner_id)
    and public.document_fichier_lisible(name, owner_id, created_at))$p$)
    ) as t(sch, tbl, nom, prod, ddl)
  loop
    select md5(coalesce(p.qual, '') || '|' || coalesce(p.with_check, '')) into v
      from pg_policies p where p.schemaname = r.sch and p.tablename = r.tbl and p.policyname = r.nom;
    if v is distinct from r.prod then
      execute format('drop policy if exists %I on %I.%I', r.nom, r.sch, r.tbl);
      execute r.ddl;
    end if;
  end loop;
end;
$policies$;

-- ── Contrôle : tout est conforme à la prod ──────────────────────────────────
do $controle$
declare
  r record;
  v text;
begin
  perform set_config('search_path', 'public', true);

  for r in select * from (values
      ('public.documents_garde_fichier()', '12a2138a95431d1fadc5e7f637f038c5'),
      ('public.documents_noter_retrait()', 'f58c2f505097394abc4e0e151bcbf004'),
      ('public.hotel_verif_affectation()', '03e0f1cd8c700ae2608dfb9d9c970e21')
    ) as t(sig, attendu)
  loop
    if not exists (select 1 from pg_proc p
                    where p.oid = to_regprocedure(r.sig)
                      and md5(replace(p.prosrc, chr(13), '')) = r.attendu
                      and p.prosecdef and p.provolatile = 'v'
                      and p.proconfig = array['search_path=""']
                      and p.proacl::text = '{postgres=X/postgres}') then
      raise exception 'documents_soeurs_versionnees : % : corps, attributs ou droits différents de la prod', r.sig;
    end if;
  end loop;
  if md5(obj_description('public.hotel_verif_affectation()'::regprocedure, 'pg_proc')) is distinct from 'e554c576f39e1bf71658a5abd8bb62f5' then
    raise exception 'documents_soeurs_versionnees : commentaire de hotel_verif_affectation différent de la prod';
  end if;

  select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text
                    || ':' || a.attidentity::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''),
                    ',' order by a.attnum)
    into v
    from pg_attribute a
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where a.attrelid = 'public.documents_fichiers_retires'::regclass and a.attnum > 0 and not a.attisdropped;
  if v is distinct from 'id:bigint:true:a:,storage_path:text:true::,etablissement_id:text:true::,document_id:text:true::,retire_par:text:false::,retire_le:timestamp with time zone:true::now()' then
    raise exception 'documents_soeurs_versionnees : forme de documents_fichiers_retires différente de la prod (%)', v;
  end if;
  if not exists (select 1 from pg_class c
                  where c.oid = 'public.documents_fichiers_retires'::regclass
                    and c.relrowsecurity and not c.relforcerowsecurity
                    and c.relacl::text = '{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}')
     or (select c.relacl::text from pg_class c where c.oid = 'public.documents_fichiers_retires_id_seq'::regclass)
        is distinct from '{postgres=rwU/postgres,service_role=rwU/postgres}'
     or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'documents_fichiers_retires') then
    raise exception 'documents_soeurs_versionnees : RLS, policies ou droits de documents_fichiers_retires différents de la prod';
  end if;
  if (select string_agg(pg_get_indexdef(i.indexrelid), ';' order by i.indexrelid::regclass::text)
        from pg_index i where i.indrelid = 'public.documents_fichiers_retires'::regclass)
     is distinct from 'CREATE INDEX documents_fichiers_retires_chemin_idx ON public.documents_fichiers_retires USING btree (storage_path, retire_le DESC);CREATE UNIQUE INDEX documents_fichiers_retires_pkey ON public.documents_fichiers_retires USING btree (id)' then
    raise exception 'documents_soeurs_versionnees : index de documents_fichiers_retires différents de la prod';
  end if;
  if md5(obj_description('public.documents_fichiers_retires'::regclass, 'pg_class')) is distinct from '62505cb3b343d21c885a7d1959430102' then
    raise exception 'documents_soeurs_versionnees : commentaire de documents_fichiers_retires différent de la prod';
  end if;

  for r in select * from (values
      ('public.documents', 'trg_documents_garde_etablissement', 'CREATE TRIGGER trg_documents_garde_etablissement AFTER UPDATE OF etablissement_id ON public.documents FOR EACH ROW EXECUTE FUNCTION documents_garde_etablissement()'),
      ('public.documents', 'trg_documents_garde_fichier', 'CREATE TRIGGER trg_documents_garde_fichier BEFORE INSERT OR UPDATE OF storage_path ON public.documents FOR EACH ROW EXECUTE FUNCTION documents_garde_fichier()'),
      ('public.documents', 'trg_documents_noter_retrait', 'CREATE TRIGGER trg_documents_noter_retrait AFTER DELETE ON public.documents FOR EACH ROW WHEN (((old.type = ''file''::text) AND (old.storage_path IS NOT NULL))) EXECUTE FUNCTION documents_noter_retrait()'),
      ('public.chambres', 'trg_chambres_verif_affectation', 'CREATE TRIGGER trg_chambres_verif_affectation AFTER INSERT OR UPDATE OF attribuee_a ON public.chambres FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.demandes', 'trg_demandes_verif_affectation', 'CREATE TRIGGER trg_demandes_verif_affectation AFTER INSERT OR UPDATE OF assignee_a ON public.demandes FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.ordres_travail', 'trg_ordres_travail_verif_affectation', 'CREATE TRIGGER trg_ordres_travail_verif_affectation AFTER INSERT OR UPDATE OF assigne_a ON public.ordres_travail FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()'),
      ('public.activites', 'trg_activites_verif_affectation', 'CREATE TRIGGER trg_activites_verif_affectation AFTER INSERT OR UPDATE OF responsable ON public.activites FOR EACH ROW EXECUTE FUNCTION hotel_verif_affectation()')
    ) as t(tbl, nom, def)
  loop
    if not exists (select 1 from pg_trigger tg
                    where tg.tgrelid = r.tbl::regclass and tg.tgname = r.nom
                      and pg_get_triggerdef(tg.oid) = r.def and tg.tgenabled = 'O') then
      raise exception 'documents_soeurs_versionnees : déclencheur % absent ou différent de la prod', r.nom;
    end if;
  end loop;

  for r in select * from (values
      ('public', 'documents', 'documents_insert', 'INSERT', '2566d37fec6d0c13a1d2845ecbbc069d'),
      ('public', 'documents', 'documents_update', 'UPDATE', '719d85774bebf4f3fbaf097d8749afdf'),
      ('public', 'documents', 'documents_delete', 'DELETE', '0d3252ee2d7266d62fa3274a9dd3cf3c'),
      ('public', 'documents', 'documents_select', 'SELECT', 'bb628efd5f822e216f2a08f55c3ec224'),
      ('storage', 'objects', 'documents_storage_select', 'SELECT', '39baf9cc8a13dc2b73a7c1cdb2999760'),
      ('storage', 'objects', 'documents_storage_insert', 'INSERT', 'e93477296f330a35136a910ecf47ce65'),
      ('storage', 'objects', 'documents_storage_update', 'UPDATE', 'e713d85793a107f99039a0f6ca7accaa'),
      ('storage', 'objects', 'documents_storage_delete', 'DELETE', '44ef3b8ab656441ff27d81685ebdcad6')
    ) as t(sch, tbl, nom, cmd, prod)
  loop
    if not exists (select 1 from pg_policies p
                    where p.schemaname = r.sch and p.tablename = r.tbl and p.policyname = r.nom
                      and md5(coalesce(p.qual, '') || '|' || coalesce(p.with_check, '')) = r.prod
                      and p.cmd = r.cmd and p.roles = array['authenticated']::name[] and p.permissive = 'PERMISSIVE') then
      raise exception 'documents_soeurs_versionnees : policy % absente ou différente de la prod', r.nom;
    end if;
  end loop;
end;
$controle$;

-- Vérification après la pose (lecture seule, sous un search_path où public est
-- visible) : rejouer les requêtes du bloc $controle$ en select ; attendus :
-- trois corps ci-dessus, droits {postgres=X/postgres} ; table et séquence
-- {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres} et
-- {postgres=rwU/postgres,service_role=rwU/postgres}, RLS active sans policy ;
-- sept déclencheurs et huit policies aux empreintes ci-dessus.
