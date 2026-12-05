-- =============================================================================
-- P0-B-03 « Samper Absence Privacy », étape 1 sur 2 : EXPAND (03.12.2026).
--
-- Le motif d'une absence (congé, vacances, jour férié, formation, absence ;
-- « absence » couvre maladie, accident ou raison personnelle) devient une
-- donnée confidentielle. L'équipe sait qui est absent et quand, pas pourquoi.
--
-- Cette étape AJOUTE sans rien retirer : la table public.absences, ses
-- policies et sa colonne motif ne changent pas, les fronts en ligne et les
-- anciens bundles continuent comme avant. Elle crée :
--
-- 1. public.absences_motifs : une ligne par absence (absence_id), avec la
--    maison, la personne et le motif réel. Lecture : la personne concernée
--    (compte actif de la maison), ou le droit « Voir les motifs des absences »
--    (droit d'action absences_motifs du module Planning :
--    user_peut_gerer('absences_motifs', array['consultant', 'patron']), qui lit
--    la case de la personne, puis celle du rôle, puis ces rôles par défaut ;
--    le consultant garde l'accès qu'il a aujourd'hui, rien de plus). Aucune
--    écriture directe : ni insert, ni update, ni delete pour authenticated.
--    La table n'est pas publiée en temps réel.
-- 2. Le déclencheur trg_absences_motif (BEFORE INSERT OR UPDATE, par ligne,
--    SECURITY DEFINER) recopie le motif saisi dans absences_motifs :
--      - création : le motif choisi par qui crée l'absence (gestionnaire du
--        planning, ou la personne pour sa propre demande, selon les policies
--        inchangées de absences) est gardé tel quel ;
--      - modification : absences_motifs ne change que si le motif envoyé
--        diffère de l'ancien, et seulement avec le droit absences_motifs (refus
--        42501 ABSENCE_MOTIF_RESERVE) ; la valeur neutre renvoyée par un
--        client ne remplace jamais le motif réel (étape 2) ;
--      - la maison et la personne de absences_motifs suivent celles de
--        l'absence ; la suppression suit par la clé étrangère (cascade).
--    La clé étrangère est différée (DEFERRABLE INITIALLY DEFERRED) : le
--    déclencheur BEFORE INSERT écrit la ligne confidentielle avant que
--    l'absence existe ; tout est vérifié à la validation, et une écriture
--    refusée ensuite (policy, contrainte) annule les deux.
-- 3. public.absences_motif_neutre() : la valeur que absences.motif garde.
--    NULL dans cette étape (le motif réel reste dans absences.motif) ;
--    l'étape 2 (Contract) la remplace par 'absence'.
-- 4. public.absence_motif_corriger(id, motif) : la voie confidentielle pour
--    corriger un motif (correction administrative), droit absences_motifs,
--    droit de gérer le planning et maison de l'absence exigés. Lire les motifs
--    ne donne pas le droit de les corriger (réserve de la revue de P0-B-03,
--    corrigée dans P0-B-04, rôles par défaut du planning alignés sur la
--    policy dans P0-B-20) : la même correction par une écriture sur absences
--    demande déjà les deux droits (policy absences_update, puis le
--    déclencheur).
--
-- Données : chaque absence existante reçoit sa ligne confidentielle (copie de
-- absences.motif). Rien n'est modifié ni supprimé dans absences.
--
-- Ce que cette étape ne fait pas : elle ne retire rien de ce que l'équipe lit
-- aujourd'hui. La confidentialité n'est acquise qu'après le nouveau front
-- (qui ne lit plus absences.motif) et l'étape 2, Contract
-- (20261203_absences_motifs_contract.sql), qui remplace absences.motif par la
-- valeur neutre.
--
-- Sécurité : fonctions SECURITY DEFINER, search_path vide, références
-- qualifiées ; absence_motif_corriger et absences_motif_neutre exécutables par
-- authenticated ; la fonction du déclencheur par personne.
--
-- Prérequis de production : appliquée AVANT le front qui lit
-- absences_motifs ; lecture seule de la production sur accord écrit de Jérémy
-- avant application ; application par Jérémy ou sur son feu vert écrit.
-- Retour arrière : 20261203_absences_motifs_expand.rollback.sql (seulement
-- tant que le Contract n'est pas appliqué).
-- =============================================================================

begin;

set local lock_timeout = '3s';

-- Garde : la structure attendue est là, le Contract n'est pas déjà passé.
do $garde$
declare
  v_manque text;
begin
  select string_agg(c, ', ') into v_manque
  from unnest(array['id', 'etablissement_id', 'user_id', 'motif', 'date_debut', 'date_fin', 'statut']) as c
  where not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'absences' and column_name = c
  );
  if v_manque is not null then
    raise exception 'P0-B-03 : colonnes absentes de public.absences : %', v_manque;
  end if;
  if to_regprocedure('public.user_peut_gerer(text,text[])') is null
     or to_regprocedure('public.user_can_access_etab(text)') is null then
    raise exception 'P0-B-03 : fonctions de droits absentes';
  end if;
  if to_regprocedure('public.absences_motif_neutre()') is not null then
    if public.absences_motif_neutre() is not null then
      raise exception 'P0-B-03 : le Contract est déjà appliqué, l''Expand ne se rejoue pas par-dessus';
    end if;
  end if;
