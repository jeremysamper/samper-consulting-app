-- Refonte Hôtel, lot 1, H11b : interventions de ménage et leur circuit
-- (dossier du 04.12.2026, sections 8.3, 16.1 et 18).
--
-- Expand seul, idempotent. Lu par le nouveau front seulement ; l'ancien front
-- garde son écriture de chambres.statut_menage, reportée ici.
--
-- 1. interventions : une ligne par geste de ménage prévu sur une chambre un
--    jour donné (type fixe, jamais changé en route), avec son avancement.
--    Clé d'unicité `cle` : les automatisations (H11c) écrivent
--    « chambre:jour:type » et ne créent jamais deux fois la même ligne.
-- 2. interventions_journal : chaque création et chaque changement de statut,
--    écrit par déclencheur (personne n'écrit le journal à la main).
-- 3. interventions_gestes + RPC intervention_geste : le circuit
--    a_faire -> en_cours -> (pause <-> en_cours) -> a_controler | conforme,
--    a_controler -> conforme, a_controler -> a_faire (reprise, compteur + 1),
--    tout état ouvert -> annulee (motif). Compare-and-set sur l'état attendu :
--    deux personnes qui touchent « Commencer » ensemble, une seule réussit.
--    Idempotente par la clé posée par l'appareil (geste rejoué hors ligne).
-- 4. Statut de ménage de la chambre dérivé des interventions du jour
--    (hotel_menage_derive), et dans l'autre sens, une écriture directe de
--    l'ancien front reportée sur l'intervention ouverte du jour. Les drapeaux
--    de transaction app.hotel_derive et app.intervention_geste coupent la
--    boucle ; aucun client ne peut les poser (pas d'accès SQL direct).

-- ── 1. Interventions ───────────────────────────────────────────────────────
create table if not exists public.interventions (
  id uuid primary key default gen_random_uuid(),
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  chambre_id uuid not null references public.chambres(id) on delete cascade,
  sejour_id uuid references public.sejours(id) on delete set null,
  jour date not null,
  type text not null check (type in ('recouche', 'depart', 'preparation_arrivee', 'a_blanc',
                                     'couverture', 'linge', 'minibar', 'supplementaire')),
  statut text not null default 'a_faire'
    check (statut in ('a_faire', 'en_cours', 'pause', 'a_controler', 'conforme', 'annulee')),
  priorite text not null default 'normale' check (priorite in ('normale', 'haute')),
  assignee text,
  controle_requis boolean not null default false,
  duree_prevue_min integer check (duree_prevue_min is null or duree_prevue_min between 1 and 600),
  debut_at timestamptz,
  fin_at timestamptz,
  pause_depuis timestamptz,
  pause_cumulee_s integer not null default 0 check (pause_cumulee_s >= 0),
  reprises integer not null default 0 check (reprises >= 0),
  origine text not null default 'manuel'
    check (origine in ('manuel', 'depart', 'recouche', 'arrivee', 'demande', 'statut_direct')),
  origine_id uuid,
  consignes text check (consignes is null or char_length(consignes) <= 1000),
  motif text check (motif is null or char_length(motif) <= 500),
  cle text not null default gen_random_uuid()::text,
  statut_par text,
  statut_at timestamptz not null default now(),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_interventions_cle unique (cle)
);

create index if not exists idx_interventions_etab_jour on public.interventions (etablissement_id, jour);
create index if not exists idx_interventions_chambre_jour on public.interventions (chambre_id, jour);
create index if not exists idx_interventions_sejour on public.interventions (sejour_id) where sejour_id is not null;
create index if not exists idx_interventions_assignee on public.interventions (assignee) where assignee is not null;
create index if not exists idx_interventions_ouvertes on public.interventions (etablissement_id)
  where statut in ('a_faire', 'en_cours', 'pause', 'a_controler');

drop trigger if exists trg_interventions_updated_at on public.interventions;
create trigger trg_interventions_updated_at
  before update on public.interventions
  for each row execute function public.set_updated_at();

-- Garde : cohérence de l'établissement, colonnes fixes, circuit réservé à la
-- RPC. Sans session (pg_cron, migration), rien n'est refusé ici.
create or replace function public.interventions_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
  v_geste boolean := coalesce(current_setting('app.intervention_geste', true), '') = '1';
  v_etab text;
begin
  if tg_op = 'INSERT' then
    select c.etablissement_id into v_etab from public.chambres c where c.id = new.chambre_id;
    if v_etab is distinct from new.etablissement_id then
      raise exception 'INTERVENTION_ETABLISSEMENT: la chambre n''appartient pas à cet établissement'
        using errcode = '23514';
    end if;
    if new.sejour_id is not null and not exists (
      select 1 from public.sejours s where s.id = new.sejour_id and s.etablissement_id = new.etablissement_id
    ) then
      raise exception 'INTERVENTION_ETABLISSEMENT: le séjour n''appartient pas à cet établissement'
        using errcode = '23514';
    end if;
    if v_uid is not null then
      new.created_by := v_uid;
      if not v_geste then
        new.statut := 'a_faire';
        new.debut_at := null;
        new.fin_at := null;
        new.pause_depuis := null;
        new.pause_cumulee_s := 0;
        new.reprises := 0;
        new.statut_par := v_uid;
        new.statut_at := now();
      end if;
    end if;
    return new;
  end if;

  if new.etablissement_id <> old.etablissement_id
     or new.chambre_id <> old.chambre_id
     or new.type <> old.type
     or new.jour <> old.jour
     or new.cle <> old.cle
     or new.origine <> old.origine
     or new.origine_id is distinct from old.origine_id
     or new.created_by is distinct from old.created_by
     or new.created_at <> old.created_at then
    raise exception 'INTERVENTION_FIXE: la chambre, le jour, le type et l''origine d''une intervention ne changent pas'
      using errcode = '23514';
  end if;
  if new.sejour_id is distinct from old.sejour_id and new.sejour_id is not null and not exists (
    select 1 from public.sejours s where s.id = new.sejour_id and s.etablissement_id = new.etablissement_id
  ) then
    raise exception 'INTERVENTION_ETABLISSEMENT: le séjour n''appartient pas à cet établissement'
      using errcode = '23514';
  end if;
  if v_uid is null or v_geste then
    return new;
  end if;
  if new.statut <> old.statut
     or new.debut_at is distinct from old.debut_at
     or new.fin_at is distinct from old.fin_at
     or new.pause_depuis is distinct from old.pause_depuis
     or new.pause_cumulee_s <> old.pause_cumulee_s
     or new.reprises <> old.reprises
     or new.statut_par is distinct from old.statut_par
     or new.statut_at <> old.statut_at then
    raise exception 'INTERVENTION_CIRCUIT: l''avancement d''une intervention passe par ses gestes (Commencer, Terminer, Valider)'
      using errcode = '42501';
  end if;
  -- Une intervention terminée ou annulée garde son contrôle : le poser après
  -- coup ferait dériver la chambre en « inspectée » sans le geste Valider,
  -- réservé au droit d'inspection.
  if new.controle_requis <> old.controle_requis and old.statut in ('a_controler', 'conforme', 'annulee') then
    raise exception 'INTERVENTION_CLOSE: le contrôle d''une intervention terminée ou annulée ne change plus'
      using errcode = '42501';
  end if;
  if (new.assignee is distinct from old.assignee
      or new.priorite <> old.priorite
      or new.controle_requis <> old.controle_requis
      or new.duree_prevue_min is distinct from old.duree_prevue_min
      or new.consignes is distinct from old.consignes
      or new.motif is distinct from old.motif
      or new.sejour_id is distinct from old.sejour_id)
     and not (public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste'])
              or public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante', 'receptionniste'])) then
    raise exception 'INTERVENTION_REPARTITION: répartir et régler les interventions demande la gouvernance des étages'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.interventions_garde() from public, anon, authenticated;

drop trigger if exists trg_interventions_garde on public.interventions;
create trigger trg_interventions_garde
  before insert or update on public.interventions
  for each row execute function public.interventions_garde();

alter table public.interventions enable row level security;

drop policy if exists interventions_select on public.interventions;
create policy interventions_select on public.interventions
  for select to authenticated
  using (public.user_can_access_etab(etablissement_id));

-- Créer une intervention à la main : réception et gouvernance des étages.
drop policy if exists interventions_insert on public.interventions;
create policy interventions_insert on public.interventions
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and ((select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']))
      or (select public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante', 'receptionniste'])))
  );

-- Mettre à jour : mêmes personnes que pour le statut d'une chambre
-- (policy chambres_update) ; la garde ci-dessus répartit les colonnes.
drop policy if exists interventions_update on public.interventions;
create policy interventions_update on public.interventions
  for update to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and ((select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']))
      or (select public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante', 'femme_de_chambre', 'receptionniste'])))
  )
  with check (
    public.user_can_access_etab(etablissement_id)
    and ((select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']))
      or (select public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante', 'femme_de_chambre', 'receptionniste'])))
  );

-- Pas de suppression : une intervention s'annule (motif, journal).
revoke all on public.interventions from anon, authenticated;
grant select, insert, update on public.interventions to authenticated;

-- ── 2. Journal ─────────────────────────────────────────────────────────────
create table if not exists public.interventions_journal (
  id bigint generated always as identity primary key,
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  chambre_id uuid not null references public.chambres(id) on delete cascade,
  action text not null,
  ancien text,
  nouveau text not null,
  par text,
  at timestamptz not null default now(),
  geste_at timestamptz,
  motif text
);
create index if not exists idx_interventions_journal_etab on public.interventions_journal (etablissement_id, at desc);
create index if not exists idx_interventions_journal_intervention on public.interventions_journal (intervention_id);
create index if not exists idx_interventions_journal_chambre on public.interventions_journal (chambre_id, at desc);

alter table public.interventions_journal enable row level security;
drop policy if exists interventions_journal_select on public.interventions_journal;
create policy interventions_journal_select on public.interventions_journal
  for select to authenticated
  using (public.user_can_access_etab(etablissement_id));
revoke all on public.interventions_journal from anon, authenticated;
grant select on public.interventions_journal to authenticated;

create or replace function public.interventions_journaliser()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text := nullif(current_setting('app.intervention_action', true), '');
  v_geste_at text := nullif(current_setting('app.intervention_geste_at', true), '');
begin
  if tg_op = 'UPDATE' and new.statut is not distinct from old.statut and new.reprises = old.reprises then
    return null;
  end if;
  insert into public.interventions_journal
    (etablissement_id, intervention_id, chambre_id, action, ancien, nouveau, par, geste_at, motif)
  values (
    new.etablissement_id, new.id, new.chambre_id,
    coalesce(v_action, case when tg_op = 'INSERT' then 'creation' else 'statut' end),
    case when tg_op = 'UPDATE' then old.statut end,
    new.statut,
    (select auth.uid())::text,
    v_geste_at::timestamptz,
    case when tg_op = 'UPDATE' and new.motif is distinct from old.motif then new.motif end
  );
  return null;
end;
$$;

revoke all on function public.interventions_journaliser() from public, anon, authenticated;

drop trigger if exists trg_interventions_journal on public.interventions;
create trigger trg_interventions_journal
  after insert or update of statut, reprises on public.interventions
  for each row execute function public.interventions_journaliser();

-- ── 3. Gestes et RPC ───────────────────────────────────────────────────────
create table if not exists public.interventions_gestes (
  cle uuid primary key,
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  intervention_id uuid not null references public.interventions(id) on delete cascade,
  action text not null,
  geste_at timestamptz not null,
  resultat text not null check (resultat in ('applique', 'conflit')),
  par text,
  recu_at timestamptz not null default now()
);
create index if not exists idx_interventions_gestes_etab on public.interventions_gestes (etablissement_id);
create index if not exists idx_interventions_gestes_intervention on public.interventions_gestes (intervention_id);

alter table public.interventions_gestes enable row level security;
drop policy if exists interventions_gestes_select on public.interventions_gestes;
create policy interventions_gestes_select on public.interventions_gestes
  for select to authenticated
  using (public.user_can_access_etab(etablissement_id));
drop policy if exists interventions_gestes_insert on public.interventions_gestes;
create policy interventions_gestes_insert on public.interventions_gestes
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and par = (select auth.uid())::text
    and exists (select 1 from public.interventions i
                where i.id = intervention_id and i.etablissement_id = interventions_gestes.etablissement_id)
    and ((select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste']))
      or (select public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante', 'femme_de_chambre', 'receptionniste'])))
  );
revoke all on public.interventions_gestes from anon, authenticated;
grant select, insert on public.interventions_gestes to authenticated;

-- Rend { resultat: 'applique' | 'deja_recu' | 'conflit', statut, par }.
-- 'conflit' : l'intervention n'était plus dans l'état attendu (statut et
-- auteur du dernier changement rendus, pour « déjà commencée par Ana »).
create or replace function public.intervention_geste(
  p_cle uuid,
  p_intervention_id uuid,
  p_action text,
  p_etat_attendu text default null,
  p_motif text default null,
  p_geste_at timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
  v_at timestamptz;
  v_i public.interventions%rowtype;
  v_sources text[];
  v_cible text;
  v_motif text := nullif(btrim(coalesce(p_motif, '')), '');
  v_pause_s integer := 0;
begin
  if v_uid is null then
    raise exception 'ETAGES_RESERVE: connexion requise' using errcode = '42501';
  end if;
  if p_cle is null or p_intervention_id is null then
    raise exception 'GESTE_INCOMPLET: clé et intervention requises' using errcode = '22023';
  end if;
  v_sources := case p_action
    when 'commencer' then array['a_faire']
    when 'pause' then array['en_cours']
    when 'reprendre' then array['pause']
    when 'terminer' then array['en_cours', 'pause']
    when 'valider' then array['a_controler']
    when 'refuser' then array['a_controler']
    when 'annuler' then array['a_faire', 'en_cours', 'pause', 'a_controler']
  end;
  if v_sources is null then
    raise exception 'GESTE_INCONNU: geste d''intervention inconnu' using errcode = '22023';
  end if;
  if p_action in ('refuser', 'annuler') and v_motif is null then
    raise exception 'MOTIF_REQUIS: un motif est demandé pour reprendre ou annuler' using errcode = '22023';
  end if;
  if char_length(coalesce(v_motif, '')) > 500 then
    raise exception 'MOTIF_TROP_LONG: 500 caractères au plus' using errcode = '22001';
  end if;
  if p_geste_at is not null and p_geste_at > now() + interval '5 minutes' then
    raise exception 'GESTE_HEURE_REFUSEE: heure du geste dans le futur' using errcode = '22007';
  end if;
  if p_geste_at is not null and p_geste_at < now() - interval '48 hours' then
    raise exception 'GESTE_HEURE_REFUSEE: geste de plus de 48 heures' using errcode = '22007';
  end if;
  v_at := least(coalesce(p_geste_at, now()), now());

  if exists (select 1 from public.interventions_gestes g where g.cle = p_cle) then
    return jsonb_build_object('resultat', 'deja_recu',
      'statut', (select i.statut from public.interventions i where i.id = p_intervention_id));
  end if;

  if p_action in ('valider', 'refuser')
     and not public.user_peut_gerer('inspection', array['consultant', 'patron', 'gouvernante']) then
    raise exception 'INSPECTION_RESERVEE: valider ou reprendre une chambre demande le droit Inspecter les chambres'
      using errcode = '42501';
  end if;
  if p_action = 'annuler'
     and not (public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste'])
              or public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante', 'receptionniste'])) then
    raise exception 'ANNULATION_RESERVEE: annuler une intervention demande la gouvernance des étages'
      using errcode = '42501';
  end if;

  -- FOR UPDATE applique la policy interventions_update.
  select * into v_i from public.interventions i where i.id = p_intervention_id for update;
  if not found then
    if exists (select 1 from public.interventions i where i.id = p_intervention_id) then
      raise exception 'ETAGES_RESERVE: faire avancer une intervention demande le droit Modifier d''Étages'
        using errcode = '42501';
    end if;
    raise exception 'INTERVENTION_INCONNUE: intervention introuvable' using errcode = 'P0002';
  end if;

  if not (v_i.statut = any (v_sources)) or (p_etat_attendu is not null and v_i.statut <> p_etat_attendu) then
    insert into public.interventions_gestes (cle, etablissement_id, intervention_id, action, geste_at, resultat, par)
    values (p_cle, v_i.etablissement_id, v_i.id, p_action, v_at, 'conflit', v_uid)
    on conflict (cle) do nothing;
    return jsonb_build_object('resultat', 'conflit', 'statut', v_i.statut, 'par', v_i.statut_par);
  end if;

  insert into public.interventions_gestes (cle, etablissement_id, intervention_id, action, geste_at, resultat, par)
  values (p_cle, v_i.etablissement_id, v_i.id, p_action, v_at, 'applique', v_uid)
  on conflict (cle) do nothing;
  if not found then
    return jsonb_build_object('resultat', 'deja_recu', 'statut', v_i.statut);
  end if;

  if v_i.statut = 'pause' and v_i.pause_depuis is not null and p_action in ('reprendre', 'terminer') then
    v_pause_s := greatest(0, floor(extract(epoch from (v_at - v_i.pause_depuis))))::integer;
  end if;
  v_cible := case p_action
    when 'commencer' then 'en_cours'
    when 'pause' then 'pause'
    when 'reprendre' then 'en_cours'
    when 'terminer' then case when v_i.controle_requis then 'a_controler' else 'conforme' end
    when 'valider' then 'conforme'
    when 'refuser' then 'a_faire'
    when 'annuler' then 'annulee'
  end;

  perform set_config('app.intervention_geste', '1', true);
  perform set_config('app.intervention_action', p_action, true);
  perform set_config('app.intervention_geste_at', v_at::text, true);
  update public.interventions i set
    statut = v_cible,
    debut_at = case when p_action in ('commencer', 'terminer') then coalesce(i.debut_at, v_at) else i.debut_at end,
    fin_at = case when p_action = 'terminer' then v_at when p_action = 'refuser' then null else i.fin_at end,
    pause_depuis = case when p_action = 'pause' then v_at else null end,
    pause_cumulee_s = i.pause_cumulee_s + v_pause_s,
    assignee = case when p_action = 'commencer' then coalesce(i.assignee, v_uid) else i.assignee end,
    reprises = case when p_action = 'refuser' then i.reprises + 1 else i.reprises end,
    motif = case when p_action in ('refuser', 'annuler') then v_motif else i.motif end,
    statut_par = v_uid,
    statut_at = v_at
  where i.id = v_i.id;
  perform set_config('app.intervention_geste', '', true);
  perform set_config('app.intervention_action', '', true);
  perform set_config('app.intervention_geste_at', '', true);

  return jsonb_build_object('resultat', 'applique', 'statut', v_cible);
end;
$$;

revoke all on function public.intervention_geste(uuid, uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.intervention_geste(uuid, uuid, text, text, text, timestamptz) to authenticated;

-- ── 4. Statut de ménage dérivé, dans les deux sens ─────────────────────────
-- Types qui remettent la chambre en état ; couverture, linge, minibar et
-- supplémentaire ne changent pas l'état de ménage (16.2, puce sur la case).
-- Rend null quand la chambre n'a aucune intervention de remise en état ce
-- jour-là : le statut écrit reste alors tel quel.
create or replace function public.hotel_menage_derive(p_chambre_id uuid, p_jour date)
returns text
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select case
    when count(*) = 0 then null
    when bool_or(i.statut in ('en_cours', 'pause')) then 'en_cours'
    when bool_or(i.statut = 'a_faire') then 'a_faire'
    when bool_or(i.statut = 'a_controler') then 'propre'
    when bool_or(i.controle_requis) then 'inspectee'
    else 'propre'
  end
  from public.interventions i
  where i.chambre_id = p_chambre_id
    and i.jour = p_jour
    and i.type in ('recouche', 'depart', 'preparation_arrivee', 'a_blanc')
    and i.statut <> 'annulee';
$$;

revoke all on function public.hotel_menage_derive(uuid, date) from public, anon, authenticated;
grant execute on function public.hotel_menage_derive(uuid, date) to authenticated;

-- Interventions vers chambre. Seul le jour courant (Zurich) écrit le statut :
-- une intervention de demain ne salit pas la chambre d'aujourd'hui. Une
-- chambre hors service garde 'hors_service' (H11a).
create or replace function public.interventions_deriver_chambre()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_statut text;
begin
  if new.type not in ('recouche', 'depart', 'preparation_arrivee', 'a_blanc') then
    return null;
  end if;
  if new.jour <> (now() at time zone 'Europe/Zurich')::date then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.statut is not distinct from old.statut
     and new.controle_requis is not distinct from old.controle_requis then
    return null;
  end if;
  v_statut := public.hotel_menage_derive(new.chambre_id, new.jour);
  if v_statut is null then
    return null;
  end if;
  perform set_config('app.hotel_derive', '1', true);
  update public.chambres c
     set statut_menage = v_statut
   where c.id = new.chambre_id
     and c.hors_service = false
     and c.statut_menage is distinct from v_statut;
  perform set_config('app.hotel_derive', '', true);
  return null;
end;
$$;

revoke all on function public.interventions_deriver_chambre() from public, anon, authenticated;

drop trigger if exists trg_interventions_deriver_chambre on public.interventions;
create trigger trg_interventions_deriver_chambre
  after insert or update of statut, controle_requis on public.interventions
  for each row execute function public.interventions_deriver_chambre();

-- Chambre vers interventions : l'ancien front (Étages d'avant la refonte)
-- écrit statut_menage directement. Son geste est reporté sur les
-- interventions ouvertes du jour, pour que les deux écrans disent la même
-- chose. « À faire » écrit à la main ne crée rien (le départ le fait, H11c).
create or replace function public.chambres_statut_vers_interventions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_uid text := (select auth.uid())::text;
begin
  if coalesce(current_setting('app.hotel_derive', true), '') = '1' then
    return null;
  end if;
  if new.statut_menage is not distinct from old.statut_menage
     or new.statut_menage not in ('en_cours', 'propre', 'inspectee') then
    return null;
  end if;

  perform set_config('app.intervention_geste', '1', true);
  perform set_config('app.intervention_action', 'statut_direct', true);
  if new.statut_menage = 'en_cours' then
    update public.interventions i
       set statut = 'en_cours', debut_at = coalesce(i.debut_at, now()),
           assignee = coalesce(i.assignee, v_uid), statut_par = v_uid, statut_at = now()
     where i.chambre_id = new.id and i.jour = v_jour and i.statut = 'a_faire'
       and i.type in ('recouche', 'depart', 'preparation_arrivee', 'a_blanc');
  elsif new.statut_menage = 'propre' then
    update public.interventions i
       set statut = case when i.controle_requis then 'a_controler' else 'conforme' end,
           debut_at = coalesce(i.debut_at, now()), fin_at = now(), pause_depuis = null,
           statut_par = v_uid, statut_at = now()
     where i.chambre_id = new.id and i.jour = v_jour and i.statut in ('a_faire', 'en_cours', 'pause')
       and i.type in ('recouche', 'depart', 'preparation_arrivee', 'a_blanc');
  else
    -- « Inspectée » : la garde de chambres a déjà vérifié le droit
    -- d'inspection. Le contrôle est noté comme fait, y compris sur une
    -- intervention déjà conforme sans contrôle (sinon la dérivation
    -- ramènerait la chambre à « propre »).
    update public.interventions i
       set statut = 'conforme', controle_requis = true,
           debut_at = coalesce(i.debut_at, now()), fin_at = coalesce(i.fin_at, now()), pause_depuis = null,
           statut_par = case when i.statut = 'conforme' then i.statut_par else v_uid end,
           statut_at = case when i.statut = 'conforme' then i.statut_at else now() end
     where i.chambre_id = new.id and i.jour = v_jour
       and i.statut in ('a_faire', 'en_cours', 'pause', 'a_controler', 'conforme')
       and i.type in ('recouche', 'depart', 'preparation_arrivee', 'a_blanc');
  end if;
  perform set_config('app.intervention_geste', '', true);
  perform set_config('app.intervention_action', '', true);
  return null;
end;
$$;

revoke all on function public.chambres_statut_vers_interventions() from public, anon, authenticated;

drop trigger if exists trg_chambres_statut_vers_interventions on public.chambres;
create trigger trg_chambres_statut_vers_interventions
  after update of statut_menage on public.chambres
  for each row execute function public.chambres_statut_vers_interventions();

-- ── 5. Realtime ────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['interventions'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
