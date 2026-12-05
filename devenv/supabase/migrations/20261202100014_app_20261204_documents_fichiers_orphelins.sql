-- =============================================================================
-- P0-B-23 « Document Confidentiality & Lifecycle » (04.12.2026) : un fichier
-- du bucket `documents` sans ligne valide de public.documents n'est plus lisible
-- par la lecture ordinaire. Une métadonnée absente ou invalide n'élargit jamais
-- l'accès à un fichier.
--
-- CHANGEMENT DE COMPORTEMENT, PAS UNE MIGRATION ADDITIVE. Plus strict pour les
-- seuls fichiers non suivis ; aucun effet sur un fichier suivi par une ligne
-- valide, ni sur les pièces d'achat.
--
-- Avant (P0-B-11) : documents_storage_select ouvrait un fichier à toute la
-- maison dès qu'aucune ligne cachée ne le suivait (document_objet_visible). Un
-- fichier dont la ligne avait disparu (deleteDocument supprime la ligne puis le
-- fichier ; si la seconde requête échoue, le fichier reste) redevenait lisible,
-- listable et signable par toute la maison, même rangé dans un dossier
-- réservé. Une ligne pouvait aussi se rattacher à n'importe quel fichier de la
-- maison (insert ou réécriture de storage_path), orphelin ou déjà suivi.
--
-- Après, pour un compte connecté (rôle authenticated), dans le bucket
-- `documents`, hors pièces d'achat (deuxième segment `achats` : règle de
-- P0-B-11 inchangée, P0-B-24 non anticipé) :
--
-- 1. Fichier suivi : au moins une ligne de public.documents porte son chemin ;
--    toutes ces lignes sont des fichiers de la maison du chemin et toutes sont
--    visibles (document_visible). Lecture, liste et lien signé comme avant.
--    Une ligne cachée, d'une autre maison ou d'un autre type ferme le fichier.
-- 2. Fichier sans ligne : fermé. Deux exceptions, pour la seule personne qui
--    fait l'opération, avec le droit « Modifier » de Documents, pendant une
--    heure :
--      - dépôt en cours : elle a déposé l'objet (storage.objects.owner_id) il
--        y a moins d'une heure ; elle enregistre sa ligne ou retire son
--        fichier (compensation d'uploadFile) ;
--      - suppression en cours : elle vient de supprimer la ligne qui le
--        suivait (journal documents_fichiers_retires, écrit par un déclencheur
--        AFTER DELETE, cascades des dossiers comprises) ; elle retire le
--        fichier (deleteDocument supprime la ligne avant le fichier).
--    Passé ce délai, aucun compte ordinaire ne lit ni ne retire le fichier,
--    pas même un gestionnaire : son ancienne confidentialité n'est plus
--    connue. Le ménage passe par la maintenance (rôle de service).
-- 3. Rattachement : une ligne ne prend un chemin (insert, ou changement de
--    storage_path) que vers un dépôt en cours de la même personne, sans autre
--    ligne (déclencheur BEFORE, 42501 DOCUMENTS_FICHIER_NON_RATTACHABLE ;
--    verrou consultatif par chemin contre deux rattachements concurrents).
--    Créer une ligne ne donne jamais accès à un fichier préexistant.
--
-- Ne change pas : les policies de public.documents, le dépôt
-- (documents_storage_insert), documents_stockage_ecriture, les pièces
-- d'achat, les autres buckets, le rôle de service (maintenance, Edge Function
-- envoi-documents), que les policies et les déclencheurs de garde ignorent.
-- Aucune donnée modifiée ni supprimée, aucun fichier déplacé ni supprimé.
--
-- Liens signés : un lien déjà émis reste valable jusqu'à son expiration
-- (limite du service Storage) ; un nouveau lien n'est plus délivré pour un
-- fichier sans ligne valide.
--
-- Sécurité : fonctions SECURITY DEFINER, search_path vide ;
-- document_fichier_lisible est exécutable par authenticated (appelée par les
-- policies de storage.objects) et ne renseigne que sur ses propres maisons ;
-- les fonctions des déclencheurs ne sont exécutables par personne. Le journal
-- documents_fichiers_retires a la RLS sans policy et aucun droit pour anon ni
-- authenticated : seuls les déclencheurs et la maintenance l'écrivent et le
-- lisent. Le retour arrière le garde (aucun effacement d'historique).
--
-- Prérequis : P0-B-11 (20261203_documents_ecriture_droits) appliquée ; le
-- rôle qui applique lit storage.objects (fonctions et relevé). Relevé en
-- lecture seule à l'application (avis en fin de fichier). Application par
-- Jérémy ou sur son feu vert écrit, hors service.
--
-- Gardes : colonnes, fonctions et policies attendues ; sinon rien n'est fait.
-- Idempotente. Verrou court sur documents et storage.objects, lock_timeout
-- 3 s. Retour arrière : 20261204_documents_fichiers_orphelins.rollback.sql.
--
-- Rejeu sous P0-B-24 (décision D-24C-2 du Lead, 04.12.2026) :
-- 20261205c_achats_pieces_confidentialite (P0-B-24, étape 2) réécrit
-- document_fichier_lisible et documents_stockage_ecriture pour les pièces
-- d'achat. Rejouer ce fichier après elle remettrait document_fichier_lisible
-- d'ici, sans refus, et rendrait la lecture des pièces d'achat à toute la
-- maison. La garde refuse donc le rejeu (55000,
-- DOCUMENTS_ORPHELINS_REJEU_REFUSE), rien n'est fait, quand :
--   - document_fichier_lisible existe sous un autre corps que celui d'ici
--     (forme de l'étape 2, ou toute forme inconnue) ;
--   - ou documents_stockage_ecriture porte le corps de l'étape 2.
-- Les corps se comparent par empreinte md5 prise sans retour chariot : le
-- même fichier collé avec des fins de ligne Windows ou Unix donne la même
-- empreinte, sur le banc comme en production. Première application
-- (document_fichier_lisible absente) et rejeu sur la forme d'ici restent
-- permis. Procédure exceptionnelle si le rejeu est décidé : retour arrière de
-- l'étape 2, puis ce fichier, puis l'étape 2 ; le retour arrière de l'étape 2
-- rouvre la lecture des pièces d'achat pendant la fenêtre.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
declare
  v_n int;
  v_lecture text;
  v_ecriture text;
begin
  -- Rejeu sous P0-B-24 étape 2 (D-24C-2) : voir l'en-tête.
  select md5(replace(p.prosrc, chr(13), '')) into v_lecture
    from pg_proc p where p.oid = to_regprocedure('public.document_fichier_lisible(text, text, timestamp with time zone)');
  select md5(replace(p.prosrc, chr(13), '')) into v_ecriture
    from pg_proc p where p.oid = to_regprocedure('public.documents_stockage_ecriture(text, text, text)');
  if (v_lecture is not null and v_lecture <> '2b29d5f02603ccbece5498521a49af15')
     or v_ecriture = 'c11565f410853be28e0f34834508f61c' then
    raise exception 'documents_fichiers_orphelins : document_fichier_lisible ou documents_stockage_ecriture porte déjà une forme plus récente que P0-B-23 (20261205c_achats_pieces_confidentialite, P0-B-24 étape 2) ; rejouer P0-B-23 la déferait, rien n''est fait.'
      using errcode = '55000', detail = 'DOCUMENTS_ORPHELINS_REJEU_REFUSE',
            hint = 'Procédure exceptionnelle : retirer l''étape 2 de P0-B-24 rouvre la lecture des pièces d''achat à toute la maison. Ne jamais effectuer cette opération en production sans autorisation écrite de Jérémy, créneau hors service et protection de la fenêtre. Préférer un correctif en avant. Si elle est décidée, l''ordre est : 20261205c_achats_pieces_confidentialite.rollback.sql, puis P0-B-23, puis 20261205c_achats_pieces_confidentialite.sql.';
  end if;

  select count(*) into v_n
    from information_schema.columns c
   where (c.table_schema, c.table_name, c.column_name, c.data_type) in (
       ('public', 'documents', 'id', 'text'),
       ('public', 'documents', 'etablissement_id', 'text'),
       ('public', 'documents', 'type', 'text'),
       ('public', 'documents', 'storage_path', 'text'),
       ('storage', 'objects', 'bucket_id', 'text'),
       ('storage', 'objects', 'name', 'text'),
       ('storage', 'objects', 'owner_id', 'text'),
       ('storage', 'objects', 'created_at', 'timestamp with time zone'));
  if v_n <> 8 then
    raise exception 'documents_fichiers_orphelins : colonnes différentes de celles attendues (% sur 8)', v_n;
  end if;

  if to_regprocedure('public.user_can_access_etab(text)') is null
     or to_regprocedure('public.user_peut_gerer(text, text[])') is null
     or to_regprocedure('public.document_visible(text)') is null
     or to_regprocedure('public.document_objet_visible(text)') is null
     or to_regprocedure('public.documents_stockage_ecriture(text, text, text)') is null then
    raise exception 'documents_fichiers_orphelins : fonction de droits absente (P0-B-11 appliquée ?)';
  end if;

  select count(*) into v_n
    from pg_policies p
   where p.schemaname = 'storage' and p.tablename = 'objects'
     and p.policyname in ('documents_storage_select', 'documents_storage_insert', 'documents_storage_update', 'documents_storage_delete');
  if v_n <> 4 then
    raise exception 'documents_fichiers_orphelins : policies du bucket documents attendues absentes (% sur 4)', v_n;
  end if;

  if not exists (
    select 1 from pg_policies p
     where p.schemaname = 'storage' and p.tablename = 'objects'
       and p.policyname = 'documents_storage_insert'
       and coalesce(p.with_check, '') like '%documents_stockage_ecriture%') then
    raise exception 'documents_fichiers_orphelins : le dépôt n''est pas encore gardé par P0-B-11 (20261203_documents_ecriture_droits)';
  end if;
end;
$garde$;

-- ── Journal des fichiers dont la ligne a été supprimée ──────────────────────
create table if not exists public.documents_fichiers_retires (
  id bigint generated always as identity primary key,
  storage_path text not null,
  etablissement_id text not null,
  document_id text not null,
  retire_par text,
  retire_le timestamptz not null default now()
);

comment on table public.documents_fichiers_retires is
  'P0-B-23 : un enregistrement par ligne de fichier supprimée de public.documents (chemin, maison, document, auteur, date). Sert à la suppression en cours (la personne qui a supprimé la ligne retire le fichier pendant une heure) et à l''inventaire des fichiers orphelins. Aucun droit pour anon ni authenticated.';

create index if not exists documents_fichiers_retires_chemin_idx
  on public.documents_fichiers_retires (storage_path, retire_le desc);

alter table public.documents_fichiers_retires enable row level security;
revoke all on table public.documents_fichiers_retires from public, anon, authenticated;
revoke all on sequence public.documents_fichiers_retires_id_seq from public, anon, authenticated;

create or replace function public.documents_noter_retrait()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.documents_fichiers_retires (storage_path, etablissement_id, document_id, retire_par)
  values (old.storage_path, old.etablissement_id, old.id, (select auth.uid())::text);
  return null;
end;
$$;

revoke all on function public.documents_noter_retrait() from public, anon, authenticated, service_role;

drop trigger if exists trg_documents_noter_retrait on public.documents;
create trigger trg_documents_noter_retrait
  after delete on public.documents
  for each row
  when (old.type = 'file' and old.storage_path is not null)
  execute function public.documents_noter_retrait();

-- ── Lecture d'un objet du bucket documents ──────────────────────────────────
-- p_proprietaire et p_cree : storage.objects.owner_id et created_at de la
-- ligne lue (passés par la policy, aussi pour la ligne qu'un dépôt insère).
create or replace function public.document_fichier_lisible(p_chemin text, p_proprietaire text, p_cree timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi text := (select auth.uid())::text;
  v_etab text := split_part(p_chemin, '/', 1);
  v_lignes int;
  v_valides int;
begin
  if v_moi is null or p_chemin is null then
    return false;
  end if;
  if not coalesce(public.user_can_access_etab(v_etab), false) then
    return false;
  end if;

  -- Pièces d'achat : règle de P0-B-11, inchangée (P0-B-24).
  if split_part(p_chemin, '/', 2) = 'achats' then
    return coalesce(public.document_objet_visible(p_chemin), false);
  end if;

  select count(*), count(*) filter (where d.type = 'file' and d.etablissement_id = v_etab)
    into v_lignes, v_valides
    from public.documents d
   where d.storage_path = p_chemin;

  -- Fichier suivi : toutes ses lignes valides et visibles.
  if v_lignes > 0 then
    return v_lignes = v_valides
       and not exists (select 1 from public.documents d
                        where d.storage_path = p_chemin
                          and not coalesce(public.document_visible(d.id), false));
  end if;

  -- Fichier sans ligne : la personne qui le dépose, ou qui vient de supprimer
  -- sa ligne, avec le droit « Modifier », pendant une heure.
  if not coalesce(public.user_peut_gerer('documents', array['consultant', 'patron']), false) then
    return false;
  end if;
  return (p_proprietaire is not null and p_proprietaire = v_moi
          and p_cree is not null and p_cree > now() - interval '1 hour')
      or exists (select 1 from public.documents_fichiers_retires r
                  where r.storage_path = p_chemin
                    and r.etablissement_id = v_etab
                    and r.retire_par = v_moi
                    and r.retire_le > now() - interval '1 hour');
end;
$$;

revoke all on function public.document_fichier_lisible(text, text, timestamptz) from public, anon;
grant execute on function public.document_fichier_lisible(text, text, timestamptz) to authenticated, service_role;

-- ── Rattachement d'une ligne à un fichier ───────────────────────────────────
-- BEFORE : refus clair avant les policies. Sans session (rôle de service,
-- maintenance), rien n'est contrôlé, comme les autres gardes de documents.
create or replace function public.documents_garde_fichier()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

revoke all on function public.documents_garde_fichier() from public, anon, authenticated, service_role;

drop trigger if exists trg_documents_garde_fichier on public.documents;
create trigger trg_documents_garde_fichier
  before insert or update of storage_path on public.documents
  for each row execute function public.documents_garde_fichier();

-- ── storage.objects, bucket documents : lecture, remplacement, suppression ──
-- Le dépôt (documents_storage_insert) ne change pas.
drop policy if exists documents_storage_select on storage.objects;
create policy documents_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'documents'
    and public.document_fichier_lisible(name, owner_id, created_at));

drop policy if exists documents_storage_update on storage.objects;
create policy documents_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'update')
    and public.document_fichier_lisible(name, owner_id, created_at))
  with check (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'destination'));

