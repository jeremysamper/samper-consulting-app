-- ============================================================================
-- Un seul code PIN, et tous les comptes à la connexion (24.12.2026)
--
-- Demande de Jérémy du 24.12.2026 : sur un appareil de l'établissement, tous
-- les comptes s'affichent toujours, patrons compris, sauf ceux qu'on masque ;
-- le même code PIN sert à la connexion et au pointage ; il ne change que par
-- un geste voulu.
--
-- Ce qui n'allait pas :
--   - mode_pin_personnes ne rendait que les personnes qui ont déjà un code :
--     sans code, un compte restait invisible ;
--   - pin_inviter effaçait le code en place dès la création d'une invitation :
--     la personne disparaissait de l'écran jusqu'à ce qu'elle s'en serve ;
--   - le pointage à la borne avait un second code (pointage_codes).
--
-- Ce que pose ce fichier :
--   1. connexion_masques : les comptes masqués d'un établissement. La liste
--      dit qui est caché, jamais qui est montré : un compte neuf s'affiche
--      seul. Un compte masqué n'entre pas par code sur les appareils de
--      l'établissement et n'est pas proposé à la borne. postes_partages.
--      comptes_affiches (une liste par appareil, vide en production) n'est
--      plus lue.
--   2. mode_pin_personnes rend chaque compte admis, avec a_un_pin.
--   3. pin_inviter garde le code en place. Le nouveau code le remplace quand
--      la personne l'a choisi (mode_pin_inscrire), qui ferme alors les
--      sessions ouvertes avec l'ancien. Effacer un code tout de suite est un
--      geste à part : pin_effacer.
--   4. mode_pin_changer pose aussi un premier code : une session ouverte par
--      mot de passe prouve la personne mieux qu'une invitation.
--      pin_mon_etat dit si j'ai un code.
--   5. la borne de pointage lit le même code (pins) : la personne choisit son
--      prénom, puis tape son code. Trois fonctions de service, appelées par
--      connexion-pin : mode_pin_borne_personnes, mode_pin_borne_tentative,
--      mode_pin_borne_pointer. Le code seul ne désigne plus la personne : deux
--      collègues peuvent avoir le même sans le savoir, et aucun refus
--      « code déjà pris » ne révèle celui d'un autre, qui ouvre son compte.
--      Les échecs comptent sur la personne (pins, comme à la connexion) et sur
--      la borne (bornes_pointage_essais, mêmes attentes qu'avant).
--
-- Compatible avec le front en ligne (expand) : aucune signature ne change.
-- pointer_borne, borne_etat et les fonctions pointage_code_* restent en place
-- pour les écrans d'avant ; elles et la table pointage_codes partiront dans une
-- migration suivante, quand plus aucun appareil n'aura l'ancien écran. Aucune
-- borne n'est déclarée en production au 24.12.2026.
--
-- Mise en ligne (Deployment safety, règle 2) : hors service, sur la phrase de
-- Jérémy, dans l'ordre migration, fonction connexion-pin, front. Demande
-- 20261122_bornes_pointage.sql, 20261210b_mode_pin.sql et
-- 20261224_etablissement_acces.sql, déjà en production. Idempotente et
-- rejouable. Retour : 20261224_code_pin_unique.rollback.sql.
-- Essais : jamais en production ; supabase/essais/code-pin-unique/.
-- ============================================================================

-- ── 0. Préalables ────────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.pins') is null
     or to_regprocedure('public.mode_pin_personne_admise(text, text, text[])') is null then
    raise exception 'code PIN unique : le mode PIN (20261210b_mode_pin.sql) est attendu';
  end if;
  if to_regclass('public.bornes_pointage_essais') is null then
    raise exception 'code PIN unique : les bornes (20261122_bornes_pointage.sql) sont attendues';
  end if;
end
$pre$;

-- ── 1. Comptes masqués ───────────────────────────────────────────────────────
create table if not exists public.connexion_masques (
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  user_id          text not null references public.profiles(id) on delete cascade,
  masque_par       text not null,
  masque_le        timestamptz not null default now(),
  primary key (etablissement_id, user_id)
);
create index if not exists connexion_masques_user_idx on public.connexion_masques (user_id);

alter table public.connexion_masques enable row level security;
revoke all on table public.connexion_masques from public, anon, authenticated, service_role;

comment on table public.connexion_masques is
  'Comptes masqués sur l''écran de connexion et à la borne d''un établissement. Absent de la table : affiché. Aucun droit hors des fonctions connexion_masques_* et mode_pin_*.';

-- ── 2. Aides (aucun droit d'exécution hors du propriétaire) ──────────────────

-- Une personne admise dans la maison (mode_pin_personne_admise) et non masquée.
-- Le balayage de 5 minutes garde mode_pin_personne_admise : masquer un compte
-- en plein service ne met personne dehors.
create or replace function public.mode_pin_personne_visible(p_user_id text, p_etablissement_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select public.mode_pin_personne_admise(p_user_id, p_etablissement_id, null)
     and not exists (select 1 from public.connexion_masques m
                      where m.etablissement_id = p_etablissement_id and m.user_id = p_user_id);
$fn$;

-- Les comptes d'une maison, pour la connexion et pour la borne : le prénom,
-- l'initiale du nom, et si la personne a déjà choisi son code.
create or replace function public.mode_pin_liste(p_etablissement_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id,
           'prenom', coalesce(btrim(p.prenom), ''),
           'initiale', upper(left(coalesce(btrim(p.nom), ''), 1)),
           'a_un_pin', exists (select 1 from public.pins pi where pi.user_id = p.id))
           order by lower(coalesce(btrim(p.prenom), '')), p.id), '[]'::jsonb)
    from public.profiles p
   where coalesce(p_etablissement_id = any(p.etablissement_ids), false)
     and public.mode_pin_personne_visible(p.id, p_etablissement_id);
$fn$;

-- ── 3. Connexion : fonctions de service (service_role seul) ──────────────────

-- personnes : poste valide, tous les comptes de la maison, masqués exceptés.
create or replace function public.mode_pin_personnes(p_jeton_empreinte text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_poste public.postes_partages;
begin
  select pp.* into v_poste from public.postes_partages pp where pp.jeton_empreinte = p_jeton_empreinte;
  if not found then return jsonb_build_object('ok', false, 'erreur', 'POSTE_INCONNU'); end if;
  if v_poste.revoque_le is not null then return jsonb_build_object('ok', false, 'erreur', 'POSTE_REVOQUE'); end if;
  if v_poste.expire_le <= now() then return jsonb_build_object('ok', false, 'erreur', 'POSTE_ECHU'); end if;

  update public.postes_partages pp set vu_le = now() where pp.id = v_poste.id;

  return jsonb_build_object(
    'ok', true,
    'poste', jsonb_build_object('id', v_poste.id, 'nom', v_poste.nom,
                                'etablissement_id', v_poste.etablissement_id,
                                'expire_le', v_poste.expire_le),
    'personnes', public.mode_pin_liste(v_poste.etablissement_id));
end;
$fn$;

-- entrer, étape 1 : compteurs d'abord, puis réservation de l'essai. L'essai
-- compte comme un échec (pins.echecs + 1, ligne pin_echecs) tant que
-- mode_pin_emettre ne l'a pas effacé. Rend l'empreinte du PIN, que la
-- fonction compare en temps constant, et la réponse à donner si le PIN est
-- faux. Un compte affiché mais sans code est refusé sans compter d'échec
-- (sans_code) : l'écran l'envoie choisir son code.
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

  if not public.mode_pin_personne_visible(p_user_id, v_poste.etablissement_id) then
    insert into public.pin_echecs (poste_id, user_id, etablissement_id, motif)
    values (v_poste.id, left(p_user_id, 64), v_poste.etablissement_id, 'personne');
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE');
  end if;

  select pi.* into v_pin from public.pins pi where pi.user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE', 'sans_code', true);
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

-- inscrire, étape 1 : poste, compteurs, code (empreinte sha256 du code
-- normalisé), personne affichée dans cette maison. Ne consomme rien. Un code
-- inconnu ou d'une autre maison compte comme un échec du poste.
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
  if not public.mode_pin_personne_visible(v_inv.user_id, v_poste.etablissement_id) then
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE');
  end if;

  return jsonb_build_object('ok', true, 'invitation_id', v_inv.id, 'user_id', v_inv.user_id);
end;
$fn$;

-- inscrire, étape 2 : consomme le code (une seule fois, même en parallèle),
-- pose le PIN, ferme les sessions ouvertes avec l'ancien, écrit l'émission.
-- Rend l'adresse pour generateLink.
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
  if not public.mode_pin_personne_visible(v_inv.user_id, v_poste.etablissement_id) then
    return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE');
  end if;
  select u.email into v_email from auth.users u where u.id::text = v_inv.user_id;
  if v_email is null then return jsonb_build_object('ok', false, 'erreur', 'PERSONNE_REFUSEE'); end if;

  update public.pin_invitations i set utilise_le = now() where i.id = v_inv.id;
  -- Avant l'émission neuve : seules les sessions de l'ancien code se ferment.
  perform public.mode_pin_couper(
    array(select public.mode_pin_sessions_a_couper(null, v_inv.user_id, null, now())), now());
  update public.pin_sessions ps set fin_le = now()
   where ps.user_id = v_inv.user_id and ps.session_id is null and ps.fin_le is null;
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
-- Une session rattachée à une émission close (poste révoqué, code effacé ou
-- remplacé), à un poste qui n'est plus valide ou à une personne qui n'est plus
-- affichée est coupée aussitôt.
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
     or not public.mode_pin_personne_visible(p_user_id, v_poste.etablissement_id) then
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

-- changer_pin : pose ou change son propre code. Seule une session ouverte par
-- mot de passe le fait (mode_pin_session_mot_de_passe), le premier code
-- compris. Le consultant n'entre jamais par code.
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
  insert into public.pins (user_id, empreinte, echecs, bloque_jusqu_a, maj_le)
  values (p_user_id, p_empreinte, 0, null, now())
  on conflict (user_id) do update
    set empreinte = excluded.empreinte, echecs = 0, bloque_jusqu_a = null, maj_le = now();
  return jsonb_build_object('ok', true);
end;
$fn$;

-- ── 4. Borne de pointage : fonctions de service (service_role seul) ──────────

-- L'état de la borne (comme borne_etat) et la liste des comptes à proposer.
create or replace function public.mode_pin_borne_personnes(p_jeton_empreinte text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_borne public.bornes_pointage;
begin
  select b.* into v_borne from public.bornes_pointage b where b.jeton_empreinte = p_jeton_empreinte;
  if not found then return jsonb_build_object('ok', false, 'raison', 'borne_inconnue'); end if;
  if v_borne.revoquee_le is not null then return jsonb_build_object('ok', false, 'raison', 'revoquee'); end if;
  return jsonb_build_object(
    'ok', true,
    'nom', v_borne.nom,
    'etablissement_id', v_borne.etablissement_id,
    'etablissement_nom', (select e.nom from public.etablissements e where e.id = v_borne.etablissement_id),
    'personnes', public.mode_pin_liste(v_borne.etablissement_id));
end;
$fn$;

-- pointer, étape 1 : les contrôles de pointer_borne (rejeu, révocation,
-- attente, heure du geste), puis la personne et son code. L'essai est compté
-- comme un code faux (journal de la borne et pins.echecs) tant que
-- mode_pin_borne_pointer ne l'a pas corrigé. client_uuid n'y est pas encore
-- écrit : un appel coupé entre les deux étapes se rejoue, le pointage n'est
-- pas perdu.
create or replace function public.mode_pin_borne_tentative(
  p_jeton_empreinte text, p_user_id text, p_client_uuid uuid, p_event_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_borne       public.bornes_pointage;
  v_prec        public.bornes_pointage_essais;
  v_pin         public.pins;
  v_faux_jour   integer;
  v_faux_5min   integer;
  v_derniers    timestamptz[];
  v_pause       interval;
  v_echecs      integer;
  v_bloque      timestamptz;
  v_tentative   uuid;
begin
  if p_client_uuid is null then return jsonb_build_object('ok', false, 'raison', 'erreur'); end if;

  -- Verrou sur la borne : ses appels passent un par un (attente, double tap).
  select b.* into v_borne from public.bornes_pointage b where b.jeton_empreinte = p_jeton_empreinte for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'borne_inconnue'); end if;

  -- Rejeu d'un appel déjà traité (file hors ligne de la borne) : même réponse.
  select e.* into v_prec from public.bornes_pointage_essais e where e.client_uuid = p_client_uuid;
  if found then
    if v_prec.borne_id <> v_borne.id then return jsonb_build_object('ok', false, 'raison', 'borne_inconnue'); end if;
    return jsonb_build_object('ok', v_prec.resultat in ('arrivee', 'depart', 'deja'),
                              'raison', v_prec.resultat, 'doublon', true);
  end if;

  if v_borne.revoquee_le is not null then
    if not exists (select 1 from public.bornes_pointage_essais e
                    where e.borne_id = v_borne.id and e.resultat = 'revoquee'
                      and e.created_at > now() - interval '1 minute') then
      insert into public.bornes_pointage_essais (borne_id, etablissement_id, resultat, client_uuid, event_at, en_ligne)
      values (v_borne.id, v_borne.etablissement_id, 'revoquee', p_client_uuid, coalesce(p_event_at, now()), p_event_at is null);
    end if;
    return jsonb_build_object('ok', false, 'raison', 'revoquee');
  end if;

  -- Attente de la borne, à l'heure du serveur, rejeu compris : 5 codes faux en
  -- 5 minutes, 5 minutes ; dès 10 sur 24 heures, 10 minutes après chacun, dès
  -- 20, 30 (mêmes règles que pointer_borne). client_uuid n'est pas retenu :
  -- l'appel rejoué plus tard sera vraiment examiné.
  select count(*), count(*) filter (where e.created_at > now() - interval '5 minutes')
    into v_faux_jour, v_faux_5min
    from public.bornes_pointage_essais e
   where e.borne_id = v_borne.id and e.resultat = 'code_faux'
     and e.created_at > now() - interval '24 hours';
  select array_agg(x.created_at order by x.created_at desc) into v_derniers
    from (select e.created_at from public.bornes_pointage_essais e
           where e.borne_id = v_borne.id and e.resultat = 'code_faux'
           order by e.created_at desc
           limit 5) x;
  v_pause := case
    when v_faux_jour >= 20 then interval '30 minutes'
    when v_faux_jour >= 10 then interval '10 minutes'
    when coalesce(array_length(v_derniers, 1), 0) = 5
         and v_derniers[1] - v_derniers[5] <= interval '5 minutes' then interval '5 minutes'
    else null end;
  if v_pause is not null and now() < v_derniers[1] + v_pause then
    if not exists (select 1 from public.bornes_pointage_essais e
                    where e.borne_id = v_borne.id and e.resultat = 'attente'
                      and e.created_at > now() - interval '1 minute') then
      insert into public.bornes_pointage_essais (borne_id, etablissement_id, resultat, event_at, en_ligne)
      values (v_borne.id, v_borne.etablissement_id, 'attente', coalesce(p_event_at, now()), p_event_at is null);
    end if;
    return jsonb_build_object('ok', false, 'raison', 'attente',
      'secondes', greatest(1, ceil(extract(epoch from (v_derniers[1] + v_pause - now())))::int));
  end if;

  -- Heure du geste d'un rejeu : 24 heures en arrière et 15 minutes d'avance au
  -- plus, et aucun appel en ligne de la borne plus d'une minute après elle
  -- (sa file serait déjà partie : ce geste est antidaté).
  if p_event_at is not null
     and (p_event_at > now() + interval '15 minutes'
          or p_event_at < now() - interval '24 hours'
          or exists (select 1 from public.bornes_pointage_essais e
                      where e.borne_id = v_borne.id and e.en_ligne
                        and e.created_at > p_event_at + interval '1 minute')) then
    insert into public.bornes_pointage_essais (borne_id, etablissement_id, resultat, client_uuid, event_at)
    values (v_borne.id, v_borne.etablissement_id, 'hors_fenetre', p_client_uuid, p_event_at);
    return jsonb_build_object('ok', false, 'raison', 'hors_fenetre');
  end if;

  -- La personne, puis son code. Une personne refusée compte comme un code faux
  -- de la borne : sa liste ne propose que des comptes affichés.
  if not public.mode_pin_personne_visible(p_user_id, v_borne.etablissement_id) then
    insert into public.bornes_pointage_essais (borne_id, etablissement_id, resultat, event_at, en_ligne)
    values (v_borne.id, v_borne.etablissement_id, 'code_faux', coalesce(p_event_at, now()), p_event_at is null);
    return jsonb_build_object('ok', false, 'raison', 'personne_refusee');
  end if;
  select pi.* into v_pin from public.pins pi where pi.user_id = p_user_id for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'sans_code'); end if;
  if v_pin.bloque_jusqu_a is not null and v_pin.bloque_jusqu_a > now() then
    return jsonb_build_object('ok', false, 'raison', 'bloque', 'secondes',
      case when v_pin.bloque_jusqu_a = 'infinity'::timestamptz then null
           else greatest(1, ceil(extract(epoch from (v_pin.bloque_jusqu_a - now())))::int) end);
  end if;

  v_echecs := v_pin.echecs + 1;
  v_bloque := case
                when v_echecs >= 10 then 'infinity'::timestamptz
                when v_echecs = 5 then now() + interval '15 minutes'
                else v_pin.bloque_jusqu_a
              end;
  update public.pins pi set echecs = v_echecs, bloque_jusqu_a = v_bloque where pi.user_id = p_user_id;
  insert into public.bornes_pointage_essais (borne_id, etablissement_id, user_id, resultat, event_at, en_ligne)
  values (v_borne.id, v_borne.etablissement_id, p_user_id, 'code_faux', coalesce(p_event_at, now()), p_event_at is null)
  returning id into v_tentative;

  return jsonb_build_object(
    'ok', true,
    'tentative_id', v_tentative,
    'empreinte', v_pin.empreinte,
    'si_echec', case
      when v_bloque is not null and v_bloque > now() then
        jsonb_build_object('ok', false, 'raison', 'bloque', 'secondes',
          case when v_bloque = 'infinity'::timestamptz then null else 900 end)
      else
        jsonb_build_object('ok', false, 'raison', 'code_faux', 'restants',
          greatest(0, least(4 - v_faux_5min, case when v_echecs < 5 then 5 - v_echecs else 10 - v_echecs end)))
    end);
end;
$fn$;

-- pointer, étape 2 (code juste) : l'essai réservé devient le pointage. Arrivée
-- ou départ selon l'état du jour, à l'heure du serveur, ou à l'heure du geste
-- pour un rejeu : les règles et les réponses de pointer_borne. search_path
-- public : les déclencheurs de shifts en héritent.
create or replace function public.mode_pin_borne_pointer(p_tentative_id uuid, p_client_uuid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_borne         public.bornes_pointage;
  v_essai         public.bornes_pointage_essais;
  v_at            timestamptz;
  v_z             timestamp;
  v_jour          date;
  v_heure         time;
  v_prenom        text;
  v_nom           text;
  v_shift_id      text;
  v_arrivee       timestamp;
  v_debut_pointe  time;
  v_type          text;
  v_resultat      text;
  v_heure_rendue  time;
  v_hors_planning boolean := false;
begin
  if p_client_uuid is null then return jsonb_build_object('ok', false, 'raison', 'erreur'); end if;
  -- La borne d'abord, puis l'essai : même ordre de verrous qu'à l'étape 1.
  select b.* into v_borne
    from public.bornes_pointage b
   where b.id = (select e.borne_id from public.bornes_pointage_essais e where e.id = p_tentative_id)
     for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'erreur'); end if;
  select e.* into v_essai
    from public.bornes_pointage_essais e
   where e.id = p_tentative_id and e.resultat = 'code_faux' and e.client_uuid is null
     and e.user_id is not null and e.created_at > now() - interval '2 minutes'
     for update;
  if not found then return jsonb_build_object('ok', false, 'raison', 'erreur'); end if;
  if v_borne.revoquee_le is not null then return jsonb_build_object('ok', false, 'raison', 'revoquee'); end if;

  update public.pins pi set echecs = 0, bloque_jusqu_a = null where pi.user_id = v_essai.user_id;
  select p.prenom, p.nom into v_prenom, v_nom from public.profiles p where p.id = v_essai.user_id;

  v_at    := v_essai.event_at;
  v_z     := v_at at time zone 'Europe/Zurich';
  v_jour  := v_z::date;
  v_heure := to_char(v_z, 'HH24:MI')::time;

  begin
    -- Un rejeu ne remonte jamais avant le dernier pointage de la personne à une
    -- borne de l'établissement.
    if not v_essai.en_ligne and exists (
      select 1 from public.bornes_pointage_essais e
       where e.user_id = v_essai.user_id and e.etablissement_id = v_borne.etablissement_id
         and e.resultat in ('arrivee', 'depart') and e.event_at > v_at
    ) then
      update public.bornes_pointage_essais e set resultat = 'hors_fenetre', client_uuid = p_client_uuid where e.id = v_essai.id;
      return jsonb_build_object('ok', false, 'raison', 'hors_fenetre');
    end if;

    -- Double tap : un pointage de la même personne à la borne il y a moins de
    -- 2 minutes n'est pas refait.
    select e.resultat, (e.event_at at time zone 'Europe/Zurich')::time
      into v_type, v_heure_rendue
      from public.bornes_pointage_essais e
     where e.user_id = v_essai.user_id and e.etablissement_id = v_borne.etablissement_id
       and e.resultat in ('arrivee', 'depart')
       and e.event_at between v_at - interval '2 minutes' and v_at
     order by e.event_at desc
     limit 1;

    if found then
      v_resultat := 'deja';
    else
      -- Horaire en cours : arrivé il y a moins de 16 h, pas encore parti. Une
      -- arrivée plus ancienne restée ouverte est un départ oublié : on pointe
      -- alors une arrivée. Arrivée en heure de Zurich, franchissement de minuit
      -- compris, comme la clôture d'office.
      select s.id, a.arrivee, s.pointage_debut into v_shift_id, v_arrivee, v_debut_pointe
        from public.shifts s
        cross join lateral (
          select s.date + s.pointage_debut
                 + case when s.debut - s.pointage_debut > interval '12 hours' then interval '1 day'
                        when s.pointage_debut - s.debut > interval '12 hours' then interval '-1 day'
                        else interval '0' end as arrivee
        ) a
       where s.user_id = v_essai.user_id
         and s.etablissement_id = v_borne.etablissement_id
         and s.date between v_jour - 1 and v_jour
         and s.pointage_debut is not null
         and s.pointage_fin is null
         and a.arrivee between v_z - interval '16 hours' and v_z + interval '15 minutes'
       order by a.arrivee desc
       limit 1
       for update of s;

      if v_shift_id is not null and v_z - v_arrivee < interval '2 minutes' then
        -- Arrivée pointée il y a moins de 2 minutes, à la borne ou depuis un
        -- compte : ce n'est pas un départ.
        v_type := 'arrivee';
        v_resultat := 'deja';
        v_heure_rendue := v_debut_pointe;
      elsif v_shift_id is not null then
        update public.shifts
           set pointage_fin = v_heure, pointage_fin_auto = false
         where id = v_shift_id;
        v_type := 'depart';
      else
        -- Arrivée : l'horaire du jour pas encore pointé dont le début est le
        -- plus proche (service coupé : celui qui commence), sinon un horaire
        -- hors planning, comme pointer_hors_planning.
        select s.id into v_shift_id
          from public.shifts s
         where s.user_id = v_essai.user_id
           and s.etablissement_id = v_borne.etablissement_id
           and s.date = v_jour
           and s.pointage_debut is null
         order by abs(extract(epoch from (s.debut - v_heure)))
         limit 1
         for update of s;

        if v_shift_id is not null then
          update public.shifts set pointage_debut = v_heure where id = v_shift_id;
        else
          insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pointage_debut, note)
          values (gen_random_uuid()::text, v_borne.etablissement_id, v_essai.user_id, v_jour, v_heure, v_heure, v_heure, 'Pointage hors planning');
          v_hors_planning := true;
        end if;
        v_type := 'arrivee';
      end if;
      if v_resultat is null then
        v_resultat := v_type;
        v_heure_rendue := v_heure;
      end if;
    end if;

    update public.bornes_pointage_essais e set resultat = v_resultat, client_uuid = p_client_uuid where e.id = v_essai.id;
  exception when unique_violation then
    -- Le même client_uuid passé en même temps par un autre appel : ses
    -- écritures font foi, celles-ci sont annulées avec ce sous-bloc. L'essai
    -- réservé s'efface : le code était juste.
    delete from public.bornes_pointage_essais e where e.id = v_essai.id;
    return jsonb_build_object('ok', true, 'raison', 'deja', 'doublon', true);
  end;

  update public.bornes_pointage b set dernier_usage_le = now() where b.id = v_borne.id;

  return jsonb_build_object(
    'ok', true,
    'raison', v_resultat,
    'type', v_type,
    'heure', to_char(v_heure_rendue, 'HH24:MI'),
    'prenom', coalesce(v_prenom, ''),
    'nom', coalesce(v_nom, ''),
    'hors_planning', v_hors_planning);
end;
$fn$;

-- ── 5. RPC (authenticated, gardées dans le corps) ────────────────────────────

-- Code d'invitation de 8 caractères sans lettres ambiguës, 24 h, usage unique.
-- Remplace l'invitation précédente et laisse le code PIN en place : il ne
-- change que lorsque la personne en a choisi un autre. Qui voit l'invitation
-- peut ouvrir la session de la personne : mode_pin_peut_inviter borne la
-- portée.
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

-- Effacer le code d'une personne tout de suite (code connu d'un collègue,
-- appareil perdu) : son code et ses invitations partent, ses sessions ouvertes
-- par code se ferment. Mêmes gardes que pin_inviter. Son compte reste affiché.
create or replace function public.pin_effacer(p_user_id text, p_etablissement_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform public.mode_pin_direction(p_etablissement_id, true);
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
end;
$fn$;

-- Mon code : posé ou non, et quand. Jamais l'empreinte.
create or replace function public.pin_mon_etat()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $fn$
  select jsonb_build_object(
    'defini', exists (select 1 from public.pins pi where pi.user_id = (select auth.uid())::text),
    'maj_le', (select pi.maj_le from public.pins pi where pi.user_id = (select auth.uid())::text));
$fn$;

-- Les comptes masqués de la maison.
create or replace function public.connexion_masques_lire(p_etablissement_id text)
returns text[]
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform public.mode_pin_direction(p_etablissement_id, false);
  return (select coalesce(array_agg(m.user_id order by m.user_id), '{}'::text[])
            from public.connexion_masques m where m.etablissement_id = p_etablissement_id);
end;
$fn$;

-- Remplace la liste entière. Seules les personnes de la maison sont retenues.
-- Ne donne aucun accès : aal1 suffit, comme pour poste_renommer.
create or replace function public.connexion_masques_definir(p_etablissement_id text, p_user_ids text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform public.mode_pin_direction(p_etablissement_id, false);
  delete from public.connexion_masques m
   where m.etablissement_id = p_etablissement_id
     and not (m.user_id = any(coalesce(p_user_ids, '{}'::text[])));
  insert into public.connexion_masques (etablissement_id, user_id, masque_par)
  select p_etablissement_id, p.id, (select auth.uid())::text
    from public.profiles p
   where p.id = any(coalesce(p_user_ids, '{}'::text[]))
     and coalesce(p_etablissement_id = any(p.etablissement_ids), false)
  on conflict (etablissement_id, user_id) do nothing;
  return public.connexion_masques_lire(p_etablissement_id);
end;
$fn$;

-- ── 6. Droits d'exécution ────────────────────────────────────────────────────
-- Les droits par défaut du schéma public donnent EXECUTE à anon,
-- authenticated et service_role : tout est retiré, puis rendu à qui doit
-- appeler. Les fonctions remplacées gardent les leurs.
revoke all on function public.mode_pin_personne_visible(text, text)                      from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_liste(text)                                       from public, anon, authenticated, service_role;
revoke all on function public.mode_pin_borne_personnes(text)                             from public, anon, authenticated;
revoke all on function public.mode_pin_borne_tentative(text, text, uuid, timestamptz)    from public, anon, authenticated;
revoke all on function public.mode_pin_borne_pointer(uuid, uuid)                         from public, anon, authenticated;
revoke all on function public.pin_effacer(text, text)                                    from public, anon, service_role;
revoke all on function public.pin_mon_etat()                                             from public, anon, service_role;
revoke all on function public.connexion_masques_lire(text)                               from public, anon, service_role;
revoke all on function public.connexion_masques_definir(text, text[])                    from public, anon, service_role;
grant execute on function public.mode_pin_borne_personnes(text)                          to service_role;
grant execute on function public.mode_pin_borne_tentative(text, text, uuid, timestamptz) to service_role;
grant execute on function public.mode_pin_borne_pointer(uuid, uuid)                      to service_role;
grant execute on function public.pin_effacer(text, text)                                 to authenticated;
grant execute on function public.pin_mon_etat()                                          to authenticated;
grant execute on function public.connexion_masques_lire(text)                            to authenticated;
grant execute on function public.connexion_masques_definir(text, text[])                 to authenticated;

comment on function public.pin_inviter(text, text) is
  'Mode PIN : code d''invitation de 8 caractères, 24 h, usage unique. Consultant en aal2, ou patron actif de la maison dans une session ouverte par mot de passe (aal1 suffit, jamais une session PIN : SESSION_PIN) ; chaque maison de la personne est une maison de l''appelant, et un patron ne reçoit un code que du consultant ou de lui-même. Remplace l''invitation précédente et laisse le code PIN en place jusqu''au choix du nouveau.';
comment on function public.pin_effacer(text, text) is
  'Mode PIN : efface le code PIN et les invitations d''une personne et ferme ses sessions ouvertes par code. Mêmes gardes que pin_inviter.';
comment on function public.pin_mon_etat() is
  'Mode PIN : { defini, maj_le } du code PIN de la personne connectée.';
comment on function public.connexion_masques_definir(text, text[]) is
  'Comptes masqués sur l''écran de connexion et à la borne d''un établissement : remplace la liste entière. Consultant ou patron actif de la maison, aal1 suffit.';
comment on function public.mode_pin_borne_tentative(text, text, uuid, timestamptz) is
  'Borne de pointage, service_role seul (connexion-pin) : contrôles de la borne puis réservation d''un essai du code PIN de la personne ; l''essai compte comme un code faux tant que mode_pin_borne_pointer ne le corrige pas.';
comment on function public.mode_pin_borne_pointer(uuid, uuid) is
  'Borne de pointage, service_role seul (connexion-pin) : le code est juste, l''essai réservé devient une arrivée ou un départ. Rend {ok, raison, type, heure, prenom, nom, hors_planning}.';
comment on column public.postes_partages.comptes_affiches is
  'N''est plus lue depuis le 24.12.2026 : les comptes masqués sont ceux de connexion_masques, par établissement.';
comment on table public.pointage_codes is
  'Ancien code de pointage (4 chiffres), lu par pointer_borne pour les écrans d''avant le 24.12.2026. La borne lit désormais le code PIN (pins).';
