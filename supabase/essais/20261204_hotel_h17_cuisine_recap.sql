-- ============================================================================
-- Essai du lot 4 de la refonte Hôtel (H17 : cuisine_recap, vigilances_expirer),
-- sur une base jetable sans réseau. Le lot 1 (H11a à H12) est en production :
-- il se charge avec le schéma, avant le jeu d'essai.
--   d=supabase/migrations; t=$(mktemp -d)
--   cat <schema.sql> $d/20261204_hotel_h11a_chambres_dimensions.sql $d/20261204_hotel_h11b_interventions.sql \
--       $d/20261204_hotel_h11c_automatisations.sql $d/20261204_hotel_h12_vigilances.sql > $t/schema-lot1.sql
--   bash supabase/essais/jouer.sh $t/schema-lot1.sql supabase/essais/20261204_hotel_h17_cuisine_recap.sql \
--       $d/20261204_hotel_h17_cuisine_recap.sql $d/20261204_hotel_h17_cuisine_recap.rollback.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026.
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
\set technicien 'c0000000-0000-4000-a000-000000000007'
\set serveur    'c0000000-0000-4000-a000-000000000008'
\set spa        'c0000000-0000-4000-a000-000000000009'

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

create function essai.etat(p_r jsonb) returns text language sql immutable as $f$
  select coalesce(p_r ->> 'erreur', 'ok');
$f$;
create function essai.code(p_r jsonb) returns text language sql immutable as $f$
  select case when p_r ? 'erreur' then split_part(p_r ->> 'message', ':', 1) else 'ok' end;
$f$;
create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;
create function essai.garder(p_cle text, p_r jsonb) returns void language sql as $f$
  insert into essai.memo values (p_cle, coalesce(p_r::text, 'null'))
  on conflict (cle) do update set valeur = excluded.valeur;
$f$;
create function essai.r(p_cle text) returns jsonb language sql stable as $f$
  select valeur::jsonb from essai.memo where cle = p_cle;
