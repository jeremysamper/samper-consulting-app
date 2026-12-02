-- Inverse de 20261202b_carte_qr_service.sql (carte par QR, lot 3).
-- À jouer après le retrait du front du lot 3 : il lit cartes_graphiques.plages,
-- les deux interrupteurs et caisse_appels_table, et appelle carte_appeler et
-- caisse_appel_traiter.
-- Rend à carte_publique(text, text) son corps du lot 2 (repris mot pour mot
-- de 20261202_carte_qr_tables.sql, même signature), retire les deux
-- fonctions des appels, les appels eux-mêmes, les plages des cartes et les
-- deux interrupteurs. Les appels en cours sont perdus : ils ne servent qu'au
-- service du moment.

set local lock_timeout = '5s';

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

revoke all on function public.carte_publique(text, text) from public, anon, authenticated;
grant execute on function public.carte_publique(text, text) to anon, authenticated;

drop function if exists public.carte_appeler(text, text, text, text);
drop function if exists public.caisse_appel_traiter(uuid);

do $$
begin
  if exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'caisse_appels_table'
     ) then
    alter publication supabase_realtime drop table public.caisse_appels_table;
  end if;
end $$;

drop table if exists public.caisse_appels_table_sources;
drop table if exists public.caisse_appels_table;

alter table public.cartes_graphiques drop constraint if exists cartes_graphiques_plages_forme;
alter table public.cartes_graphiques drop column if exists plages;

alter table public.caisse_commande_qr_parametres drop column if exists appel_serveur;
alter table public.caisse_commande_qr_parametres drop column if exists demande_addition;

-- Plus aucune signature des fonctions retirées, une seule carte_publique.
do $$
declare
  v_reste text;
begin
  select string_agg(proname, ', ') into v_reste from pg_proc
   where pronamespace = 'public'::regnamespace
     and proname in ('carte_appeler', 'caisse_appel_traiter');
  if v_reste is not null then
    raise exception 'carte_qr_service (inverse): fonction restante : %', v_reste;
  end if;
  if (select count(*) from pg_proc
       where pronamespace = 'public'::regnamespace and proname = 'carte_publique') <> 1 then
    raise exception 'carte_qr_service (inverse): carte_publique en double';
  end if;
end $$;

notify pgrst, 'reload schema';
