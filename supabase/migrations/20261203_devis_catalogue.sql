-- =============================================================================
-- Devis Groupes et Mariages, lot 4a (écrite le 02.12.2026) : catégories,
-- catalogue et modèles de devis, par établissement.
--
--   devis_categories   les catégories de devis d'un établissement : famille,
--                      nom, TVA par défaut (nulle = à choisir au devis),
--                      ordre, actif.
--   devis_catalogue    les prestations, rangées par catégorie : prix indicatif
--                      (nul = à saisir au devis), unité (liste UNITES de
--                      src/modules/groupes/devis/referentiel.js), lien de
--                      quantité (nul, une clé de CONVIVES ou « total »),
--                      genre, code de TVA (nul = celui de la catégorie, sinon
--                      à choisir).
--   devis_modeles      des devis types, par type de groupe (nul = tous) :
--                      contenu jsonb, toujours un objet.
--
-- Droit : lues et écrites seulement avec user_peut_gerer('factures_groupes',
-- consultant + patron), la case « Devis et factures des groupes », comme
-- groupe_devis : les prix sont sensibles. Rien pour anon ; TRUNCATE retiré
-- (la RLS ne le couvre pas).
--
-- Cohérence, par déclencheur (refus 23514) : la catégorie d'une prestation est
-- du même établissement ; un code de TVA posé existe dans tva_taux ;
-- l'établissement d'une catégorie ne change pas (ses prestations le suivent).
-- Aucun taux par défaut : un code nul reste nul.
-- Une catégorie qui sert n'est jamais supprimée (on delete restrict) : on la
-- désactive. Un devis ne relit jamais le catalogue : il en copie les lignes.
--
-- Ajout seul (expand) : trois tables neuves, aucune table existante modifiée ;
-- le front déployé n'en lit rien (écrans au lot 4b). Idempotente (jouée deux
-- fois à l'essai à blanc). Retour arrière : 20261203_devis_catalogue.rollback.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
create table if not exists public.devis_categories (
  id                text          primary key default (gen_random_uuid())::text,
  etablissement_id  text          not null references public.etablissements(id) on delete cascade,
  famille           text          not null
                                  check (famille in ('restauration', 'boissons', 'privatisation',
                                                     'hebergement', 'organisation', 'autre')),
  nom               text          not null,
  tva_code_defaut   text,
  ordre             integer       not null default 0,
  actif             boolean       not null default true,
  created_at        timestamptz   not null default now(),
  updated_at        timestamptz   not null default now()
);

create table if not exists public.devis_catalogue (
  id                text          primary key default (gen_random_uuid())::text,
  etablissement_id  text          not null references public.etablissements(id) on delete cascade,
  categorie_id      text          references public.devis_categories(id) on delete restrict,
  nom               text          not null,
  description       text,
  prix_indicatif    numeric(12,2),
  unite             text          not null,
  quantite_lien     text,
  genre             text          not null default 'prestation'
                                  check (genre in ('prestation', 'taxe', 'debours')),
  tva_code          text,
  actif             boolean       not null default true,
  ordre             integer       not null default 0,
  created_at        timestamptz   not null default now(),
  updated_at        timestamptz   not null default now()
);