end
$garde$;

-- 1. Table confidentielle --------------------------------------------------------

create table if not exists public.absences_motifs (
  absence_id text primary key,
  etablissement_id text not null,
  user_id text not null,
  motif text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint absences_motifs_motif_check
    check (motif = any (array['conge'::text, 'formation'::text, 'absence'::text, 'vacances'::text, 'ferie'::text])),
  constraint absences_motifs_absence_id_fkey
    foreign key (absence_id) references public.absences (id)
    on update cascade on delete cascade
    deferrable initially deferred
);

comment on table public.absences_motifs is
  'P0-B-03 : motif confidentiel de chaque absence. Lu par la personne concernée ou le droit absences_motifs ; écrit par le déclencheur trg_absences_motif et absence_motif_corriger. Jamais publié en temps réel.';

create index if not exists idx_absences_motifs_etab on public.absences_motifs (etablissement_id);
create index if not exists idx_absences_motifs_user on public.absences_motifs (user_id);

alter table public.absences_motifs enable row level security;

revoke all on table public.absences_motifs from public, anon, authenticated;
grant select on table public.absences_motifs to authenticated;
grant all on table public.absences_motifs to service_role;

drop policy if exists absences_motifs_select on public.absences_motifs;
create policy absences_motifs_select on public.absences_motifs
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (
      user_id = ((select auth.uid()))::text
      or (select public.user_peut_gerer('absences_motifs'::text, array['consultant'::text, 'patron'::text]))
    )
  );

