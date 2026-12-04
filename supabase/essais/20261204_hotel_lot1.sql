-- ============================================================================
-- Essai du lot 1 de la refonte Hôtel (H11a, H11b, H11c, H12), sur une base
-- jetable sans réseau. Les quatre migrations se jouent ensemble, dans l'ordre,
-- et leurs inverses dans l'ordre contraire :
--   d=supabase/migrations; t=$(mktemp -d)
--   cat $d/20261204_hotel_h11a_chambres_dimensions.sql $d/20261204_hotel_h11b_interventions.sql \
--       $d/20261204_hotel_h11c_automatisations.sql $d/20261204_hotel_h12_vigilances.sql > $t/lot1.sql
--   cat $d/20261204_hotel_h12_vigilances.rollback.sql $d/20261204_hotel_h11c_automatisations.rollback.sql \
--       $d/20261204_hotel_h11b_interventions.rollback.sql $d/20261204_hotel_h11a_chambres_dimensions.rollback.sql > $t/lot1.rollback.sql
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261204_hotel_lot1.sql $t/lot1.sql $t/lot1.rollback.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (tables Hôtel
-- inchangées depuis le 27.11).
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. Les appels passent par les vraies fonctions, sous des personnes
-- (request.jwt.claim.sub, rôle authenticated) comme l'app ; les contrôles se
-- lisent sous le superutilisateur, qui voit tout.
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
-- Le code applicatif d'une erreur (« INTERVENTION_CIRCUIT »), ou « ok ».
create function essai.code(p_r jsonb) returns text language sql immutable as $f$
  select case when p_r ? 'erreur' then split_part(p_r ->> 'message', ':', 1) else 'ok' end;
$f$;
create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;
-- Un geste se joue dans sa propre instruction et son résultat se garde : la
-- vérification, dans l'instruction suivante, lit l'état d'après le geste (une
-- même instruction lirait l'image prise avant lui).
create function essai.garder(p_cle text, p_r jsonb) returns void language sql as $f$
  insert into essai.memo values (p_cle, coalesce(p_r::text, 'null'))
  on conflict (cle) do update set valeur = excluded.valeur;
$f$;
create function essai.r(p_cle text) returns jsonb language sql stable as $f$
  select valeur::jsonb from essai.memo where cle = p_cle;
$f$;
create function essai.vus(p_uid text, p_table text, p_etab text) returns bigint language plpgsql as $f$
declare
  v_n bigint;
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute format('select count(*) from public.%I where etablissement_id = %L', p_table, p_etab) into v_n;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  return v_n;
end $f$;

-- ----------------------------------------------------------------------------
-- Jeu d'essai, posé avant la migration (la reprise de hors_service se vérifie)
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
  (:'technicien', 't@essai.test', 'technicien', array['etab-h'], true);

insert into public.chambres (id, etablissement_id, numero, etage, categorie, statut_menage) values
  ('a0000000-0000-4000-a000-000000000101', 'etab-h', '101', '1', 'Double', 'hors_service'),
  ('a0000000-0000-4000-a000-000000000102', 'etab-h', '102', '1', 'Double', 'propre'),
  ('a0000000-0000-4000-a000-000000000103', 'etab-h', '103', '1', 'Double', 'a_faire'),
  ('a0000000-0000-4000-a000-000000000104', 'etab-h', '104', '1', 'Suite', 'a_faire'),
  ('a0000000-0000-4000-a000-000000000105', 'etab-h', '105', '1', 'Double', 'propre'),
  ('a0000000-0000-4000-a000-000000000106', 'etab-h', '106', '1', 'Double', 'propre'),
  ('a0000000-0000-4000-a000-000000000107', 'etab-h', '107', '1', 'Double', 'propre'),
  ('a0000000-0000-4000-a000-000000000201', 'etab-autre', '201', '2', 'Double', 'propre');

insert into public.hotes (id, etablissement_id, prenom, nom, vip, allergies) values
  ('b0000000-0000-4000-a000-000000000001', 'etab-h', 'Anna', 'Keller', true, 'arachides'),
  ('b0000000-0000-4000-a000-000000000002', 'etab-h', 'Luca', 'Rossi', false, null),
  ('b0000000-0000-4000-a000-000000000003', 'etab-autre', 'Eva', 'Weber', false, null);

