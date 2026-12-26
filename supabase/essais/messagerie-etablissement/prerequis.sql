-- Schéma minimal de l'essai de 20261226c_messagerie_meme_etablissement.sql :
-- les tables, les droits et les politiques lus en production le 26.12.2026,
-- réduits à ce que la migration touche. Personnes et établissements inventés.
create table public.etablissements (id text primary key, nom text not null, actif boolean default true);
create table public.profiles (
  id text primary key, email text not null unique, prenom text, nom text,
  role text default 'cuisinier', actif boolean default true, etablissement_ids text[] default '{}'
);
create table public.planning_masques (
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  primary key (etablissement_id, user_id)
);
create table public.connexion_masques (
  etablissement_id text not null, user_id text not null, masque_par text not null,
  masque_le timestamptz not null default now(), primary key (etablissement_id, user_id)
);
create table public.private_messages (
  id uuid primary key default gen_random_uuid(),
  recipient_id text not null references public.profiles(id) on delete cascade,
  sender_id text not null references public.profiles(id) on delete cascade,
  message text not null, created_at timestamptz not null default now(), read_at timestamptz,
  audio_path text, audio_duree_s smallint
);

create function public.current_user_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select role from profiles where id = auth.uid()::text and actif is not false limit 1), '');
$$;
create function public.current_user_etab_ids() returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select case when p.role = 'consultant' then p.etablissement_ids
              else array(select x.id from unnest(p.etablissement_ids) with ordinality as x(id, rang)
                          where not exists (select 1 from etablissements e where e.id = x.id and e.actif is false)
                          order by x.rang) end
       from profiles p where p.id = auth.uid()::text and p.actif is not false limit 1), array[]::text[]);
$$;

alter table public.etablissements enable row level security;
alter table public.profiles enable row level security;
alter table public.planning_masques enable row level security;
alter table public.connexion_masques enable row level security;
alter table public.private_messages enable row level security;
revoke all on all tables in schema public from anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles to authenticated;
grant select, insert, delete on public.private_messages to authenticated;
grant update (read_at) on public.private_messages to authenticated;

create policy profiles_read on public.profiles for select to authenticated
  using (public.current_user_role() = 'consultant' or id = (select auth.uid())::text or etablissement_ids && public.current_user_etab_ids());
create policy pm_select on public.private_messages for select to authenticated
  using ((sender_id = (select auth.uid())::text or recipient_id = (select auth.uid())::text) and (select public.current_user_role()) <> '');
create policy pm_insert on public.private_messages for insert to authenticated
  with check (sender_id = (select auth.uid())::text and recipient_id <> sender_id and (select public.current_user_role()) <> ''
    and exists (select 1 from public.profiles r where r.id = private_messages.recipient_id and r.actif is not false));
create policy pm_delete on public.private_messages for delete to authenticated
  using (sender_id = (select auth.uid())::text and (select public.current_user_role()) <> '');
create policy pm_update_read on public.private_messages for update to authenticated
  using (recipient_id = (select auth.uid())::text and (select public.current_user_role()) <> '')
  with check (recipient_id = (select auth.uid())::text and (select public.current_user_role()) <> '');