-- 2. Valeur neutre (NULL tant que le Contract n'est pas passé) -------------------

create or replace function public.absences_motif_neutre()
returns text
language sql
stable
set search_path = ''
as $$
  select null::text
$$;

revoke all on function public.absences_motif_neutre() from public, anon;
grant execute on function public.absences_motif_neutre() to authenticated, service_role;

-- 3. Déclencheur ----------------------------------------------------------------

create or replace function public.absences_motif_ecrire()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_neutre text := public.absences_motif_neutre();
begin
  if tg_op = 'INSERT' then
    -- Création : le motif choisi est le motif réel. Une ligne confidentielle
    -- de même id n'existe que pour une absence déjà enregistrée : on ne la
    -- remplace jamais ici (l'insertion de l'absence échoue alors sur sa clé,
    -- ou, pour un upsert, la branche UPDATE ci-dessous applique ses règles).
    insert into public.absences_motifs (absence_id, etablissement_id, user_id, motif)
    values (new.id, new.etablissement_id, new.user_id, new.motif)
    on conflict (absence_id) do nothing;
    if v_neutre is not null then
      new.motif := v_neutre;
    end if;
    return new;
  end if;

  -- Modification du motif : seulement s'il diffère de l'ancien, jamais par la
  -- valeur neutre qu'un client renvoie telle qu'il l'a lue.
  if new.motif is distinct from old.motif
     and not (v_neutre is not null and new.motif = v_neutre) then
    if (select auth.uid()) is not null
       and not public.user_peut_gerer('absences_motifs', array['consultant', 'patron']) then
      raise exception using
        errcode = '42501',
        message = 'Seule une personne habilitée peut modifier le motif d''une absence.',
        detail = 'ABSENCE_MOTIF_RESERVE';
    end if;
    update public.absences_motifs
       set motif = new.motif, updated_at = now()
     where absence_id = old.id;
    if not found then
      insert into public.absences_motifs (absence_id, etablissement_id, user_id, motif)
      values (old.id, new.etablissement_id, new.user_id, new.motif);
    end if;
    if v_neutre is not null then
      new.motif := v_neutre;
    end if;
  end if;

  -- Changer la personne ou la maison d'une absence change qui lit son motif
  -- (la personne concernée lit le sien) : réservé au même droit, sans quoi un
  -- gestionnaire du planning s'attribuerait l'absence d'un collègue pour lire
  -- son motif.
  if new.etablissement_id is distinct from old.etablissement_id
     or new.user_id is distinct from old.user_id then
    if (select auth.uid()) is not null
       and not public.user_peut_gerer('absences_motifs', array['consultant', 'patron']) then
      raise exception using
        errcode = '42501',
        message = 'Seule une personne habilitée peut attribuer une absence à une autre personne ou à une autre maison.',
        detail = 'ABSENCE_MOTIF_RESERVE';
    end if;
    update public.absences_motifs
       set etablissement_id = new.etablissement_id, user_id = new.user_id, updated_at = now()
     where absence_id = old.id;
  end if;
  return new;
end
$$;

revoke all on function public.absences_motif_ecrire() from public, anon, authenticated;

drop trigger if exists trg_absences_motif on public.absences;
create trigger trg_absences_motif
  before insert or update on public.absences
  for each row execute function public.absences_motif_ecrire();

-- 4. Correction administrative --------------------------------------------------

create or replace function public.absence_motif_corriger(p_absence_id text, p_motif text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_etab text;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'Connexion requise.', detail = 'ABSENCE_MOTIF_RESERVE';
  end if;
  select a.etablissement_id into v_etab from public.absences a where a.id = p_absence_id;
  -- Droit planning : même expression que la policy absences_update, rôles par
  -- défaut relus dans pg_policy de la base synchronisée (gouvernante comprise
  -- depuis 20261127_roles_hotel_droits, correctif de la revue de P0-B-04).
  -- Sans lui, le droit absences_motifs ne fait que lire (réserve de P0-B-03).
  if v_etab is null
     or not public.user_can_access_etab(v_etab)
     or not public.user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante'])
     or not public.user_peut_gerer('absences_motifs', array['consultant', 'patron']) then
    raise exception using
      errcode = '42501',
      message = 'Seule une personne habilitée peut modifier le motif d''une absence.',
      detail = 'ABSENCE_MOTIF_RESERVE';
  end if;
  if p_motif is null or not (p_motif = any (array['conge', 'formation', 'absence', 'vacances', 'ferie'])) then
    raise exception using errcode = '22023', message = 'Motif inconnu.', detail = 'ABSENCE_MOTIF_INCONNU';
  end if;
  if public.absences_motif_neutre() is null then
    -- Avant le Contract, absences.motif porte encore le motif réel : le
    -- déclencheur recopie la correction (le droit vient d'être vérifié).
    update public.absences set motif = p_motif, updated_at = now() where id = p_absence_id;
  end if;
  update public.absences_motifs set motif = p_motif, updated_at = now() where absence_id = p_absence_id;
  if not found then
    insert into public.absences_motifs (absence_id, etablissement_id, user_id, motif)
    select a.id, a.etablissement_id, a.user_id, p_motif from public.absences a where a.id = p_absence_id;
  end if;
end
$$;

revoke all on function public.absence_motif_corriger(text, text) from public, anon;
grant execute on function public.absence_motif_corriger(text, text) to authenticated, service_role;

-- 5. Données existantes ---------------------------------------------------------

insert into public.absences_motifs (absence_id, etablissement_id, user_id, motif, created_at, updated_at)
select a.id, a.etablissement_id, a.user_id, a.motif, a.created_at, a.updated_at
from public.absences a
on conflict (absence_id) do nothing;

do $releve$
declare
  v_absences bigint;
  v_motifs bigint;
begin
  select count(*) into v_absences from public.absences;
  select count(*) into v_motifs from public.absences_motifs;
  raise notice 'P0-B-03 Expand : % absence(s), % ligne(s) confidentielle(s)', v_absences, v_motifs;
  if v_absences <> v_motifs then
    raise exception 'P0-B-03 Expand : chaque absence doit avoir sa ligne confidentielle (% contre %)', v_absences, v_motifs;
  end if;
end
$releve$;

commit;
