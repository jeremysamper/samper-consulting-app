-- ============================================================================
-- Carte digitale, lot 2a : la base
--
-- Plan validé par Jérémy le 16.12.2026 (docs/PLAN-QR-PERMANENTS-CARTE-DIGITALE-2026-12-16.md,
-- sections 4.2, 5 et 8) et brief du lot 2 (docs/BRIEF-CARTE-DIGITALE-LOT-2-2026-12-16.md,
-- contrat C-2 à C-10), tous deux hors git.
--
-- Une carte digitale par maison. Une version est une ligne de
-- cartes_digitales, son contenu entier dans un jsonb : passer d'une version à
-- la suivante tient dans une écriture.
--
-- 1. cartes_digitales : les versions. Statut lu sur la date de mise en ligne,
--    sans tâche planifiée (vue cartes_digitales_versions) :
--      sans date : brouillon ; date à venir : programmee ;
--      la plus récente des dates passées de la maison : publiee ;
--      les autres dates passées : archivee.
--    Une version en ligne ou archivée ne change plus (déclencheur). Seul un
--    brouillon se supprime.
-- 2. carte_digitale_etats : épuisé du jour (jour de Zurich) et masqué, par
--    article. Aucune suppression par l'API.
-- 3. carte_digitale_suggestions : suggestions du moment, entre deux jours de
--    Zurich (31 jours au plus).
-- 4. Fonctions (security invoker, les politiques s'appliquent) : publier,
--    deprogrammer, dupliquer, restaurer, poser_etat.
--
-- Droits (C-8) :
--   lire : l'équipe de la maison (user_can_access_etab) ;
--   versions et suggestions (créer, modifier, publier, programmer,
--   dupliquer, restaurer, supprimer) : la garde exacte de cartes_graphiques,
--   user_can_access_etab et user_peut_gerer('recettes', consultant, patron,
--   resp_cuisine) ;
--   épuisé et masqué : user_can_access_etab et user_peut_ouvrir('recettes',
--   rôles qui ont la page Cartes & Recettes par défaut dans
--   defaultPermissions de src/modules/moduleConfig.js : consultant, patron,
--   resp_cuisine, cuisinier) ;
--   anon : rien.
--
-- Rien de public au lot 2 : la lecture anonyme vient au lot 3.
-- Élargissement (expand) seulement : aucune table ni fonction existante
-- modifiée, le front en ligne ne lit rien de neuf. Idempotente.
-- Retour arrière : 20261216_carte_digitale.rollback.sql.
-- ============================================================================

-- ─── Fonctions d'aide ───────────────────────────────────────────────────────

-- Jour de Zurich d'un instant : l'épuisé du jour et les bornes des
-- suggestions. À part pour être éprouvée autour de minuit UTC.
create or replace function public.carte_digitale_jour_zurich(p_instant timestamptz)
returns date
language sql
stable
parallel safe
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select (p_instant at time zone 'Europe/Zurich')::date;
$function$;

-- Forme exacte du contenu (C-5). Toute clé absente ou en trop est refusée, à
-- tout niveau :
--   {"volets":[{"id","titre","du","au","rubriques":[{"id","titre",
--     "articles":[{"id","plat_id","nom","description","prix":[{"libelle","chf"}],
--     "photo","regimes","en_avant"}]}]}]}
-- id : uuid ; titre : 1 à 80 caractères, pas blanc seul ; du, au :
-- AAAA-MM-JJ ou null, les deux ou aucun, au >= du ; plat_id : texte non vide
-- ou null ; nom : 1 à 120, pas blanc seul ; description : 600 au plus ou
-- null ; prix : 0 à 6 lignes, libelle 40 au plus (vide permis), chf nombre
-- de 0 à 10 000, deux décimales au plus ; photo : https:// de 500 caractères
-- au plus (ASCII visible, sans barre oblique inverse) ou null ; regimes :
-- tableau sans doublon pris dans vegetarien, vegetalien, sans_gluten ;
-- en_avant : booléen. Plafonds : 12 volets, 40 rubriques par volet, 150
-- articles par rubrique, 400 Ko (octet_length(contenu::text), 409 600).
create or replace function public.carte_digitale_contenu_valide(p_contenu jsonb)
returns boolean
language plpgsql
immutable
parallel safe
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  c_uuid constant text := '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$';
  c_jour constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
  v_volet jsonb;
  v_rub jsonb;
  v_art jsonb;
  v_prix jsonb;
  v_du date;
  v_au date;
  v_chf numeric;
begin
  if p_contenu is null or jsonb_typeof(p_contenu) <> 'object' then
    return false;
  end if;
  if octet_length(p_contenu::text) > 409600 then
    return false;
  end if;
  if (select array_agg(k collate "C" order by k collate "C") from jsonb_object_keys(p_contenu) k) is distinct from array['volets'] then
    return false;
  end if;
  if jsonb_typeof(p_contenu -> 'volets') <> 'array' or jsonb_array_length(p_contenu -> 'volets') > 12 then
    return false;
  end if;

  for v_volet in select value from jsonb_array_elements(p_contenu -> 'volets') loop
    if jsonb_typeof(v_volet) <> 'object'
       or (select array_agg(k collate "C" order by k collate "C") from jsonb_object_keys(v_volet) k)
          is distinct from array['au', 'du', 'id', 'rubriques', 'titre'] then
      return false;
    end if;
    if jsonb_typeof(v_volet -> 'id') <> 'string' or not (v_volet ->> 'id') ~ c_uuid then
      return false;
    end if;
    if jsonb_typeof(v_volet -> 'titre') <> 'string'
       or char_length(v_volet ->> 'titre') > 80
       or char_length(btrim(v_volet ->> 'titre')) < 1 then
      return false;
    end if;
    -- du et au : les deux nuls, ou les deux en AAAA-MM-JJ, au >= du.
    if jsonb_typeof(v_volet -> 'du') = 'null' and jsonb_typeof(v_volet -> 'au') = 'null' then
      null;
    elsif jsonb_typeof(v_volet -> 'du') = 'string' and jsonb_typeof(v_volet -> 'au') = 'string'
          and (v_volet ->> 'du') ~ c_jour and (v_volet ->> 'au') ~ c_jour then
      begin
        v_du := to_date(v_volet ->> 'du', 'YYYY-MM-DD');
        v_au := to_date(v_volet ->> 'au', 'YYYY-MM-DD');
      exception when others then
        return false;
      end;
      -- to_date admet le 30 février : la date relue doit être la date écrite.
      if to_char(v_du, 'YYYY-MM-DD') <> (v_volet ->> 'du')
         or to_char(v_au, 'YYYY-MM-DD') <> (v_volet ->> 'au')
         or v_au < v_du then
        return false;
      end if;
    else
      return false;
    end if;
    if jsonb_typeof(v_volet -> 'rubriques') <> 'array' or jsonb_array_length(v_volet -> 'rubriques') > 40 then
      return false;
    end if;

    for v_rub in select value from jsonb_array_elements(v_volet -> 'rubriques') loop
      if jsonb_typeof(v_rub) <> 'object'
         or (select array_agg(k collate "C" order by k collate "C") from jsonb_object_keys(v_rub) k)
            is distinct from array['articles', 'id', 'titre'] then
        return false;
      end if;
      if jsonb_typeof(v_rub -> 'id') <> 'string' or not (v_rub ->> 'id') ~ c_uuid then
        return false;
      end if;
      if jsonb_typeof(v_rub -> 'titre') <> 'string'
         or char_length(v_rub ->> 'titre') > 80
         or char_length(btrim(v_rub ->> 'titre')) < 1 then
        return false;
      end if;
      if jsonb_typeof(v_rub -> 'articles') <> 'array' or jsonb_array_length(v_rub -> 'articles') > 150 then
        return false;
      end if;

      for v_art in select value from jsonb_array_elements(v_rub -> 'articles') loop
        if jsonb_typeof(v_art) <> 'object'
           or (select array_agg(k collate "C" order by k collate "C") from jsonb_object_keys(v_art) k)
              is distinct from array['description', 'en_avant', 'id', 'nom', 'photo', 'plat_id', 'prix', 'regimes'] then
          return false;
        end if;
        if jsonb_typeof(v_art -> 'id') <> 'string' or not (v_art ->> 'id') ~ c_uuid then
          return false;
        end if;
        if not (jsonb_typeof(v_art -> 'plat_id') = 'null'
                or (jsonb_typeof(v_art -> 'plat_id') = 'string' and char_length(v_art ->> 'plat_id') between 1 and 200)) then
          return false;
        end if;
        if jsonb_typeof(v_art -> 'nom') <> 'string'
           or char_length(v_art ->> 'nom') > 120
           or char_length(btrim(v_art ->> 'nom')) < 1 then
          return false;
        end if;
        if not (jsonb_typeof(v_art -> 'description') = 'null'
                or (jsonb_typeof(v_art -> 'description') = 'string' and char_length(v_art ->> 'description') <= 600)) then
          return false;
        end if;
        if not (jsonb_typeof(v_art -> 'photo') = 'null'
                or (jsonb_typeof(v_art -> 'photo') = 'string'
                    and char_length(v_art ->> 'photo') <= 500
                    and (v_art ->> 'photo') ~ '^[!-~]+$'
                    and strpos(v_art ->> 'photo', chr(92)) = 0
                    and (v_art ->> 'photo') ~ '^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$')) then
          return false;
        end if;
        if jsonb_typeof(v_art -> 'en_avant') <> 'boolean' then
          return false;
        end if;
        if jsonb_typeof(v_art -> 'regimes') <> 'array'
           or exists (select 1 from jsonb_array_elements(v_art -> 'regimes') r
                       where jsonb_typeof(r) <> 'string'
                          or (r #>> '{}') not in ('vegetarien', 'vegetalien', 'sans_gluten'))
           or (select count(*) from jsonb_array_elements(v_art -> 'regimes'))
              <> (select count(distinct r) from jsonb_array_elements(v_art -> 'regimes') r) then
          return false;
        end if;
        if jsonb_typeof(v_art -> 'prix') <> 'array' or jsonb_array_length(v_art -> 'prix') > 6 then
          return false;
        end if;
        for v_prix in select value from jsonb_array_elements(v_art -> 'prix') loop
          if jsonb_typeof(v_prix) <> 'object'
             or (select array_agg(k collate "C" order by k collate "C") from jsonb_object_keys(v_prix) k)
                is distinct from array['chf', 'libelle'] then
            return false;
          end if;
          if jsonb_typeof(v_prix -> 'libelle') <> 'string' or char_length(v_prix ->> 'libelle') > 40 then
            return false;
          end if;
          if jsonb_typeof(v_prix -> 'chf') <> 'number' then
            return false;
          end if;
          v_chf := (v_prix ->> 'chf')::numeric;
          if v_chf < 0 or v_chf > 10000 or v_chf <> round(v_chf, 2) then
            return false;
          end if;
        end loop;
      end loop;
    end loop;
  end loop;

  return true;
end;
$function$;

-- ─── Tables ─────────────────────────────────────────────────────────────────

create table if not exists public.cartes_digitales (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null
                               references public.etablissements (id) on delete cascade,
  titre            text        not null
                               constraint cartes_digitales_titre_forme
                               check (char_length(btrim(titre)) >= 1 and char_length(titre) <= 120),
  contenu          jsonb       not null default '{"volets": []}'::jsonb
                               constraint cartes_digitales_contenu_forme
                               check (public.carte_digitale_contenu_valide(contenu)),
  mise_en_ligne_le timestamptz,
  restauree_de     uuid,
  cree_le          timestamptz not null default now(),
  cree_par         text,
  modifie_le       timestamptz not null default now(),
  modifie_par      text,
  -- Cible de la clé composée de restauree_de : l'archive restaurée est de
  -- la même maison.
  constraint cartes_digitales_id_etab_unique unique (id, etablissement_id),
  constraint cartes_digitales_restauree_de_fkey
    foreign key (restauree_de, etablissement_id)
    references public.cartes_digitales (id, etablissement_id)
);

create index if not exists cartes_digitales_etab_idx
  on public.cartes_digitales (etablissement_id);
create index if not exists cartes_digitales_restauree_de_idx
  on public.cartes_digitales (restauree_de, etablissement_id)
  where restauree_de is not null;
-- Deux versions d'une maison ne partagent jamais la même heure de mise en
-- ligne (23505 sur cet index).
create unique index if not exists cartes_digitales_heure_unique
  on public.cartes_digitales (etablissement_id, mise_en_ligne_le)
  where mise_en_ligne_le is not null;

comment on table public.cartes_digitales is
  'Versions de la carte digitale d''une maison. Statut lu sur mise_en_ligne_le (vue cartes_digitales_versions) : nulle = brouillon, à venir = programmee, la plus récente passée = publiee, les autres passées = archivee. Version en ligne ou archivée figée par déclencheur ; seul un brouillon se supprime. cree_* et modifie_* posés par la base (auth.uid()::text).';

create table if not exists public.carte_digitale_etats (
  etablissement_id text        not null
                               references public.etablissements (id) on delete cascade,
  article_id       uuid        not null,
  plat_id          text,
  epuise_le        date,
  masque           boolean     not null default false,
  modifie_le       timestamptz not null default now(),
  modifie_par      text,
  primary key (etablissement_id, article_id)
);

comment on table public.carte_digitale_etats is
  'État du jour d''un article de la carte digitale : épuisé pour le jour de Zurich epuise_le (tombe seul le lendemain), masqué jusqu''à ce qu''on le lève. Écrit par carte_digitale_poser_etat ; aucune suppression par l''API.';

create table if not exists public.carte_digitale_suggestions (
  id               uuid         primary key default gen_random_uuid(),
  etablissement_id text         not null
                                references public.etablissements (id) on delete cascade,
  titre            text         not null
                                constraint carte_digitale_suggestions_titre_forme
                                check (char_length(btrim(titre)) >= 1 and char_length(titre) <= 120),
  description      text
                                constraint carte_digitale_suggestions_description_forme
                                check (description is null or char_length(description) <= 400),
  prix_chf         numeric(8,2)
                                constraint carte_digitale_suggestions_prix_positif
                                check (prix_chf is null or prix_chf > 0),
  plat_id          text,
  du               date         not null,
  au               date         not null,
  ordre            integer      not null default 0,
  cree_le          timestamptz  not null default now(),
  cree_par         text,
  modifie_le       timestamptz  not null default now(),
  modifie_par      text,
  constraint carte_digitale_suggestions_periode
    check (au >= du and au - du <= 30)
);

create index if not exists carte_digitale_suggestions_etab_idx
  on public.carte_digitale_suggestions (etablissement_id, du, au);

comment on table public.carte_digitale_suggestions is
  'Suggestions du moment, montrées en tête de la carte digitale entre du et au (jours de Zurich, 31 jours au plus). cree_* et modifie_* posés par la base.';

-- ─── Gardes ─────────────────────────────────────────────────────────────────

-- Versions : auteur et dates posés par la base ; identifiant, maison et
-- provenance figés ; version en ligne ou archivée figée (C-6) ; jamais de
-- mise en ligne dans le passé ; la provenance d'une restauration est une
-- version déjà mise en ligne.
create or replace function public.cartes_digitales_garde()
returns trigger
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'DELETE' then
    -- Seul un brouillon se supprime. Une suppression en cascade (maison
    -- supprimée) passe : elle arrive par le déclencheur de la clé étrangère.
    if old.mise_en_ligne_le is not null and pg_trigger_depth() = 1 then
      raise exception 'carte_digitale_supprimer_brouillon: seul un brouillon se supprime'
        using errcode = '55000';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.cree_le := now();
    new.cree_par := auth.uid()::text;
    new.modifie_le := now();
    new.modifie_par := auth.uid()::text;
    if new.mise_en_ligne_le is not null and new.mise_en_ligne_le < now() then
      raise exception 'carte_digitale_date_passee: une mise en ligne ne se date pas dans le passé'
        using errcode = '22023';
    end if;
    if new.restauree_de is not null and not exists (
      select 1 from public.cartes_digitales s
       where s.id = new.restauree_de
         and s.etablissement_id = new.etablissement_id
         and s.mise_en_ligne_le <= now()) then
      raise exception 'carte_digitale_pas_archivee: seule une version déjà mise en ligne se restaure'
        using errcode = '55000';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id
     or new.etablissement_id is distinct from old.etablissement_id
     or new.restauree_de is distinct from old.restauree_de then
    raise exception 'carte_digitale_figee: l''identifiant, la maison et la provenance d''une version ne changent jamais'
      using errcode = '42501';
  end if;
  if old.mise_en_ligne_le is not null and old.mise_en_ligne_le <= now()
     and (new.titre is distinct from old.titre
          or new.contenu is distinct from old.contenu
          or new.mise_en_ligne_le is distinct from old.mise_en_ligne_le) then
    raise exception 'carte_digitale_gelee: une version en ligne ou archivée ne change plus'
      using errcode = '55000';
  end if;
  if new.mise_en_ligne_le is distinct from old.mise_en_ligne_le
     and new.mise_en_ligne_le is not null and new.mise_en_ligne_le < now() then
    raise exception 'carte_digitale_date_passee: une mise en ligne ne se date pas dans le passé'
      using errcode = '22023';
  end if;
  new.cree_le := old.cree_le;
  new.cree_par := old.cree_par;
  new.modifie_le := now();
  new.modifie_par := auth.uid()::text;
  return new;
end;
$function$;
revoke all on function public.cartes_digitales_garde() from public, anon, authenticated;

drop trigger if exists cartes_digitales_garde on public.cartes_digitales;
create trigger cartes_digitales_garde
  before insert or update or delete on public.cartes_digitales
  for each row execute function public.cartes_digitales_garde();

-- États : auteur et date posés par la base ; maison et article figés ;
-- l'épuisé ne se pose que pour le jour de Zurich en cours ; un plat lié est
-- un plat de la maison. Même règle que carte_digitale_poser_etat, pour une
-- écriture directe.
create or replace function public.carte_digitale_etats_garde()
returns trigger
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'UPDATE' and (new.etablissement_id is distinct from old.etablissement_id
                           or new.article_id is distinct from old.article_id) then
    raise exception 'carte_digitale_figee: la maison et l''article d''un état ne changent jamais'
      using errcode = '42501';
  end if;
  if new.epuise_le is not null
     and (tg_op = 'INSERT' or new.epuise_le is distinct from old.epuise_le)
     and new.epuise_le <> public.carte_digitale_jour_zurich(now()) then
    raise exception 'carte_digitale_jour: l''épuisé se pose pour le jour de Zurich en cours'
      using errcode = '22023';
  end if;
  if new.plat_id is not null
     and (tg_op = 'INSERT' or new.plat_id is distinct from old.plat_id)
     and not exists (select 1 from public.plats p
                      where p.id = new.plat_id and p.etablissement_id = new.etablissement_id) then
    raise exception 'carte_digitale_plat_inconnu: plat inconnu pour cette maison'
      using errcode = '22023';
  end if;
  new.modifie_le := now();
  new.modifie_par := auth.uid()::text;
  return new;
end;
$function$;
revoke all on function public.carte_digitale_etats_garde() from public, anon, authenticated;

drop trigger if exists carte_digitale_etats_garde on public.carte_digitale_etats;
create trigger carte_digitale_etats_garde
  before insert or update on public.carte_digitale_etats
  for each row execute function public.carte_digitale_etats_garde();

-- Suggestions : auteur et dates posés par la base ; identifiant et maison
-- figés ; un plat lié est un plat de la maison.
create or replace function public.carte_digitale_suggestions_garde()
returns trigger
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'INSERT' then
    new.cree_le := now();
    new.cree_par := auth.uid()::text;
  else
    if new.id is distinct from old.id or new.etablissement_id is distinct from old.etablissement_id then
      raise exception 'carte_digitale_figee: l''identifiant et la maison d''une suggestion ne changent jamais'
        using errcode = '42501';
    end if;
    new.cree_le := old.cree_le;
    new.cree_par := old.cree_par;
  end if;
  if new.plat_id is not null
     and (tg_op = 'INSERT' or new.plat_id is distinct from old.plat_id)
     and not exists (select 1 from public.plats p
                      where p.id = new.plat_id and p.etablissement_id = new.etablissement_id) then
    raise exception 'carte_digitale_plat_inconnu: plat inconnu pour cette maison'
      using errcode = '22023';
  end if;
  new.modifie_le := now();
  new.modifie_par := auth.uid()::text;
  return new;
end;
$function$;
revoke all on function public.carte_digitale_suggestions_garde() from public, anon, authenticated;

drop trigger if exists carte_digitale_suggestions_garde on public.carte_digitale_suggestions;
create trigger carte_digitale_suggestions_garde
  before insert or update on public.carte_digitale_suggestions
  for each row execute function public.carte_digitale_suggestions_garde();

-- ─── Droits et RLS ──────────────────────────────────────────────────────────

-- Les droits par défaut du projet donnent tout à anon et authenticated,
-- TRUNCATE compris, que la RLS ne couvre pas : on retire tout, puis on rend
-- ce que les politiques encadrent. Aucune suppression d'un état.
alter table public.cartes_digitales           enable row level security;
alter table public.carte_digitale_etats       enable row level security;
alter table public.carte_digitale_suggestions enable row level security;

revoke all on public.cartes_digitales, public.carte_digitale_etats, public.carte_digitale_suggestions
  from public, anon, authenticated;
grant select, insert, update, delete on public.cartes_digitales, public.carte_digitale_suggestions to authenticated;
grant select, insert, update on public.carte_digitale_etats to authenticated;

-- Versions : lecture par l'équipe ; écriture par la garde de cartes_graphiques.
drop policy if exists cartes_digitales_select on public.cartes_digitales;
create policy cartes_digitales_select on public.cartes_digitales
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

drop policy if exists cartes_digitales_insert on public.cartes_digitales;
create policy cartes_digitales_insert on public.cartes_digitales
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));

drop policy if exists cartes_digitales_update on public.cartes_digitales;
create policy cartes_digitales_update on public.cartes_digitales
  for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])))
  with check (user_can_access_etab(etablissement_id)
              and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));