$f$;
-- Le récapitulatif lu par une personne pour un jour (décalage depuis aujourd'hui).
create function essai.recap(p_uid text, p_decalage integer default 0) returns jsonb language sql as $f$
  select essai.sous(p_uid, format($q$select public.cuisine_recap('etab-h', %L::date)$q$, (essai.m('J')::date + p_decalage)::text));
$f$;
-- Les libellés des vigilances d'un récapitulatif, triés.
create function essai.libelles(p_r jsonb) returns text[] language sql immutable as $f$
  select coalesce(array_agg(v ->> 'libelle' order by v ->> 'libelle'), '{}') from jsonb_array_elements(p_r -> 'vigilances') v;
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
  (:'technicien', 't@essai.test', 'technicien', array['etab-h'], true),
  (:'serveur', 's@essai.test', 'serveur', array['etab-h'], true),
  (:'spa', 'p@essai.test', 'praticien_spa', array['etab-h'], true);

insert into public.chambres (id, etablissement_id, numero, etage, categorie, statut_menage) values
  ('a0000000-0000-4000-a000-000000000101', 'etab-h', '101', '1', 'Double', 'propre'),
  ('a0000000-0000-4000-a000-000000000102', 'etab-h', '102', '1', 'Double', 'propre'),
  ('a0000000-0000-4000-a000-000000000103', 'etab-h', '103', '1', 'Double', 'a_faire'),
  ('a0000000-0000-4000-a000-000000000201', 'etab-autre', '201', '2', 'Double', 'propre');

insert into public.hotes (id, etablissement_id, prenom, nom, vip, allergies, preferences, occasions, telephone, email, notes, nationalite) values
  ('b0000000-0000-4000-a000-000000000001', 'etab-h', 'Anna', 'Keller', true, 'arachides', 'Végétarienne', 'Anniversaire', '+41790000000', 'anna@essai.test', 'Note interne', 'CH'),
  ('b0000000-0000-4000-a000-000000000002', 'etab-h', 'Luca', 'Rossi', false, null, null, null, null, null, null, null),
  ('b0000000-0000-4000-a000-000000000003', 'etab-autre', 'Eva', 'Weber', false, 'lait', null, null, null, null, null, null),
  ('b0000000-0000-4000-a000-000000000004', 'etab-h', 'Lena', 'Keller', false, 'lait', null, null, null, null, null, null),
  ('b0000000-0000-4000-a000-000000000005', 'etab-h', 'Paul', 'Muller', false, null, null, null, null, null, null, null);

insert into public.sejours (id, etablissement_id, chambre_id, hote_id, nom_hote, nb_adultes, nb_enfants, arrivee, depart, statut, pension, notes, prix_nuit, origine, demandes_speciales) values
  ('d0000000-0000-4000-a000-000000000101', 'etab-h', 'a0000000-0000-4000-a000-000000000101', 'b0000000-0000-4000-a000-000000000001', 'Keller', 1, 1, current_date - 1, current_date + 2, 'en_maison', 'demi', 'Client difficile', 240, 'Booking', 'Lit bébé'),
  ('d0000000-0000-4000-a000-000000000102', 'etab-h', 'a0000000-0000-4000-a000-000000000102', 'b0000000-0000-4000-a000-000000000002', 'Rossi', 2, 0, current_date, current_date + 1, 'prevu', 'aucune', null, null, null, null),
  ('d0000000-0000-4000-a000-000000000103', 'etab-h', 'a0000000-0000-4000-a000-000000000103', 'b0000000-0000-4000-a000-000000000002', 'Rossi', 2, 0, current_date - 3, current_date - 1, 'parti', 'demi', null, null, null, null),
  ('d0000000-0000-4000-a000-000000000201', 'etab-autre', 'a0000000-0000-4000-a000-000000000201', 'b0000000-0000-4000-a000-000000000003', 'Weber', 2, 0, current_date - 1, current_date + 1, 'en_maison', 'demi', null, null, null, null);

update public.sejours set
  arrivee = essai.m('J')::date + (arrivee - current_date),
  depart = essai.m('J')::date + (depart - current_date);

insert into public.sejour_occupants (id, etablissement_id, sejour_id, hote_id, prenom, nom, date_naissance, arrivee, depart, piece_numero, domicile_adresse) values
  ('e0000000-0000-4000-a000-000000000001', 'etab-h', 'd0000000-0000-4000-a000-000000000101', 'b0000000-0000-4000-a000-000000000001', 'Anna', 'Keller', date '1985-03-01', essai.m('J')::date - 1, essai.m('J')::date + 2, 'X123', 'Rue 1'),
  ('e0000000-0000-4000-a000-000000000002', 'etab-h', 'd0000000-0000-4000-a000-000000000101', 'b0000000-0000-4000-a000-000000000004', 'Lena', 'Keller', essai.m('J')::date - interval '8 years 2 days', essai.m('J')::date - 1, essai.m('J')::date + 2, 'X124', 'Rue 1');

insert into public.reservations (id, etablissement_id, date_service, service, heure_arrivee, nb_couverts, nom, statut) values
  ('f0000000-0000-4000-a000-000000000001', 'etab-h', essai.m('J')::date, 'soir', '19:30', 2, 'Keller', 'confirme'),
  ('f0000000-0000-4000-a000-000000000002', 'etab-h', essai.m('J')::date + 1, 'soir', '20:00', 2, 'Keller', 'confirme');
insert into public.sejour_liens (etablissement_id, sejour_id, type, cible_id) values
  ('etab-h', 'd0000000-0000-4000-a000-000000000101', 'reservation', 'f0000000-0000-4000-a000-000000000001'),
  ('etab-h', 'd0000000-0000-4000-a000-000000000101', 'reservation', 'f0000000-0000-4000-a000-000000000002');

-- Vigilances, posées sans session (le déclencheur garde alors les valeurs).
insert into public.vigilances (id, etablissement_id, niveau, nature, cible_type, occupant_id, sejour_id, hote_id, personne, allergenes, libelle, detail, consignes, services, consentement, fin, statut, motif_levee) values
  ('90000000-0000-4000-a000-000000000001', 'etab-h', 'critique', 'allergie_alimentaire', 'occupant', 'e0000000-0000-4000-a000-000000000002', null, null, 'Lena Keller, 8 ans', '{arachides}', 'Arachides', null, 'Aucune trace', '{cuisine,restaurant}', false, null, 'active', null),
  ('90000000-0000-4000-a000-000000000002', 'etab-h', 'information', 'regime', 'sejour', null, 'd0000000-0000-4000-a000-000000000101', null, null, '{}', 'Sans porc', null, null, '{cuisine}', false, null, 'active', null),
  ('90000000-0000-4000-a000-000000000003', 'etab-h', 'critique', 'allergie_entretien', 'sejour', null, 'd0000000-0000-4000-a000-000000000101', null, null, '{}', 'Javel', null, 'Produits sans chlore', '{etages}', false, null, 'active', null),
  ('90000000-0000-4000-a000-000000000004', 'etab-h', 'information', 'preference', 'hote', null, null, 'b0000000-0000-4000-a000-000000000001', 'Anna Keller', '{}', 'Table près de la fenêtre', null, null, '{restaurant}', true, null, 'active', null),
  ('90000000-0000-4000-a000-000000000005', 'etab-h', 'critique', 'allergie_alimentaire', 'sejour', null, 'd0000000-0000-4000-a000-000000000103', null, null, '{gluten}', 'Gluten', null, null, '{cuisine}', false, null, 'active', null),
  ('90000000-0000-4000-a000-000000000006', 'etab-h', 'information', 'preference', 'hote', null, null, 'b0000000-0000-4000-a000-000000000002', null, '{}', 'Eau plate', null, null, '{restaurant}', false, null, 'active', null),
  ('90000000-0000-4000-a000-000000000007', 'etab-h', 'information', 'preference', 'hote', null, null, 'b0000000-0000-4000-a000-000000000005', null, '{}', 'Oreiller ferme', null, null, '{etages}', false, null, 'active', null),
  ('90000000-0000-4000-a000-000000000008', 'etab-h', 'information', 'regime', 'sejour', null, 'd0000000-0000-4000-a000-000000000101', null, null, '{}', 'Sans sel', null, null, '{cuisine}', false, essai.m('J')::date - 1, 'active', null),
  ('90000000-0000-4000-a000-000000000009', 'etab-h', 'critique', 'allergie_alimentaire', 'sejour', null, 'd0000000-0000-4000-a000-000000000101', null, null, '{soja}', 'Soja', null, null, '{cuisine}', false, null, 'levee', 'Erreur de saisie');

-- ----------------------------------------------------------------------------
-- Migration
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;

-- ── Qui lit le récapitulatif ─────────────────────────────────────────────────
select essai.verifier('Droits : cuisine, salle, réception, direction lisent',
  essai.etat(essai.recap(:'cuisinier')) = 'ok' and essai.etat(essai.recap(:'serveur')) = 'ok'
  and essai.etat(essai.recap(:'recep')) = 'ok' and essai.etat(essai.recap(:'consultant')) = 'ok') \g /dev/null

select essai.verifier('Droits : étages, technique et spa ne lisent pas le récapitulatif',
  essai.code(essai.recap(:'fdc')) = 'CUISINE_RECAP_RESERVE' and essai.code(essai.recap(:'gouv')) = 'CUISINE_RECAP_RESERVE'
  and essai.code(essai.recap(:'technicien')) = 'CUISINE_RECAP_RESERVE' and essai.code(essai.recap(:'spa')) = 'CUISINE_RECAP_RESERVE') \g /dev/null

select essai.verifier('Droits : une autre maison et une session absente sont refusées',
  essai.code(essai.recap(:'etranger')) = 'CUISINE_RECAP_RESERVE'
  and essai.code(essai.sous('c0000000-0000-4000-a000-0000000000ff', $q$select public.cuisine_recap('etab-h', current_date)$q$)) = 'CUISINE_RECAP_RESERVE'
  and not has_function_privilege('anon', 'public.cuisine_recap(text, date)', 'execute')) \g /dev/null

select essai.verifier('Fenêtre : hier et deux semaines devant ; au-delà, refus',
  essai.etat(essai.recap(:'cuisinier', -1)) = 'ok' and essai.etat(essai.recap(:'cuisinier', 14)) = 'ok'
  and essai.code(essai.recap(:'cuisinier', 15)) = 'CUISINE_RECAP_JOUR' and essai.code(essai.recap(:'cuisinier', -2)) = 'CUISINE_RECAP_JOUR') \g /dev/null

-- ── Ce que le récapitulatif rend ─────────────────────────────────────────────
select essai.garder('k', essai.recap(:'cuisinier')) \g /dev/null

select essai.verifier('Séjours : présents du jour seulement (parti et autre maison exclus)',
  (select array_agg(x ->> 'nom_hote' order by x ->> 'numero') from jsonb_array_elements(essai.r('k') -> 'sejours') x) = array['Keller', 'Rossi'],
  (essai.r('k') -> 'sejours')::text) \g /dev/null

select essai.verifier('Donnée minimale : ni note, ni tarif, ni origine ; fiche hôte sans téléphone, e-mail, note ni nationalité',
  not exists (select 1 from jsonb_array_elements(essai.r('k') -> 'sejours') x where x ?| array['notes', 'prix_nuit', 'origine', 'tarif_id', 'identifiant'])
  and not exists (select 1 from jsonb_array_elements(essai.r('k') -> 'sejours') x where (x -> 'hote') ?| array['telephone', 'email', 'notes', 'nationalite', 'date_naissance'])
  and (select (x -> 'hote' ->> 'vip')::boolean and x -> 'hote' ->> 'occasions' = 'Anniversaire' from jsonb_array_elements(essai.r('k') -> 'sejours') x where x ->> 'numero' = '101')) \g /dev/null

select essai.verifier('Personnes : âge de l''enfant sans sa date, fiche propre de l''enfant avec ses allergies',
  (select x -> 'ages_enfants' = '[8]'::jsonb from jsonb_array_elements(essai.r('k') -> 'sejours') x where x ->> 'numero' = '101')
  and (select x -> 'personnes' = '[{"hote_id": "b0000000-0000-4000-a000-000000000004", "prenom": "Lena", "nom": "Keller", "allergies": "lait"}]'::jsonb
         from jsonb_array_elements(essai.r('k') -> 'sejours') x where x ->> 'numero' = '101')
  and not exists (select 1 from jsonb_array_elements(essai.r('k') -> 'sejours') x, jsonb_array_elements(x -> 'personnes') p where p ? 'date_naissance' or p ? 'piece_numero'),
  (select (x -> 'personnes')::text || ' ' || (x -> 'ages_enfants')::text from jsonb_array_elements(essai.r('k') -> 'sejours') x where x ->> 'numero' = '101')) \g /dev/null

select essai.verifier('Tables : la réservation liée du jour seulement',
  (select jsonb_array_length(x -> 'tables') = 1 and x -> 'tables' -> 0 ->> 'service' = 'soir'
     from jsonb_array_elements(essai.r('k') -> 'sejours') x where x ->> 'numero' = '101')) \g /dev/null

select essai.verifier('Vigilances, cuisine : destinées à la cuisine, actives et dans leurs dates (ni étages, ni levée, ni échue)',
  essai.libelles(essai.r('k')) = array['Arachides', 'Sans porc'], essai.libelles(essai.r('k'))::text) \g /dev/null

select essai.verifier('Vigilances : jamais le détail médical ; personne, consignes et allergènes rendus',
  not exists (select 1 from jsonb_array_elements(essai.r('k') -> 'vigilances') v where v ? 'detail')
  and (select v ->> 'personne' = 'Lena Keller, 8 ans' and v ->> 'consignes' = 'Aucune trace' and v -> 'allergenes' = '["arachides"]'::jsonb
         and v ->> 'sejour_id' = 'd0000000-0000-4000-a000-000000000101'
         from jsonb_array_elements(essai.r('k') -> 'vigilances') v where v ->> 'libelle' = 'Arachides')) \g /dev/null

select essai.verifier('Vigilances, salle : celles destinées à la salle (préférence de la fiche hôte comprise)',
  essai.libelles(essai.recap(:'serveur')) = array['Arachides', 'Eau plate', 'Table près de la fenêtre'], essai.libelles(essai.recap(:'serveur'))::text) \g /dev/null

select essai.verifier('Vigilances, réception : toutes celles de la cuisine et de la salle, pas celles des étages',
  essai.libelles(essai.recap(:'recep')) = array['Arachides', 'Eau plate', 'Sans porc', 'Table près de la fenêtre'], essai.libelles(essai.recap(:'recep'))::text) \g /dev/null

-- ── Lectures ─────────────────────────────────────────────────────────────────
select essai.verifier('Lecture : la cuisine confirme, le récapitulatif la rend ; le séjour n''est pas touché',
  essai.etat(essai.sous(:'cuisinier', format($q$with u as (insert into public.vigilance_lectures (vigilance_id, etablissement_id, pole, lu_par)
     values ('90000000-0000-4000-a000-000000000001', 'etab-h', 'cuisine', %L) returning 1) select to_jsonb(count(*)) from u$q$, :'cuisinier'))) = 'ok'
  and (select jsonb_array_length(essai.recap(:'recep') -> 'lectures')) = 1
  and (select l ->> 'pole' = 'cuisine' and l ->> 'lu_par' = :'cuisinier' from jsonb_array_elements(essai.recap(:'recep') -> 'lectures') l)) \g /dev/null

select essai.verifier('Lecture : un service ne voit que ses lectures (la salle ne voit pas celle de la cuisine)',
  (select jsonb_array_length(essai.recap(:'serveur') -> 'lectures')) = 0
  and (select jsonb_array_length(essai.recap(:'cuisinier') -> 'lectures')) = 1
  and (select jsonb_array_length(essai.recap(:'consultant') -> 'lectures')) = 1) \g /dev/null

select essai.verifier('Realtime : les lectures sont publiées',
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vigilance_lectures')) \g /dev/null

-- ── Expiration ───────────────────────────────────────────────────────────────
select essai.verifier('Expiration : refusée à une personne connectée',
  essai.etat(essai.sous(:'recep', $q$select to_jsonb(public.vigilances_expirer())$q$)) = '42501'
  and not has_function_privilege('authenticated', 'public.vigilances_expirer()', 'execute')) \g /dev/null

select public.vigilances_expirer() as n \gset
select essai.verifier('Expiration : séjour parti, fiche sans accord ni séjour, date de fin passée ; le reste demeure',
  :n = 3
  and (select array_agg(libelle order by libelle) from public.vigilances where statut = 'expiree') = array['Gluten', 'Oreiller ferme', 'Sans sel']
  and (select array_agg(libelle order by libelle) from public.vigilances where statut = 'active')
      = array['Arachides', 'Eau plate', 'Javel', 'Sans porc', 'Table près de la fenêtre']
  and (select statut from public.vigilances where libelle = 'Soja') = 'levee',
  'expirées : ' || :n) \g /dev/null

select essai.verifier('Expiration : rejouée, rien de plus ; la tâche du matin est posée',
  public.vigilances_expirer() = 0
  and exists (select 1 from cron.job where jobname = 'hotel-vigilances-expiration')) \g /dev/null

select essai.verifier('Expiration : une vigilance expirée reste close pour une personne',
  essai.code(essai.sous(:'recep', $q$with u as (update public.vigilances set libelle = 'Autre' where libelle = 'Gluten' returning 1) select to_jsonb(count(*)) from u$q$)) = 'VIGILANCE_CLOSE') \g /dev/null

-- ── Détail médical ───────────────────────────────────────────────────────────
select essai.verifier('Détail : refusé à l''insertion et à la modification (vigilances_sans_detail)',
  essai.etat(essai.sous(:'recep', $q$with u as (insert into public.vigilances (etablissement_id, niveau, nature, cible_type, sejour_id, libelle, detail, services)
      values ('etab-h', 'critique', 'allergie_alimentaire', 'sejour', 'd0000000-0000-4000-a000-000000000101', 'Lait', 'Choc en 2024', '{cuisine}') returning 1)
      select to_jsonb(count(*)) from u$q$)) = '23514'
  and essai.etat(essai.sous(:'recep', $q$with u as (update public.vigilances set detail = 'Choc en 2024' where libelle = 'Arachides' returning 1)
      select to_jsonb(count(*)) from u$q$)) = '23514'
  and essai.etat(essai.sous(:'recep', $q$with u as (insert into public.vigilances (etablissement_id, niveau, nature, cible_type, sejour_id, libelle, services)
      values ('etab-h', 'information', 'regime', 'sejour', 'd0000000-0000-4000-a000-000000000101', 'Sans lactose', '{cuisine}') returning 1)
      select to_jsonb(count(*)) from u$q$)) = 'ok',
  'sans détail, la réception écrit toujours') \g /dev/null
delete from public.vigilances where libelle = 'Sans lactose';

-- ── Grille de relecture ──────────────────────────────────────────────────────
select essai.verifier('Relecture : fonctions en SECURITY DEFINER avec search_path fixé',
  (select bool_and(prosecdef and proconfig is not null and array_to_string(proconfig, ',') like '%search_path=public, pg_temp%')
     from pg_proc where oid in ('public.cuisine_recap(text, date)'::regprocedure, 'public.vigilances_expirer()'::regprocedure))) \g /dev/null

-- ----------------------------------------------------------------------------
-- Retour arrière, puis migration rejouée
-- ----------------------------------------------------------------------------
\i :inverse
select essai.verifier('retour arrière : fonctions, tâche et publication retirées ; vigilances et lectures intactes',
  to_regprocedure('public.cuisine_recap(text, date)') is null
  and to_regprocedure('public.vigilances_expirer()') is null
  and not exists (select 1 from cron.job where jobname = 'hotel-vigilances-expiration')
  and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'vigilance_lectures')
  and (select count(*) from public.vigilances) = 9
  and (select count(*) from public.vigilance_lectures) = 1
  and not exists (select 1 from pg_constraint where conname = 'vigilances_sans_detail')
  and exists (select 1 from cron.job where jobname = 'hotel-interventions-5h')) \g /dev/null

begin;
\i :migration
commit;
begin;
\i :migration
commit;
select essai.verifier('migration appliquée de nouveau, deux fois de suite (idempotente)',
  to_regprocedure('public.cuisine_recap(text, date)') is not null
  and (select count(*) from cron.job where jobname = 'hotel-vigilances-expiration') = 1
  and (select count(*) from pg_constraint where conname = 'vigilances_sans_detail') = 1
  and essai.etat(essai.recap(:'cuisinier')) = 'ok') \g /dev/null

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
