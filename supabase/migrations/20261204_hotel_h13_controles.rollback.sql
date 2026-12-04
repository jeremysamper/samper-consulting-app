-- Inverse de 20261204_hotel_h13_controles.sql, seulement si aucun front
-- déployé ne lit les contrôles ni les colonnes de checklist de sops.
-- Le compartiment controles-photos n'est retiré que vide : ses fichiers se
-- retirent d'abord par l'API Storage (storage.protect_delete refuse un DELETE
-- SQL).

drop trigger if exists trg_interventions_controles on public.interventions;
drop function if exists public.interventions_controles();
drop trigger if exists trg_chambres_controle_bloquant on public.chambres;
drop function if exists public.chambres_controle_bloquant();

drop policy if exists controles_photos_insert on storage.objects;
drop policy if exists controles_photos_select on storage.objects;
drop policy if exists controles_photos_delete on storage.objects;
delete from storage.buckets b
 where b.id = 'controles-photos'
   and not exists (select 1 from storage.objects o where o.bucket_id = 'controles-photos');

drop function if exists public.controle_deroger(uuid, text);
drop function if exists public.controle_geste(uuid, text, text, text);
drop function if exists public.controle_valider(uuid, text, text, text);
drop function if exists public.controles_avancer_intervention(uuid, text, text, text);

do $$
begin
  if exists (select 1 from pg_publication_tables
             where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'controles') then
    alter publication supabase_realtime drop table public.controles;
  end if;
end $$;

drop table if exists public.controles_journal;
drop table if exists public.controles;
drop function if exists public.controles_journaliser();
drop function if exists public.controles_garde();
drop function if exists public.controles_peut_gerer();
drop function if exists public.hotel_controles_bloquants(uuid, uuid);
drop function if exists public.controles_points_squelette(jsonb);
drop function if exists public.controles_points_valides(jsonb);

drop trigger if exists trg_sops_menage_garde on public.sops;
drop function if exists public.sops_menage_garde();
drop index if exists public.idx_sops_menage_checklist;
alter table public.sops drop constraint if exists sops_menage_types_check;
alter table public.sops drop constraint if exists sops_menage_categories_check;
alter table public.sops
  drop column if exists menage_checklist,
  drop column if exists menage_categories,
  drop column if exists menage_types,
  drop column if exists controle_double_validation,
  drop column if exists controle_photo_requise;