-- Suppression : la politique laisse voir toute version de la maison, le
-- déclencheur refuse en clair tout ce qui n'est pas un brouillon (55000).
drop policy if exists cartes_digitales_delete on public.cartes_digitales;
create policy cartes_digitales_delete on public.cartes_digitales
  for delete to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));

-- Suggestions : même partage.
drop policy if exists carte_digitale_suggestions_select on public.carte_digitale_suggestions;
create policy carte_digitale_suggestions_select on public.carte_digitale_suggestions
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

drop policy if exists carte_digitale_suggestions_insert on public.carte_digitale_suggestions;
create policy carte_digitale_suggestions_insert on public.carte_digitale_suggestions
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));

drop policy if exists carte_digitale_suggestions_update on public.carte_digitale_suggestions;
create policy carte_digitale_suggestions_update on public.carte_digitale_suggestions
  for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])))
  with check (user_can_access_etab(etablissement_id)
              and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));

drop policy if exists carte_digitale_suggestions_delete on public.carte_digitale_suggestions;
create policy carte_digitale_suggestions_delete on public.carte_digitale_suggestions
  for delete to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])));

-- États : lecture par l'équipe ; épuisé et masqué par ceux qui ouvrent la
-- page Cartes & Recettes. Aucune politique de suppression.
drop policy if exists carte_digitale_etats_select on public.carte_digitale_etats;
create policy carte_digitale_etats_select on public.carte_digitale_etats
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

