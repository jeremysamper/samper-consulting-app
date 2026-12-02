-- ════════════════════════════════════════════════════════════════════════════
-- Carte interactive par QR code, lot 2 : la diffusion (02.12.2026)
-- Brief : briefs/BRIEF-CARTE-QR-LOT2-2026-12-02.md
--
-- Un QR par table. Chaque table du plan de salle reçoit un jeton permanent,
-- tiré au hasard par la base (18 octets, 144 bits, en base64 pour adresse :
-- 24 signes). Le QR imprimé sur le chevalet porte /carte/<adresse>?t=<jeton> :
-- la carte sait alors à quelle table elle est lue. Une nouvelle carte publiée
-- ne change aucun QR (adresse + jeton, rien d'autre).
--
--   salle_tables.jeton_qr        rempli pour chaque table existante et à la
--                                création, unique. Les anonymes n'ont aucun
--                                droit sur salle_tables : ils ne le lisent
--                                jamais. Seule la base l'écrit (déclencheur) :
--                                un client ne peut ni le choisir à la
--                                création ni le modifier.
--   salle_table_changer_qr(id)   « Changer le QR de cette table » (QR volé) :
--                                un jeton neuf, l'ancien QR ne mène plus à
--                                la table. Droits de l'appelant (security
--                                invoker) : la policy salle_tables_update
--                                décide, comme pour toute écriture du plan
--                                (Prévisions, droit Modifier).
--
-- Trois fonctions publiques reçoivent un paramètre p_jeton text default null.
-- Ajouter un paramètre créerait une seconde signature, et PostgREST refuserait
-- alors l'appel ambigu du front en ligne : chacune est donc retirée puis
-- recréée dans cette même transaction. L'appel d'aujourd'hui, par nom et sans
-- p_jeton, reste valide et rend la même réponse, plus un champ « table » (et
-- « commande » pour la carte) à null.
--   carte_publique(adresse, jeton)      rend aussi le nom de la table quand le
--                                       jeton est celui d'une table active de
--                                       la maison de cette carte, et, avec ce
--                                       jeton seulement, l'adresse de la
--                                       commande par QR quand elle est allumée
--                                       et ouverte.
--   commande_qr_carte(slug, jeton)      rend aussi le nom de la table.
--   commande_qr_envoyer(..., jeton)     le jeton remplace le nom tapé ; la
--                                       commande attend toujours « à
--                                       valider » au bar.
-- Un jeton faux ou d'une autre maison donne la même réponse que sans jeton :
-- rien ne dit si un jeton existe.
--
-- Expand seul : une colonne, quatre fonctions et un déclencheur neufs, trois
-- fonctions élargies. Rien n'est retiré de ce que le front en ligne lit.
-- À appliquer hors service (la colonne réécrit salle_tables sous verrou),
-- après 20261202_cartes_graphiques.sql et avant le front du lot 2.
-- Idempotente. Inverse : 20261202_carte_qr_tables.rollback.sql (front du
-- lot 2 retiré d'abord).
-- ════════════════════════════════════════════════════════════════════════════

-- Une écriture concurrente sur le plan ne doit jamais faire attendre la caisse
-- derrière cette migration : sans verrou en 5 s, elle échoue et se rejoue.
set local lock_timeout = '5s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Le jeton d'une table
-- ─────────────────────────────────────────────────────────────────────────────

-- 18 octets aléatoires (pgcrypto), en base64 pour adresse : 24 signes parmi
-- A-Z a-z 0-9 - _, sans « = » (18 est un multiple de 3).
create or replace function public.salle_table_jeton_neuf()
returns text
language sql
volatile
set search_path = public, pg_temp
as $$
  select translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
$$;

comment on function public.salle_table_jeton_neuf() is
  'Carte par QR (lot 2) : jeton neuf d''une table, 144 bits aléatoires en base64 pour adresse (24 signes).';

revoke all on function public.salle_table_jeton_neuf() from public, anon;
grant execute on function public.salle_table_jeton_neuf() to authenticated, service_role;

-- Volatile : à l'ajout de la colonne, chaque table existante reçoit son propre
-- jeton (la table est réécrite, sans aucun événement temps réel).
alter table public.salle_tables
  add column if not exists jeton_qr text default public.salle_table_jeton_neuf();

-- Rejouée : une ligne restée sans jeton en reçoit un (le déclencheur posé
-- plus bas laisse passer l'écriture de la base, marquée par le réglage local).
select set_config('app.salle_table_qr', 'neuf', true);
update public.salle_tables set jeton_qr = public.salle_table_jeton_neuf() where jeton_qr is null;
select set_config('app.salle_table_qr', '', true);

alter table public.salle_tables alter column jeton_qr set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'salle_tables_jeton_qr_forme') then
    alter table public.salle_tables
      add constraint salle_tables_jeton_qr_forme check (jeton_qr ~ '^[A-Za-z0-9_-]{22,64}$');
  end if;
end $$;

create unique index if not exists uq_salle_tables_jeton_qr on public.salle_tables(jeton_qr);

comment on column public.salle_tables.jeton_qr is
  'Carte par QR (lot 2) : jeton permanent du QR de la table (/carte/<adresse>?t=<jeton>). Posé par la base seule ; changé par salle_table_changer_qr. Jamais lu par les anonymes.';

-- Seule la base écrit le jeton. À la création, la valeur envoyée par le client
-- est ignorée et remplacée par un jeton neuf. Ensuite, le changer est refusé,
-- sauf à salle_table_changer_qr (et à une migration) qui posent le réglage
-- local app.salle_table_qr. Les clients de l'API ne peuvent pas poser ce
-- réglage : set_config n'est pas exposé par PostgREST.
create or replace function public.salle_tables_jeton_qr_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.jeton_qr is null or coalesce(current_setting('app.salle_table_qr', true), '') <> 'neuf' then
      new.jeton_qr := public.salle_table_jeton_neuf();
    end if;
    return new;
  end if;
  if new.jeton_qr is distinct from old.jeton_qr
     and coalesce(current_setting('app.salle_table_qr', true), '') <> 'neuf' then
    raise exception 'salle_tables: le QR d''une table se change par « Changer le QR »'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.salle_tables_jeton_qr_garde() from public, anon, authenticated;

drop trigger if exists trg_salle_tables_jeton_qr on public.salle_tables;
create trigger trg_salle_tables_jeton_qr
  before insert or update of jeton_qr on public.salle_tables
  for each row execute function public.salle_tables_jeton_qr_garde();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. « Changer le QR de cette table »
-- ─────────────────────────────────────────────────────────────────────────────

-- Droits de l'appelant : sans le droit d'écrire cette table (policy
-- salle_tables_update), aucune ligne n'est touchée et l'appel est refusé.
-- Rend le jeton neuf, pour réimprimer le chevalet tout de suite.
create or replace function public.salle_table_changer_qr(p_table_id text)
returns text
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  v_jeton text;
begin
  perform set_config('app.salle_table_qr', 'neuf', true);
  update public.salle_tables
     set jeton_qr = public.salle_table_jeton_neuf(), updated_at = now()
   where id = p_table_id
  returning jeton_qr into v_jeton;
  perform set_config('app.salle_table_qr', '', true);
  if v_jeton is null then
    raise exception 'salle_tables: table introuvable ou droit manquant' using errcode = '42501';
  end if;
  return v_jeton;
end;
$$;

comment on function public.salle_table_changer_qr(text) is
  'Carte par QR (lot 2) : jeton neuf pour une table (QR volé ou perdu). Droits de l''appelant : policy salle_tables_update.';

revoke all on function public.salle_table_changer_qr(text) from public, anon, authenticated;
grant execute on function public.salle_table_changer_qr(text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. La carte publique connaît la table
--
-- Reprise de 20261202_cartes_graphiques.sql. Ajouts : p_jeton ; « table »
-- (nom de la table, ou null) ; « commande » (adresse de la commande par QR
-- quand elle est allumée et ouverte, ou null).
-- L'adresse de la commande ne sort qu'avec le jeton d'une table de la maison.
-- La carte sans jeton est faite pour le site du restaurant (widget) : elle
-- ne doit pas livrer l'adresse de la commande, tirée au hasard pour qu'on ne
-- puisse pas commander de chez soi.
-- ─────────────────────────────────────────────────────────────────────────────

drop function if exists public.carte_publique(text);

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
  if v_table is not null then
    select q.slug into v_commande
      from public.caisse_commande_qr_parametres q
     where q.etablissement_id = v_c.etablissement_id
       and q.actif and q.slug is not null
       and public.caisse_qr_ouvert(q.plages, now());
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
      'table', v_table,
      'commande', v_commande,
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
  'Carte interactive publique (/carte/<adresse>?t=<jeton>) : pages, zones, plats (nom, description, prix de vente, photo, recettes, rupture du jour), allergènes des recettes non archivées, accords des fiches salle, nom de la table du jeton, et avec ce jeton seulement l''adresse de la commande par QR ouverte. Liste blanche, introuvable sinon.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. La commande par QR connaît la table
--
-- Reprise de 20261122_carte_boissons_formats.sql (empreintes des corps
-- vérifiées égales à la production le 02.12.2026). Ajouts : p_jeton ;
-- commande_qr_carte rend « table » ; commande_qr_envoyer prend la table du
-- jeton à la place du nom tapé.
-- ─────────────────────────────────────────────────────────────────────────────

drop function if exists public.commande_qr_carte(text);

create or replace function public.commande_qr_carte(p_slug text, p_jeton text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_p      public.caisse_commande_qr_parametres%rowtype;
  v_nom    text;
  v_ouvert boolean;
  v_table  text;
begin
  if p_slug is null or lower(p_slug) !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
    return jsonb_build_object('erreur', 'introuvable');
  end if;
  select * into v_p from public.caisse_commande_qr_parametres
   where slug = lower(p_slug) and actif;
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;
  select e.nom into v_nom from public.etablissements e
   where e.id = v_p.etablissement_id and coalesce(e.actif, true);
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;

  -- Table (lot 2) : connue par le jeton du QR de la table, quand la page le
  -- porte. Jeton faux ou d'une autre maison : rien, la page demande la table.
  if p_jeton ~ '^[A-Za-z0-9_-]{22,64}$' then
    select st.nom into v_table
      from public.salle_tables st
      left join public.salles s on s.id = st.salle_id and s.etablissement_id = st.etablissement_id
     where st.jeton_qr = p_jeton
       and st.etablissement_id = v_p.etablissement_id
       and coalesce(st.actif, true)
       and (st.salle_id is null or coalesce(s.actif, true));
  end if;

  v_ouvert := public.caisse_qr_ouvert(v_p.plages, now());
  if not v_ouvert then
    return jsonb_build_object('etablissement', v_nom, 'ouvert', false, 'plages', v_p.plages, 'table', v_table,
                              'categories', '[]'::jsonb, 'produits', '[]'::jsonb);
  end if;

  return (
    with a as (
      select * from public.caisse_qr_articles(v_p.etablissement_id, v_p.categories) x where not x.en_rupture
    )
    select jsonb_build_object(
      'etablissement', v_nom,
      'ouvert', true,
      'plages', v_p.plages,
      'table', v_table,
      'categories', coalesce((
        select jsonb_agg(jsonb_build_object('id', c.id, 'nom', c.nom) order by c.ordre, c.nom)
          from public.caisse_categories c
         where c.etablissement_id = v_p.etablissement_id
           and exists (select 1 from a where a.categorie_id = c.id)
      ), '[]'::jsonb),
      'produits', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', a.plat_id, 'nom', a.nom, 'prix', a.prix,
                 'categorie_id', a.categorie_id, 'photo', a.photo_url,
                 'formats', coalesce((
                   select jsonb_agg(jsonb_build_object('id', f.id, 'libelle', f.libelle, 'prix', f.prix)
                                    order by f.ordre, f.libelle)
                     from public.plat_formats f
                    where f.plat_id = a.plat_id and f.etablissement_id = v_p.etablissement_id
                 ), '[]'::jsonb))
               order by a.categorie_id, b.ordre nulls last, a.nom)
          from a
          left join public.caisse_boutons b on b.plat_id = a.plat_id and b.etablissement_id = v_p.etablissement_id
      ), '[]'::jsonb)
    )
  );
