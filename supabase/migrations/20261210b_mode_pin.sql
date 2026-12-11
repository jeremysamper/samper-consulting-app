-- ============================================================================
-- Mode PIN (lot 8 révisé) : tablettes partagées, entrée par prénom et PIN
--
-- Architecture validée par Jérémy le 10.12.2026 (document d'architecture du
-- mode PIN, hors dépôt). Une connexion entreprise (consultant en aal2, ou
-- patron de la maison connecté par mot de passe) verrouille une tablette sur
-- la maison pour 30 jours.
-- Ensuite chacun entre par son prénom et son PIN : la fonction Edge
-- connexion-pin vérifie le poste et le PIN, puis émet une vraie session
-- Supabase de la personne (generateLink magiclink, verifyOtp côté client).
-- Cette session est bornée à 4 h du matin (heure de Zurich) : not_after posé
-- par confirmer, purge pg_cron à 4 h 05.
--
-- Ce que pose ce fichier, sans rien toucher d'existant (aucune politique ni
-- fonction existante modifiée) :
--   1. cinq tables neuves : postes_partages, pins, pin_invitations,
--      pin_sessions, pin_echecs. RLS active, aucune politique, aucun droit
--      pour anon, authenticated ni service_role : elles ne se lisent et ne
--      s'écrivent que par les fonctions ci-dessous (SECURITY DEFINER,
--      search_path vide).
--   2. les fonctions de service, exécutables par service_role seul, appelées
--      par connexion-pin : mode_pin_personnes, mode_pin_tentative,
--      mode_pin_emettre, mode_pin_inscription, mode_pin_inscrire,
--      mode_pin_confirmer, mode_pin_changer. Elles rendent du jsonb
--      { ok, erreur, ... } dans les codes du contrat.
--   3. les RPC du contrat, exécutables par authenticated, gardées dans leur
--      corps (consultant ou patron actif de la maison ; pour verrouiller,
--      renouveler, révoquer et inviter : le consultant en aal2, le patron
--      par mot de passe, jamais une session PIN) : poste_verrouiller,
--      poste_renouveler, poste_revoquer, postes_lister,
--      poste_comptes_definir, poste_renommer, pin_inviter,
--      pin_personnes_maison.
--   4. la purge mode_pin_purger, planifiée à 4 h 05 heure de Zurich, et le
--      balayage mode_pin_balayer, toutes les 5 minutes.
--
-- Écart au document d'architecture (§ 4), écrit dans ses précisions :
-- pin_sessions reçoit une ligne dès l'émission (entrer, inscrire), avec
-- session_id vide, que confirmer complète ; sa clé est id. Mesuré au banc
-- local : une session ouverte par lien magique porte la méthode « otp » dans
-- auth.mfa_amr_claims, la même qu'une session ouverte par un lien de
-- réinitialisation (une telle session est vivante en production). La purge
-- ne peut donc pas se fier à la seule méthode : elle coupe les sessions
-- confirmées, plus les sessions « otp » ouvertes après une émission de la
-- personne et jamais confirmées.
--
-- Portée des codes d'invitation (revue de sécurité du 11.12.2026) : qui voit
-- le code peut ouvrir la session de la personne, avec ses droits dans toutes
-- ses maisons. pin_inviter ne vise donc qu'une personne dont chaque maison
-- est une maison de l'appelant, et le code d'un patron vient du consultant
-- ou du patron lui-même (mode_pin_peut_inviter). pin_personnes_maison rend
-- peut_inviter, pour que l'écran ne propose que ce que la base accepte.
--
-- Patrons (décision de Jérémy du 11.12.2026) : un patron entre par PIN comme
-- les autres rôles, sans facteur vérifié. Une session PIN est aal1 : sur un
-- compte sans facteur vérifié, un appel direct à GoTrue peut changer le mot
-- de passe, ou inscrire un facteur puis passer en aal2. Risque accepté pour
-- tous les rôles. Même décision pour verrouiller, renouveler, révoquer et
-- créer un code : un patron le fait sans double authentification, dans une
-- session ouverte par mot de passe ; une session PIN, confirmée ou non, même
-- passée en aal2, refuse (SESSION_PIN). Le consultant reste en aal2.
--
-- Données de l'appareil : le poste garde un jeton de 256 bits (64 caractères
-- hexadécimaux), la base n'en garde que l'empreinte sha256. Le PIN n'arrive
-- jamais en base : la fonction en calcule le HMAC-SHA256 avec un poivre gardé
-- en secret (PIN_POIVRE) et la clé « <user_id>:<pin> ». Le code d'invitation
-- (8 caractères, 24 h, usage unique) n'est gardé qu'en empreinte sha256.
--
-- Compteurs (contrat) : personne, 5 échecs puis 15 minutes d'attente, 10
-- échecs puis blocage jusqu'à un nouveau code (bloque_jusqu_a = infinity) ;
-- poste, 20 échecs par heure ; maison, 50 échecs par heure. Un essai compte
-- comme un échec dès sa réservation (mode_pin_tentative), sous un verrou par
-- maison : des essais lancés en parallèle ne dépassent pas les plafonds.
-- mode_pin_emettre efface l'échec réservé quand le PIN est juste.
--
-- Mise en ligne (Deployment safety, règle 2) : hors service, sur la phrase de
-- Jérémy, dans l'ordre migration, fonction connexion-pin, front. La migration
-- seule n'ouvre rien : sans la fonction et sans PIN_ACTIF, aucune session
-- PIN n'est émise. Relire list_migrations avant d'appliquer (la production
-- diverge de main).
--
-- Idempotente et rejouable : create if not exists, create or replace,
-- revoke et grant, cron.schedule par nom (remplace la tâche du même nom).
-- Retour arrière : 20261210b_mode_pin.rollback.sql.
-- Essais : jamais en production ; banc local (supabase/essais/mode-pin/).
-- ============================================================================

-- ── 0. Préalables ────────────────────────────────────────────────────────────
do $pre$
begin
  if to_regprocedure('extensions.digest(text, text)') is null
     or to_regprocedure('extensions.gen_random_bytes(integer)') is null then
    raise exception 'mode PIN : pgcrypto attendu dans le schéma extensions';
  end if;
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    raise exception 'mode PIN : pg_cron attendu pour la purge de 4 h 05';
  end if;
end
$pre$;