drop policy if exists carte_digitale_etats_insert on public.carte_digitale_etats;
create policy carte_digitale_etats_insert on public.carte_digitale_etats
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id)
              and (select user_peut_ouvrir('recettes', array['consultant', 'patron', 'resp_cuisine', 'cuisinier'])));

drop policy if exists carte_digitale_etats_update on public.carte_digitale_etats;
create policy carte_digitale_etats_update on public.carte_digitale_etats
  for update to authenticated
  using (user_can_access_etab(etablissement_id)
         and (select user_peut_ouvrir('recettes', array['consultant', 'patron', 'resp_cuisine', 'cuisinier'])))
  with check (user_can_access_etab(etablissement_id)
              and (select user_peut_ouvrir('recettes', array['consultant', 'patron', 'resp_cuisine', 'cuisinier'])));

-- ─── Vue des statuts (C-4) ──────────────────────────────────────────────────

-- security_invoker : les politiques de la table s'appliquent à qui lit. La
-- fenêtre par maison ne voit que des lignes d'une même maison, toutes
-- visibles de son équipe.
create or replace view public.cartes_digitales_versions
with (security_invoker = true)
as
select v.id,
       v.etablissement_id,
       v.titre,
       v.contenu,
       v.mise_en_ligne_le,
       v.restauree_de,
       v.cree_le,
       v.cree_par,
       v.modifie_le,
       v.modifie_par,
       case
         when v.mise_en_ligne_le is null then 'brouillon'
         when v.mise_en_ligne_le > now() then 'programmee'
         when v.mise_en_ligne_le = max(v.mise_en_ligne_le) filter (where v.mise_en_ligne_le <= now())
                                     over (partition by v.etablissement_id) then 'publiee'
         else 'archivee'
       end as statut
  from public.cartes_digitales v;

