-- Refonte Hôtel, lot 5, H13 : contrôles stricts et checklists de ménage
-- (dossier du 04.12.2026, sections 16.4, 18 et 19).
--
-- Expand seul, idempotent. Aucune lecture par le front déployé : il continue
-- d'écrire chambres.statut_menage et d'appeler intervention_geste, que les
-- blocages ci-dessous gardent.
--
-- 1. sops : cinq colonnes qui font d'une procédure existante la checklist de
--    ménage d'un type de chambre (pas de second référentiel). Les points du
--    contrôle sont ses étapes, avec leur drapeau « critique ».
-- 2. controles : statuts a_faire, en_cours, a_valider, conforme,
--    non_conforme, bloque, annule. Checklist figée à la création (le texte et
--    les points critiques ne changent plus), photo dans un bucket privé,
--    double validation (le valideur n'est pas l'un des exécutants).
-- 3. controles_journal : écrit par déclencheur seulement.
-- 4. RPC controle_valider (soumettre, conforme, non conforme), controle_geste
--    (bloquer, débloquer, rouvrir, annuler) et controle_deroger (direction
--    seule, motif exigé). SECURITY DEFINER, search_path fixé, exécution à
--    authenticated seulement ; chacune reprend l'accès à l'établissement et
--    le droit des policies de la table.
-- 5. Blocages tenus par la base :
--    - une intervention de remise en état ne passe pas à « conforme » tant
--      qu'un contrôle qui bloque chambre_prete est ouvert sur la chambre ;
--    - une écriture directe de statut_menage à « propre » ou « inspectée »
--      (ancien front) est refusée de même ;
--    - une checklist ne se valide pas avec un point critique non conforme.
--    Ouvert = bloque contient chambre_prete, statut ni conforme ni annulé,
--    sans dérogation. Un contrôle né d'une intervention et jugé non conforme
--    ne bloque plus : l'intervention repart en reprise et la fin de la
--    reprise crée un contrôle neuf.
-- 6. Automatisation : une intervention qui passe « à contrôler » crée son
--    contrôle (clé intervention:<id>:<reprises>, jamais deux fois), avec la
--    checklist de la procédure qui correspond au type de chambre et au type
--    d'intervention. Une reprise demandée par le geste clôt le contrôle
--    ouvert en non conforme ; une intervention annulée annule le sien.
-- 7. Bucket controles-photos, privé (URL signées), chemin
--    <etablissement>/<contrôle>/<uuid>.<ext>, sans UPDATE (ni écrasement ni
--    déplacement).

set local lock_timeout = '3s';

-- ── 1. Checklists de ménage sur sops ───────────────────────────────────────
alter table public.sops
  add column if not exists menage_checklist boolean not null default false,
  add column if not exists menage_categories text[] not null default '{}',
  add column if not exists menage_types text[] not null default '{}',
  add column if not exists controle_double_validation boolean not null default false,
  add column if not exists controle_photo_requise boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sops_menage_types_check' and conrelid = 'public.sops'::regclass) then
    alter table public.sops add constraint sops_menage_types_check check (
      menage_types <@ array['recouche', 'depart', 'preparation_arrivee', 'a_blanc']::text[]
      and cardinality(menage_types) <= 4);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sops_menage_categories_check' and conrelid = 'public.sops'::regclass) then
    alter table public.sops add constraint sops_menage_categories_check check (
      cardinality(menage_categories) <= 50
      and array_position(menage_categories, null::text) is null
      and '' <> all (menage_categories));
  end if;
end $$;

comment on column public.sops.menage_checklist is
  'Lot 5 Hôtel : la procédure sert de checklist au contrôle après ménage. Ses étapes deviennent les points du contrôle (critique compris).';
comment on column public.sops.menage_categories is
  'Lot 5 Hôtel : catégories de chambre visées (chambres.categorie). Vide = toutes.';
comment on column public.sops.menage_types is
  'Lot 5 Hôtel : types d''intervention visés (recouche, depart, preparation_arrivee, a_blanc). Vide = tous.';

create index if not exists idx_sops_menage_checklist on public.sops (etablissement_id) where menage_checklist;

-- Toute l'équipe écrit les procédures (sops_write). Marquer une procédure
-- comme checklist de ménage, régler ses cibles, sa double validation et sa
-- photo, puis changer les étapes, l'état ou supprimer une procédure qui sert
-- de checklist reviennent à la direction ou au droit Inspecter : sans cette
-- garde, la personne contrôlée retirerait le point critique avant la fin de
-- son ménage. Une procédure qui n'est pas une checklist reste libre, comme
-- avant (le front déployé ne pose aucune de ces colonnes). Sur une checklist,
-- seules les colonnes de la liste libre changent sans ce droit : l'ordre, la
-- date de création ou l'identifiant décident de la checklist choisie par
-- interventions_controles.
create or replace function public.sops_menage_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_libres constant text[] := array['titre', 'description', 'categorie', 'tags', 'frequence', 'updated_at',
                                    'roles_designes', 'rappel_actif', 'rappel_moment', 'rappel_heure', 'rappel_jours'];
  v_change boolean;
begin
  if (select auth.uid()) is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' then
    v_change := new.menage_checklist or cardinality(new.menage_categories) > 0 or cardinality(new.menage_types) > 0
      or new.controle_double_validation or new.controle_photo_requise;
  elsif tg_op = 'UPDATE' then
    v_change := row(new.menage_checklist, new.menage_categories, new.menage_types, new.controle_double_validation, new.controle_photo_requise)
        is distinct from row(old.menage_checklist, old.menage_categories, old.menage_types, old.controle_double_validation, old.controle_photo_requise)
      or (old.menage_checklist and (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres));
  else
    v_change := old.menage_checklist;
  end if;
  if v_change and not (public.current_user_role() in ('consultant', 'patron')
                       or public.user_peut_gerer('inspection', array['consultant', 'patron', 'gouvernante'])) then
    raise exception 'MENAGE_REGLAGE_RESERVE: une checklist de ménage se règle avec la direction ou le droit Inspecter'
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function public.sops_menage_garde() from public, anon, authenticated;

drop trigger if exists trg_sops_menage_garde on public.sops;
create trigger trg_sops_menage_garde
  before insert or update or delete on public.sops
  for each row execute function public.sops_menage_garde();