-- ── 1. Tables ────────────────────────────────────────────────────────────────
create table if not exists public.postes_partages (
  id               uuid primary key default gen_random_uuid(),
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  nom              text not null default 'Tablette',
  jeton_empreinte  text not null,
  cree_par         text not null,
  cree_le          timestamptz not null default now(),
  expire_le        timestamptz not null,
  renouvele_par    text,
  renouvele_le     timestamptz,
  revoque_le       timestamptz,
  revoque_par      text,
  vu_le            timestamptz,
  comptes_affiches text[],
  constraint postes_partages_jeton_empreinte_key unique (jeton_empreinte),
  constraint postes_partages_jeton_empreinte_format check (jeton_empreinte ~ '^[0-9a-f]{64}$'),
  constraint postes_partages_nom_longueur check (char_length(nom) between 1 and 60)
);
create index if not exists postes_partages_etablissement_idx
  on public.postes_partages (etablissement_id);

create table if not exists public.pins (
  user_id        text primary key references public.profiles(id) on delete cascade,
  empreinte      text not null,
  echecs         integer not null default 0,
  bloque_jusqu_a timestamptz,
  maj_le         timestamptz not null default now(),
  constraint pins_empreinte_format check (empreinte ~ '^[0-9a-f]{64}$'),
  constraint pins_echecs_positif check (echecs >= 0)
);

create table if not exists public.pin_invitations (
  id               uuid primary key default gen_random_uuid(),
  user_id          text not null references public.profiles(id) on delete cascade,
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  code_empreinte   text not null,
  cree_par         text not null,
  cree_le          timestamptz not null default now(),
  expire_le        timestamptz not null,
  utilise_le       timestamptz,
  constraint pin_invitations_code_format check (code_empreinte ~ '^[0-9a-f]{64}$')
);
create index if not exists pin_invitations_user_idx
  on public.pin_invitations (user_id);
create index if not exists pin_invitations_etablissement_idx
  on public.pin_invitations (etablissement_id);
create unique index if not exists pin_invitations_code_ouvert_idx
  on public.pin_invitations (code_empreinte) where utilise_le is null;

-- Une ligne par émission : session_id vide jusqu'à confirmer (voir l'écart en
-- tête). expire_le : 4 h du matin qui suit, heure de Zurich.
create table if not exists public.pin_sessions (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid,
  user_id          text not null references public.profiles(id) on delete cascade,
  poste_id         uuid not null references public.postes_partages(id) on delete cascade,
  etablissement_id text not null,
  cree_le          timestamptz not null default now(),
  expire_le        timestamptz not null,
  fin_le           timestamptz,
  constraint pin_sessions_session_id_key unique (session_id)
);
create index if not exists pin_sessions_poste_idx
  on public.pin_sessions (poste_id);
create index if not exists pin_sessions_user_cree_idx
  on public.pin_sessions (user_id, cree_le);

create table if not exists public.pin_echecs (
  id               uuid primary key default gen_random_uuid(),
  poste_id         uuid not null references public.postes_partages(id) on delete cascade,
  user_id          text,
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  le               timestamptz not null default now(),
  motif            text not null,
  constraint pin_echecs_motif check (motif in ('pin', 'personne', 'code'))
);
create index if not exists pin_echecs_poste_le_idx
  on public.pin_echecs (poste_id, le);
create index if not exists pin_echecs_etablissement_le_idx
  on public.pin_echecs (etablissement_id, le);

-- ── 2. RLS et droits : rien hors des fonctions ───────────────────────────────
alter table public.postes_partages enable row level security;
alter table public.pins            enable row level security;
alter table public.pin_invitations enable row level security;
alter table public.pin_sessions    enable row level security;
alter table public.pin_echecs      enable row level security;

revoke all on table public.postes_partages from public, anon, authenticated, service_role;
revoke all on table public.pins            from public, anon, authenticated, service_role;
revoke all on table public.pin_invitations from public, anon, authenticated, service_role;
revoke all on table public.pin_sessions    from public, anon, authenticated, service_role;
revoke all on table public.pin_echecs      from public, anon, authenticated, service_role;

comment on table public.postes_partages is
  'Mode PIN : tablettes partagées verrouillées sur une maison pour 30 jours. jeton_empreinte = sha256 du jeton gardé par l''appareil. comptes_affiches null = toutes les personnes de la maison qui ont un PIN. Aucun droit hors des fonctions mode_pin_* et poste_*.';
comment on table public.pins is
  'Mode PIN : empreinte HMAC-SHA256 (poivre gardé par connexion-pin) du PIN de chaque personne, compteur d''échecs, blocage (infinity = jusqu''à un nouveau code). Aucun droit hors des fonctions.';
comment on table public.pin_invitations is
  'Mode PIN : codes d''invitation (empreinte sha256), 24 h, usage unique. Aucun droit hors des fonctions.';
comment on table public.pin_sessions is
  'Mode PIN : une ligne par émission de session (entrer, inscrire) ; session_id rempli par confirmer. Sert à la purge de 4 h 05 et à la révocation d''un poste. Aucun droit hors des fonctions.';
comment on table public.pin_echecs is
  'Mode PIN : échecs (pin, personne, code) ; nourrit les compteurs par poste (20 par heure) et par maison (50 par heure). Aucun droit hors des fonctions.';

-- ── 3. Fonctions d'aide (aucun droit d'exécution hors du propriétaire) ───────

