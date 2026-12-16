-- ============================================================================
-- Carte digitale, lot 3a : la base de la page publique
--
-- Plan validé par Jérémy le 16.12.2026 (docs/PLAN-QR-PERMANENTS-CARTE-DIGITALE-2026-12-16.md,
-- sections 4.1, 4.3, 5 et 8) et brief du lot 3 (docs/BRIEF-CARTE-DIGITALE-LOT-3-2026-12-16.md,
-- contrat D-4 à D-7), tous deux hors git.
--
-- D-4 carte_digitale_publique(p_espace, p_langue) : lecture anonyme de la
--     version en ligne d'une maison, de ses états du jour, de ses suggestions,
--     des allergènes de ses plats et des traductions. Liste blanche des clés ;
--     aucune écriture, aucun passage compté.
-- D-5 espaces_publics.identite : identité de la maison sur la page (police,
--     papier, encre, accent), nulle par défaut, forme gardée par
--     carte_digitale_identite_valide. Écriture : la politique
--     espaces_publics_update (consultant et patron de la maison), inchangée.
-- D-6 qr_liens.type_cible admet « carte_digitale » (cible_url nulle). Même
--     signature pour qr_resoudre : un lien carte_digitale rend
--     {"statut":"ok","menu":"<espace>"} quand une version est en ligne, sinon
--     {"statut":"inactif","site"?}. Désactivé et maintenance gardent leur
--     priorité.
-- D-7 carte_traductions sert telle quelle : aucune migration.
--
-- Portes anonymes du chantier : qr_resoudre et carte_digitale_publique,
-- rien d'autre.
--
-- Élargissement (expand) seulement : une colonne et deux fonctions ajoutées,
-- une contrainte élargie, une contrainte ajoutée que toutes les lignes
-- passent, qr_resoudre remplacée à signature égale (ses droits restent). Le
-- front en ligne n'écrit jamais carte_digitale ; avant le front du lot 3b,
-- qr_resoudre rend les mêmes réponses. Idempotente.
-- Retour arrière : 20261216_carte_digitale_publique.rollback.sql.
-- ============================================================================

-- ─── D-5 Identité de la maison ──────────────────────────────────────────────

-- Exactement quatre clés, toutes des chaînes : police (^[a-z0-9-]{1,40}$, nom
-- d'une paire du catalogue du front), papier, encre, accent (^#[0-9a-f]{6}$,
-- minuscules). Le contraste encre sur papier se contrôle à l'écran.
create or replace function public.carte_digitale_identite_valide(p_identite jsonb)
returns boolean
language plpgsql
immutable
parallel safe
set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  if p_identite is null or jsonb_typeof(p_identite) <> 'object' then
    return false;
  end if;
  if (select array_agg(k collate "C" order by k collate "C") from jsonb_object_keys(p_identite) k)
     is distinct from array['accent', 'encre', 'papier', 'police'] then
    return false;
  end if;
  if jsonb_typeof(p_identite -> 'police') <> 'string'
     or jsonb_typeof(p_identite -> 'papier') <> 'string'
     or jsonb_typeof(p_identite -> 'encre') <> 'string'
     or jsonb_typeof(p_identite -> 'accent') <> 'string' then
    return false;
  end if;
  return (p_identite ->> 'police') ~ '^[a-z0-9-]{1,40}$'
     and (p_identite ->> 'papier') ~ '^#[0-9a-f]{6}$'
     and (p_identite ->> 'encre') ~ '^#[0-9a-f]{6}$'
     and (p_identite ->> 'accent') ~ '^#[0-9a-f]{6}$';
end;
$function$;

alter table public.espaces_publics
  add column if not exists identite jsonb;

alter table public.espaces_publics
  drop constraint if exists espaces_publics_identite_forme;
alter table public.espaces_publics
  add constraint espaces_publics_identite_forme
  check (identite is null or public.carte_digitale_identite_valide(identite));

comment on column public.espaces_publics.identite is
  'Identité de la maison sur la carte digitale publique : {"police","papier","encre","accent"} (police : nom d''une paire du catalogue du front ; couleurs en #rrggbb minuscules), nulle = identité par défaut. Changée par le consultant ou le patron de la maison (politique espaces_publics_update).';

-- La fonction sert la contrainte : authenticated l'évalue à chaque écriture.
revoke all on function public.carte_digitale_identite_valide(jsonb) from public, anon;
grant execute on function public.carte_digitale_identite_valide(jsonb) to authenticated, service_role;

-- ─── D-6 Le QR vers la carte digitale ───────────────────────────────────────

alter table public.qr_liens
  drop constraint if exists qr_liens_type_cible;
alter table public.qr_liens
  add constraint qr_liens_type_cible check (type_cible in ('url', 'carte_digitale'));

