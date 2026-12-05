-- ============================================================================
-- Caisse : mode formation d'une maison (03.12.2026)
-- ============================================================================
-- Une maison qui apprend la caisse en doublon de son ancien système (Woodland
-- Village, à côté de Lightspeed) vend pour s'exercer : rien de ce qui est
-- saisi ne doit compter. Le mode test de la v6 le fait déjà, mais poste par
-- poste, pour 24 heures, et seul un responsable l'ouvre. Le mode formation le
-- pose sur toute la maison, sans échéance, jusqu'au vrai démarrage :
--   - caisse_formation : une ligne = la maison est en formation ;
--   - caisse_test_actif : vrai pour tout poste d'une maison en formation,
--     sans clé ; tout le chemin du mode test (ouverture, envoi, encaissement,
--     purge de 24 heures) sert tel quel ;
--   - trg_caisse_ticket_formation : dans une maison en formation, tout ticket
--     créé est un ticket de test. Il passe avant la garde v6
--     (trg_caisse_ticket_garde_test, ordre alphabétique) : un ticket créé par
--     une fonction de la base devient un ticket de test, un ticket inséré par
--     l'API est refusé par cette garde, comme tout ticket de test qui ne vient
--     pas de la base ;
--   - caisse_formation_regler : le consultant seul ouvre et ferme la
--     formation (sinon, quiconque règle la caisse pourrait faire disparaître
--     des ventes réelles). À la fin, les tickets de test de la maison sont
--     vidés. Chaque geste laisse une ligne au journal du mode test.
-- Ce qui ne change pas : aucune ligne réelle n'est touchée, les tickets
-- d'avant gardent leur drapeau, aucune donnée n'est semée.
-- Compatible avec le front en ligne : sans ligne dans caisse_formation, la
-- base se comporte exactement comme avant.
-- Retour arrière : 20261203_caisse_formation.rollback.sql.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. La maison en formation
-- ----------------------------------------------------------------------------
create table if not exists public.caisse_formation (
  etablissement_id text        primary key references public.etablissements(id) on delete cascade,
  depuis           timestamptz not null default now(),
  -- set null + nom copié : la trace survit au départ de la personne.
  par              text        references public.profiles(id) on delete set null,
  par_nom          text
);

create index if not exists idx_caisse_formation_par on public.caisse_formation(par);

alter table public.caisse_formation enable row level security;

-- Lecture seule pour l'API (TRUNCATE compris : la RLS ne le couvre pas).
revoke all on public.caisse_formation from public, anon, authenticated;
grant select on public.caisse_formation to authenticated;

drop policy if exists caisse_formation_select on public.caisse_formation;
create policy caisse_formation_select on public.caisse_formation
  for select to authenticated
  using (user_can_access_etab(etablissement_id));

comment on table public.caisse_formation is
  'Caisse : maisons en formation (tous les tickets sont des tickets de test, aucune coordonnée légale demandée). Écriture par caisse_formation_regler seulement (consultant).';

-- ----------------------------------------------------------------------------
-- 2. Journal : deux gestes de plus
-- ----------------------------------------------------------------------------
alter table public.caisse_tests_journal drop constraint if exists caisse_tests_journal_action_check;
alter table public.caisse_tests_journal
  add constraint caisse_tests_journal_action_check
  check (action in ('entree', 'sortie', 'purge', 'formation_debut', 'formation_fin'));

