-- Schéma storage minimal pour la base jetable des essais.
--
-- L'image Postgres de Supabase ne crée pas le schéma storage : c'est le
-- service Storage qui le pose au démarrage, et l'essai tourne sans lui. Ce
-- fichier en reprend la part que lisent les policies d'un bucket : les
-- tables buckets et objects, la RLS active sur objects, les droits de table
-- donnés à anon et authenticated comme en production. Il ne prouve rien sur
-- l'API Storage elle-même (move, copy, URL signées) : ces gestes se vérifient
-- par l'API, hors de ce banc.
--   cat stockage_minimal.sql <schema.sql> ... > schema-essai.sql
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  owner_id text,
  metadata jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  constraint bucketid_objname unique (bucket_id, name)
);

alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;
grant all on storage.objects to anon, authenticated, service_role;
grant all on storage.buckets to anon, authenticated, service_role;

create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1];
$$;
