-- ============================================================================
-- Planning, lot C : publier une semaine et prévenir l'équipe
--
-- Audit du planning du 09.12.2026 (lot C, décision 9.2) : rien n'était publié
-- ni annoncé, chaque horaire naissait en ligne sans que personne soit prévenu.
-- Publier prévient, sans rien cacher : l'équipe voit toujours chaque horaire.
--
-- Une publication vaut pour une maison et une semaine (son lundi). Chaque
-- publication ajoute une ligne : la première, puis chaque nouvelle annonce
-- après des changements. La ligne garde la date, l'auteur et un instantané des
-- horaires de la semaine, relevé ici, côté serveur. La table shifts ne reçoit
-- aucune colonne ; un horaire retiré se voit par l'instantané.
--
-- Droits :
-- - publier : la garde de l'écriture des horaires (shifts_insert, relevée en
--   production le 16.12.2026, gouvernante comprise depuis
--   20261127_roles_hotel_droits) ; reflet à l'écran : canWrite de
--   Planning.jsx ;
-- - lire : l'équipe de la maison, comme shifts_select ;
-- - aucune politique de modification ni de suppression : l'API ne fait que des
--   ajouts. Seule la fonction notifications (rôle de service) fait passer
--   push_etat de a_envoyer à en_cours, puis à envoye ou sans_envoi.
--
-- Écarts et destinataires : même règle que
-- supabase/functions/notifications/planningPublie.js (écran, démo, fonction).
-- Les changer ensemble.
--
-- Envoi : déclencheur AFTER INSERT, par pg_net, vers la fonction
-- notifications, action planning_publie, avec push_config.secret_interne,
-- comme push_nouvelle_resa (20261002_push_notifications).
--
-- Ajouts seuls, idempotent, rejouable. Retour arrière :
-- 20261216_planning_publications.rollback.sql (front retiré d'abord).
-- ============================================================================

-- ─── Table ──────────────────────────────────────────────────────────────────
-- Sans clé étrangère, par choix : une clé simple bloquerait la suppression
-- d'une maison ou d'un compte qui a publié, et son action en cascade ferait
-- demander une confirmation au connecteur de la base. La RLS ne laisse publier
-- que pour une maison de son profil. Une ligne dont la maison a disparu
-- n'est plus lue par personne.
create table if not exists public.planning_publications (
  id               uuid        primary key default gen_random_uuid(),
  etablissement_id text        not null,
  semaine          date        not null,
  numero           integer     not null,
  publie_par       text,
  publie_at        timestamptz not null default now(),
  instantane       jsonb       not null default '[]'::jsonb,
  ajoutes          text[]      not null default '{}',
  modifies         text[]      not null default '{}',
  retires          text[]      not null default '{}',
  destinataires    text[]      not null default '{}',
  push_etat        text        not null default 'a_envoyer',
  push_at          timestamptz,
  created_at       timestamptz not null default now(),
  constraint planning_publications_semaine_lundi check (extract(isodow from semaine) = 1),
  constraint planning_publications_numero_positif check (numero >= 1),
  constraint planning_publications_instantane_tableau check (jsonb_typeof(instantane) = 'array'),
  constraint planning_publications_push_etat
    check (push_etat in ('a_envoyer', 'en_cours', 'envoye', 'sans_envoi')),
  -- Index de la lecture par maison et par semaine, et de « dernière
  -- publication de la semaine » (numero le plus haut).
  constraint planning_publications_unique unique (etablissement_id, semaine, numero)
);

-- ─── Préparation : tout ce que la base remplit ───────────────────────────────
-- SECURITY INVOKER : l'instantané et la publication précédente se lisent avec
-- les droits de la personne qui publie. Une personne sans accès à la maison ne
-- lit rien, n'apprend rien, et la RLS refuse ensuite sa ligne (les
-- déclencheurs BEFORE passent avant la RLS). Qui gère le planning lit tous les
-- horaires de sa maison (shifts_select) : l'instantané est complet.
create or replace function public.planning_publication_preparer()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_prec     public.planning_publications%rowtype;
  v_ajoutes  text[];
  v_modifies text[];
  v_retires  text[];
  v_qui      text[];