-- Un lien vers la carte digitale ne porte aucune adresse : la page se bâtit
-- sur l'hôte de la requête (api/q.ts), aucun domaine dans la base.
alter table public.qr_liens
  drop constraint if exists qr_liens_cible_carte_digitale;
alter table public.qr_liens
  add constraint qr_liens_cible_carte_digitale check (type_cible <> 'carte_digitale' or cible_url is null);

comment on column public.qr_liens.type_cible is
  'url : le QR mène à cible_url ; carte_digitale : le QR mène à la version en ligne de la carte digitale de la maison (/menu/<espace>), cible_url nulle.';

-- Résolution : même signature, mêmes droits. Ordre des statuts : introuvable,
-- inactif (lien désactivé, maison inactive), maintenance, puis la cible.
-- Un lien carte_digitale sans version en ligne rend inactif (avec site), sans
-- passage compté.
create or replace function public.qr_resoudre(
  p_espace  text,
  p_code    text,
  p_compter boolean default true,
  p_source  text default 'qr'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_espace text := lower(p_espace);
  v_code   text := lower(p_code);
  v_etab   text;
  v_site   text;
  v_actif  boolean;
  v_lien   public.qr_liens%rowtype;
begin
  if p_source is null or p_source not in ('qr', 'carte') then
    raise exception 'Source de passage inconnue' using errcode = '22023';
  end if;

  if not public.qr_mot_valide(v_espace) or not public.qr_mot_valide(v_code) then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select e.etablissement_id, e.site_officiel, coalesce(et.actif, true)
    into v_etab, v_site, v_actif
    from public.espaces_publics e
    join public.etablissements et on et.id = e.etablissement_id
   where e.espace = v_espace;
  if v_etab is null then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select l.* into v_lien
    from public.qr_liens l
   where l.etablissement_id = v_etab and l.code = v_code;
  if v_lien.id is null then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'introuvable', 'site', v_site));
  end if;

  if not v_lien.actif or not v_actif
     or v_lien.type_cible not in ('url', 'carte_digitale')
     or (v_lien.type_cible = 'url' and v_lien.cible_url is null) then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'inactif', 'site', v_site));
  end if;

  if v_lien.maintenance then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'maintenance', 'site', v_site));
  end if;

  if v_lien.type_cible = 'carte_digitale'
     and not exists (select 1 from public.cartes_digitales c
                      where c.etablissement_id = v_etab
                        and c.mise_en_ligne_le <= now()) then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'inactif', 'site', v_site));
  end if;

  if coalesce(p_compter, false) then
    insert into public.qr_passages as p (lien_id, etablissement_id, jour, source, nombre)
    values (v_lien.id, v_etab, public.qr_jour_zurich(now()), p_source, 1)
    on conflict (lien_id, etablissement_id, jour, source)
    do update set nombre = p.nombre + 1;
  end if;

  if v_lien.type_cible = 'carte_digitale' then
    return jsonb_build_object('statut', 'ok', 'menu', v_espace);
  end if;
  return jsonb_build_object('statut', 'ok', 'cible', v_lien.cible_url);
end;
$function$;

comment on function public.qr_resoudre(text, text, boolean, text) is
  'Résolution d''un lien permanent jouanet.com/q/<espace>/<code>, porte anonyme avec carte_digitale_publique. Rend {statut: ok, cible} (lien url) | {statut: ok, menu: <espace>} (lien carte_digitale avec une version en ligne) | {statut: inactif, site?} | {statut: maintenance, site?} | {statut: introuvable, site?}. Compte le passage (lien, jour de Zurich, source qr|carte) quand p_compter est vrai et le statut ok. Appel par POST.';

-- ─── D-4 Lecture publique de la carte ───────────────────────────────────────