insert into public.sejours (id, etablissement_id, chambre_id, hote_id, nom_hote, nb_adultes, nb_enfants, arrivee, depart, statut, pension) values
  ('d0000000-0000-4000-a000-000000000102', 'etab-h', 'a0000000-0000-4000-a000-000000000102', 'b0000000-0000-4000-a000-000000000002', 'Rossi', 2, 0, current_date - 2, current_date + 2, 'en_maison', 'demi'),
  ('d0000000-0000-4000-a000-000000000103', 'etab-h', 'a0000000-0000-4000-a000-000000000103', 'b0000000-0000-4000-a000-000000000002', 'Rossi', 2, 0, current_date - 3, current_date, 'en_maison', 'demi'),
  ('d0000000-0000-4000-a000-000000001103', 'etab-h', 'a0000000-0000-4000-a000-000000000103', 'b0000000-0000-4000-a000-000000000001', 'Keller', 2, 0, current_date, current_date + 3, 'prevu', 'demi'),
  ('d0000000-0000-4000-a000-000000000104', 'etab-h', 'a0000000-0000-4000-a000-000000000104', 'b0000000-0000-4000-a000-000000000002', 'Rossi', 1, 0, current_date, current_date + 1, 'prevu', 'aucune'),
  ('d0000000-0000-4000-a000-000000000105', 'etab-h', 'a0000000-0000-4000-a000-000000000105', 'b0000000-0000-4000-a000-000000000002', 'Rossi', 1, 0, current_date, current_date + 1, 'prevu', 'aucune'),
  ('d0000000-0000-4000-a000-000000000107', 'etab-h', 'a0000000-0000-4000-a000-000000000107', 'b0000000-0000-4000-a000-000000000002', 'Rossi', 2, 0, current_date - 1, current_date + 2, 'en_maison', 'demi');

-- Les dates du jeu d'essai suivent le jour de Zurich.
update public.sejours set
  arrivee = essai.m('J')::date + (arrivee - current_date),
  depart = essai.m('J')::date + (depart - current_date);

-- ----------------------------------------------------------------------------
-- Migration
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;

-- ── H11a ─────────────────────────────────────────────────────────────────────
select essai.verifier('H11a : une chambre déjà hors service reprend hors_service = vrai',
  (select hors_service from public.chambres where numero = '101')
  and not (select hors_service from public.chambres where numero = '102')) \g /dev/null

select essai.garder('a', essai.sous(:'gouv', $q$with u as (update public.chambres set hors_service = true, hors_service_motif = 'Fuite'
    where numero = '106' returning statut_menage) select to_jsonb(statut_menage) from u$q$)) \g /dev/null
select essai.verifier('H11a : le nouveau front pose hors service, le statut suit',
  essai.etat(essai.r('a')) = 'ok'
  and (select statut_menage from public.chambres where numero = '106') = 'hors_service', essai.r('a')::text) \g /dev/null

