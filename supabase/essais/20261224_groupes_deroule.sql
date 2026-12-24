-- ============================================================================
-- Essai de 20261224_groupes_deroule.sql, sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261224_groupes_deroule.sql \
--     supabase/migrations/20261224_groupes_deroule.sql \
--     supabase/migrations/20261224_groupes_deroule.rollback.sql
-- Jamais sur la prod.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

\set patron 'a0000000-0000-4000-a000-000000000001'
\set serveur 'a0000000-0000-4000-a000-000000000003'

create schema essai;
grant usage on schema essai to public;
create table essai.resultats (n serial primary key, nom text not null, ok boolean);
create table essai.avant (nom text primary key, def text);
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
create function essai.note(p_id text) returns text language sql security definer as $f$
  select notes_libres from public.reservations where groupe_evenement_id = p_id;
$f$;
grant execute on all functions in schema essai to public;

insert into public.etablissements (id, nom) values ('etab-essai', 'Maison Essai');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'patron', 'patron@essai.invalid', 'Patron', 'patron', array['etab-essai'], true),
  (:'serveur', 'serveur@essai.invalid', 'Serveur', 'serveur', array['etab-essai'], true);

insert into essai.avant
select p.proname, pg_get_functiondef(p.oid) from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('groupe_evenements_avant_maj', 'groupe_evenements_apres_ecriture', 'groupe_vers_reservation', 'groupe_demandes_avant_ecriture');

-- Un groupe d'avant la migration.
insert into public.groupe_evenements (id, etablissement_id, date_evenement, heure, type_groupe, menu_numero, nom, nb_pax)
values ('g1', 'etab-essai', current_date + 30, '19:30', 'anniversaire', null, 'Client Essai', 40);
insert into essai.resultats (nom, ok) select 'avant : la note dit le type', essai.note('g1') = 'Anniversaire';
insert into essai.resultats (nom, ok) select 'avant : quatre fonctions relevées', count(*) = 4 from essai.avant;

\i :migration
\i :migration

insert into essai.resultats (nom, ok)
select 'les groupes d''avant ne changent pas', occasion is null and menu_type is null and deroule is null and statut = 'a_lire' from public.groupe_evenements where id = 'g1';

create temp table vu (nom text, valeur text);
grant all on vu to public;

update public.groupe_evenements set statut = 'pret' where id = 'g1';
insert into essai.resultats (nom, ok) select 'le groupe est prêt', statut = 'pret' from public.groupe_evenements where id = 'g1';

select essai.comme(:'serveur') \g /dev/null
insert into vu select 'serveur ecrit', essai.jouer($q$update public.groupe_evenements set deroule = '[{"id":"m1","titre":"Repas"}]' where id = 'g1'$q$);
insert into vu select 'serveur nomme', essai.jouer($q$update public.groupe_evenements set occasion = 'Baptême' where id = 'g1'$q$);
insert into vu select 'serveur menu', essai.jouer($q$update public.groupe_evenements set menu_type = 'groupe', menu_type_numero = 3 where id = 'g1'$q$);
reset role;
insert into essai.resultats (nom, ok) select 'sans le droit Modifier : ' || nom || ' refusé', valeur in ('42501', '0') from vu;
truncate vu;

select essai.comme(:'patron') \g /dev/null
insert into vu select 'ecrit', essai.jouer($q$update public.groupe_evenements set deroule = '[{"id":"m1","heure":"18:00","titre":"Apéritif","lieu":"Terrasse","nb":60,"plats":"Feuilletés","liens":{}}]' where id = 'g1'$q$);
reset role;
insert into essai.resultats (nom, ok) select 'le patron écrit le déroulé', valeur = '1' from vu;
insert into essai.resultats (nom, ok) select 'le déroulé repasse le groupe à relire', statut = 'a_lire' and pret_at is null and modifie_at is not null from public.groupe_evenements where id = 'g1';

update public.groupe_evenements set statut = 'pret' where id = 'g1';
truncate vu;
select essai.comme(:'patron') \g /dev/null
insert into vu select 'dernier numéro', essai.jouer($q$update public.groupe_evenements set menu_type = 'groupe', menu_type_numero = 12 where id = 'g1'$q$);
insert into vu select 'ecrit', essai.jouer($q$update public.groupe_evenements set occasion = 'Baptême', menu_type = 'groupe', menu_type_numero = 3 where id = 'g1'$q$);
insert into vu select 'type inconnu', essai.jouer($q$update public.groupe_evenements set menu_type = 'baptême' where id = 'g1'$q$);
insert into vu select 'type sans numéro', essai.jouer($q$update public.groupe_evenements set menu_type_numero = null where id = 'g1'$q$);
insert into vu select 'numéro hors liste', essai.jouer($q$update public.groupe_evenements set menu_type_numero = 13 where id = 'g1'$q$);
insert into vu select 'deroule en objet', essai.jouer($q$update public.groupe_evenements set deroule = '{}' where id = 'g1'$q$);
insert into vu select 'sans rien changer', essai.jouer($q$update public.groupe_evenements set statut = 'lu' where id = 'g1'$q$);
insert into vu select 'réécrit pareil', essai.jouer($q$update public.groupe_evenements set occasion = 'Baptême', menu_type = 'groupe', menu_type_numero = 3 where id = 'g1'$q$);
reset role;
insert into essai.resultats (nom, ok) select nom, valeur = case when nom in ('type inconnu', 'type sans numéro', 'numéro hors liste', 'deroule en objet') then '23514' else '1' end from vu;
insert into essai.resultats (nom, ok) select 'le même contenu ne repasse pas à relire', statut = 'lu' from public.groupe_evenements where id = 'g1';
insert into essai.resultats (nom, ok) select 'la note dit l''événement et le type du menu', essai.note('g1') = 'Baptême, menu Groupe n°3';

