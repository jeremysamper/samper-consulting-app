-- ============================================================================
-- Notes de frais (18.12.2026) : module de la catégorie Administratif.
--
-- Une personne photographie son ticket et note son total ; la note entre
-- « à traiter ». La direction la passe « traitée » (remboursée, saisie en
-- comptabilité). L'écran affiche le total de chacune des deux sections.
--
-- Droits, miroir de moduleConfig.js :
--   ouvrir  : clé notes_frais des permissions (user_peut_ouvrir), consultant,
--             patron et resp_cuisine par défaut, réglable par personne ;
--   gérer   : case « Modifier » du module (user_peut_gerer('notes_frais')),
--             consultant et patron par défaut : voir toutes les notes de la
--             maison, les passer traitées ou à traiter, les corriger, les
--             supprimer.
--   Sans « gérer » : ses propres notes seulement ; les corriger et les
--   supprimer tant qu'elles sont à traiter.
--
-- Photos : compartiment privé notes-frais, chemin <etablissement_id>/<uuid>.<ext>,
-- liens signés à la lecture. Même règle que la table : sa propre photo, ou
-- toutes celles de la maison pour qui gère.
--
-- Expand seul : une table, un compartiment et leurs politiques neufs, rien
-- de ce qui existe n'est modifié. Sans drop ni update : chaque politique est
-- posée si elle manque (bloc do), le script se rejoue sans effet.
-- Retour arrière : 20261218_notes_de_frais.rollback.sql.
-- ============================================================================

create table if not exists public.notes_frais (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  montant          numeric(10, 2) not null check (montant > 0 and montant <= 100000),
  date_ticket      date        not null default ((now() at time zone 'Europe/Zurich')::date),
  libelle          text        check (libelle is null or char_length(libelle) <= 160),
  photo_path       text        check (photo_path is null or char_length(photo_path) <= 300),
  statut           text        not null default 'a_traiter' check (statut in ('a_traiter', 'traite')),
  cree_par         text        references public.profiles(id) on delete set null,
  cree_le          timestamptz not null default now(),
  traite_par       text        references public.profiles(id) on delete set null,
  traite_le        timestamptz,
  modifie_le       timestamptz not null default now()
);

comment on table public.notes_frais is
  'Notes de frais : ticket photographié et son total, à traiter puis traité par la direction (module notes_frais).';

create index if not exists notes_frais_etab_statut_idx
  on public.notes_frais (etablissement_id, statut, date_ticket desc);
create index if not exists notes_frais_cree_par_idx on public.notes_frais (cree_par);
create index if not exists notes_frais_traite_par_idx on public.notes_frais (traite_par);

alter table public.notes_frais enable row level security;

-- Écritures tenues par la base : l'auteur et l'heure viennent du serveur,
-- jamais du poste. L'établissement et l'auteur ne changent pas après coup ;
-- passer « traitée » note qui et quand, revenir « à traiter » l'efface.
create or replace function public.notes_frais_avant_ecriture()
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
    if new.statut = 'traite' then
      new.traite_par := v_uid;
      new.traite_le := now();
    else
      new.traite_par := null;
      new.traite_le := null;
    end if;
  else
    new.etablissement_id := old.etablissement_id;
    new.cree_par := old.cree_par;
    new.cree_le := old.cree_le;
    if new.statut is distinct from old.statut then
      if new.statut = 'traite' then
        new.traite_par := v_uid;
        new.traite_le := now();
      else
        new.traite_par := null;
        new.traite_le := null;
      end if;
    else
      new.traite_par := old.traite_par;
      new.traite_le := old.traite_le;
    end if;
  end if;
  new.modifie_le := now();
  return new;
end;
$f$;

comment on function public.notes_frais_avant_ecriture() is
  'Notes de frais : auteur, heures et traitement posés par le serveur ; établissement et auteur figés.';

do $d$
begin
  if not exists (
    select 1 from pg_trigger
     where tgname = 'notes_frais_avant_ecriture'
       and tgrelid = 'public.notes_frais'::regclass
  ) then
    create trigger notes_frais_avant_ecriture
      before insert or update on public.notes_frais
      for each row execute function public.notes_frais_avant_ecriture();
  end if;
end;
$d$;

-- Politiques de la table. Rôles par défaut : ouvrir = consultant, patron,
-- resp_cuisine ; gérer = consultant, patron (tenir en phase avec
-- defaultPermissions et manageableModules de moduleConfig.js).
do $d$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes_frais' and policyname = 'notes_frais_select') then
    create policy notes_frais_select on public.notes_frais
      for select to authenticated
      using (
        public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
        and (
          cree_par = (select auth.uid())::text
          or coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes_frais' and policyname = 'notes_frais_insert') then
    create policy notes_frais_insert on public.notes_frais
      for insert to authenticated
      with check (
        public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
        and cree_par = (select auth.uid())::text
        and (
          statut = 'a_traiter'
          or coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes_frais' and policyname = 'notes_frais_update') then
    create policy notes_frais_update on public.notes_frais
      for update to authenticated
      using (
        public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
        and (
          coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
          or (cree_par = (select auth.uid())::text and statut = 'a_traiter')
        )
      )
      with check (
        public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
        and (
          coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
          or (cree_par = (select auth.uid())::text and statut = 'a_traiter')
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes_frais' and policyname = 'notes_frais_delete') then
    create policy notes_frais_delete on public.notes_frais
      for delete to authenticated
      using (
        public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
        and (
          coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
          or (cree_par = (select auth.uid())::text and statut = 'a_traiter')
        )
      );
  end if;
end;
$d$;

-- Temps réel : la direction voit arriver une note sans relire l'écran (la
-- publication respecte la RLS de la table).
do $d$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notes_frais'
     ) then
    alter publication supabase_realtime add table public.notes_frais;
  end if;
end;
$d$;

-- Compartiment des photos : privé, 10 Mo au plus, images et PDF.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notes-frais', 'notes-frais', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

do $d$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'notes_frais_storage_select') then
    create policy notes_frais_storage_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'notes-frais'
        and public.user_can_access_etab(split_part(name, '/', 1))
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
        and (
          owner_id = (select auth.uid())::text
          or coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
        )
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'notes_frais_storage_insert') then
    create policy notes_frais_storage_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'notes-frais'
        and public.user_can_access_etab(split_part(name, '/', 1))
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
      );
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'notes_frais_storage_delete') then
    create policy notes_frais_storage_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'notes-frais'
        and public.user_can_access_etab(split_part(name, '/', 1))
        and (select public.user_peut_ouvrir('notes_frais', array['consultant', 'patron', 'resp_cuisine']))
        and (
          owner_id = (select auth.uid())::text
          or coalesce((select public.user_peut_gerer('notes_frais', array['consultant', 'patron'])), false)
        )
      );
  end if;
end;
$d$;

-- Vérification (lecture seule, après application) :
--   select policyname, cmd from pg_policies
--    where (schemaname = 'public' and tablename = 'notes_frais')
--       or (schemaname = 'storage' and policyname like 'notes_frais_storage_%')
--    order by 1;                                              -- 7 lignes
--   select id, public, file_size_limit from storage.buckets where id = 'notes-frais';
--   select tablename from pg_publication_tables
--    where pubname = 'supabase_realtime' and tablename = 'notes_frais';
