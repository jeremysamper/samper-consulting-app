-- ═══════════════════════════════════════════════════════════════════════════
-- Fiche d'un établissement : coordonnées, identité légale, heures par semaine
-- et notes internes, saisies une seule fois (Réglages > Comptes > Établissement).
--
-- Avant : l'adresse se saisissait à trois endroits (fiche, caisse, facturation
-- des groupes), la raison sociale et le numéro de TVA à deux. Seul le
-- consultant pouvait corriger une adresse. Les heures par semaine n'avaient
-- aucun écran. Les notes « pour vous seul » étaient lisibles par toute l'équipe.
--
-- 1. etablissement_notes : les notes, hors de portée de l'API. Un déclencheur y
--    range ce qu'une version ancienne de l'app écrirait encore dans
--    etablissements.notes, qui reste vide.
-- 2. L'identité légale garde sa table, facturation_reglages (l'IBAN n'est donc
--    pas lisible par l'équipe). La caisse en garde la copie qu'elle imprime,
--    caisse_reglages.config.legal : un champ rempli dans la fiche l'emporte
--    toujours sur la copie.
-- 3. etablissement_fiche_lire et etablissement_fiche_enregistrer : consultant,
--    et patron rattaché à un établissement ouvert. Le patron ne change ni le
--    nom, ni le type, ni la couleur, ni les modules, ni les notes.
--
-- Rien n'est retiré : la version de l'app en ligne avant celle-ci continue.
-- Aucune donnée réécrite à la pose, sauf les notes déplacées (aucune au
-- 26.12.2026). À appliquer AVANT le front. Idempotente.
-- Retour arrière : 20261226b_fiche_etablissement.rollback.sql.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Notes internes ───────────────────────────────────────────────────────
create table if not exists public.etablissement_notes (
  etablissement_id text primary key references public.etablissements(id) on delete cascade,
  notes            text not null,
  updated_at       timestamptz not null default now()
);
comment on table public.etablissement_notes is
  'Notes internes du consultant sur un établissement. Lues et écrites par etablissement_fiche_lire et etablissement_fiche_enregistrer seulement.';
-- Ni politique ni droit : seules les fonctions ci-dessous y accèdent.
alter table public.etablissement_notes enable row level security;
revoke all on table public.etablissement_notes from public, anon, authenticated;

create or replace function public.etablissement_notes_a_part()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  insert into public.etablissement_notes as n (etablissement_id, notes)
  values (new.id, btrim(new.notes))
  on conflict (etablissement_id) do update set notes = excluded.notes, updated_at = now();
  update public.etablissements set notes = null where id = new.id;
  return null;
end;
$function$;
revoke all on function public.etablissement_notes_a_part() from public, anon, authenticated;

-- Après l'écriture : la clé étrangère attend la ligne de l'établissement.
drop trigger if exists trg_etablissements_notes_a_part on public.etablissements;
create trigger trg_etablissements_notes_a_part
  after insert or update of notes on public.etablissements
  for each row when (nullif(btrim(new.notes), '') is not null)
  execute function public.etablissement_notes_a_part();

-- Les notes déjà écrites passent par le déclencheur.
update public.etablissements set notes = notes where nullif(btrim(notes), '') is not null;

