-- Essai de 20261226_etablissement_desactive.sql, sur une base jetable seulement.
-- Lancé par jouer-base.sh. Tout tient dans une transaction annulée.
-- Variables psql : :migration et :inverse, les chemins des deux fichiers.
\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;

-- L'image Postgres n'a pas auth.jwt(), que le service Auth pose en vrai et que
-- mode_pin_direction lit. Même corps que Supabase, annulé avec le reste.
do $jwt$
begin
  if to_regprocedure('auth.jwt()') is null then
    execute $f$create function auth.jwt() returns jsonb language sql stable as
      'select coalesce(nullif(current_setting(''request.jwt.claim'', true), ''''), nullif(current_setting(''request.jwt.claims'', true), ''''))::jsonb'$f$;
    execute 'grant execute on function auth.jwt() to public';
  end if;
end
$jwt$;

create temp table resultats (n serial, cas text, attendu text, obtenu text, ok boolean) on commit drop;
create temp table etat_avant on commit drop as
  select p.oid, p.proname, md5(replace(p.prosrc, E'\r', '')) as corps, p.proacl::text as droits,
         p.prosecdef, p.provolatile, p.proconfig, p.proowner
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('user_can_access_etab', 'current_user_etab_ids', 'bons_cadeaux_peut_utiliser',
                       'caisse_peut_utiliser', 'caisse_role_actif', 'caisse_tpe_acces', 'connexions_acces',
                       'mode_pin_direction', 'remplacement_repondre');
create temp table politique_avant on commit drop as
  select policyname, permissive, roles, cmd, qual from pg_policies where policyname = 'etabs_read';

create function pg_temp.verifier(p_cas text, p_attendu text, p_obtenu text) returns void language sql as $$
  insert into resultats (cas, attendu, obtenu, ok) values (p_cas, p_attendu, p_obtenu, p_attendu is not distinct from p_obtenu);
$$;

-- Joue une requête comme l'API : rôle authenticated et jeton de la personne.
-- Le contrôle se lit au retour, une fois le rôle d'origine repris.
create function pg_temp.comme(p_uid text, p_requete text) returns text language plpgsql as $$
declare
  v_retour text;
begin
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
    perform set_config('role', case when p_uid is null then 'anon' else 'authenticated' end, true);
    execute p_requete into v_retour;
  exception when others then
    v_retour := 'refus ' || sqlstate;
  end;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v_retour;
end;
$$;

-- ── Jeu d'essai ─────────────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into public.etablissements (id, nom, actif, modules_actifs) values
  ('ouvert', 'Ouvert', true, array['caisse', 'bons_cadeaux']),
  ('ferme', 'Fermé', false, array['caisse', 'bons_cadeaux']),
  ('vide', 'Actif vide', null, null),
  ('autre', 'Autre', true, null);
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values
  ('00000000-0000-4000-8000-000000000001', 'c@essai', 'Consultant', 'C', 'consultant', array['ouvert', 'ferme'], true),
  ('00000000-0000-4000-8000-000000000002', 'p@essai', 'Patron', 'Deux', 'patron', array['ouvert', 'ferme', 'vide'], true),
  ('00000000-0000-4000-8000-000000000003', 'q@essai', 'Cuisinier', 'Ferme', 'cuisinier', array['ferme'], true),
  ('00000000-0000-4000-8000-000000000004', 's@essai', 'Serveur', 'Ouvert', 'serveur', array['ouvert'], true),
  ('00000000-0000-4000-8000-000000000005', 'd@essai', 'Compte', 'Coupe', 'patron', array['ouvert', 'ferme'], false),
  ('00000000-0000-4000-8000-000000000006', 'a@essai', 'Patron', 'Autre', 'patron', array['autre'], true),
  ('00000000-0000-4000-8000-000000000007', 'k@essai', 'Consultant', 'Ailleurs', 'consultant', array['autre'], true),
  ('00000000-0000-4000-8000-000000000008', 'r@essai', 'Serveur', 'Ferme', 'serveur', array['ferme'], true);
insert into public.recettes (id, etablissement_id, nom) select 'r-' || e, e, 'Recette' from unnest(array['ouvert', 'ferme', 'vide', 'autre']) e;
insert into public.produits (id, etablissement_id, nom) select 'p-' || e, e, 'Produit' from unnest(array['ouvert', 'ferme', 'vide', 'autre']) e;
insert into public.cartes (id, etablissement_id) select 'c-' || e, e from unnest(array['ouvert', 'ferme', 'vide', 'autre']) e;
insert into public.reservations (etablissement_id, date_service, service, heure_arrivee, nb_couverts, nom)
  select e, current_date, 'midi', '12:00', 2, 'Client' from unnest(array['ouvert', 'ferme', 'vide', 'autre']) e;
