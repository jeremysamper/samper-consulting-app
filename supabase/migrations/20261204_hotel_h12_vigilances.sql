-- Refonte Hôtel, lot 1, H12 : vigilances (dossier du 04.12.2026, sections 8.6,
-- 16.5 et 19 ; décision D7). Tables et RLS seulement : aucun écran ne les lit
-- avant le lot 4.
--
-- Expand seul, idempotent.
--
-- 1. pole_du_role() : le service de la personne connectée, miroir de
--    poleDuRole (src/modules/hebergement/hotelData.js), plus « direction »
--    pour consultant et patron.
-- 2. vigilances : trois niveaux (critique, contrôle strict, information), une
--    cible (hôte, occupant, séjour, chambre, demande), des services
--    destinataires. Lecture : réception et direction lisent tout ; un autre
--    service ne lit que ce qui lui est destiné (matrice de la section 19). Une
--    vigilance ne se supprime pas : elle se lève (motif, auteur, heure) ou
--    expire. Celles d'une personne partent avec sa fiche (effacement nLPD).
-- 3. vigilance_lectures : « lu par la cuisine », une confirmation de lecture,
--    jamais une validation de sécurité alimentaire.
-- 4. sejours.allergies_etat : NULL = pas encore demandé au client ; sinon
--    aucune, déclarées, refus de répondre. Le vide n'est jamais lu « aucune ».

-- ── 1. Service de la personne connectée ────────────────────────────────────
create or replace function public.pole_du_role()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case public.current_user_role()
    when 'receptionniste' then 'reception'
    when 'hote' then 'reception'
    when 'gouvernante' then 'etages'
    when 'femme_de_chambre' then 'etages'
    when 'technicien' then 'technique'
    when 'cuisinier' then 'cuisine'
    when 'resp_cuisine' then 'cuisine'
    when 'serveur' then 'restaurant'
    when 'praticien_spa' then 'spa'
    when 'consultant' then 'direction'
    when 'patron' then 'direction'
  end;
$$;

revoke all on function public.pole_du_role() from public, anon, authenticated;
grant execute on function public.pole_du_role() to authenticated;

-- ── 2. Vigilances ──────────────────────────────────────────────────────────
create table if not exists public.vigilances (
  id uuid primary key default gen_random_uuid(),
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  niveau text not null check (niveau in ('critique', 'controle_strict', 'information')),
  nature text not null check (nature in ('allergie_alimentaire', 'intolerance', 'regime', 'preference',
                                         'allergie_entretien', 'securite_sante', 'controle', 'information')),
  cible_type text not null check (cible_type in ('hote', 'occupant', 'sejour', 'chambre', 'demande')),
  hote_id uuid references public.hotes(id) on delete cascade,
  occupant_id uuid references public.sejour_occupants(id) on delete cascade,
  sejour_id uuid references public.sejours(id) on delete cascade,
  chambre_id uuid references public.chambres(id) on delete cascade,
  demande_id uuid references public.demandes(id) on delete cascade,
  personne text check (personne is null or char_length(personne) <= 120),
  allergenes text[] not null default '{}' check (cardinality(allergenes) <= 20),
  libelle text not null check (btrim(libelle) <> '' and char_length(libelle) <= 200),
  detail text check (detail is null or char_length(detail) <= 2000),
  consignes text check (consignes is null or char_length(consignes) <= 1000),
  services text[] not null default '{}'
    check (services <@ array['reception', 'direction', 'cuisine', 'restaurant', 'etages', 'technique', 'spa']::text[]),
  consentement boolean not null default false,
  debut date,
  fin date,
  statut text not null default 'active' check (statut in ('active', 'levee', 'expiree')),
  motif_levee text check (motif_levee is null or char_length(motif_levee) <= 500),
  leve_par text,
  leve_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vigilances_cible check (
    (cible_type = 'hote' and hote_id is not null)
    or (cible_type = 'occupant' and occupant_id is not null)
    or (cible_type = 'sejour' and sejour_id is not null)
    or (cible_type = 'chambre' and chambre_id is not null)
    or (cible_type = 'demande' and demande_id is not null)
  ),
  constraint vigilances_periode check (fin is null or debut is null or fin >= debut),
  constraint vigilances_levee check (statut <> 'levee' or (motif_levee is not null and btrim(motif_levee) <> ''))
);

create index if not exists idx_vigilances_etab_statut on public.vigilances (etablissement_id, statut);
create index if not exists idx_vigilances_hote on public.vigilances (hote_id) where hote_id is not null;
create index if not exists idx_vigilances_occupant on public.vigilances (occupant_id) where occupant_id is not null;
create index if not exists idx_vigilances_sejour on public.vigilances (sejour_id) where sejour_id is not null;
create index if not exists idx_vigilances_chambre on public.vigilances (chambre_id) where chambre_id is not null;
create index if not exists idx_vigilances_demande on public.vigilances (demande_id) where demande_id is not null;

drop trigger if exists trg_vigilances_updated_at on public.vigilances;
create trigger trg_vigilances_updated_at
  before update on public.vigilances
  for each row execute function public.set_updated_at();

