-- ============================================================================
-- QR permanents, lot 1a : la base
--
-- Plan validé par Jérémy le 16.12.2026 (docs/PLAN-QR-PERMANENTS-CARTE-DIGITALE-2026-12-16.md,
-- sections 4.1, 4.5 et 5) et brief du lot 1 (docs/BRIEF-QR-PERMANENTS-LOT-1-2026-12-16.md,
-- décisions Q-4 à Q-10), tous deux hors git.
--
-- Un QR imprimé code une adresse qui ne change jamais :
--   https://jouanet.com/q/<espace>/<code>
-- La destination vit ici et se change sans réimprimer.
--
-- 1. espaces_publics : l'espace public d'une maison (« woodland ») et son site
--    officiel. Une ligne par maison. L'espace et la maison ne changent jamais.
-- 2. qr_liens : un lien par code (« carte », « reservation ») : nom, type de
--    cible, adresse de cible, actif. Le code et la maison ne changent jamais ;
--    aucune suppression par l'API (désactiver seulement).
-- 3. qr_liens_historique : chaque création et chaque changement d'un lien
--    (avant, après, qui, quand), écrit par déclencheur, jamais par l'API.
-- 4. qr_passages : passages comptés par lien, jour de Zurich et source,
--    écrits par qr_resoudre seulement.
-- 5. qr_resoudre(espace, code, compter, source) : seule fonction exécutable
--    par anon. Rend la cible et compte le passage dans le même appel.
--
-- Droits (Q-7) :
--   lire liens, historique, passages, espace : l'équipe de la maison ;
--   changer la destination, le nom, désactiver, réactiver un lien, changer le
--   site officiel : consultant et patron de la maison (garde de
--   reservation_en_ligne_parametres) ;
--   créer l'espace d'une maison ou un lien : consultant de la maison ;
--   supprimer : personne, par l'API.
-- Miroir à l'écran (lot 1b) : mêmes rôles, boutons masqués sinon.
--
-- Type de cible : « url » seulement au lot 1 (contrainte qr_liens_type_cible) ;
-- le lot 3 l'élargit à carte_digitale et carte_imprimee par une migration
-- neuve. Ajouter un argument à qr_resoudre créerait une seconde signature
-- (PostgREST ne départage plus) : la remplacer par drop puis create, ou
-- garder ces quatre arguments.
--
-- Élargissement (expand) seulement : aucune table existante modifiée, le
-- front en ligne ne lit rien de neuf. Idempotente.
-- Retour arrière : 20261216_qr_permanents.rollback.sql.
-- Données de Woodland à part : data-20261216-qr-woodland/.
-- ============================================================================

-- ─── Fonctions d'aide ───────────────────────────────────────────────────────