insert into public.haccp_releves (id, etablissement_id, zone_id, date, heure, valeur)
  select 'h-' || e, e, 'z', current_date, '08:00', 3 from unnest(array['ouvert', 'ferme', 'vide', 'autre']) e;
insert into public.caisse_tickets (etablissement_id) select e from unnest(array['ouvert', 'ferme', 'vide', 'autre']) e;
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values
  ('s-ferme', 'ferme', '00000000-0000-4000-8000-000000000003', current_date, '08:00', '16:00'),
  ('s-absent', 'ferme', '00000000-0000-4000-8000-000000000002', current_date + 3, '08:00', '16:00'),
  ('s-ouvert', 'ouvert', '00000000-0000-4000-8000-000000000004', current_date, '08:00', '16:00');
insert into public.remplacement_demandes (id, etablissement_id, absent_id, shift_id, jour, debut, fin, cree_par, statut) values
  ('00000000-0000-4000-8000-0000000000d1', 'ferme', '00000000-0000-4000-8000-000000000002', 's-absent', current_date + 3, '08:00', '16:00', '00000000-0000-4000-8000-000000000001', 'ouverte');
insert into public.remplacement_propositions (id, demande_id, etablissement_id, candidat_id, statut) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 'ferme', '00000000-0000-4000-8000-000000000008', 'envoyee');
set local session_replication_role = origin;

\set consultant '''00000000-0000-4000-8000-000000000001'''
\set patron '''00000000-0000-4000-8000-000000000002'''
\set cuisinier '''00000000-0000-4000-8000-000000000003'''
\set serveur '''00000000-0000-4000-8000-000000000004'''
\set coupe '''00000000-0000-4000-8000-000000000005'''
\set etranger '''00000000-0000-4000-8000-000000000006'''
\set consultant2 '''00000000-0000-4000-8000-000000000007'''
\set serveurferme '''00000000-0000-4000-8000-000000000008'''

-- Ce que chaque personne lit, établissement par établissement, sur sept tables.
create function pg_temp.lectures(p_uid text) returns text language sql as $$
  select string_agg(t || '=' || coalesce(nullif(pg_temp.comme(p_uid,
           format('select coalesce(string_agg(distinct etablissement_id, ''+'' order by etablissement_id), ''rien'') from public.%I', t)), ''), 'rien'), ' ' order by t)
    from unnest(array['cartes', 'produits', 'recettes', 'reservations', 'shifts']) t;
$$;

