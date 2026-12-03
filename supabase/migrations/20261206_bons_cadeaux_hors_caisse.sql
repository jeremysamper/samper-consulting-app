-- ════════════════════════════════════════════════════════════════════════════
-- Bons cadeaux sans la caisse (03.12.2026)
-- ════════════════════════════════════════════════════════════════════════════
-- Une maison qui garde sa propre caisse (Lightspeed ou autre) vend et accepte
-- les bons cadeaux de Jouanet sans la Caisse Jouanet : le module « Bons
-- cadeaux » du menu (clé bons_cadeaux, opt-in par établissement).
--
-- Décisions de Jérémy du 03.12.2026 :
--   (a) vendre et utiliser : le droit bons_cadeaux, par défaut consultant,
--       patron, resp_cuisine et serveur, réglable par rôle et par personne ;
--       annuler une utilisation : consultant et patron ;
--   (b) la référence du ticket de la caisse de la maison est obligatoire à
--       l'utilisation, facultative à la vente ;
--   (c) un seul moyen à la vente : « Caisse de la maison » (moyen autre) ;
--   (d) vente et utilisation hors caisse refusées quand la Caisse Jouanet est
--       active dans la maison : modules_actifs non nul, qui contient
--       bons_cadeaux et pas caisse (NULL vaut « tous les modules non opt-in »,
--       donc la caisse). Seul le consultant écrit modules_actifs (etabs_write).
--
-- Un mouvement hors caisse porte externe = true et n'a ni ticket ni jour
-- d'exploitation : caisse_totaux_jour, qui compte par jour d'exploitation et
-- par paiement de ticket, ne le voit jamais. Aucune clôture Jouanet ne le
-- compte. Sa date est created_at.
--
-- Expand seul. Ajouts : trois colonnes du registre, trois contraintes, deux
-- index, trois fonctions internes, trois RPC. Reprises : les deux policies de
-- lecture (plus larges : droit caisse OU droit bons cadeaux) et
-- caisse_bon_cadeau_annuler (même signature ; corps identique au 20261119
-- pour un bon vendu à la caisse, empreinte vérifiée en prod le 03.12.2026,
-- md5 0c51227b96ccced659d617087cebfb78). Inchangés : caisse_bon_cadeau_emettre,
-- caisse_bon_cadeau_prolonger, caisse_encaisser, caisse_totaux_jour, le
-- recrédit par ticket annulé. Le front déployé n'appelle aucune fonction
-- neuve et lit des colonnes qui restent. Idempotente.
-- Retour arrière : 20261206_bons_cadeaux_hors_caisse.rollback.sql.
-- ════════════════════════════════════════════════════════════════════════════

-- ----------------------------------------------------------------------------
-- 1. Registre : mouvements hors caisse
-- ----------------------------------------------------------------------------
alter table public.caisse_bons_cadeaux_mouvements
  add column if not exists externe     boolean not null default false,
  add column if not exists ref_externe text,
  add column if not exists origine_id  uuid references public.caisse_bons_cadeaux_mouvements(id) on delete cascade;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'caisse_bons_mvt_ref_externe') then
    alter table public.caisse_bons_cadeaux_mouvements
      add constraint caisse_bons_mvt_ref_externe
      check (ref_externe is null or char_length(ref_externe) between 1 and 40);
  end if;
  -- Hors caisse : ni ticket Jouanet ni jour d'exploitation (jamais dans une clôture).
  if not exists (select 1 from pg_constraint where conname = 'caisse_bons_mvt_externe') then
    alter table public.caisse_bons_cadeaux_mouvements
      add constraint caisse_bons_mvt_externe
      check (not externe or (ticket_id is null and jour_exploitation is null));
  end if;
  -- origine_id : l'utilisation qu'un recrédit annule.
  if not exists (select 1 from pg_constraint where conname = 'caisse_bons_mvt_origine') then
    alter table public.caisse_bons_cadeaux_mouvements
      add constraint caisse_bons_mvt_origine
      check (origine_id is null or genre = 'recredit');
  end if;
