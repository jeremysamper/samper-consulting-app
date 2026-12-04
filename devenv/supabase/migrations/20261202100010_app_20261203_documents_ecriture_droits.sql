-- =============================================================================
-- P0-B-11 « Document Access Integrity » (03.12.2026) : lire un document ne
-- donne plus le droit de le remplacer, de le déplacer ni de le supprimer.
--
-- CHANGEMENT DE COMPORTEMENT, PAS UNE MIGRATION ADDITIVE. La base devient plus
-- stricte sur l'écriture ; la lecture ne change pas.
--
-- Avant : dans le bucket privé `documents` et la table public.documents, les
-- policies d'écriture ne contrôlaient que la maison (user_can_access_etab) et
-- la visibilité du dossier (document_visible, document_objet_visible). Tout
-- compte actif de la maison qui voyait un fichier pouvait le remplacer, le
-- déplacer ou le supprimer, dans le stockage comme dans la table, quel que
-- soit son rôle ; le dépôt ne regardait même pas la visibilité. Les pièces
-- d'achat (<maison>/achats/<document d'achat>/) suivaient la même règle.
--
-- Après, pour un compte connecté (rôle authenticated) :
--
-- 1. Documents de la maison (table public.documents, et dans le bucket tout
--    chemin dont le deuxième segment n'est pas `achats`) : écrire, renommer,
--    déplacer, régler la visibilité et supprimer demandent, en plus de la
--    maison et de la visibilité, le droit « Modifier » du module Documents :
--    user_peut_gerer('documents', array['consultant', 'patron']), qui lit la
--    case réglée personne par personne (permissions_utilisateurs), puis celle
--    du rôle (permissions), puis ces rôles par défaut. C'est la garde que
--    l'écran Documents applique déjà (canManageModule(role, 'documents')).
--    Une ligne de public.documents ne pointe que vers un fichier de sa maison,
--    hors des pièces d'achat. Un document ne change pas de maison
--    (déclencheur AFTER, 23514 DOCUMENTS_ETABLISSEMENT_FIXE). Dans le bucket,
--    un remplacement (update, upsert) ne vise qu'un fichier suivi par une
--    ligne de public.documents de la même maison : la destination d'un
--    déplacement n'en a jamais, il est donc refusé, dans la maison comme vers
--    une autre (l'écran ne déplace jamais un fichier : il change parent_id).
--
-- 2. Pièces d'achat (<maison>/achats/<id du document d'achat>/<fichier>,
--    quatre segments exactement, sans ligne dans public.documents) : le flux
--    de l'Inventaire est gardé tel quel (ImportDocumentsAchats dépose les
--    pièces AVANT d'enregistrer le document, AchatsPanel les retire APRÈS
--    l'avoir supprimé). Il faut le droit d'ouvrir l'Inventaire, celui de
--    l'écran (user_peut_ouvrir('inventaire', array['consultant', 'patron',
--    'resp_cuisine']), même lecture que la page : case de la personne, puis du
--    rôle, puis ces rôles par défaut). Ensuite :
--      - déposer : seulement pour un document d'achat pas encore enregistré
--        (aucune ligne achats_documents de cet id, dans aucune maison) ; une
--        pièce ne s'ajoute jamais à un document déjà enregistré ;
--      - remplacer ou déplacer : jamais (une pièce est une preuve ; l'écran ne
--        le fait pas) ;
--      - supprimer : droit « Modifier » de l'Inventaire, document de la même
--        maison s'il existe et, s'il est réglé, droit de régler les factures
--        (factures_achat), comme achats_documents_garde_reglement ; quand le
--        document n'existe pas (ou plus), la personne qui a déposé la pièce
--        (storage.objects.owner_id), pour le retour arrière d'un import, ou le
--        droit « Modifier » de l'Inventaire, pour le ménage après la
--        suppression d'un document.
--    Aucun privilège ne vient du préfixe `achats` : hors de cette forme
--    exacte, rien ne s'écrit ; et ce chemin ne sert jamais un document.
--
-- Ne change pas : la lecture (policies documents_select et
-- documents_storage_select, liens signés), les autres buckets, la table
-- achats_documents et la Comptabilité, le rôle de service (Edge Function
-- envoi-documents, lecture seule) qui ignore les policies. Aucune donnée n'est
-- modifiée ni supprimée.
--
-- Liens signés : un lien déjà émis (1 h dans l'application) reste valable
-- jusqu'à son expiration, même si le droit de lire est retiré ensuite ; il
-- n'ouvre que la lecture du fichier qu'il nomme. Un fichier supprimé ne se
-- lit plus par son lien.
--
-- Sécurité : fonctions SECURITY DEFINER pour lire achats_documents et les
-- droits quelle que soit la policy de lecture de l'appelant, search_path
-- vide, références qualifiées ; documents_stockage_ecriture reste exécutable
-- par authenticated (elle est appelée par les policies de storage.objects) et
-- ne renseigne que sur les chemins de ses propres maisons. Les policies
-- permissives d'écriture du bucket et de la table sont remplacées, pas
-- doublées : aucune ancienne policy ne laisse passer la même opération.
--
-- Prérequis de production : écran Documents et Inventaire inchangés (aucune
-- livraison front nécessaire, voir la livraison P0-B-11). Relevé en lecture
-- seule avant application (voir « Relevé » plus bas, et la livraison).
-- Application par Jérémy ou sur son feu vert écrit, hors service.
--
-- Gardes : colonnes, fonctions et policies attendues ; sinon rien n'est fait.
-- Idempotente. Verrou court sur documents et storage.objects, lock_timeout
-- 3 s. Retour arrière : 20261203_documents_ecriture_droits.rollback.sql.
--
-- Rejeu après P0-B-23 (P0-B-22-PRE, 04.12.2026) : 20261204_documents_fichiers_orphelins
-- remplace documents_storage_update et documents_storage_delete écrites plus
-- bas en y ajoutant document_fichier_lisible. Rejouer ce fichier après elle
-- remettrait les versions d'ici et rouvrirait le remplacement et le retrait des
-- fichiers sans ligne valide. La garde refuse donc le rejeu dès que P0-B-23 est
-- installée (55000, DOCUMENTS_REJEU_REFUSE) : rien n'est fait. Sans P0-B-23,
-- le rejeu reste idempotent. Une reconstruction (snapshot puis manifeste) joue
-- ce fichier avant P0-B-23 et n'est pas concernée.
--
-- Indice du refus (P0-B-E3-PRE, décision D6 du 04.12.2026) : l'ordre qui
-- permettrait le rejeu passe par le retour arrière de P0-B-23 et rouvre le
-- défaut des fichiers orphelins. Procédure exceptionnelle : en production,
-- autorisation écrite de Jérémy, créneau hors service et protection de la
-- fenêtre ; un correctif en avant est préféré.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
declare
  v_n int;
begin
  if to_regprocedure('public.document_fichier_lisible(text, text, timestamp with time zone)') is not null
     or exists (
       select 1 from pg_policies p
        where p.schemaname = 'storage' and p.tablename = 'objects'
          and (coalesce(p.qual, '') || coalesce(p.with_check, '')) like '%document_fichier_lisible%')
  then
    raise exception 'documents_ecriture_droits : 20261204_documents_fichiers_orphelins (P0-B-23) est installée ; rejouer P0-B-11 affaiblirait ses policies, rien n''est fait.'
      using errcode = '55000', detail = 'DOCUMENTS_REJEU_REFUSE',
            hint = 'Procédure exceptionnelle : retirer P0-B-23 rouvre temporairement le défaut de confidentialité des fichiers orphelins. Ne jamais effectuer cette opération en production sans autorisation écrite de Jérémy, créneau hors service et mesures de protection empêchant l''exploitation de cette fenêtre. Préférer un correctif en avant. Si elle est décidée, l''ordre est : 20261204_documents_fichiers_orphelins.rollback.sql, puis P0-B-11, puis P0-B-23.';
  end if;

  select count(*) into v_n
    from information_schema.columns c
   where (c.table_schema, c.table_name, c.column_name, c.data_type) in (
       ('public', 'documents', 'id', 'text'),
       ('public', 'documents', 'etablissement_id', 'text'),
       ('public', 'documents', 'parent_id', 'text'),
       ('public', 'documents', 'storage_path', 'text'),
       ('public', 'achats_documents', 'id', 'text'),
       ('public', 'achats_documents', 'etablissement_id', 'text'),
       ('public', 'achats_documents', 'regle_le', 'date'),
       ('storage', 'objects', 'name', 'text'),
       ('storage', 'objects', 'owner_id', 'text'));
  if v_n <> 9 then
    raise exception 'documents_ecriture_droits : colonnes différentes de celles attendues (% sur 9)', v_n;
  end if;

  if to_regprocedure('public.user_can_access_etab(text)') is null
     or to_regprocedure('public.user_peut_gerer(text, text[])') is null
     or to_regprocedure('public.document_visible(text)') is null
     or to_regprocedure('public.document_objet_visible(text)') is null
     or to_regprocedure('public.current_user_role()') is null then
    raise exception 'documents_ecriture_droits : fonction de droits absente';
  end if;

  select count(*) into v_n
    from pg_policies p
   where (p.schemaname = 'public' and p.tablename = 'documents'
          and p.policyname in ('documents_select', 'documents_insert', 'documents_update', 'documents_delete'))
      or (p.schemaname = 'storage' and p.tablename = 'objects'
          and p.policyname in ('documents_storage_select', 'documents_storage_insert', 'documents_storage_update', 'documents_storage_delete'));
  if v_n <> 8 then
    raise exception 'documents_ecriture_droits : policies de documents attendues absentes (% sur 8)', v_n;
  end if;

  if exists (
    select 1 from pg_trigger t
     where t.tgrelid = 'public.documents'::regclass
       and t.tgname = 'trg_documents_garde_etablissement'
       and t.tgfoid is distinct from to_regprocedure('public.documents_garde_etablissement()')
  ) then
    raise exception 'documents_ecriture_droits : trg_documents_garde_etablissement existe déjà sur une autre fonction';
  end if;
end;
$garde$;

-- ── Droit d'ouvrir un module : jumeau de user_peut_gerer pour la page ───────
-- Même lecture que l'écran (getPermissionsForRole) : la case de la personne
-- (permissions_utilisateurs), puis celle du rôle (permissions), puis les rôles
-- par défaut donnés par l'appelant (defaultPermissions de moduleConfig.js).
-- Le consultant ouvre tout ; un compte désactivé ou sans rôle, rien.
create or replace function public.user_peut_ouvrir(p_module text, p_roles_defaut text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with moi as (
    select (select auth.uid())::text as uid, public.current_user_role() as role
  ),
  perso as (
    select pu.perms -> p_module as v
      from public.permissions_utilisateurs pu, moi
     where pu.user_id = moi.uid
  ),
  du_role as (
    select pr.perms -> p_module as v
      from public.permissions pr, moi
     where pr.role_key = moi.role
  )
  select case
    when coalesce((select role from moi), '') = '' then false
    when (select role from moi) = 'consultant' then true
    when jsonb_typeof((select v from perso)) = 'boolean' then (select v from perso)::boolean
    when jsonb_typeof((select v from du_role)) = 'boolean' then (select v from du_role)::boolean
    else (select role from moi) = any (p_roles_defaut)
  end;
$$;

revoke all on function public.user_peut_ouvrir(text, text[]) from public, anon;
grant execute on function public.user_peut_ouvrir(text, text[]) to authenticated, service_role;

-- ── Écriture dans le bucket documents ───────────────────────────────────────
-- p_operation : insert ; update (USING d'un remplacement ou d'un déplacement :
-- l'objet existant) ; destination (WITH CHECK du même ordre : le nouveau nom) ;
-- delete. p_proprietaire : storage.objects.owner_id, pour le seul retour
-- arrière d'une pièce d'achat déposée par l'appelant.
create or replace function public.documents_stockage_ecriture(p_chemin text, p_operation text, p_proprietaire text default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi text := (select auth.uid())::text;
  v_etab text := split_part(p_chemin, '/', 1);
  v_doc text;
  v_doc_etab text;
  v_regle date;
  v_existe boolean;
  v_gere_inventaire boolean;
begin
  if v_moi is null or p_chemin is null or p_operation is null
     or p_operation not in ('insert', 'update', 'destination', 'delete') then
    return false;
  end if;
  if not coalesce(public.user_can_access_etab(v_etab), false) then
    return false;
  end if;

  -- Documents de la maison : droit « Modifier » du module, fichier visible ;
  -- un remplacement ne vise qu'un fichier suivi par une ligne de sa maison.
  if split_part(p_chemin, '/', 2) <> 'achats' then
    return coalesce(public.document_objet_visible(p_chemin), false)
       and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
       and (p_operation <> 'destination'
            or exists (select 1 from public.documents d
                        where d.storage_path = p_chemin
                          and d.type = 'file'
                          and d.etablissement_id = v_etab));
  end if;

  -- Pièces d'achat : <maison>/achats/<document d'achat>/<fichier>, rien d'autre.
  v_doc := split_part(p_chemin, '/', 3);
  if v_doc = '' or split_part(p_chemin, '/', 4) = '' or split_part(p_chemin, '/', 5) <> '' then
    return false;
  end if;
  if not coalesce(public.user_peut_ouvrir('inventaire', array['consultant', 'patron', 'resp_cuisine']), false) then
    return false;
  end if;

  select a.etablissement_id, a.regle_le
    into v_doc_etab, v_regle
    from public.achats_documents a
   where a.id = v_doc;
  v_existe := found;

  if p_operation = 'insert' then
    -- La pièce part avant le document : seulement pour un document à venir.
    return not v_existe;
  end if;
  if p_operation <> 'delete' then
    -- Une pièce ne se remplace ni ne se déplace.
    return false;
  end if;

  v_gere_inventaire := coalesce(public.user_peut_gerer('inventaire', array['consultant', 'patron', 'resp_cuisine']), false);

  if not v_existe then
    -- Retour arrière d'un import par la personne qui a déposé, ou ménage
    -- après la suppression du document.
    return (p_proprietaire is not null and p_proprietaire = v_moi)
        or v_gere_inventaire;
  end if;

  return v_doc_etab = v_etab
     and v_gere_inventaire
     and (v_regle is null
          or coalesce(public.user_peut_gerer('factures_achat', array['consultant', 'patron']), false));
end;
$$;

revoke all on function public.documents_stockage_ecriture(text, text, text) from public, anon;
grant execute on function public.documents_stockage_ecriture(text, text, text) to authenticated, service_role;

-- ── Un document ne change pas de maison ─────────────────────────────────────
-- AFTER : les policies refusent d'abord un compte sans droit ; sans session
-- (rôle de service, maintenance), rien n'est contrôlé.
create or replace function public.documents_garde_etablissement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and new.etablissement_id is distinct from old.etablissement_id then
    raise exception 'Un document ne change pas d''établissement.'
      using errcode = '23514', detail = 'DOCUMENTS_ETABLISSEMENT_FIXE';
  end if;
  return null;
end;
$$;

revoke all on function public.documents_garde_etablissement() from public, anon, authenticated, service_role;

drop trigger if exists trg_documents_garde_etablissement on public.documents;
create trigger trg_documents_garde_etablissement
  after update of etablissement_id on public.documents
  for each row execute function public.documents_garde_etablissement();

-- ── public.documents : écriture réservée au droit « Modifier » ──────────────
drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and (parent_id is null or public.document_visible(parent_id))
    and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
    and (storage_path is null
         or (split_part(storage_path, '/', 1) = etablissement_id
             and split_part(storage_path, '/', 2) <> 'achats'))
  );

drop policy if exists documents_update on public.documents;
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
  );

drop policy if exists documents_delete on public.documents;
create policy documents_delete on public.documents
  for delete to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and public.document_visible(id)
    and coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false)
  );

