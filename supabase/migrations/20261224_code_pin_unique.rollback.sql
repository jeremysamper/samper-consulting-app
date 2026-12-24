-- ============================================================================
-- Retour arrière de 20261224_code_pin_unique.sql
--
-- Ordre (Deployment safety) : d'abord le front, puis la fonction connexion-pin
-- (version sans les actions borne_personnes et pointer), enfin ce fichier. Hors
-- service.
--
-- Effet : l'écran de connexion ne montre plus que les personnes qui ont un
-- code, une invitation efface de nouveau le code en place, et la borne revient
-- aux codes de pointage. Les codes PIN choisis restent. La liste des comptes
-- masqués est perdue.
-- Les sept fonctions sont rendues telles que posées par 20261210b_mode_pin.sql.
-- Aucun DROP ... CASCADE. Idempotent.
-- ============================================================================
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

drop function if exists public.connexion_masques_definir(text, text[]);
drop function if exists public.connexion_masques_lire(text);
drop function if exists public.pin_mon_etat();
drop function if exists public.pin_effacer(text, text);
drop function if exists public.mode_pin_borne_pointer(uuid, uuid);
drop function if exists public.mode_pin_borne_tentative(text, text, uuid, timestamptz);
drop function if exists public.mode_pin_borne_personnes(text);
drop function if exists public.mode_pin_liste(text);
drop function if exists public.mode_pin_personne_visible(text, text);
drop table if exists public.connexion_masques;

comment on function public.pin_inviter(text, text) is
  'Mode PIN : code d''invitation de 8 caractères, 24 h, usage unique. Consultant en aal2, ou patron actif de la maison dans une session ouverte par mot de passe (aal1 suffit, jamais une session PIN : SESSION_PIN) ; chaque maison de la personne est une maison de l''appelant, et un patron ne reçoit un code que du consultant ou de lui-même. Remplace les codes précédents, efface le PIN et coupe les sessions PIN de la personne.';
comment on table public.pointage_codes is
  'Empreinte du code personnel de pointage (4 chiffres), par membre et par établissement. Aucune politique : lu et écrit par les fonctions SECURITY DEFINER seulement.';
comment on column public.postes_partages.comptes_affiches is null;