-- ── 2. La copie que la caisse imprime ───────────────────────────────────────
-- p_legal, où chaque champ rempli dans la fiche remplace celui de la copie.
create or replace function public.identite_legale(p_etab text, p_legal jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select case when jsonb_typeof(p_legal) = 'object' then p_legal else '{}'::jsonb end
      || coalesce((
           select jsonb_strip_nulls(jsonb_build_object(
                    'raison_sociale', nullif(btrim(f.raison_sociale), ''),
                    'adresse',        nullif(btrim(concat_ws(' ', btrim(f.rue), btrim(f.numero))), ''),
                    'localite',       nullif(btrim(concat_ws(' ', btrim(f.npa), btrim(f.localite))), ''),
                    'numero_tva',     nullif(btrim(f.numero_tva), '')))
             from public.facturation_reglages f
            where f.etablissement_id = p_etab), '{}'::jsonb);
$function$;
revoke all on function public.identite_legale(text, jsonb) from public, anon, authenticated;

-- Un poste resté ouvert renvoie toute sa configuration : sans cette garde, il
-- remettrait les anciennes coordonnées en changeant un autre réglage.
create or replace function public.caisse_reglages_identite()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_legal jsonb;
begin
  if jsonb_typeof(new.config) = 'object' then
    v_legal := public.identite_legale(new.etablissement_id, new.config -> 'legal');
    if v_legal <> '{}'::jsonb then
      new.config := jsonb_set(new.config, '{legal}', v_legal, true);
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.caisse_reglages_identite() from public, anon, authenticated;

drop trigger if exists trg_caisse_reglages_identite on public.caisse_reglages;
create trigger trg_caisse_reglages_identite
  before insert or update on public.caisse_reglages
  for each row execute function public.caisse_reglages_identite();

-- ── 3. Lire et enregistrer la fiche ─────────────────────────────────────────
-- Le rôle de l'appelant s'il a la fiche en main, sinon un refus. Même périmètre
-- que la politique etabs_update pour le consultant.
create or replace function public.etablissement_fiche_role(p_etab text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_role text := public.current_user_role();
begin
  if (v_role = 'consultant' and exists (select 1 from public.etablissements e where e.id = p_etab))
     or (v_role = 'patron' and public.user_can_access_etab(p_etab)) then
    return v_role;
  end if;
  raise exception 'DROIT_REFUSE' using errcode = '42501';
end;
$function$;
revoke all on function public.etablissement_fiche_role(text) from public, anon, authenticated;

-- Un texte de la fiche, sans espaces autour, null s'il est vide.
create or replace function public.etablissement_fiche_texte(p_fiche jsonb, p_cle text, p_max integer)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $function$
declare
  v text := nullif(btrim(p_fiche ->> p_cle), '');
begin
  if coalesce(jsonb_typeof(p_fiche -> p_cle), 'null') not in ('string', 'null') or char_length(v) > p_max then
    raise exception 'CHAMP_REFUSE' using errcode = '22023', detail = p_cle;
  end if;
  return v;
end;
$function$;
revoke all on function public.etablissement_fiche_texte(jsonb, text, integer) from public, anon, authenticated;

create or replace function public.etablissement_fiche_lire(p_etab text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_role  text := public.etablissement_fiche_role(p_etab);
  v_f     public.facturation_reglages;
  v_legal jsonb;
  v_ici   boolean;
begin
  select * into v_f from public.facturation_reglages f where f.etablissement_id = p_etab;
  select case when jsonb_typeof(c.config -> 'legal') = 'object' then c.config -> 'legal' end
    into v_legal
    from public.caisse_reglages c where c.etablissement_id = p_etab;
  v_ici := nullif(btrim(concat_ws(' ', v_f.rue, v_f.numero, v_f.npa, v_f.localite)), '') is not null;
  return jsonb_build_object(
    'raison_sociale', coalesce(nullif(btrim(v_f.raison_sociale), ''), nullif(btrim(v_legal ->> 'raison_sociale'), '')),
    'numero_tva',     coalesce(nullif(btrim(v_f.numero_tva), ''), nullif(btrim(v_legal ->> 'numero_tva'), '')),
    'iban',           nullif(btrim(v_f.iban), ''),
    'rue', v_f.rue, 'numero', v_f.numero, 'npa', v_f.npa, 'localite', v_f.localite,
    'pays', coalesce(v_f.pays, 'CH'),
    -- Adresse saisie autrefois dans la caisse seule, en texte libre.
    'adresse_caisse', case when not v_ici then nullif(concat_ws(', ',
                        nullif(btrim(v_legal ->> 'adresse'), ''), nullif(btrim(v_legal ->> 'localite'), '')), '') end,
    'notes', case when v_role = 'consultant' then (select n.notes from public.etablissement_notes n where n.etablissement_id = p_etab) end
  );
end;
$function$;
revoke all on function public.etablissement_fiche_lire(text) from public, anon;
grant execute on function public.etablissement_fiche_lire(text) to authenticated;

-- Une clé absente de p_fiche ne change rien. Rend la ligne de l'établissement et
-- la fiche relue.
create or replace function public.etablissement_fiche_enregistrer(p_etab text, p_fiche jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  c_communes   constant text[] := array['adresse', 'tel', 'email', 'heures_semaine', 'raison_sociale', 'rue', 'numero', 'npa', 'localite', 'pays', 'iban', 'numero_tva'];
  c_consultant constant text[] := array['nom', 'type', 'couleur', 'modules_actifs', 'notes'];
  c_identite   constant text[] := array['tel', 'email', 'raison_sociale', 'rue', 'numero', 'npa', 'localite', 'pays', 'iban', 'numero_tva'];
  v_role    text := public.etablissement_fiche_role(p_etab);
  v_ligne   public.etablissements;
  v_nom     text;
  v_heures  numeric;
  v_pays    text;
  v_iban    text;
  v_notes   text;
  v_modules text[];
  v_vides   text[];
begin
  if jsonb_typeof(p_fiche) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_fiche) k where k <> all (c_communes || c_consultant)) then
    raise exception 'CHAMP_REFUSE' using errcode = '22023';
  end if;
  if v_role <> 'consultant' and p_fiche ?| c_consultant then
    raise exception 'DROIT_REFUSE' using errcode = '42501';
  end if;

  v_nom   := public.etablissement_fiche_texte(p_fiche, 'nom', 120);
  v_pays  := coalesce(upper(public.etablissement_fiche_texte(p_fiche, 'pays', 2)), 'CH');
  v_iban  := nullif(upper(regexp_replace(coalesce(public.etablissement_fiche_texte(p_fiche, 'iban', 40), ''), '\s', '', 'g')), '');
  v_notes := public.etablissement_fiche_texte(p_fiche, 'notes', 4000);
  if p_fiche ? 'nom' and v_nom is null then
    raise exception 'CHAMP_REFUSE' using errcode = '22023', detail = 'nom';
  end if;
  if v_pays !~ '^[A-Z]{2}$' then
    raise exception 'CHAMP_REFUSE' using errcode = '22023', detail = 'pays';
  end if;
  if v_iban !~ '^(CH|LI)[0-9]{2}[0-9A-Z]{17}$' then
    raise exception 'CHAMP_REFUSE' using errcode = '22023', detail = 'iban';
  end if;
  -- CCNT art. 15 : 42 h, 43,5 h en entreprise saisonnière, 45 h en petite entreprise.
  if p_fiche ? 'heures_semaine' then
    if jsonb_typeof(p_fiche -> 'heures_semaine') = 'number' then
      v_heures := (p_fiche ->> 'heures_semaine')::numeric;
    end if;
    if v_heures is null or v_heures not in (42, 43.5, 45) then
      raise exception 'CHAMP_REFUSE' using errcode = '22023', detail = 'heures_semaine';
    end if;
  end if;
  if coalesce(jsonb_typeof(p_fiche -> 'modules_actifs'), 'null') = 'array' then
    select coalesce(array_agg(m.v order by m.rang), '{}') into v_modules
      from jsonb_array_elements_text(p_fiche -> 'modules_actifs') with ordinality as m(v, rang);
  elsif coalesce(jsonb_typeof(p_fiche -> 'modules_actifs'), 'null') <> 'null' then
    raise exception 'CHAMP_REFUSE' using errcode = '22023', detail = 'modules_actifs';
  end if;

  update public.etablissements e set
    nom     = case when p_fiche ? 'nom' then v_nom else e.nom end,
    type    = case when p_fiche ? 'type' then public.etablissement_fiche_texte(p_fiche, 'type', 60) else e.type end,
    couleur = case when p_fiche ? 'couleur' then public.etablissement_fiche_texte(p_fiche, 'couleur', 20) else e.couleur end,
    modules_actifs = case when p_fiche ? 'modules_actifs' then v_modules else e.modules_actifs end,
    adresse = case when p_fiche ? 'adresse' then public.etablissement_fiche_texte(p_fiche, 'adresse', 200) else e.adresse end,
    tel     = case when p_fiche ? 'tel' then public.etablissement_fiche_texte(p_fiche, 'tel', 40) else e.tel end,
    email   = case when p_fiche ? 'email' then public.etablissement_fiche_texte(p_fiche, 'email', 160) else e.email end,
    ccnt_heures_semaine = case when p_fiche ? 'heures_semaine' then v_heures else e.ccnt_heures_semaine end
  where e.id = p_etab
  returning * into v_ligne;

  if p_fiche ?| c_identite then
    -- Téléphone et e-mail : ceux de l'établissement, imprimés aussi sur les
    -- devis et les factures des groupes.
    insert into public.facturation_reglages as f
      (etablissement_id, telephone, email, raison_sociale, rue, numero, npa, localite, pays, iban, numero_tva)
    values (p_etab, v_ligne.tel, v_ligne.email,
      public.etablissement_fiche_texte(p_fiche, 'raison_sociale', 120),
      public.etablissement_fiche_texte(p_fiche, 'rue', 70),
      public.etablissement_fiche_texte(p_fiche, 'numero', 16),
      public.etablissement_fiche_texte(p_fiche, 'npa', 16),
      public.etablissement_fiche_texte(p_fiche, 'localite', 35),
      v_pays, v_iban,
      public.etablissement_fiche_texte(p_fiche, 'numero_tva', 24))
    on conflict (etablissement_id) do update set
      telephone      = case when p_fiche ? 'tel' then excluded.telephone else f.telephone end,
      email          = case when p_fiche ? 'email' then excluded.email else f.email end,
      raison_sociale = case when p_fiche ? 'raison_sociale' then excluded.raison_sociale else f.raison_sociale end,
      rue            = case when p_fiche ? 'rue' then excluded.rue else f.rue end,
      numero         = case when p_fiche ? 'numero' then excluded.numero else f.numero end,
      npa            = case when p_fiche ? 'npa' then excluded.npa else f.npa end,
      localite       = case when p_fiche ? 'localite' then excluded.localite else f.localite end,
      pays           = case when p_fiche ? 'pays' then excluded.pays else f.pays end,
      iban           = case when p_fiche ? 'iban' then excluded.iban else f.iban end,
      numero_tva     = case when p_fiche ? 'numero_tva' then excluded.numero_tva else f.numero_tva end;

    -- La copie de la caisse : un champ vidé ici s'y vide aussi, un champ rempli
    -- y est posé par trg_caisse_reglages_identite.
    select array_agg(x.cle) into v_vides
      from (values ('raison_sociale', array['raison_sociale']), ('numero_tva', array['numero_tva']),
                   ('adresse', array['rue', 'numero']), ('localite', array['npa', 'localite'])) as x(cle, champs)
     where p_fiche ?& x.champs
       and not exists (select 1 from unnest(x.champs) c where nullif(btrim(p_fiche ->> c), '') is not null);
    v_vides := coalesce(v_vides, '{}');
    if public.identite_legale(p_etab, null) <> '{}'::jsonb
       or exists (select 1 from public.caisse_reglages c where c.etablissement_id = p_etab) then
      insert into public.caisse_reglages as c (etablissement_id, config)
      values (p_etab, '{}'::jsonb)
      on conflict (etablissement_id) do update
        set config = case when jsonb_typeof(c.config -> 'legal') = 'object'
                          then jsonb_set(c.config, '{legal}', (c.config -> 'legal') - v_vides) else c.config end
        where public.identite_legale(p_etab, case when jsonb_typeof(c.config -> 'legal') = 'object' then (c.config -> 'legal') - v_vides end)
              is distinct from coalesce(c.config -> 'legal', '{}'::jsonb);
    end if;
  end if;

  if p_fiche ? 'notes' then
    if v_notes is null then
      delete from public.etablissement_notes n where n.etablissement_id = p_etab;
    else
      insert into public.etablissement_notes as n (etablissement_id, notes) values (p_etab, v_notes)
      on conflict (etablissement_id) do update set notes = excluded.notes, updated_at = now();
    end if;
  end if;

  return jsonb_build_object('etablissement', to_jsonb(v_ligne), 'fiche', public.etablissement_fiche_lire(p_etab));
end;
$function$;
revoke all on function public.etablissement_fiche_enregistrer(text, jsonb) from public, anon;
grant execute on function public.etablissement_fiche_enregistrer(text, jsonb) to authenticated;
