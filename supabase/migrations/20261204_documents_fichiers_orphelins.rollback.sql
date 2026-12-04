-- =============================================================================
-- Retour arrière de 20261204_documents_fichiers_orphelins.sql (P0-B-23).
--
-- ROUVRE LE DÉFAUT : un fichier du bucket `documents` sans ligne redevient
-- lisible, listable et signable par toute sa maison (règle de P0-B-11), même
-- s'il était rangé dans un dossier réservé, et une ligne peut de nouveau se
-- rattacher à un fichier existant. Procédure exceptionnelle, sur décision
-- écrite de Jérémy ; une panne de l'écran Documents se corrige d'abord sans
-- rouvrir les fichiers orphelins.
--
-- Remet les policies documents_storage_select (lot 5), documents_storage_update
-- et documents_storage_delete (P0-B-11) telles qu'elles étaient, retire les
-- deux déclencheurs et les trois fonctions. Le journal documents_fichiers_retires
-- n'est supprimé que s'il est vide : sinon il est gardé (inventaire des
-- fichiers orphelins, aucun effacement d'historique) et plus rien ne l'écrit.
-- Aucune donnée de documents ni aucun fichier touché. Idempotent.
-- =============================================================================

begin;

set local lock_timeout = '3s';

drop policy if exists documents_storage_select on storage.objects;
create policy documents_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'documents'
    and user_can_access_etab(split_part(name, '/', 1))
    and public.document_objet_visible(name));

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

drop trigger if exists trg_documents_garde_fichier on public.documents;
drop trigger if exists trg_documents_noter_retrait on public.documents;

drop function if exists public.document_fichier_lisible(text, text, timestamptz);
drop function if exists public.documents_garde_fichier();
drop function if exists public.documents_noter_retrait();

do $journal$
begin
  if to_regclass('public.documents_fichiers_retires') is not null then
    if exists (select 1 from public.documents_fichiers_retires) then
      raise notice 'documents_fichiers_orphelins (retour) : journal documents_fichiers_retires gardé (non vide).';
    else
      drop table public.documents_fichiers_retires;
    end if;
  end if;
end;
$journal$;

commit;