-- Garde : chaque cible dans l'établissement de la vigilance, auteur posé par
-- la base, cible et auteur fixes, levée signée.
create or replace function public.vigilances_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
begin
  if (new.hote_id is not null and not exists (select 1 from public.hotes x where x.id = new.hote_id and x.etablissement_id = new.etablissement_id))
     or (new.occupant_id is not null and not exists (select 1 from public.sejour_occupants x where x.id = new.occupant_id and x.etablissement_id = new.etablissement_id))
     or (new.sejour_id is not null and not exists (select 1 from public.sejours x where x.id = new.sejour_id and x.etablissement_id = new.etablissement_id))
     or (new.chambre_id is not null and not exists (select 1 from public.chambres x where x.id = new.chambre_id and x.etablissement_id = new.etablissement_id))
     or (new.demande_id is not null and not exists (select 1 from public.demandes x where x.id = new.demande_id and x.etablissement_id = new.etablissement_id)) then
    raise exception 'VIGILANCE_ETABLISSEMENT: la cible n''appartient pas à cet établissement' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.created_by := v_uid;
      new.statut := 'active';
      new.leve_par := null;
      new.leve_at := null;
      new.motif_levee := null;
    end if;
    return new;
  end if;

  if new.etablissement_id <> old.etablissement_id
     or new.cible_type <> old.cible_type
     or new.hote_id is distinct from old.hote_id
     or new.occupant_id is distinct from old.occupant_id
     or new.sejour_id is distinct from old.sejour_id
     or new.chambre_id is distinct from old.chambre_id
     or new.demande_id is distinct from old.demande_id
     or new.created_by is distinct from old.created_by
     or new.created_at <> old.created_at then
    raise exception 'VIGILANCE_FIXE: la cible et l''auteur d''une vigilance ne changent pas' using errcode = '23514';
  end if;
  if old.statut <> 'active' and v_uid is not null then
    raise exception 'VIGILANCE_CLOSE: une vigilance levée ou expirée ne se modifie plus' using errcode = '23514';
  end if;
  -- Une personne lève une vigilance, avec un motif signé ; l'expiration ne
  -- vient que d'une écriture sans session (tâche planifiée sur la date de fin).
  if new.statut = 'expiree' and v_uid is not null then
    raise exception 'VIGILANCE_EXPIRATION: une vigilance se lève avec un motif, elle n''expire que par sa date de fin' using errcode = '42501';
  end if;
  if new.statut = 'levee' and old.statut <> 'levee' then
    new.leve_par := coalesce(v_uid, new.leve_par);
    new.leve_at := now();
  elsif v_uid is not null then
    new.leve_par := old.leve_par;
    new.leve_at := old.leve_at;
  end if;
  return new;
end;
$$;

revoke all on function public.vigilances_garde() from public, anon, authenticated;

drop trigger if exists trg_vigilances_garde on public.vigilances;
create trigger trg_vigilances_garde
  before insert or update on public.vigilances
  for each row execute function public.vigilances_garde();

alter table public.vigilances enable row level security;

drop policy if exists vigilances_select on public.vigilances;
create policy vigilances_select on public.vigilances
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and ((select public.pole_du_role()) in ('reception', 'direction')
      or (select public.pole_du_role()) = any (services))
  );

-- Créer et lever : la réception et la direction (droit Modifier d'Hébergement).
drop policy if exists vigilances_insert on public.vigilances;
create policy vigilances_insert on public.vigilances
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']))
  );

drop policy if exists vigilances_update on public.vigilances;
create policy vigilances_update on public.vigilances
  for update to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']))
  )
  with check (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']))
  );

revoke all on public.vigilances from anon, authenticated;
grant select, insert, update on public.vigilances to authenticated;

-- ── 3. Lectures ────────────────────────────────────────────────────────────
create table if not exists public.vigilance_lectures (
  id bigint generated always as identity primary key,
  vigilance_id uuid not null references public.vigilances(id) on delete cascade,
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  pole text not null check (pole in ('reception', 'direction', 'cuisine', 'restaurant', 'etages', 'technique', 'spa')),
  lu_par text not null,
  lu_at timestamptz not null default now(),
  constraint uq_vigilance_lectures unique (vigilance_id, pole, lu_par)
);
create index if not exists idx_vigilance_lectures_etab on public.vigilance_lectures (etablissement_id);

alter table public.vigilance_lectures enable row level security;

drop policy if exists vigilance_lectures_select on public.vigilance_lectures;
create policy vigilance_lectures_select on public.vigilance_lectures
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and ((select public.pole_du_role()) in ('reception', 'direction') or pole = (select public.pole_du_role()))
  );

-- On confirme pour soi et pour son service, une vigilance qu'on peut lire.
drop policy if exists vigilance_lectures_insert on public.vigilance_lectures;
create policy vigilance_lectures_insert on public.vigilance_lectures
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and lu_par = (select auth.uid())::text
    and pole = (select public.pole_du_role())
    and exists (select 1 from public.vigilances v
                where v.id = vigilance_id and v.etablissement_id = vigilance_lectures.etablissement_id)
  );

revoke all on public.vigilance_lectures from anon, authenticated;
grant select, insert on public.vigilance_lectures to authenticated;

-- ── 4. État des allergies du séjour ────────────────────────────────────────
alter table public.sejours add column if not exists allergies_etat text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sejours_allergies_etat_check') then
    alter table public.sejours add constraint sejours_allergies_etat_check
      check (allergies_etat is null or allergies_etat in ('aucune', 'declarees', 'refus'));
  end if;
end $$;

-- ── 5. Realtime ────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vigilances'
  ) then
    alter publication supabase_realtime add table public.vigilances;
  end if;
end $$;