create table if not exists public.devis_modeles (
  id                text          primary key default (gen_random_uuid())::text,
  etablissement_id  text          not null references public.etablissements(id) on delete cascade,
  nom               text          not null,
  type_groupe       text,
  contenu           jsonb         not null check (jsonb_typeof(contenu) = 'object'),
  actif             boolean       not null default true,
  created_at        timestamptz   not null default now(),
  updated_at        timestamptz   not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. Index : chaque clé étrangère
-- -----------------------------------------------------------------------------
create index if not exists idx_devis_categories_etab     on public.devis_categories(etablissement_id);
create index if not exists idx_devis_catalogue_etab      on public.devis_catalogue(etablissement_id);
create index if not exists idx_devis_catalogue_categorie on public.devis_catalogue(categorie_id);
create index if not exists idx_devis_modeles_etab        on public.devis_modeles(etablissement_id);

-- -----------------------------------------------------------------------------
-- 3. Cohérence (security invoker : la catégorie se lit sous la RLS de
--    l'appelant, qui a les mêmes policies sur les deux tables ; une catégorie
--    invisible est refusée comme une catégorie d'un autre établissement).
--    Chaque contrôle ne joue qu'à l'insertion ou quand sa colonne change.
-- -----------------------------------------------------------------------------
create or replace function public.devis_categories_coherence()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.etablissement_id is distinct from old.etablissement_id then
    raise exception 'L''établissement d''une catégorie de devis ne se modifie pas'
      using errcode = '23514';
  end if;
  if new.tva_code_defaut is not null
     and (tg_op = 'INSERT' or new.tva_code_defaut is distinct from old.tva_code_defaut)
     and not exists (select 1 from public.tva_taux t where t.code = new.tva_code_defaut) then
    raise exception 'Code de TVA inconnu : %', new.tva_code_defaut
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.devis_catalogue_coherence()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_etab text;
begin
  if new.categorie_id is not null
     and (tg_op = 'INSERT'
          or new.categorie_id is distinct from old.categorie_id
          or new.etablissement_id is distinct from old.etablissement_id) then
    select c.etablissement_id into v_etab
      from public.devis_categories c
     where c.id = new.categorie_id;
    if not found or v_etab is distinct from new.etablissement_id then
      raise exception 'Cette catégorie n''appartient pas à l''établissement de la prestation'
        using errcode = '23514';
    end if;
  end if;
  if new.tva_code is not null
     and (tg_op = 'INSERT' or new.tva_code is distinct from old.tva_code)
     and not exists (select 1 from public.tva_taux t where t.code = new.tva_code) then
    raise exception 'Code de TVA inconnu : %', new.tva_code
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.devis_categories_coherence() from public, anon, authenticated;
revoke all on function public.devis_catalogue_coherence()  from public, anon, authenticated;

create or replace trigger trg_devis_categories_10_coherence
  before insert or update on public.devis_categories
  for each row execute function public.devis_categories_coherence();
create or replace trigger trg_devis_categories_updated_at
  before update on public.devis_categories
  for each row execute function public.set_updated_at();

create or replace trigger trg_devis_catalogue_10_coherence
  before insert or update on public.devis_catalogue
  for each row execute function public.devis_catalogue_coherence();
create or replace trigger trg_devis_catalogue_updated_at
  before update on public.devis_catalogue
  for each row execute function public.set_updated_at();

create or replace trigger trg_devis_modeles_updated_at
  before update on public.devis_modeles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. RLS et droits
-- -----------------------------------------------------------------------------
alter table public.devis_categories enable row level security;
alter table public.devis_catalogue  enable row level security;
alter table public.devis_modeles    enable row level security;

revoke all on table public.devis_categories from public, anon, authenticated;
revoke all on table public.devis_catalogue  from public, anon, authenticated;
revoke all on table public.devis_modeles    from public, anon, authenticated;
grant select, insert, update, delete on table public.devis_categories to authenticated;
grant select, insert, update, delete on table public.devis_catalogue  to authenticated;
grant select, insert, update, delete on table public.devis_modeles    to authenticated;
revoke truncate on table public.devis_categories, public.devis_catalogue, public.devis_modeles
  from anon, authenticated;

drop policy if exists devis_categories_select on public.devis_categories;
create policy devis_categories_select on public.devis_categories
  for select to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_categories_insert on public.devis_categories;
create policy devis_categories_insert on public.devis_categories
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_categories_update on public.devis_categories;
create policy devis_categories_update on public.devis_categories
  for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']))
  with check (user_can_access_etab(etablissement_id)
              and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_categories_delete on public.devis_categories;
create policy devis_categories_delete on public.devis_categories
  for delete to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_catalogue_select on public.devis_catalogue;
create policy devis_catalogue_select on public.devis_catalogue
  for select to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_catalogue_insert on public.devis_catalogue;
create policy devis_catalogue_insert on public.devis_catalogue
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_catalogue_update on public.devis_catalogue;
create policy devis_catalogue_update on public.devis_catalogue
  for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']))
  with check (user_can_access_etab(etablissement_id)
              and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_catalogue_delete on public.devis_catalogue;
create policy devis_catalogue_delete on public.devis_catalogue
  for delete to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_modeles_select on public.devis_modeles;
create policy devis_modeles_select on public.devis_modeles
  for select to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_modeles_insert on public.devis_modeles;
create policy devis_modeles_insert on public.devis_modeles
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_modeles_update on public.devis_modeles;
create policy devis_modeles_update on public.devis_modeles
  for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']))
  with check (user_can_access_etab(etablissement_id)
              and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

drop policy if exists devis_modeles_delete on public.devis_modeles;
create policy devis_modeles_delete on public.devis_modeles
  for delete to authenticated
  using (user_can_access_etab(etablissement_id)
         and public.user_peut_gerer('factures_groupes', array['consultant', 'patron']));

-- -----------------------------------------------------------------------------
-- 5. Commentaires
-- -----------------------------------------------------------------------------
comment on table public.devis_categories is
  'Catégories de devis par établissement (lot 4a, 02.12.2026). Droit factures_groupes.';
comment on table public.devis_catalogue is
  'Prestations du catalogue de devis par établissement (lot 4a). Copiées dans un devis, jamais relues par lui.';
comment on table public.devis_modeles is
  'Modèles de devis par établissement et type de groupe (lot 4a). Contenu sans client ni dates.';
