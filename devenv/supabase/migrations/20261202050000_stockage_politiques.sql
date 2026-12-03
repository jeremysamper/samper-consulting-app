-- Règles d'accès au stockage (storage.objects), base locale seulement (lot P0-A.1, ticket 01).
--
-- L'export du schéma public ne contient pas les policies du schéma storage.
-- Elles sont reconstituées ici dans leur état effectif, en suivant l'ordre
-- d'application des migrations du dépôt (la dernière définition gagne) :
--
--   documents        select, update, delete : supabase/migrations/20261122_lot5_bureau.sql
--                    (remplace la version « établissement seul » de 20261122_lot5_bureau.rollback.sql)
--                    insert : aucune migration du dépôt ne la définit (créée hors dépôt, citée
--                    par le lot 5) ; texte relevé en production en lecture seule le 03.12.2026
--   messages-vocaux  insert, select, delete : supabase/migrations/20261113_messages_vocaux.sql
--   recette-photos   insert, update, delete : drafts/6_recette_photos_bucket_UP.sql
--                    (brouillon hors de supabase/migrations/, appliqué en production : texte
--                    identique au relevé du 03.12.2026) ; aucune policy de lecture, voulu
--   haccp-photos     aucune policy : écriture par l'Edge Function upload-haccp-photo (clé de
--                    service), lecture par l'adresse publique (20260701_haccp_tracabilite.sql)
--   site-medias      select, insert, update, delete : dépôt du site vitrine,
--                    supabase/migrations/20261008_site_back_office.sql (même base)
--
-- Les buckets eux-mêmes (nom, visibilité, plafond, types) sont créés par le CLI
-- depuis devenv/supabase/config.jsonc, après les migrations.
--
-- Aucune policy n'est corrigée ici, même trop large : les écarts sont écrits
-- dans le rapport P0-A.1 et proposés pour P0-B. Le relevé de production servant
-- de comparaison : devenv/supabase/stockage-production-2026-12-03.json
-- (npm run db:comparer-schema).
--
-- Idempotente (drop policy if exists puis create).

-- ── documents (privé) : dossier racine = établissement, fichier caché refusé ──
drop policy if exists documents_storage_select on storage.objects;
create policy documents_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'documents'
    and public.user_can_access_etab(split_part(name, '/', 1))
    and public.document_objet_visible(name));

drop policy if exists documents_storage_insert on storage.objects;
create policy documents_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents'
    and public.user_can_access_etab(split_part(name, '/', 1)));

drop policy if exists documents_storage_update on storage.objects;
create policy documents_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'documents'
    and public.user_can_access_etab(split_part(name, '/', 1))
    and public.document_objet_visible(name));

drop policy if exists documents_storage_delete on storage.objects;
create policy documents_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents'
    and public.user_can_access_etab(split_part(name, '/', 1))
    and public.document_objet_visible(name));

-- ── messages-vocaux (privé) : dossier = expéditeur, lecture par les participants ──
drop policy if exists messages_vocaux_insert on storage.objects;
create policy messages_vocaux_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'messages-vocaux'
    and split_part(name, '/', 1) = (select auth.uid())::text
    and name ~ '^[^/]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.(m4a|webm))?$'
    and (select public.current_user_role()) <> ''
  );

drop policy if exists messages_vocaux_select on storage.objects;
create policy messages_vocaux_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'messages-vocaux'
    and (
      split_part(name, '/', 1) = (select auth.uid())::text
      or exists (
        select 1 from public.private_messages pm
         where pm.audio_path = objects.name
           and (pm.recipient_id = (select auth.uid())::text
                or pm.sender_id = (select auth.uid())::text)
      )
    )
  );

drop policy if exists messages_vocaux_delete on storage.objects;
create policy messages_vocaux_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'messages-vocaux'
    and split_part(name, '/', 1) = (select auth.uid())::text
  );

-- ── recette-photos (public) : écriture par l'établissement, pas de policy de lecture ──
drop policy if exists recette_photos_insert on storage.objects;
create policy recette_photos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'recette-photos' and public.user_can_access_etab(split_part(name, '/', 1)));

drop policy if exists recette_photos_update on storage.objects;
create policy recette_photos_update on storage.objects
  for update to authenticated
  using      (bucket_id = 'recette-photos' and public.user_can_access_etab(split_part(name, '/', 1)))
  with check (bucket_id = 'recette-photos' and public.user_can_access_etab(split_part(name, '/', 1)));

drop policy if exists recette_photos_delete on storage.objects;
create policy recette_photos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'recette-photos' and public.user_can_access_etab(split_part(name, '/', 1)));

-- ── site-medias (public) : éditeurs du site seulement ──
drop policy if exists site_medias_select on storage.objects;
create policy site_medias_select on storage.objects
  for select to authenticated
  using (bucket_id = 'site-medias' and (select public.est_editeur_site()));

drop policy if exists site_medias_insert on storage.objects;
create policy site_medias_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-medias' and (select public.est_editeur_site()));

drop policy if exists site_medias_update on storage.objects;
create policy site_medias_update on storage.objects
  for update to authenticated
  using (bucket_id = 'site-medias' and (select public.est_editeur_site()))
  with check (bucket_id = 'site-medias' and (select public.est_editeur_site()));

drop policy if exists site_medias_delete on storage.objects;
create policy site_medias_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'site-medias' and (select public.est_editeur_site()));
