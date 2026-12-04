-- =============================================================================
-- Retour arrière de 20261203_documents_ecriture_droits.sql (P0-B-11).
--
-- Remet exactement les policies d'avant (texte relevé sur la base locale
-- reconstruite, identique à 20261122_lot5_bureau.sql pour public.documents et
-- pour documents_storage_update et documents_storage_delete, et au relevé de
-- production du 03.12.2026 pour documents_storage_insert), puis retire le
-- déclencheur et les trois fonctions. Les policies d'avant ne lisent aucune
-- des fonctions retirées : elles sont remises d'abord. Aucune donnée n'est
-- touchée. documents_select et documents_storage_select n'ont pas changé.
--
-- Attention : rend à tout compte actif de la maison qui voit un document le
-- droit de le remplacer, de le déplacer et de le supprimer (défaut P0-B-11).
-- Idempotent.
--
-- Ordre (P0-B-22-PRE, 04.12.2026) : refusé tant que
-- 20261204_documents_fichiers_orphelins (P0-B-23) est installée (55000,
-- DOCUMENTS_RETOUR_REFUSE), rien n'est fait. Joué sous elle, il remettrait
-- les policies de remplacement et de retrait du lot 5 à la place de celles de
-- P0-B-23 et retirerait documents_stockage_ecriture, que son propre retour
-- arrière relit. Ordre sûr : retour arrière de P0-B-23, puis celui-ci.
-- Cet ordre rouvre le défaut des fichiers orphelins (P0-B-E3-PRE, décision D6
-- du 04.12.2026) : procédure exceptionnelle ; en production, autorisation
-- écrite de Jérémy, créneau hors service et protection de la fenêtre ; un
-- correctif en avant est préféré.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
begin
  if to_regprocedure('public.document_fichier_lisible(text, text, timestamp with time zone)') is not null
     or exists (
       select 1 from pg_policies p
        where p.schemaname = 'storage' and p.tablename = 'objects'
          and (coalesce(p.qual, '') || coalesce(p.with_check, '')) like '%document_fichier_lisible%')
  then
    raise exception 'retour arrière de documents_ecriture_droits refusé : 20261204_documents_fichiers_orphelins (P0-B-23) est installée, rien n''est fait.'
      using errcode = '55000', detail = 'DOCUMENTS_RETOUR_REFUSE',
            hint = 'Procédure exceptionnelle : retirer P0-B-23 rouvre temporairement le défaut de confidentialité des fichiers orphelins. Ne jamais effectuer cette opération en production sans autorisation écrite de Jérémy, créneau hors service et mesures de protection empêchant l''exploitation de cette fenêtre. Préférer un correctif en avant. Si elle est décidée, l''ordre est : 20261204_documents_fichiers_orphelins.rollback.sql, puis ce fichier.';
  end if;
end;
$garde$;

drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
    and (parent_id is null or document_visible(parent_id)));

drop policy if exists documents_update on public.documents;
create policy documents_update on public.documents
  for update to authenticated
  using (user_can_access_etab(etablissement_id) and document_visible(id))
  with check (user_can_access_etab(etablissement_id)
    and (parent_id is null or document_visible(parent_id)));

drop policy if exists documents_delete on public.documents;
create policy documents_delete on public.documents
  for delete to authenticated
  using (user_can_access_etab(etablissement_id) and document_visible(id));

drop policy if exists documents_storage_insert on storage.objects;
create policy documents_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents'
    and user_can_access_etab(split_part(name, '/', 1)));

drop policy if exists documents_storage_update on storage.objects;
create policy documents_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'documents'
    and user_can_access_etab(split_part(name, '/', 1))
    and document_objet_visible(name));

drop policy if exists documents_storage_delete on storage.objects;
create policy documents_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents'
    and user_can_access_etab(split_part(name, '/', 1))
    and document_objet_visible(name));

drop trigger if exists trg_documents_garde_etablissement on public.documents;
drop function if exists public.documents_garde_etablissement();
drop function if exists public.documents_stockage_ecriture(text, text, text);
drop function if exists public.user_peut_ouvrir(text, text[]);

commit;