-- 4 h du matin qui suit p_maintenant, heure de Zurich (now() est figé dans une
-- transaction : les essais passent l'instant en paramètre).
create or replace function public.mode_pin_fin_de_journee(p_maintenant timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $fn$
  select (date_trunc('day', p_maintenant at time zone 'Europe/Zurich')
          + interval '4 hours'
          + case when (p_maintenant at time zone 'Europe/Zurich')::time < time '04:00'
                 then interval '0' else interval '1 day' end)
         at time zone 'Europe/Zurich';
$fn$;

-- 4 h du matin la plus récente, au plus tard p_maintenant, heure de Zurich.
create or replace function public.mode_pin_debut_de_journee(p_maintenant timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $fn$
  select (date_trunc('day', p_maintenant at time zone 'Europe/Zurich')
          + interval '4 hours'
          - case when (p_maintenant at time zone 'Europe/Zurich')::time < time '04:00'
                 then interval '1 day' else interval '0' end)
         at time zone 'Europe/Zurich';
$fn$;

-- Session ouverte par mot de passe, et non session PIN : méthode password
-- dans auth.mfa_amr_claims, et aucune ligne de pin_sessions. Une session PIN
-- porte la méthode otp, confirmée ou non, et la garde même passée en aal2
-- (otp et totp) ; une session ouverte par un lien de récupération aussi, et
-- refuse donc de même. Une session coupée n'a plus de méthode : elle refuse.
-- Sert à changer_pin et aux gestes sensibles du patron (mode_pin_direction).
create or replace function public.mode_pin_session_mot_de_passe(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select p_session_id is not null
     and not exists (select 1 from public.pin_sessions ps where ps.session_id = p_session_id)
     and exists (select 1 from auth.mfa_amr_claims c
                  where c.session_id = p_session_id and c.authentication_method = 'password');
$fn$;

-- Garde des RPC de la direction : consultant ou patron actif, maison dans ses
-- établissements. Gestes sensibles (p_sensible : verrouiller, renouveler,
-- révoquer, créer un code ; décision de Jérémy du 11.12.2026) : le consultant
-- en aal2 ; le patron dans une session ouverte par mot de passe, aal1 suffit,
-- jamais une session PIN, confirmée ou non, même passée en aal2
-- (SESSION_PIN). Échoue fermée : un rôle inconnu, une maison nulle, un
-- tableau d'établissements qui contient NULL ou un jeton sans session_id
-- refusent.
create or replace function public.mode_pin_direction(p_etablissement_id text, p_sensible boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role    text;
  v_etabs   text[];
  v_session text := (select auth.jwt()) ->> 'session_id';
begin
  select p.role, p.etablissement_ids
    into v_role, v_etabs
    from public.profiles p
   where p.id = (select auth.uid())::text
     and p.actif is not false;
  if coalesce(v_role, '') not in ('consultant', 'patron')
     or not coalesce(p_etablissement_id = any(v_etabs), false) then
    raise exception 'DROIT_REFUSE' using errcode = '42501';
  end if;
  if not coalesce(p_sensible, true) then
    return;
  end if;
  if v_role = 'consultant' then
    if coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
      raise exception 'AAL2_REQUIS' using errcode = '42501';
    end if;
  elsif v_session is null
     or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not public.mode_pin_session_mot_de_passe(v_session::uuid) then
    raise exception 'SESSION_PIN' using errcode = '42501';
  end if;
end;
$fn$;

-- Une personne peut-elle entrer sur un poste de cette maison ? Profil actif,
-- rôle connu et autre que consultant, maison dans ses établissements, compte
-- Auth ni banni ni supprimé, et dans la liste du poste quand elle existe.
create or replace function public.mode_pin_personne_admise(
  p_user_id text, p_etablissement_id text, p_comptes text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select p_user_id is not null
     and p_etablissement_id is not null
     and (p_comptes is null or coalesce(p_user_id = any(p_comptes), false))
     and exists (
       select 1
         from public.profiles p
         join auth.users u on u.id::text = p.id
        where p.id = p_user_id
          and p.actif is not false
          and p.role is not null
          and p.role <> 'consultant'
          and coalesce(p_etablissement_id = any(p.etablissement_ids), false)
          and (u.banned_until is null or u.banned_until <= now())
          and u.deleted_at is null
     );
$fn$;

-- L'appelant peut-il créer le code de cette personne ? Chaque maison de la
-- personne est une maison de l'appelant, et un patron ne reçoit un code que
-- du consultant ou de lui-même. Échoue fermée : profil absent, tableau
-- d'établissements vide, NULL ou qui contient NULL, rôle NULL.
create or replace function public.mode_pin_peut_inviter(p_appelant text, p_cible text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce((
    select cardinality(cible.etablissement_ids) > 0
       and cible.etablissement_ids <@ appelant.etablissement_ids
       and (cible.role <> 'patron' or cible.id = appelant.id or appelant.role = 'consultant')
      from public.profiles cible
      join public.profiles appelant on appelant.id = p_appelant
     where cible.id = p_cible), false);
$fn$;

-- Fin du blocage du poste (20 échecs dans l'heure) ou de la maison (50), ou
-- NULL : le 20e (ou 50e) échec le plus récent sort de la fenêtre une heure
-- après avoir été écrit.
create or replace function public.mode_pin_poste_bloque_jusqu_a(
  p_poste_id uuid, p_etablissement_id text, p_maintenant timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $fn$
  select greatest(
    (select e.le from public.pin_echecs e
      where e.poste_id = p_poste_id and e.le > p_maintenant - interval '1 hour'
      order by e.le desc offset 19 limit 1),
    (select e.le from public.pin_echecs e
      where e.etablissement_id = p_etablissement_id and e.le > p_maintenant - interval '1 hour'
      order by e.le desc offset 49 limit 1)
  ) + interval '1 hour';
$fn$;

-- Sessions à couper : celles confirmées et pas encore finies, plus les
-- sessions « otp » ouvertes après une émission des 48 dernières heures et
-- jamais confirmées. Filtres facultatifs : un poste, une personne, et
-- p_avant (purge : sessions confirmées échues à cette heure, sessions non
-- confirmées ouvertes avant elle).
create or replace function public.mode_pin_sessions_a_couper(
  p_poste_id uuid, p_user_id text, p_avant timestamptz, p_maintenant timestamptz)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $fn$
  select ps.session_id
    from public.pin_sessions ps
   where ps.session_id is not null
     and ps.fin_le is null
     and (p_poste_id is null or ps.poste_id = p_poste_id)
     and (p_user_id is null or ps.user_id = p_user_id)
     and (p_avant is null or ps.expire_le <= p_avant)
  union
  select s.id
    from auth.sessions s
    join public.pin_sessions e
      on e.user_id = s.user_id::text
     and e.session_id is null
   where (p_poste_id is null or e.poste_id = p_poste_id)
     and (p_user_id is null or e.user_id = p_user_id)
     and e.cree_le > p_maintenant - interval '48 hours'
     and s.created_at >= e.cree_le - interval '1 minute'
     and (p_avant is null or s.created_at < p_avant)
     and exists (select 1 from auth.mfa_amr_claims c
                  where c.session_id = s.id and c.authentication_method = 'otp')
     and not exists (select 1 from public.pin_sessions k where k.session_id = s.id);
$fn$;

-- Coupe des sessions : la ligne d'auth.sessions part (jetons de
-- rafraîchissement et méthodes avec elle), la ligne de pin_sessions est close.
-- Le jeton d'accès déjà remis vit jusqu'à son expiration (une heure au plus).
create or replace function public.mode_pin_couper(p_sessions uuid[], p_maintenant timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_n integer;
begin
  if p_sessions is null or cardinality(p_sessions) = 0 then
    return 0;
  end if;
  delete from auth.sessions s where s.id = any(p_sessions);
  get diagnostics v_n = row_count;
  update public.pin_sessions ps
     set fin_le = coalesce(ps.fin_le, p_maintenant)
   where ps.session_id = any(p_sessions);
  return v_n;
end;
$fn$;

-- ── 4. Fonctions de service (service_role seul, appelées par connexion-pin) ──

-- personnes : poste valide, prénoms des personnes admises qui ont un PIN.
create or replace function public.mode_pin_personnes(p_jeton_empreinte text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_poste     public.postes_partages;
  v_personnes jsonb;
begin
  select pp.* into v_poste from public.postes_partages pp where pp.jeton_empreinte = p_jeton_empreinte;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'POSTE_INCONNU'); end if;
  if v_poste.revoque_le is not null then return jsonb_build_object('ok', false, 'erreur', 'POSTE_REVOQUE'); end if;
  if v_poste.expire_le <= now() then return jsonb_build_object('ok', false, 'erreur', 'POSTE_ECHU'); end if;

  update public.postes_partages pp set vu_le = now() where pp.id = v_poste.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'prenom', coalesce(btrim(p.prenom), ''),
           'initiale', upper(left(coalesce(btrim(p.nom), ''), 1)))
           order by lower(coalesce(btrim(p.prenom), '')), p.id), '[]'::jsonb)
    into v_personnes
    from public.profiles p
    join public.pins pi on pi.user_id = p.id
   where public.mode_pin_personne_admise(p.id, v_poste.etablissement_id, v_poste.comptes_affiches);

  return jsonb_build_object(
    'ok', true,
    'poste', jsonb_build_object('id', v_poste.id, 'nom', v_poste.nom,
                                'etablissement_id', v_poste.etablissement_id,
                                'expire_le', v_poste.expire_le),
    'personnes', v_personnes);
end;
$fn$;

-- entrer, étape 1 : compteurs d'abord, puis réservation de l'essai. L'essai
-- compte comme un échec (pins.echecs + 1, ligne pin_echecs) tant que
-- mode_pin_emettre ne l'a pas effacé. Rend l'empreinte du PIN, que la
-- fonction compare en temps constant, et la réponse à donner si le PIN est
-- faux.
create or replace function public.mode_pin_tentative(p_jeton_empreinte text, p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_poste     public.postes_partages;
  v_pin       public.pins;
  v_jusqu     timestamptz;
  v_echecs    integer;
  v_bloque    timestamptz;
  v_tentative uuid;
begin
  select pp.* into v_poste from public.postes_partages pp where pp.jeton_empreinte = p_jeton_empreinte;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'POSTE_INCONNU'); end if;
  if v_poste.revoque_le is not null then return jsonb_build_object('ok', false, 'erreur', 'POSTE_REVOQUE'); end if;
  if v_poste.expire_le <= now() then return jsonb_build_object('ok', false, 'erreur', 'POSTE_ECHU'); end if;

  -- Un essai à la fois par maison : les compteurs ne se dépassent pas en
  -- parallèle.
  perform pg_advisory_xact_lock(hashtextextended('mode_pin:' || v_poste.etablissement_id, 0));

  v_jusqu := public.mode_pin_poste_bloque_jusqu_a(v_poste.id, v_poste.etablissement_id, now());
  if v_jusqu is not null then
    return jsonb_build_object('ok', false, 'erreur', 'POSTE_BLOQUE', 'jusqu_a', v_jusqu);
  end if;

  if not public.mode_pin_personne_admise(p_user_id, v_poste.etablissement_id, v_poste.comptes_affiches) then
    insert into public.pin_echecs (poste_id, user_id, etablissement_id, motif)
    values (v_poste.id, left(p_user_id, 64), v_poste.etablissement_id, 'personne');
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE');
  end if;

  select pi.* into v_pin from public.pins pi where pi.user_id = p_user_id for update;
  if not found then
    insert into public.pin_echecs (poste_id, user_id, etablissement_id, motif)
    values (v_poste.id, p_user_id, v_poste.etablissement_id, 'personne');
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE');
  end if;

  if v_pin.bloque_jusqu_a is not null and v_pin.bloque_jusqu_a > now() then
    return jsonb_build_object('ok', false, 'erreur', 'PIN_BLOQUE', 'jusqu_a',
      case when v_pin.bloque_jusqu_a = 'infinity'::timestamptz then null else v_pin.bloque_jusqu_a end);
  end if;

  v_echecs := v_pin.echecs + 1;
  v_bloque := case
                when v_echecs >= 10 then 'infinity'::timestamptz
                when v_echecs = 5 then now() + interval '15 minutes'
                else v_pin.bloque_jusqu_a
              end;
  update public.pins pi set echecs = v_echecs, bloque_jusqu_a = v_bloque where pi.user_id = p_user_id;
  insert into public.pin_echecs (poste_id, user_id, etablissement_id, motif)
  values (v_poste.id, p_user_id, v_poste.etablissement_id, 'pin')
  returning id into v_tentative;

  return jsonb_build_object(
    'ok', true,
    'tentative_id', v_tentative,
    'empreinte', v_pin.empreinte,
    'si_echec', case
      when v_bloque is not null and v_bloque > now() then
        jsonb_build_object('ok', false, 'erreur', 'PIN_BLOQUE', 'jusqu_a',
          case when v_bloque = 'infinity'::timestamptz then null else v_bloque end)
      else
        jsonb_build_object('ok', false, 'erreur', 'PIN_FAUX', 'essais_restants',
          case when v_echecs < 5 then 5 - v_echecs else 10 - v_echecs end)
    end);
end;
$fn$;

-- entrer, étape 2 (PIN juste) : l'échec réservé s'efface, les compteurs de la
-- personne repartent à zéro, l'émission est écrite. Rend l'adresse du compte
-- pour generateLink (jamais renvoyée au client).
create or replace function public.mode_pin_emettre(p_tentative_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_echec public.pin_echecs;
  v_poste public.postes_partages;
  v_email text;
begin
  delete from public.pin_echecs e
   where e.id = p_tentative_id and e.motif = 'pin' and e.le > now() - interval '2 minutes'
  returning e.* into v_echec;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'ERREUR_SERVEUR'); end if;

  select pp.* into v_poste from public.postes_partages pp where pp.id = v_echec.poste_id;
  if v_poste.revoque_le is not null then return jsonb_build_object('ok', false, 'erreur', 'POSTE_REVOQUE'); end if;
  if v_poste.expire_le <= now() then return jsonb_build_object('ok', false, 'erreur', 'POSTE_ECHU'); end if;

  update public.pins pi set echecs = 0, bloque_jusqu_a = null where pi.user_id = v_echec.user_id;
  select u.email into v_email from auth.users u where u.id::text = v_echec.user_id;
  if v_email is null then return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE'); end if;

  insert into public.pin_sessions (user_id, poste_id, etablissement_id, expire_le)
  values (v_echec.user_id, v_poste.id, v_poste.etablissement_id, public.mode_pin_fin_de_journee(now()));

  return jsonb_build_object('ok', true, 'email', v_email);
end;
$fn$;

-- inscrire, étape 1 : poste, compteurs, code (empreinte sha256 du code
-- normalisé), personne admise sur ce poste. Ne consomme rien. Un code inconnu
-- ou d'une autre maison compte comme un échec du poste.
create or replace function public.mode_pin_inscription(p_jeton_empreinte text, p_code_empreinte text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_poste public.postes_partages;
  v_inv   public.pin_invitations;
  v_jusqu timestamptz;
begin
  select pp.* into v_poste from public.postes_partages pp where pp.jeton_empreinte = p_jeton_empreinte;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'POSTE_INCONNU'); end if;
  if v_poste.revoque_le is not null then return jsonb_build_object('ok', false, 'erreur', 'POSTE_REVOQUE'); end if;
  if v_poste.expire_le <= now() then return jsonb_build_object('ok', false, 'erreur', 'POSTE_ECHU'); end if;

  perform pg_advisory_xact_lock(hashtextextended('mode_pin:' || v_poste.etablissement_id, 0));

  v_jusqu := public.mode_pin_poste_bloque_jusqu_a(v_poste.id, v_poste.etablissement_id, now());
  if v_jusqu is not null then
    return jsonb_build_object('ok', false, 'erreur', 'POSTE_BLOQUE', 'jusqu_a', v_jusqu);
  end if;

  select i.* into v_inv
    from public.pin_invitations i
   where i.code_empreinte = p_code_empreinte
   order by i.cree_le desc
   limit 1;
  if not found or v_inv.etablissement_id <> v_poste.etablissement_id then
    insert into public.pin_echecs (poste_id, user_id, etablissement_id, motif)
    values (v_poste.id, null, v_poste.etablissement_id, 'code');
    return jsonb_build_object('ok', false, 'erreur', 'CODE_INVALIDE');
  end if;
  if v_inv.utilise_le is not null then return jsonb_build_object('ok', false, 'erreur', 'CODE_INVALIDE'); end if;
  if v_inv.expire_le <= now() then return jsonb_build_object('ok', false, 'erreur', 'CODE_ECHU'); end if;
  if not public.mode_pin_personne_admise(v_inv.user_id, v_poste.etablissement_id, v_poste.comptes_affiches) then
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE');
  end if;

  return jsonb_build_object('ok', true, 'invitation_id', v_inv.id, 'user_id', v_inv.user_id);
end;
$fn$;

-- inscrire, étape 2 : consomme le code (une seule fois, même en parallèle),
-- pose le PIN, écrit l'émission. Rend l'adresse pour generateLink.
create or replace function public.mode_pin_inscrire(
  p_jeton_empreinte text, p_invitation_id uuid, p_user_id text, p_empreinte text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_poste public.postes_partages;
  v_inv   public.pin_invitations;
  v_email text;
begin
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'erreur', 'REQUETE_INVALIDE');
  end if;
  select pp.* into v_poste from public.postes_partages pp where pp.jeton_empreinte = p_jeton_empreinte;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'POSTE_INCONNU'); end if;
  if v_poste.revoque_le is not null then return jsonb_build_object('ok', false, 'erreur', 'POSTE_REVOQUE'); end if;
  if v_poste.expire_le <= now() then return jsonb_build_object('ok', false, 'erreur', 'POSTE_ECHU'); end if;

  select i.* into v_inv
    from public.pin_invitations i
   where i.id = p_invitation_id
     and i.user_id = p_user_id
     and i.etablissement_id = v_poste.etablissement_id
     and i.utilise_le is null
     and i.expire_le > now()
     for update;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'CODE_INVALIDE'); end if;
  if not public.mode_pin_personne_admise(v_inv.user_id, v_poste.etablissement_id, v_poste.comptes_affiches) then
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE');
  end if;
  select u.email into v_email from auth.users u where u.id::text = v_inv.user_id;
  if v_email is null then return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE'); end if;

  update public.pin_invitations i set utilise_le = now() where i.id = v_inv.id;
  insert into public.pins (user_id, empreinte, echecs, bloque_jusqu_a, maj_le)
  values (v_inv.user_id, p_empreinte, 0, null, now())
  on conflict (user_id) do update
    set empreinte = excluded.empreinte, echecs = 0, bloque_jusqu_a = null, maj_le = now();
  insert into public.pin_sessions (user_id, poste_id, etablissement_id, expire_le)
  values (v_inv.user_id, v_poste.id, v_poste.etablissement_id, public.mode_pin_fin_de_journee(now()));

  return jsonb_build_object('ok', true, 'email', v_email);
end;
$fn$;

-- confirmer : la session neuve (lue par la fonction dans son jeton) est
-- rattachée à l'émission en attente de la personne sur ce poste, et reçoit
-- not_after à 4 h. Idempotent pour une session déjà confirmée sur ce poste.
-- Une session rattachée à une émission close (poste révoqué, remise à zéro du
-- PIN), à un poste qui n'est plus valide ou à une personne qui n'est plus
-- admise est coupée aussitôt.
create or replace function public.mode_pin_confirmer(
  p_jeton_empreinte text, p_session_id uuid, p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_poste   public.postes_partages;
  v_cree    timestamptz;
  v_lien    public.pin_sessions;
  v_attente public.pin_sessions;
  v_fin     timestamptz;
begin
  select s.created_at into v_cree
    from auth.sessions s
   where s.id = p_session_id and s.user_id::text = p_user_id;
  if not found
     or not exists (select 1 from auth.mfa_amr_claims c
                     where c.session_id = p_session_id and c.authentication_method = 'otp') then
    return jsonb_build_object('ok', false, 'erreur', 'SESSION_INCONNUE');
  end if;

  select pp.* into v_poste from public.postes_partages pp where pp.jeton_empreinte = p_jeton_empreinte;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'POSTE_INCONNU'); end if;

  select ps.* into v_lien from public.pin_sessions ps where ps.session_id = p_session_id;
  if found then
    if v_lien.poste_id = v_poste.id and v_lien.fin_le is null then
      return jsonb_build_object('ok', true, 'expire_le', v_lien.expire_le);
    end if;
    return jsonb_build_object('ok', false, 'erreur', 'SESSION_INCONNUE');
  end if;

  -- Émission la plus récente de la personne sur ce poste, ouverte ou close,
  -- dans l'heure qui précède la session (validité d'un lien : une heure).
  select ps.* into v_attente
    from public.pin_sessions ps
   where ps.user_id = p_user_id
     and ps.poste_id = v_poste.id
     and ps.session_id is null
     and ps.cree_le <= v_cree + interval '1 minute'
     and ps.cree_le > v_cree - interval '65 minutes'
   order by ps.cree_le desc
   limit 1
     for update;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'SESSION_INCONNUE'); end if;

  if v_attente.fin_le is not null
     or v_poste.revoque_le is not null or v_poste.expire_le <= now()
     or not public.mode_pin_personne_admise(p_user_id, v_poste.etablissement_id, v_poste.comptes_affiches) then
    update public.pin_sessions ps set session_id = p_session_id where ps.id = v_attente.id;
    perform public.mode_pin_couper(array[p_session_id], now());
    return jsonb_build_object('ok', false, 'erreur',
      case when v_poste.revoque_le is not null then 'POSTE_REVOQUE'
           when v_poste.expire_le <= now() then 'POSTE_ECHU'
           else 'SESSION_INCONNUE' end);
  end if;

  v_fin := public.mode_pin_fin_de_journee(now());
  update auth.sessions s set not_after = v_fin where s.id = p_session_id;
  update public.pin_sessions ps set session_id = p_session_id, expire_le = v_fin where ps.id = v_attente.id;
  return jsonb_build_object('ok', true, 'expire_le', v_fin);
end;
$fn$;

-- changer_pin : seule une session ouverte par mot de passe change le PIN
-- (mode_pin_session_mot_de_passe). Il faut un PIN déjà posé : le premier
-- passe par un code d'invitation.
create or replace function public.mode_pin_changer(p_user_id text, p_session_id uuid, p_empreinte text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'erreur', 'REQUETE_INVALIDE');
  end if;
  if not exists (select 1 from auth.sessions s
                  where s.id = p_session_id and s.user_id::text = p_user_id) then
    return jsonb_build_object('ok', false, 'erreur', 'SESSION_INCONNUE');
  end if;
  if not public.mode_pin_session_mot_de_passe(p_session_id) then
    return jsonb_build_object('ok', false, 'erreur', 'SESSION_PIN');
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = p_user_id and p.actif is not false
                    and p.role is not null and p.role <> 'consultant') then
    return jsonb_build_object('ok', false, 'erreur', 'PIN_REFUSE');
  end if;
  update public.pins pi
     set empreinte = p_empreinte, echecs = 0, bloque_jusqu_a = null, maj_le = now()
   where pi.user_id = p_user_id;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'PIN_REFUSE'); end if;
  return jsonb_build_object('ok', true);