select essai.garder('a', essai.sous(:'gouv', $q$with u as (update public.chambres set hors_service = false where numero = '106' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11a : retour en service sans intervention du jour : à faire, motif effacé',
  essai.etat(essai.r('a')) = 'ok'
  and (select statut_menage = 'a_faire' and hors_service_motif is null from public.chambres where numero = '106'), essai.r('a')::text) \g /dev/null

select essai.garder('a', essai.sous(:'fdc', $q$with u as (update public.chambres set statut_menage = 'hors_service' where numero = '106' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11a : l''ancien front écrit le statut hors service, le booléen suit',
  essai.etat(essai.r('a')) = 'ok' and (select hors_service from public.chambres where numero = '106'), essai.r('a')::text) \g /dev/null
select essai.garder('a', essai.sous(:'fdc', $q$with u as (update public.chambres set statut_menage = 'propre' where numero = '106' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11a : l''ancien front remet en service, le booléen revient',
  essai.etat(essai.r('a')) = 'ok' and not (select hors_service from public.chambres where numero = '106'), essai.r('a')::text) \g /dev/null

select essai.verifier('H11a : la fiche (bâtiment, surface, accès) reste au droit Hébergement',
  essai.code(essai.sous(:'fdc', $q$with u as (update public.chambres set batiment = 'Annexe' where numero = '106' returning 1) select to_jsonb(count(*)) from u$q$)) = 'CHAMBRE_FICHE_RESERVEE'
  and essai.etat(essai.sous(:'recep', $q$with u as (update public.chambres set batiment = 'Annexe', surface_m2 = 24, lits = 2, accessible = true where numero = '106' returning 1) select to_jsonb(count(*)) from u$q$)) = 'ok') \g /dev/null

select essai.garder('a', essai.sous(:'fdc', $q$with u as (update public.chambres set ne_pas_deranger_depuis = now() where numero = '106' returning statut_menage) select to_jsonb(statut_menage) from u$q$)) \g /dev/null
select essai.verifier('H11a : ne pas déranger se pose aux étages, sans toucher au ménage',
  essai.r('a') = '"propre"'::jsonb
  and (select ne_pas_deranger_depuis is not null and statut_menage = 'propre' from public.chambres where numero = '106'), essai.r('a')::text) \g /dev/null

select essai.verifier('H11a : bornes refusées (surface nulle, fin de ne pas déranger avant le début)',
  essai.etat(essai.sous(:'recep', $q$with u as (update public.chambres set surface_m2 = 0 where numero = '106' returning 1) select to_jsonb(count(*)) from u$q$)) = '23514'
  and essai.etat(essai.sous(:'fdc', $q$with u as (update public.chambres set ne_pas_deranger_jusqu_a = ne_pas_deranger_depuis - interval '1 hour' where numero = '106' returning 1) select to_jsonb(count(*)) from u$q$)) = '23514') \g /dev/null

-- ── H11c : génération du jour ────────────────────────────────────────────────
select public.hotel_generer_interventions('etab-h', essai.m('J')::date) as n \gset
select essai.verifier('H11c : génération : recouche 102 et 107, préparation 104 ; 103 attend son départ, 105 est prête',
  :n = 3
  and (select array_agg(c.numero || ':' || i.type order by c.numero) from public.interventions i join public.chambres c on c.id = i.chambre_id)
      = array['102:recouche', '104:preparation_arrivee', '107:recouche'],
  'créées : ' || :n) \g /dev/null

select essai.verifier('H11c : génération rejouée : rien de plus (clé chambre:jour:type)',
  public.hotel_generer_interventions('etab-h', essai.m('J')::date) = 0
  and public.hotel_generer_toutes(true) = 0
  and (select count(*) from public.interventions) = 3) \g /dev/null

select essai.verifier('H11c : hors de 5 h, le passage du cron ne fait rien',
  extract(hour from (now() at time zone 'Europe/Zurich')) = 5 or public.hotel_generer_toutes() = 0) \g /dev/null

select essai.verifier('H11c : tâche pg_cron posée, deux passages UTC',
  exists (select 1 from cron.job where jobname = 'hotel-interventions-5h' and schedule = '2 3,4 * * *')) \g /dev/null

select essai.verifier('H11c : le générateur n''est pas ouvert à l''équipe',
  essai.etat(essai.sous(:'consultant', $q$select to_jsonb(public.hotel_generer_interventions('etab-h', current_date))$q$)) = '42501') \g /dev/null

-- ── H11b : dérivation ────────────────────────────────────────────────────────
select essai.verifier('H11b : la recouche créée salit la chambre propre (102 : à faire)',
  (select statut_menage from public.chambres where numero = '102') = 'a_faire') \g /dev/null

insert into essai.memo select 'r102', i.id::text from public.interventions i join public.chambres c on c.id = i.chambre_id where c.numero = '102';
insert into essai.memo select 'p104', i.id::text from public.interventions i join public.chambres c on c.id = i.chambre_id where c.numero = '104';
insert into essai.memo select 'r107', i.id::text from public.interventions i join public.chambres c on c.id = i.chambre_id where c.numero = '107';

-- ── H11b : répartition ───────────────────────────────────────────────────────
select essai.verifier('H11b : la gouvernante règle le contrôle et la priorité ; la femme de chambre non',
  essai.etat(essai.sous(:'gouv', format($q$with u as (update public.interventions set controle_requis = true, priorite = 'haute' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('r102')))) = 'ok'
  and essai.code(essai.sous(:'fdc', format($q$with u as (update public.interventions set controle_requis = false where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('r102')))) = 'INTERVENTION_REPARTITION') \g /dev/null

select essai.verifier('H11b : l''avancement ne s''écrit pas en direct',
  essai.code(essai.sous(:'fdc', format($q$with u as (update public.interventions set statut = 'conforme' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('r102')))) = 'INTERVENTION_CIRCUIT'
  and essai.code(essai.sous(:'gouv', format($q$with u as (update public.interventions set statut = 'conforme' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('r102')))) = 'INTERVENTION_CIRCUIT') \g /dev/null

select essai.verifier('H11b : la chambre, le jour et le type sont fixes',
  essai.code(essai.sous(:'gouv', format($q$with u as (update public.interventions set type = 'depart' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('r102')))) = 'INTERVENTION_FIXE') \g /dev/null

-- ── H11b : circuit ───────────────────────────────────────────────────────────
\set g1 'e0000000-0000-4000-a000-000000000001'
\set g2 'e0000000-0000-4000-a000-000000000002'
select essai.garder('a', essai.sous(:'fdc', format($q$select public.intervention_geste(%L, %L, 'commencer', 'a_faire')$q$, :'g1', essai.m('r102')))) \g /dev/null
select essai.verifier('H11b : Commencer : en cours, prise par elle, chambre en cours',
  essai.r('a') ->> 'resultat' = 'applique'
  and (select statut = 'en_cours' and assignee = :'fdc' and debut_at is not null from public.interventions where id = essai.m('r102')::uuid)
  and (select statut_menage from public.chambres where numero = '102') = 'en_cours', essai.r('a')::text) \g /dev/null

select essai.verifier('H11b : même geste reçu deux fois : déjà reçu, rien de plus',
  (essai.sous(:'fdc', format($q$select public.intervention_geste(%L, %L, 'commencer', 'a_faire')$q$, :'g1', essai.m('r102'))) ->> 'resultat') = 'deja_recu'
  and (select count(*) from public.interventions_journal where intervention_id = essai.m('r102')::uuid and nouveau = 'en_cours') = 1) \g /dev/null

select essai.verifier('H11b : deux personnes commencent ensemble : la seconde lit « déjà commencée par » la première',
  (select r ->> 'resultat' = 'conflit' and r ->> 'statut' = 'en_cours' and r ->> 'par' = :'fdc'
     from (select essai.sous(:'gouv', format($q$select public.intervention_geste(%L, %L, 'commencer', 'a_faire')$q$, :'g2', essai.m('r102'))) as r) x)) \g /dev/null

select essai.garder('a', essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'pause', 'en_cours', null, now() - interval '10 minutes')$q$, essai.m('r102')))) \g /dev/null
select essai.verifier('H11b : pause : la chambre reste en cours',
  essai.r('a') ->> 'statut' = 'pause'
  and (select statut_menage from public.chambres where numero = '102') = 'en_cours', essai.r('a')::text) \g /dev/null
select essai.garder('a', essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'reprendre', 'pause')$q$, essai.m('r102')))) \g /dev/null
select essai.verifier('H11b : reprise : les dix minutes de pause sont comptées',
  essai.r('a') ->> 'statut' = 'en_cours'
  and (select pause_cumulee_s between 590 and 610 and pause_depuis is null from public.interventions where id = essai.m('r102')::uuid),
  (select pause_cumulee_s::text from public.interventions where id = essai.m('r102')::uuid)) \g /dev/null

select essai.garder('a', essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'terminer', 'en_cours')$q$, essai.m('r102')))) \g /dev/null
select essai.verifier('H11b : Terminer avec contrôle requis : à contrôler, chambre propre',
  essai.r('a') ->> 'statut' = 'a_controler'
  and (select statut_menage from public.chambres where numero = '102') = 'propre', essai.r('a')::text) \g /dev/null

select essai.verifier('H11b : valider est réservé à l''inspection ; reprendre demande un motif',
  essai.code(essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'valider', 'a_controler')$q$, essai.m('r102')))) = 'INSPECTION_RESERVEE'
  and essai.code(essai.sous(:'gouv', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'refuser', 'a_controler')$q$, essai.m('r102')))) = 'MOTIF_REQUIS') \g /dev/null

