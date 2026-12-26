-- ============================================================================
-- Essai SQL de 20261226c_messagerie_meme_etablissement.sql et de son retour
-- arrière, sur une base jetable sans réseau, jamais sur la production :
--   bash supabase/essais/jouer.sh \
--     supabase/essais/messagerie-etablissement/prerequis.sql \
--     supabase/essais/messagerie-etablissement/essai.sql \
--     supabase/migrations/20261226c_messagerie_meme_etablissement.sql \
--     supabase/migrations/20261226c_messagerie_meme_etablissement.rollback.sql
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;
\o /dev/null

create temp table passes (n serial primary key, libelle text not null);
create function pg_temp.ok(p_cond boolean, p_libelle text) returns void language plpgsql as $f$
begin
  if p_cond is distinct from true then raise exception 'ÉCHEC : %', p_libelle; end if;
  insert into pg_temp.passes (libelle) values (p_libelle);
end $f$;
-- L'image locale lit request.jwt.claim.sub, la production request.jwt.claims.
create function pg_temp.sous(p_role text, p_uid text, p_sql text) returns jsonb language plpgsql as $f$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '' else jsonb_build_object('sub', p_uid, 'role', p_role)::text end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
  execute format('set local role %I', p_role);
  execute p_sql into r;
  execute 'reset role';
  return coalesce(r, 'null'::jsonb);
exception when others then
  return jsonb_build_object('sqlstate', sqlstate, 'message', sqlerrm);
end $f$;
create function pg_temp.id(p text) returns text language sql immutable as $f$ select ('00000000-0000-4000-8000-' || lpad(p, 12, '0')) $f$;
create temp table gens (nom text primary key, id text not null);
create function pg_temp.u(p text) returns text language sql stable as $f$ select id from pg_temp.gens where nom = p $f$;
-- L'envoi, écrit comme le fait le front.
create function pg_temp.ecrit(p_de text, p_a text) returns text language sql as $f$
  select coalesce(r ->> 'sqlstate', 'parti') from pg_temp.sous('authenticated', pg_temp.u(p_de), format(
    'with x as (insert into public.private_messages (recipient_id, sender_id, message) values (%L, %L, ''essai'') returning id) select to_jsonb(x) from x',
    pg_temp.u(p_a), pg_temp.u(p_de))) r $f$;
-- Les prénoms que la personne voit, « prénom[établissements] », ou « prénom à relire ».
create function pg_temp.voit(p_qui text) returns text language sql as $f$
  select r #>> '{}' from pg_temp.sous('authenticated', pg_temp.u(p_qui),
    $q$select to_jsonb(coalesce(string_agg(prenom || case when ouvert then array_to_string(etablissements, '+', '') else ' à relire' end, ', ' order by prenom), 'personne')) from public.messagerie_contacts()$q$) r $f$;