end;
$fn$;

-- Purge (pg_cron, 4 h 05 heure de Zurich) : coupe les sessions PIN échues et
-- les sessions « otp » non confirmées ouvertes avant 4 h, clôt les lignes,
-- efface ce qui a plus de 60 jours. p_maintenant sert aux essais.
create or replace function public.mode_pin_purger(p_maintenant timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_debut    timestamptz := public.mode_pin_debut_de_journee(p_maintenant);
  v_coupees  integer;
  v_closes   integer;
  v_effacees integer := 0;
  v_n        integer;
begin
  v_coupees := public.mode_pin_couper(
    array(select public.mode_pin_sessions_a_couper(null, null, v_debut, p_maintenant)),
    p_maintenant);

  update public.pin_sessions ps
     set fin_le = p_maintenant
   where ps.fin_le is null
     and (ps.expire_le <= p_maintenant
          or (ps.session_id is not null
              and not exists (select 1 from auth.sessions s where s.id = ps.session_id)));
  get diagnostics v_closes = row_count;

  delete from public.pin_echecs e where e.le < p_maintenant - interval '60 days';
  get diagnostics v_n = row_count; v_effacees := v_effacees + v_n;
  delete from public.pin_sessions ps where ps.cree_le < p_maintenant - interval '60 days';
  get diagnostics v_n = row_count; v_effacees := v_effacees + v_n;
  delete from public.pin_invitations i
   where coalesce(i.utilise_le, i.expire_le) < p_maintenant - interval '60 days';
  get diagnostics v_n = row_count; v_effacees := v_effacees + v_n;

  return jsonb_build_object('sessions_coupees', v_coupees, 'lignes_closes', v_closes,
                            'lignes_effacees', v_effacees, 'debut_de_journee', v_debut);
end;
$fn$;

-- Balayage (pg_cron, toutes les 5 minutes ; revue de sécurité du 11.12.2026).
-- L'admission n'est relue qu'à l'entrée : une personne désactivée, bannie ou
-- supprimée, ou retirée de la maison, garderait sinon sa session PIN jusqu'à
-- 4 h, et pin_inviter, qui refuse une personne qui n'est plus admise, ne
-- pourrait pas la couper. GoTrue refuse une session coupée dès la coupure
-- (403 session_not_found, mesuré au banc) : plus de changement de mot de
-- passe ni d'inscription de facteur. La liste des comptes affichés n'entre
-- pas ici : la retoucher en plein service ne met personne dehors.
-- p_maintenant sert aux essais.
create or replace function public.mode_pin_balayer(p_maintenant timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_coupees integer;
begin
  v_coupees := public.mode_pin_couper(array(
    select c.session_id
      from (select distinct ps.poste_id, ps.user_id, ps.etablissement_id
              from public.pin_sessions ps
             where ps.fin_le is null
               and (ps.session_id is not null
                    or ps.cree_le > p_maintenant - interval '48 hours')) x
     cross join lateral public.mode_pin_sessions_a_couper(
                  x.poste_id, x.user_id, null, p_maintenant) as c(session_id)
     where not public.mode_pin_personne_admise(x.user_id, x.etablissement_id, null)),
    p_maintenant);
  -- Émissions en attente de ces personnes closes : un lien déjà remis ne se
  -- confirme plus, et le balayage suivant ne les relit pas.
  update public.pin_sessions ps
     set fin_le = p_maintenant
   where ps.session_id is null
     and ps.fin_le is null
     and not public.mode_pin_personne_admise(ps.user_id, ps.etablissement_id, null);
  return v_coupees;
end;
$fn$;

-- ── 5. RPC du contrat (authenticated, gardées dans le corps) ─────────────────

create or replace function public.poste_verrouiller(p_etablissement_id text, p_nom text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_jeton  text;
  v_id     uuid;
  v_expire timestamptz := now() + interval '30 days';
begin
  perform public.mode_pin_direction(p_etablissement_id, true);
  v_jeton := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.postes_partages (etablissement_id, nom, jeton_empreinte, cree_par, expire_le)
  values (p_etablissement_id,
          coalesce(nullif(left(btrim(p_nom), 60), ''), 'Tablette'),
          encode(extensions.digest(v_jeton, 'sha256'), 'hex'),
          (select auth.uid())::text,
          v_expire)
  returning id into v_id;
  return jsonb_build_object('poste_id', v_id, 'jeton', v_jeton, 'expire_le', v_expire);
end;
$fn$;

create or replace function public.poste_renouveler(p_poste_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_etab    text;
  v_revoque timestamptz;
  v_expire  timestamptz;
begin
  select pp.etablissement_id, pp.revoque_le into v_etab, v_revoque
    from public.postes_partages pp where pp.id = p_poste_id;
  if not found then raise exception 'POSTE_INCONNU' using errcode = 'P0002'; end if;
  perform public.mode_pin_direction(v_etab, true);
  if v_revoque is not null then raise exception 'POSTE_REVOQUE' using errcode = '22023'; end if;
  update public.postes_partages pp
     set expire_le = now() + interval '30 days',
         renouvele_par = (select auth.uid())::text,
         renouvele_le = now()
   where pp.id = p_poste_id
  returning pp.expire_le into v_expire;
  return jsonb_build_object('expire_le', v_expire);
end;
$fn$;

create or replace function public.poste_revoquer(p_poste_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_etab text;
begin
  select pp.etablissement_id into v_etab from public.postes_partages pp where pp.id = p_poste_id;
  if not found then raise exception 'POSTE_INCONNU' using errcode = 'P0002'; end if;
  perform public.mode_pin_direction(v_etab, true);
  update public.postes_partages pp
     set revoque_le = coalesce(pp.revoque_le, now()),
         revoque_par = coalesce(pp.revoque_par, (select auth.uid())::text)
   where pp.id = p_poste_id;
  perform public.mode_pin_couper(
    array(select public.mode_pin_sessions_a_couper(p_poste_id, null, null, now())), now());
  update public.pin_sessions ps set fin_le = now()
   where ps.poste_id = p_poste_id and ps.fin_le is null;
end;
$fn$;

create or replace function public.postes_lister(p_etablissement_id text)
returns table (id uuid, nom text, cree_le timestamptz, expire_le timestamptz,
               revoque_le timestamptz, vu_le timestamptz, comptes_affiches text[])
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
begin
  perform public.mode_pin_direction(p_etablissement_id, false);
  return query
    select pp.id, pp.nom, pp.cree_le, pp.expire_le, pp.revoque_le, pp.vu_le, pp.comptes_affiches
      from public.postes_partages pp
     where pp.etablissement_id = p_etablissement_id
     order by pp.cree_le desc;
end;
$fn$;

-- p_user_ids null : tout le monde. Sinon, les seules personnes de la maison,
-- sans doublon, dans l'ordre donné.
create or replace function public.poste_comptes_definir(p_poste_id uuid, p_user_ids text[])
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_etab    text;
  v_comptes text[];
begin
  select pp.etablissement_id into v_etab from public.postes_partages pp where pp.id = p_poste_id;
  if not found then raise exception 'POSTE_INCONNU' using errcode = 'P0002'; end if;
  perform public.mode_pin_direction(v_etab, false);
  if p_user_ids is not null then
    select coalesce(array_agg(t.u order by t.premier), '{}'::text[]) into v_comptes
      from (select x.u, min(x.ord) as premier
              from unnest(p_user_ids) with ordinality as x(u, ord)
             where x.u is not null
               and exists (select 1 from public.profiles p
                            where p.id = x.u and coalesce(v_etab = any(p.etablissement_ids), false))
             group by x.u) t;
  end if;
  update public.postes_partages pp set comptes_affiches = v_comptes where pp.id = p_poste_id;
end;
$fn$;

-- Mêmes règles de nom qu'au verrouillage (60 caractères, vide : « Tablette »).
-- Ne donne aucun accès : aal1 suffit, comme pour les comptes affichés. Un
-- poste révoqué ne se renomme plus.
create or replace function public.poste_renommer(p_poste_id uuid, p_nom text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_etab    text;
  v_revoque timestamptz;
begin
  select pp.etablissement_id, pp.revoque_le into v_etab, v_revoque
    from public.postes_partages pp where pp.id = p_poste_id;
  if not found then raise exception 'POSTE_INCONNU' using errcode = 'P0002'; end if;
  perform public.mode_pin_direction(v_etab, false);
  if v_revoque is not null then raise exception 'POSTE_REVOQUE' using errcode = '22023'; end if;
  update public.postes_partages pp
     set nom = coalesce(nullif(left(btrim(p_nom), 60), ''), 'Tablette')
   where pp.id = p_poste_id;
end;
$fn$;

-- Code de 8 caractères sans lettres ambiguës, 24 h, usage unique. Remplace
-- les codes précédents de la personne, efface son PIN et coupe ses sessions
-- PIN en cours : c'est la remise à zéro. Qui voit le code peut ouvrir la
-- session de la personne : mode_pin_peut_inviter borne la portée.
create or replace function public.pin_inviter(p_user_id text, p_etablissement_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_expire   timestamptz := now() + interval '24 hours';
  v_code     text;
  v_octets   bytea;
  v_octet    integer;
  v_essais   integer := 0;
  i          integer;
begin
  perform public.mode_pin_direction(p_etablissement_id, true);
  -- Sans la seconde garde, un patron d'une maison ouvrirait par ce code une
  -- autre maison de la personne, ou la session d'un autre patron.
  if not public.mode_pin_personne_admise(p_user_id, p_etablissement_id, null)
     or not public.mode_pin_peut_inviter((select auth.uid())::text, p_user_id) then
    raise exception 'PERSONNE_REFUSEE' using errcode = '22023';
  end if;

  perform public.mode_pin_couper(
    array(select public.mode_pin_sessions_a_couper(null, p_user_id, null, now())), now());
  -- Émissions en attente closes : un lien déjà remis ne se confirme plus.
  update public.pin_sessions ps set fin_le = now()
   where ps.user_id = p_user_id and ps.session_id is null and ps.fin_le is null;
  delete from public.pins pi where pi.user_id = p_user_id;
  delete from public.pin_invitations iv where iv.user_id = p_user_id and iv.utilise_le is null;

  loop
    v_code := '';
    while length(v_code) < 8 loop
      v_octets := extensions.gen_random_bytes(16);
      for i in 0..15 loop
        v_octet := get_byte(v_octets, i);
        -- 248 = 8 x 31 : rejet des octets qui biaiseraient le tirage
        if v_octet < 248 and length(v_code) < 8 then
          v_code := v_code || substr(v_alphabet, (v_octet % 31) + 1, 1);
        end if;
      end loop;
    end loop;
    begin
      insert into public.pin_invitations (user_id, etablissement_id, code_empreinte, cree_par, expire_le)
      values (p_user_id, p_etablissement_id, encode(extensions.digest(v_code, 'sha256'), 'hex'),
              (select auth.uid())::text, v_expire);
      exit;
    exception when unique_violation then
      v_essais := v_essais + 1;
      if v_essais >= 5 then raise; end if;
    end;
  end loop;

  return jsonb_build_object('code', v_code, 'expire_le', v_expire);
end;
$fn$;

-- peut_inviter : pin_inviter accepterait cette personne de cet appelant
-- (la session mise à part, qui ne tient pas à la personne : aal2 du
-- consultant, session ouverte par mot de passe du patron).
create or replace function public.pin_personnes_maison(p_etablissement_id text)
returns table (user_id text, a_un_pin boolean, invitation_expire_le timestamptz, peut_inviter boolean)
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
begin
  perform public.mode_pin_direction(p_etablissement_id, false);
  return query
    select p.id,
           exists (select 1 from public.pins pi where pi.user_id = p.id),
           (select max(iv.expire_le) from public.pin_invitations iv
             where iv.user_id = p.id and iv.etablissement_id = p_etablissement_id
               and iv.utilise_le is null and iv.expire_le > now()),
           public.mode_pin_personne_admise(p.id, p_etablissement_id, null)
             and public.mode_pin_peut_inviter((select auth.uid())::text, p.id)
      from public.profiles p
     where coalesce(p_etablissement_id = any(p.etablissement_ids), false)
       and p.actif is not false
     order by p.id;
end;
$fn$;

-- ── 6. Droits d'exécution ────────────────────────────────────────────────────
-- Les droits par défaut du schéma public donnent EXECUTE à anon,
-- authenticated et service_role : tout est retiré, puis rendu à qui doit
-- appeler.
revoke all on function public.mode_pin_fin_de_journee(timestamptz)                    from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_debut_de_journee(timestamptz)                  from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_session_mot_de_passe(uuid)                      from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_direction(text, boolean)                       from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_personne_admise(text, text, text[])            from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_peut_inviter(text, text)                         from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_poste_bloque_jusqu_a(uuid, text, timestamptz)  from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_sessions_a_couper(uuid, text, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_couper(uuid[], timestamptz)                    from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_purger(timestamptz)                            from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_balayer(timestamptz)                           from public, anon, authenticated, service_role;

revoke all on function public.mode_pin_personnes(text)                    from public, anon, authenticated;
revoke all on function public.mode_pin_tentative(text, text)              from public, anon, authenticated;
revoke all on function public.mode_pin_emettre(uuid)                      from public, anon, authenticated;
revoke all on function public.mode_pin_inscription(text, text)            from public, anon, authenticated;
revoke all on function public.mode_pin_inscrire(text, uuid, text, text)   from public, anon, authenticated;
revoke all on function public.mode_pin_confirmer(text, uuid, text)        from public, anon, authenticated;
revoke all on function public.mode_pin_changer(text, uuid, text)          from public, anon, authenticated;
grant execute on function public.mode_pin_personnes(text)                  to service_role;
grant execute on function public.mode_pin_tentative(text, text)            to service_role;
grant execute on function public.mode_pin_emettre(uuid)                    to service_role;
grant execute on function public.mode_pin_inscription(text, text)          to service_role;
grant execute on function public.mode_pin_inscrire(text, uuid, text, text) to service_role;
grant execute on function public.mode_pin_confirmer(text, uuid, text)      to service_role;
grant execute on function public.mode_pin_changer(text, uuid, text)        to service_role;

revoke all on function public.poste_verrouiller(text, text)       from public, anon, service_role;
revoke all on function public.poste_renouveler(uuid)              from public, anon, service_role;
revoke all on function public.poste_revoquer(uuid)                from public, anon, service_role;
revoke all on function public.postes_lister(text)                 from public, anon, service_role;
revoke all on function public.poste_comptes_definir(uuid, text[]) from public, anon, service_role;
revoke all on function public.poste_renommer(uuid, text)          from public, anon, service_role;
revoke all on function public.pin_inviter(text, text)             from public, anon, service_role;
revoke all on function public.pin_personnes_maison(text)          from public, anon, service_role;
grant execute on function public.poste_verrouiller(text, text)       to authenticated;
grant execute on function public.poste_renouveler(uuid)              to authenticated;
grant execute on function public.poste_revoquer(uuid)                to authenticated;
grant execute on function public.postes_lister(text)                 to authenticated;
grant execute on function public.poste_comptes_definir(uuid, text[]) to authenticated;
grant execute on function public.poste_renommer(uuid, text)          to authenticated;
grant execute on function public.pin_inviter(text, text)             to authenticated;
grant execute on function public.pin_personnes_maison(text)          to authenticated;

comment on function public.mode_pin_tentative(text, text) is
  'Mode PIN, service_role seul (connexion-pin) : compteurs puis réservation d''un essai de PIN ; l''essai compte comme un échec tant que mode_pin_emettre ne l''efface pas.';
comment on function public.mode_pin_confirmer(text, uuid, text) is
  'Mode PIN, service_role seul (connexion-pin) : rattache la session neuve à son émission et pose not_after à 4 h, heure de Zurich.';
comment on function public.mode_pin_purger(timestamptz) is
  'Mode PIN : purge planifiée (mode-pin-purge-4h05). Coupe les sessions PIN échues et les sessions otp non confirmées ouvertes après une émission ; efface ce qui a plus de 60 jours.';
comment on function public.mode_pin_balayer(timestamptz) is
  'Mode PIN : balayage planifié (mode-pin-balayage-5min). Coupe les sessions PIN, confirmées ou non, d''une personne qui n''est plus admise sur la maison du poste : compte désactivé, banni ou supprimé, maison retirée.';
comment on function public.poste_verrouiller(text, text) is
  'Mode PIN : verrouille une tablette sur la maison pour 30 jours. Consultant en aal2, ou patron actif de la maison dans une session ouverte par mot de passe (aal1 suffit, jamais une session PIN : SESSION_PIN). Rend le jeton une seule fois.';
comment on function public.pin_inviter(text, text) is
  'Mode PIN : code d''invitation de 8 caractères, 24 h, usage unique. Consultant en aal2, ou patron actif de la maison dans une session ouverte par mot de passe (aal1 suffit, jamais une session PIN : SESSION_PIN) ; chaque maison de la personne est une maison de l''appelant, et un patron ne reçoit un code que du consultant ou de lui-même. Remplace les codes précédents, efface le PIN et coupe les sessions PIN de la personne.';
comment on function public.mode_pin_session_mot_de_passe(uuid) is
  'Mode PIN : vrai pour une session ouverte par mot de passe (méthode password) qui n''est pas une session PIN. Garde de changer_pin et des gestes sensibles du patron.';
comment on function public.poste_renommer(uuid, text) is
  'Mode PIN : renomme une tablette (60 caractères, vide : Tablette). Consultant ou patron actif de la maison, aal1 suffit ; un poste révoqué refuse.';

-- ── 7. Purge de 4 h 05, heure de Zurich ──────────────────────────────────────
-- cron.timezone vaut GMT en production : 2 h 05 et 3 h 05 UTC couvrent 4 h 05
-- en heure d'été et en heure d'hiver. Le passage qui tombe une heure à côté
-- ne coupe rien de neuf : la purge ne vise que ce qui a passé 4 h.
select cron.schedule('mode-pin-purge-4h05', '5 2,3 * * *', $cron$select public.mode_pin_purger()$cron$);

-- ── 8. Balayage toutes les 5 minutes ────────────────────────────────────────
select cron.schedule('mode-pin-balayage-5min', '*/5 * * * *', $cron$select public.mode_pin_balayer()$cron$);