revoke all on public.cartes_digitales_versions from public, anon, authenticated;
grant select on public.cartes_digitales_versions to authenticated;

comment on view public.cartes_digitales_versions is
  'cartes_digitales plus la colonne statut (brouillon, programmee, publiee, archivee), lue sur mise_en_ligne_le et l''heure de la base. security_invoker.';

-- ─── Fonctions (C-7) ────────────────────────────────────────────────────────

-- Version visible de l'appelant et droit de la gérer. Lève P0002 si la
-- version est absente ou d'une autre maison, 42501 sans le droit.
create or replace function public.carte_digitale_version_geree(p_version uuid)
returns public.cartes_digitales
language plpgsql
volatile
security invoker
set search_path to 'public', 'pg_temp'
as $function$
declare
  v public.cartes_digitales;
begin
  select * into v from public.cartes_digitales where id = p_version;
  if v.id is null then
    raise exception 'carte_digitale_introuvable: version introuvable' using errcode = 'P0002';
  end if;
  if not (public.user_can_access_etab(v.etablissement_id)
          and public.user_peut_gerer('recettes', array['consultant', 'patron', 'resp_cuisine'])) then
    raise exception 'carte_digitale_refus: droit de gérer la carte requis' using errcode = '42501';
  end if;
  -- Verrou pris après le contrôle du droit : un SELECT FOR UPDATE passe par
  -- la politique de modification, qui cacherait la ligne à qui ne la gère pas.
  select * into v from public.cartes_digitales where id = p_version for update;
  return v;