begin
  -- Une semaine passée ne se publie plus (son dimanche, heure de Zurich).
  if new.semaine + 6 < (now() at time zone 'Europe/Zurich')::date then
    raise exception 'Cette semaine est passée : elle ne se publie plus.'
      using errcode = 'P0001', hint = 'planning_publication_semaine_passee';
  end if;

  -- Une publication à la fois par maison et par semaine : la suivante attend
  -- la fin de la transaction de la première, puis lit son instantané.
  perform pg_advisory_xact_lock(hashtextextended(
    'planning_publications:' || new.etablissement_id || ':' || new.semaine::text, 0));

  select * into v_prec
    from public.planning_publications p
   where p.etablissement_id = new.etablissement_id
     and p.semaine = new.semaine
   order by p.numero desc
   limit 1;

  -- Champs de la base : ce que l'écran enverrait de plus est écrasé.
  new.id         := gen_random_uuid();
  new.numero     := coalesce(v_prec.numero, 0) + 1;
  new.publie_par := (select auth.uid())::text;
  new.publie_at  := now();
  new.created_at := now();
  new.push_at    := null;

  -- Instantané : les horaires du lundi au dimanche inclus. Forme et ordre :
  -- instantaneSemaine de planningPublie.js.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'user_id', s.user_id,
           'date', s.date,
           'debut', left(s.debut::text, 5),
           'fin', left(s.fin::text, 5),
           'pause', coalesce(s.pause, 0))
         order by s.date, s.debut, s.user_id collate "C", s.id collate "C"), '[]'::jsonb)
    into new.instantane
    from public.shifts s
   where s.etablissement_id = new.etablissement_id
     and s.date between new.semaine and new.semaine + 6;

  -- Écarts contre la publication précédente, horaire par horaire, et
  -- destinataires : ecartsInstantanes et destinatairesPublication de
  -- planningPublie.js.
  with avant as (
    select * from jsonb_to_recordset(coalesce(v_prec.instantane, '[]'::jsonb))
      as a(id text, user_id text, "date" text, debut text, fin text, pause integer)
  ), apres as (
    select * from jsonb_to_recordset(new.instantane)
      as b(id text, user_id text, "date" text, debut text, fin text, pause integer)
  ), paires as (
    select a.id as a_id, a.user_id as a_user, b.id as b_id, b.user_id as b_user,
           (a.id is not null and b.id is not null
            and (a.user_id, a."date", a.debut, a.fin, a.pause)
                is distinct from (b.user_id, b."date", b.debut, b.fin, b.pause)) as modifie
      from avant a
      full join apres b on b.id = a.id
  ), concernes as (
    select b_user as u from paires where a_id is null
    union select a_user from paires where b_id is null
    union select a_user from paires where modifie
    union select b_user from paires where modifie
  )
  select
    (select coalesce(array_agg(b_id order by b_id collate "C"), '{}') from paires where a_id is null),
    (select coalesce(array_agg(b_id order by b_id collate "C"), '{}') from paires where modifie),
    (select coalesce(array_agg(a_id order by a_id collate "C"), '{}') from paires where b_id is null),
    (select coalesce(array_agg(q.u order by q.u collate "C"), '{}')
       from (select b.user_id as u from apres b where new.numero = 1
             union
             select c.u from concernes c where new.numero > 1) q
      where q.u is not null and q.u <> '')
    into v_ajoutes, v_modifies, v_retires, v_qui;

  -- Une annonce sans changement ne s'enregistre pas.
  if new.numero > 1
     and cardinality(v_ajoutes) + cardinality(v_modifies) + cardinality(v_retires) = 0 then
    raise exception 'Aucun changement depuis la dernière publication de cette semaine.'
      using errcode = 'P0001', hint = 'planning_publication_sans_changement';
  end if;

  new.ajoutes       := case when new.numero = 1 then '{}'::text[] else v_ajoutes end;
  new.modifies      := case when new.numero = 1 then '{}'::text[] else v_modifies end;
  new.retires       := case when new.numero = 1 then '{}'::text[] else v_retires end;
  new.destinataires := v_qui;
  new.push_etat     := case when cardinality(v_qui) = 0 then 'sans_envoi' else 'a_envoyer' end;
  return new;