-- ── 2. Contrôles ───────────────────────────────────────────────────────────
-- Points : [{ id, libelle, critique, section, resultat, note }], resultat
-- nul (pas encore vu), conforme, non_conforme ou sans_objet.
create or replace function public.controles_points_valides(p jsonb)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 100 then false
    else not exists (
      select 1 from jsonb_array_elements(p) e
       where jsonb_typeof(e) <> 'object'
          or jsonb_typeof(e -> 'id') is distinct from 'string'
          or char_length(e ->> 'id') not between 1 and 80
          or jsonb_typeof(e -> 'libelle') is distinct from 'string'
          or char_length(btrim(e ->> 'libelle')) not between 1 and 300
          or jsonb_typeof(e -> 'critique') is distinct from 'boolean'
          or (coalesce(jsonb_typeof(e -> 'resultat'), 'null') <> 'null'
              and (jsonb_typeof(e -> 'resultat') <> 'string'
                   or (e ->> 'resultat') not in ('conforme', 'non_conforme', 'sans_objet')))
          or coalesce(jsonb_typeof(e -> 'note'), 'null') not in ('null', 'string')
          or char_length(coalesce(e ->> 'note', '')) > 500
          or coalesce(jsonb_typeof(e -> 'section'), 'null') not in ('null', 'string')
          or char_length(coalesce(e ->> 'section', '')) > 200
    ) and (select count(distinct e ->> 'id') = count(*) from jsonb_array_elements(p) e)
  end;
$$;

-- Ce qui ne change plus après la création : l'ordre, le texte et le drapeau
-- critique de chaque point. Retirer un point critique ne peut donc pas
-- servir à valider.
create or replace function public.controles_points_squelette(p jsonb)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e -> 'id', 'libelle', e -> 'libelle', 'critique', e -> 'critique',
           'section', coalesce(e -> 'section', 'null'::jsonb)) order by n), '[]'::jsonb)
    from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality as x(e, n);
$$;

revoke all on function public.controles_points_valides(jsonb) from public, anon;
revoke all on function public.controles_points_squelette(jsonb) from public, anon;
grant execute on function public.controles_points_valides(jsonb) to authenticated;
grant execute on function public.controles_points_squelette(jsonb) to authenticated;

create table if not exists public.controles (
  id uuid primary key default gen_random_uuid(),
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  chambre_id uuid references public.chambres(id) on delete cascade,
  intervention_id uuid references public.interventions(id) on delete cascade,
  sop_id text references public.sops(id) on delete set null,
  titre text not null check (char_length(btrim(titre)) between 1 and 200),
  pole text not null default 'etages'
    check (pole in ('reception', 'direction', 'cuisine', 'restaurant', 'etages', 'technique', 'spa')),
  consignes text check (consignes is null or char_length(consignes) <= 1000),
  points jsonb not null default '[]'::jsonb,
  bloque text[] not null default '{}' check (bloque <@ array['chambre_prete']::text[]),
  statut text not null default 'a_faire'
    check (statut in ('a_faire', 'en_cours', 'a_valider', 'conforme', 'non_conforme', 'bloque', 'annule')),
  assignee text,
  valideur text,
  valideur_role text check (valideur_role is null or char_length(valideur_role) between 1 and 40),
  double_validation boolean not null default false,
  photo_requise boolean not null default false,
  photo_chemin text check (photo_chemin is null or char_length(photo_chemin) <= 300),
  echeance timestamptz,
  commentaire text check (commentaire is null or char_length(commentaire) <= 1000),
  action_corrective text check (action_corrective is null or char_length(action_corrective) <= 1000),
  motif text check (motif is null or char_length(motif) <= 500),
  executants text[] not null default '{}',
  execute_par text,
  execute_at timestamptz,
  valide_par text,
  valide_at timestamptz,
  derogation_par text,
  derogation_at timestamptz,
  derogation_motif text check (derogation_motif is null or char_length(derogation_motif) <= 500),
  origine text not null default 'manuel' check (origine in ('manuel', 'intervention')),
  cle text not null default gen_random_uuid()::text,
  statut_par text,
  statut_at timestamptz not null default now(),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_controles_cle unique (cle),
  constraint controles_points_check check (public.controles_points_valides(points)),
  constraint controles_cible_check check (chambre_id is not null or (intervention_id is null and cardinality(bloque) = 0)),
  constraint controles_derogation_check check (
    (derogation_at is null and derogation_par is null and derogation_motif is null)
    or (derogation_at is not null and derogation_motif is not null))
);

comment on table public.controles is
  'Lot 5 Hôtel (H13) : contrôles stricts. Statut changé par controle_valider, controle_geste et controle_deroger seulement ; points cochés en direct par l''exécutant. Un contrôle qui bloque chambre_prete empêche la chambre d''être prête.';

create index if not exists idx_controles_etab_statut on public.controles (etablissement_id, statut);
create index if not exists idx_controles_chambre on public.controles (chambre_id) where chambre_id is not null;
create index if not exists idx_controles_intervention on public.controles (intervention_id) where intervention_id is not null;
create index if not exists idx_controles_sop on public.controles (sop_id) where sop_id is not null;
create index if not exists idx_controles_assignee on public.controles (assignee) where assignee is not null;
create index if not exists idx_controles_bloquants on public.controles (chambre_id)
  where derogation_at is null and statut not in ('conforme', 'annule');

drop trigger if exists trg_controles_updated_at on public.controles;
create trigger trg_controles_updated_at
  before update on public.controles
  for each row execute function public.set_updated_at();

-- Contrôles qui bloquent encore la chambre (p_sauf : un contrôle à ignorer).
create or replace function public.hotel_controles_bloquants(p_chambre_id uuid, p_sauf uuid default null)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
    from public.controles c
   where c.chambre_id = p_chambre_id
     and (p_sauf is null or c.id <> p_sauf)
     and 'chambre_prete' = any (c.bloque)
     and c.derogation_at is null
     and c.statut not in ('conforme', 'annule')
     and not (c.statut = 'non_conforme' and c.intervention_id is not null);
$$;

revoke all on function public.hotel_controles_bloquants(uuid, uuid) from public, anon, authenticated;

-- Droits, mêmes expressions que les policies d'interventions (H11b) :
--   gérer      : gouvernance des étages ou réception, ou droit Inspecter ;
--   inspecter  : droit Inspecter les chambres ;
--   direction  : consultant ou patron, sans délégation.
create or replace function public.controles_peut_gerer()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.user_peut_gerer('hebergement', array['consultant', 'patron', 'receptionniste'])
      or public.user_peut_gerer('etages', array['consultant', 'patron', 'gouvernante', 'receptionniste'])
      or public.user_peut_gerer('inspection', array['consultant', 'patron', 'gouvernante']);