end;
$function$;

-- Publier maintenant (p_le nul) ou programmer (p_le à venir). Refuse une
-- date passée et une version déjà en ligne ou archivée.
-- Rend {"id", "mise_en_ligne_le", "statut"} (statut publiee ou programmee).
create or replace function public.carte_digitale_publier(p_version uuid, p_le timestamptz default null)
returns jsonb
language plpgsql
volatile
security invoker
set search_path to 'public', 'pg_temp'
as $function$
declare
  v public.cartes_digitales;
  v_le timestamptz := coalesce(p_le, now());
begin
  v := public.carte_digitale_version_geree(p_version);
  if v.mise_en_ligne_le is not null and v.mise_en_ligne_le <= now() then
    raise exception 'carte_digitale_deja_en_ligne: cette version est déjà en ligne ou archivée'
      using errcode = '55000';
  end if;
  if v_le < now() then
    raise exception 'carte_digitale_date_passee: une mise en ligne ne se date pas dans le passé'
      using errcode = '22023';
  end if;
  update public.cartes_digitales set mise_en_ligne_le = v_le where id = v.id;
  return jsonb_build_object(
    'id', v.id,
    'mise_en_ligne_le', v_le,
    'statut', case when v_le <= now() then 'publiee' else 'programmee' end);
end;
$function$;

