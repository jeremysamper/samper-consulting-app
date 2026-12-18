-- ============================================================================
-- Retour arrière de 20261218_notes_de_frais.sql.
--
-- À jouer seulement après le retour arrière du front (Vercel, Instant
-- Rollback) : le front du module lit la table et le compartiment.
-- ATTENTION : supprime les notes de frais saisies. Les photos du compartiment
-- notes-frais se vident d'abord par l'API Storage (tableau de bord Supabase,
-- Storage, notes-frais, tout sélectionner, supprimer) : la base refuse de
-- retirer un compartiment qui garde des fichiers.
-- ============================================================================
begin;

drop policy if exists notes_frais_storage_select on storage.objects;
drop policy if exists notes_frais_storage_insert on storage.objects;
drop policy if exists notes_frais_storage_delete on storage.objects;
delete from storage.buckets where id = 'notes-frais';

do $d$
begin
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notes_frais'
  ) then
    alter publication supabase_realtime drop table public.notes_frais;
  end if;
end;
$d$;

drop table if exists public.notes_frais;
drop function if exists public.notes_frais_avant_ecriture();

commit;