$$;

revoke all on function public.controles_peut_gerer() from public, anon;
grant execute on function public.controles_peut_gerer() to authenticated;

-- Garde : cohérence de l'établissement, colonnes fixes, checklist figée,
-- options qui ne se relâchent pas, circuit réservé aux RPC. Sans session
-- (pg_cron, migration) ou depuis une RPC (drapeau app.controle_rpc), rien
-- n'est refusé ici.
create or replace function public.controles_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
  v_rpc boolean := coalesce(current_setting('app.controle_rpc', true), '') = '1';
  v_chambre uuid;
  v_seg text[];
begin
  if tg_op = 'INSERT' then
    if new.intervention_id is not null then
      select i.chambre_id into v_chambre from public.interventions i
       where i.id = new.intervention_id and i.etablissement_id = new.etablissement_id;
      if v_chambre is null then
        raise exception 'CONTROLE_ETABLISSEMENT: l''intervention n''appartient pas à cet établissement'
          using errcode = '23514';
      end if;
      new.chambre_id := v_chambre;
    end if;
    if new.chambre_id is not null and not exists (
      select 1 from public.chambres c where c.id = new.chambre_id and c.etablissement_id = new.etablissement_id
    ) then
      raise exception 'CONTROLE_ETABLISSEMENT: la chambre n''appartient pas à cet établissement'
        using errcode = '23514';
    end if;
    if new.sop_id is not null and not exists (
      select 1 from public.sops s where s.id = new.sop_id and s.etablissement_id = new.etablissement_id
    ) then
      raise exception 'CONTROLE_ETABLISSEMENT: la procédure n''appartient pas à cet établissement'
        using errcode = '23514';
    end if;
    if v_uid is not null and not v_rpc then
      -- Un contrôle écrit à la main vise une chambre : seul le déclencheur des
      -- interventions lie un contrôle à une intervention, dont il ferait
      -- avancer le circuit en étant validé.
      new.intervention_id := null;
      new.created_by := v_uid;
      new.statut := 'a_faire';
      new.origine := 'manuel';
      new.cle := gen_random_uuid()::text;
      new.photo_chemin := null;
      new.executants := '{}';
      new.execute_par := null;
      new.execute_at := null;
      new.valide_par := null;
      new.valide_at := null;
      new.derogation_par := null;
      new.derogation_at := null;
      new.derogation_motif := null;
      new.motif := null;
      new.statut_par := v_uid;
      new.statut_at := now();
      -- Une checklist neuve part sans réponse.
      if not public.controles_points_valides(new.points) then
        raise exception 'CHECKLIST_INVALIDE: chaque point a un identifiant, un libellé et son caractère critique'
          using errcode = '23514';
      end if;
      new.points := coalesce((
        select jsonb_agg((e - 'resultat' - 'note') || jsonb_build_object('resultat', null, 'note', null) order by n)
          from jsonb_array_elements(new.points) with ordinality as x(e, n)), '[]'::jsonb);
    end if;
  else
    if new.etablissement_id <> old.etablissement_id
       or new.chambre_id is distinct from old.chambre_id
       or new.intervention_id is distinct from old.intervention_id
       or new.sop_id is distinct from old.sop_id
       or new.origine <> old.origine
       or new.cle <> old.cle
       or new.created_by is distinct from old.created_by
       or new.created_at <> old.created_at then
      raise exception 'CONTROLE_FIXE: la cible, la procédure et l''origine d''un contrôle ne changent pas'
        using errcode = '23514';
    end if;
    if public.controles_points_squelette(new.points) <> public.controles_points_squelette(old.points) then
      raise exception 'CHECKLIST_FIGEE: les points d''un contrôle et leur caractère critique ne changent plus'
        using errcode = '23514';
    end if;
    if not v_rpc and v_uid is not null then
      if not (new.bloque @> old.bloque)
         or (old.double_validation and not new.double_validation)
         or (old.photo_requise and not new.photo_requise) then
        raise exception 'CONTROLE_RELACHE: un blocage, une double validation ou une photo demandée ne se retire pas ; la direction peut déroger'
          using errcode = '42501';
      end if;
    end if;
  end if;

  if new.photo_chemin is not null then
    v_seg := string_to_array(new.photo_chemin, '/');
    if cardinality(v_seg) <> 3
       or v_seg[1] <> new.etablissement_id
       or v_seg[2] <> new.id::text
       or v_seg[3] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$' then
      raise exception 'PHOTO_CHEMIN: la photo d''un contrôle se range sous <établissement>/<contrôle>/<uuid>.<jpg|png|webp>'
        using errcode = '23514';
    end if;
  end if;
  if (tg_op = 'INSERT' or new.assignee is distinct from old.assignee) and new.assignee is not null
     and not exists (select 1 from public.profiles p where p.id = new.assignee and new.etablissement_id = any (p.etablissement_ids)) then
    raise exception 'ASSIGNEE_INCONNU: la personne n''appartient pas à cet établissement' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.valideur is distinct from old.valideur) and new.valideur is not null
     and not exists (select 1 from public.profiles p where p.id = new.valideur and new.etablissement_id = any (p.etablissement_ids)) then
    raise exception 'VALIDEUR_INCONNU: la personne n''appartient pas à cet établissement' using errcode = '23503';
  end if;
  -- Désigner qui valide revient à qui valide déjà : la direction ou le droit
  -- Inspecter. Sans cette garde, qui gère sans inspecter se désignerait
  -- valideur et validerait le contrôle qui bloque une chambre.
  if v_uid is not null and not v_rpc
     and ((tg_op = 'INSERT' and (new.valideur is not null or new.valideur_role is not null))
          or (tg_op = 'UPDATE' and (new.valideur is distinct from old.valideur or new.valideur_role is distinct from old.valideur_role)))
     and not (public.current_user_role() in ('consultant', 'patron')
              or public.user_peut_gerer('inspection', array['consultant', 'patron', 'gouvernante'])) then
    raise exception 'VALIDEUR_RESERVE: désigner qui valide un contrôle demande le droit Inspecter ou la direction'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' or v_uid is null or v_rpc then
    return new;
  end if;

  -- Mise à jour directe, en session : le circuit passe par les RPC.
  if new.statut <> old.statut
     or new.executants is distinct from old.executants
     or new.execute_par is distinct from old.execute_par
     or new.execute_at is distinct from old.execute_at
     or new.valide_par is distinct from old.valide_par
     or new.valide_at is distinct from old.valide_at
     or new.derogation_par is distinct from old.derogation_par
     or new.derogation_at is distinct from old.derogation_at
     or new.derogation_motif is distinct from old.derogation_motif
     or new.motif is distinct from old.motif
     or new.statut_par is distinct from old.statut_par
     or new.statut_at <> old.statut_at then
    raise exception 'CONTROLE_CIRCUIT: l''avancement d''un contrôle passe par ses gestes (Envoyer, Valider, Non conforme)'
      using errcode = '42501';
  end if;

  -- Contenu : les réponses, la note, la photo, l'action corrective.
  if new.points <> old.points
     or new.commentaire is distinct from old.commentaire
     or new.action_corrective is distinct from old.action_corrective
     or new.photo_chemin is distinct from old.photo_chemin then
    if old.statut not in ('a_faire', 'en_cours') then
      raise exception 'CONTROLE_CLOS: ce contrôle n''est plus en cours ; ses réponses ne changent plus'
        using errcode = '42501';
    end if;
    if not (public.controles_peut_gerer() or coalesce(old.assignee = v_uid, false)) then
      raise exception 'CONTROLE_RESERVE: remplir un contrôle demande d''en être chargé ou le droit Inspecter'
        using errcode = '42501';
    end if;
    if old.statut = 'a_faire' then
      new.statut := 'en_cours';
      new.statut_par := v_uid;
      new.statut_at := now();
    end if;
  end if;

  -- Réglages : qui fait, qui valide, l'échéance, les options.
  if new.titre <> old.titre
     or new.pole <> old.pole
     or new.consignes is distinct from old.consignes
     or new.assignee is distinct from old.assignee
     or new.valideur is distinct from old.valideur
     or new.valideur_role is distinct from old.valideur_role
     or new.echeance is distinct from old.echeance
     or new.bloque is distinct from old.bloque
     or new.double_validation <> old.double_validation
     or new.photo_requise <> old.photo_requise then
    if old.statut in ('conforme', 'non_conforme', 'annule') then
      raise exception 'CONTROLE_CLOS: un contrôle terminé ne se règle plus' using errcode = '42501';
    end if;
    if not public.controles_peut_gerer() then
      raise exception 'CONTROLE_REGLAGE_RESERVE: régler un contrôle demande la gouvernance des étages ou le droit Inspecter'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.controles_garde() from public, anon, authenticated;