-- ── A. Avant : la fuite existe (sinon l'essai ne prouve rien) ───────────────
select pg_temp.verifier('A1 avant, le cuisinier lit l''établissement désactivé', '1',
  pg_temp.comme(:cuisinier, $$select count(*) from public.recettes where etablissement_id = 'ferme'$$));
select pg_temp.verifier('A2 avant, le patron passe la garde de la caisse', 'true',
  pg_temp.comme(:patron, $$select public.user_can_access_etab('ferme')$$));
create temp table lectures_avant on commit drop as
  select u, pg_temp.lectures(u) as l from unnest(array[:consultant, :serveur, :coupe, :etranger, :consultant2]) u;

-- ── B. La migration, deux fois ──────────────────────────────────────────────
\i :migration
\i :migration

select pg_temp.verifier('B1 droits, propriétaire et réglages des neuf fonctions inchangés', '9',
  (select count(*)::text from etat_avant a join pg_proc p using (oid)
    where p.proacl::text is not distinct from a.droits and p.prosecdef = a.prosecdef and p.provolatile = a.provolatile
      and p.proconfig is not distinct from a.proconfig and p.proowner = a.proowner));
select pg_temp.verifier('B2 les neuf corps ont changé et portent la marque', '9',
  (select count(*)::text from etat_avant a join pg_proc p using (oid)
    where md5(replace(p.prosrc, E'\r', '')) <> a.corps and p.prosrc like '%20261226_etablissement_desactive%'));
select pg_temp.verifier('B3 etabs_read garde son verbe et ses rôles', '1',
  (select count(*)::text from pg_policies p join politique_avant a using (policyname) where p.cmd = a.cmd and p.roles = a.roles and p.permissive = a.permissive));

-- ── C. Établissement désactivé ──────────────────────────────────────────────
select pg_temp.verifier('C1 le cuisinier ne lit plus rien', 'cartes=rien produits=rien recettes=rien reservations=rien shifts=rien', pg_temp.lectures(:cuisinier));
select pg_temp.verifier('C2 le patron garde ses deux établissements ouverts, actif vide compris', 'ouvert+vide',
  pg_temp.comme(:patron, 'select string_agg(distinct etablissement_id, ''+'' order by etablissement_id) from public.recettes'));
select pg_temp.verifier('C3 le consultant rattaché lit tout son périmètre', 'ferme+ouvert',
  pg_temp.comme(:consultant, 'select string_agg(distinct etablissement_id, ''+'' order by etablissement_id) from public.recettes'));
select pg_temp.verifier('C4 consultant, serveur, compte coupé, autre patron, autre consultant : lectures inchangées', '5',
  (select count(*)::text from lectures_avant a where a.l = pg_temp.lectures(a.u)));
select pg_temp.verifier('C5 le relevé HACCP est fermé au cuisinier', '0', pg_temp.comme(:cuisinier, 'select count(*) from public.haccp_releves'));
select pg_temp.verifier('C6 les tickets de caisse du fermé sont cachés au patron', '0',
  pg_temp.comme(:patron, $$select count(*) from public.caisse_tickets where etablissement_id = 'ferme'$$));
select pg_temp.verifier('C7 sans session, rien', 'refus 42501', coalesce(pg_temp.comme(null, $$select public.user_can_access_etab('ouvert')$$), 'vide'));

select pg_temp.verifier('D1 le cuisinier n''écrit plus', 'refus 42501',
  pg_temp.comme(:cuisinier, $$with x as (insert into public.recettes (id, etablissement_id, nom) values ('n1', 'ferme', 'X') returning 1) select count(*) from x$$));
select pg_temp.verifier('D2 le patron ne modifie plus', '0',
  pg_temp.comme(:patron, $$with x as (update public.recettes set nom = 'Y' where id = 'r-ferme' returning 1) select count(*) from x$$));
select pg_temp.verifier('D3 la recette n''a pas bougé (lu hors RLS)', 'Recette', (select nom from public.recettes where id = 'r-ferme'));
select pg_temp.verifier('D4 le patron écrit encore dans l''établissement ouvert', '1',
  pg_temp.comme(:patron, $$with x as (update public.recettes set nom = 'Y' where id = 'r-ouvert' returning 1) select count(*) from x$$));
select pg_temp.verifier('D5 le consultant écrit encore dans l''établissement désactivé', '1',
  pg_temp.comme(:consultant, $$with x as (update public.recettes set nom = 'Z' where id = 'r-ferme' returning 1) select count(*) from x$$));

select pg_temp.verifier('E1 le cuisinier lit encore la ligne de son établissement, et elle seule', 'ferme:false',
  pg_temp.comme(:cuisinier, 'select string_agg(id || '':'' || actif, ''+'' order by id) from public.etablissements'));
select pg_temp.verifier('E2 le patron lit ses trois lignes', 'ferme+ouvert+vide',
  pg_temp.comme(:patron, 'select string_agg(id, ''+'' order by id) from public.etablissements'));
select pg_temp.verifier('E3 le compte coupé ne lit aucune ligne', '0', pg_temp.comme(:coupe, 'select count(*) from public.etablissements'));
select pg_temp.verifier('E4 le consultant lit toutes les lignes', '4', pg_temp.comme(:consultant, 'select count(*) from public.etablissements'));
select pg_temp.verifier('E5 le patron ne peut pas se réactiver', '0',
  pg_temp.comme(:patron, $$with x as (update public.etablissements set actif = true where id = 'ferme' returning 1) select count(*) from x$$));
select pg_temp.verifier('E6 le cuisinier lit encore son propre profil, sans ses collègues', '1:Cuisinier',
  pg_temp.comme(:cuisinier, 'select count(*) || '':'' || min(prenom) from public.profiles'));
select pg_temp.verifier('E7 le patron voit l''équipe de l''ouvert, pas celle du fermé seul', 'f',
  pg_temp.comme(:patron, $$select case when bool_or(etablissement_ids = array['ferme']) then 't' else 'f' end from public.profiles$$));
select pg_temp.verifier('E8 le patron voit bien le serveur de l''ouvert', '1',
  pg_temp.comme(:patron, $$select count(*) from public.profiles where prenom = 'Serveur' and nom = 'Ouvert'$$));

-- Gardes des fonctions : appelées comme elles le sont, par le propriétaire,
-- avec le jeton de la personne.
create function pg_temp.garde(p_uid text, p_requete text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid, true);
  begin execute p_requete into v; exception when others then v := sqlerrm; end;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return coalesce(v, 'vide');
end;
$$;
select pg_temp.verifier('F1 caisse, patron : ouvert oui, fermé non', 'true false',
  pg_temp.garde(:patron, $$select public.caisse_peut_utiliser('ouvert')::text || ' ' || public.caisse_peut_utiliser('ferme')::text$$));
select pg_temp.verifier('F2 caisse, consultant : les deux', 'true true',
  pg_temp.garde(:consultant, $$select public.caisse_peut_utiliser('ouvert')::text || ' ' || public.caisse_peut_utiliser('ferme')::text$$));
select pg_temp.verifier('F3 rôle à la caisse, serveur du fermé', 'vide', pg_temp.garde(:serveurferme, $$select public.caisse_role_actif('ferme')$$));
select pg_temp.verifier('F4 rôle à la caisse, serveur de l''ouvert', 'serveur', pg_temp.garde(:serveur, $$select public.caisse_role_actif('ouvert')$$));
select pg_temp.verifier('F5 bons cadeaux, patron : ouvert oui, fermé non', 'true false',
  pg_temp.garde(:patron, $$select public.bons_cadeaux_peut_utiliser('ouvert')::text || ' ' || public.bons_cadeaux_peut_utiliser('ferme')::text$$));
select pg_temp.verifier('F6 terminal de paiement, par la clé de service', 'true false true',
  public.caisse_tpe_acces(:patron, 'ouvert') ->> 'peut' || ' ' || (public.caisse_tpe_acces(:patron, 'ferme') ->> 'peut') || ' ' || (public.caisse_tpe_acces(:consultant, 'ferme') ->> 'peut'));
select pg_temp.verifier('F7 connexions, par la clé de service', 'true false true',
  public.connexions_acces(:patron, 'ouvert') ->> 'peut' || ' ' || (public.connexions_acces(:patron, 'ferme') ->> 'peut') || ' ' || (public.connexions_acces(:consultant, 'ferme') ->> 'peut'));
select pg_temp.verifier('F8 codes et appareils, patron sur le fermé', 'DROIT_REFUSE', pg_temp.garde(:patron, $$select public.mode_pin_direction('ferme', false)::text$$));
select pg_temp.verifier('F9 codes et appareils, patron sur l''ouvert', '', pg_temp.garde(:patron, $$select public.mode_pin_direction('ouvert', false)::text$$));
select pg_temp.verifier('F10 codes et appareils, consultant sur le fermé', '', pg_temp.garde(:consultant, $$select public.mode_pin_direction('ferme', false)::text$$));
select pg_temp.verifier('F11 codes et appareils, serveur sur l''ouvert', 'DROIT_REFUSE', pg_temp.garde(:serveur, $$select public.mode_pin_direction('ouvert', false)::text$$));
select pg_temp.verifier('F12 réponse à un remplacement dans le fermé', 'Accès refusé.',
  pg_temp.garde(:serveurferme, $$select public.remplacement_repondre('00000000-0000-4000-8000-0000000000e1', false)$$));

-- Pointage : la borne ne passe pas par ces gardes ; un geste sans réseau reste au journal.
select pg_temp.verifier('G1 pointage hors ligne envoyé après la fermeture : gardé, pas appliqué', 'not_applied',
  pg_temp.garde(:cuisinier, $$select public.pointer_offline('s-ferme', 'arrivee', now() - interval '1 minute', '00000000-0000-4000-8000-0000000000f1', 'ferme') ->> 'status'$$));
select pg_temp.verifier('G2 le geste est au journal, au nom de l''établissement', 'ferme',
  (select etablissement_id from public.pointages_offline where client_uuid = '00000000-0000-4000-8000-0000000000f1'));
select pg_temp.verifier('G3 pointage hors ligne dans l''ouvert : appliqué', 'applied',
  pg_temp.garde(:serveur, $$select public.pointer_offline('s-ouvert', 'arrivee', now() - interval '1 minute', '00000000-0000-4000-8000-0000000000f2', 'ouvert') ->> 'status'$$));
select pg_temp.verifier('G4 la borne ne lit pas l''état de l''établissement', '0',
  (select count(*)::text from pg_proc where pronamespace = 'public'::regnamespace and proname in ('pointer_borne', 'borne_etat', 'mode_pin_borne_pointer')
    and prosrc ~ 'user_can_access_etab|current_user_etab_ids|mode_pin_direction'));

-- ── H. Réactivation, puis désactivation en direct ───────────────────────────
select pg_temp.verifier('H1 le consultant réactive', '1',
  pg_temp.comme(:consultant, $$with x as (update public.etablissements set actif = true where id = 'ferme' returning 1) select count(*) from x$$));
select pg_temp.verifier('H2 le cuisinier retrouve ses données', '1', pg_temp.comme(:cuisinier, 'select count(*) from public.recettes'));
select pg_temp.verifier('H3 la caisse rouvre', 'true', pg_temp.garde(:patron, $$select public.caisse_peut_utiliser('ferme')::text$$));
select pg_temp.verifier('H4 la réponse au remplacement repasse', 'refusee',
  pg_temp.garde(:serveurferme, $$select public.remplacement_repondre('00000000-0000-4000-8000-0000000000e1', false)$$));
update public.etablissements set actif = false where id = 'ferme';
select pg_temp.verifier('H5 refermé, le cuisinier perd l''accès tout de suite', '0', pg_temp.comme(:cuisinier, 'select count(*) from public.recettes'));

-- ── I. Aucune politique d'établissement hors des gardes ─────────────────────
-- Une politique permissive sur une table à etablissement_id passe par une garde
-- couverte, ou figure ici avec sa raison : ligne de la personne elle-même
-- (files hors ligne, abonnements) ou consultant seul.
select pg_temp.verifier('I1 politiques sans garde, hors exceptions connues', 'aucune',
  coalesce((select string_agg(p.tablename || '.' || p.policyname, ', ' order by p.tablename)
    from pg_policies p
   where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
     and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = p.tablename and c.column_name = 'etablissement_id')
     and coalesce(p.qual, '') || coalesce(p.with_check, '') !~ 'user_can_access_etab|caisse_peut_utiliser|bons_cadeaux_lecteur|caisse_tpe_lecteur'
     and p.tablename not in ('factures_compteurs', 'inventaire_modifs_offline', 'inventaire_saisies_offline', 'pointages_offline', 'push_abonnements')), 'aucune'));

