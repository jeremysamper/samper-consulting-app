-- ════════════════════════════════════════════════════════════════════════════
-- Carte interactive : la fiche salle d'un plat sur la carte en ligne
-- (20.12.2026, demande de Jérémy du 20.12).
--
-- carte_publique(adresse, jeton) garde sa signature (create or replace) et
-- reprend le corps en production (md5 du corps
-- 372171577e71301bc0d48d8285c9c401, égal à 20261203_carte_qr_langues_stats.sql).
-- Ajouts seulement (expand) : rien de ce que le front en ligne lit ne change
-- de forme.
--   - clé « fiches » : { <id de fiche salle> : { description } } pour les
--     fiches posées sur les zones, la description de service traduite par
--     carte_traductions hors du français (même clé que les plats : md5 du
--     texte sans ses blancs de bord), le français en repli ;
--   - dans « accords », le nom de chaque accord est traduit de la même façon.
-- Aucun droit ne change : la fonction reste security definer, exécutable par
-- anon et authenticated, et ne lit que les fiches des zones de la carte.
-- Inverse : 20261220_carte_publique_fiches_salle.rollback.sql.
-- ════════════════════════════════════════════════════════════════════════════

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
    -- Fiches salle des zones (20.12.2026) : leur description de service,
    -- traduite comme celle des plats (même clé), le français en repli.
    fs as (
      select f.id, f.accords,
             coalesce(nullif(btrim(tf.cible), ''), f.description_service) as description
        from public.fiches_salle f
        left join public.carte_traductions tf
          on v_langue <> 'fr'
         and tf.etablissement_id = v_c.etablissement_id
         and tf.langue = v_langue
         and tf.source_hash = md5(btrim(f.description_service, E' \t\r\n'))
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
                          -- Le nom d'un accord traduit (une boisson sans alcool
                          -- se décrit en français), le français en repli.
                          'nom', coalesce((
                            select nullif(btrim(ta.cible), '')
                              from public.carte_traductions ta
                             where v_langue <> 'fr'
                               and ta.etablissement_id = v_c.etablissement_id
                               and ta.langue = v_langue
                               and ta.source_hash = md5(btrim(a.value ->> 'nom', E' \t\r\n'))), a.value ->> 'nom'),
                          'region', nullif(a.value ->> 'region', '')))
                   from jsonb_array_elements(
                          case when jsonb_typeof(fs.accords) = 'array' then fs.accords else '[]'::jsonb end) a
                  where jsonb_typeof(a.value) = 'object'
                    and coalesce(btrim(a.value ->> 'nom'), '') <> ''
               ), '[]'::jsonb))
          from fs
      ), '{}'::jsonb),
      -- La description de chaque fiche salle des zones (20.12.2026) : la
      -- fiche d'un plat la montre à la place de celle du plat.
      'fiches', coalesce((
        select jsonb_object_agg(fs.id, jsonb_build_object(
                 'description', nullif(btrim(coalesce(fs.description, '')), '')))
          from fs
      ), '{}'::jsonb)
    )
  );
end;
$$;