update public.groupe_evenements set occasion = 'Baptême de Lou' where id = 'g1';
insert into essai.resultats (nom, ok) select 'la note suit le nom seul', essai.note('g1') = 'Baptême de Lou, menu Groupe n°3';
update public.groupe_evenements set menu_type_numero = 4 where id = 'g1';
insert into essai.resultats (nom, ok) select 'la note suit le numéro seul', essai.note('g1') = 'Baptême de Lou, menu Groupe n°4';
-- L'ancien front choisit un menu du type du groupe sans connaître menu_type.
update public.groupe_evenements set occasion = null, menu_numero = 2 where id = 'g1';
insert into essai.resultats (nom, ok) select 'le menu choisi par l''ancien front l''emporte', essai.note('g1') = 'Anniversaire, menu n°2';
update public.groupe_evenements set menu_type = null, menu_type_numero = null where id = 'g1';
insert into essai.resultats (nom, ok) select 'sans eux, la note d''avant', essai.note('g1') = 'Anniversaire, menu n°2';
update public.groupe_evenements set menu_type = 'groupe', menu_type_numero = 3, menu_numero = null where id = 'g1';

-- Une demande rouverte sur l'ancien front garde son déroulé et son menu.
truncate vu;
select essai.comme(:'patron') \g /dev/null
insert into public.groupe_demandes (id, etablissement_id, statut, contenu)
values ('d1', 'etab-essai', 'en_cours', '{"note":"Lou","menuNumero":null,"menuType":"groupe","menuTypeNumero":3,"ancienne":false,"vu":{"note":"Lou","heure":""},"deroule":[{"id":"m1","titre":"Repas"}]}');
insert into vu select 'ancien front', essai.jouer($q$update public.groupe_demandes set contenu = '{"note":"Lou, 079","menuNumero":null}' where id = 'd1'$q$);
reset role;
insert into essai.resultats (nom, ok) select 'demande : l''ancien front écrit', valeur = '1' from vu;
insert into essai.resultats (nom, ok)
select 'demande : le déroulé et le menu restent, la note suit',
       contenu = '{"note":"Lou, 079","menuNumero":null,"menuType":"groupe","menuTypeNumero":3,"ancienne":false,"vu":{"note":"Lou","heure":""},"deroule":[{"id":"m1","titre":"Repas"}]}'::jsonb
  from public.groupe_demandes where id = 'd1';
update public.groupe_demandes set contenu = '{"note":"Lou","menuNumero":2,"menuType":null,"menuTypeNumero":null,"ancienne":false,"deroule":[]}' where id = 'd1';
insert into essai.resultats (nom, ok)
select 'demande : le front à jour les vide', contenu->'deroule' = '[]'::jsonb and contenu->'menuType' = 'null'::jsonb and contenu->>'menuNumero' = '2'
  from public.groupe_demandes where id = 'd1';
update public.groupe_demandes set contenu = '{"note":"Sans rien"}' where id = 'd1';
insert into public.groupe_demandes (id, etablissement_id, statut, contenu) values ('d2', 'etab-essai', 'en_cours', '{"note":"Ancienne"}');
update public.groupe_demandes set contenu = '{"note":"Ancienne, suite"}' where id = 'd2';
insert into essai.resultats (nom, ok) select 'demande : rien ne s''ajoute à une ancienne', contenu = '{"note":"Ancienne, suite"}'::jsonb from public.groupe_demandes where id = 'd2';

-- Le retour arrière rend les fonctions à l'identique.
\i :inverse
\i :inverse
insert into essai.resultats (nom, ok)
select 'inverse : ' || a.nom || ' à l''identique', a.def = pg_get_functiondef(p.oid)
  from essai.avant a join pg_proc p on p.proname = a.nom and p.pronamespace = 'public'::regnamespace;
insert into essai.resultats (nom, ok)
select 'inverse : plus de colonne', count(*) = 0 from information_schema.columns where table_schema = 'public' and table_name = 'groupe_evenements' and column_name in ('occasion', 'menu_type', 'menu_type_numero', 'deroule');
insert into essai.resultats (nom, ok) select 'inverse : un menu d''un autre type est à définir', menu_numero is null and nom = 'Client Essai' from public.groupe_evenements where id = 'g1';

-- Et la migration repasse après lui.
\i :migration
insert into essai.resultats (nom, ok)
select 'reposée après le retour', count(*) = 4 from information_schema.columns where table_schema = 'public' and table_name = 'groupe_evenements' and column_name in ('occasion', 'menu_type', 'menu_type_numero', 'deroule');

select nom, ok from essai.resultats order by n;
do $$ begin
  if exists (select 1 from essai.resultats where ok is not true) then raise exception 'essai en échec'; end if;
end $$;