end;
$$;

drop function if exists public.commande_qr_envoyer(text, text, boolean, text, jsonb, text);

create or replace function public.commande_qr_envoyer(
  p_slug      text,
  p_table     text,
  p_au_bar    boolean,
  p_prenom    text,
  p_lignes    jsonb,
  p_appareil  text,
  p_jeton     text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_p         public.caisse_commande_qr_parametres%rowtype;
  v_prenom    text;
  v_table     text;
  v_table_id  text;
  v_table_nom text;
  v_au_bar    boolean := coalesce(p_au_bar, false);
  v_appareil  text;
  v_ip        text;
  v_source    text;
  v_n         int;
  v_lignes    jsonb;
  v_total     numeric;
  v_absents   jsonb;
  v_panier    jsonb;
  v_ouverts   jsonb;
  v_rupture   jsonb;
  v_formats   jsonb;
  v_articles  int;
  v_id        uuid;
begin
  -- Forme de l'adresse, puis la maison (inconnue ou éteinte : même réponse).
  if p_slug is null or lower(p_slug) !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
    return jsonb_build_object('erreur', 'introuvable');
  end if;
  select * into v_p from public.caisse_commande_qr_parametres
   where slug = lower(p_slug) and actif;
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;
  perform 1 from public.etablissements e where e.id = v_p.etablissement_id and coalesce(e.actif, true);
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;

  if not public.caisse_qr_ouvert(v_p.plages, now()) then
    return jsonb_build_object('erreur', 'ferme');
  end if;

  -- Appareil : un identifiant tiré au hasard par la page (forme d'un uuid).
  v_appareil := lower(btrim(coalesce(p_appareil, '')));
  if v_appareil !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('erreur', 'appareil');
  end if;

  -- Prénom : sans caractère de contrôle, espaces resserrés, 1 à 40 signes.
  v_prenom := btrim(regexp_replace(regexp_replace(coalesce(p_prenom, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'));
  if char_length(v_prenom) < 1 or char_length(v_prenom) > 40 then
    return jsonb_build_object('erreur', 'prenom');
  end if;

  -- Table, par le QR de la table (lot 2) : quand la page porte un jeton, il
  -- remplace le nom tapé et « au bar ». Il doit désigner une table active de
  -- cette maison ; sinon la commande est refusée comme une table inconnue.
  -- La validation au bar reste la même : la commande attend « à valider ».
  if nullif(btrim(coalesce(p_jeton, '')), '') is not null then
    v_au_bar := false;
    if p_jeton !~ '^[A-Za-z0-9_-]{22,64}$' then
      return jsonb_build_object('erreur', 'table');
    end if;
    select st.id, st.nom into v_table_id, v_table_nom
      from public.salle_tables st
      left join public.salles s on s.id = st.salle_id and s.etablissement_id = st.etablissement_id
     where st.jeton_qr = p_jeton
       and st.etablissement_id = v_p.etablissement_id
       and coalesce(st.actif, true)
       and (st.salle_id is null or coalesce(s.actif, true));
    if v_table_id is null then
      return jsonb_build_object('erreur', 'table');
    end if;

  -- Table : le nom exact d'une seule table active du plan de la maison, ou
  -- « au bar ». Deux tables du même nom (deux salles) : la commande ne sait
  -- pas laquelle, elle est refusée.
  elsif not v_au_bar then
    v_table := btrim(regexp_replace(coalesce(p_table, ''), '[[:cntrl:]]', '', 'g'));
    if char_length(v_table) < 1 or char_length(v_table) > 20 then
      return jsonb_build_object('erreur', 'table');
    end if;
    select count(*), min(st.id), min(st.nom) into v_n, v_table_id, v_table_nom
      from public.salle_tables st
      left join public.salles s on s.id = st.salle_id and s.etablissement_id = st.etablissement_id
     where st.etablissement_id = v_p.etablissement_id
       and coalesce(st.actif, true)
       and (st.salle_id is null or coalesce(s.actif, true))
       and lower(btrim(st.nom)) = lower(v_table);
    if v_n <> 1 then
      return jsonb_build_object('erreur', 'table');
    end if;
  end if;

  -- Panier : 1 à 20 lignes, chaque quantité entière de 1 à 10, au plus 30
  -- articles ; format_id absent, null ou de la forme d'un uuid.
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array'
     or jsonb_array_length(p_lignes) < 1 or jsonb_array_length(p_lignes) > 20 then
    return jsonb_build_object('erreur', 'panier');
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lignes) e(v)
     where jsonb_typeof(e.v) <> 'object'
        or jsonb_typeof(e.v->'plat_id') is distinct from 'string'
        or char_length(e.v->>'plat_id') not between 1 and 80
        or jsonb_typeof(e.v->'quantite') is distinct from 'number'
        or (e.v->>'quantite') !~ '^[0-9]{1,2}$'
        or (coalesce(jsonb_typeof(e.v->'format_id'), 'null') <> 'null'
            and (jsonb_typeof(e.v->'format_id') <> 'string'
                 or (e.v->>'format_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
  ) then
    return jsonb_build_object('erreur', 'panier');
  end if;

  -- Un même produit dans un même format est réuni avant les bornes ; sans
  -- format_id, un plat à un seul format est compté dans ce format.
  select jsonb_agg(jsonb_build_object('plat_id', k.plat_id, 'format_id', k.format_id, 'quantite', k.quantite))
    into v_panier
    from (select x.plat_id,
                 coalesce(x.format_id,
                          (select min(f.id::text) from public.plat_formats f
                            where f.plat_id = x.plat_id and f.etablissement_id = v_p.etablissement_id
                           having count(*) = 1)) as format_id,
                 sum(x.quantite) as quantite
            from (select e.v->>'plat_id' as plat_id,
                         lower(e.v->>'format_id') as format_id,
                         (e.v->>'quantite')::int as quantite
                    from jsonb_array_elements(p_lignes) e(v)) x
           group by 1, 2) k;

  if exists (select 1 from jsonb_to_recordset(v_panier) k(plat_id text, format_id text, quantite int)
              where k.quantite < 1 or k.quantite > 10)
     or (select sum(k.quantite) from jsonb_to_recordset(v_panier) k(plat_id text, format_id text, quantite int)) > 30 then
    return jsonb_build_object('erreur', 'panier');
  end if;

  -- Un envoi à la fois par établissement, une fois la forme vérifiée : les
  -- plafonds se comptent juste, et une rafale de requêtes mal formées ne
  -- fait attendre personne.
  perform pg_advisory_xact_lock(hashtextextended('commande_qr:' || v_p.etablissement_id, 0));

  -- Expiration : une commande qui attend depuis plus de 3 heures est refusée
  -- d'office ; elle ne compte plus dans les plafonds ni dans le bandeau.
  update public.caisse_commandes_qr
     set statut = 'refusee', motif_refus = 'Commande expirée', traitee_at = now()
   where etablissement_id = v_p.etablissement_id and statut = 'a_valider'
     and created_at < now() - interval '3 hours';

  -- Plafonds. Appareil : 2 envois par minute, 3 commandes en attente.
  select count(*) into v_n from public.caisse_commandes_qr_sources
   where appareil = v_appareil and created_at > now() - interval '1 minute';
  if v_n >= 2 then
    return jsonb_build_object('erreur', 'trop_vite');
  end if;
  select count(*) into v_n
    from public.caisse_commandes_qr_sources s
    join public.caisse_commandes_qr c on c.id = s.commande_id
   where s.appareil = v_appareil and c.statut = 'a_valider';
  if v_n >= 3 then
    return jsonb_build_object('erreur', 'en_attente');
  end if;

  -- Table : 3 commandes en attente au plus.
  if v_table_id is not null then
    select count(*) into v_n from public.caisse_commandes_qr
     where table_id = v_table_id and statut = 'a_valider';
    if v_n >= 3 then
      return jsonb_build_object('erreur', 'en_attente');
    end if;
  end if;

  -- Source réseau : l'adresse que la passerelle pose dans cf-connecting-ip
  -- (x-forwarded-for, que le client peut écrire, n'est pas lu). Un bar
  -- partage souvent un même accès Wi-Fi : plafonds larges, 10 envois par
  -- minute et 5 commandes en attente.
  begin
    v_ip := nullif(btrim(coalesce(current_setting('request.headers', true)::json->>'cf-connecting-ip', '')), '');
  exception when others then
    v_ip := null;
  end;
  if v_ip is not null then
    v_source := md5(v_ip || ':' || v_p.etablissement_id);
    select count(*) into v_n from public.caisse_commandes_qr_sources
     where source_empreinte = v_source and created_at > now() - interval '1 minute';
    if v_n >= 10 then
      return jsonb_build_object('erreur', 'trop_vite');
    end if;
    select count(*) into v_n
      from public.caisse_commandes_qr_sources s
      join public.caisse_commandes_qr c on c.id = s.commande_id
     where s.source_empreinte = v_source and c.statut = 'a_valider';
    if v_n >= 5 then
      return jsonb_build_object('erreur', 'en_attente');
    end if;
  end if;

  -- Établissement : au plus 30 commandes en attente et 20 par minute.
  select count(*) into v_n from public.caisse_commandes_qr
   where etablissement_id = v_p.etablissement_id and statut = 'a_valider';
  if v_n >= 30 then
    return jsonb_build_object('erreur', 'occupe');
  end if;
  select count(*) into v_n from public.caisse_commandes_qr
   where etablissement_id = v_p.etablissement_id and created_at > now() - interval '1 minute';
  if v_n >= 20 then
    return jsonb_build_object('erreur', 'occupe');
  end if;

  -- Produits : d'abord ouverts au QR (un produit hors carte ne dit rien de
  -- sa rupture), ensuite hors rupture du jour, au prix de la base.
  select coalesce(jsonb_agg(jsonb_build_object('plat_id', a.plat_id, 'nom', a.nom, 'prix', a.prix, 'rupture', a.en_rupture)), '[]'::jsonb)
    into v_ouverts
    from public.caisse_qr_articles(v_p.etablissement_id, v_p.categories) a;

  select coalesce(jsonb_agg(distinct k.plat_id), '[]'::jsonb) into v_absents
    from jsonb_to_recordset(v_panier) k(plat_id text, format_id text, quantite int)
   where not exists (select 1 from jsonb_to_recordset(v_ouverts) o(plat_id text, nom text, prix numeric, rupture boolean)
                      where o.plat_id = k.plat_id);
  if jsonb_array_length(v_absents) > 0 then
    return jsonb_build_object('erreur', 'produit', 'produits', v_absents);
  end if;

  select coalesce(jsonb_agg(distinct k.plat_id), '[]'::jsonb) into v_rupture
    from jsonb_to_recordset(v_panier) k(plat_id text, format_id text, quantite int)
    join jsonb_to_recordset(v_ouverts) o(plat_id text, nom text, prix numeric, rupture boolean) on o.plat_id = k.plat_id
   where o.rupture;
  if jsonb_array_length(v_rupture) > 0 then
    return jsonb_build_object('erreur', 'rupture', 'produits', v_rupture);
  end if;

  -- Formats : un format nommé doit être un format de ce plat ; sans format,
  -- le plat ne doit en avoir aucun et porter un prix de vente.
  select coalesce(jsonb_agg(distinct k.plat_id), '[]'::jsonb) into v_formats
    from jsonb_to_recordset(v_panier) k(plat_id text, format_id text, quantite int)
    join jsonb_to_recordset(v_ouverts) o(plat_id text, nom text, prix numeric, rupture boolean) on o.plat_id = k.plat_id
   where (k.format_id is not null
          and not exists (select 1 from public.plat_formats f
                           where f.id = k.format_id::uuid and f.plat_id = k.plat_id
                             and f.etablissement_id = v_p.etablissement_id))
      or (k.format_id is null
          and (exists (select 1 from public.plat_formats f
                        where f.plat_id = k.plat_id and f.etablissement_id = v_p.etablissement_id)
               or coalesce(o.prix, 0) <= 0));
  if jsonb_array_length(v_formats) > 0 then
    return jsonb_build_object('erreur', 'format', 'produits', v_formats);
  end if;

  select jsonb_agg(case when f.id is null
                     then jsonb_build_object('plat_id', o.plat_id, 'libelle', o.nom,
                                             'quantite', k.quantite, 'prix_unitaire', o.prix)
                     else jsonb_build_object('plat_id', o.plat_id, 'libelle', o.nom || ', ' || f.libelle,
                                             'quantite', k.quantite, 'prix_unitaire', f.prix,
                                             'format_id', f.id, 'format', f.libelle)
                   end
                   order by o.nom, f.ordre nulls first, f.libelle),
         round(sum(k.quantite * coalesce(f.prix, o.prix)), 2),
         sum(k.quantite)
    into v_lignes, v_total, v_articles
    from jsonb_to_recordset(v_panier) k(plat_id text, format_id text, quantite int)
    join jsonb_to_recordset(v_ouverts) o(plat_id text, nom text, prix numeric, rupture boolean) on o.plat_id = k.plat_id
    left join public.plat_formats f
      on f.id = k.format_id::uuid and f.plat_id = k.plat_id and f.etablissement_id = v_p.etablissement_id;

  insert into public.caisse_commandes_qr
    (etablissement_id, table_id, table_nom, au_bar, prenom, lignes, total)
  values
    (v_p.etablissement_id, v_table_id, v_table_nom, v_au_bar, v_prenom, v_lignes, v_total)
  returning id into v_id;

  insert into public.caisse_commandes_qr_sources (commande_id, etablissement_id, appareil, source_empreinte)
  values (v_id, v_p.etablissement_id, v_appareil, v_source);

  -- Purge : rien ne reste plus de 30 jours (les sources suivent en cascade).
  delete from public.caisse_commandes_qr
   where etablissement_id = v_p.etablissement_id and created_at < now() - interval '30 days';

  return jsonb_build_object('ok', true, 'total', v_total, 'articles', v_articles);
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Droits d'exécution et signatures uniques
-- ─────────────────────────────────────────────────────────────────────────────

revoke all on function public.carte_publique(text, text) from public, anon, authenticated;
revoke all on function public.commande_qr_carte(text, text) from public, anon, authenticated;
revoke all on function public.commande_qr_envoyer(text, text, boolean, text, jsonb, text, text) from public, anon, authenticated;

grant execute on function public.carte_publique(text, text) to anon, authenticated;
grant execute on function public.commande_qr_carte(text, text) to anon, authenticated;
grant execute on function public.commande_qr_envoyer(text, text, boolean, text, jsonb, text, text) to anon, authenticated;

-- PostgREST résout un appel par nom et par arguments : une seconde signature
-- rendrait les appels du front en ligne ambigus.
do $$
declare
  v_doubles text;
begin
  select string_agg(p.proname || ' (' || n || ')', ', ') into v_doubles
    from (select proname, count(*) as n from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('carte_publique', 'commande_qr_carte', 'commande_qr_envoyer',
                             'salle_table_changer_qr', 'salle_table_jeton_neuf')
           group by proname) p
   where p.n <> 1;
  if v_doubles is not null then
    raise exception 'carte_qr_tables: signature en double : %', v_doubles;
  end if;
end $$;

notify pgrst, 'reload schema';