end;
$$;

-- ─── Envoi : appel de la fonction notifications ──────────────────────────────
-- SECURITY DEFINER : lit push_config (sans politique) et appelle pg_net. Ne
-- décide rien d'après l'appelant. Une erreur n'empêche jamais la publication :
-- push_etat reste a_envoyer, trace visible d'un envoi qui n'est pas parti.
create or replace function public.planning_publication_push()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_secret text;
begin
  if new.push_etat is distinct from 'a_envoyer' then return new; end if;
  select secret_interne into v_secret from public.push_config where id = 1;
  if v_secret is null then return new; end if;
  perform net.http_post(
    url := 'https://ppmtoiqgajwcdkbnrcll.supabase.co/functions/v1/notifications',
    body := jsonb_build_object('action', 'planning_publie', 'publicationId', new.id, 'secret', v_secret),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000);
  return new;
exception when others then
  raise warning 'planning_publication_push : %', sqlerrm;
  return new;
end;
$$;

-- ─── Déclencheurs ───────────────────────────────────────────────────────────
create or replace trigger trg_planning_publication_preparer
  before insert on public.planning_publications
  for each row execute function public.planning_publication_preparer();

create or replace trigger trg_planning_publication_push
  after insert on public.planning_publications
  for each row execute function public.planning_publication_push();

-- ─── RLS ────────────────────────────────────────────────────────────────────
alter table public.planning_publications enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'planning_publications'
                    and policyname = 'planning_publications_select') then
    create policy planning_publications_select on public.planning_publications
      for select to authenticated
      using (public.user_can_access_etab(etablissement_id));
  end if;

  -- Même expression que shifts_insert : la base refuse ce que l'écran refuse.
  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'planning_publications'
                    and policyname = 'planning_publications_insert') then
    create policy planning_publications_insert on public.planning_publications
      for insert to authenticated
      with check (
        public.user_can_access_etab(etablissement_id)
        and (select public.user_peut_gerer('planning',
               array['consultant', 'patron', 'resp_cuisine', 'gouvernante']))
      );
  end if;
end $$;

-- ─── Temps réel, comme shifts ───────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public'
                        and tablename = 'planning_publications') then
    alter publication supabase_realtime add table public.planning_publications;
  end if;
end $$;

-- ─── Commentaires ───────────────────────────────────────────────────────────
comment on table public.planning_publications is
  'Publications du planning : une ligne par publication d''une semaine (la première, puis chaque annonce après des changements), avec un instantané des horaires relevé par la base. Ajout seul par l''API.';
comment on column public.planning_publications.semaine is
  'Lundi de la semaine publiée.';
comment on column public.planning_publications.numero is
  '1 pour la première publication de la semaine, puis 2, 3 pour chaque nouvelle annonce.';
comment on column public.planning_publications.instantane is
  'Horaires de la semaine au moment de publier : [{id, user_id, date, debut HH:MM, fin HH:MM, pause}], trié par date, debut, user_id, id.';
comment on column public.planning_publications.destinataires is
  'Personnes à prévenir : toute personne de la semaine pour la première publication, sinon celles des horaires ajoutés, modifiés ou retirés.';
comment on column public.planning_publications.push_etat is
  'a_envoyer, en_cours, envoye ou sans_envoi. Seule la fonction notifications (action planning_publie) le fait avancer.';
