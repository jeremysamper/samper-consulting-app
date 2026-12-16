-- Prérequis de l'essai 20261216_carte_digitale_publique.sql : carte_traductions.
-- En production depuis le 03.12.2026 (20261203_carte_qr_langues_stats.sql),
-- absente de l'export du schéma du 02.12.2026. Table, politiques et droits
-- recopiés de cette migration ; l'essai compare l'empreinte des contraintes et
-- des politiques à celle de la prod. Pour la base jetable seulement : ce
-- fichier ne s'applique jamais en production.
-- La clé est le md5 du texte français sans ses blancs de bord, comme
-- l'éditeur l'écrit et comme carte_publique le cherche.
create table if not exists public.carte_traductions (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  langue           text        not null,
  source           text        not null,
  source_hash      text        generated always as (md5(source)) stored,
  cible            text        not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint carte_traductions_langue check (langue in ('en', 'de', 'it', 'es', 'pt')),
  constraint carte_traductions_taille check (char_length(source) between 1 and 4000 and char_length(cible) <= 4000),
  -- Couvre aussi la clé étrangère vers la maison (première colonne).
  constraint carte_traductions_cle unique (etablissement_id, langue, source_hash)
);

alter table public.carte_traductions enable row level security;

drop policy if exists carte_traductions_lecture on public.carte_traductions;
drop policy if exists carte_traductions_ajout on public.carte_traductions;
drop policy if exists carte_traductions_modif on public.carte_traductions;
drop policy if exists carte_traductions_suppr on public.carte_traductions;

create policy carte_traductions_lecture on public.carte_traductions
  for select to authenticated
  using (public.user_can_access_etab(etablissement_id));
create policy carte_traductions_ajout on public.carte_traductions
  for insert to authenticated
  with check (public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));
create policy carte_traductions_modif on public.carte_traductions
  for update to authenticated
  using (public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])))
  with check (public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));
create policy carte_traductions_suppr on public.carte_traductions
  for delete to authenticated
  using (public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));

-- Les droits par défaut du projet (TRUNCATE compris) sont retirés : lecture
-- et écriture sous les policies, rien pour anon.
revoke all on table public.carte_traductions from anon, authenticated;
grant select, insert, update, delete on table public.carte_traductions to authenticated;