select essai.garder('a', essai.sous(:'gouv', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'refuser', 'a_controler', 'Salle de bain à reprendre')$q$, essai.m('r102')))) \g /dev/null
select essai.verifier('H11b : contrôle non conforme : reprise, compteur à 1, chambre à faire',
  essai.r('a') ->> 'statut' = 'a_faire'
  and (select reprises = 1 and fin_at is null and motif = 'Salle de bain à reprendre' from public.interventions where id = essai.m('r102')::uuid)
  and (select statut_menage from public.chambres where numero = '102') = 'a_faire', essai.r('a')::text) \g /dev/null

select essai.garder('a1', essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'commencer', 'a_faire')$q$, essai.m('r102')))) \g /dev/null
select essai.garder('a2', essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'terminer', 'en_cours')$q$, essai.m('r102')))) \g /dev/null
select essai.garder('a3', essai.sous(:'gouv', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'valider', 'a_controler')$q$, essai.m('r102')))) \g /dev/null
select essai.verifier('H11b : reprise faite puis validée : conforme, chambre inspectée',
  essai.r('a1') ->> 'resultat' = 'applique' and essai.r('a2') ->> 'statut' = 'a_controler' and essai.r('a3') ->> 'statut' = 'conforme'
  and (select statut_menage from public.chambres where numero = '102') = 'inspectee',
  essai.r('a1')::text || essai.r('a2')::text || essai.r('a3')::text) \g /dev/null

select essai.verifier('H11b : le journal garde chaque étape avec son auteur',
  (select array_agg(nouveau order by id) from public.interventions_journal where intervention_id = essai.m('r102')::uuid)
    = array['a_faire', 'en_cours', 'pause', 'en_cours', 'a_controler', 'a_faire', 'en_cours', 'a_controler', 'conforme']
  and (select bool_and(par is not null) from public.interventions_journal where intervention_id = essai.m('r102')::uuid and action <> 'creation')) \g /dev/null

select essai.verifier('H11b : une intervention close n''accepte plus de geste (conflit, pas d''écriture)',
  (essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'commencer', null)$q$, essai.m('r102'))) ->> 'resultat') = 'conflit'
  and (select statut from public.interventions where id = essai.m('r102')::uuid) = 'conforme') \g /dev/null

select essai.verifier('H11b : le contrôle d''une intervention close ne change plus, même pour la gouvernance',
  essai.code(essai.sous(:'gouv', format($q$with u as (update public.interventions set controle_requis = false where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('r102')))) = 'INTERVENTION_CLOSE'
  and essai.etat(essai.sous(:'gouv', format($q$with u as (update public.interventions set consignes = 'Vu' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('r102')))) = 'ok') \g /dev/null

select essai.verifier('H11b : heure du geste bornée (futur, plus de 48 heures)',
  essai.code(essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'commencer', null, null, now() + interval '1 hour')$q$, essai.m('p104')))) = 'GESTE_HEURE_REFUSEE'
  and essai.code(essai.sous(:'fdc', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'commencer', null, null, now() - interval '3 days')$q$, essai.m('p104')))) = 'GESTE_HEURE_REFUSEE') \g /dev/null