-- ── storage.objects, bucket documents : la lecture ne change pas ────────────
drop policy if exists documents_storage_insert on storage.objects;
create policy documents_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'insert'));

drop policy if exists documents_storage_update on storage.objects;
create policy documents_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'update'))
  with check (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'destination'));

drop policy if exists documents_storage_delete on storage.objects;
create policy documents_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'delete', owner_id));

-- Relevé, sans rien changer : ce que les nouvelles règles refuseraient de
-- réécrire tel quel.
do $releve$
declare
  v_lignes int;
  v_pieces int;
begin
  select count(*) into v_lignes
    from public.documents d
   where d.storage_path is not null
     and (split_part(d.storage_path, '/', 1) <> d.etablissement_id
          or split_part(d.storage_path, '/', 2) = 'achats');
  select count(*) into v_pieces
    from storage.objects o
   where o.bucket_id = 'documents'
     and split_part(o.name, '/', 2) = 'achats'
     and (split_part(o.name, '/', 3) = '' or split_part(o.name, '/', 4) = '' or split_part(o.name, '/', 5) <> '');
  raise notice 'documents_ecriture_droits : % ligne(s) de documents pointent hors de leur maison ou vers une pièce d''achat ; % objet(s) sous achats/ hors de la forme attendue ; laissés en place.', v_lignes, v_pieces;
end;
$releve$;

commit;