-- Remettre en brouillon une version programmée.
-- Rend {"id", "mise_en_ligne_le": null, "statut": "brouillon"}.
create or replace function public.carte_digitale_deprogrammer(p_version uuid)
returns jsonb
language plpgsql
volatile
security invoker
set search_path to 'public', 'pg_temp'
as $function$
declare
  v public.cartes_digitales;
begin
  v := public.carte_digitale_version_geree(p_version);
  if v.mise_en_ligne_le is null or v.mise_en_ligne_le <= now() then
    raise exception 'carte_digitale_pas_programmee: seule une version programmée se déprogramme'
      using errcode = '55000';
  end if;
  update public.cartes_digitales set mise_en_ligne_le = null where id = v.id;
  return jsonb_build_object('id', v.id, 'mise_en_ligne_le', null, 'statut', 'brouillon');
end;
$function$;

-- Nouveau brouillon depuis une version de tout statut : même maison, même
-- contenu (mêmes id de volets, rubriques et articles), titre repris si
-- p_titre est nul. Rend l'id du brouillon.
create or replace function public.carte_digitale_dupliquer(p_version uuid, p_titre text default null)
returns uuid
language plpgsql
volatile
security invoker
set search_path to 'public', 'pg_temp'
as $function$
declare
  v public.cartes_digitales;
  v_id uuid;
