-- ============================================================================
-- Connexions par etablissement, lot 1 : chaque maison relie son propre
-- compte Brevo (e-mails et SMS automatiques).
--
-- Cadre :
--   - la cle API Brevo vit dans le coffre de la base (vault), sous le nom
--     brevo:<etablissement_id>, jamais dans une table lisible, jamais rendue a
--     l'ecran : l'ecran ne voit que ses quatre derniers caracteres ;
--   - la table ne s'ecrit que par les fonctions connexion_brevo_*, appelees
--     par les Edge Functions connexions et spa-mailer (service_role), la
--     personne passee en argument apres verification de son jeton ;
--   - consultant et patron de la maison seulement, compte actif.
--
--   connexions_brevo : une ligne par maison reliee (compte, expediteur choisi,
--     nom affiche sur les SMS, etat du dernier envoi). Lue par le consultant et
--     le patron de la maison.
--
--   Fonctions (service_role seulement) :
--     connexions_acces            : role, nom et droit de gerer les connexions
--     connexion_brevo_poser       : relier ou remplacer la cle
--     connexion_brevo_regler      : expediteur et nom des SMS
--     connexion_brevo_retirer     : delier (la cle quitte le coffre)
--     connexion_brevo_pour_envoi  : la connexion et sa cle, pour envoyer
--     connexion_brevo_noter       : etat du dernier envoi
--     connexion_brevo_sms_reserver: plafond des SMS (par numero et par maison)
--
--   connexions_brevo_sms : SMS partis, numero hache, pour le plafond.
--
-- Migration additive : aucune table existante ne change. Rejouable.
-- Retour arriere : drop des fonctions connexion_brevo_*, connexions_acces,
-- du declencheur et des tables connexions_brevo et connexions_brevo_sms, puis
-- delete from vault.secrets where name like 'brevo:%'.
-- ============================================================================

-- 1. Table ---------------------------------------------------------------------