-- ── H11b : droits ────────────────────────────────────────────────────────────
select essai.verifier('H11b : la cuisine lit les interventions mais ne les fait pas avancer',
  essai.vus(:'cuisinier', 'interventions', 'etab-h') = 3
  and essai.code(essai.sous(:'cuisinier', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'commencer', 'a_faire')$q$, essai.m('p104')))) = 'ETAGES_RESERVE') \g /dev/null

select essai.verifier('H11b : une autre maison ne voit ni ne touche les interventions',
  essai.vus(:'etranger', 'interventions', 'etab-h') = 0
  and essai.vus(:'etranger', 'interventions_journal', 'etab-h') = 0
  and essai.code(essai.sous(:'etranger', format($q$select public.intervention_geste(gen_random_uuid(), %L, 'commencer', 'a_faire')$q$, essai.m('p104')))) = 'INTERVENTION_INCONNUE') \g /dev/null

select essai.garder('a', essai.sous(:'gouv', $q$with u as (insert into public.interventions (etablissement_id, chambre_id, jour, type, statut)
     values ('etab-h', 'a0000000-0000-4000-a000-000000000105', (now() at time zone 'Europe/Zurich')::date, 'couverture', 'conforme') returning statut) select to_jsonb(statut) from u$q$)) \g /dev/null
select essai.verifier('H11b : création à la main : gouvernante oui (état forcé à « à faire »), femme de chambre non, autre maison non',
  essai.r('a') = '"a_faire"'::jsonb
  and (select statut = 'a_faire' and created_by = :'gouv' from public.interventions where type = 'couverture')
  and essai.etat(essai.sous(:'fdc', $q$with u as (insert into public.interventions (etablissement_id, chambre_id, jour, type)
     values ('etab-h', 'a0000000-0000-4000-a000-000000000105', current_date, 'linge') returning 1) select to_jsonb(count(*)) from u$q$)) = '42501'
  and essai.code(essai.sous(:'consultant', $q$with u as (insert into public.interventions (etablissement_id, chambre_id, jour, type)
     values ('etab-autre', 'a0000000-0000-4000-a000-000000000105', current_date, 'linge') returning 1) select to_jsonb(count(*)) from u$q$)) = 'INTERVENTION_ETABLISSEMENT') \g /dev/null

select essai.verifier('H11b : une couverture ne change pas l''état de ménage (105 reste propre)',
  (select statut_menage from public.chambres where numero = '105') = 'propre') \g /dev/null

select essai.verifier('H11b : pas de suppression, on annule avec un motif (gouvernance seule)',
  essai.etat(essai.sous(:'consultant', $q$with u as (delete from public.interventions where type = 'couverture' returning 1) select to_jsonb(count(*)) from u$q$)) = '42501'
  and essai.code(essai.sous(:'fdc', $q$select public.intervention_geste(gen_random_uuid(), (select id from public.interventions where type = 'couverture'), 'annuler', 'a_faire', 'Plus utile')$q$)) = 'ANNULATION_RESERVEE'
  and (essai.sous(:'gouv', $q$select public.intervention_geste(gen_random_uuid(), (select id from public.interventions where type = 'couverture'), 'annuler', 'a_faire', 'Plus utile')$q$) ->> 'statut') = 'annulee') \g /dev/null