begin
  v := public.carte_digitale_version_geree(p_version);
  insert into public.cartes_digitales (etablissement_id, titre, contenu)
  values (v.etablissement_id, coalesce(p_titre, v.titre), v.contenu)
  returning id into v_id;
  return v_id;
end;
$function$;

-- Copie d'une version archivée, restauree_de posé, mise en ligne à p_le (à
-- venir) ou tout de suite si p_le est nul, en une transaction. L'archive
-- reste intacte. Rend l'id de la copie.
create or replace function public.carte_digitale_restaurer(p_version uuid, p_le timestamptz default null)
returns uuid
language plpgsql
volatile
security invoker
set search_path to 'public', 'pg_temp'
as $function$
declare
  v public.cartes_digitales;
  v_le timestamptz := coalesce(p_le, now());
  v_id uuid;
begin
  v := public.carte_digitale_version_geree(p_version);
  if v.mise_en_ligne_le is null or v.mise_en_ligne_le > now()
     or v.mise_en_ligne_le = (select max(c.mise_en_ligne_le) from public.cartes_digitales c
                               where c.etablissement_id = v.etablissement_id
                                 and c.mise_en_ligne_le <= now()) then
    raise exception 'carte_digitale_pas_archivee: seule une version archivée se restaure'
      using errcode = '55000';
  end if;
  if v_le < now() then
    raise exception 'carte_digitale_date_passee: une mise en ligne ne se date pas dans le passé'
      using errcode = '22023';
  end if;
  insert into public.cartes_digitales (etablissement_id, titre, contenu, mise_en_ligne_le, restauree_de)
  values (v.etablissement_id, v.titre, v.contenu, v_le, v.id)
  returning id into v_id;
  return v_id;
