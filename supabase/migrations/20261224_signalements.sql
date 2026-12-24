-- ============================================================================
-- Bugs et idées (24.12.2026) : toute personne connectée signale un bug, une
-- gêne ou ce qui manque à l'application ; le consultant répond.
-- Appliquée en production le 24.12.2026.
--
-- Essai sur une base jetable sans réseau, jamais sur la base de production :
--   cat supabase/essais/stockage_minimal.sql <schema.sql> > <schema-essai.sql>
--   bash supabase/essais/jouer.sh <schema-essai.sql> supabase/essais/20261224_signalements.sql \
--     supabase/migrations/20261224_signalements.sql supabase/migrations/20261224_signalements.rollback.sql
--
--   genre     bug, gene, idee (une idée ou un manque), autre
--   statut    nouveau      envoyé, pas encore lu
--             en_cours     le consultant s'en occupe
--             fait         corrigé ou ajouté
--             sans_suite   lu, rien ne changera
--   contexte  ce que l'appareil sait dire (format, taille d'écran, navigateur) :
--             src/modules/signalements/regles.js, contexteAppareil
--
-- Droits :
--   envoyer    toute l'équipe, tous rôles, dans ses établissements. Aucune case
--              dans Rôles & accès : personne ne perd le droit de signaler.
--   lire       ses propres signalements ; le consultant, ceux de tous ses
--              établissements. Le patron ne lit pas ceux de son équipe : on y
--              dit ce qui gêne, sans passer par sa direction.
--   répondre   le consultant seul, et seuls le statut et la réponse changent.
--   supprimer  le consultant, ou l'auteur tant que personne ne l'a lu.
--
-- Captures d'écran : compartiment privé signalements, chemin
-- <etablissement_id>/<uuid>.<ext>, liens signés à la lecture, même règle. Un
-- signalement ne porte que la photo déposée par son auteur, sous son
-- établissement, et une photo ne sert qu'à un signalement. Une fois lu, le
-- signalement garde sa photo (règle de 20261218_notes_de_frais_photos).
--
-- Additive : rien d'existant n'est modifié, le front d'avant ne la lit pas. Se
-- rejoue sans effet. Inverse : 20261224_signalements.rollback.sql
-- ============================================================================

set local lock_timeout = '3s';

create table if not exists public.signalements (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  genre            text        not null check (genre in ('bug', 'gene', 'idee', 'autre')),
  message          text        not null check (char_length(btrim(message)) between 3 and 4000),
  page             text        check (page is null or char_length(page) <= 60),
  bloquant         boolean     not null default false,
  photo_path       text        check (photo_path is null or char_length(photo_path) <= 300),
  contexte         jsonb       not null default '{}'::jsonb
                               check (jsonb_typeof(contexte) = 'object' and octet_length(contexte::text) <= 4000),
  statut           text        not null default 'nouveau' check (statut in ('nouveau', 'en_cours', 'fait', 'sans_suite')),
  reponse          text        check (reponse is null or char_length(reponse) <= 4000),
  cree_par         text        references public.profiles(id) on delete set null,
  cree_le          timestamptz not null default now(),
  traite_par       text        references public.profiles(id) on delete set null,
  traite_le        timestamptz -- dernier changement de statut ou de réponse
);

comment on table public.signalements is
  'Bugs, gênes et idées signalés par toute l''équipe depuis l''application ; le consultant y répond (page « Bugs et idées »).';

create index if not exists signalements_etab_idx on public.signalements (etablissement_id, cree_le desc);
create index if not exists signalements_cree_par_idx on public.signalements (cree_par, cree_le desc);
create index if not exists signalements_traite_par_idx on public.signalements (traite_par);
-- Une photo, un signalement.
create unique index if not exists signalements_photo_path_unique
  on public.signalements (photo_path) where photo_path is not null;

alter table public.signalements enable row level security;

-- L'auteur, les heures et l'état de départ viennent du serveur. Ensuite, seuls
-- le statut et la réponse changent : le consultant ne réécrit pas ce que la
-- personne a dit. Un profil supprimé vide l'auteur ou le lecteur (clé
-- étrangère) : rien d'autre ne les change.
create or replace function public.signalements_avant_ecriture()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $f$
declare
  v_uid text := (select auth.uid())::text;
