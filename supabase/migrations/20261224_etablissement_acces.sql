-- ============================================================================
-- Compte d'un établissement : identifiant et mot de passe (24.12.2026)
--
-- Décision de Jérémy du 24.12.2026 : un établissement a son propre compte,
-- avec ses informations, ses modules et ses identifiants de connexion. Elle
-- remplace, pour ouvrir un appareil, le geste d'un responsable connecté avec
-- son compte personnel (poste_verrouiller, mode PIN du 10.12.2026).
--
-- Un appareil s'ouvre désormais depuis la page de connexion : l'identifiant
-- et le mot de passe de l'établissement, puis chacun entre par son prénom et
-- son code PIN. Le compte de l'établissement n'est pas un compte Auth : il
-- n'ouvre aucune session et ne lit aucune donnée. Il ouvre un poste
-- (postes_partages), comme poste_verrouiller, et rien d'autre. Qui le connaît
-- voit les prénoms de l'équipe qui a un code ; il lui faut encore un code.
--
-- Ce que pose ce fichier, sans modifier aucun objet existant :
--   1. deux tables : etablissement_acces (identifiant, empreinte bcrypt du
--      mot de passe) et etablissement_acces_echecs (essais refusés). RLS
--      active, aucune politique, aucun droit pour anon, authenticated ni
--      service_role : seules les fonctions ci-dessous y touchent.
--   2. etablissement_acces_ouvrir, service_role seul, appelée par la fonction
--      Edge connexion-pin (action ouvrir).
--   3. trois RPC pour la direction, exécutables par authenticated et gardées
--      dans leur corps par mode_pin_direction : etablissement_acces_lire
--      (consultant ou patron de la maison), etablissement_acces_definir et
--      etablissement_acces_retirer (le consultant en aal2, le patron dans une
--      session ouverte par mot de passe, jamais une session PIN).
--
-- Mot de passe : 10 caractères au moins, 72 octets au plus (limite de
-- bcrypt), différent de l'identifiant. La base ne garde que son empreinte.
-- Le jeton du poste est tiré par la fonction Edge, qui n'envoie ici que son
-- empreinte sha256.
--
-- Essais, trois plafonds : 10 refus en 15 minutes pour un identifiant depuis
-- une même adresse réseau, 40 en une heure pour une adresse, 100 en une heure
-- pour un identifiant, toutes adresses comprises (empreinte sha256, jamais
-- l'adresse). Le premier plafond est par adresse : dix essais faits ailleurs
-- ne bloquent pas l'établissement. Un identifiant inconnu compte comme les
-- autres, reçoit la même réponse et coûte le même calcul : rien ne dit s'il
-- existe. Un verrou par adresse, puis par identifiant, empêche des essais
-- lancés en parallèle de dépasser un plafond. Un blocage ne ferme
-- aucun appareil déjà ouvert ; définir un mot de passe le lève.
--
-- Changer ou retirer les identifiants ne ferme pas les appareils ouverts : ils
-- se ferment un par un (poste_revoquer).
--
-- Mise en ligne (Deployment safety, règle 2) : hors service, sur la phrase de
-- Jérémy, dans l'ordre migration, fonction connexion-pin, front. La migration
-- seule n'ouvre rien. Demande 20261210b_mode_pin.sql, déjà en production.
-- Idempotente et rejouable. Retour : 20261224_etablissement_acces.rollback.sql.
-- Essais : jamais en production ; supabase/essais/etablissement-acces/.
-- ============================================================================

-- ── 0. Préalables ────────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.postes_partages') is null
     or to_regprocedure('public.mode_pin_direction(text, boolean)') is null then
    raise exception 'compte établissement : le mode PIN (20261210b_mode_pin.sql) est attendu';
  end if;
  if to_regprocedure('extensions.crypt(text, text)') is null
     or to_regprocedure('extensions.gen_salt(text, integer)') is null then
    raise exception 'compte établissement : pgcrypto attendu dans le schéma extensions';
  end if;
end
$pre$;

-- ── 1. Tables ────────────────────────────────────────────────────────────────
create table if not exists public.etablissement_acces (
  etablissement_id      text primary key references public.etablissements(id) on delete cascade,
  identifiant           text not null,
  empreinte             text not null,
  cree_le               timestamptz not null default now(),
  maj_le                timestamptz not null default now(),
  maj_par               text not null,
  derniere_ouverture_le timestamptz,
  constraint etablissement_acces_identifiant_key unique (identifiant),
  constraint etablissement_acces_identifiant_format
    check (identifiant ~ '^[a-z0-9]([a-z0-9.-]{1,38})[a-z0-9]$'),
  constraint etablissement_acces_empreinte_format
    check (empreinte ~ '^\$2[abxy]\$[0-9]{2}\$[./A-Za-z0-9]{53}$')
);

create table if not exists public.etablissement_acces_echecs (
  id           uuid primary key default gen_random_uuid(),
  identifiant  text not null,
  ip_empreinte text,
  le           timestamptz not null default now(),
  constraint etablissement_acces_echecs_identifiant_longueur check (char_length(identifiant) <= 40),
  constraint etablissement_acces_echecs_ip_format check (ip_empreinte is null or ip_empreinte ~ '^[0-9a-f]{64}$')
);
create index if not exists etablissement_acces_echecs_identifiant_le_idx
  on public.etablissement_acces_echecs (identifiant, le);
create index if not exists etablissement_acces_echecs_ip_le_idx
  on public.etablissement_acces_echecs (ip_empreinte, le) where ip_empreinte is not null;
create index if not exists etablissement_acces_echecs_le_idx
  on public.etablissement_acces_echecs (le);

-- ── 2. RLS et droits : rien hors des fonctions ───────────────────────────────
alter table public.etablissement_acces        enable row level security;
alter table public.etablissement_acces_echecs enable row level security;
revoke all on table public.etablissement_acces        from public, anon, authenticated, service_role;
revoke all on table public.etablissement_acces_echecs from public, anon, authenticated, service_role;

comment on table public.etablissement_acces is
  'Compte d''un établissement : identifiant et empreinte bcrypt du mot de passe, qui ouvrent un appareil (postes_partages) et aucune session. Aucun droit hors des fonctions etablissement_acces_*.';
comment on table public.etablissement_acces_echecs is
  'Compte d''un établissement : essais refusés des dernières 24 heures (identifiant tapé, empreinte de l''adresse réseau). Aucun droit hors des fonctions etablissement_acces_*.';

-- ── 3. Aide ──────────────────────────────────────────────────────────────────
-- Identifiant tapé : espaces retirés autour, minuscules, 40 caractères au plus.
create or replace function public.etablissement_acces_normaliser(p_identifiant text)
returns text
language sql
immutable
set search_path = ''
as $fn$
  select left(lower(btrim(coalesce(p_identifiant, ''))), 40);
$fn$;

-- ── 4. Ouvrir un appareil (service_role seul, appelée par connexion-pin) ─────
create or replace function public.etablissement_acces_ouvrir(
  p_identifiant text, p_mot_de_passe text, p_ip_empreinte text, p_jeton_empreinte text, p_nom text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_identifiant text := public.etablissement_acces_normaliser(p_identifiant);
  v_ip          text := case when p_ip_empreinte ~ '^[0-9a-f]{64}$' then p_ip_empreinte end;
  v_jusqu_a     timestamptz;
  v_etab        text;
  v_empreinte   text;
  v_etab_nom    text;
  v_juste       boolean;
  v_poste       public.postes_partages;
begin
  -- Les essais d'une même adresse, puis d'un même identifiant, passent un par
  -- un. Toujours dans cet ordre : deux appels ne s'attendent jamais l'un l'autre.
  if v_ip is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('etablissement_acces_ip:' || v_ip, 0));
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('etablissement_acces:' || v_identifiant, 0));
  delete from public.etablissement_acces_echecs e where e.le < now() - interval '24 hours';

  -- Le 10e refus le plus récent de l'identifiant depuis cette adresse, le 100e
  -- de l'identifiant, le 40e de l'adresse : la fin du blocage est l'instant où
  -- il sort de sa fenêtre. Sans adresse connue, les refus sans adresse
  -- comptent ensemble. Un blocage n'empêche que d'ouvrir un appareil neuf :
  -- les appareils déjà connectés et les comptes personnels continuent.
  select greatest(
    (select e.le + interval '15 minutes' from public.etablissement_acces_echecs e
      where e.identifiant = v_identifiant and e.ip_empreinte is not distinct from v_ip
        and e.le > now() - interval '15 minutes'
      order by e.le desc offset 9 limit 1),
    (select e.le + interval '1 hour' from public.etablissement_acces_echecs e
      where e.identifiant = v_identifiant and e.le > now() - interval '1 hour'
      order by e.le desc offset 99 limit 1),
    (select e.le + interval '1 hour' from public.etablissement_acces_echecs e
      where e.ip_empreinte = v_ip and e.le > now() - interval '1 hour'
      order by e.le desc offset 39 limit 1))
    into v_jusqu_a;
  if v_jusqu_a is not null then
    return jsonb_build_object('ok', false, 'erreur', 'ACCES_BLOQUE', 'jusqu_a', v_jusqu_a);
  end if;

  select a.etablissement_id, a.empreinte, e.nom
    into v_etab, v_empreinte, v_etab_nom
    from public.etablissement_acces a
    join public.etablissements e on e.id = a.etablissement_id
   where a.identifiant = v_identifiant
     and e.actif is not false;

  -- Un identifiant inconnu coûte le même calcul qu'un mot de passe faux.
  v_juste := extensions.crypt(coalesce(p_mot_de_passe, ''), coalesce(v_empreinte, extensions.gen_salt('bf', 10)))
             = coalesce(v_empreinte, '')
         and octet_length(coalesce(p_mot_de_passe, '')) <= 72;
  if not coalesce(v_juste, false) then
    insert into public.etablissement_acces_echecs (identifiant, ip_empreinte) values (v_identifiant, v_ip);
    return jsonb_build_object('ok', false, 'erreur', 'IDENTIFIANTS_FAUX');
  end if;

  insert into public.postes_partages (etablissement_id, nom, jeton_empreinte, cree_par, expire_le)
  values (v_etab,
          coalesce(nullif(left(btrim(p_nom), 60), ''), 'Tablette'),
          p_jeton_empreinte,
          'etablissement:' || v_etab,
          now() + interval '30 days')
  returning * into v_poste;
  update public.etablissement_acces a set derniere_ouverture_le = now() where a.etablissement_id = v_etab;
  -- Une réussite n'efface que les refus de sa propre adresse.
  delete from public.etablissement_acces_echecs e
   where e.identifiant = v_identifiant and e.ip_empreinte is not distinct from v_ip;

  return jsonb_build_object(
    'ok', true,
    'poste', jsonb_build_object('id', v_poste.id, 'nom', v_poste.nom, 'etablissement_id', v_etab,
                                'etablissement_nom', v_etab_nom, 'expire_le', v_poste.expire_le));