end;
$function$;

-- Épuisé du jour et masqué d'un article. p_epuise vrai : épuisé pour le jour
-- de Zurich en cours (pris par la base) ; faux : remis en vente ; nul : sans
-- changement. p_masque : de même. p_plat : plat lié (plat de la maison) ou
-- nul. Rend {"etablissement_id", "article_id", "plat_id", "epuise_le",
-- "epuise", "masque", "jour"}, epuise = (epuise_le = jour).
create or replace function public.carte_digitale_poser_etat(
  p_etablissement text,
  p_article uuid,
  p_plat text,
  p_epuise boolean,
  p_masque boolean
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_jour date := public.carte_digitale_jour_zurich(now());
  e public.carte_digitale_etats;
begin
  if p_etablissement is null or p_article is null then
    raise exception 'carte_digitale_parametre: maison et article requis' using errcode = '22023';
  end if;
  if not (public.user_can_access_etab(p_etablissement)
          and public.user_peut_ouvrir('recettes', array['consultant', 'patron', 'resp_cuisine', 'cuisinier'])) then
    raise exception 'carte_digitale_refus: accès à Cartes & Recettes requis' using errcode = '42501';
  end if;
  insert into public.carte_digitale_etats as t (etablissement_id, article_id, plat_id, epuise_le, masque)
  values (p_etablissement, p_article, p_plat,
          case when coalesce(p_epuise, false) then v_jour end,
          coalesce(p_masque, false))
  on conflict (etablissement_id, article_id) do update
    set plat_id   = excluded.plat_id,
        epuise_le = case when p_epuise is null then t.epuise_le else excluded.epuise_le end,
        masque    = case when p_masque is null then t.masque else excluded.masque end
  returning t.* into e;
  return jsonb_build_object(
    'etablissement_id', e.etablissement_id,
    'article_id', e.article_id,
    'plat_id', e.plat_id,
    'epuise_le', e.epuise_le,
    'epuise', e.epuise_le is not null and e.epuise_le = v_jour,
    'masque', e.masque,
    'jour', v_jour);
end;
$function$;

-- ─── Exécution des fonctions ────────────────────────────────────────────────

-- Fonctions d'aide : authenticated les évalue (contrainte, déclencheurs).
-- anon n'exécute aucune fonction neuve.
revoke all on function public.carte_digitale_jour_zurich(timestamptz) from public, anon;
revoke all on function public.carte_digitale_contenu_valide(jsonb) from public, anon;
revoke all on function public.carte_digitale_version_geree(uuid) from public, anon;
revoke all on function public.carte_digitale_publier(uuid, timestamptz) from public, anon;
revoke all on function public.carte_digitale_deprogrammer(uuid) from public, anon;
revoke all on function public.carte_digitale_dupliquer(uuid, text) from public, anon;
revoke all on function public.carte_digitale_restaurer(uuid, timestamptz) from public, anon;
revoke all on function public.carte_digitale_poser_etat(text, uuid, text, boolean, boolean) from public, anon;

grant execute on function public.carte_digitale_jour_zurich(timestamptz) to authenticated, service_role;
grant execute on function public.carte_digitale_contenu_valide(jsonb) to authenticated, service_role;
grant execute on function public.carte_digitale_version_geree(uuid) to authenticated, service_role;
grant execute on function public.carte_digitale_publier(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.carte_digitale_deprogrammer(uuid) to authenticated, service_role;
grant execute on function public.carte_digitale_dupliquer(uuid, text) to authenticated, service_role;
grant execute on function public.carte_digitale_restaurer(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.carte_digitale_poser_etat(text, uuid, text, boolean, boolean) to authenticated, service_role;
