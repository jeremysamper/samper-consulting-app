-- ============================================================================
-- Groupes : les demandes en cours (23.12.2026).
--
-- PAS ENCORE APPLIQUÉE. À jouer d'abord sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261223_groupe_demandes.sql \
--     supabase/migrations/20261223_groupe_demandes.sql supabase/migrations/20261223_groupe_demandes.rollback.sql
-- puis hors service, avant la mise en ligne du front. Aucun essai sur la base
-- de production.
--
-- Un client appelle pour un mariage : ce qu'il dit est écrit pendant l'appel,
-- avant qu'un groupe existe. La demande attend ensuite un rappel, une visite
-- ou une date gardée, puis devient un groupe, ou se classe sans suite. Un
-- groupe reporté sans date y attend aussi sa nouvelle date.
--
--   statut    en_cours     saisie commencée, à terminer
--             a_rappeler   rappel ou rendez-vous (contenu.rdv) à echeance_date
--             option       dates gardées jusqu'à echeance_date
--             confirmee    un groupe existe (groupe_ids)
--             perdue       sans suite (motif)
--   contenu   tout ce que l'écran a noté (note du client, choix, questions
--             posées) : src/modules/groupes/demande/demande.js, versBase
--
-- Droits, miroir de moduleConfig.js : ceux qui créent un groupe
-- (user_peut_gerer('groupes', ...), mêmes rôles que groupe_evenements_insert)
-- lisent et écrivent les demandes. Les autres n'en voient aucune : elles
-- portent le nom et le numéro de personnes qui ne sont pas encore clientes.
-- Suppression : consultant et patron, ou l'auteur d'une saisie qui n'a jamais
-- dépassé « en_cours » (saisie_finie_le, posée par le serveur) : une demande
-- confirmée puis rouverte ne se supprime plus par son auteur.
--
-- Purge, chaque nuit : sans suite après 90 jours ; les autres après douze mois
-- sans modification, une fois leur date passée.
--
-- Additive : une table neuve, rien d'existant n'est modifié. Le front déployé
-- ne la lit pas. Le front neuf sait s'en passer (demandes gardées sur
-- l'appareil) si elle manque. Se rejoue sans effet.
-- Inverse : 20261223_groupe_demandes.rollback.sql
-- ============================================================================

set local lock_timeout = '3s';

create table if not exists public.groupe_demandes (
  id                text        primary key default (gen_random_uuid())::text check (char_length(id) between 1 and 64),
  etablissement_id  text        not null references public.etablissements(id) on delete cascade,
  statut            text        not null default 'en_cours'
                                check (statut in ('en_cours', 'a_rappeler', 'option', 'confirmee', 'perdue')),
  echeance_date     date,
  echeance_heure    time,
  date_debut        date,
  date_fin          date,
  client_nom        text        check (client_nom is null or char_length(client_nom) <= 200),
  client_telephone  text        check (client_telephone is null or char_length(client_telephone) <= 60),
  client_email      text        check (client_email is null or char_length(client_email) <= 200),
  motif             text        check (motif is null or char_length(motif) <= 200),
  groupe_ids        text[]      not null default '{}' check (cardinality(groupe_ids) <= 60),
  devis_id          text        references public.groupe_devis(id) on delete set null,
  contenu           jsonb       not null default '{}'::jsonb
                                check (jsonb_typeof(contenu) = 'object' and octet_length(contenu::text) <= 200000),
  created_by        text        references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  saisie_finie_le   timestamptz, -- la première fois que le statut a quitté « en_cours »
  constraint groupe_demandes_dates_ordre check (date_debut is null or date_fin is null or date_fin >= date_debut)
);

comment on table public.groupe_demandes is
  'Demandes de groupe pas encore confirmées : à terminer, à rappeler, dates gardées, sans suite (module groupes).';

-- La liste ouverte du module, la pastille du menu et le tableau de bord.
create index if not exists groupe_demandes_ouvertes_idx
  on public.groupe_demandes (etablissement_id, echeance_date)
  where statut in ('en_cours', 'a_rappeler', 'option');
-- Celles sans suite, à rouvrir, et la purge.
create index if not exists groupe_demandes_maj_idx on public.groupe_demandes (etablissement_id, statut, updated_at desc);
create index if not exists groupe_demandes_devis_idx on public.groupe_demandes (devis_id) where devis_id is not null;
create index if not exists groupe_demandes_auteur_idx on public.groupe_demandes (created_by);

alter table public.groupe_demandes enable row level security;

