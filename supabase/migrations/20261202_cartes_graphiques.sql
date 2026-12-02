-- ════════════════════════════════════════════════════════════════════════════
-- Carte interactive par QR code, lots 0 et 1 (02.12.2026)
-- Audit : docs/AUDIT-CARTE-QR-INTERACTIVE-2026-12-02.md
--
-- La maison importe sa vraie carte graphique (PDF ou images). Chaque page
-- devient une image ; des zones invisibles posées dessus renvoient chacune à
-- un plat de Cartes & Recettes. La page publique /carte/<adresse> affiche les
-- images et, au toucher d'une zone, la fiche du plat pour le client.
--
-- Trois tables, toutes neuves : rien d'existant n'est modifié (expand seul).
--   cartes_graphiques        : une carte importée, son adresse publique, son état
--   cartes_graphiques_pages  : une page (image publique, dimensions d'origine)
--   cartes_graphiques_zones  : une zone en fractions de 0 à 1 de la page, un plat
--
-- Droits : lecture par l'équipe de l'établissement ; écriture par qui gère les
-- cartes (droit « Modifier » de Cartes & Recettes, même règle que
-- peutGererCartes côté écran, par user_peut_gerer). Les anonymes ne lisent
-- aucune de ces tables : leur seule porte est carte_publique(adresse), qui ne
-- rend qu'une liste blanche de champs.
--
-- Idempotente. Inverse : 20261202_cartes_graphiques.rollback.sql.
-- ════════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Tables
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.cartes_graphiques (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  -- La carte de Cartes & Recettes que cette carte graphique illustre : ses
  -- plats sont proposés en premier dans l'éditeur. Facultative.
  carte_id         text        references public.cartes(id) on delete set null,
  nom              text        not null default 'Carte' check (char_length(btrim(nom)) between 1 and 80),
  -- Adresse publique : /carte/<adresse>. Même forme que l'adresse de la
  -- commande par QR (3 à 40 caractères, minuscules, chiffres, traits d'union).
  adresse          text        unique
                               check (adresse is null or adresse ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  statut           text        not null default 'brouillon' check (statut in ('brouillon', 'publiee')),
  publiee_le       timestamptz,
  created_at       timestamptz not null default now(),
  -- Une carte publiée a toujours une adresse.
  constraint cartes_graphiques_publiee_adresse check (statut <> 'publiee' or adresse is not null),
  -- Cible des clés composées des pages et des zones : une page ou une zone
  -- ne peut pas appartenir à un autre établissement que sa carte.
  constraint cartes_graphiques_id_etab_key unique (id, etablissement_id)
);

create table if not exists public.cartes_graphiques_pages (
  id                 uuid        primary key default gen_random_uuid(),
  carte_graphique_id uuid        not null,
  etablissement_id   text        not null,
  ordre              integer     not null default 0,
  -- Image publique de la page (WebP produit à l'import), dans le stockage du
  -- projet. Jamais une adresse tierce.
  image_url          text        not null
                                 check (image_url ~ '^https://[a-z0-9.-]+/storage/v1/object/public/recette-photos/'),
  largeur            integer     not null check (largeur between 1 and 20000),
  hauteur            integer     not null check (hauteur between 1 and 20000),
  created_at         timestamptz not null default now(),
  constraint cartes_graphiques_pages_carte_fkey foreign key (carte_graphique_id, etablissement_id)
    references public.cartes_graphiques(id, etablissement_id) on delete cascade,
  constraint cartes_graphiques_pages_id_etab_key unique (id, etablissement_id)
);

create table if not exists public.cartes_graphiques_zones (
  id               uuid        primary key default gen_random_uuid(),
  page_id          uuid        not null,
  etablissement_id text        not null,
  x                numeric     not null check (x >= 0 and x <= 1),
  y                numeric     not null check (y >= 0 and y <= 1),
  largeur          numeric     not null check (largeur > 0 and largeur <= 1),
  hauteur          numeric     not null check (hauteur > 0 and hauteur <= 1),
  -- Le plat : nom, prix, photo, description et allergènes (calculés depuis ses
  -- recettes) viennent de lui. Zone sans plat : rien ne s'ouvre au toucher.
  plat_id          text        references public.plats(id) on delete set null,
  -- La fiche salle du plat, pour ses seuls accords. Facultative.
  fiche_salle_id   text        references public.fiches_salle(id) on delete set null,
  created_at       timestamptz not null default now(),
  constraint cartes_graphiques_zones_dans_la_page check (x + largeur <= 1.0001 and y + hauteur <= 1.0001),
  constraint cartes_graphiques_zones_page_fkey foreign key (page_id, etablissement_id)
    references public.cartes_graphiques_pages(id, etablissement_id) on delete cascade
);

-- Un index par clé étrangère.
create index if not exists idx_cartes_graphiques_etab        on public.cartes_graphiques(etablissement_id);
create index if not exists idx_cartes_graphiques_carte       on public.cartes_graphiques(carte_id) where carte_id is not null;
create index if not exists idx_cartes_graphiques_pages_carte on public.cartes_graphiques_pages(carte_graphique_id, etablissement_id);
create index if not exists idx_cartes_graphiques_pages_etab  on public.cartes_graphiques_pages(etablissement_id);
create index if not exists idx_cartes_graphiques_zones_page  on public.cartes_graphiques_zones(page_id, etablissement_id);
create index if not exists idx_cartes_graphiques_zones_etab  on public.cartes_graphiques_zones(etablissement_id);
create index if not exists idx_cartes_graphiques_zones_plat  on public.cartes_graphiques_zones(plat_id) where plat_id is not null;
create index if not exists idx_cartes_graphiques_zones_fiche on public.cartes_graphiques_zones(fiche_salle_id) where fiche_salle_id is not null;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Droits (RLS)
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.cartes_graphiques       enable row level security;
alter table public.cartes_graphiques_pages enable row level security;
alter table public.cartes_graphiques_zones enable row level security;

revoke all on table public.cartes_graphiques       from anon;
revoke all on table public.cartes_graphiques_pages from anon;
revoke all on table public.cartes_graphiques_zones from anon;
grant select, insert, update, delete on table public.cartes_graphiques       to authenticated;
grant select, insert, update, delete on table public.cartes_graphiques_pages to authenticated;
grant select, insert, update, delete on table public.cartes_graphiques_zones to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['cartes_graphiques', 'cartes_graphiques_pages', 'cartes_graphiques_zones'] loop
    execute format('drop policy if exists %I on public.%I', t || '_lecture', t);
    execute format('drop policy if exists %I on public.%I', t || '_ajout', t);
    execute format('drop policy if exists %I on public.%I', t || '_modif', t);
    execute format('drop policy if exists %I on public.%I', t || '_suppr', t);

    execute format($p$create policy %I on public.%I for select to authenticated
      using (public.user_can_access_etab(etablissement_id))$p$, t || '_lecture', t);

    execute format($p$create policy %I on public.%I for insert to authenticated
      with check (public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])))$p$, t || '_ajout', t);

    execute format($p$create policy %I on public.%I for update to authenticated
      using (public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])))
      with check (public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])))$p$, t || '_modif', t);

    execute format($p$create policy %I on public.%I for delete to authenticated
      using (public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])))$p$, t || '_suppr', t);
  end loop;