create table if not exists public.connexions_brevo (
  etablissement_id text        primary key references public.etablissements(id) on delete cascade,
  compte_email     text        check (compte_email is null or char_length(compte_email) <= 254),
  compte_nom       text        check (compte_nom is null or char_length(compte_nom) <= 120),
  expediteur_email text        check (expediteur_email is null
                                      or (char_length(expediteur_email) <= 254
                                          and expediteur_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  expediteur_nom   text        check (expediteur_nom is null or char_length(btrim(expediteur_nom)) between 1 and 70),
  -- Brevo : 11 lettres ou chiffres au plus, ou 15 chiffres au plus.
  sms_expediteur   text        check (sms_expediteur is null or sms_expediteur ~ '^([A-Za-z0-9]{1,11}|[0-9]{1,15})$'),
  cle_fin          text        check (cle_fin is null or char_length(cle_fin) = 4),
  statut           text        not null default 'actif' check (statut in ('actif', 'erreur')),
  derniere_erreur  text        check (derniere_erreur is null or char_length(derniere_erreur) <= 300),
  relie_par        text        references public.profiles(id) on delete set null,
  relie_par_nom    text,
  relie_at         timestamptz not null default now(),
  verifie_at       timestamptz,
  updated_at       timestamptz not null default now()
);

create index if not exists idx_connexions_brevo_relie_par
  on public.connexions_brevo(relie_par) where relie_par is not null;

comment on table public.connexions_brevo is
  'Connexions : compte Brevo relie par une maison (e-mails et SMS automatiques). Lecture consultant et patron de la maison ; ecriture par les fonctions connexion_brevo_* seulement. La cle est dans le coffre (vault), sous le nom brevo:<etablissement_id>.';

-- 2. Droits et RLS --------------------------------------------------------------

alter table public.connexions_brevo enable row level security;

revoke all on public.connexions_brevo from public, anon, authenticated, service_role;
grant select on public.connexions_brevo to authenticated, service_role;

drop policy if exists connexions_brevo_select on public.connexions_brevo;
create policy connexions_brevo_select on public.connexions_brevo
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (select public.current_user_role()) = any(array['consultant', 'patron'])
  );

-- 3. Le secret suit la ligne : une ligne effacee (delier, maison supprimee)
-- emporte sa cle hors du coffre.

create or replace function public.connexion_brevo_efface()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from vault.secrets s where s.name = 'brevo:' || old.etablissement_id;
  return old;
end;
$$;

revoke all on function public.connexion_brevo_efface() from public, anon, authenticated, service_role;

drop trigger if exists connexions_brevo_efface on public.connexions_brevo;
create trigger connexions_brevo_efface
  after delete on public.connexions_brevo
  for each row execute function public.connexion_brevo_efface();

-- 4. Qui peut gerer les connexions d'une maison --------------------------------
-- Consultant ou patron, compte actif, maison dans ses etablissements. Echoue
-- ferme : toute valeur inconnue rend peut = false.

create or replace function public.connexions_acces(p_uid text, p_etablissement_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role  text;
  v_actif boolean;
  v_etabs text[];
  v_nom   text;
  v_rien  jsonb := jsonb_build_object('role', null, 'peut', false, 'nom', null);
begin
  if p_uid is null or p_etablissement_id is null then
    return v_rien;
  end if;
  select p.role, p.actif, p.etablissement_ids, nullif(btrim(concat_ws(' ', p.prenom, p.nom)), '')
    into v_role, v_actif, v_etabs, v_nom
    from public.profiles p
   where p.id = p_uid;
  if not found or v_actif is false or coalesce(v_role, '') = ''
     or not coalesce(p_etablissement_id = any(v_etabs), false) then
    return v_rien;
  end if;
  return jsonb_build_object(
    'role', v_role,
    'peut', v_role = any(array['consultant', 'patron']),
    'nom',  v_nom
  );
end;
$$;

revoke all on function public.connexions_acces(text, text) from public, anon, authenticated;
grant execute on function public.connexions_acces(text, text) to service_role;

-- 5. Relier (ou remplacer la cle) ----------------------------------------------
-- L'Edge Function a deja essaye la cle sur le compte Brevo. Le nom affiche sur
-- les SMS est garde quand on remplace la cle.

create or replace function public.connexion_brevo_poser(
  p_uid              text,
  p_etablissement_id text,
  p_secret           text,
  p_cle_fin          text,
  p_compte_email     text,
  p_compte_nom       text,
  p_expediteur_email text,
  p_expediteur_nom   text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_acces jsonb := public.connexions_acces(p_uid, p_etablissement_id);
  v_avant boolean;
  v       public.connexions_brevo%rowtype;
begin
  if not coalesce((v_acces ->> 'peut')::boolean, false) then
    raise exception 'connexions: acces refuse' using errcode = '42501';
  end if;
  if p_secret is null or char_length(p_secret) < 20 or char_length(p_secret) > 300 then
    raise exception 'connexions: cle Brevo invalide';
  end if;

  select exists (select 1 from public.connexions_brevo c where c.etablissement_id = p_etablissement_id)
    into v_avant;

  insert into public.connexions_brevo as c
    (etablissement_id, compte_email, compte_nom, expediteur_email, expediteur_nom, cle_fin,
     statut, derniere_erreur, relie_par, relie_par_nom, relie_at, verifie_at, updated_at)
  values
    (p_etablissement_id,
     nullif(btrim(coalesce(p_compte_email, '')), ''),
     left(nullif(btrim(coalesce(p_compte_nom, '')), ''), 120),
     nullif(btrim(coalesce(p_expediteur_email, '')), ''),
     left(nullif(btrim(coalesce(p_expediteur_nom, '')), ''), 70),
     case when char_length(coalesce(p_cle_fin, '')) = 4 then p_cle_fin end,
     'actif', null, p_uid, v_acces ->> 'nom', now(), now(), now())
  on conflict (etablissement_id) do update
     set compte_email     = excluded.compte_email,
         compte_nom       = excluded.compte_nom,
         expediteur_email = excluded.expediteur_email,
         expediteur_nom   = excluded.expediteur_nom,
         cle_fin          = excluded.cle_fin,
         statut           = 'actif',
         derniere_erreur  = null,
         relie_par        = excluded.relie_par,
         relie_par_nom    = excluded.relie_par_nom,
         relie_at         = now(),
         verifie_at       = now(),
         updated_at       = now()
  returning * into v;

  delete from vault.secrets s where s.name = 'brevo:' || p_etablissement_id;
  perform vault.create_secret(p_secret, 'brevo:' || p_etablissement_id, 'Connexions : cle API Brevo de la maison');

  insert into public.journal_activite
    (etablissement_id, acteur_id, acteur_nom, acteur_role, module, operation,
     ligne_id, libelle, colonnes_modifiees, avant, apres)
  values
    (p_etablissement_id, p_uid, v_acces ->> 'nom', v_acces ->> 'role', 'connexions',
     case when v_avant then 'UPDATE' else 'INSERT' end,
     p_etablissement_id,
     case when v_avant then 'Brevo : clé remplacée' else 'Brevo relié' end,
     array['brevo'], '{}'::jsonb, jsonb_build_object('cle_fin', v.cle_fin));

  return to_jsonb(v);
end;
$$;

revoke all on function public.connexion_brevo_poser(text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.connexion_brevo_poser(text, text, text, text, text, text, text, text) to service_role;

-- 6. Regler l'expediteur et le nom des SMS -------------------------------------
-- L'Edge Function verifie que l'adresse est un expediteur actif du compte.

create or replace function public.connexion_brevo_regler(
  p_uid              text,
  p_etablissement_id text,
  p_expediteur_email text,
  p_expediteur_nom   text,
  p_sms_expediteur   text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_acces jsonb := public.connexions_acces(p_uid, p_etablissement_id);
  v_avant public.connexions_brevo%rowtype;
  v       public.connexions_brevo%rowtype;
begin
  if not coalesce((v_acces ->> 'peut')::boolean, false) then
    raise exception 'connexions: acces refuse' using errcode = '42501';
  end if;
  select * into v_avant from public.connexions_brevo c
   where c.etablissement_id = p_etablissement_id for update;
  if not found then
    raise exception 'connexions: Brevo n''est pas relie a cette maison';
  end if;

  update public.connexions_brevo c
     set expediteur_email = nullif(btrim(coalesce(p_expediteur_email, '')), ''),
         expediteur_nom   = left(nullif(btrim(coalesce(p_expediteur_nom, '')), ''), 70),
         sms_expediteur   = nullif(btrim(coalesce(p_sms_expediteur, '')), ''),
         updated_at       = now()
   where c.etablissement_id = p_etablissement_id
  returning * into v;

  insert into public.journal_activite
    (etablissement_id, acteur_id, acteur_nom, acteur_role, module, operation,
     ligne_id, libelle, colonnes_modifiees, avant, apres)
  values
    (p_etablissement_id, p_uid, v_acces ->> 'nom', v_acces ->> 'role', 'connexions', 'UPDATE',
     p_etablissement_id, 'Brevo : expéditeur réglé',
     array['expediteur_email', 'expediteur_nom', 'sms_expediteur'],
     jsonb_build_object('expediteur_email', v_avant.expediteur_email, 'expediteur_nom', v_avant.expediteur_nom,
                        'sms_expediteur', v_avant.sms_expediteur),
     jsonb_build_object('expediteur_email', v.expediteur_email, 'expediteur_nom', v.expediteur_nom,
                        'sms_expediteur', v.sms_expediteur));

  return to_jsonb(v);
end;
$$;

revoke all on function public.connexion_brevo_regler(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.connexion_brevo_regler(text, text, text, text, text) to service_role;

-- 7. Delier : la ligne part, le declencheur retire la cle du coffre ------------

create or replace function public.connexion_brevo_retirer(p_uid text, p_etablissement_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_acces jsonb := public.connexions_acces(p_uid, p_etablissement_id);
  v       public.connexions_brevo%rowtype;
begin
  if not coalesce((v_acces ->> 'peut')::boolean, false) then
    raise exception 'connexions: acces refuse' using errcode = '42501';
  end if;
  delete from public.connexions_brevo c where c.etablissement_id = p_etablissement_id
  returning * into v;
  -- Une cle restee seule (ligne deja partie) quitte aussi le coffre.
  delete from vault.secrets s where s.name = 'brevo:' || p_etablissement_id;
  if v.etablissement_id is null then
    return jsonb_build_object('retire', false);
  end if;

  insert into public.journal_activite
    (etablissement_id, acteur_id, acteur_nom, acteur_role, module, operation,
     ligne_id, libelle, colonnes_modifiees, avant, apres)
  values
    (p_etablissement_id, p_uid, v_acces ->> 'nom', v_acces ->> 'role', 'connexions', 'DELETE',
     p_etablissement_id, 'Brevo délié', array['brevo'],
     jsonb_build_object('cle_fin', v.cle_fin), '{}'::jsonb);

  return jsonb_build_object('retire', true);
end;
$$;

revoke all on function public.connexion_brevo_retirer(text, text) from public, anon, authenticated;
grant execute on function public.connexion_brevo_retirer(text, text) to service_role;

-- 8. La connexion et sa cle, pour envoyer ---------------------------------------
-- Appelee par les Edge Functions au moment d'un envoi (confirmation d'une
-- reservation en ligne : aucune personne connectee). La cle ne quitte jamais
-- l'Edge Function. null quand la maison n'a pas relie Brevo.

create or replace function public.connexion_brevo_pour_envoi(p_etablissement_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v        public.connexions_brevo%rowtype;
  v_secret text;
begin
  select * into v from public.connexions_brevo c where c.etablissement_id = p_etablissement_id;
  if not found then
    return null;
  end if;
  select d.decrypted_secret into v_secret
    from vault.decrypted_secrets d
   where d.name = 'brevo:' || p_etablissement_id;
  if v_secret is null then
    return null;
  end if;
  return jsonb_build_object('connexion', to_jsonb(v), 'secret', v_secret);
end;
$$;

revoke all on function public.connexion_brevo_pour_envoi(text) from public, anon, authenticated;
grant execute on function public.connexion_brevo_pour_envoi(text) to service_role;

-- 9. Etat du dernier envoi --------------------------------------------------------

create or replace function public.connexion_brevo_noter(p_etablissement_id text, p_ok boolean, p_erreur text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.connexions_brevo c
     set statut          = case when coalesce(p_ok, false) then 'actif' else 'erreur' end,
         derniere_erreur = case when coalesce(p_ok, false) then null
                                else left(coalesce(nullif(btrim(p_erreur), ''), 'Envoi refusé par Brevo.'), 300) end,
         verifie_at      = now()
   where c.etablissement_id = p_etablissement_id;
end;
$$;

revoke all on function public.connexion_brevo_noter(text, boolean, text) from public, anon, authenticated;
grant execute on function public.connexion_brevo_noter(text, boolean, text) to service_role;

-- 10. Plafond des SMS ------------------------------------------------------------
-- Un SMS Brevo coute des credits a la maison, et la reservation en ligne est
-- publique : sans plafond, un inconnu pourrait faire partir des SMS en serie.
-- Chaque SMS reserve d'abord sa place : 3 par numero et 300 par maison sur
-- 24 heures glissantes. Le numero n'est garde que haché (SHA-256), deux jours.

create table if not exists public.connexions_brevo_sms (
  id               bigint      generated always as identity primary key,
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  numero_hache     text        not null check (numero_hache ~ '^[0-9a-f]{64}$'),
  created_at       timestamptz not null default now()
);

create index if not exists idx_connexions_brevo_sms_etab
  on public.connexions_brevo_sms(etablissement_id, created_at);
create index if not exists idx_connexions_brevo_sms_numero
  on public.connexions_brevo_sms(numero_hache, created_at);

comment on table public.connexions_brevo_sms is
  'Connexions : SMS Brevo partis, pour le plafond (numero hache, deux jours). Aucun acces par l''API ; ecrite par connexion_brevo_sms_reserver seulement.';

alter table public.connexions_brevo_sms enable row level security;
revoke all on public.connexions_brevo_sms from public, anon, authenticated, service_role;

create or replace function public.connexion_brevo_sms_reserver(
  p_etablissement_id text,
  p_numero_hache     text,
  p_plafond_numero   int default 3,
  p_plafond_maison   int default 300
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_numero int;
  v_maison int;
begin
  if p_etablissement_id is null or p_numero_hache is null or p_numero_hache !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  -- Un appel a la fois par maison : deux SMS simultanes ne passent pas tous
  -- les deux sous le plafond.
  perform pg_advisory_xact_lock(hashtext('connexions_brevo_sms:' || p_etablissement_id));
  delete from public.connexions_brevo_sms s where s.created_at < now() - interval '2 days';
  select count(*) filter (where s.numero_hache = p_numero_hache), count(*)
    into v_numero, v_maison
    from public.connexions_brevo_sms s
   where s.etablissement_id = p_etablissement_id and s.created_at > now() - interval '24 hours';
  if v_numero >= greatest(coalesce(p_plafond_numero, 3), 0)
     or v_maison >= greatest(coalesce(p_plafond_maison, 300), 0) then
    return false;
  end if;
  insert into public.connexions_brevo_sms (etablissement_id, numero_hache) values (p_etablissement_id, p_numero_hache);
  return true;
end;
$$;

revoke all on function public.connexion_brevo_sms_reserver(text, text, int, int) from public, anon, authenticated;
grant execute on function public.connexion_brevo_sms_reserver(text, text, int, int) to service_role;