-- ── H11b : l'ancien front écrit le statut, l'intervention suit ───────────────
select essai.garder('a', essai.sous(:'fdc', $q$with u as (update public.chambres set statut_menage = 'en_cours' where numero = '104' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11b : ancien front « en cours » : la préparation 104 commence',
  essai.etat(essai.r('a')) = 'ok'
  and (select statut = 'en_cours' and assignee = :'fdc' from public.interventions where id = essai.m('p104')::uuid), essai.r('a')::text) \g /dev/null
select essai.garder('a', essai.sous(:'fdc', $q$with u as (update public.chambres set statut_menage = 'propre' where numero = '104' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11b : ancien front « propre » : la préparation 104 se termine, la chambre reste propre',
  essai.etat(essai.r('a')) = 'ok'
  and (select statut in ('conforme', 'a_controler') and fin_at is not null from public.interventions where id = essai.m('p104')::uuid)
  and (select statut_menage from public.chambres where numero = '104') = 'propre', essai.r('a')::text) \g /dev/null

select essai.verifier('H11b : la réception ne pose pas un contrôle après coup (la chambre ne devient pas inspectée)',
  essai.code(essai.sous(:'recep', format($q$with u as (update public.interventions set controle_requis = not controle_requis where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('p104')))) = 'INTERVENTION_CLOSE'
  and (select statut_menage from public.chambres where numero = '104') = 'propre') \g /dev/null

select essai.garder('a', essai.sous(:'gouv', $q$with u as (update public.chambres set statut_menage = 'inspectee' where numero = '104' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11b : ancien front « inspectée » par la gouvernante : conforme, et la chambre reste inspectée',
  essai.etat(essai.r('a')) = 'ok'
  and (select statut = 'conforme' and controle_requis from public.interventions where id = essai.m('p104')::uuid)
  and (select statut_menage from public.chambres where numero = '104') = 'inspectee', essai.r('a')::text) \g /dev/null

select essai.verifier('H11b : ancien front « à faire » ne crée rien',
  essai.etat(essai.sous(:'fdc', $q$with u as (update public.chambres set statut_menage = 'a_faire' where numero = '105' returning 1) select to_jsonb(count(*)) from u$q$)) = 'ok'
  and (select count(*) from public.interventions where chambre_id = 'a0000000-0000-4000-a000-000000000105'::uuid and statut <> 'annulee') = 0) \g /dev/null

select essai.verifier('H11b : femme de chambre, ancien front « inspectée » : toujours refusé',
  essai.code(essai.sous(:'fdc', $q$with u as (update public.chambres set statut_menage = 'inspectee' where numero = '105' returning 1) select to_jsonb(count(*)) from u$q$)) = 'INSPECTION_RESERVEE') \g /dev/null

-- ── H11c : départ ────────────────────────────────────────────────────────────
select essai.garder('a', essai.sous(:'recep', $q$with u as (update public.sejours set statut = 'parti' where id = 'd0000000-0000-4000-a000-000000000103' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11c : check-out de la 103 : départ créé, contrôle requis et priorité haute (arrivée VIP le jour même)',
  essai.etat(essai.r('a')) = 'ok'
  and (select count(*) = 1 and bool_and(controle_requis) and bool_and(priorite = 'haute') and bool_and(origine = 'depart')
         from public.interventions where chambre_id = 'a0000000-0000-4000-a000-000000000103'::uuid and type = 'depart')
  and (select statut_menage from public.chambres where numero = '103') = 'a_faire') \g /dev/null

select essai.garder('a1', essai.sous(:'recep', $q$with u as (update public.sejours set statut = 'en_maison' where id = 'd0000000-0000-4000-a000-000000000103' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.garder('a2', essai.sous(:'recep', $q$with u as (update public.sejours set statut = 'parti' where id = 'd0000000-0000-4000-a000-000000000103' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.garder('a3', essai.sous(:'recep', $q$with u as (update public.chambres set statut_menage = 'a_faire' where numero = '103' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11c : check-out rejoué (ancien front : statut puis chambre) : aucun doublon',
  essai.etat(essai.r('a1')) = 'ok' and essai.etat(essai.r('a2')) = 'ok' and essai.etat(essai.r('a3')) = 'ok'
  and (select count(*) from public.interventions where chambre_id = 'a0000000-0000-4000-a000-000000000103'::uuid) = 1,
  essai.r('a1')::text || essai.r('a2')::text || essai.r('a3')::text) \g /dev/null

select essai.garder('a', essai.sous(:'recep', $q$with u as (update public.sejours set statut = 'parti' where id = 'd0000000-0000-4000-a000-000000000107' returning 1) select to_jsonb(count(*)) from u$q$)) \g /dev/null
select essai.verifier('H11c : départ anticipé de la 107 : la recouche du jour est annulée, le départ créé',
  essai.etat(essai.r('a')) = 'ok'
  and (select statut = 'annulee' and motif = 'Départ du client' from public.interventions where id = essai.m('r107')::uuid)
  and exists (select 1 from public.interventions where chambre_id = 'a0000000-0000-4000-a000-000000000107'::uuid and type = 'depart' and statut = 'a_faire')
  and (select statut_menage from public.chambres where numero = '107') = 'a_faire') \g /dev/null

select essai.verifier('H11c : durée prévue lue dans les réglages d''Étages (catégorie, puis défaut)',
  (select public.hotel_duree_prevue('etab-h', 'Suite', 'depart')) is null) \g /dev/null
insert into public.reglages_modules (etablissement_id, module, config)
  values ('etab-h', 'etages', '{"temps_defaut": {"depart": 40, "recouche": 15}, "types": [{"categorie": "Suite", "depart": 60, "recouche": 25}]}');
select essai.verifier('H11c : durée prévue : 60 pour un départ de suite, 15 pour une recouche de double',
  public.hotel_duree_prevue('etab-h', 'Suite', 'depart') = 60
  and public.hotel_duree_prevue('etab-h', 'Double', 'recouche') = 15
  and public.hotel_duree_prevue('etab-h', 'Double', 'couverture') is null) \g /dev/null

-- ── H12 : vigilances ─────────────────────────────────────────────────────────
select essai.verifier('H12 : service de chaque rôle',
  (select array_agg(p order by n) from (
     select 1 n, (essai.sous(:'recep', 'select to_jsonb(public.pole_du_role())') #>> '{}') p
     union all select 2, essai.sous(:'gouv', 'select to_jsonb(public.pole_du_role())') #>> '{}'
     union all select 3, essai.sous(:'cuisinier', 'select to_jsonb(public.pole_du_role())') #>> '{}'
     union all select 4, essai.sous(:'consultant', 'select to_jsonb(public.pole_du_role())') #>> '{}'
     union all select 5, essai.sous(:'technicien', 'select to_jsonb(public.pole_du_role())') #>> '{}') x)
  = array['reception', 'etages', 'cuisine', 'direction', 'technique']) \g /dev/null

select essai.garder('a', essai.sous(:'recep', $q$with u as (insert into public.vigilances (etablissement_id, niveau, nature, cible_type, hote_id, personne, allergenes, libelle, services, consentement, created_by, statut)
     values ('etab-h', 'critique', 'allergie_alimentaire', 'hote', 'b0000000-0000-4000-a000-000000000001', 'Anna Keller', array['arachides'], 'Arachides, choc', array['cuisine', 'restaurant'], true, 'quelquun', 'levee') returning id) select to_jsonb(id) from u$q$)) \g /dev/null
select essai.verifier('H12 : la réception crée une allergie critique destinée à la cuisine et à la salle',
  essai.etat(essai.r('a')) = 'ok'
  and (select created_by = :'recep' and statut = 'active' from public.vigilances), essai.r('a')::text) \g /dev/null
insert into essai.memo select 'v1', id::text from public.vigilances;

select essai.verifier('H12 : lecture par service : cuisine oui, étages non, technique non, autre maison non',
  essai.vus(:'cuisinier', 'vigilances', 'etab-h') = 1
  and essai.vus(:'recep', 'vigilances', 'etab-h') = 1
  and essai.vus(:'consultant', 'vigilances', 'etab-h') = 1
  and essai.vus(:'fdc', 'vigilances', 'etab-h') = 0
  and essai.vus(:'technicien', 'vigilances', 'etab-h') = 0
  and essai.vus(:'etranger', 'vigilances', 'etab-h') = 0) \g /dev/null

select essai.verifier('H12 : la cuisine ne crée ni ne lève une vigilance',
  essai.etat(essai.sous(:'cuisinier', $q$with u as (insert into public.vigilances (etablissement_id, niveau, nature, cible_type, hote_id, libelle, services)
     values ('etab-h', 'information', 'preference', 'hote', 'b0000000-0000-4000-a000-000000000002', 'Vin rouge', array['cuisine']) returning 1) select to_jsonb(count(*)) from u$q$)) = '42501'
  and (essai.sous(:'cuisinier', format($q$with u as (update public.vigilances set statut = 'levee', motif_levee = 'x' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1'))) #>> '{}') = '0') \g /dev/null

select essai.verifier('H12 : cible d''une autre maison refusée',
  essai.code(essai.sous(:'consultant', $q$with u as (insert into public.vigilances (etablissement_id, niveau, nature, cible_type, hote_id, libelle, services)
     values ('etab-h', 'information', 'preference', 'hote', 'b0000000-0000-4000-a000-000000000003', 'Calme', array['etages']) returning 1) select to_jsonb(count(*)) from u$q$)) = 'VIGILANCE_ETABLISSEMENT') \g /dev/null

select essai.verifier('H12 : « lu par la cuisine » : pour soi et son service, sur une vigilance lisible',
  essai.etat(essai.sous(:'cuisinier', format($q$with u as (insert into public.vigilance_lectures (vigilance_id, etablissement_id, pole, lu_par) values (%L, 'etab-h', 'cuisine', %L) returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1'), :'cuisinier'))) = 'ok'
  and essai.etat(essai.sous(:'cuisinier', format($q$with u as (insert into public.vigilance_lectures (vigilance_id, etablissement_id, pole, lu_par) values (%L, 'etab-h', 'restaurant', %L) returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1'), :'cuisinier'))) = '42501'
  and essai.etat(essai.sous(:'fdc', format($q$with u as (insert into public.vigilance_lectures (vigilance_id, etablissement_id, pole, lu_par) values (%L, 'etab-h', 'etages', %L) returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1'), :'fdc'))) = '42501') \g /dev/null

select essai.verifier('H12 : une personne ne fait pas expirer une vigilance (pas de fermeture sans motif)',
  essai.code(essai.sous(:'recep', format($q$with u as (update public.vigilances set statut = 'expiree' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1')))) = 'VIGILANCE_EXPIRATION'
  and (select statut = 'active' from public.vigilances where id = essai.m('v1')::uuid)) \g /dev/null

select essai.garder('a1', essai.sous(:'recep', format($q$with u as (update public.vigilances set statut = 'levee' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1')))) \g /dev/null
select essai.garder('a2', essai.sous(:'recep', format($q$with u as (update public.vigilances set statut = 'levee', motif_levee = 'Erreur de saisie, confirmé avec le client' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1')))) \g /dev/null
select essai.verifier('H12 : lever demande un motif ; levée signée ; close ensuite',
  essai.etat(essai.r('a1')) = '23514'
  and essai.etat(essai.r('a2')) = 'ok'
  and (select leve_par = :'recep' and leve_at is not null from public.vigilances where id = essai.m('v1')::uuid)
  and essai.code(essai.sous(:'recep', format($q$with u as (update public.vigilances set libelle = 'Autre' where id = %L returning 1) select to_jsonb(count(*)) from u$q$, essai.m('v1')))) = 'VIGILANCE_CLOSE') \g /dev/null

select essai.verifier('H12 : état des allergies du séjour : trois valeurs, vide = pas demandé',
  (select allergies_etat is null from public.sejours where id = 'd0000000-0000-4000-a000-000000000102')
  and essai.etat(essai.sous(:'recep', $q$with u as (update public.sejours set allergies_etat = 'refus' where id = 'd0000000-0000-4000-a000-000000000102' returning 1) select to_jsonb(count(*)) from u$q$)) = 'ok'
  and essai.etat(essai.sous(:'recep', $q$with u as (update public.sejours set allergies_etat = 'inconnu' where id = 'd0000000-0000-4000-a000-000000000102' returning 1) select to_jsonb(count(*)) from u$q$)) = '23514') \g /dev/null

delete from public.hotes where id = 'b0000000-0000-4000-a000-000000000001';
select essai.verifier('H12 : la fiche hôte effacée emporte ses vigilances',
  not exists (select 1 from public.hotes where id = 'b0000000-0000-4000-a000-000000000001')
  and (select count(*) from public.vigilances) = 0) \g /dev/null

-- ── Grille de relecture : RLS, index des clés étrangères, droits ─────────────
select essai.verifier('Relecture : RLS active sur les cinq tables neuves',
  (select bool_and(relrowsecurity) and count(*) = 5 from pg_class
    where oid in ('public.interventions'::regclass, 'public.interventions_journal'::regclass, 'public.interventions_gestes'::regclass,
                  'public.vigilances'::regclass, 'public.vigilance_lectures'::regclass))) \g /dev/null

select essai.verifier('Relecture : chaque clé étrangère des tables neuves a son index',
  not exists (
    select 1 from pg_constraint c
     where c.contype = 'f'
       and c.conrelid in ('public.interventions'::regclass, 'public.interventions_journal'::regclass, 'public.interventions_gestes'::regclass,
                          'public.vigilances'::regclass, 'public.vigilance_lectures'::regclass, 'public.chambres'::regclass)
       and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])),
  (select string_agg(conrelid::regclass || '.' || conname, ', ') from pg_constraint c
    where c.contype = 'f'
      and c.conrelid in ('public.interventions'::regclass, 'public.interventions_journal'::regclass, 'public.interventions_gestes'::regclass,
                         'public.vigilances'::regclass, 'public.vigilance_lectures'::regclass, 'public.chambres'::regclass)
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1]))) \g /dev/null

select essai.verifier('Relecture : anon n''a aucun droit sur les tables neuves ni sur les fonctions',
  not has_table_privilege('anon', 'public.interventions', 'select')
  and not has_table_privilege('anon', 'public.vigilances', 'select')
  and not has_function_privilege('anon', 'public.intervention_geste(uuid, uuid, text, text, text, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.hotel_generer_toutes(boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.hotel_generer_interventions(text, date)', 'execute')) \g /dev/null

-- ----------------------------------------------------------------------------
-- Retour arrière, puis migration rejouée
-- ----------------------------------------------------------------------------
\i :inverse
select essai.verifier('retour arrière : tables, colonnes, fonctions et tâche retirées ; statut de ménage intact',
  to_regclass('public.interventions') is null and to_regclass('public.vigilances') is null
  and to_regclass('public.interventions_journal') is null and to_regclass('public.vigilance_lectures') is null
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chambres'
                  and column_name in ('hors_service', 'batiment', 'ne_pas_deranger_depuis'))
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sejours' and column_name = 'allergies_etat')
  and to_regprocedure('public.intervention_geste(uuid, uuid, text, text, text, timestamptz)') is null
  and to_regprocedure('public.hotel_menage_derive(uuid, date)') is null
  and to_regprocedure('public.pole_du_role()') is null
  and not exists (select 1 from cron.job where jobname = 'hotel-interventions-5h')
  and (select statut_menage from public.chambres where numero = '102') = 'inspectee') \g /dev/null

select essai.verifier('retour arrière : l''ancien front écrit de nouveau le statut, sans déclencheur neuf',
  essai.etat(essai.sous(:'fdc', $q$with u as (update public.chambres set statut_menage = 'en_cours' where numero = '102' returning 1) select to_jsonb(count(*)) from u$q$)) = 'ok') \g /dev/null

begin;
\i :migration
commit;
select essai.verifier('migration appliquée de nouveau après le retour arrière',
  to_regclass('public.interventions') is not null
  and public.hotel_generer_interventions('etab-h', essai.m('J')::date) >= 0
  and exists (select 1 from cron.job where jobname = 'hotel-interventions-5h')) \g /dev/null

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
