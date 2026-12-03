-- ════════════════════════════════════════════════════════════════════════════
-- Carte interactive par QR code, lot 3 : le service (02.12.2026)
-- Brief : briefs/BRIEF-CARTE-QR-LOT3-2026-12-02.md
--
-- Trois ajouts, tous en expand : rien de ce que le front en ligne lit n'est
-- retiré ni renommé.
--
-- 1. Deux interrupteurs de la commande par QR, éteints pour toutes les
--    maisons : caisse_commande_qr_parametres.appel_serveur et
--    .demande_addition (Réglages > Caisse > Commande par QR). Éteint : la
--    carte ne montre pas le geste et la base le refuse.
--
-- 2. Les appels d'une table : « Appeler le serveur » et « Demander
--    l'addition », depuis la carte ouverte par le QR d'une table.
--      caisse_appels_table           un appel : maison, table, type, créé le,
--                                    traité le, traité par. Lecture par
--                                    l'équipe de la maison ; aucune écriture
--                                    par l'API. Publiée en temps réel.
--      caisse_appels_table_sources   l'appareil et l'empreinte de la source
--                                    réseau de chaque appel, pour les
--                                    plafonds. Aucun droit pour l'API.
--      carte_appeler(adresse, jeton, type, appareil)
--                                    ANONYME, security definer. Le jeton
--                                    d'une table active de la maison de la
--                                    carte est obligatoire. Au plus un appel
--                                    ouvert par table et par type (un second
--                                    envoi rend « deja »), plafonds par
--                                    appareil, par source réseau et par
--                                    maison, expiration à 30 minutes. Jeton
--                                    faux, d'une autre maison ou interrupteur
--                                    éteint : la même réponse neutre.
--      caisse_appel_traiter(id)      « C'est fait », pour qui a la caisse de
--                                    la maison (caisse_peut_utiliser).
--
-- 3. La carte choisie selon l'heure : cartes_graphiques.plages, au format des
--    plages de la commande par QR (au plus 4 { de, a } en heure de Zurich,
--    tous les jours). carte_publique(adresse, jeton) garde sa signature
--    (create or replace) et rend en plus :
--      adresse   l'adresse de la carte rendue ;
--      cartes    les cartes publiées de la maison [{ adresse, nom }], pour
--                passer de l'une à l'autre ;
--      servir    l'adresse de la carte à montrer à cette heure : la carte
--                demandée quand elle n'a pas de plage ou qu'aucune plage
--                d'une carte publiée ne couvre l'heure, sinon celle dont une
--                plage la couvre (la demandée d'abord). Aucun QR imprimé ne
--                change : la page suit « servir » à sa première lecture ;
--      appels    { serveur, addition } : les gestes permis, avec le jeton
--                d'une table seulement (null sans table).
--
-- À appliquer hors service, après 20261202_carte_qr_tables.sql et avant le
-- front du lot 3. Idempotente. Inverse : 20261202b_carte_qr_service.rollback.sql
-- (front du lot 3 retiré d'abord). Essai : base jetable sans réseau
-- (supabase/essais/), jamais sur la prod.
-- ════════════════════════════════════════════════════════════════════════════

-- Une écriture concurrente sur les réglages ou les cartes ne doit jamais faire
-- attendre la caisse derrière cette migration : sans verrou en 5 s, elle
-- échoue et se rejoue.
set local lock_timeout = '5s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Les deux interrupteurs (éteints partout)
-- ─────────────────────────────────────────────────────────────────────────────

-- Défaut constant : aucune réécriture de la table.
alter table public.caisse_commande_qr_parametres
  add column if not exists appel_serveur boolean not null default false;
alter table public.caisse_commande_qr_parametres
  add column if not exists demande_addition boolean not null default false;

comment on column public.caisse_commande_qr_parametres.appel_serveur is
  'Carte par QR (lot 3) : « Appeler le serveur » depuis la carte ouverte par le QR d''une table. Éteint par défaut.';
comment on column public.caisse_commande_qr_parametres.demande_addition is
  'Carte par QR (lot 3) : « Demander l''addition » depuis la carte ouverte par le QR d''une table. Éteint par défaut.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Les plages horaires d'une carte graphique
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.cartes_graphiques
  add column if not exists plages jsonb not null default '[]'::jsonb;

-- Même règle que les plages de la commande par QR (caisse_qr_plages_valides,
-- exécutable par authenticated, qui écrit les cartes).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cartes_graphiques_plages_forme') then
    alter table public.cartes_graphiques
      add constraint cartes_graphiques_plages_forme check (public.caisse_qr_plages_valides(plages));
  end if;
end $$;

comment on column public.cartes_graphiques.plages is
  'Carte par QR (lot 3) : plages horaires de la carte, heure de Zurich, tous les jours ([{ de, a }], au plus 4). Quand la maison a plusieurs cartes publiées, l''adresse de chacune sert celle dont une plage couvre l''heure. Vide : la carte s''affiche depuis son adresse à toute heure.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Les appels d'une table
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.caisse_appels_table (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  -- Une table retirée du plan emporte ses appels : ils ne servent plus.
  table_id         text        not null references public.salle_tables(id) on delete cascade,
  -- Nom de la table au moment de l'appel.
  table_nom        text        not null,
  type             text        not null,
  created_at       timestamptz not null default now(),
  -- Ouvert tant que traite_at est vide. Expiré : fermé par la base au bout de
  -- 30 minutes sans « C'est fait » (expire vrai, traite_par vide).
  traite_at        timestamptz,
  traite_par       text        references public.profiles(id) on delete set null,
  expire           boolean     not null default false
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'caisse_appels_table_type') then
    alter table public.caisse_appels_table
      add constraint caisse_appels_table_type check (type in ('serveur', 'addition'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'caisse_appels_table_forme') then
    alter table public.caisse_appels_table
      add constraint caisse_appels_table_forme check (
        char_length(table_nom) between 1 and 60
        and (not expire or traite_at is not null)
        and (traite_par is null or traite_at is not null)
      );
  end if;
end $$;

-- Au plus un appel ouvert par table et par type.
create unique index if not exists uq_caisse_appels_table_ouvert
  on public.caisse_appels_table(table_id, type) where traite_at is null;
-- L'accueil de la caisse : les appels ouverts d'une maison.
create index if not exists idx_caisse_appels_table_ouverts
  on public.caisse_appels_table(etablissement_id, created_at) where traite_at is null;
-- Plafonds et purge.
create index if not exists idx_caisse_appels_table_etab_date
  on public.caisse_appels_table(etablissement_id, created_at);
-- Clés étrangères.
create index if not exists idx_caisse_appels_table_table on public.caisse_appels_table(table_id);
create index if not exists idx_caisse_appels_table_traite_par
  on public.caisse_appels_table(traite_par) where traite_par is not null;

alter table public.caisse_appels_table enable row level security;

drop policy if exists caisse_appels_table_select on public.caisse_appels_table;
create policy caisse_appels_table_select on public.caisse_appels_table
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

-- Les droits par défaut du projet (TRUNCATE compris) sont retirés : seule la
-- lecture reste, sous la policy.
revoke all on table public.caisse_appels_table from anon, authenticated;
grant select on table public.caisse_appels_table to authenticated;

comment on table public.caisse_appels_table is
  'Carte par QR (lot 3) : appels d''une table depuis sa carte (serveur, addition). Ouvert tant que traite_at est vide, 30 minutes au plus. Écriture par carte_appeler et caisse_appel_traiter seulement.';

create table if not exists public.caisse_appels_table_sources (
  appel_id          uuid        primary key references public.caisse_appels_table(id) on delete cascade,
  etablissement_id  text        not null references public.etablissements(id) on delete cascade,
  appareil          text        not null,
  -- md5 de cf-connecting-ip et de la maison, quand la passerelle le pose.
  source_empreinte  text,
  created_at        timestamptz not null default now()
);
create index if not exists idx_caisse_appels_sources_appareil
  on public.caisse_appels_table_sources(appareil, created_at);
create index if not exists idx_caisse_appels_sources_source
  on public.caisse_appels_table_sources(source_empreinte, created_at) where source_empreinte is not null;
create index if not exists idx_caisse_appels_sources_etab
  on public.caisse_appels_table_sources(etablissement_id);

alter table public.caisse_appels_table_sources enable row level security;
revoke all on table public.caisse_appels_table_sources from anon, authenticated;

comment on table public.caisse_appels_table_sources is
  'Carte par QR (lot 3) : appareil et empreinte de la source réseau de chaque appel, pour les plafonds. Aucun droit pour l''API.';

-- Temps réel : l'accueil de la caisse voit l'appel arriver.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'caisse_appels_table'
     ) then
    alter publication supabase_realtime add table public.caisse_appels_table;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Appeler depuis la carte (anonyme)
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carte_appeler(
  p_adresse  text,
  p_jeton    text,
  p_type     text,
  p_appareil text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_neutre    constant jsonb := jsonb_build_object('erreur', 'indisponible');
  v_etab      text;
  v_table_id  text;
  v_table_nom text;
  v_p         public.caisse_commande_qr_parametres%rowtype;
  v_appareil  text;
  v_ip        text;
  v_source    text;
  v_n         int;
  v_id        uuid;
begin
  -- Forme du geste et de l'appareil, avant toute lecture : ces refus ne
  -- disent rien de la maison ni du jeton.
  if p_type is null or p_type not in ('serveur', 'addition') then
    return jsonb_build_object('erreur', 'type');
  end if;
  v_appareil := lower(btrim(coalesce(p_appareil, '')));
  if v_appareil !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('erreur', 'appareil');
  end if;

  -- Adresse et jeton. À partir d'ici, tout refus rend la même réponse
  -- neutre : rien ne dit si un jeton existe, ni si le geste est allumé.
  if p_adresse is null or lower(p_adresse) !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'
     or p_jeton is null or p_jeton !~ '^[A-Za-z0-9_-]{22,64}$' then
    return v_neutre;
  end if;

  -- La carte publiée de l'adresse, d'une maison active, ni masquée ni archivée.
  select g.etablissement_id into v_etab
    from public.cartes_graphiques g
    join public.etablissements e on e.id = g.etablissement_id and coalesce(e.actif, true)
    left join public.cartes k on k.id = g.carte_id
   where g.adresse = lower(p_adresse) and g.statut = 'publiee'
     and not coalesce(k.masquee, false) and not coalesce(k.archive, false);
  if v_etab is null then
    return v_neutre;
  end if;

  -- La table du jeton : active, d'une salle active, de cette maison.
  select st.id, st.nom into v_table_id, v_table_nom
    from public.salle_tables st
    left join public.salles s on s.id = st.salle_id and s.etablissement_id = st.etablissement_id
   where st.jeton_qr = p_jeton
     and st.etablissement_id = v_etab
     and coalesce(st.actif, true)
     and (st.salle_id is null or coalesce(s.actif, true));
  if v_table_id is null then
    return v_neutre;
  end if;

  -- L'interrupteur du geste (Réglages > Caisse > Commande par QR).
  select * into v_p from public.caisse_commande_qr_parametres where etablissement_id = v_etab;
  if not found
     or (p_type = 'serveur' and not v_p.appel_serveur)
     or (p_type = 'addition' and not v_p.demande_addition) then
    return v_neutre;
  end if;

  -- Un appel à la fois par maison, une fois la forme vérifiée : les plafonds
  -- se comptent juste.
  perform pg_advisory_xact_lock(hashtextextended('carte_appel:' || v_etab, 0));

  -- Expiration : un appel ouvert depuis plus de 30 minutes est fermé
  -- d'office ; il ne compte plus et ne s'affiche plus.
  update public.caisse_appels_table
     set traite_at = now(), expire = true
   where etablissement_id = v_etab and traite_at is null
     and created_at < now() - interval '30 minutes';

  -- Déjà prévenu : un appel de ce type attend à cette table.
  if exists (select 1 from public.caisse_appels_table
              where table_id = v_table_id and type = p_type and traite_at is null) then
    return jsonb_build_object('ok', true, 'deja', true);
  end if;

  -- Plafonds. Appareil : 2 appels par minute, 10 par heure.
  select count(*) into v_n from public.caisse_appels_table_sources
   where appareil = v_appareil and created_at > now() - interval '1 minute';
  if v_n >= 2 then
    return jsonb_build_object('erreur', 'trop_vite');
  end if;
  select count(*) into v_n from public.caisse_appels_table_sources
   where appareil = v_appareil and created_at > now() - interval '1 hour';
  if v_n >= 10 then
    return jsonb_build_object('erreur', 'trop_vite');
  end if;

  -- Source réseau : l'adresse posée par la passerelle dans cf-connecting-ip
  -- (x-forwarded-for, que le client peut écrire, n'est pas lu). Un Wi-Fi
  -- partagé par la salle : plafond large, 10 appels par minute.
  begin
    v_ip := nullif(btrim(coalesce(current_setting('request.headers', true)::json->>'cf-connecting-ip', '')), '');
  exception when others then
    v_ip := null;
  end;
  if v_ip is not null then
    v_source := md5(v_ip || ':' || v_etab);
    select count(*) into v_n from public.caisse_appels_table_sources
     where source_empreinte = v_source and created_at > now() - interval '1 minute';
    if v_n >= 10 then
      return jsonb_build_object('erreur', 'trop_vite');
    end if;
  end if;

  -- Maison : 20 appels par minute, 60 ouverts au plus.
  select count(*) into v_n from public.caisse_appels_table
   where etablissement_id = v_etab and created_at > now() - interval '1 minute';
  if v_n >= 20 then
    return jsonb_build_object('erreur', 'occupe');
  end if;
  select count(*) into v_n from public.caisse_appels_table
   where etablissement_id = v_etab and traite_at is null;
  if v_n >= 60 then
    return jsonb_build_object('erreur', 'occupe');
  end if;

  begin
    insert into public.caisse_appels_table (etablissement_id, table_id, table_nom, type)
    values (v_etab, v_table_id, left(v_table_nom, 60), p_type)
    returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('ok', true, 'deja', true);
  end;

  insert into public.caisse_appels_table_sources (appel_id, etablissement_id, appareil, source_empreinte)
  values (v_id, v_etab, v_appareil, v_source);

  -- Purge : rien ne reste plus de 30 jours (les sources suivent en cascade).
  delete from public.caisse_appels_table
   where etablissement_id = v_etab and created_at < now() - interval '30 days';

  return jsonb_build_object('ok', true);
end;
$$;

comment on function public.carte_appeler(text, text, text, text) is
  'Carte par QR (lot 3) : « Appeler le serveur » (serveur) ou « Demander l''addition » (addition) depuis la carte ouverte par le QR d''une table. Rend { ok } ou { ok, deja } ; indisponible pour une adresse, un jeton ou un geste éteint, sans dire lequel.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. « C'est fait » (l'équipe)
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.caisse_appel_traiter(p_appel_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := auth.uid()::text;
  v_a   public.caisse_appels_table%rowtype;
begin
  if v_uid is null then
    raise exception 'caisse: acces refuse' using errcode = '42501';
  end if;
  select * into v_a from public.caisse_appels_table where id = p_appel_id for update;
  if not found then
    raise exception 'appel: introuvable';
  end if;
  if public.caisse_peut_utiliser(v_a.etablissement_id) is not true then
    raise exception 'caisse: acces refuse' using errcode = '42501';
  end if;
  if v_a.traite_at is not null then
    return jsonb_build_object('deja', true, 'expire', v_a.expire);
  end if;
  update public.caisse_appels_table
     set traite_at = now(), traite_par = v_uid
   where id = v_a.id;
  return jsonb_build_object('ok', true);
end;
$$;

comment on function public.caisse_appel_traiter(uuid) is
  'Carte par QR (lot 3) : « C''est fait » sur un appel de table, pour qui a la caisse de la maison.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. La carte publique : cartes de la maison, carte selon l'heure, gestes
--
-- Reprise de 20261202_carte_qr_tables.sql (corps vérifié égal à la
-- production le 02.12.2026, md5 99cbcc30635fee31b4fe7a4f67c558a8). Même
-- signature : create or replace, aucun appel actuel ne casse. Ajouts :
-- adresse, cartes, servir, appels.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carte_publique(p_adresse text, p_jeton text default null)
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
  v_table    text;
  v_commande text;
  v_appels   jsonb;
  v_servir   text;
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

  -- Table (lot 2) : le jeton du QR d'une table active de cette maison. Un
  -- jeton faux, d'une autre maison ou d'une table retirée donne la carte sans
  -- table, exactement comme sans jeton : la réponse ne dit jamais si un jeton
  -- existe.
  if p_jeton ~ '^[A-Za-z0-9_-]{22,64}$' then
    select st.nom into v_table
      from public.salle_tables st
      left join public.salles s on s.id = st.salle_id and s.etablissement_id = st.etablissement_id
     where st.jeton_qr = p_jeton
       and st.etablissement_id = v_c.etablissement_id
       and coalesce(st.actif, true)
       and (st.salle_id is null or coalesce(s.actif, true));
  end if;

  -- Commande par QR (lot 2) : son adresse, seulement pour une table reconnue
  -- par son jeton, quand la maison l'a allumée et qu'elle est ouverte à cette
  -- heure. Sinon rien : la page ne montre aucun bouton, et
  -- commande_qr_envoyer refuse de toute façon une commande éteinte.
  -- Gestes (lot 3) : avec le jeton d'une table seulement, les deux
  -- interrupteurs de la maison ; carte_appeler les revérifie.
  if v_table is not null then
    select q.slug into v_commande
      from public.caisse_commande_qr_parametres q
     where q.etablissement_id = v_c.etablissement_id
       and q.actif and q.slug is not null
       and public.caisse_qr_ouvert(q.plages, now());
    select jsonb_build_object('serveur', q.appel_serveur, 'addition', q.demande_addition) into v_appels
      from public.caisse_commande_qr_parametres q
     where q.etablissement_id = v_c.etablissement_id;
    v_appels := coalesce(v_appels, jsonb_build_object('serveur', false, 'addition', false));
  end if;

  -- Carte selon l'heure (lot 3). Une carte sans plage s'affiche toujours
  -- depuis son adresse. Une carte qui a des plages cède la place, quand
  -- aucune des siennes ne couvre l'heure de Zurich, à une autre carte publiée
  -- de la maison dont une plage la couvre (la plus ancienne d'abord) ; sans
  -- elle, elle reste. Miroir de carteServie() dans src/carte/regles.js.
  if jsonb_array_length(v_c.plages) > 0 and not public.caisse_qr_ouvert(v_c.plages, now()) then
    select g.adresse into v_servir
      from public.cartes_graphiques g
      left join public.cartes k on k.id = g.carte_id
     where g.etablissement_id = v_c.etablissement_id
       and g.statut = 'publiee' and g.adresse is not null and g.id <> v_c.id
       and not coalesce(k.masquee, false) and not coalesce(k.archive, false)
       and jsonb_array_length(g.plages) > 0
       and public.caisse_qr_ouvert(g.plages, now())
     order by g.created_at, g.id
     limit 1;
  end if;
  v_servir := coalesce(v_servir, v_c.adresse);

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
    ),
    ca as (
      select g.adresse, g.nom, g.created_at, g.id
        from public.cartes_graphiques g
        left join public.cartes k on k.id = g.carte_id
       where g.etablissement_id = v_c.etablissement_id
         and g.statut = 'publiee' and g.adresse is not null
         and not coalesce(k.masquee, false) and not coalesce(k.archive, false)
    )
    select jsonb_build_object(
      'etablissement', v_nom,
      'nom', v_c.nom,
      'adresse', v_c.adresse,
      'servir', v_servir,
      'table', v_table,
      'commande', v_commande,
      'appels', v_appels,
      'cartes', coalesce((
        select jsonb_agg(jsonb_build_object('adresse', ca.adresse, 'nom', ca.nom) order by ca.created_at, ca.id)
          from ca
      ), '[]'::jsonb),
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

comment on function public.carte_publique(text, text) is
  'Carte interactive publique (/carte/<adresse>?t=<jeton>) : pages, zones, plats (nom, description, prix de vente, photo, recettes, rupture du jour), allergènes des recettes non archivées, accords des fiches salle, nom de la table du jeton, et avec ce jeton seulement l''adresse de la commande par QR ouverte et les gestes permis. Rend aussi les cartes publiées de la maison et la carte à servir à cette heure (servir). Liste blanche, introuvable sinon.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Droits d'exécution et signatures uniques
-- ─────────────────────────────────────────────────────────────────────────────

revoke all on function public.carte_publique(text, text) from public, anon, authenticated;
revoke all on function public.carte_appeler(text, text, text, text) from public, anon, authenticated;
revoke all on function public.caisse_appel_traiter(uuid) from public, anon, authenticated;

grant execute on function public.carte_publique(text, text) to anon, authenticated;
grant execute on function public.carte_appeler(text, text, text, text) to anon, authenticated;
grant execute on function public.caisse_appel_traiter(uuid) to authenticated;

-- PostgREST résout un appel par nom et par arguments : une seconde signature
-- rendrait les appels ambigus.
do $$
declare
  v_doubles text;
begin
  select string_agg(p.proname || ' (' || n || ')', ', ') into v_doubles
    from (select proname, count(*) as n from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('carte_publique', 'carte_appeler', 'caisse_appel_traiter')
           group by proname) p
   where p.n <> 1;
  if v_doubles is not null then
    raise exception 'carte_qr_service: signature en double : %', v_doubles;
  end if;
end $$;

notify pgrst, 'reload schema';