-- ── J. Coût sur 20 000 lignes, avant et après ───────────────────────────────
set local session_replication_role = replica;
insert into public.recettes (id, etablissement_id, nom) select 'v-' || g, 'ouvert', 'Volume' from generate_series(1, 20000) g;
set local session_replication_role = origin;
analyze public.recettes;
create temp table durees (quand text, ms numeric) on commit drop;
create function pg_temp.mesurer(p_quand text) returns void language plpgsql as $$
declare t timestamptz; i int; v text;
begin
  for i in 1..5 loop
    t := clock_timestamp();
    v := pg_temp.comme('00000000-0000-4000-8000-000000000004', 'select count(*) from public.recettes');
    if v is distinct from '20001' then raise exception 'mesure fausse : %', v; end if;
    insert into durees values (p_quand, extract(epoch from clock_timestamp() - t) * 1000);
  end loop;
end;
$$;
select pg_temp.mesurer('après');

-- ── K. Retour arrière, garde, nouvelle pose ─────────────────────────────────
\i :inverse
\i :inverse
select pg_temp.verifier('K1 les neuf corps sont ceux d''avant', '9',
  (select count(*)::text from etat_avant a join pg_proc p using (oid) where md5(replace(p.prosrc, E'\r', '')) = a.corps and p.proacl::text is not distinct from a.droits));