-- ----------------------------------------------------------------------------
-- 3. Le mode test d'un poste est-il actif ?
-- ----------------------------------------------------------------------------
-- Corps v6 repris à l'identique, une branche ajoutée en tête : dans une
-- maison en formation, tout poste est en mode test, sans clé ni échéance.
create or replace function public.caisse_test_actif(p_etablissement_id text, p_poste text, p_cle text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text;
  v_quand  timestamptz;
  v_cle    text;
begin
  if p_etablissement_id is not null
     and exists (select 1 from public.caisse_formation f where f.etablissement_id = p_etablissement_id) then
    return true;
  end if;
  if p_etablissement_id is null
     or nullif(btrim(coalesce(p_poste, '')), '') is null
     or nullif(btrim(coalesce(p_cle, '')), '') is null then
    return false;
  end if;
  select j.action, j.created_at, j.poste_cle into v_action, v_quand, v_cle
    from public.caisse_tests_journal j
   where j.etablissement_id = p_etablissement_id
     and j.poste = p_poste
     and j.action in ('entree', 'sortie')
   order by j.created_at desc, j.id desc
   limit 1;
  return coalesce(
    v_action = 'entree'
    and v_quand > now() - interval '24 hours'
    and v_cle = encode(sha256(convert_to(p_cle, 'UTF8')), 'hex'),
    false);
end;
$$;

revoke all on function public.caisse_test_actif(text, text, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Tout ticket d'une maison en formation est un ticket de test
-- ----------------------------------------------------------------------------
create or replace function public.caisse_ticket_formation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not new.test
     and exists (select 1 from public.caisse_formation f where f.etablissement_id = new.etablissement_id) then
    new.test := true;
  end if;
  return new;
end;
$$;

revoke all on function public.caisse_ticket_formation() from public, anon, authenticated;

drop trigger if exists trg_caisse_ticket_formation on public.caisse_tickets;
create trigger trg_caisse_ticket_formation
  before insert on public.caisse_tickets
  for each row execute function public.caisse_ticket_formation();

-- ----------------------------------------------------------------------------
-- 5. Ouvrir et fermer la formation (consultant)
-- ----------------------------------------------------------------------------
-- Idempotente : ouvrir une formation ouverte, ou fermer une formation fermée,
-- ne change rien et n'écrit rien. Fermer vide les tickets de test de la
-- maison (ouverts compris : ce sont des exercices).
create or replace function public.caisse_formation_regler(p_etablissement_id text, p_actif boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ok    boolean;
  v_role  text;
  v_uid   text := auth.uid()::text;
  v_nom   text;
  v_ligne public.caisse_formation%rowtype;
  v_purge jsonb := null;
begin
  v_ok := public.caisse_peut_utiliser(p_etablissement_id);
  v_role := current_user_role();
  if v_ok is not true or v_uid is null or coalesce(v_role, '') <> 'consultant' then
    raise exception 'caisse: formation reservee au consultant' using errcode = '42501';
  end if;
  if p_actif is null then
    raise exception 'caisse: choix de formation invalide';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('caisse_formation:' || p_etablissement_id, 0));

  select * into v_ligne from public.caisse_formation f where f.etablissement_id = p_etablissement_id;
  select nullif(btrim(concat_ws(' ', p.prenom, p.nom)), '') into v_nom
    from public.profiles p where p.id = v_uid;

  if p_actif and v_ligne.etablissement_id is null then
    insert into public.caisse_formation (etablissement_id, par, par_nom)
    values (p_etablissement_id, v_uid, v_nom)
    returning * into v_ligne;
    insert into public.caisse_tests_journal
      (etablissement_id, auteur, auteur_nom, auteur_role, poste, action)
    values (p_etablissement_id, v_uid, v_nom, v_role, 'maison', 'formation_debut');
  elsif not p_actif and v_ligne.etablissement_id is not null then
    delete from public.caisse_formation f where f.etablissement_id = p_etablissement_id;
    insert into public.caisse_tests_journal
      (etablissement_id, auteur, auteur_nom, auteur_role, poste, action)
    values (p_etablissement_id, v_uid, v_nom, v_role, 'maison', 'formation_fin');
    v_purge := public.caisse_purger_tests_interne(p_etablissement_id, null, v_uid, 'maison', false);
    v_ligne := null;
  end if;

  return jsonb_build_object(
    'actif', v_ligne.etablissement_id is not null,
    'depuis', v_ligne.depuis,
    'purge', v_purge);
end;
$$;

comment on function public.caisse_formation_regler(text, boolean) is
  'Caisse : ouvre (p_actif) ou ferme la formation d''une maison, consultant seulement. Fermer vide les tickets de test de la maison. Trace au journal du mode test.';

revoke execute on function public.caisse_formation_regler(text, boolean) from public, anon, authenticated;
grant  execute on function public.caisse_formation_regler(text, boolean) to authenticated;

commit;