-- Rend un jsonb, et rien d'autre :
--   {"statut":"introuvable"}
--     espace mal formé ou inconnu, maison inactive, langue hors fr, en, de ;
--   {"statut":"vide","maison":{"nom","site"}}
--     aucune version en ligne (ou réponse au-delà de 512 Ko, voir plus bas) ;
--   {"statut":"ok","espace","langue","jour",
--    "maison":{"nom","site","logo","reservation"},
--    "identite":{"police","papier","encre","accent"} | null,
--    "version":{"id","titre","mise_en_ligne_le","contenu"},
--    "etats":{"<article_id>":{"epuise","masque"}},
--    "epuises_caisse":["<plat_id>"],
--    "suggestions":[{"id","titre","description","prix_chf","plat_id"}],
--    "allergenes":{"plats":{"<plat_id>":["<recette_id>"]},
--                  "recettes":{"<recette_id>":["<allergene>"]}},
--    "traductions":{"<texte source>":"<texte traduit>"}}
--
-- version : la plus récente des versions dont mise_en_ligne_le est passée
-- (statut publiee de la vue cartes_digitales_versions) ; contenu tel quel.
-- jour : jour de Zurich (carte_digitale_jour_zurich). etats : articles de la
-- version qui ont une ligne d'état. epuises_caisse : plats de la maison cités
-- par la version ou une suggestion du jour, dont un bouton de caisse de la
-- maison est épuisé (epuise_durable, rupture_le = jour, ou compteur du jour à
-- 0 ou moins), règle de etatDisponibilite (src/modules/caisse/rupture.js).
-- suggestions : du <= jour <= au, par ordre puis titre. allergenes : pour
-- chaque plat de la maison cité, ses recettes (plat_recettes) ; pour chaque
-- recette non archivée (cachées comprises), ses allergenes_ids ; même filtre
-- que carte_publique. traductions : pour en et de, les lignes de
-- carte_traductions de la maison et de la langue dont la source est un texte
-- de la version ou d'une suggestion du jour (même clé que carte_publique :
-- md5 du texte sans ses blancs de bord), cible non blanche ; pour fr, {}.
-- maison.reservation : un lien qr_liens de code « reservation » actif et
-- hors maintenance. maison.logo : etablissements.logo_url s'il passe
-- qr_url_valide, sinon null.
--
-- 512 Ko au plus (octet_length du texte jsonb) : au-delà, les traductions
-- sont retirées (la page tombe en français) ; toujours au-delà, statut vide.
-- Ni notes, ni coût, ni marge, ni prix d'achat, ni fournisseur, ni stock, ni
-- auteur. stable : appel par GET ou POST.
create or replace function public.carte_digitale_publique(p_espace text, p_langue text default 'fr')
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  c_max      constant integer := 524288;
  v_espace   text := lower(p_espace);
  v_etab     text;
  v_site     text;
  v_identite jsonb;
  v_actif    boolean;
  v_nom      text;
  v_logo     text;
  v_version  public.cartes_digitales;
  v_jour     date;
  v_articles jsonb;
  v_sugg     jsonb;
  v_plats    text[];
  v_etats    jsonb;
  v_caisse   jsonb;
  v_alg_p    jsonb;
  v_alg_r    jsonb;
  v_trad     jsonb := '{}'::jsonb;
  v_resa     boolean;
  v_res      jsonb;
