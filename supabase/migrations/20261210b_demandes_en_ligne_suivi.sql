-- ============================================================================
-- Demandes en ligne : issue de chaque demande, purge à 30 jours.
-- Suite de 20261210_reservations_en_ligne_garde.sql (structure seulement ; la
-- tâche de purge et les règles de veille sont dans 20261210c).
--
-- Chaque ligne du journal spa_demandes_en_ligne reçoit sa nature (spa, table)
-- à l'inscription, puis son issue : reservee, refusee (refus métier : créneau
-- pris, complet, fermé) ou echec (erreur du serveur, le visiteur a vu un
-- message d'erreur et rien n'a été posé). Une demande en échec ne compte plus
-- dans les plafonds : pendant une panne, le visiteur qui réessaie n'est plus
-- refusé pour abus. Deux bornes larges comptent tout, échecs compris (20 par
-- heure et par adresse, 300 par jour et par maison) : le journal ne se
-- remplit pas sans fin pendant une panne. Une ligne sans issue compte (lignes
-- d'avant ce fichier, issue qui n'a pas pu être notée).
--
-- demande_en_ligne_inscrire remplace demande_en_ligne_admettre, qui reste en
-- place tant que spa-mailer v18 l'appelle (expand) ; elle sera retirée par
-- une migration à part, après la mise en ligne de v19.
-- demandes_en_ligne_purger efface les lignes de plus de 30 jours.
--
-- Ordre de mise en ligne : ce fichier, puis 20261210c, puis spa-mailer v19,
-- puis alerts-evaluator. Avant v19, rien ne change pour les visiteurs.
-- Idempotent : se rejoue sans effet.
-- Retour arrière : 20261210b_demandes_en_ligne_suivi.rollback.sql.
-- ============================================================================

alter table public.spa_demandes_en_ligne
  add column if not exists nature     text check (nature in ('spa', 'table')),
  add column if not exists issue      text check (issue in ('reservee', 'refusee', 'echec')),
  add column if not exists conclue_at timestamptz;

comment on column public.spa_demandes_en_ligne.nature is
  'spa ou table ; null pour les lignes d''avant 20261210b.';
comment on column public.spa_demandes_en_ligne.issue is
  'reservee, refusee (refus métier) ou echec (erreur du serveur) ; null tant que la demande n''est pas conclue. Une demande en échec ne compte que dans les bornes larges.';

-- ─────────────────────────────────────────────────────────────────────────────
-- Inscription : plafonds comptés et demande inscrite d'un seul geste, sous
-- verrou par maison. Rend { reponse: 'ok', id } ou { reponse: 'maison' | 'ip'
-- | 'email' | 'invalide' }.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.demande_en_ligne_inscrire(
  p_etablissement_id          text,
  p_nature                    text,
  p_ip_hash                   text,
  p_email                     text,
  p_plafond_ip_heure          integer default 5,
  p_plafond_email_jour        integer default 3,
  p_plafond_maison_heure      integer default 30,
  p_plafond_maison_jour       integer default 100,
  p_plafond_ip_heure_total    integer default 20,
  p_plafond_maison_jour_total integer default 300
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_heure integer;
  v_jour  integer;
  v_total integer;
  v_n     integer;
  v_id    bigint;
begin
  if nullif(btrim(coalesce(p_etablissement_id, '')), '') is null
     or p_nature is null or p_nature not in ('spa', 'table')
     or v_email is null
     or (p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$') then
    return jsonb_build_object('reponse', 'invalide');
  end if;

  -- Une inscription à la fois par maison : deux demandes simultanées ne
  -- passent pas toutes deux sous un plafond.
  perform pg_advisory_xact_lock(hashtext('demandes_en_ligne:' || p_etablissement_id));

  -- Une demande en échec ne compte que dans les bornes larges (v_total).
  select count(*) filter (where d.issue is distinct from 'echec'
                            and d.created_at > now() - interval '1 hour'),
         count(*) filter (where d.issue is distinct from 'echec'),
         count(*)
    into v_heure, v_jour, v_total
    from public.spa_demandes_en_ligne d
   where d.etablissement_id = p_etablissement_id
     and d.created_at > now() - interval '24 hours';
  if v_heure >= greatest(coalesce(p_plafond_maison_heure, 30), 0)
     or v_jour >= greatest(coalesce(p_plafond_maison_jour, 100), 0)
     or v_total >= greatest(coalesce(p_plafond_maison_jour_total, 300), 0) then
    return jsonb_build_object('reponse', 'maison');
  end if;

  if p_ip_hash is not null then
    select count(*) filter (where d.issue is distinct from 'echec'), count(*)
      into v_n, v_total
      from public.spa_demandes_en_ligne d
     where d.ip_hash = p_ip_hash
       and d.created_at > now() - interval '1 hour';
    if v_n >= greatest(coalesce(p_plafond_ip_heure, 5), 0)
       or v_total >= greatest(coalesce(p_plafond_ip_heure_total, 20), 0) then
      return jsonb_build_object('reponse', 'ip');
    end if;
  end if;

  select count(*) into v_n
    from public.spa_demandes_en_ligne d
   where d.email = v_email
     and d.created_at > now() - interval '24 hours'
     and d.issue is distinct from 'echec';
  if v_n >= greatest(coalesce(p_plafond_email_jour, 3), 0) then
    return jsonb_build_object('reponse', 'email');
  end if;

  insert into public.spa_demandes_en_ligne (etablissement_id, nature, ip_hash, email)
  values (p_etablissement_id, p_nature, p_ip_hash, v_email)
  returning id into v_id;
  return jsonb_build_object('reponse', 'ok', 'id', v_id);
end $$;

revoke all on function public.demande_en_ligne_inscrire(text, text, text, text, integer, integer, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.demande_en_ligne_inscrire(text, text, text, text, integer, integer, integer, integer, integer, integer)
  to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Issue d'une demande : la première posée est la seule gardée.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.demande_en_ligne_conclure(p_id bigint, p_issue text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_id is null or p_issue is null or p_issue not in ('reservee', 'refusee', 'echec') then
    return false;
  end if;
  update public.spa_demandes_en_ligne
     set issue = p_issue, conclue_at = now()
   where id = p_id
     and issue is null;
  return found;
end $$;

revoke all on function public.demande_en_ligne_conclure(bigint, text)
  from public, anon, authenticated;
grant execute on function public.demande_en_ligne_conclure(bigint, text)
  to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Purge : les lignes de plus de 30 jours (nLPD). Trente jours suffisent aux
-- plafonds (24 heures au plus) et à une relecture du mois écoulé. Appelée
-- chaque nuit par la tâche pg_cron de 20261210c ; rend le nombre de lignes
-- effacées.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.demandes_en_ligne_purger()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  delete from public.spa_demandes_en_ligne
   where created_at < now() - interval '30 days';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.demandes_en_ligne_purger()
  from public, anon, authenticated, service_role;