select pg_temp.verifier('K2 etabs_read est celle d''avant', '1',
  (select count(*)::text from pg_policies p join politique_avant a using (policyname) where p.qual = a.qual));
select pg_temp.mesurer('avant');
savepoint garde;
create or replace function public.caisse_role_actif(p_etablissement_id text) returns text language sql as 'select null::text';
\set ON_ERROR_STOP off
\o /dev/null
\i :migration
\o
\set ON_ERROR_STOP on
rollback to savepoint garde;
select pg_temp.verifier('K3 la garde a refusé un corps inconnu : rien n''est posé', '0',
  (select count(*)::text from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%20261226_etablissement_desactive%'));
\i :migration
select pg_temp.verifier('K4 posée de nouveau, le cuisinier reste dehors', '0', pg_temp.comme(:cuisinier, 'select count(*) from public.recettes'));

-- ── Bilan ───────────────────────────────────────────────────────────────────
\pset format unaligned
\pset tuples_only on
select case when ok then 'ok     ' else 'ÉCHEC  ' end || cas || case when ok then '' else '  attendu=' || coalesce(attendu, 'null') || '  obtenu=' || coalesce(obtenu, 'null') end from resultats order by n;
select 'durée   ' || quand || ' : ' || round(min(ms), 1) || ' ms au mieux, ' || round(percentile_cont(0.5) within group (order by ms)::numeric, 1) || ' ms en médiane' from durees group by quand order by quand;
select count(*) filter (where ok) || ' réussis, ' || count(*) filter (where not ok) || ' en échec' from resultats;
do $$ begin if exists (select 1 from resultats where not ok) then raise exception 'essai en échec'; end if; end $$;
rollback;
