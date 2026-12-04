-- ============================================================================
-- Essai du lot 5 de la refonte Hôtel (H13 contrôles stricts, H14 demandes
-- vérifiées), sur une base jetable sans réseau. Les lots 1 et 4 (H11a à H12,
-- H17) sont en production : ils se chargent avec le schéma.
--   d=supabase/migrations; t=$(mktemp -d)
--   cat supabase/essais/stockage_minimal.sql <schema.sql> $d/20261204_hotel_h11a_chambres_dimensions.sql $d/20261204_hotel_h11b_interventions.sql \
--       $d/20261204_hotel_h11c_automatisations.sql $d/20261204_hotel_h12_vigilances.sql \
--       $d/20261204_hotel_h17_cuisine_recap.sql > $t/schema.sql
--   cat $d/20261204_hotel_h13_controles.sql $d/20261204_hotel_h14_demandes_verification.sql > $t/migration.sql
--   cat $d/20261204_hotel_h14_demandes_verification.rollback.sql $d/20261204_hotel_h13_controles.rollback.sql > $t/inverse.sql
--   bash supabase/essais/jouer.sh $t/schema.sql supabase/essais/20261204_hotel_h13_h14_controles.sql $t/migration.sql $t/inverse.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026. stockage_minimal.sql
-- pose le schéma storage que l'image Postgres n'a pas (bucket des photos).
-- L'essai du lot 1 (20261204_hotel_lot1.sql), rejoué avec H13 et H14, doit
-- rester entier : sans SOP marquée checklist de ménage, aucun contrôle ne
-- naît et le front d'avant garde son circuit.
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. Les appels passent par les vraies fonctions, sous des personnes
-- (request.jwt.claim.sub, rôle authenticated) comme l'app.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;
set check_function_bodies = off;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
end $f$;

\set consultant 'c0000000-0000-4000-a000-000000000001'
\set recep      'c0000000-0000-4000-a000-000000000002'
\set gouv       'c0000000-0000-4000-a000-000000000003'
\set fdc        'c0000000-0000-4000-a000-000000000004'
\set cuisinier  'c0000000-0000-4000-a000-000000000005'
\set etranger   'c0000000-0000-4000-a000-000000000006'
\set gouv2      'c0000000-0000-4000-a000-000000000007'
\set patron     'c0000000-0000-4000-a000-000000000008'

\set c101 'a0000000-0000-4000-a000-000000000101'
\set c102 'a0000000-0000-4000-a000-000000000102'
\set c103 'a0000000-0000-4000-a000-000000000103'
\set c104 'a0000000-0000-4000-a000-000000000104'
\set c105 'a0000000-0000-4000-a000-000000000105'
\set c201 'a0000000-0000-4000-a000-000000000201'
\set i7 '10000000-0000-4000-a000-000000000007'
\set i1 '10000000-0000-4000-a000-000000000001'
\set i2 '10000000-0000-4000-a000-000000000002'
\set i3 '10000000-0000-4000-a000-000000000003'
\set i5 '10000000-0000-4000-a000-000000000005'
\set i6 '10000000-0000-4000-a000-000000000006'

create schema essai;
grant usage on schema essai to authenticated, anon;
create table essai.resultats (n serial primary key, nom text not null, ok boolean, detail text);
create table essai.memo (cle text primary key, valeur text);

create function essai.verifier(p_nom text, p_ok boolean, p_detail text default null) returns void
language sql security definer as $f$
  insert into essai.resultats (nom, ok, detail) values (p_nom, p_ok, p_detail);
$f$;