begin
  if p_langue is null or p_langue not in ('fr', 'en', 'de') then
    return jsonb_build_object('statut', 'introuvable');
  end if;
  if not public.qr_mot_valide(v_espace) then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select e.etablissement_id, e.site_officiel, e.identite, coalesce(et.actif, true), et.nom, et.logo_url
    into v_etab, v_site, v_identite, v_actif, v_nom, v_logo
    from public.espaces_publics e
    join public.etablissements et on et.id = e.etablissement_id
   where e.espace = v_espace;
  if v_etab is null or not v_actif then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select c.* into v_version
    from public.cartes_digitales c
   where c.etablissement_id = v_etab
     and c.mise_en_ligne_le <= now()
   order by c.mise_en_ligne_le desc
   limit 1;
  if v_version.id is null then
    return jsonb_build_object('statut', 'vide', 'maison', jsonb_build_object('nom', v_nom, 'site', v_site));
  end if;

  v_jour := public.carte_digitale_jour_zurich(now());

  -- Articles de la version, à plat.
  select coalesce(jsonb_agg(a), '[]'::jsonb) into v_articles
    from jsonb_path_query(v_version.contenu, '$.volets[*].rubriques[*].articles[*]') a;

  -- Suggestions du jour.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'titre', s.titre, 'description', s.description,
           'prix_chf', s.prix_chf, 'plat_id', s.plat_id)
           order by s.ordre, s.titre, s.id), '[]'::jsonb)
    into v_sugg
    from public.carte_digitale_suggestions s
   where s.etablissement_id = v_etab
     and s.du <= v_jour and s.au >= v_jour;

  -- Plats de la maison cités par la version ou une suggestion du jour.
  select coalesce(array_agg(p.id order by p.id), '{}'::text[]) into v_plats
    from public.plats p
   where p.etablissement_id = v_etab
     and p.id in (select a ->> 'plat_id' from jsonb_array_elements(v_articles) a
                   where jsonb_typeof(a -> 'plat_id') = 'string'
                  union
                  select s ->> 'plat_id' from jsonb_array_elements(v_sugg) s
                   where jsonb_typeof(s -> 'plat_id') = 'string');

  -- États des articles de la version.
  select coalesce(jsonb_object_agg(a ->> 'id', jsonb_build_object(
           'epuise', e.epuise_le is not null and e.epuise_le = v_jour,
           'masque', e.masque)), '{}'::jsonb)
    into v_etats
    from jsonb_array_elements(v_articles) a
    join public.carte_digitale_etats e
      on e.etablissement_id = v_etab
     and e.article_id = (a ->> 'id')::uuid;

  -- Épuisés de la caisse : un nom de plat, jamais un compteur.
  select coalesce(jsonb_agg(x.plat_id order by x.plat_id), '[]'::jsonb) into v_caisse
    from (select distinct b.plat_id
            from public.caisse_boutons b
           where b.etablissement_id = v_etab
             and b.plat_id = any (v_plats)
             and (b.epuise_durable
                  or b.rupture_le = v_jour
                  or (b.portions_le = v_jour and b.portions_restantes is not null
                      and b.portions_restantes <= 0))) x;

  -- Allergènes : identifiants des recettes et des allergènes, rien d'autre.
  select coalesce(jsonb_object_agg(pl.id, coalesce((
           select jsonb_agg(r.recette_id order by r.ordre nulls last, r.recette_id)
             from public.plat_recettes r
            where r.plat_id = pl.id), '[]'::jsonb)), '{}'::jsonb)
    into v_alg_p
    from unnest(v_plats) as pl(id);

  select coalesce(jsonb_object_agg(rc.id, to_jsonb(coalesce(rc.allergenes_ids, '{}'::text[]))), '{}'::jsonb)
    into v_alg_r
    from public.recettes rc
   where rc.id in (select r.recette_id from public.plat_recettes r where r.plat_id = any (v_plats))
     and rc.statut is distinct from 'archivée';

  -- Traductions des textes de la version et des suggestions du jour.
  if p_langue <> 'fr' then
    select coalesce(jsonb_object_agg(t.source, t.cible), '{}'::jsonb) into v_trad
      from public.carte_traductions t
     where t.etablissement_id = v_etab
       and t.langue = p_langue
       and btrim(t.cible, E' \t\r\n') <> ''
       and t.source_hash in (
         select md5(btrim(x.texte, E' \t\r\n'))
           from (select v #>> '{}' as texte
                   from jsonb_path_query(v_version.contenu,
                          '$.volets[*].titre') v
                 union all
                 select v #>> '{}'
                   from jsonb_path_query(v_version.contenu,
                          '$.volets[*].rubriques[*].titre') v
                 union all
                 select a ->> 'nom' from jsonb_array_elements(v_articles) a
                 union all
                 select a ->> 'description' from jsonb_array_elements(v_articles) a
                 union all
                 select p ->> 'libelle'
                   from jsonb_array_elements(v_articles) a,
                        jsonb_array_elements(a -> 'prix') p
                 union all
                 select s ->> 'titre' from jsonb_array_elements(v_sugg) s
                 union all
                 select s ->> 'description' from jsonb_array_elements(v_sugg) s) x
          where x.texte is not null
            and btrim(x.texte, E' \t\r\n') <> '');
  end if;

  select exists (select 1 from public.qr_liens l
                  where l.etablissement_id = v_etab
                    and l.code = 'reservation'
                    and l.actif and not l.maintenance)
    into v_resa;

  v_res := jsonb_build_object(
    'statut', 'ok',
    'espace', v_espace,
    'langue', p_langue,
    'jour', to_char(v_jour, 'YYYY-MM-DD'),
    'maison', jsonb_build_object(
      'nom', v_nom,
      'site', v_site,
      'logo', case when public.qr_url_valide(v_logo) then v_logo end,
      'reservation', v_resa),
    'identite', v_identite,
    'version', jsonb_build_object(
      'id', v_version.id,
      'titre', v_version.titre,
      'mise_en_ligne_le', v_version.mise_en_ligne_le,
      'contenu', v_version.contenu),
    'etats', v_etats,
    'epuises_caisse', v_caisse,
    'suggestions', v_sugg,
    'allergenes', jsonb_build_object('plats', v_alg_p, 'recettes', v_alg_r),
    'traductions', v_trad);

  if octet_length(v_res::text) > c_max then
    v_res := jsonb_set(v_res, '{traductions}', '{}'::jsonb);
  end if;
  if octet_length(v_res::text) > c_max then
    return jsonb_build_object('statut', 'vide', 'maison', jsonb_build_object('nom', v_nom, 'site', v_site));
  end if;
  return v_res;
end;
$function$;

revoke all on function public.carte_digitale_publique(text, text) from public, anon, authenticated;
grant execute on function public.carte_digitale_publique(text, text) to anon, authenticated, service_role;

comment on function public.carte_digitale_publique(text, text) is
  'Carte digitale publique (/menu/<espace>[/en|/de]), porte anonyme avec qr_resoudre. Rend {statut: introuvable} | {statut: vide, maison: {nom, site}} | {statut: ok, espace, langue, jour, maison: {nom, site, logo, reservation}, identite, version: {id, titre, mise_en_ligne_le, contenu}, etats, epuises_caisse, suggestions, allergenes: {plats, recettes}, traductions}. Liste blanche, 512 Ko au plus, aucune écriture.';