end
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Page publique : carte_publique(adresse)
--
-- Seule porte des anonymes. Rend, pour une carte publiée d'un établissement
-- actif dont la carte de Cartes & Recettes n'est ni masquée ni archivée :
--   pages    : image, dimensions, zones (fractions, plat, fiche)
--   plats    : nom, description, prix de vente, photo, recettes (identifiants),
--              rupture du jour (même règle que la commande par QR)
--   recettes : identifiant et allergènes seulement, recettes non archivées
--              (cachées comprises : cacher une préparation ne retire jamais un
--              allergène d'un plat servi). La page calcule les allergènes d'un
--              plat avec allergenesDuPlat, la règle de l'app : aucune seconde
--              règle ici.
--   accords  : par fiche salle, type, nom et région de chaque accord
-- Jamais : coût, marge, grammages, noms de recettes, notes de service, notes
-- de dressage, fournisseurs. Toute autre situation : « introuvable ».
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carte_publique(p_adresse text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_c    public.cartes_graphiques%rowtype;
  v_nom  text;
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
begin
  if p_adresse is null or lower(p_adresse) !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
    return jsonb_build_object('erreur', 'introuvable');
  end if;

  select * into v_c from public.cartes_graphiques
   where adresse = lower(p_adresse) and statut = 'publiee';
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;

  select e.nom into v_nom from public.etablissements e
   where e.id = v_c.etablissement_id and coalesce(e.actif, true);
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;

  if v_c.carte_id is not null and exists (
       select 1 from public.cartes k
        where k.id = v_c.carte_id
          and (coalesce(k.masquee, false) or coalesce(k.archive, false))) then
    return jsonb_build_object('erreur', 'introuvable');
  end if;

  return (
    with pg as (
      select p.id, p.ordre, p.image_url, p.largeur, p.hauteur, p.created_at
        from public.cartes_graphiques_pages p
       where p.carte_graphique_id = v_c.id
         and p.etablissement_id = v_c.etablissement_id
    ),
    zo as (
      select z.id, z.page_id, z.x, z.y, z.largeur, z.hauteur, z.plat_id, z.fiche_salle_id, z.created_at
        from public.cartes_graphiques_zones z
        join pg on pg.id = z.page_id
       where z.etablissement_id = v_c.etablissement_id
    ),
    pl as (
      select p.id, p.nom, p.description, p.prix_vente, p.photo_url
        from public.plats p
       where p.etablissement_id = v_c.etablissement_id
         and coalesce(p.actif, true)
         and p.id in (select zo.plat_id from zo where zo.plat_id is not null)
    ),
    pr as (
      select r.plat_id, r.recette_id, r.ordre
        from public.plat_recettes r
       where r.plat_id in (select pl.id from pl)
    ),
    rc as (
      select r.id, r.allergenes_ids
        from public.recettes r
       where r.id in (select pr.recette_id from pr)
         and r.statut is distinct from 'archivée'
    ),
    fs as (
      select f.id, f.accords
        from public.fiches_salle f
       where f.etablissement_id = v_c.etablissement_id
         and f.id in (select zo.fiche_salle_id from zo where zo.fiche_salle_id is not null)
    ),
    ru as (
      select distinct b.plat_id
        from public.caisse_boutons b
       where b.etablissement_id = v_c.etablissement_id
         and b.rupture_le = v_jour
         and b.plat_id in (select pl.id from pl)
    )
    select jsonb_build_object(
      'etablissement', v_nom,
      'nom', v_c.nom,
      'pages', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', pg.id,
                 'image', pg.image_url,
                 'largeur', pg.largeur,
                 'hauteur', pg.hauteur,
                 'zones', coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'id', zo.id, 'x', zo.x, 'y', zo.y,
                            'largeur', zo.largeur, 'hauteur', zo.hauteur,
                            'plat', zo.plat_id, 'fiche', zo.fiche_salle_id)
                          order by zo.y, zo.x, zo.created_at)
                     from zo where zo.page_id = pg.id
                 ), '[]'::jsonb))
               order by pg.ordre, pg.created_at)
          from pg
      ), '[]'::jsonb),
      'plats', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', pl.id,
                 'nom', pl.nom,
                 'description', nullif(btrim(coalesce(pl.description, '')), ''),
                 'prix', pl.prix_vente,
                 'photo', pl.photo_url,
                 'recettes', coalesce((
                   select jsonb_agg(pr.recette_id order by pr.ordre) from pr where pr.plat_id = pl.id
                 ), '[]'::jsonb),
                 'rupture', exists (select 1 from ru where ru.plat_id = pl.id)))
          from pl
      ), '[]'::jsonb),
      'recettes', coalesce((
        select jsonb_agg(jsonb_build_object('id', rc.id, 'allergenes', coalesce(to_jsonb(rc.allergenes_ids), '[]'::jsonb)))
          from rc
      ), '[]'::jsonb),
      'accords', coalesce((
        select jsonb_object_agg(fs.id, coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'type', a.value ->> 'type',
                          'nom', a.value ->> 'nom',
                          'region', nullif(a.value ->> 'region', '')))
                   from jsonb_array_elements(
                          case when jsonb_typeof(fs.accords) = 'array' then fs.accords else '[]'::jsonb end) a
                  where jsonb_typeof(a.value) = 'object'
                    and coalesce(btrim(a.value ->> 'nom'), '') <> ''
               ), '[]'::jsonb))
          from fs
      ), '{}'::jsonb)
    )
  );
end;
$$;

comment on function public.carte_publique(text) is
  'Carte interactive publique (/carte/<adresse>) : pages, zones, plats (nom, description, prix de vente, photo, recettes, rupture du jour), allergènes des recettes non archivées, accords des fiches salle. Liste blanche, introuvable sinon.';

revoke all on function public.carte_publique(text) from public, anon, authenticated;
grant execute on function public.carte_publique(text) to anon, authenticated;