-- Forme d'un espace et d'un code (Q-4) : minuscules, chiffres et tirets, 3 à
-- 40 caractères, ni tiret au début ni à la fin. Même expression que
-- carte_publique et les adresses de réservation en ligne.
create or replace function public.qr_mot_valide(p_mot text)
returns boolean
language sql
immutable
parallel safe
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select coalesce(p_mot ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$', false);
$function$;

-- Destination acceptée (Q-6) : https:// seulement, 500 caractères au plus,
-- caractères ASCII visibles seulement (aucun espace, aucun caractère de
-- contrôle, aucun accent : le front envoie new URL(saisie).href, qui encode
-- le chemin et passe l'hôte en punycode), aucune barre oblique inverse, hôte
-- non vide fait de lettres, chiffres, points et tirets, port facultatif. Un
-- « @ » avant l'hôte (identifiant) est refusé : l'hôte s'arrête au premier
-- « / », « ? » ou « # » et n'admet pas « @ ».
create or replace function public.qr_url_valide(p_url text)
returns boolean
language sql
immutable
parallel safe
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select coalesce(
    char_length(p_url) <= 500
    and p_url ~ '^[!-~]+$'
    and strpos(p_url, chr(92)) = 0
    and p_url ~ '^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#].*)?$',
    false);
$function$;

-- Jour de Zurich d'un instant : la clé des passages. À part pour être
-- éprouvée autour de minuit UTC.
create or replace function public.qr_jour_zurich(p_instant timestamptz)
returns date
language sql
stable
parallel safe
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select (p_instant at time zone 'Europe/Zurich')::date;
$function$;

-- ─── Tables ─────────────────────────────────────────────────────────────────

create table if not exists public.espaces_publics (
  etablissement_id text        primary key
                               references public.etablissements (id) on delete cascade,
  espace           text        not null
                               constraint espaces_publics_espace_forme check (public.qr_mot_valide(espace)),
  site_officiel    text        constraint espaces_publics_site_forme
                               check (site_officiel is null or public.qr_url_valide(site_officiel)),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint espaces_publics_espace_unique unique (espace)
);

comment on table public.espaces_publics is
  'Espace public d''une maison : le premier mot des adresses permanentes jouanet.com/q/<espace>/<code>, et son site officiel (lien des pages neutres). Une ligne par maison ; l''espace et la maison ne changent jamais.';

create table if not exists public.qr_liens (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null
                               references public.espaces_publics (etablissement_id) on delete cascade,
  code             text        not null
                               constraint qr_liens_code_forme check (public.qr_mot_valide(code)),
  nom              text        not null
                               constraint qr_liens_nom_forme check (char_length(btrim(nom)) between 1 and 80 and char_length(nom) <= 80),
  type_cible       text        not null default 'url'
                               constraint qr_liens_type_cible check (type_cible in ('url')),
  cible_url        text,
  actif            boolean     not null default true,
  created_at       timestamptz not null default now(),
  created_by       text,
  updated_at       timestamptz not null default now(),
  updated_by       text,
  constraint qr_liens_cible_url check (type_cible <> 'url' or (cible_url is not null and public.qr_url_valide(cible_url))),
  constraint qr_liens_code_unique unique (etablissement_id, code),
  -- Cible des clés composées de l'historique et des passages : la ligne
  -- fille porte la même maison que son lien.
  constraint qr_liens_id_etab_unique unique (id, etablissement_id)
);

comment on table public.qr_liens is
  'Lien permanent d''un QR imprimé : jouanet.com/q/<espace>/<code> mène à la cible. Code et maison figés par déclencheur ; aucune suppression par l''API, désactiver seulement. created_by et updated_by posés par déclencheur (auth.uid()::text), jamais par le client.';

create table if not exists public.qr_liens_historique (
  id               uuid        primary key default gen_random_uuid(),
  lien_id          uuid        not null,
  etablissement_id text        not null,
  action           text        not null
                               constraint qr_liens_historique_action check (action in ('creation', 'modification')),
  avant            jsonb,
  apres            jsonb       not null,
  par              text,
  created_at       timestamptz not null default now(),
  foreign key (lien_id, etablissement_id)
    references public.qr_liens (id, etablissement_id) on delete cascade
);
create index if not exists qr_liens_historique_lien_idx
  on public.qr_liens_historique (lien_id, etablissement_id, created_at desc);

comment on table public.qr_liens_historique is
  'Historique des liens permanents : une ligne par création et par changement (nom, type de cible, cible, actif), écrite par déclencheur. avant et apres portent ces quatre champs ; par = auth.uid()::text, nul pour une mise en place hors API.';

create table if not exists public.qr_passages (
  lien_id          uuid        not null,
  etablissement_id text        not null,
  jour             date        not null,
  source           text        not null
                               constraint qr_passages_source check (source in ('qr', 'carte')),
  nombre           integer     not null default 0
                               constraint qr_passages_nombre check (nombre >= 0),
  primary key (lien_id, etablissement_id, jour, source),
  foreign key (lien_id, etablissement_id)
    references public.qr_liens (id, etablissement_id) on delete cascade
);
create index if not exists qr_passages_etab_jour_idx
  on public.qr_passages (etablissement_id, jour);

comment on table public.qr_passages is
  'Passages par lien permanent, jour de Zurich et source (qr : scan d''un QR ; carte : lien suivi depuis la carte digitale, lot 3). Écrits par qr_resoudre seulement. Aucune donnée personnelle.';

-- ─── Gardes ─────────────────────────────────────────────────────────────────

-- Espace et maison figés ; dates posées par la base.
create or replace function public.espaces_publics_garde()
returns trigger
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;
  if new.etablissement_id is distinct from old.etablissement_id
     or new.espace is distinct from old.espace then
    raise exception 'L''espace public d''une maison ne change jamais' using errcode = '42501';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$function$;
revoke all on function public.espaces_publics_garde() from public, anon, authenticated;

drop trigger if exists espaces_publics_garde on public.espaces_publics;
create trigger espaces_publics_garde
  before insert or update on public.espaces_publics
  for each row execute function public.espaces_publics_garde();

-- Identifiant, code et maison figés ; auteur et dates posés par la base, pas
-- par le client (une valeur envoyée à l'insertion primerait sur un défaut).
create or replace function public.qr_liens_garde()
returns trigger
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := auth.uid()::text;
    new.updated_at := now();
    new.updated_by := auth.uid()::text;
    return new;
  end if;
  if new.id is distinct from old.id
     or new.etablissement_id is distinct from old.etablissement_id
     or new.code is distinct from old.code then
    raise exception 'Le code et la maison d''un lien permanent ne changent jamais' using errcode = '42501';
  end if;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.updated_at := now();
  new.updated_by := auth.uid()::text;
  return new;
end;
$function$;
revoke all on function public.qr_liens_garde() from public, anon, authenticated;

drop trigger if exists qr_liens_garde on public.qr_liens;
create trigger qr_liens_garde
  before insert or update on public.qr_liens
  for each row execute function public.qr_liens_garde();

-- Historique : une ligne par création, une par changement réel d'un des
-- quatre champs. SECURITY DEFINER : l'API n'a aucun droit d'écrire la table.
create or replace function public.qr_liens_journal()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_avant jsonb;
  v_apres jsonb;
begin
  v_apres := jsonb_build_object('nom', new.nom, 'type_cible', new.type_cible,
                                'cible_url', new.cible_url, 'actif', new.actif);
  if tg_op = 'UPDATE' then
    v_avant := jsonb_build_object('nom', old.nom, 'type_cible', old.type_cible,
                                  'cible_url', old.cible_url, 'actif', old.actif);
    if v_avant = v_apres then
      return null;
    end if;
  end if;
  insert into public.qr_liens_historique (lien_id, etablissement_id, action, avant, apres, par)
  values (new.id, new.etablissement_id,
          case when tg_op = 'INSERT' then 'creation' else 'modification' end,
          v_avant, v_apres, auth.uid()::text);
  return null;
end;
$function$;
revoke all on function public.qr_liens_journal() from public, anon, authenticated;

drop trigger if exists qr_liens_journal on public.qr_liens;
create trigger qr_liens_journal
  after insert or update on public.qr_liens
  for each row execute function public.qr_liens_journal();

-- ─── Droits et RLS ──────────────────────────────────────────────────────────

-- Les droits par défaut du projet donnent tout à anon et authenticated,
-- TRUNCATE compris, que la RLS ne couvre pas : on retire tout, puis on rend
-- ce que les politiques encadrent. Aucun DELETE.
alter table public.espaces_publics     enable row level security;
alter table public.qr_liens            enable row level security;
alter table public.qr_liens_historique enable row level security;
alter table public.qr_passages         enable row level security;

revoke all on public.espaces_publics, public.qr_liens, public.qr_liens_historique, public.qr_passages
  from public, anon, authenticated;
grant select, insert, update on public.espaces_publics, public.qr_liens to authenticated;
grant select on public.qr_liens_historique, public.qr_passages to authenticated;

-- Espace public : lecture par l'équipe ; création par le consultant ;
-- site officiel changé par le consultant ou le patron.
drop policy if exists espaces_publics_select on public.espaces_publics;
create policy espaces_publics_select on public.espaces_publics
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

drop policy if exists espaces_publics_insert on public.espaces_publics;
create policy espaces_publics_insert on public.espaces_publics
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id) and (select current_user_role()) = 'consultant');

drop policy if exists espaces_publics_update on public.espaces_publics;
create policy espaces_publics_update on public.espaces_publics
  for update to authenticated
  using (user_can_access_etab(etablissement_id) and (select current_user_role()) = any (array['consultant', 'patron']))
  with check (user_can_access_etab(etablissement_id) and (select current_user_role()) = any (array['consultant', 'patron']));

-- Liens : même partage.
drop policy if exists qr_liens_select on public.qr_liens;
create policy qr_liens_select on public.qr_liens
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

drop policy if exists qr_liens_insert on public.qr_liens;
create policy qr_liens_insert on public.qr_liens
  for insert to authenticated
  with check (user_can_access_etab(etablissement_id) and (select current_user_role()) = 'consultant');

drop policy if exists qr_liens_update on public.qr_liens;
create policy qr_liens_update on public.qr_liens
  for update to authenticated
  using (user_can_access_etab(etablissement_id) and (select current_user_role()) = any (array['consultant', 'patron']))
  with check (user_can_access_etab(etablissement_id) and (select current_user_role()) = any (array['consultant', 'patron']));

-- Historique et passages : lecture par l'équipe, aucune écriture par l'API.
drop policy if exists qr_liens_historique_select on public.qr_liens_historique;
create policy qr_liens_historique_select on public.qr_liens_historique
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

drop policy if exists qr_passages_select on public.qr_passages;
create policy qr_passages_select on public.qr_passages
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

-- Les fonctions d'aide servent les contraintes : authenticated les évalue à
-- chaque écriture. anon n'en exécute aucune.
revoke all on function public.qr_mot_valide(text) from public, anon;
revoke all on function public.qr_url_valide(text) from public, anon;
revoke all on function public.qr_jour_zurich(timestamptz) from public, anon;
grant execute on function public.qr_mot_valide(text) to authenticated, service_role;
grant execute on function public.qr_url_valide(text) to authenticated, service_role;
grant execute on function public.qr_jour_zurich(timestamptz) to authenticated, service_role;

-- ─── Résolution ─────────────────────────────────────────────────────────────

-- Rend un jsonb :
--   {"statut":"ok","cible":"https://..."}
--   {"statut":"inactif"[,"site":"https://..."]}      lien désactivé ou maison inactive
--   {"statut":"introuvable"[,"site":"https://..."]}  espace ou code inconnu ;
--                                                    site si l'espace est connu
-- « site » n'est présent que s'il est connu. Espace et code ramenés en
-- minuscules ; hors forme, « introuvable ». p_source vaut « qr » ou
-- « carte » ; toute autre valeur lève 22023. Avec p_compter et le statut ok,
-- +1 sur (lien, jour de Zurich, source), dans le même appel. Écrit : l'appel
-- passe par POST /rest/v1/rpc/qr_resoudre (un GET tourne en lecture seule).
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

  if not v_lien.actif or not v_actif or v_lien.type_cible <> 'url' or v_lien.cible_url is null then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'inactif', 'site', v_site));
  end if;

  if coalesce(p_compter, false) then
    insert into public.qr_passages as p (lien_id, etablissement_id, jour, source, nombre)
    values (v_lien.id, v_etab, public.qr_jour_zurich(now()), p_source, 1)
    on conflict (lien_id, etablissement_id, jour, source)
    do update set nombre = p.nombre + 1;
  end if;

  return jsonb_build_object('statut', 'ok', 'cible', v_lien.cible_url);
end;
$function$;

revoke all on function public.qr_resoudre(text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.qr_resoudre(text, text, boolean, text) to anon, authenticated, service_role;

comment on function public.qr_resoudre(text, text, boolean, text) is
  'Résolution d''un lien permanent jouanet.com/q/<espace>/<code>, seule fonction exécutable par anon. Rend {statut: ok, cible} | {statut: inactif, site?} | {statut: introuvable, site?}. Compte le passage (lien, jour de Zurich, source qr|carte) quand p_compter est vrai et le statut ok. Appel par POST.';
