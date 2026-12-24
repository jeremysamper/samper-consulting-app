-- ============================================================================
-- Retour arrière de 20261224_signalements.sql.
--
-- À jouer seulement après le retour arrière du front (Vercel, Instant
-- Rollback). Le front sait s'en passer : la page dit alors qu'elle est
-- indisponible, et la pastille disparaît.
-- ATTENTION : supprime les signalements et les réponses. Exporter la table
-- avant. Les captures du compartiment signalements se vident d'abord par
-- l'API Storage (tableau de bord Supabase, Storage, signalements, tout
-- sélectionner, supprimer) : la base refuse de retirer un compartiment qui
-- garde des fichiers.
-- ============================================================================

drop policy if exists signalements_storage_select on storage.objects;
drop policy if exists signalements_storage_insert on storage.objects;
drop policy if exists signalements_storage_delete on storage.objects;
delete from storage.buckets where id = 'signalements';

do $d$
begin
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'signalements'
  ) then
    alter publication supabase_realtime drop table public.signalements;
  end if;
end;
$d$;

drop table if exists public.signalements;
drop function if exists public.signalements_avant_ecriture();