end $$;

-- Une utilisation ne s'annule qu'une fois (l'index sert aussi la clé étrangère).
create unique index if not exists uq_caisse_bons_mvt_origine
  on public.caisse_bons_cadeaux_mouvements(origine_id) where origine_id is not null;
-- Registre hors caisse lu par date.
create index if not exists idx_caisse_bons_mvt_etab_cree
  on public.caisse_bons_cadeaux_mouvements(etablissement_id, created_at);

comment on column public.caisse_bons_cadeaux_mouvements.externe is
  'Bons cadeaux : mouvement hors caisse Jouanet (maison qui encaisse sur sa propre caisse). Ni ticket ni jour d''exploitation.';
comment on column public.caisse_bons_cadeaux_mouvements.ref_externe is
  'Bons cadeaux : référence du ticket de la caisse de la maison (obligatoire à l''utilisation hors caisse).';
comment on column public.caisse_bons_cadeaux_mouvements.origine_id is
  'Bons cadeaux : pour un recrédit hors caisse, l''utilisation qu''il annule.';

-- ----------------------------------------------------------------------------
-- 2. Fonctions internes
-- ----------------------------------------------------------------------------
-- 2.1 Droit bons cadeaux de l'appelant sur une maison : compte actif et
-- rattaché, module bons_cadeaux coché pour la maison (opt-in : NULL = non),
-- puis consultant, écart personnel, réglage du rôle, défauts du code
-- (moduleConfig.js, defaultPermissions). Même structure que
-- caisse_peut_utiliser (v5).
create or replace function public.bons_cadeaux_peut_utiliser(p_etablissement_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     text := auth.uid()::text;
  v_role    text;
  v_actif   boolean;
  v_etabs   text[];
  v_modules text[];
  v_perso   jsonb;
  v_du_role jsonb;
begin
  if v_uid is null or p_etablissement_id is null then
    return false;
  end if;

  select p.role, p.actif, p.etablissement_ids
    into v_role, v_actif, v_etabs
    from public.profiles p
   where p.id = v_uid;
  if not found or v_actif is false or coalesce(v_role, '') = '' then
    return false;
  end if;
  if not coalesce(p_etablissement_id = any(v_etabs), false) then
    return false;
  end if;

  select e.modules_actifs into v_modules
    from public.etablissements e
   where e.id = p_etablissement_id;
  if not coalesce('bons_cadeaux' = any(v_modules), false) then
    return false;
  end if;

  if v_role = 'consultant' then
    return true;
  end if;

  select pu.perms -> 'bons_cadeaux' into v_perso
    from public.permissions_utilisateurs pu
   where pu.user_id = v_uid;
  if jsonb_typeof(v_perso) = 'boolean' then
    return v_perso::boolean;
  end if;

  select pr.perms -> 'bons_cadeaux' into v_du_role
    from public.permissions pr
   where pr.role_key = v_role;
  if jsonb_typeof(v_du_role) = 'boolean' then
    return v_du_role::boolean;
  end if;

  return v_role = any(array['patron', 'resp_cuisine', 'serveur']);
end;
$$;

comment on function public.bons_cadeaux_peut_utiliser(text) is
  'Bons cadeaux : droit bons_cadeaux de l''appelant sur une maison (compte actif et rattaché, module coché, écart personnel, réglage du rôle, défauts du code). Interne.';

revoke all on function public.bons_cadeaux_peut_utiliser(text) from public, anon, authenticated;

-- 2.2 La maison encaisse hors de la Caisse Jouanet : module bons_cadeaux
-- coché, caisse non cochée. NULL (jamais réglé) vaut « caisse active ».
create or replace function public.bons_cadeaux_hors_caisse(p_etablissement_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select e.modules_actifs is not null
           and 'bons_cadeaux' = any(e.modules_actifs)
           and not ('caisse' = any(e.modules_actifs))
      from public.etablissements e
     where e.id = p_etablissement_id), false);
$$;

comment on function public.bons_cadeaux_hors_caisse(text) is
  'Bons cadeaux : vrai quand la maison a le module bons_cadeaux sans la Caisse Jouanet (modules_actifs). Interne.';

revoke all on function public.bons_cadeaux_hors_caisse(text) from public, anon, authenticated;

-- 2.3 Lecture des bons et du registre : droit caisse OU droit bons cadeaux.
-- Plus large que caisse_tpe_lecteur, qui reste celui des tables du terminal.
create or replace function public.bons_cadeaux_lecteur(p_etablissement_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  return coalesce(public.caisse_peut_utiliser(p_etablissement_id), false)
      or coalesce(public.bons_cadeaux_peut_utiliser(p_etablissement_id), false);
end;
$$;

comment on function public.bons_cadeaux_lecteur(text) is
  'Bons cadeaux : lecture des bons et du registre (droit caisse ou droit bons cadeaux). Appelée par les policies.';

revoke all on function public.bons_cadeaux_lecteur(text) from public, anon, authenticated;
grant execute on function public.bons_cadeaux_lecteur(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Lecture : droit caisse OU droit bons cadeaux
-- ----------------------------------------------------------------------------
drop policy if exists caisse_bons_cadeaux_select on public.caisse_bons_cadeaux;
create policy caisse_bons_cadeaux_select on public.caisse_bons_cadeaux
  for select to authenticated
  using (public.bons_cadeaux_lecteur(etablissement_id));

drop policy if exists caisse_bons_cadeaux_mouvements_select on public.caisse_bons_cadeaux_mouvements;
create policy caisse_bons_cadeaux_mouvements_select on public.caisse_bons_cadeaux_mouvements
  for select to authenticated
  using (public.bons_cadeaux_lecteur(etablissement_id));

-- ----------------------------------------------------------------------------
-- 4. RPC hors caisse (noms neufs : aucune surcharge d'une fonction existante)
-- ----------------------------------------------------------------------------
-- 4.1 Vendre un bon encaissé sur la caisse de la maison. Mêmes contrôles que
-- caisse_bon_cadeau_emettre ; moyen « autre », libellé « Caisse de la
-- maison », sans jour d'exploitation ; référence du ticket facultative.
create or replace function public.bon_cadeau_vendre_hors_caisse(
  p_etablissement_id text,
  p_montant          numeric,
  p_nom              text,
  p_telephone        text,
  p_ref_externe      text default null,
  p_valable_jusqu_au date default null,
  p_message          text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     text := auth.uid()::text;
  v_montant numeric := round(coalesce(p_montant, 0), 2);
  v_nom     text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_tel     text := btrim(regexp_replace(coalesce(p_telephone, ''), '\s+', ' ', 'g'));
  v_ref     text := nullif(btrim(regexp_replace(coalesce(p_ref_externe, ''), '\s+', ' ', 'g')), '');
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  v_aujourd date := (now() at time zone 'Europe/Zurich')::date;
  v_bon     public.caisse_bons_cadeaux%rowtype;
  v_mvt     uuid;
begin
  if not coalesce(public.bons_cadeaux_peut_utiliser(p_etablissement_id), false) then
    raise exception 'caisse: acces refuse' using errcode = '42501';
  end if;
  if not public.bons_cadeaux_hors_caisse(p_etablissement_id) then
    raise exception 'bons: la maison encaisse avec la caisse Jouanet';
  end if;
  if v_montant <= 0 or v_montant > 5000 or v_montant * 20 <> trunc(v_montant * 20) then
    raise exception 'caisse: bon cadeau, montant invalide';
  end if;
  if char_length(v_nom) < 1 or char_length(v_nom) > 80 then
    raise exception 'caisse: bon cadeau, nom invalide';
  end if;
  if v_tel !~ '^\+?[0-9][0-9 ]{5,22}$' or char_length(regexp_replace(v_tel, '[^0-9]', '', 'g')) < 6 then
    raise exception 'caisse: bon cadeau, telephone invalide';
  end if;
  if char_length(coalesce(v_ref, '')) > 40 then
    raise exception 'bons: reference du ticket trop longue';
  end if;
  if char_length(coalesce(v_message, '')) > 160 then
    raise exception 'caisse: bon cadeau, message trop long';
  end if;
  if p_valable_jusqu_au is not null
     and (p_valable_jusqu_au < v_aujourd or p_valable_jusqu_au > (v_aujourd + interval '10 years')::date) then
    raise exception 'caisse: bon cadeau, validite invalide';
  end if;

  insert into public.caisse_bons_cadeaux
    (etablissement_id, code, montant_initial, solde, nom, telephone, message, valable_jusqu_au, emis_par)
  values
    (p_etablissement_id, public.caisse_bon_cadeau_code(), v_montant, v_montant, v_nom, v_tel, v_message,
     p_valable_jusqu_au, v_uid)
  returning * into v_bon;

  insert into public.caisse_bons_cadeaux_mouvements
    (bon_id, etablissement_id, genre, montant, moyen, libelle, externe, ref_externe, par)
  values
    (v_bon.id, p_etablissement_id, 'emission', v_montant, 'autre', 'Caisse de la maison', true, v_ref, v_uid)
  returning id into v_mvt;

  return to_jsonb(v_bon) || jsonb_build_object('mouvement_id', v_mvt, 'externe', true);
end;
$$;

revoke all on function public.bon_cadeau_vendre_hors_caisse(text, numeric, text, text, text, date, text) from public, anon, authenticated;
grant execute on function public.bon_cadeau_vendre_hors_caisse(text, numeric, text, text, text, date, text) to authenticated;

-- 4.2 Utiliser un bon pour un ticket de la caisse de la maison : débit sous
-- verrou, référence du ticket obligatoire. Refus : bon d'une maison où
-- l'appelant n'a pas le droit, maison à caisse Jouanet, bon annulé, épuisé,
-- échu (date de Zurich), montant nul ou au-delà du solde.
create or replace function public.bon_cadeau_utiliser_hors_caisse(
  p_bon_id      uuid,
  p_montant     numeric,
  p_ref_externe text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     text := auth.uid()::text;
  v_etab    text;
  v_montant numeric := round(coalesce(p_montant, 0), 2);
  v_ref     text := nullif(btrim(regexp_replace(coalesce(p_ref_externe, ''), '\s+', ' ', 'g')), '');
  v_aujourd date := (now() at time zone 'Europe/Zurich')::date;
  v_bon     public.caisse_bons_cadeaux%rowtype;
  v_mvt     uuid;
begin
  -- Le droit se lit sur la maison du bon, avant tout verrou et toute réponse
  -- sur l'état du bon.
  select b.etablissement_id into v_etab from public.caisse_bons_cadeaux b where b.id = p_bon_id;
  if not coalesce(public.bons_cadeaux_peut_utiliser(v_etab), false) then
    raise exception 'caisse: acces refuse' using errcode = '42501';
  end if;
  if not public.bons_cadeaux_hors_caisse(v_etab) then
    raise exception 'bons: la maison encaisse avec la caisse Jouanet';
  end if;
  if v_ref is null then
    raise exception 'bons: reference du ticket obligatoire';
  end if;
  if char_length(v_ref) > 40 then
    raise exception 'bons: reference du ticket trop longue';
  end if;

  select * into v_bon from public.caisse_bons_cadeaux where id = p_bon_id for update;
  if not found or v_bon.etablissement_id is distinct from v_etab then
    raise exception 'caisse: bon cadeau introuvable';
  end if;
  if v_bon.statut = 'annule' then
    raise exception 'caisse: bon cadeau annule';
  end if;
  if v_bon.statut = 'epuise' or v_bon.solde <= 0 then
    raise exception 'caisse: bon cadeau epuise';
  end if;
  if v_bon.valable_jusqu_au is not null and v_bon.valable_jusqu_au < v_aujourd then
    raise exception 'caisse: bon cadeau echu';
  end if;
  if v_montant <= 0 or v_montant > v_bon.solde then
    raise exception 'caisse: bon cadeau, solde insuffisant';
  end if;

  update public.caisse_bons_cadeaux
     set solde = solde - v_montant,
         statut = case when solde - v_montant = 0 then 'epuise' else statut end
   where id = v_bon.id
  returning * into v_bon;

  insert into public.caisse_bons_cadeaux_mouvements
    (bon_id, etablissement_id, genre, montant, externe, ref_externe, par)
  values
    (v_bon.id, v_bon.etablissement_id, 'utilisation', v_montant, true, v_ref, v_uid)
  returning id into v_mvt;

  return to_jsonb(v_bon) || jsonb_build_object('mouvement_id', v_mvt, 'montant', v_montant);
end;
$$;

revoke all on function public.bon_cadeau_utiliser_hors_caisse(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.bon_cadeau_utiliser_hors_caisse(uuid, numeric, text) to authenticated;

-- 4.3 Annuler une utilisation hors caisse (erreur de montant, ticket de la
-- maison annulé) : consultant et patron, motif de 3 à 300 caractères, une
-- fois par utilisation. Le bon retrouve le montant ; épuisé, il redevient
-- actif. Permis même si la maison est passée depuis à la Caisse Jouanet :
-- c'est une correction.
create or replace function public.bon_cadeau_annuler_utilisation(
  p_mouvement_id uuid,
  p_motif        text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   text := auth.uid()::text;
  v_role  text;
  v_motif text := btrim(coalesce(p_motif, ''));
  v_util  public.caisse_bons_cadeaux_mouvements%rowtype;
  v_bon   public.caisse_bons_cadeaux%rowtype;
  v_mvt   uuid;
begin
  select * into v_util from public.caisse_bons_cadeaux_mouvements m where m.id = p_mouvement_id;
  v_role := public.caisse_role_actif(v_util.etablissement_id);
  if v_role is null or not (v_role = any(array['consultant', 'patron'])) then
    raise exception 'caisse: acces refuse' using errcode = '42501';
  end if;
  if v_util.genre <> 'utilisation' or not v_util.externe or v_util.ticket_id is not null then
    raise exception 'bons: seule une utilisation hors caisse s''annule ici';
  end if;
  if char_length(v_motif) < 3 or char_length(v_motif) > 300 then
    raise exception 'caisse: motif invalide (3 a 300 caracteres)';
  end if;

  select * into v_bon from public.caisse_bons_cadeaux where id = v_util.bon_id for update;
  if not found or v_bon.etablissement_id is distinct from v_util.etablissement_id then
    raise exception 'caisse: bon cadeau introuvable';
  end if;
  if v_bon.statut = 'annule' then
    raise exception 'caisse: bon cadeau annule';
  end if;
  if exists (select 1 from public.caisse_bons_cadeaux_mouvements m where m.origine_id = v_util.id) then
    raise exception 'bons: utilisation deja annulee';
  end if;

  update public.caisse_bons_cadeaux
     set solde = solde + v_util.montant,
         statut = case when statut = 'epuise' then 'actif' else statut end
   where id = v_bon.id
  returning * into v_bon;

  insert into public.caisse_bons_cadeaux_mouvements
    (bon_id, etablissement_id, genre, montant, externe, ref_externe, origine_id, detail, par)
  values
    (v_bon.id, v_bon.etablissement_id, 'recredit', v_util.montant, true, v_util.ref_externe, v_util.id, v_motif, v_uid)
  returning id into v_mvt;

  return to_jsonb(v_bon) || jsonb_build_object('mouvement_id', v_mvt, 'montant', v_util.montant);
end;
$$;

revoke all on function public.bon_cadeau_annuler_utilisation(uuid, text) from public, anon, authenticated;
grant execute on function public.bon_cadeau_annuler_utilisation(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. caisse_bon_cadeau_annuler, reprise : un bon vendu hors caisse se
-- rembourse sur la caisse de la maison, hors clôture
-- ----------------------------------------------------------------------------
-- Même signature, mêmes contrôles. Seul ajout : si la vente du bon est hors
-- caisse, le rendu s'inscrit hors caisse (moyen autre, « Caisse de la
-- maison », sans jour d'exploitation), sans prendre le verrou de la chaîne.
-- Pour un bon vendu à la caisse, le corps est celui du 20261119.
create or replace function public.caisse_bon_cadeau_annuler(
  p_bon_id  uuid,
  p_motif   text,
  p_moyen   text default null,
  p_libelle text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     text := auth.uid()::text;
  v_role    text;
  v_bon     public.caisse_bons_cadeaux%rowtype;
  v_vente   public.caisse_bons_cadeaux_mouvements%rowtype;
  v_motif   text := btrim(coalesce(p_motif, ''));
  v_moyen   text;
  v_libelle text;
  v_jour    date;
begin
  select * into v_bon from public.caisse_bons_cadeaux where id = p_bon_id for update;
  if not found then
    raise exception 'caisse: bon cadeau introuvable';
  end if;
  v_role := public.caisse_role_actif(v_bon.etablissement_id);
  if v_role is null or not (v_role = any(array['consultant', 'patron'])) then
    raise exception 'caisse: acces refuse' using errcode = '42501';
  end if;
  if char_length(v_motif) < 3 or char_length(v_motif) > 300 then
    raise exception 'caisse: motif invalide (3 a 300 caracteres)';
  end if;
  if v_bon.statut = 'annule' then
    raise exception 'caisse: bon cadeau deja annule';
  end if;
  if v_bon.solde <> v_bon.montant_initial
     or exists (select 1 from public.caisse_bons_cadeaux_mouvements m
                 where m.bon_id = v_bon.id and m.genre = 'utilisation') then
    raise exception 'caisse: bon cadeau deja utilise, il ne s''annule plus';
  end if;

  select * into v_vente from public.caisse_bons_cadeaux_mouvements m
   where m.bon_id = v_bon.id and m.genre = 'emission' order by m.created_at limit 1;

  -- Bon vendu hors caisse : rendu sur la caisse de la maison, hors clôture.
  if coalesce(v_vente.externe, false) then
    update public.caisse_bons_cadeaux
       set statut = 'annule', solde = 0, annule_par = v_uid, annule_at = now(), annule_motif = v_motif
     where id = v_bon.id
    returning * into v_bon;

    insert into public.caisse_bons_cadeaux_mouvements
      (bon_id, etablissement_id, genre, montant, moyen, libelle, detail, externe, par)
    values
      (v_bon.id, v_bon.etablissement_id, 'annulation', v_bon.montant_initial, 'autre', 'Caisse de la maison',
       v_motif, true, v_uid);

    return to_jsonb(v_bon);
  end if;

  v_moyen := coalesce(p_moyen, v_vente.moyen, 'especes');
  v_libelle := case when p_moyen is null then v_vente.libelle else nullif(btrim(coalesce(p_libelle, '')), '') end;
  if v_moyen not in ('especes', 'carte', 'autre') then
    raise exception 'caisse: moyen de paiement inconnu';
  end if;
  if char_length(coalesce(v_libelle, '')) > 40 then
    raise exception 'caisse: nom du moyen de paiement trop long';
  end if;

  v_jour := public.caisse_bon_cadeau_jour(v_bon.etablissement_id);

  update public.caisse_bons_cadeaux
     set statut = 'annule', solde = 0, annule_par = v_uid, annule_at = now(), annule_motif = v_motif
   where id = v_bon.id
  returning * into v_bon;

  insert into public.caisse_bons_cadeaux_mouvements
    (bon_id, etablissement_id, genre, montant, moyen, libelle, jour_exploitation, detail, par)
  values
    (v_bon.id, v_bon.etablissement_id, 'annulation', v_bon.montant_initial, v_moyen, v_libelle, v_jour, v_motif, v_uid);

  return to_jsonb(v_bon);
end;
$$;

revoke all on function public.caisse_bon_cadeau_annuler(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.caisse_bon_cadeau_annuler(uuid, text, text, text) to authenticated;
