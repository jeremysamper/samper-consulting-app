-- ════════════════════════════════════════════════════════════════════════════
-- Remplacer un absent (lot RH-R1, 05.12.2026)
-- ════════════════════════════════════════════════════════════════════════════
-- Un chef ouvre un horaire du jour ou à venir dans le Planning et touche
-- « Remplacer ». La base calcule les remplaçants possibles, le chef envoie la
-- proposition à une ou plusieurs personnes (message interne), le premier qui
-- accepte l'emporte, le chef valide : l'horaire passe au remplaçant.
--
-- Un chef : compte qui a le droit Modifier du Planning dans la maison,
-- user_peut_gerer('planning', consultant, patron, resp_cuisine, gouvernante),
-- la garde des policies de shifts depuis 20261127_roles_hotel_droits.
--
-- Fonction à activer par maison : clé « remplacements » de
-- etablissements.modules_actifs. NULL (tous les modules standard) ne l'allume
-- pas : comme les modules opt-in du front (moduleConfig.optInModuleKeys), elle
-- n'existe que dans une maison qui l'a cochée. Les RPC qui créent une demande
-- ou listent les candidats refusent ailleurs (42501).
--
-- Tables : remplacement_demandes (une par horaire à couvrir, l'absent et le
-- créneau gardés pour l'historique) et remplacement_propositions (une par
-- personne sollicitée). Écriture par les RPC seulement : aucune policy
-- d'écriture, droits de table retirés, lecture sous RLS scopée par maison.
--
-- RPC (SECURITY DEFINER, search_path vide, auth.uid()::text) :
--   remplacement_candidats(shift)              chef : candidats et raisons
--   remplacement_proposer(shift, ids, message) chef : demande et messages
--   remplacement_repondre(proposition, bool)   la personne sollicitée
--   remplacement_valider(demande)              chef : l'horaire change de main
--   remplacement_annuler(demande)              chef, tant que non validée
-- Fonctions internes (aucun droit d'exécution pour l'app) :
--   remplacement_actif, remplacement_garde_chef, remplacement_evaluer,
--   remplacement_nom, remplacement_creneau, remplacement_message.
--
-- Règles des candidats (remplacement_evaluer) :
--   - même maison, compte actif (profiles.actif is not false), rôle non vide,
--     ni consultant ni compte de pointage partagé (pointage_postes) ;
--   - même groupe de planning que la personne absente (planning_groupe_de) ;
--     sans groupe, même rôle ;
--   - écarté : pas de compte de connexion, absence acceptée ce jour, horaire
--     qui chevauche (toutes maisons), repos de moins de 11 h avant ou après
--     avec un horaire d'un autre jour ; le service coupé (deux horaires du
--     même jour sans chevauchement) reste permis ;
--   - avertissement, jamais blocage : heures de la semaine (lundi à dimanche,
--     dans la maison) plus le créneau au-delà du contrat (contrats_travail :
--     heures_semaine x taux / 100), pas de contrat, demande de congé en
--     attente.
-- Durée d'un horaire : la règle de dureeHoraire.js (fin avant le début : le
-- lendemain ; fin égale au début : 0 ; pause déduite).
--
-- Concurrence : remplacement_repondre verrouille la demande (for update) avant
-- la proposition ; deux acceptations simultanées passent l'une après l'autre,
-- la seconde trouve la demande pourvue. remplacement_proposer verrouille
-- l'horaire ; un index unique partiel garde une seule demande ouverte par
-- horaire.
--
-- Clés étrangères :
--   - shift_id vers shifts on delete set null : la demande garde le créneau
--     (date, debut, fin, poste) et la personne d'origine. La vitrine Démo
--     (vitrine.avancer, vitrine.effacer) écrit shifts sous
--     session_replication_role = replica : aucune action référentielle ne part
--     alors, son cron ne peut pas échouer sur ces clés. Un horaire semé dont la
--     date avance après la demande n'est plus « inchangé » : la validation le
--     refuse (« L'horaire a changé »).
--   - absent_id, remplacant_id, candidat_id vers profiles on delete restrict :
--     historique RH, comme les sept clés de 20261203_historiques_rh_restrict.
--   - etablissement_id on delete cascade, comme echanges_horaires.
--
-- Expand seul : deux tables, neuf fonctions, deux tables ajoutées à la
-- publication temps réel. Rien d'existant n'est modifié. Le front déployé ne
-- lit rien de neuf. Idempotente, rejouable.
-- Retour arrière : 20261205_rh_remplacement.rollback.sql.
-- ════════════════════════════════════════════════════════════════════════════

begin;

set local lock_timeout = '3s';

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------
create table if not exists public.remplacement_demandes (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  shift_id         text        references public.shifts(id) on delete set null,
  absent_id        text        not null references public.profiles(id) on delete restrict,
  jour             date        not null,
  debut            time        not null,
  fin              time        not null,
  poste            text,
  statut           text        not null default 'ouverte'
                               check (statut in ('ouverte', 'acceptee', 'validee', 'annulee')),
  remplacant_id    text        references public.profiles(id) on delete restrict,
  message          text        check (message is null or char_length(message) <= 300),
  cree_par         text        not null,
  accepte_le       timestamptz,
  valide_par       text,
  valide_le        timestamptz,
  annule_par       text,
  annule_le        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint remplacement_demandes_remplacant_present
    check (statut not in ('acceptee', 'validee') or remplacant_id is not null)
);

comment on table public.remplacement_demandes is
  'Remplacer un absent (RH-R1) : une demande par horaire à couvrir. La personne d''origine et le créneau restent après la validation. Écriture par les fonctions remplacement_* seulement.';

create table if not exists public.remplacement_propositions (
  id               uuid        primary key default gen_random_uuid(),
  demande_id       uuid        not null references public.remplacement_demandes(id) on delete cascade,
  etablissement_id text        not null references public.etablissements(id) on delete cascade,
  candidat_id      text        not null references public.profiles(id) on delete restrict,
  statut           text        not null default 'envoyee'
                               check (statut in ('envoyee', 'acceptee', 'refusee', 'fermee')),
  raisons          jsonb       not null default '{}'::jsonb,
  repondu_le       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint remplacement_propositions_une_par_personne unique (demande_id, candidat_id)
);

comment on table public.remplacement_propositions is
  'Remplacer un absent (RH-R1) : une proposition par personne sollicitée, avec ses raisons au moment de l''envoi. Écriture par les fonctions remplacement_* seulement.';

-- ----------------------------------------------------------------------------
-- 2. Index (chaque clé étrangère, lectures de l'écran, une demande ouverte)
-- ----------------------------------------------------------------------------
create index if not exists remplacement_demandes_etab_statut_idx
  on public.remplacement_demandes (etablissement_id, statut);
create index if not exists remplacement_demandes_shift_idx
  on public.remplacement_demandes (shift_id);
create index if not exists remplacement_demandes_absent_idx
  on public.remplacement_demandes (absent_id);
create index if not exists remplacement_demandes_remplacant_idx
  on public.remplacement_demandes (remplacant_id);
create unique index if not exists remplacement_demandes_une_ouverte_par_horaire
  on public.remplacement_demandes (shift_id) where statut in ('ouverte', 'acceptee');
create index if not exists remplacement_propositions_etab_idx
  on public.remplacement_propositions (etablissement_id);
create index if not exists remplacement_propositions_candidat_idx
  on public.remplacement_propositions (candidat_id, statut);

-- ----------------------------------------------------------------------------
-- 3. Droits et RLS : lecture seule, refus par défaut
-- ----------------------------------------------------------------------------
alter table public.remplacement_demandes enable row level security;
alter table public.remplacement_propositions enable row level security;

revoke all on table public.remplacement_demandes from public, anon, authenticated;
revoke all on table public.remplacement_propositions from public, anon, authenticated;
grant select on table public.remplacement_demandes to authenticated;
grant select on table public.remplacement_propositions to authenticated;

-- Propositions : la personne sollicitée voit les siennes, le chef celles de sa
-- maison. Aucune lecture de remplacement_demandes ici (pas de boucle de RLS).
drop policy if exists remplacement_propositions_select on public.remplacement_propositions;
create policy remplacement_propositions_select on public.remplacement_propositions
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (
      candidat_id = (select auth.uid())::text
      or (select public.user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante']))
    )
  );

-- Demandes : le chef de la maison, la personne absente, le remplaçant, et
-- chaque personne sollicitée (par sa proposition, lue sous sa propre RLS).
drop policy if exists remplacement_demandes_select on public.remplacement_demandes;
create policy remplacement_demandes_select on public.remplacement_demandes
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (
      absent_id = (select auth.uid())::text
      or remplacant_id = (select auth.uid())::text
      or (select public.user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante']))
      or exists (
        select 1 from public.remplacement_propositions p
         where p.demande_id = remplacement_demandes.id
           and p.candidat_id = (select auth.uid())::text
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Fonctions internes
-- ----------------------------------------------------------------------------

-- La maison a-t-elle coché « remplacements » ? NULL (modules standard) : non.
create or replace function public.remplacement_actif(p_etab text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce((
    select e.modules_actifs is not null and 'remplacements' = any (e.modules_actifs)
      from public.etablissements e
     where e.id = p_etab), false);
$fn$;

comment on function public.remplacement_actif(text) is
  'Remplacer un absent : vrai quand la maison a coché la clé remplacements dans modules_actifs. Interne.';

-- Garde du chef : membre actif de la maison avec le droit Modifier du Planning.
-- Chaque terme est ramené à un booléen : un rôle nul ne rend pas la garde muette.
create or replace function public.remplacement_garde_chef(p_etab text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if (select auth.uid()) is null
     or not coalesce(public.user_can_access_etab(p_etab), false)
     or not coalesce(public.user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante']), false) then
    raise exception 'Seules les personnes qui gèrent le planning remplacent un absent.' using errcode = '42501';
  end if;
end;
$fn$;

-- Nom affiché dans les messages : prénom et nom, sinon « un collègue ».
create or replace function public.remplacement_nom(p_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    (select nullif(btrim(coalesce(p.prenom, '') || ' ' || coalesce(p.nom, '')), '')
       from public.profiles p where p.id = p_id),
    'un collègue');
$fn$;

-- « samedi 06.12 de 09:00 à 17:00 »
create or replace function public.remplacement_creneau(p_jour date, p_debut time, p_fin time)
returns text
language sql
immutable
set search_path = ''
as $fn$
  select (array['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'])[extract(dow from p_jour)::int + 1]
         || ' ' || to_char(p_jour, 'DD.MM')
         || ' de ' || to_char(p_debut, 'HH24:MI') || ' à ' || to_char(p_fin, 'HH24:MI');
$fn$;

-- Message interne, mêmes conditions que la policy pm_insert : expéditeur et
-- destinataire différents, destinataire actif. Un envoi impossible ne bloque
-- jamais le geste : la demande reste lisible dans le Planning.
create or replace function public.remplacement_message(p_de text, p_a text, p_texte text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
begin
  if p_de is null or p_a is null or p_de = p_a or coalesce(btrim(p_texte), '') = '' then
    return;
  end if;
  if not exists (select 1 from public.profiles r where r.id = p_a and r.actif is not false) then
    return;
  end if;
  insert into public.private_messages (recipient_id, sender_id, message)
  values (p_a, p_de, left(p_texte, 4000));
end;
$fn$;

-- Candidats d'un horaire, avec raisons, blocages et avertissements (codes : le
-- front écrit les phrases). Ne lit que la base, n'écrit rien.
create or replace function public.remplacement_evaluer(p_shift_id text, p_candidat text default null)
returns table (
  candidat_id    text,
  eligible       boolean,
  groupe         text,
  heures_semaine numeric,
  heures_apres   numeric,
  heures_contrat numeric,
  raisons        jsonb,
  blocages       jsonb,
  avertissements jsonb
)
language sql
stable
security definer
set search_path = ''
as $fn$
  with s as (
    select sh.id,
           sh.etablissement_id as etab,
           sh.user_id as absent,
           sh.date as jour,
           sh.date + sh.debut as t0,
           sh.date + sh.fin + case when sh.fin < sh.debut then interval '1 day' else interval '0 day' end as t1,
           greatest(0::numeric, extract(epoch from (sh.fin - sh.debut))::numeric / 60
                    + case when sh.fin < sh.debut then 1440 else 0 end - coalesce(sh.pause, 0)) as minutes,
           public.planning_groupe_de(sh.user_id, sh.etablissement_id) as groupe_id,
           (select p.role from public.profiles p where p.id = sh.user_id) as role_absent,
           sh.date - (extract(isodow from sh.date)::int - 1) as lundi
      from public.shifts sh
     where sh.id = p_shift_id
  ),
  m as (
    select p.id, p.role, public.planning_groupe_de(p.id, s.etab) as groupe_id
      from public.profiles p, s
     where s.etab = any (p.etablissement_ids)
       and p.id <> s.absent
       and p.actif is not false
       and coalesce(p.role, '') not in ('', 'consultant')
       and (p_candidat is null or p.id = p_candidat)
       and not exists (
         select 1 from public.pointage_postes pp
          where pp.user_id = p.id and pp.etablissement_id = s.etab)
  ),
  mg as (
    select m.* from m, s
     where (s.groupe_id is not null and m.groupe_id = s.groupe_id)
        or (s.groupe_id is null and m.groupe_id is null and m.role is not distinct from s.role_absent)
  ),
  autres as (
    select o.user_id,
           o.date,
           o.debut,
           o.fin,
           o.date + o.debut as t0,
           o.date + o.fin + case when o.fin < o.debut then interval '1 day' else interval '0 day' end as t1
      from public.shifts o, s
     where o.user_id in (select mg.id from mg)
       and o.id <> s.id
       and o.date between s.jour - 1 and s.jour + 1
  ),
  semaine as (
    select o.user_id,
           sum(greatest(0::numeric, extract(epoch from (o.fin - o.debut))::numeric / 60
                        + case when o.fin < o.debut then 1440 else 0 end - coalesce(o.pause, 0))) as minutes
      from public.shifts o, s
     where o.user_id in (select mg.id from mg)
       and o.etablissement_id = s.etab
       and o.id <> s.id
       and o.date between s.lundi and s.lundi + 6
     group by o.user_id
  ),
  pp as (
    select mg.id,
           (select g.nom from public.planning_groupes g where g.id = mg.groupe_id) as groupe,
           exists (select 1 from auth.users u where u.id::text = mg.id) as a_compte,
           exists (select 1 from public.absences a, s
                    where a.user_id = mg.id and a.statut = 'acceptee'
                      and s.jour between a.date_debut and a.date_fin) as absent_ce_jour,
           exists (select 1 from public.absences a, s
                    where a.user_id = mg.id and a.statut = 'demande'
                      and s.jour between a.date_debut and a.date_fin) as demande_ce_jour,
           (select jsonb_agg(jsonb_build_object('debut', to_char(o.debut, 'HH24:MI'), 'fin', to_char(o.fin, 'HH24:MI')) order by o.t0)
              from autres o, s
             where o.user_id = mg.id and o.t0 < s.t1 and s.t0 < o.t1) as chevauchements,
           (select extract(epoch from (s.t0 - max(o.t1))) / 3600
              from autres o, s
             where o.user_id = mg.id and o.date <> s.jour and o.t1 <= s.t0
             group by s.t0) as repos_avant,
           (select extract(epoch from (min(o.t0) - s.t1)) / 3600
              from autres o, s
             where o.user_id = mg.id and o.date <> s.jour and o.t0 >= s.t1
             group by s.t1) as repos_apres,
           coalesce((select w.minutes from semaine w where w.user_id = mg.id), 0) as minutes_semaine,
           (select c.heures_semaine * c.taux / 100
              from public.contrats_travail c, s
             where c.profile_id = mg.id and c.etablissement_id = s.etab
               and c.debut <= s.jour and (c.fin is null or c.fin >= s.jour)
             order by c.debut desc
             limit 1) as heures_contrat
      from mg
  ),
  calc as (
    select pp.*,
           round(pp.minutes_semaine / 60, 2) as h_semaine,
           round((pp.minutes_semaine + s.minutes) / 60, 2) as h_apres,
           s.groupe_id as groupe_absent,
           (case when not pp.a_compte then jsonb_build_array(jsonb_build_object('code', 'sans_compte')) else '[]'::jsonb end)
           || (case when pp.absent_ce_jour then jsonb_build_array(jsonb_build_object('code', 'absence')) else '[]'::jsonb end)
           || (case when pp.chevauchements is not null
                    then jsonb_build_array(jsonb_build_object('code', 'chevauchement', 'horaires', pp.chevauchements))
                    else '[]'::jsonb end)
           || (case when pp.repos_avant < 11
                    then jsonb_build_array(jsonb_build_object('code', 'repos_avant', 'heures', round(pp.repos_avant::numeric, 1)))
                    else '[]'::jsonb end)
           || (case when pp.repos_apres < 11
                    then jsonb_build_array(jsonb_build_object('code', 'repos_apres', 'heures', round(pp.repos_apres::numeric, 1)))
                    else '[]'::jsonb end) as blocs
      from pp, s
  )
  select calc.id,
         calc.blocs = '[]'::jsonb,
         calc.groupe,
         calc.h_semaine,
         calc.h_apres,
         calc.heures_contrat,
         jsonb_build_array(case when calc.groupe_absent is not null
                                then jsonb_build_object('code', 'meme_groupe', 'groupe', calc.groupe)
                                else jsonb_build_object('code', 'meme_role') end)
         || (case when calc.blocs = '[]'::jsonb
                  then jsonb_build_array(jsonb_build_object('code', 'libre'), jsonb_build_object('code', 'repos_ok'))
                  else '[]'::jsonb end)
         || jsonb_build_array(jsonb_build_object('code', 'heures', 'heures', calc.h_semaine, 'contrat', calc.heures_contrat)),
         calc.blocs,
         (case when calc.demande_ce_jour then jsonb_build_array(jsonb_build_object('code', 'demande_conge')) else '[]'::jsonb end)
         || (case when calc.heures_contrat is null then jsonb_build_array(jsonb_build_object('code', 'sans_contrat'))
                  when calc.h_apres > calc.heures_contrat
                  then jsonb_build_array(jsonb_build_object('code', 'heures_depassees', 'heures', calc.h_apres, 'contrat', calc.heures_contrat))
                  else '[]'::jsonb end)
    from calc;
$fn$;

comment on function public.remplacement_evaluer(text, text) is
  'Remplacer un absent : candidats d''un horaire (même maison et même groupe), raisons, blocages (compte, absence, chevauchement, repos de 11 h) et avertissements (heures du contrat). Interne.';

-- ----------------------------------------------------------------------------
-- 5. RPC de l'app
-- ----------------------------------------------------------------------------

-- Candidats d'un horaire et demande en cours, pour la fenêtre « Remplacer ».
create or replace function public.remplacement_candidats(p_shift_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_s public.shifts;
  v_demande_id uuid;
begin
  select * into v_s from public.shifts where id = p_shift_id;
  if v_s.id is null then
    raise exception 'Horaire introuvable.' using errcode = 'P0002';
  end if;
  perform public.remplacement_garde_chef(v_s.etablissement_id);
  if not public.remplacement_actif(v_s.etablissement_id) then
    raise exception 'Remplacer un absent n''est pas activé dans cet établissement.' using errcode = '42501';
  end if;

  select d.id into v_demande_id
    from public.remplacement_demandes d
   where d.shift_id = v_s.id and d.statut in ('ouverte', 'acceptee');

  return jsonb_build_object(
    'shift', jsonb_build_object(
      'id', v_s.id,
      'date', v_s.date,
      'debut', to_char(v_s.debut, 'HH24:MI'),
      'fin', to_char(v_s.fin, 'HH24:MI'),
      'poste', v_s.poste,
      'absent_id', v_s.user_id,
      'passe', v_s.date < (now() at time zone 'Europe/Zurich')::date,
      'pointe', v_s.pointage_debut is not null),
    'demande', (select to_jsonb(d) from public.remplacement_demandes d where d.id = v_demande_id),
    'propositions', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'candidat_id', p.candidat_id, 'statut', p.statut, 'repondu_le', p.repondu_le) order by p.created_at)
        from public.remplacement_propositions p where p.demande_id = v_demande_id), '[]'::jsonb),
    'candidats', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.eligible desc, e.heures_semaine, e.candidat_id)
        from public.remplacement_evaluer(v_s.id) e), '[]'::jsonb)
  );
end;
$fn$;

-- Envoyer la proposition à une ou plusieurs personnes. Une demande ouverte du
-- même horaire reçoit les nouvelles personnes ; une demande déjà acceptée
-- refuse (valider ou annuler d'abord). Rend l'identifiant de la demande.
create or replace function public.remplacement_proposer(p_shift_id text, p_candidats text[], p_message text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_uid text := (select auth.uid())::text;
  v_s public.shifts;
  v_d public.remplacement_demandes;
  v_ids text[];
  v_id text;
  v_e record;
  v_texte text;
  v_note text := nullif(btrim(coalesce(p_message, '')), '');
begin
  select * into v_s from public.shifts where id = p_shift_id for update;
  if v_s.id is null then
    raise exception 'Horaire introuvable.' using errcode = 'P0002';
  end if;
  perform public.remplacement_garde_chef(v_s.etablissement_id);
  if not public.remplacement_actif(v_s.etablissement_id) then
    raise exception 'Remplacer un absent n''est pas activé dans cet établissement.' using errcode = '42501';
  end if;
  if v_s.date < (now() at time zone 'Europe/Zurich')::date then
    raise exception 'Cet horaire est passé.' using errcode = '22023';
  end if;
  if v_s.pointage_debut is not null then
    raise exception 'Cet horaire est déjà pointé.' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Le message dépasse 300 caractères.' using errcode = '22023';
  end if;

  select array_agg(distinct x) into v_ids
    from unnest(coalesce(p_candidats, array[]::text[])) as x
   where coalesce(btrim(x), '') <> '';
  if v_ids is null or cardinality(v_ids) = 0 then
    raise exception 'Choisissez au moins une personne.' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 20 then
    raise exception 'Vingt personnes au plus par envoi.' using errcode = '22023';
  end if;

  foreach v_id in array v_ids loop
    select * into v_e from public.remplacement_evaluer(v_s.id, v_id);
    if v_e.candidat_id is null or not v_e.eligible then
      raise exception '% n''est pas disponible pour ce remplacement.', public.remplacement_nom(v_id) using errcode = '22023';
    end if;
  end loop;

  select * into v_d
    from public.remplacement_demandes d
   where d.shift_id = v_s.id and d.statut in ('ouverte', 'acceptee')
   for update;
  if v_d.id is not null and v_d.statut = 'acceptee' then
    raise exception 'Quelqu''un a déjà accepté. Validez ou annulez la demande.' using errcode = '22023';
  end if;
  if v_d.id is null then
    insert into public.remplacement_demandes
      (etablissement_id, shift_id, absent_id, jour, debut, fin, poste, message, cree_par)
    values
      (v_s.etablissement_id, v_s.id, v_s.user_id, v_s.date, v_s.debut, v_s.fin, v_s.poste, v_note, v_uid)
    returning * into v_d;
  end if;

  v_texte := 'Pouvez-vous remplacer ' || public.remplacement_nom(v_s.user_id) || ' '
             || public.remplacement_creneau(v_s.date, v_s.debut, v_s.fin)
             || coalesce(' (' || nullif(btrim(v_s.poste), '') || ')', '')
             || ' ? Répondez dans le Planning : Accepter ou Refuser.'
             || coalesce(E'\n' || v_note, '');

  for v_e in
    insert into public.remplacement_propositions (demande_id, etablissement_id, candidat_id, raisons)
    select v_d.id, v_s.etablissement_id, e.candidat_id,
           jsonb_build_object('raisons', e.raisons, 'avertissements', e.avertissements,
                              'heures_semaine', e.heures_semaine, 'heures_contrat', e.heures_contrat)
      from unnest(v_ids) as x
      cross join lateral public.remplacement_evaluer(v_s.id, x) e
    on conflict (demande_id, candidat_id) do nothing
    returning candidat_id
  loop
    perform public.remplacement_message(v_uid, v_e.candidat_id, v_texte);
  end loop;

  update public.remplacement_demandes set updated_at = now() where id = v_d.id;
  return v_d.id;
end;
$fn$;

-- Réponse de la personne sollicitée. Le premier qui accepte l'emporte.
create or replace function public.remplacement_repondre(p_proposition_id uuid, p_accepter boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_uid text := (select auth.uid())::text;
  v_demande_id uuid;
  v_d public.remplacement_demandes;
  v_p public.remplacement_propositions;
  v_s public.shifts;
  v_e record;
  v_autre record;
  v_creneau text;
begin
  if v_uid is null then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
  select p.demande_id into v_demande_id from public.remplacement_propositions p where p.id = p_proposition_id;
  if v_demande_id is null then
    raise exception 'Proposition introuvable.' using errcode = 'P0002';
  end if;

  -- Ordre des verrous : la demande, puis la proposition.
  select * into v_d from public.remplacement_demandes where id = v_demande_id for update;
  select * into v_p from public.remplacement_propositions where id = p_proposition_id for update;

  if v_p.candidat_id is distinct from v_uid then
    raise exception 'Cette proposition ne vous est pas adressée.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles me
                  where me.id = v_uid and me.actif is not false
                    and v_d.etablissement_id = any (me.etablissement_ids)) then
    raise exception 'Accès refusé.' using errcode = '42501';
  end if;
  if v_d.statut = 'annulee' then
    raise exception 'Cette demande a été annulée.' using errcode = '22023';
  end if;
  if v_d.statut in ('acceptee', 'validee') then
    raise exception 'Ce remplacement est déjà pourvu. Merci.' using errcode = '22023';
  end if;
  if v_p.statut <> 'envoyee' then
    raise exception 'Vous avez déjà répondu.' using errcode = '22023';
  end if;

  v_creneau := public.remplacement_creneau(v_d.jour, v_d.debut, v_d.fin);

  if not coalesce(p_accepter, false) then
    update public.remplacement_propositions
       set statut = 'refusee', repondu_le = now(), updated_at = now()
     where id = v_p.id;
    perform public.remplacement_message(v_uid, v_d.cree_par,
      'Je ne peux pas remplacer ' || public.remplacement_nom(v_d.absent_id) || ' ' || v_creneau || '.');
    return 'refusee';
  end if;

  select * into v_s from public.shifts where id = v_d.shift_id;
  if v_s.id is null or v_s.user_id is distinct from v_d.absent_id
     or v_s.date <> v_d.jour or v_s.debut <> v_d.debut or v_s.fin <> v_d.fin then
    raise exception 'L''horaire a changé. Cette demande n''est plus valable.' using errcode = '22023';
  end if;
  select * into v_e from public.remplacement_evaluer(v_s.id, v_uid);
  if v_e.candidat_id is null or not v_e.eligible then
    raise exception 'Vous n''êtes plus disponible sur ce créneau.' using errcode = '22023';
  end if;

  update public.remplacement_propositions
     set statut = 'acceptee', repondu_le = now(), updated_at = now()
   where id = v_p.id;
  update public.remplacement_demandes
     set statut = 'acceptee', remplacant_id = v_uid, accepte_le = now(), updated_at = now()
   where id = v_d.id;

  for v_autre in
    update public.remplacement_propositions
       set statut = 'fermee', updated_at = now()
     where demande_id = v_d.id and statut = 'envoyee'
    returning candidat_id
  loop
    perform public.remplacement_message(v_d.cree_par, v_autre.candidat_id,
      'Le remplacement ' || v_creneau || ' est pourvu. Merci.');
  end loop;

  perform public.remplacement_message(v_uid, v_d.cree_par,
    'J''accepte de remplacer ' || public.remplacement_nom(v_d.absent_id) || ' ' || v_creneau
    || '. À valider dans le Planning.');
  return 'acceptee';
end;
$fn$;

-- Validation par le chef : l'horaire passe au remplaçant, la demande garde la
-- personne d'origine. Les deux sont prévenus.
create or replace function public.remplacement_valider(p_demande_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_uid text := (select auth.uid())::text;
  v_d public.remplacement_demandes;
  v_s public.shifts;
  v_e record;
  v_creneau text;
begin
  select * into v_d from public.remplacement_demandes where id = p_demande_id for update;
  if v_d.id is null then
    raise exception 'Demande introuvable.' using errcode = 'P0002';
  end if;
  perform public.remplacement_garde_chef(v_d.etablissement_id);
  if v_d.statut <> 'acceptee' or v_d.remplacant_id is null then
    raise exception 'Personne n''a encore accepté ce remplacement.' using errcode = '22023';
  end if;

  select * into v_s from public.shifts where id = v_d.shift_id for update;
  if v_s.id is null or v_s.user_id is distinct from v_d.absent_id
     or v_s.date <> v_d.jour or v_s.debut <> v_d.debut or v_s.fin <> v_d.fin then
    raise exception 'L''horaire a changé depuis la demande. Annulez-la et recommencez.' using errcode = '22023';
  end if;
  if v_s.pointage_debut is not null then
    raise exception 'Cet horaire est déjà pointé.' using errcode = '22023';
  end if;
  select * into v_e from public.remplacement_evaluer(v_s.id, v_d.remplacant_id);
  if v_e.candidat_id is null or not v_e.eligible then
    raise exception '% n''est plus disponible sur ce créneau.', public.remplacement_nom(v_d.remplacant_id) using errcode = '22023';
  end if;

  update public.shifts set user_id = v_d.remplacant_id, updated_at = now() where id = v_s.id;
  update public.remplacement_demandes
     set statut = 'validee', valide_par = v_uid, valide_le = now(), updated_at = now()
   where id = v_d.id;

  v_creneau := public.remplacement_creneau(v_d.jour, v_d.debut, v_d.fin);
  perform public.remplacement_message(v_uid, v_d.remplacant_id,
    'C''est validé : vous travaillez ' || v_creneau || ' à la place de ' || public.remplacement_nom(v_d.absent_id) || '.');
  perform public.remplacement_message(v_uid, v_d.absent_id,
    'Votre service ' || v_creneau || ' est repris par ' || public.remplacement_nom(v_d.remplacant_id) || '.');
end;
$fn$;

-- Annulation par le chef, tant que la demande n'est pas validée.
create or replace function public.remplacement_annuler(p_demande_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_uid text := (select auth.uid())::text;
  v_d public.remplacement_demandes;
  v_p record;
  v_creneau text;
begin
  select * into v_d from public.remplacement_demandes where id = p_demande_id for update;
  if v_d.id is null then
    raise exception 'Demande introuvable.' using errcode = 'P0002';
  end if;
  perform public.remplacement_garde_chef(v_d.etablissement_id);
  if v_d.statut not in ('ouverte', 'acceptee') then
    raise exception 'Cette demande est déjà close.' using errcode = '22023';
  end if;

  update public.remplacement_demandes
     set statut = 'annulee', annule_par = v_uid, annule_le = now(), updated_at = now()
   where id = v_d.id;

  v_creneau := public.remplacement_creneau(v_d.jour, v_d.debut, v_d.fin);
  for v_p in
    select p.candidat_id from public.remplacement_propositions p
     where p.demande_id = v_d.id and p.statut in ('envoyee', 'acceptee')
  loop
    perform public.remplacement_message(v_uid, v_p.candidat_id,
      'La demande de remplacement ' || v_creneau || ' est annulée.');
  end loop;
  update public.remplacement_propositions
     set statut = 'fermee', updated_at = now()
   where demande_id = v_d.id and statut = 'envoyee';
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 6. Droits d'exécution
-- ----------------------------------------------------------------------------
revoke all on function public.remplacement_actif(text) from public, anon, authenticated;
revoke all on function public.remplacement_garde_chef(text) from public, anon, authenticated;
revoke all on function public.remplacement_nom(text) from public, anon, authenticated;
revoke all on function public.remplacement_creneau(date, time, time) from public, anon, authenticated;
revoke all on function public.remplacement_message(text, text, text) from public, anon, authenticated;
revoke all on function public.remplacement_evaluer(text, text) from public, anon, authenticated;

revoke all on function public.remplacement_candidats(text) from public, anon;
revoke all on function public.remplacement_proposer(text, text[], text) from public, anon;
revoke all on function public.remplacement_repondre(uuid, boolean) from public, anon;
revoke all on function public.remplacement_valider(uuid) from public, anon;
revoke all on function public.remplacement_annuler(uuid) from public, anon;
grant execute on function public.remplacement_candidats(text) to authenticated;
grant execute on function public.remplacement_proposer(text, text[], text) to authenticated;
grant execute on function public.remplacement_repondre(uuid, boolean) to authenticated;
grant execute on function public.remplacement_valider(uuid) to authenticated;
grant execute on function public.remplacement_annuler(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Temps réel : l'écran du chef et celui de la personne sollicitée suivent
--    les réponses sans recharger (lecture sous RLS).
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'remplacement_demandes') then
      alter publication supabase_realtime add table public.remplacement_demandes;
    end if;
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'remplacement_propositions') then
      alter publication supabase_realtime add table public.remplacement_propositions;
    end if;
  end if;
end $$;

commit;