end;
$fn$;

-- ── 5. RPC de la direction ───────────────────────────────────────────────────
-- Rend null quand l'établissement n'a pas encore d'identifiant. Jamais
-- l'empreinte du mot de passe.
create or replace function public.etablissement_acces_lire(p_etablissement_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform public.mode_pin_direction(p_etablissement_id, false);
  return (select jsonb_build_object('identifiant', a.identifiant, 'maj_le', a.maj_le,
                                    'derniere_ouverture_le', a.derniere_ouverture_le)
            from public.etablissement_acces a
           where a.etablissement_id = p_etablissement_id);
end;
$fn$;

-- p_mot_de_passe null ou vide : le mot de passe en place reste. La première
-- fois, il est demandé (MOT_DE_PASSE_REQUIS).
create or replace function public.etablissement_acces_definir(
  p_etablissement_id text, p_identifiant text, p_mot_de_passe text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_identifiant text := lower(btrim(coalesce(p_identifiant, '')));
  v_ancien      text;
  v_existe      boolean;
  v_empreinte   text;
begin
  perform public.mode_pin_direction(p_etablissement_id, true);
  if v_identifiant !~ '^[a-z0-9]([a-z0-9.-]{1,38})[a-z0-9]$' then
    raise exception 'IDENTIFIANT_INVALIDE' using errcode = '22023';
  end if;
  if coalesce(p_mot_de_passe, '') <> '' then
    if char_length(p_mot_de_passe) < 10 then
      raise exception 'MOT_DE_PASSE_COURT' using errcode = '22023';
    end if;
    if octet_length(p_mot_de_passe) > 72 then
      raise exception 'MOT_DE_PASSE_LONG' using errcode = '22023';
    end if;
    if lower(btrim(p_mot_de_passe)) = v_identifiant then
      raise exception 'MOT_DE_PASSE_SIMPLE' using errcode = '22023';
    end if;
    v_empreinte := extensions.crypt(p_mot_de_passe, extensions.gen_salt('bf', 10));
  end if;

  select a.identifiant into v_ancien
    from public.etablissement_acces a
   where a.etablissement_id = p_etablissement_id
     for update;
  v_existe := found;
  if not v_existe and v_empreinte is null then
    raise exception 'MOT_DE_PASSE_REQUIS' using errcode = '22023';
  end if;

  begin
    if v_existe then
      update public.etablissement_acces a
         set identifiant = v_identifiant,
             empreinte = coalesce(v_empreinte, a.empreinte),
             maj_le = now(),
             maj_par = (select auth.uid())::text
       where a.etablissement_id = p_etablissement_id;
    else
      insert into public.etablissement_acces (etablissement_id, identifiant, empreinte, maj_par)
      values (p_etablissement_id, v_identifiant, v_empreinte, (select auth.uid())::text);
    end if;
  exception when unique_violation then
    raise exception 'IDENTIFIANT_PRIS' using errcode = '23505';
  end;

  -- Un mot de passe neuf lève le blocage de son identifiant.
  if v_empreinte is not null then
    delete from public.etablissement_acces_echecs e where e.identifiant in (v_identifiant, v_ancien);
  end if;
  return public.etablissement_acces_lire(p_etablissement_id);
end;
$fn$;

create or replace function public.etablissement_acces_retirer(p_etablissement_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform public.mode_pin_direction(p_etablissement_id, true);
  delete from public.etablissement_acces a where a.etablissement_id = p_etablissement_id;
end;
$fn$;

-- ── 6. Droits d'exécution ────────────────────────────────────────────────────
revoke all on function public.etablissement_acces_normaliser(text)                       from public, anon, authenticated, service_role;
revoke all on function public.etablissement_acces_ouvrir(text, text, text, text, text)   from public, anon, authenticated;
revoke all on function public.etablissement_acces_lire(text)                             from public, anon, service_role;
revoke all on function public.etablissement_acces_definir(text, text, text)              from public, anon, service_role;
revoke all on function public.etablissement_acces_retirer(text)                          from public, anon, service_role;
grant execute on function public.etablissement_acces_ouvrir(text, text, text, text, text) to service_role;
grant execute on function public.etablissement_acces_lire(text)                           to authenticated;
grant execute on function public.etablissement_acces_definir(text, text, text)            to authenticated;
grant execute on function public.etablissement_acces_retirer(text)                        to authenticated;

comment on function public.etablissement_acces_ouvrir(text, text, text, text, text) is
  'Compte d''un établissement, service_role seul (connexion-pin, action ouvrir) : vérifie l''identifiant et le mot de passe, compte les refus, puis ouvre un poste de 30 jours. p_jeton_empreinte : sha256 du jeton gardé par l''appareil.';
comment on function public.etablissement_acces_definir(text, text, text) is
  'Compte d''un établissement : pose ou change l''identifiant et le mot de passe. Consultant en aal2, ou patron de la maison dans une session ouverte par mot de passe. Ne ferme aucun appareil ouvert.';
comment on function public.etablissement_acces_lire(text) is
  'Compte d''un établissement : identifiant, date du dernier changement et de la dernière ouverture, ou null. Consultant ou patron de la maison.';
comment on function public.etablissement_acces_retirer(text) is
  'Compte d''un établissement : retire les identifiants. Les appareils ouverts le restent.';