-- L'auteur et les heures viennent du serveur. L'auteur et l'établissement ne
-- changent pas quand un collègue reprend la demande (upsert de la ligne entière).
-- La fin de la saisie ne s'efface pas : rouvrir une demande ne rend pas à son
-- auteur le droit de la supprimer.
create or replace function public.groupe_demandes_avant_ecriture()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $f$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid())::text, new.created_by);
    new.created_at := now();
    new.saisie_finie_le := case when new.statut = 'en_cours' then null else now() end;
  else
    new.id := old.id;
    new.etablissement_id := old.etablissement_id;
    -- Un profil supprimé vide l'auteur (clé étrangère) : rien d'autre ne le change.
    new.created_by := case when new.created_by is null then null else old.created_by end;
    new.created_at := old.created_at;
    new.saisie_finie_le := coalesce(old.saisie_finie_le, case when new.statut = 'en_cours' then null else now() end);
  end if;
  new.updated_at := now();
  return new;
end;
$f$;

do $d$
begin
  if not exists (
    select 1 from pg_trigger
     where tgname = 'groupe_demandes_avant_ecriture'
       and tgrelid = 'public.groupe_demandes'::regclass
  ) then
    create trigger groupe_demandes_avant_ecriture
      before insert or update on public.groupe_demandes
      for each row execute function public.groupe_demandes_avant_ecriture();
  end if;
end;
$d$;

-- Politiques : mêmes rôles que groupe_evenements_insert (tenir en phase avec
-- manageableModules, « groupes », de moduleConfig.js).
drop policy if exists groupe_demandes_select on public.groupe_demandes;
create policy groupe_demandes_select on public.groupe_demandes
  for select to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('groupes', array['consultant','patron','resp_cuisine','hote','cuisinier','receptionniste']))
  );

drop policy if exists groupe_demandes_insert on public.groupe_demandes;
create policy groupe_demandes_insert on public.groupe_demandes
  for insert to authenticated
  with check (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('groupes', array['consultant','patron','resp_cuisine','hote','cuisinier','receptionniste']))
  );

drop policy if exists groupe_demandes_update on public.groupe_demandes;
create policy groupe_demandes_update on public.groupe_demandes
  for update to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('groupes', array['consultant','patron','resp_cuisine','hote','cuisinier','receptionniste']))
  )
  with check (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('groupes', array['consultant','patron','resp_cuisine','hote','cuisinier','receptionniste']))
  );

drop policy if exists groupe_demandes_delete on public.groupe_demandes;
create policy groupe_demandes_delete on public.groupe_demandes
  for delete to authenticated
  using (
    public.user_can_access_etab(etablissement_id)
    and (select public.user_peut_gerer('groupes', array['consultant','patron','resp_cuisine','hote','cuisinier','receptionniste']))
    and (
      (select public.current_user_role()) = any (array['consultant','patron'])
      or (statut = 'en_cours' and saisie_finie_le is null and created_by = (select auth.uid())::text)
    )
  );

-- Les droits par défaut de Supabase ouvrent toute table neuve : on repart de zéro.
revoke all on table public.groupe_demandes from public, anon, authenticated;
grant select, insert, update, delete on table public.groupe_demandes to authenticated;
grant all on table public.groupe_demandes to service_role;

revoke all on function public.groupe_demandes_avant_ecriture() from public, anon, authenticated;

-- Temps réel : un collègue voit la demande prise au téléphone (la publication
-- respecte la RLS de la table).
do $d$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'groupe_demandes'
     ) then
    alter publication supabase_realtime add table public.groupe_demandes;
  end if;
end;
$d$;

-- Purge des noms et numéros qui ne servent plus. L'écran rouvre une demande
-- sans suite pendant 90 jours (JOURS_CLASSEES, useDemandesGroupes.js).
create or replace function public.groupe_demandes_purger()
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_nombre integer;
begin
  delete from public.groupe_demandes d
   where (d.statut = 'perdue' and d.updated_at < now() - interval '90 days')
      or (d.updated_at < now() - interval '12 months'
          and coalesce(d.date_fin, d.date_debut, date '1970-01-01') < current_date);
  get diagnostics v_nombre = row_count;
  return v_nombre;
end;
$f$;
revoke all on function public.groupe_demandes_purger() from public, anon, authenticated;
grant execute on function public.groupe_demandes_purger() to service_role;

-- Chaque nuit à 02 h 41 UTC (03 h 41 ou 04 h 41 à Zurich). Un travail du même
-- nom est remplacé.
do $d$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('groupe-demandes-purge', '41 2 * * *', 'select public.groupe_demandes_purger()');
  end if;
end;
$d$;

-- Vérification (lecture seule, après application) :
--   select policyname, cmd from pg_policies
--    where schemaname = 'public' and tablename = 'groupe_demandes' order by 1;   -- 4 lignes
--   select has_table_privilege('anon', 'public.groupe_demandes', 'select');      -- faux
--   select tablename from pg_publication_tables
--    where pubname = 'supabase_realtime' and tablename = 'groupe_demandes';
--   select jobname, schedule from cron.job where jobname = 'groupe-demandes-purge';
-- Après la première nuit (une ligne dans cron.job ne prouve aucune exécution) :
--   select d.status, d.return_message, d.start_time
--     from cron.job j join cron.job_run_details d on d.jobid = j.jobid
--    where j.jobname = 'groupe-demandes-purge' order by d.start_time desc limit 3;