create function pg_temp.non_lus(p_qui text) returns int language sql as $f$
  select (r #>> '{}')::int from pg_temp.sous('authenticated', pg_temp.u(p_qui), 'select to_jsonb(public.messagerie_non_lus())') r $f$;

insert into public.etablissements (id, nom, actif) values ('A', 'Alpha', true), ('B', 'Bêta', true), ('F', 'Fermé', false);
insert into pg_temp.gens (nom, id) select nom, pg_temp.id(rang::text) from unnest(array[
  'consultant', 'patronA', 'cuisA', 'salleA', 'patronB', 'cuisB', 'double', 'masquePlanning', 'masqueConnexion', 'doubleMasque', 'inactif', 'sansEtab', 'ferme1', 'ferme2', 'actifNul'
]) with ordinality as t(nom, rang);
insert into public.profiles (id, email, prenom, nom, role, actif, etablissement_ids)
select g.id, g.nom || '@exemple.test', g.nom, 'Essai', v.role, v.actif, v.etabs
  from pg_temp.gens g join (values
    ('consultant', 'consultant', true, array['A', 'B', 'F']),
    ('patronA', 'patron', true, array['A']), ('cuisA', 'cuisinier', true, array['A']), ('salleA', 'serveur', true, array['A']),
    ('patronB', 'patron', true, array['B']), ('cuisB', 'cuisinier', true, array['B']),
    ('double', 'cuisinier', true, array['A', 'B']),
    ('masquePlanning', 'cuisinier', true, array['A']), ('masqueConnexion', 'serveur', true, array['A']),
    ('doubleMasque', 'gouvernante', true, array['A', 'B']),
    ('inactif', 'cuisinier', false, array['A']), ('sansEtab', 'cuisinier', true, null::text[]),
    ('ferme1', 'patron', true, array['F']), ('ferme2', 'cuisinier', true, array['F']),
    ('actifNul', 'serveur', null, array['B'])
  ) v(nom, role, actif, etabs) on v.nom = g.nom;
insert into public.planning_masques (etablissement_id, user_id) values ('A', pg_temp.u('masquePlanning')), ('A', pg_temp.u('doubleMasque'));
insert into public.connexion_masques (etablissement_id, user_id, masque_par) values ('A', pg_temp.u('masqueConnexion'), pg_temp.u('patronA'));

-- ── Avant : le défaut existe bien ───────────────────────────────────────────
select pg_temp.ok(pg_temp.ecrit('cuisA', 'masquePlanning') = 'parti', 'avant : la base laissait écrire à une personne masquée');
select pg_temp.ok(pg_temp.ecrit('cuisA', 'cuisB') = '42501', 'avant : un autre établissement était déjà refusé');
truncate public.private_messages;

\i :migration
\i :migration
select pg_temp.ok(true, 'la migration se rejoue');

-- ── Même établissement ──────────────────────────────────────────────────────
select pg_temp.ok(pg_temp.ecrit('cuisA', 'patronA') = 'parti', 'même établissement : le message part');
select pg_temp.ok(pg_temp.ecrit('patronA', 'cuisA') = 'parti', 'même établissement : la réponse part');
select pg_temp.ok(pg_temp.ecrit('cuisA', 'cuisB') = '42501', 'autre établissement : refusé');
select pg_temp.ok(pg_temp.ecrit('patronA', 'patronB') = '42501', 'deux patrons de deux établissements : refusé');
select pg_temp.ok(pg_temp.ecrit('cuisA', 'double') = 'parti' and pg_temp.ecrit('cuisB', 'double') = 'parti', 'une personne de deux établissements parle aux deux');
select pg_temp.ok(pg_temp.ecrit('consultant', 'patronA') = 'parti' and pg_temp.ecrit('patronB', 'consultant') = 'parti', 'le consultant échange avec ses établissements');
select pg_temp.ok(pg_temp.ecrit('consultant', 'sansEtab') = '42501', 'consultant : refusé sans établissement en commun');
select pg_temp.ok(pg_temp.ecrit('cuisB', 'actifNul') = 'parti', 'un compte sans mention d''activité compte comme actif');

-- ── Personnes masquées ──────────────────────────────────────────────────────
select pg_temp.ok(pg_temp.ecrit('cuisA', 'masquePlanning') = '42501', 'masquée dans le Planning : ne reçoit plus');
select pg_temp.ok(pg_temp.ecrit('masquePlanning', 'cuisA') = '42501', 'masquée dans le Planning : n''écrit plus');
select pg_temp.ok(pg_temp.ecrit('patronA', 'masqueConnexion') = '42501' and pg_temp.ecrit('masqueConnexion', 'patronA') = '42501', 'masquée à la connexion : pareil');
select pg_temp.ok(pg_temp.ecrit('consultant', 'masquePlanning') = '42501', 'le consultant n''écrit pas non plus à une personne masquée');
select pg_temp.ok(pg_temp.ecrit('cuisA', 'doubleMasque') = '42501' and pg_temp.ecrit('cuisB', 'doubleMasque') = 'parti', 'masquée dans un seul de ses établissements : l''autre reste ouvert');

-- ── Comptes et établissements fermés ────────────────────────────────────────
select pg_temp.ok(pg_temp.ecrit('cuisA', 'inactif') = '42501' and pg_temp.ecrit('inactif', 'cuisA') = '42501', 'compte désactivé : refusé dans les deux sens');
select pg_temp.ok(pg_temp.ecrit('ferme1', 'ferme2') = '42501' and pg_temp.ecrit('consultant', 'ferme1') = '42501', 'établissement désactivé : refusé');

-- ── Usurpation ──────────────────────────────────────────────────────────────
select pg_temp.ok((pg_temp.sous('authenticated', pg_temp.u('cuisA'), format('insert into public.private_messages (recipient_id, sender_id, message) values (%L, %L, ''x'') returning to_jsonb(id)', pg_temp.u('salleA'), pg_temp.u('patronA'))) ->> 'sqlstate') = '42501', 'personne n''écrit au nom d''un autre');
select pg_temp.ok((pg_temp.sous('authenticated', pg_temp.u('cuisA'), format('insert into public.private_messages (recipient_id, sender_id, message) values (%L, %L, ''x'') returning to_jsonb(id)', pg_temp.u('cuisA'), pg_temp.u('cuisA'))) ->> 'sqlstate') = '42501', 'personne ne s''écrit à soi-même');

-- ── Liste de l'écran ────────────────────────────────────────────────────────
select pg_temp.ok(pg_temp.voit('salleA') = 'consultantA, cuisAA, doubleA, patronAA', 'liste : son établissement, sans masqués, inactifs ni autres établissements');
select pg_temp.ok(pg_temp.voit('cuisB') = 'actifNulB, consultantB, doubleB, doubleMasqueB, patronBB', 'liste : la personne masquée ailleurs se voit ici');
select pg_temp.ok(pg_temp.voit('consultant') = 'actifNulB, cuisAA, cuisBB, doubleA+B, doubleMasqueB, patronAA, patronBB, salleAA', 'liste du consultant : chaque personne avec ses établissements en commun');
select pg_temp.ok(pg_temp.voit('masquePlanning') = 'personne', 'une personne masquée ne voit personne');
select pg_temp.ok(pg_temp.voit('inactif') = 'personne' and pg_temp.voit('sansEtab') = 'personne' and pg_temp.voit('ferme1') = 'personne', 'compte désactivé, sans établissement ou établissement fermé : personne');

-- ── Conversations commencées ────────────────────────────────────────────────
select pg_temp.ok(pg_temp.non_lus('patronA') = 2 and pg_temp.non_lus('double') = 2, 'compteur : les messages reçus');
insert into public.planning_masques (etablissement_id, user_id) values ('A', pg_temp.u('cuisA'));
select pg_temp.ok(pg_temp.voit('patronA') = 'consultantA, doubleA, salleAA', 'masquée après coup : la conversation quitte la liste');
select pg_temp.ok(pg_temp.non_lus('patronA') = 1, 'masquée après coup : son message ne reste pas dans le compteur');
select pg_temp.ok(pg_temp.voit('cuisA') = 'double à relire, patronA à relire', 'la personne masquée relit ses conversations, sans pouvoir répondre');
delete from public.planning_masques where user_id = pg_temp.u('cuisA');
select pg_temp.ok(pg_temp.voit('patronA') = 'consultantA, cuisAA, doubleA, salleAA' and pg_temp.non_lus('patronA') = 2, 'réaffichée : la conversation et le compteur reviennent');

update public.profiles set etablissement_ids = array['B'] where id = pg_temp.u('cuisA');
select pg_temp.ok(pg_temp.voit('patronA') = 'consultantA, cuisA à relire, doubleA, salleAA', 'partie dans un autre établissement : à relire seulement');
select pg_temp.ok(pg_temp.ecrit('patronA', 'cuisA') = '42501' and pg_temp.ecrit('cuisA', 'patronA') = '42501', 'partie dans un autre établissement : plus d''envoi');
update public.profiles set etablissement_ids = array['A'], actif = false where id = pg_temp.u('cuisA');
select pg_temp.ok(pg_temp.voit('patronA') = 'consultantA, cuisA à relire, doubleA, salleAA', 'compte fermé : à relire seulement');
select pg_temp.ok(pg_temp.voit('salleA') = 'consultantA, doubleA, patronAA', 'compte fermé : invisible pour qui ne lui a jamais écrit');
update public.profiles set actif = true where id = pg_temp.u('cuisA');

-- ── Droits ──────────────────────────────────────────────────────────────────
select pg_temp.ok((pg_temp.sous('authenticated', pg_temp.u('cuisA'), format('select to_jsonb(count(*)) from public.messagerie_relations(%L)', pg_temp.u('patronA'))) ->> 'sqlstate') = '42501', 'personne ne demande les relations d''un autre');
select pg_temp.ok((pg_temp.sous('anon', null, 'select to_jsonb(count(*)) from public.messagerie_contacts()') ->> 'sqlstate') = '42501'
  and (pg_temp.sous('anon', null, 'select to_jsonb(public.messagerie_non_lus())') ->> 'sqlstate') = '42501'
  and (pg_temp.sous('anon', null, 'select to_jsonb(public.messagerie_peut_ecrire(''x''))') ->> 'sqlstate') = '42501', 'sans compte : aucune des fonctions');
select pg_temp.ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) and count(*) = 4 from pg_proc p where p.proname like 'messagerie\_%' and p.pronamespace = 'public'::regnamespace), 'quatre fonctions, chemin de recherche vide');
select pg_temp.ok((select count(*) = 4 from pg_policies where tablename = 'private_messages'), 'les quatre politiques sont en place');

-- ── Retour arrière ──────────────────────────────────────────────────────────
\i :inverse
\i :inverse
select pg_temp.ok(pg_temp.ecrit('cuisA', 'masquePlanning') = 'parti' and pg_temp.ecrit('cuisA', 'cuisB') = '42501', 'retour : la règle d''avant');
select pg_temp.ok(not exists (select 1 from pg_proc where proname like 'messagerie\_%'), 'retour : les fonctions sont parties');
\i :migration
select pg_temp.ok(pg_temp.ecrit('cuisA', 'masquePlanning') = '42501', 'la migration se repose après son retour');

\o
select n, libelle from pg_temp.passes order by n;
select count(*) || ' contrôles réussis' as bilan from pg_temp.passes;