drop policy if exists documents_storage_delete on storage.objects;
create policy documents_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents'
    and public.documents_stockage_ecriture(name, 'delete', owner_id)
    and public.document_fichier_lisible(name, owner_id, created_at));

-- Relevé, sans rien changer : ce que la nouvelle règle ferme ou refuse.
do $releve$
declare
  v_orphelins int;
  v_multiples int;
  v_incoherentes int;
  v_sans_fichier int;
begin
  select count(*) into v_orphelins
    from storage.objects o
   where o.bucket_id = 'documents'
     and split_part(o.name, '/', 2) <> 'achats'
     and not exists (select 1 from public.documents d where d.storage_path = o.name);
  select count(*) into v_multiples
    from (select d.storage_path from public.documents d
           where d.storage_path is not null
           group by d.storage_path having count(*) > 1) m;
  select count(*) into v_incoherentes
    from public.documents d
   where d.storage_path is not null
     and (d.type <> 'file' or split_part(d.storage_path, '/', 1) <> d.etablissement_id);
  select count(*) into v_sans_fichier
    from public.documents d
   where d.type = 'file' and d.storage_path is not null
     and not exists (select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = d.storage_path);
  raise notice 'documents_fichiers_orphelins : % fichier(s) sans ligne, désormais fermés ; % chemin(s) suivis par plusieurs lignes ; % ligne(s) incohérente(s) (type ou maison) ; % ligne(s) sans fichier ; laissés en place.',
    v_orphelins, v_multiples, v_incoherentes, v_sans_fichier;
end;
$releve$;

commit;