drop trigger if exists trg_controles_garde on public.controles;
create trigger trg_controles_garde
  before insert or update on public.controles
  for each row execute function public.controles_garde();

alter table public.controles enable row level security;

drop policy if exists controles_select on public.controles;
create policy controles_select on public.controles
  for select to authenticated
  using (public.user_can_access_etab(etablissement_id));

drop policy if exists controles_insert on public.controles;
create policy controles_insert on public.controles
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and (select public.controles_peut_gerer())
  );

-- Mettre à jour : qui gère, ou la personne chargée du contrôle ; la garde
-- répartit les colonnes.
drop policy if exists controles_update on public.controles;
create policy controles_update on public.controles
  for update to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and ((select public.controles_peut_gerer()) or assignee = (select auth.uid())::text)
  )
  with check (
    public.user_can_access_etab(etablissement_id)
    and ((select public.controles_peut_gerer()) or assignee = (select auth.uid())::text)
  );

-- Pas de suppression : un contrôle s'annule (motif, journal).
revoke all on public.controles from anon, authenticated;
grant select, insert, update on public.controles to authenticated;

-- ── 3. Journal ─────────────────────────────────────────────────────────────
create table if not exists public.controles_journal (
  id bigint generated always as identity primary key,
  etablissement_id text not null references public.etablissements(id) on delete cascade,
  controle_id uuid not null references public.controles(id) on delete cascade,
  chambre_id uuid references public.chambres(id) on delete cascade,
  action text not null,
  ancien text,
  nouveau text not null,
  par text,
  at timestamptz not null default now(),
  motif text
);
create index if not exists idx_controles_journal_etab on public.controles_journal (etablissement_id, at desc);
create index if not exists idx_controles_journal_controle on public.controles_journal (controle_id);
create index if not exists idx_controles_journal_chambre on public.controles_journal (chambre_id, at desc) where chambre_id is not null;

alter table public.controles_journal enable row level security;
drop policy if exists controles_journal_select on public.controles_journal;
create policy controles_journal_select on public.controles_journal
  for select to authenticated
  using (public.user_can_access_etab(etablissement_id));
revoke all on public.controles_journal from anon, authenticated;
grant select on public.controles_journal to authenticated;

create or replace function public.controles_journaliser()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text := nullif(current_setting('app.controle_action', true), '');
begin
  if tg_op = 'UPDATE' and new.statut is not distinct from old.statut
     and new.derogation_at is not distinct from old.derogation_at then
    return null;
  end if;
  insert into public.controles_journal (etablissement_id, controle_id, chambre_id, action, ancien, nouveau, par, motif)
  values (
    new.etablissement_id, new.id, new.chambre_id,
    coalesce(v_action, case when tg_op = 'INSERT' then 'creation' else 'statut' end),
    case when tg_op = 'UPDATE' then old.statut end,
    new.statut,
    (select auth.uid())::text,
    case
      when tg_op = 'UPDATE' and new.derogation_at is distinct from old.derogation_at then new.derogation_motif
      when new.statut in ('annule', 'bloque') then new.motif
      when new.statut = 'non_conforme' then new.commentaire
    end
  );
  return null;
end;
$$;

revoke all on function public.controles_journaliser() from public, anon, authenticated;

-- Sans liste de colonnes : un déclencheur « update of statut » ne voit que
-- les colonnes du SET, pas le passage « en cours » posé par la garde.
drop trigger if exists trg_controles_journal on public.controles;
create trigger trg_controles_journal
  after insert or update on public.controles
  for each row execute function public.controles_journaliser();

