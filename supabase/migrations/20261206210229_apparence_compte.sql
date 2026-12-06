begin;

-- Séparée de user_settings pour ne jamais ajouter d'image au chargement
-- global ni au cache service worker des réglages de démarrage.
create table public.apparence_compte (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mode text not null default 'opaque' check (mode in ('depoli', 'contraste', 'opaque')),
  image text check (
    image is null or (
      octet_length(image) <= 400000
      and image ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$'
    )
  )
);

alter table public.apparence_compte enable row level security;
revoke all on public.apparence_compte from public, anon, authenticated;
grant select, insert, update on public.apparence_compte to authenticated;
create policy apparence_compte_lire on public.apparence_compte
  for select to authenticated using ((select auth.uid()) = user_id);
create policy apparence_compte_inserer on public.apparence_compte
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy apparence_compte_modifier on public.apparence_compte
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
