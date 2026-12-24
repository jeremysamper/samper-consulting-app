-- ============================================================================
-- Essai de 20261223_groupe_demandes.sql, sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261223_groupe_demandes.sql \
--     supabase/migrations/20261223_groupe_demandes.sql \
--     supabase/migrations/20261223_groupe_demandes.rollback.sql
-- Jamais sur la prod.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

\set patron 'a0000000-0000-4000-a000-000000000001'
\set hote 'a0000000-0000-4000-a000-000000000002'
\set serveur 'a0000000-0000-4000-a000-000000000003'
\set ailleurs 'a0000000-0000-4000-a000-000000000004'
\set d1 'b0000000-0000-4000-a000-000000000001'
\set d2 'b0000000-0000-4000-a000-000000000002'
\set d3 'b0000000-0000-4000-a000-000000000003'
\set d4 'b0000000-0000-4000-a000-000000000004'

create schema essai;
grant usage on schema essai to public;
create table essai.resultats (n serial primary key, nom text not null, ok boolean);
create function essai.comme(p_uid text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', p_uid, false);
  perform set_config('role', 'authenticated', false);
end $f$;
-- Rend le nombre de lignes touchées, ou le code de l'erreur.
create function essai.jouer(p_sql text) returns text language plpgsql as $f$
declare v integer;
begin
  execute p_sql;
  get diagnostics v = row_count;
  return v::text;
exception when others then
  return sqlstate;
end $f$;
-- L'enregistrement de l'écran : la ligne entière, en upsert.
create function essai.ecrire(p_id text, p_statut text, p_nom text) returns text language sql as $f$
  select essai.jouer(format(
    'insert into public.groupe_demandes (id, etablissement_id, statut, client_nom, contenu) values (%L, ''etab-essai'', %L, %L, ''{"note":"mariage"}'')
       on conflict (id) do update set id = excluded.id, etablissement_id = excluded.etablissement_id, statut = excluded.statut,
         client_nom = excluded.client_nom, contenu = excluded.contenu', p_id, p_statut, p_nom));
$f$;
grant execute on all functions in schema essai to public;

insert into public.etablissements (id, nom) values ('etab-essai', 'Maison Essai'), ('etab-autre', 'Autre maison');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'patron', 'patron@essai.invalid', 'Patron', 'patron', array['etab-essai'], true),
  (:'hote', 'hote@essai.invalid', 'Hôte', 'hote', array['etab-essai'], true),
  (:'serveur', 'serveur@essai.invalid', 'Serveur', 'serveur', array['etab-essai'], true),
  (:'ailleurs', 'ailleurs@essai.invalid', 'Ailleurs', 'patron', array['etab-autre'], true);

-- La tâche de nuit et le temps réel, comme en prod.
create extension if not exists pg_cron;
select 'create publication supabase_realtime' where not exists (select 1 from pg_publication where pubname = 'supabase_realtime') \gexec

begin;
\i :migration
commit;
begin;
\i :migration
commit;

create temp table vu (nom text, valeur text);
grant all on vu to public;

-- L'hôte prend l'appel, puis le patron complète la même demande.
select essai.comme(:'hote') \g /dev/null
insert into vu select 'hote cree', essai.ecrire(:'d1', 'en_cours', 'Mme Essai');
insert into vu select 'hote enregistre encore', essai.ecrire(:'d1', 'a_rappeler', 'Mme Essai');
insert into vu select 'hote cree une autre', essai.ecrire(:'d2', 'en_cours', 'M. Brouillon');
insert into vu select 'statut inconnu', essai.ecrire('b9', 'peut_etre', 'X');
insert into vu select 'contenu en liste', essai.jouer('insert into public.groupe_demandes (etablissement_id, contenu) values (''etab-essai'', ''[]'')');
insert into vu select 'hote ailleurs', essai.jouer('insert into public.groupe_demandes (etablissement_id) values (''etab-autre'')');
insert into vu select 'hote supprime un rappel', essai.jouer(format('delete from public.groupe_demandes where id = %L', :'d1'));
reset role;
select essai.comme(:'patron') \g /dev/null
insert into vu select 'patron complete', essai.ecrire(:'d1', 'option', 'Mme Essai Rey');
insert into vu select 'patron voit', count(*)::text from public.groupe_demandes;
reset role;
select essai.comme(:'serveur') \g /dev/null
insert into vu select 'serveur voit', count(*)::text from public.groupe_demandes;
insert into vu select 'serveur ecrit', essai.ecrire('b8', 'en_cours', 'X');
insert into vu select 'serveur modifie', essai.jouer(format('update public.groupe_demandes set client_nom = ''X'' where id = %L', :'d1'));
reset role;
select essai.comme(:'ailleurs') \g /dev/null
insert into vu select 'ailleurs voit', count(*)::text from public.groupe_demandes;
insert into vu select 'ailleurs supprime', essai.jouer(format('delete from public.groupe_demandes where id = %L', :'d1'));
reset role;

insert into essai.resultats (nom, ok)
select 'l''hôte enregistre deux fois la même demande', bool_and(valeur = '1') from vu where nom in ('hote cree', 'hote enregistre encore', 'hote cree une autre')
union all select 'un statut inconnu est refusé', valeur = '23514' from vu where nom = 'statut inconnu'
union all select 'un contenu qui n''est pas un objet est refusé', valeur = '23514' from vu where nom = 'contenu en liste'
union all select 'une autre maison est refusée', valeur = '42501' from vu where nom = 'hote ailleurs'
union all select 'l''hôte ne supprime pas un rappel', valeur = '0' from vu where nom = 'hote supprime un rappel'
union all select 'le patron complète la demande de l''hôte', valeur = '1' from vu where nom = 'patron complete'
union all select 'le patron voit les deux', valeur = '2' from vu where nom = 'patron voit'
union all select 'le serveur n''en voit aucune', valeur = '0' from vu where nom = 'serveur voit'
union all select 'le serveur n''en écrit pas', valeur = '42501' from vu where nom = 'serveur ecrit'
union all select 'le serveur n''en modifie pas', valeur = '0' from vu where nom = 'serveur modifie'
union all select 'une autre maison n''en voit aucune', valeur = '0' from vu where nom = 'ailleurs voit'
union all select 'une autre maison n''en supprime pas', valeur = '0' from vu where nom = 'ailleurs supprime';
insert into essai.resultats (nom, ok)
select 'l''auteur reste l''hôte, le contenu est celui du patron', created_by = :'hote' and statut = 'option' and client_nom = 'Mme Essai Rey'
  from public.groupe_demandes where id = :'d1'
union all
select 'un visiteur sans compte n''a aucun droit',
       not has_table_privilege('anon', 'public.groupe_demandes', 'select')
   and not has_table_privilege('anon', 'public.groupe_demandes', 'insert')
   and not has_table_privilege('authenticated', 'public.groupe_demandes', 'truncate')
   and not has_function_privilege('authenticated', 'public.groupe_demandes_purger()', 'execute')
union all
select 'temps réel', exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'groupe_demandes')
union all
select 'une seule tâche de nuit', count(*) = 1 from cron.job where jobname = 'groupe-demandes-purge' and active;

-- L'auteur efface sa saisie commencée, le patron efface tout.
truncate vu;
select essai.comme(:'hote') \g /dev/null
insert into vu select 'hote efface sa saisie', essai.jouer(format('delete from public.groupe_demandes where id = %L', :'d2'));
reset role;
select essai.comme(:'patron') \g /dev/null
insert into vu select 'patron efface', essai.jouer(format('delete from public.groupe_demandes where id = %L', :'d1'));
reset role;
insert into essai.resultats (nom, ok) select 'l''auteur efface sa saisie, le patron une demande', bool_and(valeur = '1') and count(*) = 2 from vu;

-- Remettre une demande « en_cours » ne rend pas à son auteur le droit de la supprimer.
truncate vu;
select essai.comme(:'hote') \g /dev/null
insert into vu select 'ecrit', essai.ecrire(:'d3', 'en_cours', 'Mme Retour');
insert into vu select 'ecrit', essai.ecrire(:'d3', 'confirmee', 'Mme Retour');
insert into vu select 'ecrit', essai.ecrire(:'d3', 'en_cours', 'Mme Retour');
insert into vu select 'ecrit', essai.jouer(format('update public.groupe_demandes set saisie_finie_le = null where id = %L', :'d3'));
insert into vu select 'ecrit', essai.jouer(format('insert into public.groupe_demandes (id, etablissement_id, statut, saisie_finie_le) values (%L, ''etab-essai'', ''option'', null)', :'d4'));
insert into vu select 'ecrit', essai.ecrire(:'d4', 'en_cours', 'Mme Directe');
insert into vu select 'refuse', essai.jouer(format('delete from public.groupe_demandes where id in (%L, %L)', :'d3', :'d4'));
reset role;
insert into essai.resultats (nom, ok) select 'une demande rouverte ne se supprime plus par son auteur', bool_and(valeur = case nom when 'refuse' then '0' else '1' end) and count(*) = 7 from vu;
truncate vu;
select essai.comme(:'patron') \g /dev/null
insert into vu select 'patron efface', essai.jouer(format('delete from public.groupe_demandes where id in (%L, %L)', :'d3', :'d4'));
reset role;
insert into essai.resultats (nom, ok) select 'le patron la supprime encore', valeur = '2' from vu;

-- La purge.
alter table public.groupe_demandes disable trigger groupe_demandes_avant_ecriture;
insert into public.groupe_demandes (id, etablissement_id, statut, date_debut, date_fin, updated_at) values
  ('p1', 'etab-essai', 'perdue', null, null, now() - interval '91 days'),
  ('p2', 'etab-essai', 'perdue', null, null, now() - interval '20 days'),
  ('p3', 'etab-essai', 'confirmee', current_date - 30, current_date - 30, now() - interval '13 months'),
  ('p4', 'etab-essai', 'option', current_date + 60, current_date + 60, now() - interval '13 months'),
  ('p5', 'etab-essai', 'a_rappeler', null, null, now() - interval '13 months'),
  ('p6', 'etab-essai', 'en_cours', null, null, now() - interval '2 months');
alter table public.groupe_demandes enable trigger groupe_demandes_avant_ecriture;
insert into essai.resultats (nom, ok) select 'la purge efface trois demandes', public.groupe_demandes_purger() = 3;
insert into essai.resultats (nom, ok)
select 'elle garde les récentes et celles à venir', array_agg(id order by id) = array['p2', 'p4', 'p6'] from public.groupe_demandes;

-- Un profil supprimé ne bloque rien.
select essai.comme(:'hote') \g /dev/null
select essai.ecrire('p7', 'en_cours', 'Reste') \g /dev/null
reset role;
delete from public.profiles where id = :'hote';
insert into essai.resultats (nom, ok) select 'la demande survit à son auteur', created_by is null from public.groupe_demandes where id = 'p7';

begin;
\i :inverse
commit;
insert into essai.resultats (nom, ok)
select 'inverse : plus de tâche, de table ni de fonction', not exists (select 1 from cron.job where jobname = 'groupe-demandes-purge')
   and to_regclass('public.groupe_demandes') is null
   and to_regprocedure('public.groupe_demandes_purger()') is null and to_regprocedure('public.groupe_demandes_avant_ecriture()') is null;

select nom, ok from essai.resultats order by n;
do $$ begin
  if exists (select 1 from essai.resultats where ok is not true) then raise exception 'essai en échec'; end if;
end $$;