-- ── 4. RPC ─────────────────────────────────────────────────────────────────
-- Fait avancer l'intervention liée, sous le drapeau de la RPC des gestes
-- (la garde d'interventions laisse passer, le journal nomme l'action).
create or replace function public.controles_avancer_intervention(
  p_intervention_id uuid, p_cible text, p_action text, p_motif text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
begin
  perform set_config('app.intervention_geste', '1', true);
  perform set_config('app.intervention_action', p_action, true);
  perform set_config('app.intervention_geste_at', now()::text, true);
  if p_cible = 'conforme' then
    update public.interventions i
       set statut = 'conforme', pause_depuis = null, statut_par = v_uid, statut_at = now()
     where i.id = p_intervention_id and i.statut = 'a_controler';
  elsif p_cible = 'a_faire' then
    update public.interventions i
       set statut = 'a_faire', fin_at = null, pause_depuis = null, reprises = i.reprises + 1,
           motif = coalesce(left(p_motif, 500), i.motif), statut_par = v_uid, statut_at = now()
     where i.id = p_intervention_id and i.statut = 'a_controler';
  end if;
  perform set_config('app.intervention_geste', '', true);
  perform set_config('app.intervention_action', '', true);
  perform set_config('app.intervention_geste_at', '', true);
end;
$$;

revoke all on function public.controles_avancer_intervention(uuid, text, text, text) from public, anon, authenticated;

-- Rend { resultat: 'applique' | 'conflit', statut, par }.
--   soumettre     : a_faire ou en_cours -> a_valider (double validation) ;
--   conforme      : -> conforme ; aucun point sans réponse, aucun point
--                   critique non conforme, note si un point est non
--                   conforme, photo si elle est demandée ;
--   non_conforme  : -> non_conforme, note exigée ; l'intervention liée
--                   repart en reprise.
-- Avec double validation, conforme et non_conforme partent de a_valider et
-- le valideur n'est aucun des exécutants.
create or replace function public.controle_valider(
  p_controle_id uuid,
  p_decision text,
  p_commentaire text default null,
  p_etat_attendu text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
  v_role text := public.current_user_role();
  v_c public.controles%rowtype;
  v_note text := nullif(btrim(coalesce(p_commentaire, '')), '');
  v_sans_reponse integer;
  v_nc integer;
  v_nc_critique integer;
  v_peut_decider boolean;
  v_cible text;
begin
  if v_uid is null then
    raise exception 'CONTROLE_RESERVE: connexion requise' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('soumettre', 'conforme', 'non_conforme') then
    raise exception 'DECISION_INCONNUE: soumettre, conforme ou non_conforme' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 1000 then
    raise exception 'NOTE_TROP_LONGUE: 1000 caractères au plus' using errcode = '22001';
  end if;

  select * into v_c from public.controles c where c.id = p_controle_id for update;
  if not found or not public.user_can_access_etab(v_c.etablissement_id) then
    raise exception 'CONTROLE_INCONNU: contrôle introuvable' using errcode = 'P0002';
  end if;
  if p_etat_attendu is not null and v_c.statut <> p_etat_attendu then
    return jsonb_build_object('resultat', 'conflit', 'statut', v_c.statut, 'par', v_c.statut_par);
  end if;

  select count(*) filter (where coalesce(jsonb_typeof(e -> 'resultat'), 'null') = 'null'),
         count(*) filter (where e ->> 'resultat' = 'non_conforme'),
         count(*) filter (where e ->> 'resultat' = 'non_conforme' and (e -> 'critique') = 'true'::jsonb)
    into v_sans_reponse, v_nc, v_nc_critique
    from jsonb_array_elements(v_c.points) e;
  v_note := coalesce(v_note, v_c.commentaire);

  if p_decision = 'soumettre' then
    if not v_c.double_validation then
      raise exception 'SANS_DOUBLE_VALIDATION: ce contrôle se valide directement' using errcode = '22023';
    end if;
    if v_c.statut not in ('a_faire', 'en_cours') then
      return jsonb_build_object('resultat', 'conflit', 'statut', v_c.statut, 'par', v_c.statut_par);
    end if;
    if not (public.controles_peut_gerer() or coalesce(v_c.assignee = v_uid, false)) then
      raise exception 'CONTROLE_RESERVE: remplir un contrôle demande d''en être chargé ou le droit Inspecter'
        using errcode = '42501';
    end if;
    if v_sans_reponse > 0 then
      raise exception 'POINTS_SANS_REPONSE: chaque point de la checklist demande une réponse' using errcode = '23514';
    end if;
    if v_nc > 0 and v_note is null then
      raise exception 'NOTE_REQUISE: une note est demandée quand un point est non conforme' using errcode = '23514';
    end if;
    if v_c.photo_requise and v_c.photo_chemin is null then
      raise exception 'PHOTO_REQUISE: ce contrôle demande une photo' using errcode = '23514';
    end if;
    perform set_config('app.controle_rpc', '1', true);
    perform set_config('app.controle_action', 'soumettre', true);
    update public.controles c set
      statut = 'a_valider',
      commentaire = v_note,
      executants = case when v_uid = any (c.executants) then c.executants else c.executants || v_uid end,
      execute_par = v_uid, execute_at = now(),
      statut_par = v_uid, statut_at = now()
    where c.id = v_c.id;
    perform set_config('app.controle_rpc', '', true);
    perform set_config('app.controle_action', '', true);
    return jsonb_build_object('resultat', 'applique', 'statut', 'a_valider');
  end if;

  -- Décision : conforme ou non conforme.
  if v_c.double_validation then
    if v_c.statut <> 'a_valider' then
      if v_c.statut in ('a_faire', 'en_cours') then
        raise exception 'DOUBLE_VALIDATION: envoyez d''abord le contrôle à la validation' using errcode = '23514';
      end if;
      return jsonb_build_object('resultat', 'conflit', 'statut', v_c.statut, 'par', v_c.statut_par);
    end if;
    if v_uid = any (v_c.executants) then
      raise exception 'DOUBLE_VALIDATION: le valideur n''est pas la personne qui a fait le contrôle' using errcode = '42501';
    end if;
  elsif v_c.statut not in ('a_faire', 'en_cours', 'a_valider') then
    return jsonb_build_object('resultat', 'conflit', 'statut', v_c.statut, 'par', v_c.statut_par);
  end if;

  v_peut_decider := case
    when v_role in ('consultant', 'patron') then true
    when v_c.valideur is not null then v_c.valideur = v_uid
    when v_c.valideur_role is not null then v_role = v_c.valideur_role
    else public.user_peut_gerer('inspection', array['consultant', 'patron', 'gouvernante'])
  end;
  if not v_peut_decider then
    raise exception 'VALIDATION_RESERVEE: valider ce contrôle demande d''en être le valideur ou le droit Inspecter'
      using errcode = '42501';
  end if;

  if p_decision = 'conforme' then
    if v_sans_reponse > 0 then
      raise exception 'POINTS_SANS_REPONSE: chaque point de la checklist demande une réponse' using errcode = '23514';
    end if;
    if v_nc_critique > 0 then
      raise exception 'POINT_CRITIQUE: un point critique est non conforme ; le contrôle ne se valide pas'
        using errcode = '23514';
    end if;
    if v_nc > 0 and v_note is null then
      raise exception 'NOTE_REQUISE: une note est demandée quand un point est non conforme' using errcode = '23514';
    end if;
    if v_c.photo_requise and v_c.photo_chemin is null then
      raise exception 'PHOTO_REQUISE: ce contrôle demande une photo' using errcode = '23514';
    end if;
    v_cible := 'conforme';
  else
    if v_note is null then
      raise exception 'NOTE_REQUISE: dites ce qui n''est pas conforme' using errcode = '23514';
    end if;
    v_cible := 'non_conforme';
  end if;

  perform set_config('app.controle_rpc', '1', true);
  perform set_config('app.controle_action', p_decision, true);
  update public.controles c set
    statut = v_cible,
    commentaire = v_note,
    executants = case when c.double_validation or v_uid = any (c.executants) then c.executants else c.executants || v_uid end,
    execute_par = coalesce(c.execute_par, v_uid),
    execute_at = coalesce(c.execute_at, now()),
    valide_par = v_uid, valide_at = now(),
    statut_par = v_uid, statut_at = now()
  where c.id = v_c.id;
  perform set_config('app.controle_rpc', '', true);
  perform set_config('app.controle_action', '', true);

  if v_c.intervention_id is not null then
    if v_cible = 'non_conforme' then
      perform public.controles_avancer_intervention(v_c.intervention_id, 'a_faire', 'refuser', v_note);
    elsif public.hotel_controles_bloquants(v_c.chambre_id) = 0 then
      perform public.controles_avancer_intervention(v_c.intervention_id, 'conforme', 'valider');
    end if;
  end if;

  return jsonb_build_object('resultat', 'applique', 'statut', v_cible);
end;
$$;

revoke all on function public.controle_valider(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.controle_valider(uuid, text, text, text) to authenticated;

-- bloquer (motif) et débloquer : qui remplit le contrôle ;
-- rouvrir un contrôle manuel non conforme : droit Inspecter ou gouvernance ;
-- annuler (motif) : gouvernance, et direction seule pour un contrôle qui
-- bloque la chambre (annuler lève le blocage, comme une dérogation).
create or replace function public.controle_geste(
  p_controle_id uuid,
  p_action text,
  p_motif text default null,
  p_etat_attendu text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
  v_c public.controles%rowtype;
  v_motif text := nullif(btrim(coalesce(p_motif, '')), '');
  v_sources text[];
  v_cible text;
begin
  if v_uid is null then
    raise exception 'CONTROLE_RESERVE: connexion requise' using errcode = '42501';
  end if;
  v_sources := case p_action
    when 'bloquer' then array['a_faire', 'en_cours']
    when 'debloquer' then array['bloque']
    when 'rouvrir' then array['non_conforme']
    when 'annuler' then array['a_faire', 'en_cours', 'a_valider', 'bloque', 'non_conforme']
  end;
  if v_sources is null then
    raise exception 'GESTE_INCONNU: geste de contrôle inconnu' using errcode = '22023';
  end if;
  if p_action in ('bloquer', 'annuler') and v_motif is null then
    raise exception 'MOTIF_REQUIS: un motif est demandé pour bloquer ou annuler un contrôle' using errcode = '22023';
  end if;
  if char_length(coalesce(v_motif, '')) > 500 then
    raise exception 'MOTIF_TROP_LONG: 500 caractères au plus' using errcode = '22001';
  end if;

  select * into v_c from public.controles c where c.id = p_controle_id for update;
  if not found or not public.user_can_access_etab(v_c.etablissement_id) then
    raise exception 'CONTROLE_INCONNU: contrôle introuvable' using errcode = 'P0002';
  end if;
  if not (v_c.statut = any (v_sources)) or (p_etat_attendu is not null and v_c.statut <> p_etat_attendu) then
    return jsonb_build_object('resultat', 'conflit', 'statut', v_c.statut, 'par', v_c.statut_par);
  end if;

  if p_action in ('bloquer', 'debloquer') and not (public.controles_peut_gerer() or coalesce(v_c.assignee = v_uid, false)) then
    raise exception 'CONTROLE_RESERVE: bloquer un contrôle demande d''en être chargé ou le droit Inspecter'
      using errcode = '42501';
  end if;
  if p_action = 'rouvrir' then
    if v_c.intervention_id is not null then
      raise exception 'CONTROLE_REPRISE: un contrôle après ménage se refait à la fin de la reprise' using errcode = '23514';
    end if;
    if not public.controles_peut_gerer() then
      raise exception 'CONTROLE_RESERVE: rouvrir un contrôle demande le droit Inspecter ou la gouvernance des étages'
        using errcode = '42501';
    end if;
  end if;
  if p_action = 'annuler' then
    if 'chambre_prete' = any (v_c.bloque) and v_c.derogation_at is null then
      if public.current_user_role() not in ('consultant', 'patron') then
        raise exception 'DIRECTION_RESERVEE: annuler un contrôle qui bloque la chambre est réservé à la direction'
          using errcode = '42501';
      end if;
    elsif not public.controles_peut_gerer() then
      raise exception 'CONTROLE_RESERVE: annuler un contrôle demande la gouvernance des étages' using errcode = '42501';
    end if;
  end if;

  v_cible := case p_action
    when 'bloquer' then 'bloque'
    when 'debloquer' then case when exists (
        select 1 from jsonb_array_elements(v_c.points) e where coalesce(jsonb_typeof(e -> 'resultat'), 'null') <> 'null'
      ) then 'en_cours' else 'a_faire' end
    when 'rouvrir' then 'a_faire'
    when 'annuler' then 'annule'
  end;

  perform set_config('app.controle_rpc', '1', true);
  perform set_config('app.controle_action', p_action, true);
  update public.controles c set
    statut = v_cible,
    motif = case when p_action in ('bloquer', 'annuler') then v_motif else c.motif end,
    points = case when p_action = 'rouvrir' then coalesce((
        select jsonb_agg((e - 'resultat' - 'note') || jsonb_build_object('resultat', null, 'note', null) order by n)
          from jsonb_array_elements(c.points) with ordinality as x(e, n)), '[]'::jsonb)
      else c.points end,
    executants = case when p_action = 'rouvrir' then '{}' else c.executants end,
    execute_par = case when p_action = 'rouvrir' then null else c.execute_par end,
    execute_at = case when p_action = 'rouvrir' then null else c.execute_at end,
    valide_par = case when p_action = 'rouvrir' then null else c.valide_par end,
    valide_at = case when p_action = 'rouvrir' then null else c.valide_at end,
    photo_chemin = case when p_action = 'rouvrir' then null else c.photo_chemin end,
    statut_par = v_uid, statut_at = now()
  where c.id = v_c.id;
  perform set_config('app.controle_rpc', '', true);
  perform set_config('app.controle_action', '', true);

  return jsonb_build_object('resultat', 'applique', 'statut', v_cible);
end;
$$;

revoke all on function public.controle_geste(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.controle_geste(uuid, text, text, text) to authenticated;

-- Dérogation : la direction lève le blocage d'un contrôle sans le déclarer
-- conforme (motif exigé, journal). Le contrôle reste à faire ; l'intervention
-- liée qui attendait le contrôle passe conforme si rien d'autre ne bloque.
create or replace function public.controle_deroger(p_controle_id uuid, p_motif text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
  v_c public.controles%rowtype;
  v_motif text := nullif(btrim(coalesce(p_motif, '')), '');
begin
  if v_uid is null then
    raise exception 'DIRECTION_RESERVEE: connexion requise' using errcode = '42501';
  end if;
  if v_motif is null then
    raise exception 'MOTIF_REQUIS: une dérogation demande un motif' using errcode = '22023';
  end if;
  if char_length(v_motif) > 500 then
    raise exception 'MOTIF_TROP_LONG: 500 caractères au plus' using errcode = '22001';
  end if;

  select * into v_c from public.controles c where c.id = p_controle_id for update;
  if not found or not public.user_can_access_etab(v_c.etablissement_id) then
    raise exception 'CONTROLE_INCONNU: contrôle introuvable' using errcode = 'P0002';
  end if;
  if public.current_user_role() not in ('consultant', 'patron') then
    raise exception 'DIRECTION_RESERVEE: une dérogation est réservée à la direction' using errcode = '42501';
  end if;
  if not ('chambre_prete' = any (v_c.bloque)) or v_c.derogation_at is not null
     or v_c.statut in ('conforme', 'annule') then
    return jsonb_build_object('resultat', 'conflit', 'statut', v_c.statut, 'par', v_c.statut_par);
  end if;

  perform set_config('app.controle_rpc', '1', true);
  perform set_config('app.controle_action', 'derogation', true);
  update public.controles c set
    derogation_par = v_uid, derogation_at = now(), derogation_motif = v_motif
  where c.id = v_c.id;
  perform set_config('app.controle_rpc', '', true);
  perform set_config('app.controle_action', '', true);

  if v_c.intervention_id is not null and public.hotel_controles_bloquants(v_c.chambre_id) = 0 then
    perform public.controles_avancer_intervention(v_c.intervention_id, 'conforme', 'deroger');
  end if;

  return jsonb_build_object('resultat', 'applique', 'statut', v_c.statut, 'derogation', true);
end;
$$;

revoke all on function public.controle_deroger(uuid, text) from public, anon, authenticated;
grant execute on function public.controle_deroger(uuid, text) to authenticated;

-- ── 5 et 6. Interventions : blocage, création et clôture des contrôles ────
create or replace function public.interventions_controles()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_categorie text;
  v_sop public.sops%rowtype;
  v_points jsonb := '[]'::jsonb;
begin
  if new.type not in ('recouche', 'depart', 'preparation_arrivee', 'a_blanc')
     or new.statut is not distinct from old.statut then
    return null;
  end if;

  if new.statut = 'conforme' and public.hotel_controles_bloquants(new.chambre_id) > 0 then
    raise exception 'CONTROLE_BLOQUANT: un contrôle bloque cette chambre ; faites-le valider ou demandez une dérogation à la direction'
      using errcode = '23514';
  end if;

  if new.statut = 'a_controler' then
    select c.categorie into v_categorie from public.chambres c where c.id = new.chambre_id;
    select s.* into v_sop
      from public.sops s
     where s.etablissement_id = new.etablissement_id
       and s.menage_checklist
       and s.actif is not false
       and (cardinality(s.menage_categories) = 0 or v_categorie = any (s.menage_categories))
       and (cardinality(s.menage_types) = 0 or new.type = any (s.menage_types))
     order by (cardinality(s.menage_categories) > 0) desc, (cardinality(s.menage_types) > 0) desc,
              s.ordre nulls last, s.created_at, s.id
     limit 1;
    if v_sop.id is not null then
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', si || '-' || ei,
               'libelle', left(btrim(e ->> 'label'), 300),
               'critique', coalesce((e -> 'critique') = 'true'::jsonb, false),
               'section', nullif(left(btrim(coalesce(sec ->> 'titre', '')), 200), ''),
               'resultat', null, 'note', null) order by si, ei), '[]'::jsonb)
        into v_points
        from jsonb_array_elements(case when jsonb_typeof(v_sop.sections) = 'array' then v_sop.sections else '[]'::jsonb end)
             with ordinality as x(sec, si)
        cross join lateral jsonb_array_elements(
             case when jsonb_typeof(sec -> 'etapes') = 'array' then sec -> 'etapes' else '[]'::jsonb end)
             with ordinality as y(e, ei)
       where jsonb_typeof(e -> 'label') = 'string' and btrim(e ->> 'label') <> '';
      if jsonb_array_length(v_points) > 100 then
        select jsonb_agg(e order by n) into v_points
          from jsonb_array_elements(v_points) with ordinality as z(e, n) where n <= 100;
      end if;
    end if;
    -- Sans checklist de ménage, le circuit d'avant reste entier : la
    -- gouvernante valide l'intervention elle-même. Une maison n'entre dans le
    -- contrôle strict qu'en marquant une SOP comme checklist de ménage.
    if v_sop.id is null then
      return null;
    end if;
    -- Double validation : la personne qui a fait le ménage est chargée du
    -- contrôle, elle remplit et envoie, une autre valide. Sans double
    -- validation, qui inspecte remplit et décide. Une personne partie de la
    -- maison n'est pas reprise (la garde refuserait).
    perform set_config('app.controle_rpc', '1', true);
    insert into public.controles (etablissement_id, chambre_id, intervention_id, sop_id, titre, pole, points, bloque,
                                  assignee, double_validation, photo_requise, origine, cle, created_by, statut_par)
    values (new.etablissement_id, new.chambre_id, new.id, v_sop.id,
            coalesce(nullif(left(btrim(v_sop.titre), 200), ''), 'Contrôle après ménage'), 'etages', v_points, array['chambre_prete'],
            case when coalesce(v_sop.controle_double_validation, false) then
              (select p.id from public.profiles p where p.id = new.assignee and new.etablissement_id = any (p.etablissement_ids))
            end,
            coalesce(v_sop.controle_double_validation, false), coalesce(v_sop.controle_photo_requise, false),
            'intervention', 'intervention:' || new.id || ':' || new.reprises,
            (select auth.uid())::text, (select auth.uid())::text)
    on conflict (cle) do nothing;
    perform set_config('app.controle_rpc', '', true);
    return null;
  end if;

  if old.statut = 'a_controler' and new.statut = 'a_faire' then
    perform set_config('app.controle_rpc', '1', true);
    perform set_config('app.controle_action', 'reprise', true);
    update public.controles c set
      statut = 'non_conforme',
      commentaire = coalesce(c.commentaire, left(new.motif, 1000)),
      valide_par = (select auth.uid())::text, valide_at = now(),
      statut_par = (select auth.uid())::text, statut_at = now()
    where c.intervention_id = new.id and c.statut in ('a_faire', 'en_cours', 'a_valider', 'bloque');
    perform set_config('app.controle_rpc', '', true);
    perform set_config('app.controle_action', '', true);
  elsif new.statut = 'annulee' then
    perform set_config('app.controle_rpc', '1', true);
    perform set_config('app.controle_action', 'annuler', true);
    update public.controles c set
      statut = 'annule',
      motif = left('Intervention annulée' || coalesce(' : ' || new.motif, ''), 500),
      statut_par = (select auth.uid())::text, statut_at = now()
    where c.intervention_id = new.id and c.statut in ('a_faire', 'en_cours', 'a_valider', 'bloque');
    perform set_config('app.controle_rpc', '', true);
    perform set_config('app.controle_action', '', true);
  end if;
  return null;
end;
$$;

revoke all on function public.interventions_controles() from public, anon, authenticated;

-- AFTER par ligne (le refus passe après la RLS), nommé pour partir avant la
-- dérivation du statut de la chambre et le journal.
drop trigger if exists trg_interventions_controles on public.interventions;
create trigger trg_interventions_controles
  after update of statut on public.interventions
  for each row execute function public.interventions_controles();

-- Chambre prête : une écriture directe de « propre » ou « inspectée »
-- (ancien front, file hors ligne) est refusée tant qu'un contrôle bloque.
-- Le statut dérivé des interventions (drapeau app.hotel_derive) et le
-- retour d'une chambre hors service passent : ils ne disent pas « prête »
-- sans que l'intervention l'ait été. Nommé pour partir avant le report vers
-- les interventions, qui pourrait créer le contrôle de l'intervention.
create or replace function public.chambres_controle_bloquant()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Le statut dérivé des interventions passe (une intervention à contrôler
  -- se lit « propre », et elle ne devient conforme qu'une fois le contrôle
  -- levé). Une écriture directe vers propre ou inspectée est refusée tant
  -- qu'un contrôle bloque, d'où qu'elle parte, hors service compris.
  if coalesce(current_setting('app.hotel_derive', true), '') = '1'
     or new.statut_menage is not distinct from old.statut_menage
     or new.statut_menage not in ('propre', 'inspectee') then
    return null;
  end if;
  if public.hotel_controles_bloquants(new.id) > 0 then
    raise exception 'CONTROLE_BLOQUANT: un contrôle bloque cette chambre ; faites-le valider ou demandez une dérogation à la direction'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke all on function public.chambres_controle_bloquant() from public, anon, authenticated;

drop trigger if exists trg_chambres_controle_bloquant on public.chambres;
create trigger trg_chambres_controle_bloquant
  after update of statut_menage on public.chambres
  for each row execute function public.chambres_controle_bloquant();

-- ── 7. Photos des contrôles : bucket privé ─────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('controles-photos', 'controles-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from storage.buckets b
     where b.id = 'controles-photos'
       and b.public = false
       and b.file_size_limit = 5242880
       and b.allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']
       and b.allowed_mime_types <@ array['image/jpeg', 'image/png', 'image/webp']
  ) then
    raise exception 'compartiment controles-photos absent, public ou hors gabarit : migration arrêtée';
  end if;
end $$;

-- Déposer et retirer : sur un contrôle encore en cours, par qui peut le
-- remplir. Lire : toute personne de l'établissement du contrôle (URL signée).
drop policy if exists controles_photos_insert on storage.objects;
create policy controles_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'controles-photos'
    and name ~ '^[^/]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
    and exists (
      select 1 from public.controles c
       where c.etablissement_id = split_part(name, '/', 1)
         and c.id::text = split_part(name, '/', 2)
         and c.statut in ('a_faire', 'en_cours')
         and public.user_can_access_etab(c.etablissement_id)
         and ((select public.controles_peut_gerer()) or c.assignee = (select auth.uid())::text)
    )
  );

drop policy if exists controles_photos_select on storage.objects;
create policy controles_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'controles-photos'
    and exists (
      select 1 from public.controles c
       where c.etablissement_id = split_part(name, '/', 1)
         and c.id::text = split_part(name, '/', 2)
         and public.user_can_access_etab(c.etablissement_id)
    )
  );

drop policy if exists controles_photos_delete on storage.objects;
create policy controles_photos_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'controles-photos'
    and exists (
      select 1 from public.controles c
       where c.etablissement_id = split_part(name, '/', 1)
         and c.id::text = split_part(name, '/', 2)
         and c.statut in ('a_faire', 'en_cours')
         and public.user_can_access_etab(c.etablissement_id)
         and ((select public.controles_peut_gerer()) or c.assignee = (select auth.uid())::text)
    )
  );

-- ── 8. Realtime ────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'controles'
  ) then
    alter publication supabase_realtime add table public.controles;
  end if;
end $$;