-- Une requête sous une personne : le jsonb rendu, ou {"erreur": sqlstate, "message": ...}.
create function essai.sous(p_uid text, p_sql text) returns jsonb language plpgsql as $f$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  begin
    execute p_sql into v;
  exception when others then
    v := jsonb_build_object('erreur', sqlstate, 'message', sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v;
end $f$;

create function essai.code(p_r jsonb) returns text language sql immutable as $f$
  select case when p_r ? 'erreur' then split_part(p_r ->> 'message', ':', 1) else 'ok' end;
$f$;
create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;
create function essai.garder(p_cle text, p_r jsonb) returns jsonb language sql as $f$
  insert into essai.memo values (p_cle, coalesce(p_r::text, 'null'))
  on conflict (cle) do update set valeur = excluded.valeur;
  select p_r;
$f$;
create function essai.r(p_cle text) returns jsonb language sql stable as $f$
  select valeur::jsonb from essai.memo where cle = p_cle;
$f$;

create function essai.geste(p_uid text, p_iv uuid, p_action text, p_motif text default null) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.intervention_geste(gen_random_uuid(), %L::uuid, %L, null, %L)', p_iv, p_action, p_motif));
$f$;
create function essai.valider(p_uid text, p_c uuid, p_decision text, p_note text default null) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.controle_valider(%L::uuid, %L, %L)', p_c, p_decision, p_note));
$f$;
create function essai.cgeste(p_uid text, p_c uuid, p_action text, p_motif text default null) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.controle_geste(%L::uuid, %L, %L)', p_c, p_action, p_motif));
$f$;
create function essai.deroger(p_uid text, p_c uuid, p_motif text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.controle_deroger(%L::uuid, %L)', p_c, p_motif));
$f$;
-- Le contrôle né d'une intervention, pour un tour de reprise.
create function essai.ctrl(p_iv uuid, p_reprises integer default 0) returns uuid language sql stable as $f$
  select id from public.controles where cle = 'intervention:' || p_iv || ':' || p_reprises;
$f$;
-- Répondre à un point par une mise à jour directe, comme l'écran.
create function essai.repondre(p_uid text, p_c uuid, p_point text, p_res text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format($q$
    with u as (
      update public.controles set points = (
        select jsonb_agg(case when e ->> 'id' = %L then jsonb_set(e, '{resultat}', to_jsonb(%L::text)) else e end order by n)
          from jsonb_array_elements(points) with ordinality as x(e, n))
       where id = %L::uuid returning statut)
    select coalesce((select jsonb_build_object('n', 1, 'statut', statut) from u), jsonb_build_object('n', 0))$q$,
    p_point, p_res, p_c));
$f$;
-- Une mise à jour directe d'un contrôle : nombre de lignes touchées ou erreur.
create function essai.maj(p_uid text, p_c uuid, p_set text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('with u as (update public.controles set %s where id = %L::uuid returning 1) select jsonb_build_object(''n'', count(*)) from u', p_set, p_c));
$f$;
create function essai.majdemande(p_uid text, p_d uuid, p_set text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('with u as (update public.demandes set %s where id = %L::uuid returning statut) select jsonb_build_object(''n'', count(*), ''statut'', max(statut)) from u', p_set, p_d));
$f$;

-- ----------------------------------------------------------------------------
-- Jeu d'essai
-- ----------------------------------------------------------------------------
insert into essai.memo values ('J', ((now() at time zone 'Europe/Zurich')::date)::text);

insert into public.etablissements (id, nom, type) values
  ('etab-h', 'Hôtel d''essai', 'hotel'), ('etab-autre', 'Autre maison', 'hotel');

insert into public.profiles (id, email, role, etablissement_ids, actif) values
  (:'consultant', 'c@essai.test', 'consultant', array['etab-h', 'etab-autre'], true),
  (:'recep', 'r@essai.test', 'receptionniste', array['etab-h'], true),
  (:'gouv', 'g@essai.test', 'gouvernante', array['etab-h'], true),
  (:'fdc', 'f@essai.test', 'femme_de_chambre', array['etab-h'], true),
  (:'cuisinier', 'k@essai.test', 'cuisinier', array['etab-h'], true),
  (:'etranger', 'e@essai.test', 'receptionniste', array['etab-autre'], true),
  (:'gouv2', 'g2@essai.test', 'gouvernante', array['etab-h'], true),
  (:'patron', 'p@essai.test', 'patron', array['etab-h'], true);

insert into public.chambres (id, etablissement_id, numero, etage, categorie, statut_menage) values
  (:'c101', 'etab-h', '101', '1', 'Double', 'a_faire'),
  (:'c102', 'etab-h', '102', '1', 'Suite', 'a_faire'),
  (:'c103', 'etab-h', '103', '1', 'Double', 'a_faire'),
  (:'c104', 'etab-h', '104', '1', 'Double', 'a_faire'),
  (:'c105', 'etab-h', '105', '1', 'Double', 'a_faire'),
  (:'c201', 'etab-autre', '201', '2', 'Double', 'a_faire');

begin;
\i :migration
commit;

-- Checklists de ménage portées par sops : une pour les doubles, une pour les
-- suites (double validation, photo demandée), une générique jamais choisie
-- quand une plus précise existe.
insert into public.sops (id, etablissement_id, titre, categorie, sections, menage_checklist, menage_categories, menage_types,
                         controle_double_validation, controle_photo_requise) values
  ('sop-double', 'etab-h', 'Contrôle chambre double', 'Ménage',
   '[{"id":"s1","titre":"Salle de bain","etapes":[{"id":"e1","label":"Lavabo propre","critique":false},{"id":"e2","label":"Aucun cheveu","critique":true}]},
     {"id":"s2","titre":"Chambre","etapes":[{"id":"e3","label":"Lit fait","critique":true},{"id":"e4","label":"  ","critique":false}]}]',
   true, array['Double'], '{}', false, false),
  ('sop-suite', 'etab-h', 'Contrôle suite', 'Ménage',
   '[{"id":"s1","titre":"Suite","etapes":[{"id":"e1","label":"Salon rangé","critique":false},{"id":"e2","label":"Minibar complet","critique":true}]}]',
   true, array['Suite'], array['depart'], true, true),
  ('sop-generique', 'etab-h', 'Contrôle général', 'Ménage',
   '[{"id":"s1","titre":"Tout","etapes":[{"id":"e1","label":"Chambre propre","critique":false}]}]',
   true, '{}', '{}', false, false),
  ('sop-autre', 'etab-h', 'Ouverture du bar', 'Service', '[]', false, '{}', '{}', false, false);

-- Interventions du jour, posées sans session (comme pg_cron).
insert into public.interventions (id, etablissement_id, chambre_id, jour, type, controle_requis) values
  (:'i1', 'etab-h', :'c101', essai.m('J')::date, 'depart', true),
  (:'i2', 'etab-h', :'c102', essai.m('J')::date, 'depart', true),
  (:'i3', 'etab-h', :'c103', essai.m('J')::date, 'recouche', false),
  (:'i5', 'etab-h', :'c104', essai.m('J')::date, 'depart', true);

-- ----------------------------------------------------------------------------
-- H13. Contrôle né d'une intervention, checklist de la procédure
-- ----------------------------------------------------------------------------
select essai.garder('t1a', essai.geste(:'fdc', :'i1', 'commencer')) \g /dev/null
select essai.garder('t1b', essai.geste(:'fdc', :'i1', 'terminer')) \g /dev/null
select essai.verifier('terminer une intervention à contrôler crée son contrôle, une seule fois',
  (essai.r('t1b') ->> 'statut') = 'a_controler'
  and (select count(*) from public.controles where intervention_id = :'i1') = 1
  and essai.ctrl(:'i1') is not null,
  essai.r('t1b')::text) \g /dev/null
select essai.verifier('sans double validation, le contrôle n''est confié à personne : qui inspecte le remplit',
  (select assignee from public.controles where id = essai.ctrl(:'i1')) is null) \g /dev/null

select essai.verifier('la checklist vient de la procédure de la catégorie (doubles), étapes vides écartées, critique gardé',
  c.sop_id = 'sop-double' and c.titre = 'Contrôle chambre double'
  and jsonb_array_length(c.points) = 3
  and c.points -> 1 ->> 'libelle' = 'Aucun cheveu' and (c.points -> 1 -> 'critique') = 'true'::jsonb
  and c.points -> 0 ->> 'section' = 'Salle de bain'
  and c.bloque = array['chambre_prete'] and c.statut = 'a_faire' and c.origine = 'intervention'
  and c.chambre_id = :'c101' and not c.double_validation,
  c.points::text)
from public.controles c where c.id = essai.ctrl(:'i1') \g /dev/null

select essai.verifier('la chambre se dérive « propre » pendant le contrôle (lot 1 inchangé)',
  (select statut_menage from public.chambres where id = :'c101') = 'propre') \g /dev/null

select essai.garder('t3', essai.geste(:'gouv', :'i1', 'valider')) \g /dev/null
select essai.verifier('valider l''intervention par son geste est refusé tant que le contrôle bloque',
  essai.code(essai.r('t3')) = 'CONTROLE_BLOQUANT'
  and (select statut from public.interventions where id = :'i1') = 'a_controler',
  essai.r('t3')::text) \g /dev/null

select essai.garder('t4', essai.sous(:'gouv', format('with u as (update public.chambres set statut_menage = ''inspectee'' where id = %L returning 1) select jsonb_build_object(''n'', count(*)) from u', :'c101'))) \g /dev/null
select essai.verifier('l''ancien front ne peut pas passer la chambre « inspectée » tant que le contrôle bloque',
  essai.code(essai.r('t4')) = 'CONTROLE_BLOQUANT'
  and (select statut_menage from public.chambres where id = :'c101') = 'propre',
  essai.r('t4')::text) \g /dev/null

select essai.verifier('un compte d''une autre maison ne lit aucun contrôle',
  (essai.sous(:'etranger', 'select jsonb_build_object(''n'', count(*)) from public.controles') ->> 'n')::int = 0) \g /dev/null

select essai.verifier('un cuisinier et une femme de chambre non chargée ne touchent pas au contrôle (RLS)',
  (essai.repondre(:'cuisinier', essai.ctrl(:'i1'), '1-1', 'conforme') ->> 'n')::int = 0
  and (essai.repondre(:'fdc', essai.ctrl(:'i1'), '1-1', 'conforme') ->> 'n')::int = 0
  and (select statut from public.controles where id = essai.ctrl(:'i1')) = 'a_faire') \g /dev/null

select essai.garder('t8', essai.repondre(:'gouv', essai.ctrl(:'i1'), '1-1', 'conforme')) \g /dev/null
select essai.repondre(:'gouv', essai.ctrl(:'i1'), '1-2', 'non_conforme') \g /dev/null
select essai.verifier('la gouvernante répond aux points ; le contrôle passe « en cours » de lui-même',
  (essai.r('t8') ->> 'n')::int = 1
  and (select statut from public.controles where id = essai.ctrl(:'i1')) = 'en_cours'
  and (select points -> 1 ->> 'resultat' from public.controles where id = essai.ctrl(:'i1')) = 'non_conforme',
  essai.r('t8')::text) \g /dev/null

select essai.garder('t9', essai.maj(:'gouv', essai.ctrl(:'i1'),
  $s$points = jsonb_set(points, '{1,critique}', 'false'::jsonb)$s$)) \g /dev/null
select essai.verifier('un point critique ne devient pas ordinaire (checklist figée)',
  essai.code(essai.r('t9')) = 'CHECKLIST_FIGEE', essai.r('t9')::text) \g /dev/null

select essai.garder('t9b', essai.maj(:'gouv', essai.ctrl(:'i1'), $s$points = points - 1$s$)) \g /dev/null
select essai.verifier('un point ne se retire pas de la checklist', essai.code(essai.r('t9b')) = 'CHECKLIST_FIGEE',
  essai.r('t9b')::text) \g /dev/null

select essai.garder('t10', essai.maj(:'gouv', essai.ctrl(:'i1'), $s$bloque = '{}'$s$)) \g /dev/null
select essai.verifier('le blocage de la chambre ne se retire pas à la main', essai.code(essai.r('t10')) = 'CONTROLE_RELACHE',
  essai.r('t10')::text) \g /dev/null

select essai.garder('t11', essai.maj(:'gouv', essai.ctrl(:'i1'), $s$statut = 'conforme'$s$)) \g /dev/null
select essai.verifier('le statut ne s''écrit pas en direct', essai.code(essai.r('t11')) = 'CONTROLE_CIRCUIT',
  essai.r('t11')::text) \g /dev/null

select essai.garder('t12', essai.valider(:'gouv', essai.ctrl(:'i1'), 'conforme')) \g /dev/null
select essai.verifier('valider avec un point sans réponse est refusé', essai.code(essai.r('t12')) = 'POINTS_SANS_REPONSE',
  essai.r('t12')::text) \g /dev/null

select essai.repondre(:'gouv', essai.ctrl(:'i1'), '2-1', 'conforme') \g /dev/null
select essai.garder('t13', essai.valider(:'gouv', essai.ctrl(:'i1'), 'conforme', 'Vu')) \g /dev/null
select essai.verifier('une checklist ne se valide pas avec un point critique non conforme',
  essai.code(essai.r('t13')) = 'POINT_CRITIQUE'
  and (select statut from public.controles where id = essai.ctrl(:'i1')) = 'en_cours',
  essai.r('t13')::text) \g /dev/null

select essai.garder('t14', essai.valider(:'gouv', essai.ctrl(:'i1'), 'non_conforme')) \g /dev/null
select essai.verifier('non conforme sans note est refusé', essai.code(essai.r('t14')) = 'NOTE_REQUISE',
  essai.r('t14')::text) \g /dev/null

select essai.garder('t15', essai.valider(:'gouv', essai.ctrl(:'i1'), 'non_conforme', 'Cheveux dans la douche')) \g /dev/null
select essai.verifier('non conforme : le contrôle se clôt, l''intervention repart en reprise avec la note',
  (essai.r('t15') ->> 'statut') = 'non_conforme'
  and (select statut from public.controles where id = essai.ctrl(:'i1')) = 'non_conforme'
  and (select valide_par from public.controles where id = essai.ctrl(:'i1')) = :'gouv'
  and (select statut from public.interventions where id = :'i1') = 'a_faire'
  and (select reprises from public.interventions where id = :'i1') = 1
  and (select motif from public.interventions where id = :'i1') = 'Cheveux dans la douche'
  and (select statut_menage from public.chambres where id = :'c101') = 'a_faire',
  essai.r('t15')::text) \g /dev/null

select essai.verifier('un contrôle après ménage jugé non conforme ne bloque plus : la reprise porte la suite',
  public.hotel_controles_bloquants(:'c101') = 0) \g /dev/null

select essai.geste(:'fdc', :'i1', 'commencer') \g /dev/null
select essai.garder('t17', essai.geste(:'fdc', :'i1', 'terminer')) \g /dev/null
select essai.verifier('la fin de la reprise crée un contrôle neuf, sans réponse ; l''ancien reste non conforme',
  (essai.r('t17') ->> 'statut') = 'a_controler'
  and essai.ctrl(:'i1', 1) is not null
  and (select count(*) from public.controles where intervention_id = :'i1') = 2
  and not exists (select 1 from public.controles c, jsonb_array_elements(c.points) e
                  where c.id = essai.ctrl(:'i1', 1) and coalesce(jsonb_typeof(e -> 'resultat'), 'null') <> 'null')
  and public.hotel_controles_bloquants(:'c101') = 1,
  essai.r('t17')::text) \g /dev/null

select essai.repondre(:'gouv', essai.ctrl(:'i1', 1), '1-1', 'conforme') \g /dev/null
select essai.repondre(:'gouv', essai.ctrl(:'i1', 1), '1-2', 'conforme') \g /dev/null
select essai.repondre(:'gouv', essai.ctrl(:'i1', 1), '2-1', 'conforme') \g /dev/null
select essai.garder('t18', essai.valider(:'gouv', essai.ctrl(:'i1', 1), 'conforme')) \g /dev/null
select essai.verifier('conforme : l''intervention passe conforme et la chambre « inspectée »',
  (essai.r('t18') ->> 'statut') = 'conforme'
  and (select statut from public.interventions where id = :'i1') = 'conforme'
  and (select statut_menage from public.chambres where id = :'c101') = 'inspectee'
  and (select valide_par from public.controles where id = essai.ctrl(:'i1', 1)) = :'gouv',
  essai.r('t18')::text) \g /dev/null

select essai.verifier('journal du contrôle : création, en cours, non conforme avec sa note',
  (select array_agg(nouveau order by id) from public.controles_journal where controle_id = essai.ctrl(:'i1'))
    = array['a_faire', 'en_cours', 'non_conforme']
  and (select motif from public.controles_journal where controle_id = essai.ctrl(:'i1') and nouveau = 'non_conforme')
    = 'Cheveux dans la douche'
  and (select action from public.controles_journal where controle_id = essai.ctrl(:'i1') and nouveau = 'non_conforme')
    = 'non_conforme',
  (select string_agg(action || ':' || nouveau, ', ' order by id) from public.controles_journal where controle_id = essai.ctrl(:'i1'))) \g /dev/null

select essai.garder('t28', essai.repondre(:'gouv', essai.ctrl(:'i1', 1), '1-1', 'non_conforme')) \g /dev/null
select essai.verifier('un contrôle conforme ne se modifie plus', essai.code(essai.r('t28')) = 'CONTROLE_CLOS',
  essai.r('t28')::text) \g /dev/null

-- ----------------------------------------------------------------------------
-- H13. Double validation et photo (suite)
-- ----------------------------------------------------------------------------
select essai.geste(:'fdc', :'i2', 'commencer') \g /dev/null
select essai.geste(:'fdc', :'i2', 'terminer') \g /dev/null
select essai.verifier('la suite prend sa procédure : double validation et photo demandée',
  (select sop_id = 'sop-suite' and double_validation and photo_requise and jsonb_array_length(points) = 2
     from public.controles where id = essai.ctrl(:'i2'))) \g /dev/null

select essai.garder('t20b', essai.repondre(:'fdc', essai.ctrl(:'i2'), '1-1', 'conforme')) \g /dev/null
select essai.verifier('double validation : la femme de chambre qui a fait le ménage en est chargée et remplit la checklist',
  (select assignee from public.controles where id = essai.ctrl(:'i2')) = :'fdc'
  and (essai.r('t20b') ->> 'n')::int = 1,
  essai.r('t20b')::text) \g /dev/null

select essai.repondre(:'gouv', essai.ctrl(:'i2'), '1-1', 'conforme') \g /dev/null
select essai.repondre(:'gouv', essai.ctrl(:'i2'), '1-2', 'conforme') \g /dev/null
select essai.garder('t21', essai.valider(:'gouv', essai.ctrl(:'i2'), 'conforme')) \g /dev/null
select essai.verifier('double validation : décider sans avoir envoyé est refusé', essai.code(essai.r('t21')) = 'DOUBLE_VALIDATION',
  essai.r('t21')::text) \g /dev/null

select essai.garder('t22', essai.valider(:'gouv', essai.ctrl(:'i2'), 'soumettre')) \g /dev/null
select essai.verifier('envoyer sans la photo demandée est refusé', essai.code(essai.r('t22')) = 'PHOTO_REQUISE',
  essai.r('t22')::text) \g /dev/null

select essai.garder('t23a', essai.maj(:'gouv', essai.ctrl(:'i2'), $s$photo_chemin = 'etab-autre/x/photo.jpg'$s$)) \g /dev/null
select essai.garder('t23b', essai.maj(:'gouv', essai.ctrl(:'i2'),
  format('photo_chemin = %L', 'etab-h/' || essai.ctrl(:'i2') || '/0a0a0a0a-0000-4000-a000-000000000001.jpg'))) \g /dev/null
select essai.verifier('la photo se range sous la maison et le contrôle, sinon refus',
  essai.code(essai.r('t23a')) = 'PHOTO_CHEMIN' and (essai.r('t23b') ->> 'n')::int = 1,
  essai.r('t23a')::text || ' ' || essai.r('t23b')::text) \g /dev/null

select essai.garder('t24', essai.valider(:'gouv', essai.ctrl(:'i2'), 'soumettre')) \g /dev/null
select essai.verifier('envoyé à la validation : « à valider », exécutante notée',
  (essai.r('t24') ->> 'statut') = 'a_valider'
  and (select executants = array[:'gouv'] and execute_par = :'gouv' from public.controles where id = essai.ctrl(:'i2')),
  essai.r('t24')::text) \g /dev/null

select essai.garder('t25', essai.valider(:'gouv', essai.ctrl(:'i2'), 'conforme')) \g /dev/null
select essai.verifier('double validation : l''exécutante ne valide pas son propre contrôle',
  essai.code(essai.r('t25')) = 'DOUBLE_VALIDATION'
  and (select statut from public.controles where id = essai.ctrl(:'i2')) = 'a_valider',
  essai.r('t25')::text) \g /dev/null

select essai.garder('t26', essai.valider(:'fdc', essai.ctrl(:'i2'), 'conforme')) \g /dev/null
select essai.verifier('sans le droit Inspecter, une femme de chambre ne valide pas', essai.code(essai.r('t26')) = 'VALIDATION_RESERVEE',
  essai.r('t26')::text) \g /dev/null

select essai.garder('t27', essai.valider(:'gouv2', essai.ctrl(:'i2'), 'conforme')) \g /dev/null
select essai.verifier('une seconde gouvernante valide : contrôle conforme, intervention conforme',
  (essai.r('t27') ->> 'statut') = 'conforme'
  and (select valide_par from public.controles where id = essai.ctrl(:'i2')) = :'gouv2'
  and (select statut from public.interventions where id = :'i2') = 'conforme',
  essai.r('t27')::text) \g /dev/null

-- ----------------------------------------------------------------------------
-- H13. Contrôle manuel, blocage d'une chambre, dérogation
-- ----------------------------------------------------------------------------
select essai.garder('t29', essai.sous(:'recep', format($q$
  insert into public.controles (etablissement_id, chambre_id, titre, points, bloque, statut, cle, origine, valide_par, derogation_at, derogation_motif)
  values ('etab-h', %L, 'Climatisation réparée', '[{"id":"a","libelle":"Air froid","critique":true,"resultat":"conforme"}]',
          array['chambre_prete'], 'conforme', 'intervention:faux:0', 'intervention', %L, now(), 'forgé')
  returning jsonb_build_object('id', id, 'statut', statut, 'cle', cle, 'origine', origine, 'valide_par', valide_par,
                               'derogation', derogation_at, 'resultat', points -> 0 -> 'resultat', 'cree', created_by)$q$,
  :'c103', :'recep'))) \g /dev/null
select essai.verifier('créer un contrôle à la main : statut, clé, origine, validation et réponses forgés sont repris par la base',
  (essai.r('t29') ->> 'statut') = 'a_faire' and (essai.r('t29') ->> 'origine') = 'manuel'
  and (essai.r('t29') ->> 'cle') <> 'intervention:faux:0' and (essai.r('t29') -> 'valide_par') = 'null'::jsonb
  and (essai.r('t29') -> 'derogation') = 'null'::jsonb and (essai.r('t29') -> 'resultat') = 'null'::jsonb
  and (essai.r('t29') ->> 'cree') = :'recep',
  essai.r('t29')::text) \g /dev/null
insert into essai.memo values ('cm', essai.r('t29') ->> 'id');

select essai.garder('t30', essai.sous(:'cuisinier', format($q$
  insert into public.controles (etablissement_id, chambre_id, titre) values ('etab-h', %L, 'Essai') returning jsonb_build_object('id', id)$q$, :'c103'))) \g /dev/null
select essai.garder('t31', essai.sous(:'consultant', format($q$
  insert into public.controles (etablissement_id, chambre_id, titre) values ('etab-h', %L, 'Essai') returning jsonb_build_object('id', id)$q$, :'c201'))) \g /dev/null
select essai.verifier('un cuisinier ne crée pas de contrôle ; une chambre d''une autre maison est refusée',
  (essai.r('t30') ->> 'erreur') = '42501' and essai.code(essai.r('t31')) = 'CONTROLE_ETABLISSEMENT',
  essai.r('t30')::text || ' ' || essai.r('t31')::text) \g /dev/null

select essai.garder('t31b', essai.sous(:'recep', format($q$
  insert into public.controles (etablissement_id, chambre_id, titre, valideur) values ('etab-h', %L, 'Essai', %L)
  returning jsonb_build_object('id', id)$q$, :'c103', :'recep'))) \g /dev/null
select essai.garder('t31c', essai.maj(:'recep', essai.m('cm')::uuid, 'valideur_role = ''receptionniste''')) \g /dev/null
select essai.garder('t31d', essai.sous(:'gouv', format($q$
  insert into public.controles (etablissement_id, chambre_id, intervention_id, titre, valideur) values ('etab-h', %L, %L, 'Essai', %L)
  returning jsonb_build_object('id', id, 'intervention', intervention_id, 'chambre', chambre_id, 'valideur', valideur)$q$,
  :'c104', :'i5', :'gouv'))) \g /dev/null
select essai.verifier('désigner qui valide demande le droit Inspecter ; un contrôle écrit à la main ne se lie pas à une intervention',
  essai.code(essai.r('t31b')) = 'VALIDEUR_RESERVE' and essai.code(essai.r('t31c')) = 'VALIDEUR_RESERVE'
  and (essai.r('t31d') -> 'intervention') = 'null'::jsonb and (essai.r('t31d') ->> 'chambre') = :'c104'
  and (essai.r('t31d') ->> 'valideur') = :'gouv',
  essai.r('t31b')::text || ' ' || essai.r('t31c')::text || ' ' || essai.r('t31d')::text) \g /dev/null

select essai.geste(:'fdc', :'i3', 'commencer') \g /dev/null
select essai.garder('t32', essai.geste(:'fdc', :'i3', 'terminer')) \g /dev/null
select essai.verifier('une recouche sans contrôle requis ne passe pas conforme tant qu''un contrôle manuel bloque la chambre',
  essai.code(essai.r('t32')) = 'CONTROLE_BLOQUANT'
  and (select statut from public.interventions where id = :'i3') = 'en_cours',
  essai.r('t32')::text) \g /dev/null

select essai.garder('t33', essai.cgeste(:'gouv', essai.m('cm')::uuid, 'annuler', 'Plus utile')) \g /dev/null
select essai.garder('t34', essai.deroger(:'gouv', essai.m('cm')::uuid, 'Arrivée imminente')) \g /dev/null
select essai.verifier('annuler un contrôle qui bloque et déroger sont réservés à la direction',
  essai.code(essai.r('t33')) = 'DIRECTION_RESERVEE' and essai.code(essai.r('t34')) = 'DIRECTION_RESERVEE',
  essai.r('t33')::text || ' ' || essai.r('t34')::text) \g /dev/null

select essai.garder('t35', essai.deroger(:'patron', essai.m('cm')::uuid, '   ')) \g /dev/null
select essai.verifier('une dérogation sans motif est refusée', essai.code(essai.r('t35')) = 'MOTIF_REQUIS',
  essai.r('t35')::text) \g /dev/null

select essai.garder('t38', essai.deroger(:'etranger', essai.m('cm')::uuid, 'Essai')) \g /dev/null
select essai.verifier('un compte d''une autre maison ne voit pas le contrôle', essai.code(essai.r('t38')) = 'CONTROLE_INCONNU',
  essai.r('t38')::text) \g /dev/null

select essai.garder('t36', essai.deroger(:'patron', essai.m('cm')::uuid, 'Arrivée VIP à 14 h, technicien passé')) \g /dev/null
select essai.verifier('la direction déroge : blocage levé, contrôle toujours à faire, motif au journal',
  (essai.r('t36') ->> 'resultat') = 'applique'
  and (select statut = 'a_faire' and derogation_par = :'patron' and derogation_motif = 'Arrivée VIP à 14 h, technicien passé'
         from public.controles where id = essai.m('cm')::uuid)
  and public.hotel_controles_bloquants(:'c103') = 0
  and exists (select 1 from public.controles_journal where controle_id = essai.m('cm')::uuid and action = 'derogation'
              and motif = 'Arrivée VIP à 14 h, technicien passé' and par = :'patron'),
  essai.r('t36')::text) \g /dev/null

select essai.garder('t37', essai.geste(:'fdc', :'i3', 'terminer')) \g /dev/null
select essai.verifier('après la dérogation, la recouche se termine', (essai.r('t37') ->> 'statut') = 'conforme',
  essai.r('t37')::text) \g /dev/null

select essai.garder('t37b', essai.deroger(:'patron', essai.m('cm')::uuid, 'Encore')) \g /dev/null
select essai.verifier('une seconde dérogation du même contrôle répond en conflit, sans rien écrire',
  (essai.r('t37b') ->> 'resultat') = 'conflit'
  and (select count(*) from public.controles_journal where controle_id = essai.m('cm')::uuid and action = 'derogation') = 1,
  essai.r('t37b')::text) \g /dev/null

select essai.garder('t37c', essai.cgeste(:'gouv', essai.m('cm')::uuid, 'bloquer', 'Client dans la chambre')) \g /dev/null
select essai.garder('t37d', essai.cgeste(:'gouv', essai.m('cm')::uuid, 'debloquer')) \g /dev/null
select essai.verifier('bloquer avec un motif puis débloquer un contrôle',
  (essai.r('t37c') ->> 'statut') = 'bloque' and (essai.r('t37d') ->> 'statut') = 'a_faire'
  and exists (select 1 from public.controles_journal where controle_id = essai.m('cm')::uuid and action = 'bloquer'
              and motif = 'Client dans la chambre'),
  essai.r('t37c')::text || ' ' || essai.r('t37d')::text) \g /dev/null

select essai.garder('t37e', essai.cgeste(:'gouv', essai.m('cm')::uuid, 'annuler', 'Fait par le technicien')) \g /dev/null
select essai.verifier('un contrôle déjà dérogé s''annule par la gouvernance, motif exigé',
  (essai.r('t37e') ->> 'statut') = 'annule'
  and (select motif from public.controles where id = essai.m('cm')::uuid) = 'Fait par le technicien',
  essai.r('t37e')::text) \g /dev/null

-- ----------------------------------------------------------------------------
-- H13. Intervention annulée, reprise par le geste, ancien front
-- ----------------------------------------------------------------------------
select essai.geste(:'fdc', :'i5', 'commencer') \g /dev/null
select essai.geste(:'fdc', :'i5', 'terminer') \g /dev/null
select essai.garder('t39', essai.geste(:'gouv', :'i5', 'annuler', 'Client prolonge')) \g /dev/null
select essai.verifier('une intervention annulée annule son contrôle, avec le motif',
  (essai.r('t39') ->> 'statut') = 'annulee'
  and (select statut = 'annule' and motif = 'Intervention annulée : Client prolonge' from public.controles where id = essai.ctrl(:'i5')),
  essai.r('t39')::text) \g /dev/null

insert into public.interventions (id, etablissement_id, chambre_id, jour, type, controle_requis) values
  (:'i6', 'etab-h', :'c104', essai.m('J')::date, 'a_blanc', true);
select essai.geste(:'fdc', :'i6', 'commencer') \g /dev/null
select essai.geste(:'fdc', :'i6', 'terminer') \g /dev/null
select essai.garder('t40', essai.geste(:'gouv', :'i6', 'refuser', 'Poussière sous le lit')) \g /dev/null
select essai.verifier('faire reprendre par le geste clôt le contrôle ouvert en non conforme, avec le motif',
  (essai.r('t40') ->> 'statut') = 'a_faire'
  and (select statut = 'non_conforme' and commentaire = 'Poussière sous le lit' and valide_par = :'gouv'
         from public.controles where id = essai.ctrl(:'i6')),
  essai.r('t40')::text) \g /dev/null

select essai.garder('t42', essai.sous(:'fdc', format('with u as (update public.chambres set statut_menage = ''propre'' where id = %L returning 1) select jsonb_build_object(''n'', count(*)) from u', :'c104'))) \g /dev/null
select essai.verifier('ancien front : « propre » sur une chambre en reprise passe, et crée le contrôle du tour suivant',
  (essai.r('t42') ->> 'n')::int = 1
  and (select statut from public.interventions where id = :'i6') = 'a_controler'
  and essai.ctrl(:'i6', 1) is not null
  and (select statut from public.controles where id = essai.ctrl(:'i6', 1)) = 'a_faire',
  essai.r('t42')::text) \g /dev/null

select essai.garder('t42b', essai.sous(:'fdc', format('with u as (update public.chambres set statut_menage = ''en_cours'' where id = %L returning 1) select jsonb_build_object(''n'', count(*)) from u', :'c104'))) \g /dev/null
select essai.garder('t42c', essai.sous(:'fdc', format('with u as (update public.chambres set statut_menage = ''propre'' where id = %L returning 1) select jsonb_build_object(''n'', count(*)) from u', :'c104'))) \g /dev/null
select essai.verifier('ancien front : redire « propre » pendant que le contrôle bloque est refusé',
  essai.code(essai.r('t42c')) = 'CONTROLE_BLOQUANT',
  essai.r('t42b')::text || ' ' || essai.r('t42c')::text) \g /dev/null

-- ----------------------------------------------------------------------------
-- H13. Photos en bucket privé
-- ----------------------------------------------------------------------------
select essai.verifier('compartiment controles-photos privé, 5 Mo, images seulement',
  exists (select 1 from storage.buckets where id = 'controles-photos' and public = false and file_size_limit = 5242880
          and allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp'])) \g /dev/null

insert into essai.memo values ('photo', 'etab-h/' || essai.ctrl(:'i6', 1) || '/0b0b0b0b-0000-4000-a000-000000000001.jpg');
select essai.garder('t43a', essai.sous(:'gouv', format($q$insert into storage.objects (bucket_id, name) values ('controles-photos', %L) returning jsonb_build_object('ok', true)$q$, essai.m('photo')))) \g /dev/null
select essai.garder('t43b', essai.sous(:'cuisinier', format($q$insert into storage.objects (bucket_id, name) values ('controles-photos', %L) returning jsonb_build_object('ok', true)$q$,
  'etab-h/' || essai.ctrl(:'i6', 1) || '/0b0b0b0b-0000-4000-a000-000000000002.jpg'))) \g /dev/null
select essai.garder('t43c', essai.sous(:'gouv', format($q$insert into storage.objects (bucket_id, name) values ('controles-photos', %L) returning jsonb_build_object('ok', true)$q$,
  'etab-h/' || essai.ctrl(:'i1', 1) || '/0b0b0b0b-0000-4000-a000-000000000003.jpg'))) \g /dev/null
select essai.garder('t43d', essai.sous(:'gouv', format($q$insert into storage.objects (bucket_id, name) values ('controles-photos', %L) returning jsonb_build_object('ok', true)$q$,
  'etab-h/' || essai.ctrl(:'i6', 1) || '/autre-nom.jpg'))) \g /dev/null
select essai.verifier('déposer une photo : la gouvernante sur un contrôle en cours ; refus au cuisinier, sur un contrôle clos, hors gabarit',
  (essai.r('t43a') ->> 'ok') = 'true' and (essai.r('t43b') ->> 'erreur') = '42501'
  and (essai.r('t43c') ->> 'erreur') = '42501' and (essai.r('t43d') ->> 'erreur') = '42501',
  concat_ws(' ', essai.r('t43a'), essai.r('t43b'), essai.r('t43c'), essai.r('t43d'))) \g /dev/null

select essai.verifier('lire une photo : la maison du contrôle oui, une autre maison non',
  (essai.sous(:'fdc', format('select jsonb_build_object(''n'', count(*)) from storage.objects where name = %L', essai.m('photo'))) ->> 'n')::int = 1
  and (essai.sous(:'etranger', format('select jsonb_build_object(''n'', count(*)) from storage.objects where name = %L', essai.m('photo'))) ->> 'n')::int = 0) \g /dev/null

-- ----------------------------------------------------------------------------
-- H13. Droits d'exécution, search_path, RLS
-- ----------------------------------------------------------------------------
select essai.verifier('les trois RPC : authenticated seulement, jamais anon ni public',
  has_function_privilege('authenticated', 'public.controle_valider(uuid, text, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.controle_geste(uuid, text, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.controle_deroger(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.controle_valider(uuid, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.controle_geste(uuid, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.controle_deroger(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.hotel_controles_bloquants(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.controles_avancer_intervention(uuid, text, text, text)', 'execute')) \g /dev/null

select essai.verifier('toutes les fonctions neuves en SECURITY DEFINER fixent leur search_path',
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef
       and p.proname in ('controle_valider', 'controle_geste', 'controle_deroger', 'controles_avancer_intervention',
                         'controles_journaliser', 'interventions_controles', 'chambres_controle_bloquant',
                         'hotel_controles_bloquants', 'controles_peut_gerer')
       and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))
  and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef
          and p.proname in ('controle_valider', 'controle_geste', 'controle_deroger')) = 3) \g /dev/null