begin
  if tg_op = 'INSERT' then
    new.cree_par := coalesce(v_uid, new.cree_par);
    new.cree_le := now();
    new.statut := 'nouveau';
    new.reponse := null;
    new.traite_par := null;
    new.traite_le := null;
    -- Photo déposée par l'appelant, sous l'établissement du signalement. Sans
    -- cela, une personne pourrait joindre le fichier d'une autre, que le
    -- consultant retirerait en supprimant le signalement. Le service (sans
    -- utilisateur) n'est pas concerné.
    if new.photo_path is not null and v_uid is not null
       and (
         split_part(new.photo_path, '/', 1) is distinct from new.etablissement_id
         or not exists (
           select 1 from storage.objects o
            where o.bucket_id = 'signalements'
              and o.name = new.photo_path
              and o.owner_id = v_uid
         )
       ) then
      raise exception 'signalements_photo_refusee' using errcode = '42501';
    end if;
    return new;
  end if;
  new.id := old.id;
  new.etablissement_id := old.etablissement_id;
  new.genre := old.genre;
  new.message := old.message;
  new.page := old.page;
  new.bloquant := old.bloquant;
  new.photo_path := old.photo_path;
  new.contexte := old.contexte;
  new.cree_le := old.cree_le;
  new.cree_par := case when new.cree_par is null then null else old.cree_par end;
  new.reponse := nullif(btrim(new.reponse), '');
  if new.statut is distinct from old.statut or new.reponse is distinct from old.reponse then
    new.traite_par := v_uid;
    new.traite_le := now();
  else
    new.traite_par := case when new.traite_par is null then null else old.traite_par end;
    new.traite_le := old.traite_le;
  end if;
  return new;
end;
$f$;

comment on function public.signalements_avant_ecriture() is
  'Signalements : auteur et heures posés par le serveur ; photo déposée par l''auteur sous l''établissement ; après l''envoi, seuls le statut et la réponse changent.';

do $d$
begin
  if not exists (
    select 1 from pg_trigger
     where tgname = 'signalements_avant_ecriture'
       and tgrelid = 'public.signalements'::regclass
  ) then
    create trigger signalements_avant_ecriture
      before insert or update on public.signalements
      for each row execute function public.signalements_avant_ecriture();
  end if;
end;
$d$;

drop policy if exists signalements_select on public.signalements;
create policy signalements_select on public.signalements
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (
      cree_par = (select auth.uid())::text
      or (select public.current_user_role()) = 'consultant'
    )
  );

drop policy if exists signalements_insert on public.signalements;
create policy signalements_insert on public.signalements
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and cree_par = (select auth.uid())::text
  );

drop policy if exists signalements_update on public.signalements;
create policy signalements_update on public.signalements
  for update to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (select public.current_user_role()) = 'consultant'
  )
  with check (
    public.user_can_access_etab(etablissement_id)
    and (select public.current_user_role()) = 'consultant'
  );

drop policy if exists signalements_delete on public.signalements;
create policy signalements_delete on public.signalements
  for delete to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (
      (select public.current_user_role()) = 'consultant'
      or (cree_par = (select auth.uid())::text and statut = 'nouveau')
    )
  );

-- Les droits par défaut de Supabase ouvrent toute table neuve : on repart de zéro.
revoke all on table public.signalements from public, anon, authenticated;
grant select, insert, update, delete on table public.signalements to authenticated;
grant all on table public.signalements to service_role;

revoke all on function public.signalements_avant_ecriture() from public, anon, authenticated;

-- Temps réel : la pastille du menu suit un signalement ou une réponse (la
-- publication respecte la RLS de la table).
do $d$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'signalements'
     ) then
    alter publication supabase_realtime add table public.signalements;
  end if;
end;
$d$;

-- Compartiment des captures : privé, 10 Mo au plus, images seules.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signalements', 'signalements', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

drop policy if exists signalements_storage_select on storage.objects;
create policy signalements_storage_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'signalements'
    and public.user_can_access_etab(split_part(name, '/', 1))
    and (
      owner_id = (select auth.uid())::text
      or (select public.current_user_role()) = 'consultant'
    )
  );

drop policy if exists signalements_storage_insert on storage.objects;
create policy signalements_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'signalements'
    and public.user_can_access_etab(split_part(name, '/', 1))
  );

drop policy if exists signalements_storage_delete on storage.objects;
create policy signalements_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'signalements'
    and public.user_can_access_etab(split_part(name, '/', 1))
    and (
      (select public.current_user_role()) = 'consultant'
      or (
        owner_id = (select auth.uid())::text
        and not exists (
          select 1 from public.signalements s
           where s.photo_path = storage.objects.name
             and s.statut <> 'nouveau'
        )
      )
    )
  );

-- Vérification (lecture seule, après application) :
--   select policyname, cmd from pg_policies
--    where (schemaname = 'public' and tablename = 'signalements')
--       or (schemaname = 'storage' and policyname like 'signalements_storage_%')
--    order by 1;                                              -- 7 lignes
--   select id, public, file_size_limit from storage.buckets where id = 'signalements';
--   select tablename from pg_publication_tables
--    where pubname = 'supabase_realtime' and tablename = 'signalements';
