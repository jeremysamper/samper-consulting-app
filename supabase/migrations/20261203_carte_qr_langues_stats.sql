-- ════════════════════════════════════════════════════════════════════════════
-- Carte interactive par QR code, lot 4, phase 2 : langues et statistiques
-- (03.12.2026). Brief : briefs/BRIEF-CARTE-QR-LOT4-2026-12-02.md, points 5 à 7.
--
-- Quatre ajouts, tous en expand : rien de ce que le front en ligne lit n'est
-- retiré ni renommé.
--
-- 1. Les versions d'une carte par langue : cartes_graphiques.langue (fr, en,
--    de, it, es, pt ; fr par défaut, donc toutes les cartes d'aujourd'hui) et
--    cartes_graphiques.groupe (uuid, nul), qui relie les versions d'une même
--    carte. Une maison publie sa carte anglaise imprimée comme une carte à
--    part, reliée à la française. Au plus une version par langue et par
--    groupe dans une maison.
--
-- 1 bis. Les traductions de la carte publique : carte_traductions (maison,
--    langue, texte français, traduction). Lecture par l'équipe ; écriture
--    seulement avec le droit de gérer les fiches (user_peut_gerer('recettes'),
--    comme les cartes interactives). La table traductions, cache du
--    traducteur de l'interface que toute l'équipe écrit, n'est jamais lue par
--    la carte publique : un compte sans ce droit ne peut rien changer à ce
--    que le client lit.
--
-- 2. Les consultations anonymes : carte_consultations, des compteurs agrégés.
--    Une ligne par maison, carte, jour de Zurich, plat (nul pour une
--    ouverture), type (ouverture ou fiche) et source (table quand le jeton
--    est celui d'une table active de la maison, site sinon), avec un compte.
--    Aucune adresse IP, aucun cookie, aucun identifiant d'appareil, aucune
--    heure plus fine que le jour, aucun identifiant de table. Lecture par
--    l'équipe de la maison ; aucune écriture par l'API.
--      carte_compter(adresse, jeton, evenements)
--                    ANONYME, security definer. 50 événements au plus par
--                    appel, comptés une fois chacun ; plats limités à ceux de
--                    la carte ; jour calculé en base ; ajout par on conflict.
--                    Rend toujours { ok: true }, sans jamais dire si la
--                    carte ou le jeton existent.
--
-- 3. carte_publique(adresse, jeton) garde sa signature (create or replace)
--    et reprend le corps du lot 3 lu en production (pg_get_functiondef, md5
--    du corps 2dc11de051f931c64c6839e837792a46, égal au fichier
--    20261202b_carte_qr_service.sql). Elle rend en plus :
--      langue    la langue de la carte rendue ;
--      groupe    son groupe (null sans groupe) ;
--      cartes    chaque carte publiée porte aussi sa langue et son groupe ;
--      plats     pour une carte qui n'est pas en français, le nom et la
--                description viennent de carte_traductions (même maison,
--                langue de la carte), le français en repli.
--    La carte à servir selon l'heure préfère, à plage égale, une carte de la
--    même langue que la carte demandée.
--
-- À appliquer hors service, après 20261202b_carte_qr_service.sql et avant le
-- front de la phase 2. Idempotente. Inverse :
-- 20261203_carte_qr_langues_stats.rollback.sql (front de la phase 2 retiré
-- d'abord). Essai : base jetable sans réseau (supabase/essais/), jamais sur
-- la prod.
-- ════════════════════════════════════════════════════════════════════════════

-- Une écriture concurrente sur les cartes ne doit jamais faire attendre
-- l'équipe derrière cette migration : sans verrou en 5 s, elle échoue et se
-- rejoue.
set local lock_timeout = '5s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Les versions d'une carte par langue
-- ─────────────────────────────────────────────────────────────────────────────

-- Défaut constant : aucune réécriture de la table.
alter table public.cartes_graphiques
  add column if not exists langue text not null default 'fr';
alter table public.cartes_graphiques
  add column if not exists groupe uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cartes_graphiques_langue_liste') then
    alter table public.cartes_graphiques
      add constraint cartes_graphiques_langue_liste check (langue in ('fr', 'en', 'de', 'it', 'es', 'pt'));
  end if;
end $$;

-- Une version par langue dans un groupe : la page publique ne peut pas
-- hésiter entre deux cartes anglaises de la même carte.
create unique index if not exists uq_cartes_graphiques_groupe_langue
  on public.cartes_graphiques(etablissement_id, groupe, langue) where groupe is not null;

comment on column public.cartes_graphiques.langue is
  'Carte par QR (lot 4) : langue de la carte imprimée (fr, en, de, it, es, pt). Hors du français, la fiche d''un plat prend son nom et sa description dans carte_traductions.';
comment on column public.cartes_graphiques.groupe is
  'Carte par QR (lot 4) : relie les versions d''une même carte dans plusieurs langues (une par langue). Nul : carte seule.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1 bis. Les traductions de la carte publique
-- ─────────────────────────────────────────────────────────────────────────────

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

comment on table public.carte_traductions is
  'Carte par QR (lot 4) : nom et description des plats traduits pour la carte publique, par maison et par langue (clé : md5 du texte français sans ses blancs de bord). Écriture avec le droit de gérer les fiches seulement. Distincte de traductions, le cache du traducteur de l''interface.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Les consultations anonymes
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.carte_consultations (
  carte_graphique_id uuid    not null,
  etablissement_id   text    not null,
  -- Jour de Zurich, posé par carte_compter : rien de plus fin.
  jour               date    not null,
  type               text    not null,
  source             text    not null,
  -- Nul pour une ouverture de la carte. Un plat supprimé emporte ses lignes.
  plat_id            text    references public.plats(id) on delete cascade,
  compte             integer not null default 0,
  -- Aucune ligne ne peut viser la carte d'une autre maison.
  constraint carte_consultations_carte_fk foreign key (carte_graphique_id, etablissement_id)
    references public.cartes_graphiques(id, etablissement_id) on delete cascade,
  constraint carte_consultations_cle
    unique nulls not distinct (carte_graphique_id, etablissement_id, jour, type, source, plat_id),
  constraint carte_consultations_type check (type in ('ouverture', 'fiche')),
  constraint carte_consultations_source check (source in ('table', 'site')),
  constraint carte_consultations_forme check ((type = 'ouverture') = (plat_id is null) and compte >= 0)
);

-- La vue des statistiques : une maison, une période.
create index if not exists idx_carte_consultations_etab_jour
  on public.carte_consultations(etablissement_id, jour);
-- Clé étrangère vers les plats (celle des cartes est couverte par la clé unique).
create index if not exists idx_carte_consultations_plat
  on public.carte_consultations(plat_id) where plat_id is not null;

alter table public.carte_consultations enable row level security;

drop policy if exists carte_consultations_select on public.carte_consultations;
create policy carte_consultations_select on public.carte_consultations
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

-- Les droits par défaut du projet (TRUNCATE compris) sont retirés : seule la
-- lecture reste, sous la policy.
revoke all on table public.carte_consultations from anon, authenticated;
grant select on table public.carte_consultations to authenticated;

comment on table public.carte_consultations is
  'Carte par QR (lot 4) : consultations anonymes de la carte publique, comptées par jour de Zurich (ouvertures de la carte, fiches des plats ; source table ou site). Ni IP, ni cookie, ni appareil, ni table, ni heure. Écriture par carte_compter seulement.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Compter depuis la carte (anonyme)
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carte_compter(
  p_adresse    text,
  p_jeton      text default null,
  p_evenements jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_neutre constant jsonb := jsonb_build_object('ok', true);
  v_c      public.cartes_graphiques%rowtype;
  v_source text := 'site';
  v_jour   date := (now() at time zone 'Europe/Zurich')::date;
begin
  if p_adresse is null or lower(p_adresse) !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'
     or p_evenements is null or jsonb_typeof(p_evenements) <> 'array' then
    return v_neutre;
  end if;

  -- La carte comme carte_publique la sert : publiée, maison active, carte de
  -- l'app ni cachée ni archivée.
  select g.* into v_c
    from public.cartes_graphiques g
    join public.etablissements e on e.id = g.etablissement_id and coalesce(e.actif, true)
    left join public.cartes k on k.id = g.carte_id
   where g.adresse = lower(p_adresse) and g.statut = 'publiee'
     and not coalesce(k.masquee, false) and not coalesce(k.archive, false);
  if not found then
    return v_neutre;
  end if;

  -- Source : le jeton d'une table active de cette maison, comme
  -- carte_publique. Aucune trace de la table n'est gardée.
  if p_jeton ~ '^[A-Za-z0-9_-]{22,64}$' and exists (
       select 1
         from public.salle_tables st
         left join public.salles s on s.id = st.salle_id and s.etablissement_id = st.etablissement_id
        where st.jeton_qr = p_jeton
          and st.etablissement_id = v_c.etablissement_id
          and coalesce(st.actif, true)
          and (st.salle_id is null or coalesce(s.actif, true))) then
    v_source := 'table';
  end if;

  -- Les 50 premiers événements, chacun compté une fois par appel : une
  -- ouverture, et chaque plat de la carte au plus une fois.
  begin
    insert into public.carte_consultations as c
           (carte_graphique_id, etablissement_id, jour, type, source, plat_id, compte)
    select v_c.id, v_c.etablissement_id, v_jour, ev.type, v_source, ev.plat_id, 1
      from (
        select distinct
               x.value ->> 'type' as type,
               case when x.value ->> 'type' = 'fiche' then x.value ->> 'plat' end as plat_id
          from jsonb_array_elements(p_evenements) with ordinality as x(value, n)
         where x.n <= 50 and jsonb_typeof(x.value) = 'object'
      ) ev
     where (ev.type = 'ouverture' and ev.plat_id is null)
        or (ev.type = 'fiche' and ev.plat_id in (
              select z.plat_id
                from public.cartes_graphiques_zones z
                join public.cartes_graphiques_pages pg
                  on pg.id = z.page_id and pg.etablissement_id = z.etablissement_id
                join public.plats p on p.id = z.plat_id and p.etablissement_id = z.etablissement_id
               where pg.carte_graphique_id = v_c.id
                 and z.etablissement_id = v_c.etablissement_id
                 and coalesce(p.actif, true)))
    on conflict (carte_graphique_id, etablissement_id, jour, type, source, plat_id)
    do update set compte = c.compte + 1;
  exception when others then
    -- Un compteur ne casse jamais la carte : la réponse reste la même.
    return v_neutre;
  end;

  return v_neutre;
end;
$$;

comment on function public.carte_compter(text, text, jsonb) is
  'Carte par QR (lot 4) : compte les consultations de la carte publique (ouverture, fiches des plats de la carte), par jour de Zurich et par source (table ou site). 50 événements au plus par appel. Réponse neutre dans tous les cas.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. La carte publique : langue, groupe, fiches traduites
--
-- Reprise de 20261202b_carte_qr_service.sql (corps vérifié égal à la
-- production le 03.12.2026, md5 2dc11de051f931c64c6839e837792a46). Même
-- signature : create or replace, aucun appel actuel ne casse. Ajouts :
-- langue, groupe, langue et groupe de chaque carte, noms et descriptions
-- traduits, carte servie de la même langue d'abord.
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
  v_langue   text;
begin
  if p_adresse is null or lower(p_adresse) !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
    return jsonb_build_object('erreur', 'introuvable');
  end if;

  select * into v_c from public.cartes_graphiques
   where adresse = lower(p_adresse) and statut = 'publiee';
  if not found then
    return jsonb_build_object('erreur', 'introuvable');
  end if;
  v_langue := coalesce(v_c.langue, 'fr');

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
  -- de la maison dont une plage la couvre (de la même langue d'abord, lot 4,
  -- puis la plus ancienne) ; sans elle, elle reste. Miroir de carteServie()
  -- dans src/carte/regles.js.
  if jsonb_array_length(v_c.plages) > 0 and not public.caisse_qr_ouvert(v_c.plages, now()) then
    select g.adresse into v_servir
      from public.cartes_graphiques g
      left join public.cartes k on k.id = g.carte_id
     where g.etablissement_id = v_c.etablissement_id
       and g.statut = 'publiee' and g.adresse is not null and g.id <> v_c.id
       and not coalesce(k.masquee, false) and not coalesce(k.archive, false)
       and jsonb_array_length(g.plages) > 0
       and public.caisse_qr_ouvert(g.plages, now())
     order by (g.langue = v_langue) desc, g.created_at, g.id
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
    -- Lot 4 : hors du français, le nom et la description traduits de la
    -- maison pour la langue de la carte (clé : md5 du texte sans ses blancs
    -- de bord, comme l'éditeur l'écrit), le français en repli.
    pl as (
      select p.id,
             coalesce(nullif(btrim(tn.cible), ''), p.nom) as nom,
             coalesce(nullif(btrim(td.cible), ''), p.description) as description,
             p.prix_vente, p.photo_url
        from public.plats p
        left join public.carte_traductions tn
          on v_langue <> 'fr'
         and tn.etablissement_id = v_c.etablissement_id
         and tn.langue = v_langue
         and tn.source_hash = md5(btrim(p.nom, E' \t\r\n'))
        left join public.carte_traductions td
          on v_langue <> 'fr'
         and td.etablissement_id = v_c.etablissement_id
         and td.langue = v_langue
         and td.source_hash = md5(btrim(p.description, E' \t\r\n'))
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
      select g.adresse, g.nom, g.langue, g.groupe, g.created_at, g.id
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
      'langue', v_langue,
      'groupe', v_c.groupe,
      'servir', v_servir,
      'table', v_table,
      'commande', v_commande,
      'appels', v_appels,
      'cartes', coalesce((
        select jsonb_agg(jsonb_build_object('adresse', ca.adresse, 'nom', ca.nom, 'langue', ca.langue, 'groupe', ca.groupe)
                 order by ca.created_at, ca.id)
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
  'Carte interactive publique (/carte/<adresse>?t=<jeton>) : pages, zones, plats (nom, description, prix de vente, photo, recettes, rupture du jour), allergènes des recettes non archivées, accords des fiches salle, nom de la table du jeton, et avec ce jeton seulement l''adresse de la commande par QR ouverte et les gestes permis. Rend aussi les cartes publiées de la maison avec leur langue et leur groupe, la carte à servir à cette heure (servir), la langue de la carte, et hors du français les noms et descriptions traduits (table carte_traductions, le français en repli). Liste blanche, introuvable sinon.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Droits d'exécution et signatures uniques
-- ─────────────────────────────────────────────────────────────────────────────

revoke all on function public.carte_publique(text, text) from public, anon, authenticated;
revoke all on function public.carte_compter(text, text, jsonb) from public, anon, authenticated;

grant execute on function public.carte_publique(text, text) to anon, authenticated;
grant execute on function public.carte_compter(text, text, jsonb) to anon, authenticated;

-- PostgREST résout un appel par nom et par arguments : une seconde signature
-- rendrait les appels ambigus.
do $$
declare
  v_doubles text;
begin
  select string_agg(p.proname || ' (' || n || ')', ', ') into v_doubles
    from (select proname, count(*) as n from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('carte_publique', 'carte_compter', 'carte_appeler', 'caisse_appel_traiter')
           group by proname) p
   where p.n <> 1;
  if v_doubles is not null then
    raise exception 'carte_qr_langues_stats: signature en double : %', v_doubles;
  end if;
end $$;

notify pgrst, 'reload schema';