select essai.verifier('RLS active sur controles et controles_journal ; aucun droit DELETE ni anon',
  (select relrowsecurity from pg_class where oid = 'public.controles'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.controles_journal'::regclass)
  and not has_table_privilege('authenticated', 'public.controles', 'delete')
  and not has_table_privilege('anon', 'public.controles', 'select')
  and not has_table_privilege('authenticated', 'public.controles_journal', 'insert')) \g /dev/null

select essai.verifier('le journal ne s''écrit pas à la main',
  (essai.sous(:'consultant', format($q$insert into public.controles_journal (etablissement_id, controle_id, action, nouveau) values ('etab-h', %L, 'faux', 'conforme') returning jsonb_build_object('ok', true)$q$, essai.ctrl(:'i1'))) ->> 'erreur') = '42501') \g /dev/null

-- ----------------------------------------------------------------------------
-- H14. Demandes acceptées et vérifiées
-- ----------------------------------------------------------------------------
select essai.garder('d1', essai.sous(:'recep', format($q$
  insert into public.demandes (etablissement_id, chambre_id, origine, pole, titre, verification_requise, categorie, acceptee_par, verifiee_par)
  values ('etab-h', %L, 'collegue', 'technique', 'Robinet qui fuit', true, 'technique', %L, %L)
  returning jsonb_build_object('id', id, 'acceptee_par', acceptee_par, 'verifiee_par', verifiee_par, 'statut', statut)$q$,
  :'c101', :'fdc', :'fdc'))) \g /dev/null
select essai.verifier('créer une demande : l''acceptation se signe au nom de qui écrit, la vérification ne se forge pas',
  (essai.r('d1') ->> 'acceptee_par') = :'recep' and (essai.r('d1') -> 'verifiee_par') = 'null'::jsonb
  and (essai.r('d1') ->> 'statut') = 'ouverte',
  essai.r('d1')::text) \g /dev/null
insert into essai.memo values ('dm', essai.r('d1') ->> 'id');

select essai.garder('d2', essai.majdemande(:'fdc', essai.m('dm')::uuid, format('acceptee_par = %L, statut = ''en_cours''', :'gouv'))) \g /dev/null
select essai.verifier('accepter une demande : la base inscrit la personne qui accepte et l''heure, au journal',
  (select acceptee_par = :'fdc' and acceptee_at is not null from public.demandes where id = essai.m('dm')::uuid)
  and exists (select 1 from public.demandes_journal where demande_id = essai.m('dm')::uuid and action = 'acceptee' and detail = :'fdc'),
  essai.r('d2')::text) \g /dev/null

select essai.garder('d3', essai.majdemande(:'fdc', essai.m('dm')::uuid, 'statut = ''faite''')) \g /dev/null
select essai.verifier('« faite » d''une demande à vérifier la met « à vérifier », auteur et heure gardés',
  (essai.r('d3') ->> 'statut') = 'a_verifier'
  and (select faite_par = :'fdc' and faite_at is not null and verifiee_par is null from public.demandes where id = essai.m('dm')::uuid),
  essai.r('d3')::text) \g /dev/null

select essai.garder('d4', essai.majdemande(:'fdc', essai.m('dm')::uuid, 'statut = ''faite''')) \g /dev/null
select essai.garder('d5', essai.majdemande(:'cuisinier', essai.m('dm')::uuid, 'statut = ''faite''')) \g /dev/null
select essai.garder('d6', essai.majdemande(:'fdc', essai.m('dm')::uuid, 'verification_requise = false')) \g /dev/null
select essai.verifier('la vérification ne revient ni à l''exécutante ni à un cuisinier ; elle ne se retire pas d''une demande finie',
  essai.code(essai.r('d4')) = 'VERIFICATION_PAR_EXECUTANT' and essai.code(essai.r('d5')) = 'VERIFICATION_RESERVEE'
  and essai.code(essai.r('d6')) = 'VERIFICATION_FIGEE'
  and (select statut from public.demandes where id = essai.m('dm')::uuid) = 'a_verifier',
  concat_ws(' ', essai.r('d4'), essai.r('d5'), essai.r('d6'))) \g /dev/null

select essai.garder('d7', essai.majdemande(:'recep', essai.m('dm')::uuid, format('statut = ''faite'', verifiee_par = %L', :'gouv'))) \g /dev/null
select essai.verifier('la créatrice vérifie : « faite », vérifiée par elle, travail toujours au nom de l''exécutante',
  (essai.r('d7') ->> 'statut') = 'faite'
  and (select verifiee_par = :'recep' and verifiee_at is not null and faite_par = :'fdc' from public.demandes where id = essai.m('dm')::uuid),
  essai.r('d7')::text) \g /dev/null

select essai.garder('d8', essai.majdemande(:'recep', essai.m('dm')::uuid, 'statut = ''en_cours''')) \g /dev/null
select essai.verifier('rouvrir une demande vérifiée efface la fin et la vérification',
  (select statut = 'en_cours' and faite_par is null and verifiee_par is null and verifiee_at is null
     from public.demandes where id = essai.m('dm')::uuid), essai.r('d8')::text) \g /dev/null

select essai.garder('d9', essai.sous(:'fdc', $q$
  insert into public.demandes (etablissement_id, origine, pole, titre) values ('etab-h', 'collegue', 'etages', 'Oreiller')
  returning jsonb_build_object('id', id)$q$)) \g /dev/null
select essai.garder('d10', essai.majdemande(:'fdc', (essai.r('d9') ->> 'id')::uuid, 'statut = ''faite''')) \g /dev/null
select essai.verifier('sans vérification demandée, « faite » se clôt comme avant',
  (essai.r('d10') ->> 'statut') = 'faite'
  and (select faite_par from public.demandes where id = (essai.r('d9') ->> 'id')::uuid) = :'fdc',
  essai.r('d10')::text) \g /dev/null

select essai.garder('d11', essai.majdemande(:'fdc', (essai.r('d9') ->> 'id')::uuid, 'statut = ''perdue''')) \g /dev/null
select essai.garder('d12', essai.majdemande(:'fdc', (essai.r('d9') ->> 'id')::uuid, 'categorie = ''bar''')) \g /dev/null
select essai.verifier('statut et catégorie hors liste refusés par les contraintes',
  (essai.r('d11') ->> 'erreur') = '23514' and (essai.r('d12') ->> 'erreur') = '23514',
  essai.r('d11')::text || ' ' || essai.r('d12')::text) \g /dev/null

select essai.verifier('QR public : « à vérifier » se lit « prise » (lecture du corps de la fonction)',
  pg_get_functiondef('public.demande_chambre_suivi(text, text)'::regprocedure) like '%when ''a_verifier'' then ''prise''%'
  and has_function_privilege('anon', 'public.demande_chambre_suivi(text, text)', 'execute')) \g /dev/null

-- ----------------------------------------------------------------------------
-- Sortie de « hors service » vers propre : refusée tant qu'un contrôle bloque
-- ----------------------------------------------------------------------------
select essai.garder('t65', essai.sous(:'gouv', format($q$
  insert into public.controles (etablissement_id, chambre_id, titre, bloque) values ('etab-h', %L, 'Chauffage', array['chambre_prete'])
  returning jsonb_build_object('id', id)$q$, :'c105'))) \g /dev/null
update public.chambres set statut_menage = 'hors_service' where id = :'c105';
select essai.garder('t66', essai.sous(:'gouv', format($q$
  with u as (update public.chambres set statut_menage = 'propre' where id = %L returning 1) select jsonb_build_object('n', count(*)) from u$q$, :'c105'))) \g /dev/null
select essai.verifier('une chambre hors service ne passe pas propre tant qu''un contrôle la bloque',
  essai.code(essai.r('t66')) = 'CONTROLE_BLOQUANT'
  and (select statut_menage from public.chambres where id = :'c105') = 'hors_service',
  essai.r('t66')::text) \g /dev/null
select essai.cgeste(:'patron', (essai.r('t65') ->> 'id')::uuid, 'annuler', 'Chauffage réparé') \g /dev/null
update public.chambres set statut_menage = 'a_faire' where id = :'c105';

-- ----------------------------------------------------------------------------
-- Sans checklist de ménage : le circuit d'avant, sans contrôle (front déployé)
-- ----------------------------------------------------------------------------
update public.sops set actif = false where menage_checklist;
insert into public.interventions (id, etablissement_id, chambre_id, jour, type, controle_requis) values
  (:'i7', 'etab-h', :'c105', essai.m('J')::date, 'depart', true);
select essai.geste(:'fdc', :'i7', 'commencer') \g /dev/null
select essai.geste(:'fdc', :'i7', 'terminer') \g /dev/null
select essai.garder('t70', essai.geste(:'gouv', :'i7', 'valider')) \g /dev/null
select essai.verifier('sans checklist de ménage active, aucun contrôle : la gouvernante valide l''intervention comme avant',
  (essai.r('t70') ->> 'statut') = 'conforme'
  and not exists (select 1 from public.controles where intervention_id = :'i7')
  and (select statut_menage from public.chambres where id = :'c105') = 'inspectee',
  essai.r('t70')::text) \g /dev/null
update public.sops set actif = true where menage_checklist;

-- ----------------------------------------------------------------------------
-- Réglages de ménage des procédures : direction ou droit Inspecter
-- ----------------------------------------------------------------------------
create function essai.majsop(p_uid text, p_sop text, p_set text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('with u as (update public.sops set %s where id = %L returning 1) select jsonb_build_object(''n'', count(*)) from u', p_set, p_sop));
$f$;
select essai.garder('s1', essai.majsop(:'fdc', 'sop-double', $q$sections = '[{"id":"s1","titre":"Salle de bain","etapes":[{"id":"e1","label":"Lavabo propre","critique":false}]}]'$q$)) \g /dev/null
select essai.garder('s2', essai.majsop(:'fdc', 'sop-suite', 'actif = false')) \g /dev/null
select essai.garder('s2b', essai.majsop(:'fdc', 'sop-generique', 'ordre = -10')) \g /dev/null
select essai.garder('s2c', essai.majsop(:'fdc', 'sop-generique', 'created_at = now() - interval ''10 years''')) \g /dev/null
select essai.verifier('ni l''ordre ni la date de création d''une checklist ne changent : ils décident de la checklist choisie',
  essai.code(essai.r('s2b')) = 'MENAGE_REGLAGE_RESERVE' and essai.code(essai.r('s2c')) = 'MENAGE_REGLAGE_RESERVE'
  and (select ordre from public.sops where id = 'sop-generique') is distinct from -10,
  concat_ws(' ', essai.r('s2b'), essai.r('s2c'))) \g /dev/null
select essai.garder('s3', essai.sous(:'fdc', $q$with u as (delete from public.sops where id = 'sop-double' returning 1) select jsonb_build_object('n', count(*)) from u$q$)) \g /dev/null
select essai.verifier('la femme de chambre ne change pas les étapes, l''état ni l''existence d''une checklist de ménage',
  essai.code(essai.r('s1')) = 'MENAGE_REGLAGE_RESERVE' and essai.code(essai.r('s2')) = 'MENAGE_REGLAGE_RESERVE'
  and essai.code(essai.r('s3')) = 'MENAGE_REGLAGE_RESERVE'
  and (select actif and jsonb_array_length(sections) = 2 from public.sops where id = 'sop-double')
  and (select actif from public.sops where id = 'sop-suite'),
  concat_ws(' ', essai.r('s1'), essai.r('s2'), essai.r('s3'))) \g /dev/null
select essai.garder('s4', essai.majsop(:'fdc', 'sop-autre', 'menage_checklist = true')) \g /dev/null
select essai.garder('s5', essai.majsop(:'recep', 'sop-double', 'controle_photo_requise = true')) \g /dev/null
select essai.garder('s6', essai.sous(:'recep', $q$
  insert into public.sops (etablissement_id, titre, categorie, menage_types) values ('etab-h', 'Recouche', 'Ménage', array['recouche'])
  returning jsonb_build_object('id', id)$q$)) \g /dev/null
select essai.verifier('marquer, cibler ou régler une checklist est refusé sans la direction ni le droit Inspecter',
  essai.code(essai.r('s4')) = 'MENAGE_REGLAGE_RESERVE' and essai.code(essai.r('s5')) = 'MENAGE_REGLAGE_RESERVE'
  and essai.code(essai.r('s6')) = 'MENAGE_REGLAGE_RESERVE'
  and not (select menage_checklist from public.sops where id = 'sop-autre'),
  concat_ws(' ', essai.r('s4'), essai.r('s5'), essai.r('s6'))) \g /dev/null
select essai.garder('s7', essai.majsop(:'fdc', 'sop-autre', $q$titre = 'Ouverture du bar, version 2', sections = '[{"id":"s1","titre":"Bar","etapes":[]}]'$q$)) \g /dev/null
select essai.garder('s8', essai.majsop(:'fdc', 'sop-double', 'titre = ''Contrôle double, version 2''')) \g /dev/null
select essai.verifier('une procédure qui n''est pas une checklist reste libre, et le titre d''une checklist aussi',
  (essai.r('s7') ->> 'n') = '1' and (essai.r('s8') ->> 'n') = '1', concat_ws(' ', essai.r('s7'), essai.r('s8'))) \g /dev/null
select essai.garder('s9', essai.majsop(:'gouv', 'sop-double', $q$controle_photo_requise = true, menage_categories = array['Double', 'Twin']$q$)) \g /dev/null
select essai.garder('s10', essai.majsop(:'patron', 'sop-autre', 'menage_checklist = true')) \g /dev/null
select essai.verifier('la gouvernante (droit Inspecter) et la direction règlent les checklists',
  (essai.r('s9') ->> 'n') = '1' and (essai.r('s10') ->> 'n') = '1'
  and (select controle_photo_requise from public.sops where id = 'sop-double'),
  concat_ws(' ', essai.r('s9'), essai.r('s10'))) \g /dev/null
update public.sops set controle_photo_requise = false, menage_categories = array['Double'], titre = 'Contrôle chambre double' where id = 'sop-double';
update public.sops set menage_checklist = false where id = 'sop-autre';

-- ----------------------------------------------------------------------------
-- Retour arrière puis rejeu
-- ----------------------------------------------------------------------------
delete from storage.objects where bucket_id = 'controles-photos';
\i :inverse
select essai.verifier('retour arrière : contrôles, fonctions, déclencheurs, bucket et colonnes retirés ; demandes intactes',
  to_regclass('public.controles') is null and to_regclass('public.controles_journal') is null
  and to_regprocedure('public.controle_valider(uuid, text, text, text)') is null
  and not exists (select 1 from pg_trigger where tgname in ('trg_interventions_controles', 'trg_chambres_controle_bloquant'))
  and not exists (select 1 from storage.buckets where id = 'controles-photos')
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'demandes' and column_name = 'verification_requise')
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sops' and column_name = 'menage_checklist')
  and to_regprocedure('public.sops_menage_garde()') is null
  and (select count(*) from public.demandes) = 2
  and (select count(*) from public.interventions) = 6
  and pg_get_functiondef('public.demande_chambre_suivi(text, text)'::regprocedure) not like '%a_verifier%') \g /dev/null

begin;
\i :migration
commit;
begin;
\i :migration
commit;
select essai.verifier('migration appliquée de nouveau, deux fois de suite (idempotente)',
  to_regclass('public.controles') is not null
  and (select count(*) from pg_trigger where tgname = 'trg_interventions_controles') = 1
  and (select count(*) from pg_constraint where conname = 'demandes_statut_check') = 1
  and (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'controles_photos_%') = 3
  and (select count(*) from storage.buckets where id = 'controles-photos') = 1) \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom, left(detail, 160) as detail from essai.resultats order by n;
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
